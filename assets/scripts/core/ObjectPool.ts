/**
 * core/ObjectPool.ts
 * ---------------------------------------------------------------------------
 * 通用对象池 + 节点池。战斗中的单位、箭矢、飘字全部走池，避免小游戏端频繁
 * 创建销毁带来的卡顿与 GC 尖峰。
 * ---------------------------------------------------------------------------
 */
import { Node, instantiate, isValid } from 'cc';

/** 纯对象池 */
export class ObjectPool<T> {
    private _free: T[] = [];
    private _factory: () => T;
    private _reset?: (t: T) => void;
    private _max: number;

    constructor(factory: () => T, reset?: (t: T) => void, max = 128) {
        this._factory = factory;
        this._reset = reset;
        this._max = max;
    }

    public get(): T {
        const item = this._free.pop();
        if (item) { if (this._reset) this._reset(item); return item; }
        return this._factory();
    }

    public put(item: T): void {
        if (this._free.length >= this._max) return;
        this._free.push(item);
    }

    public get size(): number { return this._free.length; }
    public clear(): void { this._free.length = 0; }
}

/** 节点池：以模板节点（或构建回调）为原型 */
export class NodePoolEx {
    private _free: Node[] = [];
    private _parent: Node;
    private _factory: () => Node;
    private _max: number;

    constructor(parent: Node, factory: () => Node, max = 64) {
        this._parent = parent;
        this._factory = factory;
        this._max = max;
    }

    /** 取出一个可用节点 */
    public get(): Node {
        let n = this._free.pop();
        while (n && !isValid(n)) n = this._free.pop();
        if (!n) {
            n = this._factory();
            n.parent = this._parent;
        }
        n.active = true;
        return n;
    }

    /** 归还 */
    public put(n: Node): void {
        if (!isValid(n)) return;
        n.active = false;
        if (this._free.length >= this._max) { n.destroy(); return; }
        this._free.push(n);
    }

    /** 预热 */
    public prewarm(count: number): void {
        for (let i = 0; i < count; i++) {
            const n = this._factory();
            n.parent = this._parent;
            n.active = false;
            this._free.push(n);
        }
    }

    public clear(): void {
        for (const n of this._free) if (isValid(n)) n.destroy();
        this._free.length = 0;
    }

    public get size(): number { return this._free.length; }
}

/** 由模板节点创建节点池的便捷方法 */
export function poolFromTemplate(parent: Node, template: Node, max = 64): NodePoolEx {
    return new NodePoolEx(parent, () => instantiate(template), max);
}
