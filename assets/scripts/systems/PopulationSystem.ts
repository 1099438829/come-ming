/**
 * systems/PopulationSystem.ts
 * ---------------------------------------------------------------------------
 * 人口系统：流民接纳、人口结构（壮丁/妇孺/老弱）、容量、逃亡、饥荒减员。
 * 「收流民」是核心循环第一环。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { clamp } from './ResourceSystem';

export class PopulationSystem {
    private _ctx = GameContext.I;

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.BUILDING_CHANGED, this._onBuildingChanged, this);
    }

    /** 人口容量 = 基础 + 民居/流民棚/聚义堂加成 */
    public capacity(): number {
        const ctx = this._ctx;
        const b = ctx.cfg.balance.population;
        let cap = b.maxPopBase;
        const houses = ctx.systems.cond.countBuilding('house');
        const hovels = ctx.systems.cond.countBuilding('hovels');
        cap += houses * b.popPerHouse + hovels * b.popPerHovel;
        cap += ctx.systems.modifier.get('capacity', 'pop', 0);
        return Math.floor(cap);
    }

    public get total(): number { return this._ctx.state.population.total; }
    public get soldiers(): number { return this._ctx.state.population.soldiers; }
    /** 可编练为乡勇的壮丁（未计入士兵） */
    public get ableFree(): number {
        const p = this._ctx.state.population;
        return Math.max(0, p.able - p.soldiers);
    }

    /** 接纳流民：按比例分配壮丁/妇孺/老弱 */
    public addRefugees(count: number, source = ''): number {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.population;
        const cap = this.capacity();
        const room = Math.max(0, cap - st.population.total);
        const actual = Math.min(Math.floor(count), room);
        if (actual <= 0) {
            ctx.toast('寨中已满容，无处安置新来的人。', 'warn');
            return 0;
        }
        const able = Math.max(1, Math.round(actual * b.ableRatioPerRefugee));
        const weak = Math.max(0, Math.round(actual * b.weakRatioPerRefugee));
        const old = Math.max(0, actual - able - weak);
        st.population.able += able;
        st.population.weak += weak;
        st.population.old += old;
        st.population.total += actual;
        st.resources['pop'] = st.population.total;
        st.stats.refugeesJoined += actual;
        ctx.bus.emit(GameEvents.POPULATION_CHANGED, st.population.total);
        ctx.bus.emit(GameEvents.REFUGEES_JOINED, actual, source);
        ctx.log(`收留流民 ${actual} 口（${source || '来投'}）。`, 'pop');
        return actual;
    }

    /** 减员（饥荒、疫病、战斗） */
    public kill(count: number, reason = ''): number {
        const ctx = this._ctx;
        const st = ctx.state;
        let left = Math.floor(count);
        if (left <= 0) return 0;
        let killed = 0;
        // 先减老弱，再减妇孺，最后壮丁
        const take = (key: 'old' | 'weak' | 'able'): void => {
            if (left <= 0) return;
            const can = Math.min(st.population[key], left);
            st.population[key] -= can;
            left -= can;
            killed += can;
        };
        take('old'); take('weak'); take('able');
        st.population.total = Math.max(0, st.population.total - killed);
        st.resources['pop'] = st.population.total;
        st.stats.popLost += killed;
        if (killed > 0) {
            ctx.bus.emit(GameEvents.POPULATION_CHANGED, st.population.total);
            ctx.bus.emit(GameEvents.UI_REFRESH);
            if (reason) ctx.log(`${reason}，寨中少了 ${killed} 口人。`, 'danger');
        }
        return killed;
    }

    /** 饥荒减员 */
    public starve(severity: number): void {
        this.kill(severity, '断粮');
    }

    /** 人口逃亡（士气崩溃时） */
    public desert(count: number): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.population;
        if (st.time.day - st.lastDesertDay < b.desertCooldownDays) return;
        st.lastDesertDay = st.time.day;
        const n = this.kill(count, '有人夜里翻墙走了');
        if (n > 0) {
            ctx.bus.emit(GameEvents.POP_DESERTED, n);
            ctx.systems.resource.addMorale(-1.5);
        }
    }

    /** 可训练的壮丁是否足够 */
    public canTrainUnit(): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.population;
        const trainedToday = st.counters['trainedToday'] || 0;
        if (trainedToday >= b.maxTrainPerDay) return false;
        return this.ableFree >= 1;
    }

    /** 训练一名乡勇占用一个壮丁 */
    public consumeAbleForSoldier(): boolean {
        const p = this._ctx.state.population;
        if (this.ableFree < 1) return false;
        p.soldiers += 1;
        this._ctx.bus.emit(GameEvents.POPULATION_CHANGED, p.total);
        return true;
    }

    /** 乡勇阵亡：士兵数回落，壮丁减员 */
    public loseSoldier(n: number): void {
        const st = this._ctx.state;
        const k = Math.min(st.population.soldiers, Math.floor(n));
        st.population.soldiers -= k;
        st.population.able = Math.max(0, st.population.able - k);
        st.population.total = Math.max(0, st.population.total - k);
        st.resources['pop'] = st.population.total;
        st.stats.popLost += k;
        this._ctx.bus.emit(GameEvents.POPULATION_CHANGED, st.population.total);
    }

    /* ------------------------------------------------------------ 日结 */

    private _onDayBegin(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance;

        st.counters['trainedToday'] = 0;

        // 自然逃亡（士气过低）
        const th = this._moraleThreshold();
        if (th.effects.desertPerDay > 0 && ctx.rng.chance(0.5)) {
            this.desert(th.effects.desertPerDay);
        }

        // 流民来投判定
        this._tryRefugees();

        st.resources['pop'] = st.population.total;
        ctx.bus.emit(GameEvents.POPULATION_CHANGED, st.population.total);
    }

    /** 士气区间 */
    public _moraleThreshold(): { effects: { desertPerDay: number; combatMul: number } } {
        const th = this._ctx.cfg.balance.morale.thresholds;
        const m = this._ctx.state.morale;
        for (const t of th) if (m <= t.max) return t;
        return th[th.length - 1];
    }

    /** 战斗系数（受士气影响） */
    public combatMul(): number {
        return clamp(this._moraleThreshold().effects.combatMul, 0.4, 1.5);
    }

    /** 流民来投：受声望、建筑、粮食、政策影响 */
    private _tryRefugees(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.population;
        if (st.time.day - st.lastRefugeeDay < b.refugeeMinGapDays) return;

        let chance = b.refugeeArrivalBaseChance + ctx.systems.modifier.get('refugeeChance', undefined, 0);
        chance += clamp(st.renown, -50, 80) * 0.004;
        chance += clamp((st.factions['refugee'] || 0), -50, 60) * 0.003;
        // 有粮才有人来；缺粮则无人肯来
        const grainPer = st.resources['grain'] / Math.max(1, st.population.total);
        if (grainPer < 1.2) chance *= 0.35;
        if (st.flags['closed_gate_policy'] === true) chance *= 0.5;
        if (this.capacity() - st.population.total < 2) chance *= 0.2;
        chance = clamp(chance, 0, 0.92);

        if (!ctx.rng.chance(chance)) return;

        st.lastRefugeeDay = st.time.day;
        const base = ctx.rng.int(2, 6);
        const bonus = ctx.systems.modifier.get('refugeeSize', undefined, 0);
        const renownBonus = Math.floor(clamp(st.renown, 0, 100) / 25);
        const count = base + Math.floor(bonus) + renownBonus;
        ctx.bus.emit(GameEvents.REFUGEES_ARRIVED, count);
    }

    private _onBuildingChanged(): void {
        // 容量变化可能影响人口上限（不强制裁人，但 UI 会显示超容）
        this._ctx.bus.emit(GameEvents.POPULATION_CHANGED, this._ctx.state.population.total);
    }
}
