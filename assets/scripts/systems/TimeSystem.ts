/**
 * systems/TimeSystem.ts
 * ---------------------------------------------------------------------------
 * 游戏时间系统：时辰 → 日 → 季 → 年，崇祯年号换算，时间倍率与暂停。
 * 所有「每日结算」通过事件广播，各系统自行订阅，互不依赖。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';

export class TimeSystem {
    private _ctx = GameContext.I;
    private _accum = 0;
    private _paused = false;

    public init(): void { /* 配置已在 GameContext 中 */ }

    public resetClock(): void {
        this._accum = 0;
        this._paused = false;
    }

    /** 每帧推进（由 GameBootstrap 的 update 调用） */
    public update(dt: number): void {
        if (this._paused || this._ctx.paused) return;
        const st = this._ctx.state;
        if (!st || st.endingReached) return;
        const b = this._ctx.cfg.balance.time;
        if (st.time.scale <= 0) return;

        this._accum += dt * st.time.scale;
        const secPerHour = b.secondsPerHour;
        let guard = 0;
        while (this._accum >= secPerHour && guard++ < 24) {
            this._accum -= secPerHour;
            this._advanceHour();
        }
    }

    private _advanceHour(): void {
        const st = this._ctx.state;
        const b = this._ctx.cfg.balance.time;
        st.time.hour += 1;
        st.time.totalHours += 1;
        this._ctx.bus.emit(GameEvents.HOUR_TICK, st.time.hour);

        if (st.time.hour >= b.hoursPerDay) {
            st.time.hour = 0;
            this._ctx.bus.emit(GameEvents.DAY_END, st.time.day);
            this._nextDay();
        }
    }

    private _nextDay(): void {
        const st = this._ctx.state;
        const b = this._ctx.cfg.balance.time;
        st.time.day += 1;
        st.stats.daysSurvived = st.time.day;
        if ((st.time.day - 1) % b.daysPerSeason === 0) {
            st.time.seasonIndex = (st.time.seasonIndex + 1) % b.seasonsPerYear;
            if (st.time.seasonIndex === 0) st.time.year += 1;
            const season = this.seasonName;
            this._ctx.bus.emit(GameEvents.SEASON_CHANGED, season);
            this._ctx.log(`时节入${season}。`, 'season');
        }
        if (st.time.day > b.maxDays) {
            // 超出设计时长：仍可继续，但压力持续增长（由 BattleSystem 处理）
        }
        this._ctx.bus.emit(GameEvents.DAY_BEGIN, st.time.day);
    }

    /** 直接推进若干小时（事件效果用） */
    public advanceHours(hours: number): void {
        const n = Math.floor(hours);
        for (let i = 0; i < n; i++) this._advanceHour();
    }

    /**
     * 直接推进到次日清晨。
     * 若当前正好在清晨时刻，先推进一小时，保证「守到天明」必然带来时间流动；
     * 并加上限保护，避免配置异常时死循环。
     */
    public skipToNextMorning(): void {
        const st = this._ctx.state;
        const b = this._ctx.cfg.balance.time;
        if (st.time.hour === b.dayStartHour) this._advanceHour();
        let guard = 0;
        const limit = b.hoursPerDay + 2;
        while (st.time.hour !== b.dayStartHour && guard++ < limit) this._advanceHour();
    }

    public setScale(scale: number): void {
        const scales = this._ctx.cfg.balance.time.timeScales;
        let best = scales[1];
        let bestD = 1e9;
        for (const s of scales) {
            const d = Math.abs(s - scale);
            if (d < bestD) { bestD = d; best = s; }
        }
        this._ctx.state.time.scale = best;
        this._ctx.bus.emit(GameEvents.TIME_SCALE_CHANGED, best);
    }

    /** 循环切换速度 1→2→4→1 */
    public cycleScale(): number {
        const scales = this._ctx.cfg.balance.time.timeScales.filter((s) => s > 0);
        const cur = this._ctx.state.time.scale;
        const idx = scales.indexOf(cur);
        const next = scales[(idx + 1) % scales.length];
        this.setScale(next);
        return next;
    }

    public setPaused(p: boolean): void { this._paused = p; }
    public get paused(): boolean { return this._paused; }

    public get isNight(): boolean {
        const h = this._ctx.state.time.hour;
        return h >= 20 || h < 5;
    }

    public get seasonName(): string {
        const t = this._ctx.cfg.balance.time;
        return t.seasons[this._ctx.state.time.seasonIndex % t.seasons.length];
    }

    /** 年号：崇祯元年、二年…… */
    public get reignYear(): number {
        const t = this._ctx.cfg.balance.time;
        return t.reignStart + (this._ctx.state.time.year - t.startYear);
    }

    public get eraName(): string { return this._ctx.cfg.balance.time.eraName; }

    /** 季节修正 */
    public get seasonMod(): { farm: number; consumption: number; raid: number } {
        const t = this._ctx.cfg.balance.time;
        const name = this.seasonName;
        return t.seasonMods[name] || { farm: 1, consumption: 1, raid: 1 };
    }

    public get hourText(): string {
        return `${Math.floor(this._ctx.state.time.hour)} 时`;
    }
}
