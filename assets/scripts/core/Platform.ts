/**
 * core/Platform.ts
 * ---------------------------------------------------------------------------
 * 平台适配层：H5（web-mobile）与微信小游戏（wechatgame）优先。
 *  - 安全区 / 竖屏锁定 / 分辨率像素比控制；
 *  - 生命周期：切后台自动暂停时间并存档，回前台恢复；
 *  - 微信小游戏能力以特性探测方式调用（分享、震动、客服），缺失即静默跳过；
 *  - 统一输入事件（任意点击 → 解锁音频）。
 * ---------------------------------------------------------------------------
 */
import { game, sys, screen, view, Game, SystemEvent, ResolutionPolicy, input, Input, EventKeyboard, KeyCode } from 'cc';
import { GameContext } from './GameContext';
import { GameEvents } from './GameEvents';
import { Logger } from './Logger';

/** 微信小游戏全局对象的最小结构（避免对 wx 类型产生编译期依赖） */
interface WxLike {
    shareAppMessage?: (opts: { title?: string; desc?: string; imageUrl?: string }) => void;
    setKeepScreenOn?: (opts: { keepScreenOn: boolean }) => void;
    vibrateShort?: (opts: { type: string }) => void;
    getSystemInfoSync?: () => { windowWidth: number; windowHeight: number; pixelRatio: number; safeArea?: { top: number; bottom: number } };
    onShow?: (cb: () => void) => void;
    onHide?: (cb: () => void) => void;
    triggerGC?: () => void;
}

export class Platform {
    private _ctx = GameContext.I;
    private _isWechat = false;
    private _wx: WxLike | null = null;
    private _safeTop = 0;
    private _safeBottom = 0;
    private _hidden = false;
    private _initialized = false;

    public init(): void {
        if (this._initialized) return;
        this._initialized = true;

        this._isWechat = sys.platform === sys.Platform.WECHAT_GAME;
        const g = globalThis as unknown as { wx?: WxLike };
        this._wx = g.wx || null;

        this._applySafeArea();
        this._applyPixelRatio();
        this._bindLifecycle();
        this._bindInput();

        if (this._wx && this._wx.setKeepScreenOn) this._wx.setKeepScreenOn({ keepScreenOn: true });

        Logger.i('平台就绪：', this._isWechat ? '微信小游戏' : (sys.isMobile ? '移动 H5' : '桌面浏览器'),
            '安全区', this._safeTop, this._safeBottom);
    }

    public get isWechat(): boolean { return this._isWechat; }
    public get isMobile(): boolean { return sys.isMobile || this._isWechat; }
    public get safeTop(): number { return this._safeTop; }
    public get safeBottom(): number { return this._safeBottom; }
    public get hidden(): boolean { return this._hidden; }

    /* -------------------------------------------------------- 显示 */

    /** 竖屏适配：按宽度适配，高度随设备变化 */
    private _applySafeArea(): void {
        let winH = screen.windowSize.height;
        let winW = screen.windowSize.width;
        if (this._wx && this._wx.getSystemInfoSync) {
            try {
                const info = this._wx.getSystemInfoSync();
                winW = info.windowWidth;
                winH = info.windowHeight;
                if (info.safeArea) {
                    this._safeTop = info.safeArea.top;
                    this._safeBottom = Math.max(0, winH - info.safeArea.bottom);
                }
            } catch (e) { void e; }
        }
        if (winW > winH) {
            // 强制竖屏：H5 下提示用户旋转设备
            Logger.w('检测到横屏，本作以竖屏游玩为最佳体验');
        }
        const designW = 750;
        const designH = Math.round((designW * winH) / Math.max(1, winW));
        view.setDesignResolutionSize(designW, Math.max(1200, designH), ResolutionPolicy.FIXED_WIDTH);
    }

    /**
     * 渲染分辨率缩放（移动端发烫与掉帧的主因之一）。
     * Creator 3.8 通过 setCanvasSize 设定物理像素画布尺寸来间接控制渲染开销，
     * 不支持的平台上静默跳过。
     */
    public static applyRenderScale(scale: number): void {
        try {
            const frame = screen.windowSize;
            const w = Math.max(240, Math.floor(frame.width * scale));
            const h = Math.max(320, Math.floor(frame.height * scale));
            view.setCanvasSize(w, h);
        } catch (e) {
            Logger.w('画布缩放不可用，使用默认分辨率', e);
        }
    }

    /** 像素比上限控制（移动端发烫与掉帧的主因之一） */
    private _applyPixelRatio(): void {
        const ctx = this._ctx;
        const settings = ctx.settings;
        const levels = ctx.cfg.balance.performance.qualityLevels;
        const q = levels.find((l) => l.id === (settings ? settings.quality : 'mid')) || levels[1];
        const g = globalThis as unknown as { devicePixelRatio?: number };
        const dpr = Math.max(0.6, Math.min(1, Math.min(g.devicePixelRatio || 1, q.pixelRatio)));
        Platform.applyRenderScale(dpr);
        game.frameRate = ctx.cfg.balance.performance.targetFrameRate || 60;
    }

    /* -------------------------------------------------------- 生命周期 */

    private _bindLifecycle(): void {
        game.on(Game.EVENT_HIDE, this._onHide, this);
        game.on(Game.EVENT_SHOW, this._onShow, this);
        game.on(Game.EVENT_LOW_MEMORY, this._onLowMemory, this);
        game.on(Game.EVENT_CLOSE, this._onClose, this);

        if (this._wx) {
            if (this._wx.onHide) this._wx.onHide(() => this._onHide());
            if (this._wx.onShow) this._wx.onShow(() => this._onShow());
        }
    }

    private _onHide(): void {
        this._hidden = true;
        const ctx = this._ctx;
        if (ctx.systems && ctx.systems.time) {
            this._wasPaused = ctx.systems.time.paused;
            ctx.systems.time.setPaused(true);
        }
        if (ctx.systems && ctx.systems.audio) ctx.systems.audio.pause();
        if (ctx.systems && ctx.systems.save && ctx.state) ctx.systems.save.autosave();
        Logger.i('进入后台：已暂停并自动存档');
    }

    private _wasPaused = false;

    private _onShow(): void {
        this._hidden = false;
        const ctx = this._ctx;
        if (ctx.systems && ctx.systems.time) ctx.systems.time.setPaused(this._wasPaused);
        if (ctx.systems && ctx.systems.audio) ctx.systems.audio.resume();
        Logger.i('回到前台');
    }

    private _onLowMemory(): void {
        Logger.w('收到低内存警告：释放缓存');
        const ctx = this._ctx;
        if (ctx.systems && ctx.systems.save && ctx.state) ctx.systems.save.autosave();
        if (this._wx && this._wx.triggerGC) this._wx.triggerGC();
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    private _onClose(): void {
        const ctx = this._ctx;
        if (ctx.systems && ctx.systems.save && ctx.state) ctx.systems.save.autosave();
    }

    /* -------------------------------------------------------- 输入 */

    private _bindInput(): void {
        const emit = (): void => { this._ctx.bus.emit('input_any'); };
        input.on(Input.EventType.TOUCH_START, emit, this);
        input.on(Input.EventType.MOUSE_DOWN, emit, this);
        input.on(Input.EventType.KEY_DOWN, this._onKey, this);
    }

    /** 桌面端快捷键：空格暂停、数字键切换速度 */
    private _onKey(e: EventKeyboard): void {
        const ctx = this._ctx;
        if (!ctx.systems || !ctx.systems.time) return;
        switch (e.keyCode) {
            case KeyCode.SPACE: ctx.systems.time.setPaused(!ctx.systems.time.paused); break;
            case KeyCode.DIGIT_1: ctx.systems.time.setScale(1); break;
            case KeyCode.DIGIT_2: ctx.systems.time.setScale(2); break;
            case KeyCode.DIGIT_3: ctx.systems.time.setScale(4); break;
            default: break;
        }
        ctx.bus.emit('input_any');
    }

    /* -------------------------------------------------------- 能力 */

    /** 分享（微信小游戏） */
    public share(title: string, desc: string): void {
        if (this._wx && this._wx.shareAppMessage) {
            this._wx.shareAppMessage({ title, desc });
            return;
        }
        Logger.i('分享（当前平台无分享能力）：', title);
    }

    /** 短震动（战况提示） */
    public vibrate(): void {
        if (this._wx && this._wx.vibrateShort) {
            try { this._wx.vibrateShort({ type: 'light' }); } catch (e) { void e; }
            return;
        }
        const g = globalThis as unknown as { navigator?: { vibrate?: (p: number) => boolean } };
        if (g.navigator && g.navigator.vibrate) {
            try { g.navigator.vibrate(12); } catch (e) { void e; }
        }
    }

    /** 主动触发 GC（微信小游戏） */
    public gc(): void {
        if (this._wx && this._wx.triggerGC) this._wx.triggerGC();
    }

    /** 平台描述（设置面板展示用） */
    public describe(): string {
        if (this._isWechat) return '微信小游戏';
        if (sys.isNative) return '原生';
        if (sys.isMobile) return '移动 H5';
        return '桌面浏览器（建议用手机模式预览）';
    }

    public dispose(): void {
        game.off(Game.EVENT_HIDE, this._onHide, this);
        game.off(Game.EVENT_SHOW, this._onShow, this);
        game.off(Game.EVENT_LOW_MEMORY, this._onLowMemory, this);
        game.off(Game.EVENT_CLOSE, this._onClose, this);
        input.off(Input.EventType.TOUCH_START);
        input.off(Input.EventType.MOUSE_DOWN);
        input.off(Input.EventType.KEY_DOWN, this._onKey, this);
        void SystemEvent;
    }
}
