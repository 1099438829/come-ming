import { EventBus } from './EventBus';
import { ConfigLoader } from './ConfigLoader';
import { Random } from './Random';
export class GameContext {
    constructor() {
        this.bus = new EventBus();
        this.configLoader = new ConfigLoader();
        this.rng = new Random(1628);
        /** 运行期是否暂停（打开全屏面板、弹窗时使用） */
        this.paused = false;
        /** 世界是否已构建完成 */
        this.worldReady = false;
    }
    static get I() {
        if (!GameContext._i)
            GameContext._i = new GameContext();
        return GameContext._i;
    }
    static reset() { GameContext._i = null; }
    get cfg() {
        return this.configLoader.configs;
    }
    get idx() {
        return this.configLoader.index;
    }
    /** 文案快捷方式 */
    t(group, key) {
        return this.configLoader.text(group, key);
    }
    fmt(group, key, args) {
        return this.configLoader.format(group, key, args);
    }
    /** 便捷：写一条游戏日志 */
    log(text, kind = 'info') {
        if (!this.state)
            return;
        const e = { day: this.state.time.day, hour: Math.floor(this.state.time.hour), text, kind };
        this.state.logs.push(e);
        if (this.state.logs.length > 200)
            this.state.logs.splice(0, this.state.logs.length - 200);
        this.bus.emit('log_added', e);
    }
    /** 便捷：提示浮字 */
    toast(text, kind = 'info') {
        this.bus.emit('toast', text, kind);
    }
    get day() { return this.state.time.day; }
    get hour() { return this.state.time.hour; }
}
GameContext._i = null;
