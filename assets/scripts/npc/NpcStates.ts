/**
 * npc/NpcStates.ts
 * ---------------------------------------------------------------------------
 * NPC 的六个核心状态实现：空闲 / 工作 / 巡逻 / 警戒 / 逃跑 / 战斗。
 * （外加 rest 休息、travel 赶路两个辅助状态）
 * 所有寻路都通过 NavMeshAgent 走自建 NavMesh，符合「NavMesh + 状态机」的要求。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { INpcState, NpcStateId, NpcStateMachine } from './NpcStateMachine';
import { NpcAgent } from './NpcAgent';

function agentOf(owner: unknown): NpcAgent { return owner as NpcAgent; }
function ctx(): GameContext { return GameContext.I; }

/* ------------------------------------------------------------------ 空闲 */

class IdleState implements INpcState {
    public readonly id: NpcStateId = 'idle';
    private _wait = 0;

    enter(owner: unknown): void {
        const a = agentOf(owner);
        a.stopMoving();
        this._wait = 1 + ctx().rng.next() * 3;
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        const c = ctx();
        const beh = c.cfg.npcs.behavior;

        // 优先级：战斗 → 逃跑 → 警戒 → 作息
        if (decideDanger(a)) return;

        this._wait -= dt;
        if (this._wait > 0) return;
        this._wait = 2 + c.rng.next() * 4;

        // 作息驱动
        const want = a.schedule.desiredState();
        if (want !== 'idle' && want !== 'rest') { a.machine.change(want); return; }
        if (want === 'rest') { a.machine.change('rest'); return; }

        // 寨内闲逛
        if (!a.nav.isMoving) {
            const p = c.systems.world.layout.randomCampPoint(beh.idleWanderRadius);
            const near = c.systems.nav.randomPointNear(p, beh.idleWanderRadius);
            a.moveTo(near || p);
        }
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); }
}

/* ------------------------------------------------------------------ 工作 */

class WorkState implements INpcState {
    public readonly id: NpcStateId = 'work';
    private _arrived = false;

    enter(owner: unknown): void {
        const a = agentOf(owner);
        this._arrived = false;
        const target = a.schedule.desiredPlace();
        a.moveTo(target);
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        const c = ctx();
        if (decideDanger(a)) return;

        if (!this._arrived && !a.nav.isMoving) this._arrived = true;
        if (!this._arrived && a.dest) {
            // 走丢则重新寻路
            a.thinkTimer -= dt;
            if (a.thinkTimer <= 0) {
                a.thinkTimer = 3;
                if (!a.nav.isMoving) a.moveTo(a.dest);
            }
        }
        if (!this._arrived) return;

        // 工作产出：每个游戏小时结算一次
        const hour = Math.floor(c.state.time.totalHours);
        if (a.lastWorkHour === hour) return;
        a.lastWorkHour = hour;
        c.systems.npc.applyWorkProduction(a);
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); this._arrived = false; }
}

/* ------------------------------------------------------------------ 巡逻 */

class PatrolState implements INpcState {
    public readonly id: NpcStateId = 'patrol';

    enter(owner: unknown): void {
        const a = agentOf(owner);
        this._nextPoint(a);
    }

    private _nextPoint(a: NpcAgent): void {
        const layout = ctx().systems.world.layout;
        const p = a.def && a.def.job === 'guard' ? layout.wallPoint() : layout.randomCampPoint(ctx().cfg.npcs.behavior.patrolRadius);
        a.moveTo(p);
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        void dt;
        if (decideDanger(a)) return;
        const want = a.schedule.desiredState();
        if (want !== 'patrol' && want !== 'alert') { a.machine.change(want); return; }
        if (!a.nav.isMoving) this._nextPoint(a);
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); }
}

/* ------------------------------------------------------------------ 警戒 */

class AlertState implements INpcState {
    public readonly id: NpcStateId = 'alert';
    private _scan = 0;

    enter(owner: unknown): void {
        const a = agentOf(owner);
        const c = ctx();
        this._scan = 0;
        const layout = c.systems.world.layout;
        a.alertPoint = c.state.battle.active ? layout.gateGuardPoint() : a.schedule.desiredPlace();
        a.moveTo(a.alertPoint);
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        const c = ctx();
        this._scan -= dt;

        // 有敌军则进入战斗或逃跑
        if (decideDanger(a)) return;

        if (!a.nav.isMoving && this._scan <= 0) {
            this._scan = 2 + c.rng.next() * 2;
            // 在警戒点附近小范围巡视
            const base = a.alertPoint || c.systems.world.layout.gateGuardPoint();
            const p = c.systems.nav.randomPointNear(base, 2.2);
            a.moveTo(p || base);
        }

        if (!c.state.battle.active && c.state.battle.warningHoursLeft <= 0) {
            const want = a.schedule.desiredState();
            if (want !== 'alert') a.machine.change(want);
        }
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); agentOf(owner).alertPoint = null; }
}

/* ------------------------------------------------------------------ 逃跑 */

class FleeState implements INpcState {
    public readonly id: NpcStateId = 'flee';
    private _panic = 0;

    enter(owner: unknown): void {
        const a = agentOf(owner);
        const c = ctx();
        this._panic = c.cfg.npcs.behavior.scaredHours * c.cfg.balance.time.secondsPerHour * 0.25;
        this._runAway(a);
    }

    private _runAway(a: NpcAgent): void {
        const c = ctx();
        // 逃向寨内离敌人最远的点
        const layout = c.systems.world.layout;
        const center = layout.centerPos();
        const threat = c.systems.npc.nearestEnemyPos(a.pos);
        let best: Vec3 = center;
        let bestScore = -Infinity;
        for (let i = 0; i < 5; i++) {
            const p = layout.randomCampPoint(6);
            const d = threat ? Vec3.distance(p, threat) : 10;
            if (d > bestScore) { bestScore = d; best = p; }
        }
        a.nav.speed = 2.9;
        a.moveTo(best);
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        this._panic -= dt;
        a.scaredLeft = Math.max(a.scaredLeft, 0.5);
        if (!a.nav.isMoving) this._runAway(a);
        if (this._panic <= 0 && !ctx().systems.npc.threatNearby(a.pos, ctx().cfg.npcs.behavior.alertOnEnemyRadius)) {
            a.nav.speed = 1.7;
            a.machine.change('idle', true);
        }
    }

    exit(owner: unknown): void {
        const a = agentOf(owner);
        a.nav.speed = 1.7;
        a.stopMoving();
    }
}

/* ------------------------------------------------------------------ 战斗 */

class FightState implements INpcState {
    public readonly id: NpcStateId = 'fight';
    private _cd = 0;

    enter(owner: unknown): void {
        const a = agentOf(owner);
        this._cd = 0.5;
        a.nav.speed = 2.4;
        const c = ctx();
        if (a.def) c.log(`${a.name} 拿起了武器。`, 'military');
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        const c = ctx();
        this._cd -= dt;

        const target = c.systems.npc.nearestEnemyNode(a.pos, 24);
        if (!target) {
            a.attackTarget = null;
            a.nav.speed = 1.7;
            a.machine.change('idle', true);
            return;
        }
        a.attackTarget = target;
        const tp = target.worldPosition;
        const d = Vec3.distance(a.pos, tp);
        const range = 1.6;

        if (d > range) {
            if (!a.dest || Vec3.distance(a.dest, tp) > 1.2) a.moveTo(new Vec3(tp.x, 0, tp.z));
        } else {
            a.stopMoving();
            if (this._cd <= 0) {
                this._cd = 1.1;
                const atk = a.state ? a.state.stats.combat : 4;
                c.systems.battleMgr.damageEnemyAt(target, 3 + atk * 0.9, 'melee');
            }
        }

        // 血低逃跑
        const s = a.state;
        if (s && s.hp < s.maxHp * 0.25) a.machine.change('flee', true);
    }

    exit(owner: unknown): void {
        const a = agentOf(owner);
        a.attackTarget = null;
        a.nav.speed = 1.7;
        a.stopMoving();
    }
}

/* ------------------------------------------------------------------ 休息 */

class RestState implements INpcState {
    public readonly id: NpcStateId = 'rest';

    enter(owner: unknown): void {
        const a = agentOf(owner);
        const c = ctx();
        const home = a.state && a.state.homeSlot ? c.systems.world.layout.workPos(a.state.homeSlot) : c.systems.world.layout.centerPos();
        a.moveTo(home);
    }

    update(owner: unknown, dt: number): void {
        const a = agentOf(owner);
        void dt;
        const c = ctx();
        if (decideDanger(a)) return;
        const want = a.schedule.desiredState();
        if (want !== 'rest') { a.machine.change(want); return; }
        // 休息时缓慢回血
        const s = a.state;
        if (s && s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + dt * 0.6);
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); }
}

/* ------------------------------------------------------------------ 赶路 */

class TravelState implements INpcState {
    public readonly id: NpcStateId = 'travel';

    enter(owner: unknown): void { agentOf(owner); }

    update(owner: unknown): void {
        const a = agentOf(owner);
        if (!a.nav.isMoving) a.machine.change('idle', true);
    }

    exit(owner: unknown): void { agentOf(owner).stopMoving(); }
}

/* ------------------------------------------------------------ 危险判定 */

/** 统一危险决策：返回 true 表示已切换状态 */
function decideDanger(a: NpcAgent): boolean {
    const c = ctx();
    const beh = c.cfg.npcs.behavior;
    const s = a.state;
    if (!s) return false;

    // 受惊状态 → 逃跑
    if (a.scaredLeft > 0) {
        if (a.machine.current !== 'flee') { a.machine.change('flee', true); return true; }
        return true;
    }

    const radius = beh.alertOnEnemyRadius;
    const threat = c.systems.npc.threatNearby(a.pos, radius);
    if (!threat) return false;

    // 战斗中按勇气决定战斗或逃跑
    if (c.state.battle.active) {
        const courage = s.stats.combat + c.state.morale * 0.4;
        const threshold = beh.fightCourage;
        if (courage >= threshold && s.hp > s.maxHp * 0.35 && !s.isWanderer) {
            if (a.machine.current !== 'fight') { a.machine.change('fight', true); return true; }
            return true;
        }
        if (a.machine.current !== 'flee') { a.machine.change('flee', true); return true; }
        return true;
    }

    // 临警状态
    if (a.machine.current !== 'alert') { a.machine.change('alert', true); return true; }
    return true;
}

/** 注册全部状态 */
export function buildNpcStates(machine: NpcStateMachine): void {
    machine.register(new IdleState());
    machine.register(new WorkState());
    machine.register(new PatrolState());
    machine.register(new AlertState());
    machine.register(new FleeState());
    machine.register(new FightState());
    machine.register(new RestState());
    machine.register(new TravelState());
}
