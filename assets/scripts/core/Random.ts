/**
 * core/Random.ts
 * ---------------------------------------------------------------------------
 * 可存档的确定性伪随机数发生器（mulberry32）。
 * 种子与调用计数写入存档，读档后随机序列可复现，保证「读档不洗点」。
 * ---------------------------------------------------------------------------
 */
export class Random {
    private _seed: number;
    private _count = 0;

    constructor(seed = 1628) { this._seed = seed >>> 0; }

    public get seed(): number { return this._seed; }
    public get count(): number { return this._count; }

    /** 从存档恢复 */
    public restore(seed: number, count: number): void {
        this._seed = seed >>> 0;
        this._count = 0;
        for (let i = 0; i < count; i++) this.next();
    }

    public next(): number {
        this._count++;
        this._seed = (this._seed + 0x6D2B79F5) >>> 0;
        let t = this._seed;
        t = Math.imul(t ^ (t >>> 15), 1 | t);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /** [min, max) 浮点 */
    public range(min: number, max: number): number { return min + (max - min) * this.next(); }
    /** [min, max] 整数 */
    public int(min: number, max: number): number { return Math.floor(this.range(min, max + 1)); }
    /** 概率判定 */
    public chance(p: number): boolean { return this.next() < p; }
    /** 数组取一 */
    public pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length) % arr.length]; }
    /** 区间 [a,b] 随机整数（loot 表格式） */
    public rangeInt(r: [number, number]): number { return this.int(r[0], r[1]); }
    /** 权重抽取 */
    public weighted<T>(items: T[], weightOf: (t: T) => number): T | null {
        if (items.length === 0) return null;
        let total = 0;
        for (const it of items) total += Math.max(0, weightOf(it));
        if (total <= 0) return items[0];
        let r = this.next() * total;
        for (const it of items) {
            r -= Math.max(0, weightOf(it));
            if (r <= 0) return it;
        }
        return items[items.length - 1];
    }
    /** 打乱（Fisher-Yates，原地） */
    public shuffle<T>(arr: T[]): T[] {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(this.next() * (i + 1));
            const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
        return arr;
    }
    /** 派生子种子（供地形等独立随机源使用） */
    public derive(salt: number): Random { return new Random((this._seed ^ (salt * 2654435761)) >>> 0); }
}

/** 全局随机源（由 GameContext 持有，此处仅提供无依赖的哈希工具） */
export function hashString(s: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}
