/**
 * core/PerfManager.ts
 * ---------------------------------------------------------------------------
 * 性能管理器：帧率采样 → 自动降/升画质档位 → 控制像素比、视距、单位上限。
 * 面向 H5 / 微信小游戏的低配设备，宁可降画质也不掉帧。
 * ---------------------------------------------------------------------------
 */
import { game } from 'cc';
import { GameContext } from './GameContext';
import { Logger } from './Logger';
import { Platform } from './Platform';

export class PerfManager {
    private _ctx = GameContext.I;
    private _samples: number[] = [];
    private _acc = 0;
    private _fps = 60;
    private _cooldown = 0;
    private _levelIndex = 1;
    private _enabled = true;

    public init(): void {
        const ctx = this._ctx;
        const settings = ctx.settings;
        this._enabled = settings ? settings.autoQuality : ctx.cfg.balance.performance.autoQuality;
        const levels = ctx.cfg.balance.performance.qualityLevels;
        const cur = settings ? settings.quality : 'mid';
        const idx = levels.findIndex((l) => l.id === cur);
        this._levelIndex = idx >= 0 ? idx : Math.min(1, levels.length - 1);
        this._apply();
        Logger.i('性能管理启动：自动画质', this._enabled ? '开' : '关', '档位', levels[this._levelIndex].id);
    }

    public get fps(): number { return this._fps; }
    public get levelId(): string {
        const levels = this._ctx.cfg.balance.performance.qualityLevels;
        return levels[this._levelIndex] ? levels[this._levelIndex].id : 'mid';
    }
    public get levelIndex(): number { return this._levelIndex; }

    public setAuto(on: boolean): void {
        this._enabled = on;
        if (this._ctx.settings) {
            this._ctx.settings.autoQuality = on;
            this._ctx.systems.save.saveSettings(this._ctx.settings);
        }
    }

    /** 每帧采样（由 GameBootstrap 调用） */
    public update(dt: number): void {
        if (dt <= 0) return;
        this._samples.push(dt);
        this._acc += dt;
        if (this._samples.length > 60) this._samples.shift();

        this._cooldown -= dt;
        if (this._acc < 1.0) return;
        this._acc = 0;

        let sum = 0;
        for (const d of this._samples) sum += d;
        const avg = sum / Math.max(1, this._samples.length);
        this._fps = 1 / Math.max(0.0001, avg);

        if (!this._enabled || this._cooldown > 0) return;

        const perf = this._ctx.cfg.balance.performance;
        const levels = perf.qualityLevels;
        if (this._fps < perf.lowFpsThreshold && this._levelIndex > 0) {
            this._levelIndex--;
            this._apply();
            this._cooldown = 6;
            Logger.w(`帧率 ${this._fps.toFixed(1)} 偏低，画质降为 ${this.levelId}`);
            this._ctx.toast(`已自动降低画质（${this.levelId}）以保持流畅`, 'info');
        } else if (this._fps > perf.highFpsThreshold && this._levelIndex < levels.length - 1) {
            this._levelIndex++;
            this._apply();
            this._cooldown = 12;
            Logger.i(`帧率 ${this._fps.toFixed(1)} 充足，画质升为 ${this.levelId}`);
        }
    }

    /** 切换档位 */
    public setLevel(id: string): void {
        const levels = this._ctx.cfg.balance.performance.qualityLevels;
        const idx = levels.findIndex((l) => l.id === id);
        if (idx < 0) return;
        this._levelIndex = idx;
        this._apply();
    }

    private _apply(): void {
        const ctx = this._ctx;
        const levels = ctx.cfg.balance.performance.qualityLevels;
        const q = levels[this._levelIndex];
        if (!q) return;

        const g = globalThis as unknown as { devicePixelRatio?: number };
        const dpr = Math.max(0.6, Math.min(1, Math.min(g.devicePixelRatio || 1, q.pixelRatio)));
        Platform.applyRenderScale(dpr);
        game.frameRate = ctx.cfg.balance.performance.targetFrameRate || 60;

        if (ctx.settings) {
            ctx.settings.quality = q.id;
            ctx.systems.save.saveSettings(ctx.settings);
        }
        if (ctx.systems && ctx.systems.world) ctx.systems.world.applyQuality(q.id);
    }

    /** 诊断文本（设置面板 / 调试用） */
    public report(): string {
        const ctx = this._ctx;
        const world = ctx.systems.world;
        const npc = ctx.systems.npc;
        return [
            `FPS ${this._fps.toFixed(0)}`,
            `画质 ${this.levelId}`,
            `分块 ${world ? world.chunks.visibleCount : 0}/${world ? world.chunks.count : 0}`,
            `NPC ${npc ? npc.agents.length : 0}`,
            `导航面 ${ctx.systems.nav.polyCount}`,
        ].join('　');
    }
}
