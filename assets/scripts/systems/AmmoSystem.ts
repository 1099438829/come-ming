/**
 * systems/AmmoSystem.ts
 * ---------------------------------------------------------------------------
 * 弹药与枪声系统 —— 本作的核心硬规则所在。
 *
 * ★ 硬规则：
 *   1) 现代弹药总量固定（穿越携带），不可再生，打完永久作废；
 *   2) 每一次开枪都会产生「枪声」，枪声会吸引敌军、影响声望与结局；
 *   3) 正向补给请求一律拒绝（EffectApplier 亦有一道拦截）。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { Logger } from '../core/Logger';

export interface AmmoInfo { id: string; name: string; left: number; total: number; used: number; color: [number, number, number] }

export class AmmoSystem {
    private _ctx = GameContext.I;
    private _lastConsequence: { [id: string]: boolean } = {};

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
    }

    public left(ammoId: string): number {
        const p = this._ctx.state.ammo[ammoId];
        return p ? p.left : 0;
    }

    public totalLeft(): number {
        let n = 0;
        const a = this._ctx.state.ammo;
        for (const k in a) n += a[k].left;
        return n;
    }

    public totalCarried(): number {
        let n = 0;
        const a = this._ctx.state.ammo;
        for (const k in a) n += a[k].total;
        return n;
    }

    public get allEmpty(): boolean { return this.totalLeft() <= 0; }

    public list(): AmmoInfo[] {
        const out: AmmoInfo[] = [];
        for (const def of this._ctx.cfg.squad.ammoPools) {
            const p = this._ctx.state.ammo[def.id];
            out.push({
                id: def.id, name: def.name,
                left: p ? p.left : 0, total: p ? p.total : def.start, used: p ? p.used : 0,
                color: def.color,
            });
        }
        return out;
    }

    /**
     * 消耗弹药（唯一减少入口）。
     * @param ammoId 弹药池 id；为空则按总量平均扣（一般不用）
     * @param count 发数（正数）
     */
    public consume(ammoId: string, count: number, source = ''): boolean {
        const st = this._ctx.state;
        const n = Math.floor(count);
        if (n <= 0) return false;
        const pool = st.ammo[ammoId];
        if (!pool) return false;
        if (pool.left < n) return false;
        pool.left -= n;
        pool.used += n;
        st.stats.ammoUsed += n;
        this._ctx.bus.emit(GameEvents.AMMO_CHANGED, ammoId, pool.left, pool.total);
        if (pool.left <= 0) {
            this._ctx.bus.emit(GameEvents.AMMO_EMPTY, ammoId);
            const def = this._ctx.idx.ammoPool.get(ammoId);
            const name = def ? def.name : ammoId;
            this._ctx.log(`${name}打完了。此后再无补给的可能。`, 'danger');
            this._ctx.toast(`${name}已用尽`, 'danger');
            if (this.allEmpty) {
                this._ctx.log(this._ctx.t('log', 'log_ammo_empty'), 'danger');
                this._ctx.bus.emit(GameEvents.TOAST, this._ctx.t('hud', 'no_ammo_title'), 'danger');
                st.flags['ammo_exhausted'] = true;
                this._ctx.systems.resource.addMorale(-6);
            }
        }
        if (source) Logger.d('弹药消耗', ammoId, n, '剩余', pool.left, '来源', source);
        return true;
    }

    /**
     * ★ 硬规则拦截：任何补给弹药的请求都被拒绝。
     * 保留方法是为了让调用点显式表达意图并留下日志。
     */
    public grant(ammoId: string, count: number): boolean {
        Logger.w('[硬规则] 拒绝弹药补给请求：', ammoId, count, '—— 弹药不可再生');
        this._ctx.log('弹药不可再生。这一点不会因为任何事件而改变。', 'system');
        return false;
    }

    /** 事件中的「卡壳未击发子弹回收」例外：不增加总量，只把已消耗退回（总量不变） */
    public refundSpent(ammoId: string, count: number): boolean {
        const pool = this._ctx.state.ammo[ammoId];
        if (!pool) return false;
        const n = Math.min(Math.floor(count), pool.used);
        if (n <= 0) return false;
        pool.used -= n;
        pool.left += n;
        this._ctx.state.stats.ammoUsed = Math.max(0, this._ctx.state.stats.ammoUsed - n);
        this._ctx.bus.emit(GameEvents.AMMO_CHANGED, ammoId, pool.left, pool.total);
        return true;
    }

    /** 开枪：扣弹药 + 产生枪声，返回是否成功 */
    public fire(weaponId: string, shooterName = ''): boolean {
        const ctx = this._ctx;
        const weapon = ctx.idx.weapon.get(weaponId);
        if (!weapon) return false;
        if (this.left(weapon.ammoType) < 1) {
            ctx.toast('没有子弹了。', 'warn');
            return false;
        }
        if (!this.consume(weapon.ammoType, 1, 'fire')) return false;
        const noise = ctx.cfg.balance.ammo.noisePerShot[weaponId] || weapon.noise || 5;
        this.addNoise(noise * ctx.systems.modifier.mul('noiseMul', undefined));
        ctx.state.stats.shotsFired++;
        ctx.bus.emit(GameEvents.FIRED_SHOT, weaponId, noise, shooterName);
        return true;
    }

    /* ------------------------------------------------------------ 枪声 */

    public addNoise(v: number): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const max = ctx.cfg.balance.ammo.noiseMax;
        st.noise = Math.min(max, Math.max(0, st.noise + v));
        st.noisePeak = Math.max(st.noisePeak, st.noise);
        ctx.bus.emit(GameEvents.NOISE_CHANGED, st.noise);
        this._checkConsequences();
    }

    private _checkConsequences(): void {
        const ctx = this._ctx;
        const cfg = ctx.cfg.balance.ammo;
        for (const c of cfg.consequences) {
            if (ctx.state.noise >= c.threshold && !this._lastConsequence[c.id]) {
                this._lastConsequence[c.id] = true;
                ctx.state.stats.gunshotAlerts++;
                ctx.log(c.desc, 'danger');
                ctx.bus.emit(GameEvents.TOAST, c.desc, 'danger');
                ctx.systems.effect.apply(c.effects, 'noise');
            } else if (ctx.state.noise < c.threshold * 0.6) {
                this._lastConsequence[c.id] = false;
            }
        }
    }

    /** 枪声对敌军的吸引加成（0~1） */
    public attractBonus(): number {
        const cfg = this._ctx.cfg.balance.ammo;
        return (this._ctx.state.noise / Math.max(1, cfg.noiseMax)) * cfg.attractRadiusBonusPerNoise;
    }

    /** 枪声警报等级：0 静 / 1 警 / 2 危 */
    public alarmLevel(): number {
        const cfg = this._ctx.cfg.balance.ammo;
        const n = this._ctx.state.noise;
        if (n >= cfg.noiseReinforceThreshold) return 2;
        if (n >= cfg.noiseAlarmThreshold) return 1;
        return 0;
    }

    private _onHourTick(): void {
        const cfg = this._ctx.cfg.balance.ammo;
        const st = this._ctx.state;
        if (st.noise > 0) {
            st.noise = Math.max(0, st.noise - cfg.noiseDecayPerHour);
            this._ctx.bus.emit(GameEvents.NOISE_CHANGED, st.noise);
        }
    }

    private _onDayBegin(): void {
        const cfg = this._ctx.cfg.balance.ammo;
        const st = this._ctx.state;
        st.noise = Math.max(0, st.noise - cfg.noiseDecayPerDay);
        this._ctx.bus.emit(GameEvents.NOISE_CHANGED, st.noise);
    }
}
