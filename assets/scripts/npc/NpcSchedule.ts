/**
 * npc/NpcSchedule.ts
 * ---------------------------------------------------------------------------
 * NPC 作息：把配置表 schedulePresets 里的「时辰 → 行为 + 地点」翻译成
 * 当前应当处于的状态与目标位置。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { ScheduleEntry } from '../data/ConfigTypes';
import { NpcStateId } from './NpcStateMachine';

/** 地点标签 → 世界坐标（由 NpcSystem 注入的解析器） */
export type PlaceResolver = (place: string) => Vec3;

export class NpcSchedule {
    private _ctx = GameContext.I;
    private _entries: ScheduleEntry[] = [];
    private _resolve: PlaceResolver;
    private _current: ScheduleEntry | null = null;

    constructor(preset: string, resolve: PlaceResolver) {
        this._resolve = resolve;
        this.setPreset(preset);
    }

    public setPreset(preset: string): void {
        const presets = this._ctx.cfg.npcs.schedulePresets;
        this._entries = (presets[preset] || presets['artisan'] || []).slice().sort((a, b) => a.hour - b.hour);
        this._current = null;
    }

    /** 依据当前时辰取作息项（取 hour <= 当前时辰 的最后一条，跨天回绕） */
    public currentEntry(): ScheduleEntry | null {
        if (this._entries.length === 0) return null;
        const hour = this._ctx.state.time.hour;
        let pick: ScheduleEntry | null = null;
        for (const e of this._entries) {
            if (e.hour <= hour) pick = e;
        }
        if (!pick) pick = this._entries[this._entries.length - 1];
        this._current = pick;
        return pick;
    }

    /** 当前应处的状态 */
    public desiredState(): NpcStateId {
        const e = this.currentEntry();
        if (!e) return 'idle';
        switch (e.state) {
            case 'work': return 'work';
            case 'patrol': return 'patrol';
            case 'rest': return 'rest';
            case 'sleep': return 'rest';
            case 'guard': return 'alert';
            case 'wander': return 'idle';
            default: return 'idle';
        }
    }

    /** 当前应去的地点 */
    public desiredPlace(): Vec3 {
        const e = this.currentEntry();
        if (!e) return this._resolve('center');
        return this._resolve(e.at);
    }

    public get entry(): ScheduleEntry | null { return this._current; }
}
