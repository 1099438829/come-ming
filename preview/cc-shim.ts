/**
 * preview/cc-shim.ts
 * ---------------------------------------------------------------------------
 * 浏览器预览用的 `cc` 模块替身。
 *
 * 工程里的 systems/ 与 data/ 本身没有任何引擎依赖，只有 core/ 的少数文件
 * （ConfigLoader / SaveSystem / Logger / ObjectPool）引用了 cc 里的几个符号。
 * 这里提供等价的最小实现，使**真实的游戏系统代码**能在浏览器里直接运行。
 *
 * 仅用于 `npm run preview` 的逻辑预览，不参与 Cocos Creator 构建。
 * ---------------------------------------------------------------------------
 */

/* --------------------------------------------------------------- 日志 */

export const log = (...a: unknown[]): void => console.log('[game]', ...a);
export const warn = (...a: unknown[]): void => console.warn('[game]', ...a);
export const error = (...a: unknown[]): void => console.error('[game]', ...a);

/* ------------------------------------------------------------ sys 能力 */

/** 浏览器外（Node 冒烟测试）或隐私模式下的内存兜底，保证读写档可验证 */
const MEM_STORE = new Map<string, string>();

export const sys = {
    /** H5 与微信小游戏都提供 localStorage；无 window 时退化为内存存储 */
    localStorage: {
        getItem(k: string): string | null {
            try {
                if (typeof window !== 'undefined' && window.localStorage) return window.localStorage.getItem(k);
            } catch { /* 隐私模式 */ }
            return MEM_STORE.has(k) ? (MEM_STORE.get(k) as string) : null;
        },
        setItem(k: string, v: string): void {
            try {
                if (typeof window !== 'undefined' && window.localStorage) { window.localStorage.setItem(k, v); return; }
            } catch { /* 隐私模式 */ }
            MEM_STORE.set(k, v);
        },
        removeItem(k: string): void {
            try {
                if (typeof window !== 'undefined' && window.localStorage) { window.localStorage.removeItem(k); return; }
            } catch { /* 隐私模式 */ }
            MEM_STORE.delete(k);
        },
    },
    platform: 'browser',
    isMobile: false,
    isBrowser: true,
    os: { ANDROID: 'Android', IOS: 'iOS', OS_ANDROID: 'Android', OS_IOS: 'iOS' },
    languageCode: 'zh',
};

/* ------------------------------------------------- 资源加载（配置表） */

/** 预览入口把 18 张配置表塞进这里，resources.load 直接同步命中 */
export const __PREVIEW_CONFIGS__: { [path: string]: unknown } = {};

export class JsonAsset { public json: unknown = null; public name = ''; }

export const resources = {
    load(path: string, _type: unknown, cb: (err: Error | null, asset: JsonAsset | null) => void): void {
        const key = path.replace(/^config\//, '');
        const data = __PREVIEW_CONFIGS__[key];
        if (data === undefined) { cb(new Error(`配置表缺失：${path}`), null); return; }
        const a = new JsonAsset();
        a.json = data;
        a.name = key;
        // 微任务模拟异步加载，与引擎行为一致
        Promise.resolve().then(() => cb(null, a));
    },
    loadDir(): void { /* 预览不加载资源目录 */ },
};

/* ------------------------------------------------------------- 数学与节点 */

export class Vec3 {
    constructor(public x = 0, public y = 0, public z = 0) { /* noop */ }
    static clone(v: Vec3): Vec3 { return new Vec3(v.x, v.y, v.z); }
    static distance(a: Vec3, b: Vec3): number { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
    set(x: number, y: number, z: number): Vec3 { this.x = x; this.y = y; this.z = z; return this; }
    clone(): Vec3 { return new Vec3(this.x, this.y, this.z); }
    length(): number { return Math.hypot(this.x, this.y, this.z); }
}
export class Vec2 { constructor(public x = 0, public y = 0) { /* noop */ } }
export class Vec4 { constructor(public x = 0, public y = 0, public z = 0, public w = 0) { /* noop */ } }
export class Color {
    constructor(public r = 255, public g = 255, public b = 255, public a = 255) { /* noop */ }
    static clone(c: Color): Color { return new Color(c.r, c.g, c.b, c.a); }
}
export class Quat { constructor(public x = 0, public y = 0, public z = 0, public w = 1) { /* noop */ } }
export const v3 = (x = 0, y = 0, z = 0): Vec3 => new Vec3(x, y, z);
export const v2 = (x = 0, y = 0): Vec2 => new Vec2(x, y);

/* ------------------------------------------------- 引擎类（占位，不被使用） */

export class Component { public node!: Node; public enabled = true; }
export class Node {
    public name = '';
    public active = true;
    public parent: Node | null = null;
    public children: Node[] = [];
    public layer = 0;
    public setParent(p: Node | null): void { this.parent = p; }
    public addComponent<T>(t: new () => T): T { return new t(); }
    public getComponent(): null { return null; }
    public destroy(): void { /* noop */ }
}
export class Camera extends Component { static ProjectionType = { ORTHO: 0, PERSPECTIVE: 1 }; static ClearFlag = { SOLID_COLOR: 7, DEPTH_ONLY: 6 }; }
export const isValid = (o: unknown): boolean => !!o;
export const instantiate = <T>(o: T): T => o;
export const director = { getScene: (): null => null, getScheduler: (): unknown => ({ schedule: (): void => { /* noop */ } }) };
export const game = { frameRate: 60, deltaTime: 0, totalTime: 0, on: (): void => { /* noop */ }, off: (): void => { /* noop */ } };
export const view = {
    setDesignResolutionSize: (): void => { /* noop */ },
    setCanvasSize: (): void => { /* noop */ },
    getVisibleSize: (): { width: number; height: number } => ({ width: 750, height: 1334 }),
    enableRetina: (): void => { /* noop */ },
};
export const screen = {
    windowSize: { width: 750, height: 1334 },
    devicePixelRatio: 1,
    on: (): void => { /* noop */ },
};
export const Game = { EVENT_HIDE: 'hide', EVENT_SHOW: 'show', EVENT_CLOSE: 'close', EVENT_LOW_MEMORY: 'low_memory' };
export const SystemEvent = { EventType: {} };
export const ResolutionPolicy = { FIXED_WIDTH: 2, FIXED_HEIGHT: 1, SHOW_ALL: 0 };
export const input = { on: (): void => { /* noop */ }, off: (): void => { /* noop */ } };
export const Input = { EventType: { TOUCH_START: 't1', TOUCH_MOVE: 't2', TOUCH_END: 't3', TOUCH_CANCEL: 't4', MOUSE_DOWN: 'm1', MOUSE_WHEEL: 'm2' } };
export class EventKeyboard { public keyCode = 0; }
export const KeyCode = { SPACE: 32, DIGIT_1: 49, DIGIT_2: 50, DIGIT_3: 51 };
export class Prefab { public name = ''; }
export class AudioSource { public volume = 1; public play(): void { /* noop */ } }

export const _decorator = {
    ccclass: (_n?: string) => (t: unknown): unknown => t,
    property: (_o?: unknown) => (_t: unknown, _k: string): void => { /* noop */ },
};
export const CCInteger = () => (): void => { /* noop */ };
export const CCFloat = () => (): void => { /* noop */ };
export const CCString = () => (): void => { /* noop */ };
export const CCBoolean = () => (): void => { /* noop */ };
export const Enum = () => (): void => { /* noop */ };

export default {
    log, warn, error, sys, resources, JsonAsset, Vec3, Vec2, Vec4, Color, Quat, v3, v2,
    Component, Node, Camera, isValid, instantiate, director, game, view, screen, Game,
    SystemEvent, ResolutionPolicy, input, Input, EventKeyboard, KeyCode, Prefab, AudioSource,
    _decorator,
};
