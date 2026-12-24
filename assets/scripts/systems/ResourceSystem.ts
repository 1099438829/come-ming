/**
 * systems/ResourceSystem.ts
 * ---------------------------------------------------------------------------
 * 资源系统：粮食、水源、木料、铁矿、草药、人口、士气。
 * 负责容量、每日产出与消耗、口粮制度、损耗、饥荒与士气联动。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { CostMap, RationDef } from '../data/ConfigTypes';

export class ResourceSystem {
    private _ctx = GameContext.I;
    /** 每资源的每日产出速率（含季节、科技、NPC 加成），供 UI 显示 */
    private _rates: { [id: string]: number } = {};

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.BUILDING_CHANGED, this._recalcRates, this);
        bus.on(GameEvents.TECH_FINISHED, this._recalcRates, this);
        bus.on(GameEvents.NPC_ARRIVED, this._recalcRates, this);
        bus.on(GameEvents.NPC_DIED, this._recalcRates, this);
        bus.on(GameEvents.POPULATION_CHANGED, this._recalcRates, this);
        bus.on(GameEvents.RESOURCE_RATE_CHANGED, this._recalcRates, this);
        this._recalcRates();
    }

    /* ------------------------------------------------------------ 读写 */

    public get(id: string): number {
        return this._ctx.state.resources[id] || 0;
    }

    public get morale(): number { return this._ctx.state.morale; }

    /** 资源上限（基础 + 建筑/科技加成） */
    public capOf(id: string): number {
        const def = this._ctx.idx.resource.get(id);
        const base = def ? def.baseCap : 9999;
        if (id === 'morale') return this._ctx.cfg.balance.morale.max;
        if (id === 'pop') return this._ctx.systems.population.capacity();
        return base + this._ctx.systems.modifier.get('capacity', id, 0);
    }

    /** 增减资源（自动夹在 [0, cap]），返回是否生效 */
    public add(id: string, delta: number, source = ''): boolean {
        const st = this._ctx.state;
        if (st.resources[id] === undefined) return false;
        const before = st.resources[id];
        const cap = this.capOf(id);
        let after = before + delta;
        if (id === 'morale') {
            const m = this._ctx.cfg.balance.morale;
            after = clamp(after, m.min, m.max);
        } else if (delta > 0) {
            after = Math.min(after, cap);
        } else {
            after = Math.max(0, after);
        }
        if (Math.abs(after - before) < 1e-6) return false;
        st.resources[id] = round2(after);
        if (id === 'morale') st.morale = st.resources[id];
        this._ctx.bus.emit(GameEvents.RESOURCE_CHANGED, id, st.resources[id], round2(after - before), source);
        return true;
    }

    public addMorale(delta: number): void {
        const m = this._ctx.cfg.balance.morale;
        const st = this._ctx.state;
        const before = st.morale;
        st.morale = round2(clamp(before + delta, m.min, m.max));
        st.resources['morale'] = st.morale;
        if (st.morale !== before) this._ctx.bus.emit(GameEvents.MORALE_CHANGED, st.morale, round2(st.morale - before));
    }

    /** 是否付得起 */
    public canAfford(cost: CostMap | undefined, mul = 1): boolean {
        if (!cost) return true;
        for (const k in cost) {
            if (this.get(k) < cost[k] * mul - 1e-6) return false;
        }
        return true;
    }

    /** 扣除成本（不足则返回 false 且不扣） */
    public spend(cost: CostMap | undefined, mul = 1, source = ''): boolean {
        if (!cost) return true;
        if (!this.canAfford(cost, mul)) return false;
        for (const k in cost) {
            const v = cost[k] * mul;
            if (v > 0) this.add(k, -v, source);
        }
        return true;
    }

    /** 缺什么（用于 UI 提示） */
    public missing(cost: CostMap | undefined, mul = 1): string[] {
        const out: string[] = [];
        if (!cost) return out;
        for (const k in cost) {
            if (this.get(k) < cost[k] * mul) {
                const def = this._ctx.idx.resource.get(k);
                out.push(`${def ? def.name : k} ${Math.ceil(cost[k] * mul - this.get(k))}`);
            }
        }
        return out;
    }

    /* ------------------------------------------------------------ 口粮 */

    public get ration(): RationDef {
        const list = this._ctx.cfg.balance.consumption.rations;
        return list.find((r) => r.id === this._ctx.state.ration) || list[0];
    }

    public setRation(id: string): boolean {
        const list = this._ctx.cfg.balance.consumption.rations;
        if (!list.find((r) => r.id === id)) return false;
        this._ctx.state.ration = id;
        this._ctx.bus.emit(GameEvents.RATION_CHANGED, id);
        this._recalcRates();
        return true;
    }

    public listRations(): RationDef[] { return this._ctx.cfg.balance.consumption.rations; }

    /* ------------------------------------------------------- 产出与消耗 */

    /** 每日产出（建筑 × 季节 × 科技 × NPC） */
    private _production(id: string): number {
        let total = 0;
        const ctx = this._ctx;
        const st = ctx.state;
        const season = ctx.systems.time.seasonMod;
        for (const b of st.buildings) {
            if (!b.built) continue;
            const def = ctx.idx.building.get(b.defId);
            if (!def) continue;
            // 建筑损毁过半则产出下降
            const hpRatio = b.maxHp > 0 ? clamp(b.hp / b.maxHp, 0, 1) : 1;
            const efficiency = hpRatio < 0.4 ? 0.35 : (hpRatio < 0.75 ? 0.75 : 1);
            for (const e of def.effects) {
                if (e.type !== 'produce' || e.target !== id) continue;
                let v = typeof e.value === 'number' ? e.value : 0;
                if (e.seasonScale === 'farm') v *= season.farm;
                total += v * efficiency;
            }
        }
        // 全局倍率
        total *= ctx.systems.modifier.mul('produceMul', id);
        // 水源受旱情影响
        if (id === 'water') total *= (1 - ctx.systems.modifier.get('droughtReduce', undefined, 0) * 0);
        return round2(total);
    }

    /** 每日消耗 */
    private _consumption(id: string): number {
        const ctx = this._ctx;
        const b = ctx.cfg.balance;
        const st = ctx.state;
        const season = ctx.systems.time.seasonMod;
        const consDef = b.consumption.perPopPerDay[id];
        if (consDef === undefined) return 0;

        const ration = this.ration;
        const soldiers = st.population.soldiers;
        const civilians = Math.max(0, st.population.total - soldiers);
        let need = civilians * consDef;
        const garrisonDef = b.consumption.garrisonPerSoldierPerDay[id];
        if (garrisonDef !== undefined) need += soldiers * garrisonDef;
        else need += soldiers * consDef * 0.6;

        if (id === 'grain') {
            need *= ration.grainMul;
            if (ration.soldierMul) need += soldiers * consDef * (ration.soldierMul - 1);
        }
        need *= season.consumption;
        // 损耗（仓储技术可降低）
        const lossReduce = clamp(ctx.systems.modifier.get('storageLossReduce', undefined, 0), 0, 0.9);
        need += this.get(id) * 0.01 * (1 - lossReduce);
        return round2(need);
    }

    /** 刷新速率表（供 UI 显示 +/-） */
    public recalcRates(): void { this._recalcRates(); }

    private _recalcRates(): void {
        const list = this._ctx.cfg.resources.resources;
        const rates: { [id: string]: number } = {};
        for (const r of list) {
            if (r.id === 'pop' || r.id === 'morale') { rates[r.id] = 0; continue; }
            rates[r.id] = round2(this._production(r.id) - this._consumption(r.id));
        }
        this._rates = rates;
        this._ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /** 资源短名（粮/水/木…） */
    public shortOf(id: string): string {
        const def = this._ctx.idx.resource.get(id);
        if (def) return def.short;
        const sp = this._ctx.cfg.resources.specials.find((x) => x.id === id);
        return sp ? sp.name : id;
    }

    /** 资源全名 */
    public nameOf(id: string): string {
        const def = this._ctx.idx.resource.get(id);
        if (def) return def.name;
        const sp = this._ctx.cfg.resources.specials.find((x) => x.id === id);
        return sp ? sp.name : id;
    }

    /** 数值文本：整数显示 */
    public textOf(id: string): string {
        return `${this.shortOf(id)} ${Math.floor(this.get(id))}`;
    }

    /** 花费文本（供面板统一展示） */
    public costText(cost: { [k: string]: number } | undefined): string {
        if (!cost) return '';
        const parts: string[] = [];
        for (const k in cost) parts.push(`${this.shortOf(k)} ${cost[k]}`);
        return parts.join('　');
    }

    public rateOf(id: string): number { return this._rates[id] || 0; }
    public get rates(): { [id: string]: number } { return this._rates; }

    /* ------------------------------------------------------------ 日结 */

    private _onDayBegin(): void {
        this._recalcRates();
        const st = this._ctx.state;
        const ctx = this._ctx;
        const b = ctx.cfg.balance;

        let starving = false;
        let thirsty = false;

        for (const r of ctx.cfg.resources.resources) {
            if (r.id === 'pop' || r.id === 'morale') continue;
            const prod = this._production(r.id);
            const cons = this._consumption(r.id);
            if (prod > 0) this.add(r.id, prod, 'produce');
            if (cons > 0) {
                if (this.get(r.id) >= cons) {
                    this.add(r.id, -cons, 'consume');
                } else {
                    // 不足：扣光并触发惩罚
                    this.add(r.id, -this.get(r.id), 'consume');
                    if (r.id === 'grain') starving = true;
                    if (r.id === 'water') thirsty = true;
                }
            }
        }

        // 士气：口粮 + 城墙 + 饥渴
        let moraleDelta = this.ration.moralePerDay + ctx.systems.modifier.get('moralePerDay', undefined, 0);
        moraleDelta += ctx.systems.modifier.get('morale', undefined, 0) * 0; // morale 为一次性加成，不日结
        const wallTier = ctx.systems.modifier.get('wallTier', undefined, 0);
        moraleDelta += wallTier * b.morale.wallBonusPerTier * 0.25;

        if (starving) {
            moraleDelta -= b.morale.starvePenaltyPerDay;
            ctx.bus.emit(GameEvents.STARVING, 'grain');
            ctx.log('仓中无粮，今日有人饿着肚子上墙。', 'danger');
            ctx.systems.population.starve(1);
        }
        if (thirsty) {
            moraleDelta -= b.morale.thirstPenaltyPerDay;
            ctx.bus.emit(GameEvents.STARVING, 'water');
            ctx.log('井里打不上水了。', 'danger');
            ctx.systems.population.starve(1);
        }
        this.addMorale(moraleDelta);

        // 声望日结（部分 NPC/建筑提供每日声望）
        const factions = ctx.cfg.resources.factions;
        for (const f of factions) {
            const per = ctx.systems.modifier.get('renown', f.id, 0);
            if (per > 0 && this._isDailyRenown(f.id)) ctx.systems.renown.add(per * 0.1, f.id);
        }

        ctx.bus.emit(GameEvents.RESOURCE_RATE_CHANGED);
        st.stats.daysSurvived = st.time.day;
    }

    private _isDailyRenown(faction: string): boolean {
        // NPC bonuses 中的 renown 视为每日微量
        const st = this._ctx.state;
        for (const n of st.npcs) {
            if (!n.alive || !n.present) continue;
            const def = this._ctx.idx.npc.get(n.defId);
            if (!def) continue;
            for (const b of def.bonuses) {
                if (b.type === 'renown' && b.target === faction) return true;
            }
        }
        return false;
    }
}

export function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : (v > hi ? hi : v); }
export function round2(v: number): number { return Math.round(v * 100) / 100; }
