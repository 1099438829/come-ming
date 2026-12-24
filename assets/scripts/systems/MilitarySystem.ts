/**
 * systems/MilitarySystem.ts
 * ---------------------------------------------------------------------------
 * 军事系统：训练乡勇、编制、本土军械改良、战力评分。
 * 「训练乡勇 → 改良本土军械」是核心循环的一环。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UnitDef } from '../data/ConfigTypes';

export interface TrainOption { def: UnitDef; can: boolean; reason: string; cost: { [k: string]: number }; hours: number }

export class MilitarySystem {
    private _ctx = GameContext.I;

    public init(): void {
        this._ctx.bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
    }

    public countOf(unitId: string): number { return this._ctx.state.units[unitId] || 0; }

    public get totalUnits(): number {
        let n = 0;
        const u = this._ctx.state.units;
        for (const k in u) n += u[k];
        return n;
    }

    /** 单位解锁与训练条件 */
    public trainOption(unitId: string): TrainOption | null {
        const ctx = this._ctx;
        const def = ctx.idx.unit.get(unitId);
        if (!def) return null;
        let can = true;
        let reason = '';
        if (!ctx.systems.tech.isUnitUnlocked(unitId)) {
            can = false;
            if (def.requiresTech && !ctx.systems.tech.has(def.requiresTech)) {
                const t = ctx.idx.tech.get(def.requiresTech);
                reason = `需研发「${t ? t.name : def.requiresTech}」`;
            } else if (def.requiresBuilding) {
                const b = ctx.idx.building.get(def.requiresBuilding);
                reason = `需建成「${b ? b.name : def.requiresBuilding}」`;
            } else reason = '未解锁';
        }
        if (can && !ctx.systems.population.canTrainUnit()) { can = false; reason = '壮丁不足或今日已训满'; }
        if (can && !ctx.systems.resource.canAfford(def.trainCost)) {
            can = false;
            reason = '物料不足：' + ctx.systems.resource.missing(def.trainCost).join('、');
        }
        return { def, can, reason, cost: def.trainCost, hours: this.trainHours(def) };
    }

    public trainOptions(): TrainOption[] {
        return this._ctx.cfg.units.units
            .map((u) => this.trainOption(u.id))
            .filter((x): x is TrainOption => !!x);
    }

    public trainHours(def: UnitDef): number {
        const ctx = this._ctx;
        let speed = 1 + ctx.systems.modifier.get('trainSpeed', undefined, 0);
        if (ctx.systems.building.has('drill_ground')) speed += 0.2;
        return Math.max(1, Math.round(def.trainHours / Math.max(0.3, speed)));
    }

    /** 开始训练 */
    public train(unitId: string, count = 1): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const op = this.trainOption(unitId);
        if (!op) return false;
        let done = 0;
        for (let i = 0; i < count; i++) {
            if (!op.can) break;
            if (!ctx.systems.resource.spend(op.def.trainCost, 1, 'train')) break;
            if (!ctx.systems.population.consumeAbleForSoldier()) break;
            st.trainQueue.push({ unitId, leftHours: op.hours });
            st.counters['trainedToday'] = (st.counters['trainedToday'] || 0) + 1;
            done++;
        }
        if (done > 0) {
            ctx.bus.emit(GameEvents.UNITS_CHANGED);
            ctx.log(`编练「${op.def.name}」×${done}。`, 'military');
        } else if (!op.can) {
            ctx.toast(op.reason, 'warn');
        }
        return done > 0;
    }

    /** 直接增加/减少单位（事件与战斗结算用） */
    public addUnit(unitId: string, count: number): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = ctx.idx.unit.get(unitId);
        if (!def) return false;
        const before = st.units[unitId] || 0;
        const after = Math.max(0, before + count);
        if (count > 0) {
            const able = ctx.systems.population.ableFree;
            const canAdd = Math.min(count, able);
            if (canAdd <= 0) return false;
            st.units[unitId] = before + canAdd;
            st.population.soldiers += canAdd;
        } else {
            st.units[unitId] = after;
            const lost = before - after;
            if (lost > 0) ctx.systems.population.loseSoldier(lost);
        }
        ctx.bus.emit(GameEvents.UNITS_CHANGED);
        ctx.bus.emit(GameEvents.POPULATION_CHANGED, st.population.total);
        return true;
    }

    /** 战斗减员 */
    public loseUnits(unitId: string, count: number): number {
        const st = this._ctx.state;
        const before = st.units[unitId] || 0;
        const lost = Math.min(before, Math.max(0, Math.floor(count)));
        if (lost <= 0) return 0;
        st.units[unitId] = before - lost;
        this._ctx.systems.population.loseSoldier(lost);
        this._ctx.bus.emit(GameEvents.UNITS_CHANGED);
        return lost;
    }

    private _onHourTick(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (st.trainQueue.length === 0) return;
        for (let i = st.trainQueue.length - 1; i >= 0; i--) {
            const t = st.trainQueue[i];
            t.leftHours -= 1;
            if (t.leftHours <= 0) {
                const def = ctx.idx.unit.get(t.unitId);
                st.units[t.unitId] = (st.units[t.unitId] || 0) + 1;
                st.trainQueue.splice(i, 1);
                ctx.bus.emit(GameEvents.UNIT_TRAINED, t.unitId);
                ctx.bus.emit(GameEvents.UNITS_CHANGED);
                ctx.log(`一名「${def ? def.name : t.unitId}」成伍。`, 'military');
            }
        }
    }

    /** 军力评分（战斗自动结算与敌军规模评估用） */
    public power(): number {
        const ctx = this._ctx;
        const st = ctx.state;
        let p = 0;
        for (const k in st.units) {
            const def = ctx.idx.unit.get(k);
            if (!def) continue;
            p += st.units[k] * (def.atk * 1.2 + def.hp * 0.25 + def.def * 1.5) * (1 + def.range * 0.04);
        }
        p *= 1 + ctx.systems.modifier.get('militiaPower', undefined, 0);
        p *= ctx.systems.population.combatMul();
        // 城防加成
        p += ctx.systems.building.defenseValue * 3.2;
        // 特战小队
        for (const m of st.squad) {
            if (!m.alive) continue;
            const op = ctx.idx.operator.get(m.id);
            if (op) p += op.atk * 2.4 + op.hp * 0.3;
        }
        return Math.round(p);
    }

    /** 远程火力（弓弩优先策略的量化值） */
    public rangedPower(): number {
        const ctx = this._ctx;
        const st = ctx.state;
        let p = 0;
        for (const k in st.units) {
            const def = ctx.idx.unit.get(k);
            if (!def || !def.ranged) continue;
            let v = st.units[k] * def.atk * (1 + (def.wallBonus || 1) * 0.2);
            if (def.projectile === 'arrow' || def.projectile === 'bolt') v *= 1 + ctx.systems.modifier.get('arrowDamage', undefined, 0);
            if (def.projectile === 'shell') v *= 1 + ctx.systems.modifier.get('cannonDamage', undefined, 0);
            p += v;
        }
        return Math.round(p);
    }

    /** 弓弩箭矢储备（每场战斗由 units.ammoPerBattle 汇总） */
    public arrowStock(): number {
        let n = 0;
        const st = this._ctx.state;
        for (const k in st.units) {
            const def = this._ctx.idx.unit.get(k);
            if (!def || !def.ranged || !def.ammoPerBattle) continue;
            if (def.projectile === 'shell') continue;
            n += st.units[k] * def.ammoPerBattle;
        }
        return n;
    }

    /** 土炮组数量 */
    public cannonCount(): number { return this.countOf('cannon_crew'); }

    /** 各兵种构成（供 UI 显示） */
    public composition(): { def: UnitDef; count: number }[] {
        const out: { def: UnitDef; count: number }[] = [];
        for (const def of this._ctx.cfg.units.units) {
            const c = this.countOf(def.id);
            if (c > 0) out.push({ def, count: c });
        }
        return out;
    }
}
