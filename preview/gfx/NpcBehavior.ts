/**
 * preview/gfx/NpcBehavior.ts
 * ---------------------------------------------------------------------------
 * 地图上人物的行为 AI。
 *
 * 复用工程里真实的 npc/NpcStateMachine.ts（该文件零 cc 依赖，正是需求点名的
 * 「状态机 空闲/工作/巡逻/警戒/逃跑/战斗」），六种状态的判据全部来自 config/npcs.json：
 *   · schedulePresets —— 各作息预设按时辰切换状态与去处（home/yard/wall/gate/建筑）
 *   · behavior        —— alertOnEnemyRadius、fleeMoraleThreshold、fightCourage、
 *                        workRadius、patrolRadius、idleWanderRadius、scaredHours
 *   · npcs[].stats    —— combat 决定是否敢于战斗，job 决定是否属守卫
 *
 * 状态既驱动画面上的走动，也写回 state.npcs[].behavior，使任务与事件所见一致。
 * ---------------------------------------------------------------------------
 */
import { NpcStateMachine, NpcStateId, INpcState, StateMachineOwner } from '../../assets/scripts/npc/NpcStateMachine';
import { GameContext } from '../../assets/scripts/core/GameContext';

export interface BehaviorTarget {
    x: number;
    z: number;
    /** 到达后的徘徊半径 */
    radius: number;
}

/** 每个在场 NPC 的行为运行时 */
export interface NpcBehaviorRt extends StateMachineOwner {
    uid: string;
    /** 关联的 state.npcs uid（无则空） */
    stateUid: string;
    defId: string;
    state: NpcStateId;
    target: BehaviorTarget | null;
    /** 决策倒计时（秒） */
    thinkT: number;
    /** 受惊剩余时辰 */
    scared: number;
    machine: NpcStateMachine;
}

interface ScheduleStep { hour: number; state: string; at: string }
interface NpcDefLite {
    id: string;
    name: string;
    role: string;
    job?: string;
    homeBuilding?: string;
    schedule?: string;
    stats?: { combat?: number; craft?: number; medicine?: number; farming?: number; learning?: number; charm?: number };
}

const STATE_NAME: { [k: string]: string } = {
    idle: '空闲', work: '劳作', patrol: '巡逻', alert: '警戒', flee: '逃跑', fight: '战斗', rest: '歇息', travel: '行路',
};
export function behaviorName(s: string): string { return STATE_NAME[s] || s; }

/** 六种状态的进入/更新/退出钩子：到达何处、如何移动，均由状态与配置决定 */
function makeState(id: NpcStateId, owner: NpcBehaviorHost): INpcState {
    return {
        id,
        enter(o: StateMachineOwner): void {
            const rt = owner.rtOf(o.uid);
            if (rt) rt.thinkT = 0;
        },
        update(): void { /* 目标点由 NpcBehaviorSystem 统一解算 */ },
        exit(): void { /* noop */ },
    };
}

export interface NpcBehaviorHost {
    rtOf(uid: string): NpcBehaviorRt | null;
}

export class NpcBehaviorSystem {
    private _ctx = GameContext.I;
    private _rts = new Map<string, NpcBehaviorRt>();
    private _host: NpcBehaviorHost = { rtOf: (uid) => this._rts.get(uid) || null };

    public init(): void { this._ctx = GameContext.I; this._rts.clear(); }
    public reset(): void { this._rts.clear(); }

    public get size(): number { return this._rts.size; }

    /** 为某个在场人物建立行为运行时（已存在则返回原对象） */
    public ensure(uid: string, stateUid: string, defId: string): NpcBehaviorRt {
        let rt = this._rts.get(uid);
        if (rt) { rt.stateUid = stateUid; rt.defId = defId; return rt; }
        const owner: NpcBehaviorRt = {
            uid, stateUid, defId,
            state: 'idle', target: null, thinkT: 0, scared: 0,
            machine: null as unknown as NpcStateMachine,
            onStateChanged: (s: NpcStateId): void => {
                owner.state = s;
                // 写回真实游戏状态，任务与事件据以判断
                const n = this._ctx.state.npcs.find((x) => x.uid === owner.stateUid);
                if (n) n.behavior = s;
                this._ctx.bus.emit('npc_state_changed', owner.stateUid || owner.uid, s);
            },
        };
        owner.machine = new NpcStateMachine(owner);
        (['idle', 'work', 'patrol', 'alert', 'flee', 'fight'] as NpcStateId[]).forEach((s) => {
            owner.machine.register(makeState(s, this._host));
        });
        this._rts.set(uid, owner);
        owner.machine.change('idle', true);
        return owner;
    }

    public remove(uid: string): void {
        const rt = this._rts.get(uid);
        if (rt) { rt.machine.dispose(); this._rts.delete(uid); }
    }

    public get(uid: string): NpcBehaviorRt | null { return this._rts.get(uid) || null; }

    /** 清空离场者 */
    public retainAlive(aliveUids: Set<string>): void {
        const gone: string[] = [];
        this._rts.forEach((_, uid) => { if (!aliveUids.has(uid)) gone.push(uid); });
        for (const uid of gone) this.remove(uid);
    }

    /**
     * 重新决策：结合作息、敌情、士气、胆气给出应有状态。
     * 返回目标点与徘徊半径，供画面驱动移动。
     */
    public decide(
        uid: string,
        cur: { x: number; z: number },
        env: {
            hour: number;
            battleActive: boolean;
            nearestEnemyDist: number;
            morale: number;
            resolvePlace: (at: string, defId: string) => { x: number; z: number } | null;
        },
    ): { state: NpcStateId; target: BehaviorTarget | null } {
        const rt = this._rts.get(uid);
        if (!rt) return { state: 'idle', target: null };
        const ctx = this._ctx;
        const cfg = ctx.cfg.npcs.behavior;
        const def = this._npcDef(rt.defId);
        const st = ctx.state;
        const hour = env.hour;

        /* 1) 敌情优先：警戒 / 战斗 / 逃跑 */
        let next: NpcStateId | null = null;
        const combat = (def && def.stats && def.stats.combat) || 0;
        const isGuard = !!def && (def.job === 'guard' || def.job === 'drillmaster' || def.job === 'centurion' || def.job === 'jinchief');
        const enemyNear = env.battleActive || env.nearestEnemyDist <= (cfg.alertOnEnemyRadius || 9);
        if (rt.scared > 0) {
            next = 'flee';
        } else if (enemyNear) {
            if (env.morale < (cfg.fleeMoraleThreshold || 20) && combat < (cfg.fightCourage || 45)) {
                next = 'flee';
                rt.scared = cfg.scaredHours || 6;
            } else if ((isGuard || combat >= (cfg.fightCourage || 45)) && env.battleActive) {
                next = 'fight';
            } else {
                next = 'alert';
            }
        }

        /* 2) 无敌情则按作息表 */
        let at = 'yard';
        if (!next) {
            const sched = this._scheduleOf(def);
            let step: ScheduleStep | null = null;
            for (const s of sched) { if (hour >= s.hour) step = s; }
            if (!step && sched.length) step = sched[sched.length - 1];
            if (step) {
                next = step.state as NpcStateId;
                at = step.at;
            } else {
                next = hour >= 21 || hour < 5 ? 'idle' : 'work';
            }
        }

        /* 3) 解算去处与徘徊半径 */
        let target: BehaviorTarget | null = null;
        const placeAt = at;
        const resolved = env.resolvePlace(placeAt, rt.defId);
        if (next === 'work') {
            const home = env.resolvePlace('home', rt.defId) || resolved;
            target = home ? { x: home.x, z: home.z, radius: cfg.workRadius || 2.2 } : null;
        } else if (next === 'patrol') {
            target = resolved ? { x: resolved.x, z: resolved.z, radius: cfg.patrolRadius || 4.5 } : null;
        } else if (next === 'alert') {
            const wall = env.resolvePlace('wall', rt.defId) || resolved;
            target = wall ? { x: wall.x, z: wall.z, radius: 1.4 } : null;
        } else if (next === 'fight') {
            const wall = env.resolvePlace('wall', rt.defId) || resolved;
            target = wall ? { x: wall.x, z: wall.z, radius: 2.0 } : null;
        } else if (next === 'flee') {
            // 远离寨门
            const gate = env.resolvePlace('gate', rt.defId);
            if (gate) {
                const dx = cur.x - gate.x;
                const dz = cur.z - gate.z;
                const d = Math.max(0.6, Math.hypot(dx, dz));
                target = { x: cur.x + (dx / d) * 8, z: cur.z + (dz / d) * 8, radius: 2.0 };
            }
        } else {
            target = resolved ? { x: resolved.x, z: resolved.z, radius: cfg.idleWanderRadius || 3.0 } : null;
        }

        /* 4) 切换状态机 */
        if (next && next !== rt.state) rt.machine.change(next, true);
        rt.target = target;
        void st;
        return { state: rt.state, target };
    }

    /** 每帧推进：受惊时辰随游戏时间消退 */
    public tickHours(hours: number): void {
        this._rts.forEach((rt) => { if (rt.scared > 0) rt.scared = Math.max(0, rt.scared - hours); });
    }

    private _npcDef(defId: string): NpcDefLite | null {
        const d = this._ctx.idx.npc.get(defId) as unknown as NpcDefLite | undefined;
        return d || null;
    }

    /** 取该 NPC 的作息表（预设名或直接给步骤数组） */
    private _scheduleOf(def: NpcDefLite | null): ScheduleStep[] {
        const cfg = this._ctx.cfg.npcs as unknown as { schedulePresets: { [k: string]: ScheduleStep[] } };
        if (!def || !def.schedule) return cfg.schedulePresets['artisan'] || [];
        const preset = cfg.schedulePresets[def.schedule];
        return preset || [];
    }
}
