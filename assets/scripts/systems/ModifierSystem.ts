/**
 * systems/ModifierSystem.ts
 * ---------------------------------------------------------------------------
 * 修饰器系统：把建筑、科技、NPC、事件产生的加成统一汇总为一个可查询的数值表。
 * 所有产出倍率、战斗加成、概率加成都从这里读，避免各系统重复实现。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { Effect } from '../data/ConfigTypes';

/** 修饰器键（与配置表 effects.type 对应） */
export const ModKeys = {
    produceMul: 'produceMul',
    produceAdd: 'produceAdd',
    capacity: 'capacity',
    moralePerDay: 'moralePerDay',
    refugeeChance: 'refugeeChance',
    refugeeSize: 'refugeeSize',
    defense: 'defense',
    wallTier: 'wallTier',
    gateHp: 'gateHp',
    warningHours: 'warningHours',
    rangeBonus: 'rangeBonus',
    trainSpeed: 'trainSpeed',
    trainCap: 'trainCap',
    militiaPower: 'militiaPower',
    craftSpeed: 'craftSpeed',
    armsCraft: 'armsCraft',
    healRate: 'healRate',
    sicknessReduce: 'sicknessReduce',
    sicknessChance: 'sicknessChance',
    storageLossReduce: 'storageLossReduce',
    droughtReduce: 'droughtReduce',
    corruptionReduce: 'corruptionReduce',
    tradeRate: 'tradeRate',
    techSpeed: 'techSpeed',
    arrowDamage: 'arrowDamage',
    cannonDamage: 'cannonDamage',
    trapPower: 'trapPower',
    wallHpMul: 'wallHpMul',
    buildSpeed: 'buildSpeed',
    noisePerBattle: 'noisePerBattle',
    noiseMul: 'noiseMul',
    recruitCap: 'recruitCap',
    jobs: 'jobs',
    unitUnlock: 'unitUnlock',
    unlockBuilding: 'unlockBuilding',
    unlockUnit: 'unlockUnit',
    tradeUnlock: 'tradeUnlock',
} as const;

interface ModBucket { [key: string]: number }

/** 永久加成在 state.counters 中的键前缀 */
export const PERM_PREFIX = 'perm:';

export class ModifierSystem {
    private _ctx = GameContext.I;
    /** 静态加成：由建筑/科技/NPC 重新聚合 */
    private _static: ModBucket = {};
    /** 永久加成：来自事件/抉择/死亡连锁，持久化在 state.counters 中 */
    private _perm: ModBucket = {};
    /** 限时加成：来自事件效果，到期自动失效 */
    private _timed: ModBucket = {};
    private _dirty = true;

    public init(): void { this.rebuild(); }

    /** 标记需要重算（建筑/科技/NPC 变化时调用） */
    public markDirty(): void { this._dirty = true; }

    /** 重算静态加成：扫描已建成建筑、已研发科技、在世 NPC */
    public rebuild(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (!st) return;
        const s: ModBucket = {};

        /* 建筑 */
        for (const b of st.buildings) {
            if (!b.built) continue;
            const def = ctx.idx.building.get(b.defId);
            if (!def) continue;
            for (const eff of def.effects) this._accumulate(s, eff, `b:${b.defId}`);
        }
        /* 科技 */
        for (const tid of st.techs) {
            const def = ctx.idx.tech.get(tid);
            if (!def) continue;
            for (const eff of def.effects) this._accumulate(s, eff, `t:${tid}`);
        }
        /* NPC（在世且在寨） */
        for (const n of st.npcs) {
            if (!n.alive || !n.present) continue;
            const def = ctx.idx.npc.get(n.defId);
            if (!def) continue;
            // 好感过低则不提供加成
            if (n.affinity < -10) continue;
            for (const eff of def.bonuses) this._accumulate(s, eff, `n:${n.defId}`);
        }

        this._static = s;
        this._dirty = false;
        this.rebuildPermanent();
        this._rebuildTimed();
    }

    /** 限时加成（事件给予，若干小时后消失） */
    public addTimed(key: string, value: number, hours: number, source: string): void {
        const st = this._ctx.state;
        if (!st.modifiers[key]) st.modifiers[key] = [];
        st.modifiers[key].push({ value, expireHour: st.time.totalHours + hours, source });
        this._rebuildTimed();
    }

    public addStatic(key: string, value: number): void {
        this._static[key] = (this._static[key] || 0) + value;
    }

    private _rebuildTimed(): void {
        const st = this._ctx.state;
        if (!st) return;
        const t: ModBucket = {};
        const now = st.time.totalHours;
        for (const key in st.modifiers) {
            const list = st.modifiers[key];
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i].expireHour <= now) list.splice(i, 1);
            }
            if (list.length > 0) {
                let sum = 0;
                for (const it of list) sum += it.value;
                t[key] = sum;
            } else {
                delete st.modifiers[key];
            }
        }
        this._timed = t;
    }

    /** 每小时刷新限时加成 */
    public onHourTick(): void {
        this._rebuildTimed();
    }

    private _accumulate(bucket: ModBucket, eff: Effect, _source: string): void {
        const key = eff.target ? `${eff.type}:${eff.target}` : eff.type;
        const val = typeof eff.value === 'number' ? eff.value : (eff.value === true ? 1 : 0);
        bucket[key] = (bucket[key] || 0) + val;
    }

    /**
     * 取加成值。
     * @param type 效果类型
     * @param target 目标（可空）
     * @param base 默认值
     */
    public get(type: string, target?: string, base = 0): number {
        if (this._dirty) this.rebuild();
        const key = target ? `${type}:${target}` : type;
        let v = base + (this._static[key] || 0) + (this._perm[key] || 0) + (this._timed[key] || 0);
        // 无 target 的通用键也叠加（例如 craftSpeed 与 craftSpeed:smith）
        if (target) v += (this._static[type] || 0) + (this._perm[type] || 0) + (this._timed[type] || 0);
        return v;
    }

    /** 乘积型加成：base * (1 + Σ) */
    public mul(type: string, target?: string): number {
        return 1 + this.get(type, target, 0);
    }

    /** 是否解锁（unlockBuilding / unlockUnit 类） */
    public has(type: string, target: string): boolean {
        return this.get(type, target, 0) > 0;
    }

    /** 永久加成：写入 state.counters（随存档持久化），并立即生效 */
    public grantPermanent(type: string, target: string | undefined, value: number): void {
        const key = target ? `${type}:${target}` : type;
        const st = this._ctx.state;
        if (!st) return;
        const pk = PERM_PREFIX + key;
        st.counters[pk] = (st.counters[pk] || 0) + value;
        this._perm[key] = (this._perm[key] || 0) + value;
    }

    /** 从 counters 重建永久加成（新局、读档后调用） */
    public rebuildPermanent(): void {
        const st = this._ctx.state;
        const p: ModBucket = {};
        if (st) {
            for (const k in st.counters) {
                if (k.startsWith(PERM_PREFIX)) p[k.substring(PERM_PREFIX.length)] = st.counters[k];
            }
        }
        this._perm = p;
    }
}
