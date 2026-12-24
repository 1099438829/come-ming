/**
 * systems/EventSystem.ts
 * ---------------------------------------------------------------------------
 * 事件分支系统：随机剧情弹窗，选择影响资源、声望、好感与结局。
 * 事件全部来自 config/events.json，条件与效果复用统一解释器。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { EventChoice, EventDef } from '../data/ConfigTypes';
import { Logger } from '../core/Logger';

export class EventSystem {
    private _ctx = GameContext.I;
    /** 当前等待玩家选择的事件 */
    private _current: EventDef | null = null;
    /** 动态生成的事件（如流民来投），不入配置表 */
    private _dynamic: EventDef | null = null;
    private _queue: string[] = [];

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.REFUGEES_ARRIVED, this._onRefugeesArrived, this);
    }

    public get current(): EventDef | null { return this._dynamic || this._current; }
    public get hasPending(): boolean { return !!this.current; }

    /** 立即触发指定事件（配置表 id） */
    public trigger(eventId: string): boolean {
        const def = this._ctx.idx.event.get(eventId);
        if (!def) return false;
        if (this.hasPending) { this._queue.push(eventId); return true; }
        this._setCurrent(def);
        return true;
    }

    /** 触发一个临时构造的事件（代码内定义，如流民来投） */
    public triggerDynamic(def: EventDef): void {
        if (this.hasPending) return;
        this._dynamic = def;
        this._ctx.bus.emit(GameEvents.EVENT_TRIGGERED, def.id);
    }

    private _setCurrent(def: EventDef): void {
        this._current = def;
        this._ctx.state.events.pendingId = def.id;
        this._ctx.state.events.lastDay[def.id] = this._ctx.state.time.day;
        if (def.once) this._ctx.state.events.firedOnce.push(def.id);
        this._ctx.bus.emit(GameEvents.EVENT_TRIGGERED, def.id);
    }

    /** 当前可选项（含条件判定） */
    public availableChoices(): { choice: EventChoice; enabled: boolean; hint: string }[] {
        const ev = this.current;
        if (!ev) return [];
        return ev.choices.map((c) => {
            const ok = this._ctx.systems.cond.check(c.cond);
            return { choice: c, enabled: ok, hint: ok ? (c.hint || '') : (c.hint || '条件不足') };
        });
    }

    /** 玩家做出选择 */
    public choose(index: number): boolean {
        const ev = this.current;
        if (!ev) return false;
        const c = ev.choices[index];
        if (!c) return false;
        if (!this._ctx.systems.cond.check(c.cond)) {
            this._ctx.toast('条件不足，无法选择。', 'warn');
            return false;
        }
        const ctx = this._ctx;
        ctx.systems.effect.apply(c.effects, `event:${ev.id}`);

        // 特殊：卡壳未击发弹药回收（不改变总量，只退回已消耗）
        if (c.ammoRefund) ctx.systems.ammo.refundSpent(c.ammoRefund.target, c.ammoRefund.value);

        if (c.result) ctx.log(c.result, 'story');
        ctx.state.events.history.push(`${ctx.state.time.day}:${ev.id}:${index}`);
        if (ctx.state.events.history.length > 120) ctx.state.events.history.shift();

        ctx.bus.emit(GameEvents.EVENT_CHOOSEN, ev.id, index);
        this._current = null;
        this._dynamic = null;
        ctx.state.events.pendingId = '';

        // 队列中的下一个事件
        if (this._queue.length > 0) {
            const next = this._queue.shift() as string;
            const def = ctx.idx.event.get(next);
            if (def) this._setCurrent(def);
        }
        return true;
    }

    /** 放弃选择（仅对无惩罚事件开放，默认禁用） */
    public dismiss(): void {
        this._current = null;
        this._dynamic = null;
        this._ctx.state.events.pendingId = '';
        this._ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /* ------------------------------------------------------------ 抽取 */

    private _onDayBegin(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (this.hasPending) return;
        if (st.battle.active) return;

        // 每日抽取概率：基础 0.55，随天数略增
        const chance = Math.min(0.85, 0.5 + st.time.day * 0.006);
        if (!ctx.rng.chance(chance)) return;

        const pool: EventDef[] = [];
        for (const def of ctx.cfg.events.events) {
            if (def.once && st.events.firedOnce.indexOf(def.id) >= 0) continue;
            const last = st.events.lastDay[def.id];
            if (last !== undefined && st.time.day - last < def.cooldownDays) continue;
            if (!ctx.systems.cond.check(def.conditions)) continue;
            pool.push(def);
        }
        if (pool.length === 0) return;
        const pick = ctx.rng.weighted(pool, (e) => e.weight);
        if (!pick) return;
        this._setCurrent(pick);
        Logger.d('触发事件', pick.id);
    }

    /** 流民来投 → 动态事件弹窗 */
    private _onRefugeesArrived(count: number): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const grainCost = Math.max(4, count * 2);
        const room = ctx.systems.population.capacity() - st.population.total;
        const def: EventDef = {
            id: 'dyn_refugees',
            title: '寨外有人',
            category: 'refugee',
            weight: 0,
            cooldownDays: 0,
            conditions: { type: 'always' },
            text: `寨门外来了 ${count} 口人。他们从南边来，走了很久。屋里还剩 ${Math.floor(st.resources['grain'])} 斤粮，寨中还能安置 ${Math.max(0, room)} 口。`,
            choices: [
                {
                    text: `开门收下（粮 -${grainCost}，人口 +${count}）`,
                    cond: { type: 'resource', target: 'grain', min: grainCost },
                    effects: [
                        { type: 'resource', target: 'grain', value: -grainCost },
                        { type: 'recruit', value: count },
                        { type: 'morale', value: 2 },
                        { type: 'renown', target: 'refugee', value: 4 },
                    ],
                    result: '老石在册子上又添了几行。',
                    hint: `粮食 -${grainCost}`,
                },
                {
                    text: '只收下一半',
                    cond: { type: 'resource', target: 'grain', min: Math.ceil(grainCost / 2) },
                    effects: [
                        { type: 'resource', target: 'grain', value: -Math.ceil(grainCost / 2) },
                        { type: 'recruit', value: Math.max(1, Math.floor(count / 2)) },
                        { type: 'renown', target: 'refugee', value: 2 },
                    ],
                    result: '剩下的一半在门外站了很久。',
                },
                {
                    text: '关门。寨里自己人还不够吃。',
                    effects: [
                        { type: 'morale', value: -4 },
                        { type: 'renown', target: 'refugee', value: -5 },
                        { type: 'flag', target: 'refugee_turned_away', value: true },
                    ],
                    result: '门板合上后，寨里一整天没人说话。',
                },
            ],
        };
        this.triggerDynamic(def);
    }
}
