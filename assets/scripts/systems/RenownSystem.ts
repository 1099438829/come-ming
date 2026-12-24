/**
 * systems/RenownSystem.ts
 * ---------------------------------------------------------------------------
 * 声望与势力态度系统。声望影响流民来投、敌军规模、事件分支与四种结局。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { clamp } from './ResourceSystem';

export class RenownSystem {
    private _ctx = GameContext.I;

    public init(): void { /* 无状态 */ }

    public get value(): number { return this._ctx.state.renown; }

    public faction(id: string): number { return this._ctx.state.factions[id] || 0; }

    /**
     * 增加声望。target 为势力 id 时调整势力态度，同时小幅影响全局声望。
     */
    public add(v: number, faction?: string): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.renown;
        if (faction && st.factions[faction] !== undefined) {
            const before = st.factions[faction];
            st.factions[faction] = clamp(before + v, b.min, b.max);
            // 势力态度变化按 30% 折算为全局声望
            st.renown = clamp(st.renown + v * 0.3, b.min, b.max);
            ctx.bus.emit(GameEvents.RENOWN_CHANGED, st.renown, faction, st.factions[faction]);
        } else {
            st.renown = clamp(st.renown + v, b.min, b.max);
            ctx.bus.emit(GameEvents.RENOWN_CHANGED, st.renown, undefined, 0);
        }
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /** 声望等级名 */
    public levelName(): string {
        const levels = this._ctx.cfg.balance.renown.levels;
        const v = this._ctx.state.renown;
        for (const l of levels) if (v <= l.max) return l.name;
        return levels[levels.length - 1].name;
    }

    public levelDesc(): string {
        const levels = this._ctx.cfg.balance.renown.levels;
        const v = this._ctx.state.renown;
        for (const l of levels) if (v <= l.max) return l.desc;
        return levels[levels.length - 1].desc;
    }

    /** 势力态度描述 */
    public factionText(id: string): string {
        const v = this.faction(id);
        if (v <= -40) return '死敌';
        if (v <= -15) return '敌视';
        if (v < 15) return '冷淡';
        if (v < 45) return '友善';
        return '信赖';
    }

    /** 敌军规模系数（声望越高越招眼，后金越恨来得越多） */
    public threatMul(): number {
        const st = this._ctx.state;
        const jin = this.faction('jin');
        return clamp(1 + st.renown * 0.006 - jin * 0.004, 0.6, 2.2);
    }

    /** 流民来投加成 */
    public refugeeBonus(): number {
        return clamp(this.faction('refugee') * 0.004 + this._ctx.state.renown * 0.003, -0.2, 0.4);
    }
}
