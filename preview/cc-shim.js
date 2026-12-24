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
export const log = (...a) => console.log('[game]', ...a);
export const warn = (...a) => console.warn('[game]', ...a);
export const error = (...a) => console.error('[game]', ...a);
/* ------------------------------------------------------------ sys 能力 */
export const sys = {
    /** H5 与微信小游戏都提供 localStorage，预览直接用浏览器的 */
    localStorage: {
        getItem(k) { try {
            return window.localStorage.getItem(k);
        }
        catch {
            return null;
        } },
        setItem(k, v) { try {
            window.localStorage.setItem(k, v);
        }
        catch { /* 隐私模式 */ } },
        removeItem(k) { try {
            window.localStorage.removeItem(k);
        }
        catch { /* noop */ } },
    },
    platform: 'browser',
    isMobile: false,
    isBrowser: true,
    os: { ANDROID: 'Android', IOS: 'iOS', OS_ANDROID: 'Android', OS_IOS: 'iOS' },
    languageCode: 'zh',
};
/* ------------------------------------------------- 资源加载（配置表） */
/** 预览入口把 18 张配置表塞进这里，resources.load 直接同步命中 */
export const __PREVIEW_CONFIGS__ = {};
export class JsonAsset {
    constructor() {
        this.json = null;
        this.name = '';
    }
}
export const resources = {
    load(path, _type, cb) {
        const key = path.replace(/^config\//, '');
        const data = __PREVIEW_CONFIGS__[key];
        if (data === undefined) {
            cb(new Error(`配置表缺失：${path}`), null);
            return;
        }
        const a = new JsonAsset();
        a.json = data;
        a.name = key;
        // 微任务模拟异步加载，与引擎行为一致
        Promise.resolve().then(() => cb(null, a));
    },
    loadDir() { },
};
/* ------------------------------------------------------------- 数学与节点 */
export class Vec3 {
    constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
    }
    static clone(v) { return new Vec3(v.x, v.y, v.z); }
    static distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    clone() { return new Vec3(this.x, this.y, this.z); }
    length() { return Math.hypot(this.x, this.y, this.z); }
}
export class Vec2 {
    constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
    }
}
export class Vec4 {
    constructor(x = 0, y = 0, z = 0, w = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }
}
export class Color {
    constructor(r = 255, g = 255, b = 255, a = 255) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
    }
    static clone(c) { return new Color(c.r, c.g, c.b, c.a); }
}
export class Quat {
    constructor(x = 0, y = 0, z = 0, w = 1) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }
}
export const v3 = (x = 0, y = 0, z = 0) => new Vec3(x, y, z);
export const v2 = (x = 0, y = 0) => new Vec2(x, y);
/* ------------------------------------------------- 引擎类（占位，不被使用） */
export class Component {
    constructor() {
        this.enabled = true;
    }
}
export class Node {
    constructor() {
        this.name = '';
        this.active = true;
        this.parent = null;
        this.children = [];
        this.layer = 0;
    }
    setParent(p) { this.parent = p; }
    addComponent(t) { return new t(); }
    getComponent() { return null; }
    destroy() { }
}
export class Camera extends Component {
}
Camera.ProjectionType = { ORTHO: 0, PERSPECTIVE: 1 };
Camera.ClearFlag = { SOLID_COLOR: 7, DEPTH_ONLY: 6 };
export const isValid = (o) => !!o;
export const instantiate = (o) => o;
export const director = { getScene: () => null, getScheduler: () => ({ schedule: () => { } }) };
export const game = { frameRate: 60, deltaTime: 0, totalTime: 0, on: () => { }, off: () => { } };
export const view = {
    setDesignResolutionSize: () => { },
    setCanvasSize: () => { },
    getVisibleSize: () => ({ width: 750, height: 1334 }),
    enableRetina: () => { },
};
export const screen = {
    windowSize: { width: 750, height: 1334 },
    devicePixelRatio: 1,
    on: () => { },
};
export const Game = { EVENT_HIDE: 'hide', EVENT_SHOW: 'show', EVENT_CLOSE: 'close', EVENT_LOW_MEMORY: 'low_memory' };
export const SystemEvent = { EventType: {} };
export const ResolutionPolicy = { FIXED_WIDTH: 2, FIXED_HEIGHT: 1, SHOW_ALL: 0 };
export const input = { on: () => { }, off: () => { } };
export const Input = { EventType: { TOUCH_START: 't1', TOUCH_MOVE: 't2', TOUCH_END: 't3', TOUCH_CANCEL: 't4', MOUSE_DOWN: 'm1', MOUSE_WHEEL: 'm2' } };
export class EventKeyboard {
    constructor() {
        this.keyCode = 0;
    }
}
export const KeyCode = { SPACE: 32, DIGIT_1: 49, DIGIT_2: 50, DIGIT_3: 51 };
export class Prefab {
    constructor() {
        this.name = '';
    }
}
export class AudioSource {
    constructor() {
        this.volume = 1;
    }
    play() { }
}
export const _decorator = {
    ccclass: (_n) => (t) => t,
    property: (_o) => (_t, _k) => { },
};
export const CCInteger = () => () => { };
export const CCFloat = () => () => { };
export const CCString = () => () => { };
export const CCBoolean = () => () => { };
export const Enum = () => () => { };
export default {
    log, warn, error, sys, resources, JsonAsset, Vec3, Vec2, Vec4, Color, Quat, v3, v2,
    Component, Node, Camera, isValid, instantiate, director, game, view, screen, Game,
    SystemEvent, ResolutionPolicy, input, Input, EventKeyboard, KeyCode, Prefab, AudioSource,
    _decorator,
};
