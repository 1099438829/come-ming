/**
 * core/EventBus.ts
 * ---------------------------------------------------------------------------
 * 极简类型化事件总线。系统之间只通过事件通信，避免互相持有引用造成耦合。
 * ---------------------------------------------------------------------------
 */
export class EventBus {
    constructor() {
        this._map = new Map();
        this._dispatching = 0;
    }
    /** 订阅事件 */
    on(event, fn, ctx) {
        this._add(event, fn, ctx, false);
    }
    /** 订阅一次 */
    once(event, fn, ctx) {
        this._add(event, fn, ctx, true);
    }
    /** 退订；fn 为空则移除该上下文下所有监听 */
    off(event, fn, ctx) {
        const list = this._map.get(event);
        if (!list)
            return;
        for (let i = list.length - 1; i >= 0; i--) {
            const it = list[i];
            if ((!fn || it.fn === fn) && (ctx === undefined || it.ctx === ctx)) {
                if (this._dispatching > 0) {
                    it.fn = noop;
                    it.ctx = undefined;
                }
                else {
                    list.splice(i, 1);
                }
            }
        }
        if (list.length === 0)
            this._map.delete(event);
    }
    /** 退订某上下文的全部事件（组件 onDestroy 时调用） */
    offAll(ctx) {
        this._map.forEach((list, key) => {
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i].ctx === ctx) {
                    if (this._dispatching > 0) {
                        list[i].fn = noop;
                        list[i].ctx = undefined;
                    }
                    else
                        list.splice(i, 1);
                }
            }
            if (list.length === 0)
                this._map.delete(key);
        });
    }
    /** 派发 */
    emit(event, ...args) {
        const list = this._map.get(event);
        if (!list || list.length === 0)
            return;
        this._dispatching++;
        const snapshot = list.slice();
        for (let i = 0; i < snapshot.length; i++) {
            const it = snapshot[i];
            if (it.fn === noop)
                continue;
            try {
                it.fn.apply(it.ctx, args);
            }
            catch (e) {
                // 单个监听抛错不应中断游戏循环
                console.error('[EventBus] handler error on', event, e);
            }
            if (it.once)
                this.off(event, it.fn, it.ctx);
        }
        this._dispatching--;
    }
    clear() {
        this._map.clear();
    }
    _add(event, fn, ctx, once) {
        let list = this._map.get(event);
        if (!list) {
            list = [];
            this._map.set(event, list);
        }
        for (let i = 0; i < list.length; i++) {
            if (list[i].fn === fn && list[i].ctx === ctx)
                return; // 去重
        }
        list.push({ fn, ctx, once });
    }
}
function noop() { }
