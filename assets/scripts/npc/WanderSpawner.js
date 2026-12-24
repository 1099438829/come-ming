/**
 * npc/WanderSpawner.ts
 * ---------------------------------------------------------------------------
 * 流动 NPC 生成：流民一家、货郎、溃兵、后金探子、游方僧。
 * 全部由 config/npcs.json 的 wanderers 表驱动。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { NpcFactory } from './NpcFactory';
export class WanderSpawner {
    constructor() {
        this._ctx = GameContext.I;
        this._factory = new NpcFactory();
    }
    init() {
        const bus = this._ctx.bus;
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.HOUR_TICK, this._onHour, this);
    }
    _onDayBegin() {
        const ctx = this._ctx;
        const st = ctx.state;
        const cfg = ctx.cfg;
        for (const def of cfg.npcs.wanderers) {
            const arr = def.arrival;
            if (st.time.day < arr.dayMin)
                continue;
            if (arr.gapDays && st.time.day - st.lastWanderDay < arr.gapDays)
                continue;
            if (arr.condition && !ctx.systems.cond.check(arr.condition))
                continue;
            const exists = st.npcs.some((n) => n.isWanderer && n.defId === def.id && n.present && n.alive);
            if (exists)
                continue;
            if (!ctx.rng.chance(arr.chance))
                continue;
            this.spawn(def.id);
        }
        // 条件登场的固定 NPC（秀才、百户、马商、后金头领等）
        for (const def of cfg.npcs.npcs) {
            if (def.presence === 'start')
                continue;
            const exists = st.npcs.some((n) => n.defId === def.id);
            if (exists)
                continue;
            const arr = def.arrival;
            if (!arr)
                continue;
            if (st.time.day < arr.dayMin)
                continue;
            if (arr.condition && !ctx.systems.cond.check(arr.condition))
                continue;
            if (!ctx.rng.chance(arr.chance))
                continue;
            ctx.systems.npc.arriveFixedNpc(def.id);
        }
    }
    _onHour() {
        const ctx = this._ctx;
        const st = ctx.state;
        const now = st.time.totalHours;
        for (const n of st.npcs) {
            if (!n.isWanderer || !n.present || !n.alive)
                continue;
            if (n.leaveHour > 0 && now >= n.leaveHour) {
                ctx.systems.npc.dismissWanderer(n.uid);
            }
        }
    }
    /** 生成一个流动 NPC */
    spawn(defId) {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = ctx.idx.wanderer.get(defId);
        if (!def)
            return null;
        const state = this._factory.createWanderer(defId);
        if (!state)
            return null;
        st.npcs.push(state);
        st.lastWanderDay = st.time.day;
        ctx.systems.npc.spawnAgent(state);
        ctx.bus.emit(GameEvents.NPC_ARRIVED, state.uid);
        const text = ctx.fmt('log', 'log_wanderer_arrive', { name: state.name, role: def.role });
        ctx.log(text === 'log_wanderer_arrive' ? `${state.name}（${def.role}）来到了寨门前。` : text, 'story');
        ctx.toast(`${state.name} 来到寨中`, 'info');
        return state;
    }
}
