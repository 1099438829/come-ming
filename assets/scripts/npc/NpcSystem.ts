/**
 * npc/NpcSystem.ts
 * ---------------------------------------------------------------------------
 * NPC 系统：好感度、任务链入口、行为 AI 驱动、死亡连锁、流动 NPC。
 * 状态存于 GameState.npcs（可存档），3D 表现由 NpcAgent 承担。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { NpcRuntimeState } from '../core/GameState';
import { NpcDef } from '../data/ConfigTypes';
import { NpcAgent } from './NpcAgent';
import { NpcFactory } from './NpcFactory';
import { DialogueRunner } from './DialogueRunner';
import { WanderSpawner } from './WanderSpawner';
import { NpcStateId } from './NpcStateMachine';

export interface NpcViewInfo {
    uid: string;
    defId: string;
    name: string;
    role: string;
    job: string;
    affinity: number;
    affinityName: string;
    alive: boolean;
    present: boolean;
    behavior: string;
    behaviorName: string;
    hp: number;
    maxHp: number;
    isWanderer: boolean;
    hostile: boolean;
    hasQuest: boolean;
    deathDesc: string;
    portrait: [number, number, number];
    desc: string;
}

const BEHAVIOR_NAME: { [k: string]: string } = {
    idle: '空闲', work: '工作', patrol: '巡逻', alert: '警戒',
    flee: '逃跑', fight: '战斗', rest: '歇息', travel: '赶路',
};

export class NpcSystem {
    private _ctx = GameContext.I;
    public factory = new NpcFactory();
    public dialogue = new DialogueRunner();
    public wanderer = new WanderSpawner();

    private _agents = new Map<string, NpcAgent>();
    private _thinkAcc = 0;

    public init(): void {
        const bus = this._ctx.bus;
        this.dialogue.init();
        this.wanderer.init();
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.BATTLE_START, this._onBattleStart, this);
        bus.on(GameEvents.BATTLE_END, this._onBattleEnd, this);
        bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
        bus.on(GameEvents.REFUGEES_JOINED, this._onRefugeesJoined, this);
    }

    /* ------------------------------------------------------------ 生命周期 */

    /** 世界就绪后：为状态里全部 NPC 建代理 */
    public spawnAll(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (st.npcs.length === 0) {
            for (const def of ctx.cfg.npcs.npcs) {
                if (def.presence !== 'start') continue;
                const s = this.factory.createFromDef(def.id);
                if (s) st.npcs.push(s);
            }
        }
        for (const n of st.npcs) this.spawnAgent(n);
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /** 生成单个代理（流动 NPC 到达、读档后补齐） */
    public spawnAgent(state: NpcRuntimeState): NpcAgent | null {
        const root = this._ctx.systems.world.actorRoot;
        if (!root) return null;
        const old = this._agents.get(state.uid);
        if (old) old.destroy();
        const agent = this.factory.createAgent(state, root);
        this._agents.set(state.uid, agent);
        return agent;
    }

    public agentOf(uid: string): NpcAgent | null { return this._agents.get(uid) || null; }

    public get agents(): NpcAgent[] {
        const out: NpcAgent[] = [];
        this._agents.forEach((a) => out.push(a));
        return out;
    }

    public stateOf(uid: string): NpcRuntimeState | null {
        return this._ctx.state.npcs.find((n) => n.uid === uid) || null;
    }

    public stateOfDef(defId: string): NpcRuntimeState | null {
        return this._ctx.state.npcs.find((n) => n.defId === defId && n.alive) || null;
    }

    public get aliveNpcs(): NpcRuntimeState[] {
        return this._ctx.state.npcs.filter((n) => n.alive && n.present);
    }

    /* ------------------------------------------------------------ 更新 */

    public update(dt: number): void {
        if (!this._ctx.worldReady) return;
        const interval = this._ctx.cfg.npcs.behavior.thinkInterval;
        this._thinkAcc += dt;
        if (this._thinkAcc >= interval) this._thinkAcc = 0;
        this._agents.forEach((a) => a.update(dt));
    }

    /* -------------------------------------------------------- 好感度 */

    public changeAffinity(uid: string, delta: number): void {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st || !st.alive) return;
        const before = this.factory.affinityName(st.affinity);
        st.affinity = Math.max(-100, Math.min(100, st.affinity + delta));
        const after = this.factory.affinityName(st.affinity);
        ctx.bus.emit(GameEvents.NPC_AFFINITY_CHANGED, uid, st.affinity);
        if (before !== after && delta > 0) {
            ctx.toast(`${st.name} 对你的好感变为「${after}」`, 'info');
        }
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    public affinityOf(defId: string): number {
        const st = this.stateOfDef(defId);
        return st ? st.affinity : 0;
    }

    public affinityLevelName(value: number): string { return this.factory.affinityName(value); }

    /* ------------------------------------------------------------ 到达 */

    /** 固定 NPC 条件到达 */
    public arriveFixedNpc(defId: string): NpcRuntimeState | null {
        const ctx = this._ctx;
        const def = ctx.idx.npc.get(defId);
        if (!def) return null;
        const exist = ctx.state.npcs.find((n) => n.defId === defId);
        if (exist) {
            if (!exist.alive) return null;
            exist.present = true;
            this.spawnAgent(exist);
            return exist;
        }
        const st = this.factory.createFromDef(defId);
        if (!st) return null;
        st.arrivedDay = ctx.day;
        st.pos = [...ctx.cfg.map.camp.gatePos] as [number, number, number];
        ctx.state.npcs.push(st);
        this.spawnAgent(st);
        ctx.bus.emit(GameEvents.NPC_ARRIVED, st.uid);
        ctx.log(`${def.name}（${def.role}）来到了寨中。`, 'story');
        ctx.toast(`${def.name} 来到寨中`, 'story');
        if (def.bonuses && def.bonuses.length) {
            ctx.systems.effect.apply(def.bonuses, `npc_arrive:${defId}`);
        }
        return st;
    }

    /** 流动 NPC 离开 */
    public dismissWanderer(uid: string): void {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st) return;
        st.present = false;
        const a = this._agents.get(uid);
        if (a) { a.destroy(); this._agents.delete(uid); }
        ctx.bus.emit(GameEvents.NPC_LEFT, uid);
        ctx.log(`${st.name} 离开了寨子。`, 'story');
        const i = ctx.state.npcs.indexOf(st);
        if (i >= 0) ctx.state.npcs.splice(i, 1);
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /* -------------------------------------------------------- 死亡连锁 */

    /** NPC 死亡：触发死亡连锁、任务失败、士气惩罚 */
    public killNpc(uid: string, reason: string): boolean {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st || !st.alive) return false;
        st.alive = false;
        st.present = false;
        st.deathDay = ctx.day;
        st.deathReason = reason;
        ctx.state.stats.npcsDied++;

        const a = this._agents.get(uid);
        if (a) { a.destroy(); this._agents.delete(uid); }

        const def = ctx.idx.npc.get(st.defId);
        const key = `log_${st.defId.replace('npc_', '')}_dead`;
        const localized = ctx.t('log', key);
        ctx.log(localized === key ? `${st.name} 死了：${reason}` : localized, 'danger');
        ctx.toast(`${st.name} 死了`, 'danger');

        if (def && def.deathChain && def.deathChain.length) {
            ctx.systems.effect.apply(def.deathChain, `npc_death:${def.id}`);
        }
        if (def && def.deathDesc) ctx.log(def.deathDesc, 'story');

        ctx.systems.quest.failQuestsOfNpc(st.defId, `${st.name} 已死`);

        for (const other of ctx.state.npcs) {
            if (!other.alive || other.uid === uid) continue;
            if (other.affinity > 0) other.affinity = Math.max(-100, other.affinity - 4);
        }
        ctx.systems.resource.addMorale(-4);
        ctx.bus.emit(GameEvents.NPC_DIED, uid, reason);
        ctx.bus.emit(GameEvents.UI_REFRESH);
        return true;
    }

    /** 战斗伤亡判定 */
    public applyBattleCasualties(lossRatio: number): void {
        const ctx = this._ctx;
        for (const n of ctx.state.npcs) {
            if (!n.alive || !n.present) continue;
            if (n.behavior !== 'fight' && n.behavior !== 'alert') continue;
            if (ctx.rng.chance(lossRatio * 0.35)) {
                this.killNpc(n.uid, '守城战阵亡');
            } else if (ctx.rng.chance(lossRatio * 0.8)) {
                n.hp = Math.max(1, n.hp - Math.round(n.maxHp * 0.4));
                const a = this._agents.get(n.uid);
                if (a) a.scare(ctx.cfg.npcs.behavior.scaredHours * ctx.cfg.balance.time.secondsPerHour);
            }
        }
    }

    /* -------------------------------------------------------- 工作产出 */

    /** NPC 每小时的工作产出（由 WorkState 调用） */
    public applyWorkProduction(a: NpcAgent): void {
        const ctx = this._ctx;
        const st = a.state;
        if (!st || !st.alive) return;
        const def = a.def;
        const level = st.affinity >= 30 ? 1.25 : (st.affinity <= -30 ? 0.7 : 1);
        const scale = level * (st.isWanderer ? 0.5 : 1);

        if (!def) {
            if (a.wandererDef && a.wandererDef.trade) {
                ctx.systems.resource.add('grain', 0.4 * scale, 'trade');
            }
            return;
        }

        const job = def.job;
        const farmMul = ctx.systems.modifier.mul('produceMul', 'farm');
        const season = ctx.systems.time.seasonMod.farm;

        switch (job) {
            case 'smith':
                ctx.systems.modifier.addTimed('craftSpeed', 0.06 * st.stats.craft * 0.2, 1, 'npc:smith');
                break;
            case 'healer':
                ctx.systems.modifier.addTimed('healRate', 0.05 * st.stats.medicine * 0.2, 1, 'npc:healer');
                break;
            case 'steward':
                ctx.systems.modifier.addTimed('corruptionReduce', 0.02, 1, 'npc:steward');
                ctx.systems.modifier.addTimed('storageLossReduce', 0.02, 1, 'npc:steward');
                break;
            case 'drill':
                ctx.systems.modifier.addTimed('trainSpeed', 0.05, 1, 'npc:drill');
                ctx.systems.modifier.addTimed('militiaPower', 0.01, 1, 'npc:drill');
                break;
            case 'farmer':
                ctx.systems.resource.add('grain', 0.55 * st.stats.farming * 0.2 * scale * farmMul * season, 'npc:farm');
                ctx.systems.resource.add('water', 0.3 * scale, 'npc:well');
                break;
            case 'scholar':
                ctx.systems.modifier.addTimed('techSpeed', 0.05 * st.stats.learning * 0.2, 1, 'npc:scholar');
                break;
            case 'guard':
                ctx.systems.modifier.addTimed('defense', 0.012 * st.stats.combat * 0.2, 1, 'npc:guard');
                break;
            default:
                break;
        }
    }

    /* -------------------------------------------------------- 危险查询 */

    /** 给定位置半径内是否有敌军 */
    public threatNearby(pos: Vec3, radius: number): boolean {
        const bm = this._ctx.systems.battleMgr;
        if (!bm) return false;
        if (!this._ctx.state.battle.active) return false;
        return bm.anyEnemyWithin(pos, radius);
    }

    /** 最近敌军位置 */
    public nearestEnemyPos(pos: Vec3): Vec3 | null {
        const bm = this._ctx.systems.battleMgr;
        if (!bm) return null;
        const n = bm.nearestEnemy(pos, 60);
        return n ? n.node.worldPosition.clone() : null;
    }

    /** 最近敌军节点 */
    public nearestEnemyNode(pos: Vec3, radius: number): Node | null {
        const bm = this._ctx.systems.battleMgr;
        if (!bm) return null;
        const e = bm.nearestEnemy(pos, radius);
        return e ? e.node : null;
    }

    /* -------------------------------------------------------- 交互 */

    /** 与 NPC 对话 */
    public talkTo(uid: string): boolean {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st || !st.alive) return false;
        const agent = this._agents.get(uid);
        if (agent) { agent.inDialogue = true; agent.stopMoving(); }

        const def = ctx.idx.npc.get(st.defId);
        const wdef = ctx.idx.wanderer.get(st.defId);
        const dialogueId = def ? def.dialogue : (wdef ? wdef.dialogue : '');
        if (!dialogueId) {
            if (agent) agent.inDialogue = false;
            return false;
        }
        return this.dialogue.start(dialogueId, uid);
    }

    public endDialogue(uid: string): void {
        const agent = this._agents.get(uid);
        if (agent) agent.inDialogue = false;
    }

    /** 招募流动 NPC 入寨 */
    public recruitWanderer(uid: string): boolean {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st || !st.alive) return false;
        const def = ctx.idx.wanderer.get(st.defId);
        if (!def || !def.recruitable) return false;
        if (def.recruitCost && !ctx.systems.resource.canAfford(def.recruitCost)) {
            ctx.toast('物资不足，无法收留', 'warn');
            return false;
        }
        if (def.recruitCost) ctx.systems.resource.spend(def.recruitCost, 1, 'recruit');
        if (def.recruitPop) ctx.systems.population.addRefugees(def.recruitPop, 'wanderer');
        if (def.recruitUnit) ctx.systems.military.addUnit(def.recruitUnit, 1);
        ctx.systems.renown.add(2, 'refugee');
        this.changeAffinity(uid, 20);
        ctx.log(`${st.name} 留了下来。`, 'story');
        this.dismissWanderer(uid);
        return true;
    }

    /** 驱逐流动 NPC */
    public expelWanderer(uid: string): void {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st) return;
        ctx.systems.renown.add(-2, 'refugee');
        ctx.log(`${st.name} 被赶走了。`, 'story');
        this.dismissWanderer(uid);
    }

    /** 处决 NPC（后金探子等敌对者） */
    public executeNpc(uid: string, reason: string): boolean {
        const ok = this.killNpc(uid, reason);
        if (ok) this._ctx.systems.renown.add(1, 'jin');
        return ok;
    }

    /* -------------------------------------------------------- 视图 */

    public viewOf(uid: string): NpcViewInfo | null {
        const ctx = this._ctx;
        const st = this.stateOf(uid);
        if (!st) return null;
        const def = ctx.idx.npc.get(st.defId);
        const wdef = ctx.idx.wanderer.get(st.defId);
        const quests = def ? ctx.systems.quest.questsOfNpc(def.id) : [];
        const hasQuest = quests.some((q) => q.status === 'locked' && q.canAccept);
        return {
            uid: st.uid,
            defId: st.defId,
            name: st.name,
            role: st.role,
            job: def ? def.job : (wdef ? wdef.role : ''),
            affinity: Math.round(st.affinity),
            affinityName: this.factory.affinityName(st.affinity),
            alive: st.alive,
            present: st.present,
            behavior: st.behavior,
            behaviorName: BEHAVIOR_NAME[st.behavior] || st.behavior,
            hp: Math.round(st.hp),
            maxHp: st.maxHp,
            isWanderer: st.isWanderer,
            hostile: st.hostile,
            hasQuest,
            deathDesc: def ? def.deathDesc : '',
            portrait: def ? def.portrait : (wdef ? wdef.portrait : [150, 130, 110]),
            desc: def ? def.desc : (wdef ? wdef.desc : ''),
        };
    }

    public allViews(): NpcViewInfo[] {
        const out: NpcViewInfo[] = [];
        for (const n of this._ctx.state.npcs) {
            const v = this.viewOf(n.uid);
            if (v) out.push(v);
        }
        return out;
    }

    public behaviorNameOf(s: NpcStateId): string { return BEHAVIOR_NAME[s] || s; }

    /* -------------------------------------------------------- 事件 */

    private _onDayBegin(): void {
        const ctx = this._ctx;
        for (const n of ctx.state.npcs) {
            if (!n.alive) continue;
            if (n.hp < n.maxHp) {
                const heal = 2 + ctx.systems.modifier.get('healRate');
                n.hp = Math.min(n.maxHp, n.hp + heal);
            }
        }
    }

    private _onHourTick(): void { /* 状态机自行维护 */ }

    private _onBattleStart(): void {
        const ctx = this._ctx;
        const scare = ctx.cfg.npcs.behavior.scaredHours * ctx.cfg.balance.time.secondsPerHour;
        this._agents.forEach((a) => {
            const s = a.state;
            if (!s || !s.alive || !s.present) return;
            const def = ctx.idx.npc.get(s.defId);
            if (def && (def.job === 'guard' || def.job === 'drill') && s.stats.combat >= ctx.cfg.npcs.behavior.fightCourage) {
                a.machine.change('alert', true);
            } else {
                a.scare(scare);
                a.machine.change('flee', true);
            }
        });
    }

    private _onBattleEnd(): void {
        this._agents.forEach((a) => {
            const s = a.state;
            if (!s || !s.alive || !s.present) return;
            a.scaredLeft = 0;
            a.machine.change('idle', true);
        });
    }

    private _onRefugeesJoined(count: number): void {
        const ctx = this._ctx;
        if (count <= 0) return;
        for (const def of ctx.cfg.npcs.npcs) {
            if (def.presence !== 'eventual') continue;
            if (ctx.state.npcs.some((n) => n.defId === def.id)) continue;
            const arr = def.arrival;
            if (!arr) continue;
            if (ctx.day < arr.dayMin) continue;
            if (arr.condition && !ctx.systems.cond.check(arr.condition)) continue;
            if (ctx.rng.chance(arr.chance)) { this.arriveFixedNpc(def.id); return; }
        }
    }

    /** 清理 */
    public dispose(): void {
        this._agents.forEach((a) => a.destroy());
        this._agents.clear();
    }

    /** 新开局重置 */
    public resetForNewGame(): void {
        this.dispose();
    }
}

export type { NpcDef };
