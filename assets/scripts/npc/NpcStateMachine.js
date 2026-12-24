/**
 * npc/NpcStateMachine.ts
 * ---------------------------------------------------------------------------
 * NPC 状态机。需求指定的状态集合：
 *   空闲 idle / 工作 work / 巡逻 patrol / 警戒 alert / 逃跑 flee / 战斗 fight
 * 状态可随时切换，进入/退出/更新三个钩子，切换时广播 NPC_STATE_CHANGED。
 * ---------------------------------------------------------------------------
 */
import { Logger } from '../core/Logger';
export class NpcStateMachine {
    constructor(owner) {
        this._states = new Map();
        this._current = null;
        this._currentId = null;
        this._prevId = null;
        this._timeInState = 0;
        this._locked = 0;
        this._owner = owner;
    }
    register(state) {
        this._states.set(state.id, state);
    }
    get current() { return this._currentId; }
    get previous() { return this._prevId; }
    get timeInState() { return this._timeInState; }
    /** 锁定当前状态一段时间（受惊、对话中） */
    lock(seconds) {
        this._locked = Math.max(this._locked, seconds);
    }
    get locked() { return this._locked > 0; }
    change(next, force = false) {
        if (this._currentId === next)
            return false;
        if (this._locked > 0 && !force)
            return false;
        const st = this._states.get(next);
        if (!st) {
            Logger.w('未注册的 NPC 状态：', next);
            return false;
        }
        const prev = this._current;
        this._prevId = this._currentId;
        this._currentId = next;
        this._current = st;
        this._timeInState = 0;
        if (prev)
            prev.exit(this._owner, next);
        st.enter(this._owner, this._prevId);
        this._owner.onStateChanged(next);
        return true;
    }
    update(dt) {
        if (this._locked > 0)
            this._locked -= dt;
        this._timeInState += dt;
        if (this._current)
            this._current.update(this._owner, dt);
    }
    dispose() {
        if (this._current)
            this._current.exit(this._owner, null);
        this._current = null;
        this._currentId = null;
        this._states.clear();
    }
}
