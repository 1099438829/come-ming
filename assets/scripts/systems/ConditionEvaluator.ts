/**
 * systems/ConditionEvaluator.ts
 * ---------------------------------------------------------------------------
 * 统一条件解释器。事件、对话、任务、NPC 出场、结局全部用同一套条件语义，
 * 配置表只写数据，不写逻辑。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { Cond, TypedCond } from '../data/ConfigTypes';

export class ConditionEvaluator {
    private _ctx = GameContext.I;

    public init(): void { /* 无状态 */ }

    /**
     * 求值：cond 为空视为恒真。
     * 同时接受两种写法：
     *   完整式  { type: 'all', conds: [...] }
     *   简写式  { all: [...] } / { any: [...] } / { not: {...} }   ← 配置表常用，更易读
     */
    public check(cond: Cond | undefined | null): boolean {
        if (!cond) return true;
        const ctx = this._ctx;
        const st = ctx.state;
        if (!st) return false;

        // 简写式归一化
        const raw = cond as unknown as { type?: string; all?: Cond[]; any?: Cond[]; not?: Cond };
        if (!raw.type) {
            if (Array.isArray(raw.all)) return raw.all.every((c) => this.check(c));
            if (Array.isArray(raw.any)) return raw.any.some((c) => this.check(c));
            if (raw.not) return !this.check(raw.not);
            return false;
        }

        const c = cond as TypedCond;
        switch (c.type) {
            case 'always': return true;
            case 'all': return c.conds.every((x) => this.check(x));
            case 'any': return c.conds.some((x) => this.check(x));
            case 'not': return !this.check(c.cond);

            case 'day':
                return inRange(st.time.day, c.min, c.max);

            case 'season':
                return c.in.indexOf(ctx.systems.time.seasonName) >= 0;

            case 'resource': {
                const v = st.resources[c.target] || 0;
                return inRange(v, c.min, c.max);
            }

            case 'morale':
                return inRange(st.morale, c.min, c.max);

            case 'renown': {
                const v = c.target ? (st.factions[c.target] || 0) : st.renown;
                return inRange(v, c.min, c.max);
            }

            case 'building': {
                const n = this.countBuilding(c.target);
                return n >= (c.min === undefined ? 1 : c.min);
            }

            case 'tech':
                return st.techs.indexOf(c.target) >= 0;

            case 'npc': {
                const list = st.npcs.filter((n) => n.defId === c.target);
                const state = c.state || 'alive';
                if (state === 'dead') return list.some((n) => !n.alive);
                if (state === 'present') return list.some((n) => n.alive && n.present);
                return list.some((n) => n.alive);
            }

            case 'affinity': {
                const n = st.npcs.find((x) => x.defId === c.target && x.alive);
                if (!n) return false;
                return inRange(n.affinity, c.min, c.max);
            }

            case 'flag': {
                const v = st.flags[c.target];
                let ok = c.value === undefined ? !!v : v === c.value;
                if (ok && c.and) ok = this.check(c.and);
                if (!ok && c.or) ok = this.check(c.or);
                return ok;
            }

            case 'ammo': {
                let v = 0;
                if (c.target) v = st.ammo[c.target] ? st.ammo[c.target].left : 0;
                else for (const k in st.ammo) v += st.ammo[k].left;
                return inRange(v, c.min, c.max);
            }

            case 'population':
                return inRange(st.population.total, c.min, c.max);

            case 'units':
                return (st.units[c.target] || 0) >= (c.min === undefined ? 1 : c.min);

            case 'unitsTotal':
                return st.population.soldiers >= (c.min === undefined ? 1 : c.min);

            case 'counter': {
                const v = this.counter(c.target);
                return v >= (c.min === undefined ? 1 : c.min);
            }

            case 'random':
                return ctx.rng.chance(c.chance);

            case 'endingScore':
                return (st.endingScore[c.target] || 0) >= c.min;

            case 'questDone': {
                const q = st.quests[c.target];
                return !!q && q.status === 'done';
            }

            default:
                return false;
        }
    }

    /** 建筑已建成数量 */
    public countBuilding(defId: string): number {
        let n = 0;
        for (const b of this._ctx.state.buildings) if (b.built && b.defId === defId) n++;
        return n;
    }

    /** 计数器：优先 counters，其次 stats */
    public counter(key: string): number {
        const st = this._ctx.state;
        if (st.counters[key] !== undefined) return st.counters[key];
        const stats = st.stats as unknown as { [k: string]: number };
        if (stats[key] !== undefined) return stats[key];
        return 0;
    }
}

function inRange(v: number, min?: number, max?: number): boolean {
    if (min !== undefined && v < min) return false;
    if (max !== undefined && v > max) return false;
    return true;
}
