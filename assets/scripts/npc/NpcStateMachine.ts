/**
 * npc/NpcStateMachine.ts
 * ---------------------------------------------------------------------------
 * NPC 状态机。需求指定的状态集合：
 *   空闲 idle / 工作 work / 巡逻 patrol / 警戒 alert / 逃跑 flee / 战斗 fight
 * 状态可随时切换，进入/退出/更新三个钩子，切换时广播 NPC_STATE_CHANGED。
 * ---------------------------------------------------------------------------
 */
import { Logger } from '../core/Logger';

export type NpcStateId = 'idle' | 'work' | 'patrol' | 'alert' | 'flee' | 'fight' | 'rest' | 'travel';

export interface INpcState {
    readonly id: NpcStateId;
    enter(owner: StateMachineOwner, prev: NpcStateId | null): void;
    update(owner: StateMachineOwner, dt: number): void;
    exit(owner: StateMachineOwner, next: NpcStateId | null): void;
}

/** 状态机持有者需要实现的最小接口（由 NpcAgent 实现） */
export interface StateMachineOwner {
    readonly uid: string;
    onStateChanged(state: NpcStateId): void;
}

export class NpcStateMachine {
    private _owner: StateMachineOwner;
    private _states = new Map<NpcStateId, INpcState>();
    private _current: INpcState | null = null;
    private _currentId: NpcStateId | null = null;
    private _prevId: NpcStateId | null = null;
    private _timeInState = 0;
    private _locked = 0;

    constructor(owner: StateMachineOwner) {
        this._owner = owner;
    }

    public register(state: INpcState): void {
        this._states.set(state.id, state);
    }

    public get current(): NpcStateId | null { return this._currentId; }
    public get previous(): NpcStateId | null { return this._prevId; }
    public get timeInState(): number { return this._timeInState; }

    /** 锁定当前状态一段时间（受惊、对话中） */
    public lock(seconds: number): void {
        this._locked = Math.max(this._locked, seconds);
    }
    public get locked(): boolean { return this._locked > 0; }

    public change(next: NpcStateId, force = false): boolean {
        if (this._currentId === next) return false;
        if (this._locked > 0 && !force) return false;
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
        if (prev) prev.exit(this._owner, next);
        st.enter(this._owner, this._prevId);
        this._owner.onStateChanged(next);
        return true;
    }

    public update(dt: number): void {
        if (this._locked > 0) this._locked -= dt;
        this._timeInState += dt;
        if (this._current) this._current.update(this._owner, dt);
    }

    public dispose(): void {
        if (this._current) this._current.exit(this._owner, null);
        this._current = null;
        this._currentId = null;
        this._states.clear();
    }
}
