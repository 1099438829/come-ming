/**
 * systems/EndingSystem.ts
 * ---------------------------------------------------------------------------
 * 结局系统：扶明 / 割据 / 出海 / 覆灭。每游戏日判定一次，条件来自 endings.json。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { EndingDef } from '../data/ConfigTypes';

export interface EndingCheck { def: EndingDef; ok: boolean; score: number }

export class EndingSystem {
    private _ctx = GameContext.I;
    private _triggered = false;

    public init(): void {
        this._ctx.bus.on(GameEvents.DAY_END, this._onDayEnd, this);
    }

    public reset(): void { this._triggered = false; }

    public get reached(): string { return this._ctx.state.endingReached; }

    public defOf(id: string): EndingDef | undefined { return this._ctx.idx.ending.get(id); }

    /** 逐条判定（供结局预览/进度显示） */
    public evaluateAll(): EndingCheck[] {
        const ctx = this._ctx;
        const out: EndingCheck[] = [];
        for (const def of ctx.cfg.endings.endings) {
            const ok = ctx.systems.cond.check(def.conditions)
                || (def.altConditions ? ctx.systems.cond.check(def.altConditions) : false);
            out.push({ def, ok, score: ctx.state.endingScore[def.id] || 0 });
        }
        return out;
    }

    /** 最近结局进度（UI 用）：返回最接近达成的结局与其缺失条件数 */
    public progressOf(id: string): { ok: boolean; score: number; threshold: number } {
        const ctx = this._ctx;
        const def = ctx.idx.ending.get(id);
        if (!def) return { ok: false, score: 0, threshold: 0 };
        const ok = ctx.systems.cond.check(def.conditions)
            || (def.altConditions ? ctx.systems.cond.check(def.altConditions) : false);
        return { ok, score: ctx.state.endingScore[id] || 0, threshold: def.scoreThreshold };
    }

    private _onDayEnd(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (this._triggered || st.endingReached) return;

        const rules = ctx.cfg.endings.rules;
        // 覆灭：任何时候可触发
        const fumie = ctx.idx.ending.get('ending_fumie');
        if (fumie && ctx.systems.cond.check(fumie.conditions)) {
            this._trigger(fumie);
            return;
        }
        if (st.time.day < rules.earliestDay) return;

        // 其余结局按优先级 + 分数
        let best: { def: EndingDef; score: number } | null = null;
        for (const id of rules.priorityOrder) {
            if (id === 'ending_fumie') continue;
            const def = ctx.idx.ending.get(id);
            if (!def) continue;
            const ok = ctx.systems.cond.check(def.conditions)
                || (def.altConditions ? ctx.systems.cond.check(def.altConditions) : false);
            if (!ok) continue;
            const score = st.endingScore[id] || 0;
            if (score < def.scoreThreshold) continue;
            if (!best || score > best.score) best = { def, score };
        }
        if (best) this._trigger(best.def);
    }

    private _trigger(def: EndingDef): void {
        const ctx = this._ctx;
        const st = ctx.state;
        this._triggered = true;
        st.endingReached = def.id;
        st.endingDay = st.time.day;
        ctx.bus.emit(GameEvents.ENDING_REACHED, def.id);
        ctx.log(`【结局】${def.name} —— ${def.title}`, 'ending');
        Logger_i(def.id);
    }
}

function Logger_i(id: string): void {
    // 单独抽出以便在打包时保持结局日志格式一致
    // eslint-disable-next-line no-console
    console.log('[持械入明] 达成结局:', id);
}
