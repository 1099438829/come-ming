/**
 * npc/NpcAgent.ts
 * ---------------------------------------------------------------------------
 * NPC 代理：一个 NPC 的 3D 表现 + 导航代理 + 状态机 + 作息。
 * 数据保存在 GameState.npcs（可存档），代理只是它的运行期表现。
 * ---------------------------------------------------------------------------
 */
import { Node, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { ensureAgent } from '../nav/NavMeshAgent';
import { ModelFactory } from '../world/ModelFactory';
import { NpcStateMachine } from './NpcStateMachine';
import { NpcSchedule } from './NpcSchedule';
import { buildNpcStates } from './NpcStates';
export class NpcAgent {
    constructor(state, parent) {
        this.def = null;
        this.wandererDef = null;
        /** 思维计时（避免每帧全量决策） */
        this.thinkTimer = 0;
        /** 当前目的地 */
        this.dest = null;
        /** 受惊剩余时间（秒） */
        this.scaredLeft = 0;
        /** 战斗目标（指向敌军单位节点） */
        this.attackTarget = null;
        /** 警戒点 */
        this.alertPoint = null;
        /** 上次工作产出结算的游戏小时 */
        this.lastWorkHour = -1;
        /** 是否正在对话（暂停 AI） */
        this.inDialogue = false;
        this._ctx = GameContext.I;
        const ctx = this._ctx;
        this.uid = state.uid;
        this.def = ctx.idx.npc.get(state.defId) || null;
        this.wandererDef = state.isWanderer ? (ctx.idx.wanderer.get(state.defId) || null) : null;
        this.node = new Node(`npc_${state.uid}_${state.name}`);
        this.node.layer = 1 << 30;
        this.node.parent = parent;
        const modelId = this.def ? this.def.model : (this.wandererDef ? this.wandererDef.model : 'villager');
        const visual = ModelFactory.create(modelId, 'character');
        visual.parent = this.node;
        this.node.setWorldPosition(state.pos[0], state.pos[1], state.pos[2]);
        const speed = state.isWanderer ? 2.0 : 1.7;
        this.nav = ensureAgent(this.node, speed, 0.34);
        this.nav.stoppingDistance = 0.25;
        this.schedule = new NpcSchedule(this._presetName(), (p) => this.resolvePlace(p));
        this.machine = new NpcStateMachine(this);
        buildNpcStates(this.machine);
        this.machine.change('idle', true);
    }
    _presetName() {
        if (this.def)
            return this.def.schedule;
        if (this.wandererDef)
            return this.wandererDef.schedule;
        return 'artisan';
    }
    /** 地点标签 → 坐标 */
    resolvePlace(place) {
        const layout = this._ctx.systems.world.layout;
        switch (place) {
            case 'home': {
                const st = this.state;
                if (st && st.homeSlot)
                    return layout.workPos(st.homeSlot);
                return layout.centerPos();
            }
            case 'center': return layout.centerPos();
            case 'gate': return layout.gateGuardPoint();
            case 'wall': return layout.wallPoint();
            case 'rally': return layout.rallyPos();
            case 'field': {
                const inst = this._ctx.state.buildings.find((b) => b.defId === 'farm' && b.built);
                return inst ? layout.workPos('farm') : layout.centerPos();
            }
            case 'well': {
                const inst = this._ctx.state.buildings.find((b) => b.defId === 'well' && b.built);
                return inst ? layout.workPos('well') : layout.centerPos();
            }
            case 'drill': {
                const inst = this._ctx.state.buildings.find((b) => b.defId === 'drill_ground' && b.built);
                return inst ? layout.workPos('drill_ground') : layout.rallyPos();
            }
            default: return layout.workPos(place);
        }
    }
    get state() {
        return this._ctx.state.npcs.find((n) => n.uid === this.uid) || null;
    }
    get name() {
        const s = this.state;
        return s ? s.name : '';
    }
    get affinity() {
        const s = this.state;
        return s ? s.affinity : 0;
    }
    get isAlive() {
        const s = this.state;
        return !!s && s.alive;
    }
    get pos() { return this.node.worldPosition.clone(); }
    /** 移动到某点（走 NavMesh） */
    moveTo(target) {
        if (!this.nav)
            return;
        this.dest = target.clone();
        this.nav.setDestination(target);
    }
    stopMoving() {
        if (this.nav)
            this.nav.stop();
        this.dest = null;
    }
    /** 状态机回调：同步到存档并广播 */
    onStateChanged(state) {
        const s = this.state;
        if (s)
            s.behavior = state;
        this._ctx.bus.emit(GameEvents.NPC_STATE_CHANGED, this.uid, state);
    }
    /** 受惊 */
    scare(hours) {
        this.scaredLeft = Math.max(this.scaredLeft, hours);
    }
    /** 每帧更新（由 NpcSystem 驱动） */
    update(dt) {
        const s = this.state;
        if (!s)
            return;
        if (!s.present || !s.alive) {
            this.node.active = false;
            return;
        }
        if (!this.node.active)
            this.node.active = true;
        if (this.scaredLeft > 0)
            this.scaredLeft -= dt;
        if (!this.inDialogue)
            this.machine.update(dt);
        const p = this.node.worldPosition;
        s.pos = [round2(p.x), round2(p.y), round2(p.z)];
    }
    destroy() {
        this.machine.dispose();
        if (isValid(this.node))
            this.node.destroy();
        this.attackTarget = null;
        this.dest = null;
    }
}
function round2(v) { return Math.round(v * 100) / 100; }
