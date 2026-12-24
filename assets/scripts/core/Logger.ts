/**
 * core/Logger.ts
 * ---------------------------------------------------------------------------
 * 分级日志。发布版可一键静默，避免小游戏控制台刷屏拖慢。
 * ---------------------------------------------------------------------------
 */
import { sys } from 'cc';

export enum LogLevel { DEBUG = 0, INFO = 1, WARN = 2, ERROR = 3, NONE = 4 }

class LoggerImpl {
    public level: LogLevel = LogLevel.DEBUG;
    public showStamp = true;
    private _prefix = '[持械入明]';

    public init(): void {
        // 原生/小游戏平台默认只输出警告以上，降低开销
        if (sys.isNative || sys.platform === sys.Platform.WECHAT_GAME) {
            this.level = LogLevel.WARN;
        }
    }

    public d(...args: unknown[]): void { if (this.level <= LogLevel.DEBUG) console.log(this._stamp('D'), ...args); }
    public i(...args: unknown[]): void { if (this.level <= LogLevel.INFO) console.log(this._stamp('I'), ...args); }
    public w(...args: unknown[]): void { if (this.level <= LogLevel.WARN) console.warn(this._stamp('W'), ...args); }
    public e(...args: unknown[]): void { if (this.level <= LogLevel.ERROR) console.error(this._stamp('E'), ...args); }

    private _stamp(tag: string): string {
        if (!this.showStamp) return this._prefix;
        const t = new Date();
        const hh = String(t.getHours()).padStart(2, '0');
        const mm = String(t.getMinutes()).padStart(2, '0');
        const ss = String(t.getSeconds()).padStart(2, '0');
        return `${this._prefix}[${tag} ${hh}:${mm}:${ss}]`;
    }
}

export const Logger = new LoggerImpl();
