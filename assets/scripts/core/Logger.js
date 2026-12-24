/**
 * core/Logger.ts
 * ---------------------------------------------------------------------------
 * 分级日志。发布版可一键静默，避免小游戏控制台刷屏拖慢。
 * ---------------------------------------------------------------------------
 */
import { sys } from 'cc';
export var LogLevel;
(function (LogLevel) {
    LogLevel[LogLevel["DEBUG"] = 0] = "DEBUG";
    LogLevel[LogLevel["INFO"] = 1] = "INFO";
    LogLevel[LogLevel["WARN"] = 2] = "WARN";
    LogLevel[LogLevel["ERROR"] = 3] = "ERROR";
    LogLevel[LogLevel["NONE"] = 4] = "NONE";
})(LogLevel || (LogLevel = {}));
class LoggerImpl {
    constructor() {
        this.level = LogLevel.DEBUG;
        this.showStamp = true;
        this._prefix = '[持械入明]';
    }
    init() {
        // 原生/小游戏平台默认只输出警告以上，降低开销
        if (sys.isNative || sys.platform === sys.Platform.WECHAT_GAME) {
            this.level = LogLevel.WARN;
        }
    }
    d(...args) { if (this.level <= LogLevel.DEBUG)
        console.log(this._stamp('D'), ...args); }
    i(...args) { if (this.level <= LogLevel.INFO)
        console.log(this._stamp('I'), ...args); }
    w(...args) { if (this.level <= LogLevel.WARN)
        console.warn(this._stamp('W'), ...args); }
    e(...args) { if (this.level <= LogLevel.ERROR)
        console.error(this._stamp('E'), ...args); }
    _stamp(tag) {
        if (!this.showStamp)
            return this._prefix;
        const t = new Date();
        const hh = String(t.getHours()).padStart(2, '0');
        const mm = String(t.getMinutes()).padStart(2, '0');
        const ss = String(t.getSeconds()).padStart(2, '0');
        return `${this._prefix}[${tag} ${hh}:${mm}:${ss}]`;
    }
}
export const Logger = new LoggerImpl();
