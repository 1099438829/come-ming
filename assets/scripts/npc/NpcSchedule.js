import { GameContext } from '../core/GameContext';
export class NpcSchedule {
    constructor(preset, resolve) {
        this._ctx = GameContext.I;
        this._entries = [];
        this._current = null;
        this._resolve = resolve;
        this.setPreset(preset);
    }
    setPreset(preset) {
        const presets = this._ctx.cfg.npcs.schedulePresets;
        this._entries = (presets[preset] || presets['artisan'] || []).slice().sort((a, b) => a.hour - b.hour);
        this._current = null;
    }
    /** 依据当前时辰取作息项（取 hour <= 当前时辰 的最后一条，跨天回绕） */
    currentEntry() {
        if (this._entries.length === 0)
            return null;
        const hour = this._ctx.state.time.hour;
        let pick = null;
        for (const e of this._entries) {
            if (e.hour <= hour)
                pick = e;
        }
        if (!pick)
            pick = this._entries[this._entries.length - 1];
        this._current = pick;
        return pick;
    }
    /** 当前应处的状态 */
    desiredState() {
        const e = this.currentEntry();
        if (!e)
            return 'idle';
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
    desiredPlace() {
        const e = this.currentEntry();
        if (!e)
            return this._resolve('center');
        return this._resolve(e.at);
    }
    get entry() { return this._current; }
}
