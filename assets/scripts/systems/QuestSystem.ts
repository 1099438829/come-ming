/**
 * systems/QuestSystem.ts
 * ---------------------------------------------------------------------------
 * 任务链系统：NPC 任务按步骤推进，达成后发放奖励并解锁后续任务。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { QuestDef } from '../data/ConfigTypes';
import { QuestStatus } from '../core/GameState';

export interface QuestView {
    def: QuestDef;
    status: QuestStatus;
    step: number;
    stepDesc: string;
    progressText: string;
    canAccept: boolean;
    reason: string;
}

export class QuestSystem {
    private _ctx = GameContext.I;

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.DAY_BEGIN, this._onTick, this);
        bus.on(GameEvents.BUILDING_CHANGED, this._onTick, this);
        bus.on(GameEvents.TECH_FINISHED, this._onTick, this);
        bus.on(GameEvents.POPULATION_CHANGED, this._onTick, this);
        bus.on(GameEvents.UNITS_CHANGED, this._onTick, this);
        bus.on(GameEvents.BATTLE_END, this._onTick, this);
        bus.on(GameEvents.RESOURCE_CHANGED, this._onTick, this);
    }

    public statusOf(questId: string): QuestStatus {
        const q = this._ctx.state.quests[questId];
        return q ? q.status : 'locked';
    }

    public defOf(questId: string): QuestDef | undefined { return this._ctx.idx.quest.get(questId); }

    /** 某 NPC 的全部任务视图 */
    public questsOfNpc(npcDefId: string): QuestView[] {
        const out: QuestView[] = [];
        for (const q of this._ctx.cfg.quests.quests) {
            if (q.npc !== npcDefId) continue;
            out.push(this.viewOf(q));
        }
        return out;
    }

    public activeQuests(): QuestView[] {
        const out: QuestView[] = [];
        for (const q of this._ctx.cfg.quests.quests) {
            const v = this.viewOf(q);
            if (v.status === 'active') out.push(v);
        }
        return out;
    }

    public viewOf(def: QuestDef): QuestView {
        const st = this._ctx.state;
        const rt = st.quests[def.id];
        const status: QuestStatus = rt ? rt.status : 'locked';
        const step = rt ? rt.step : 0;
        const cur = def.steps[Math.min(step, def.steps.length - 1)];
        const acc = this._canAccept(def);
        return {
            def,
            status,
            step,
            stepDesc: cur ? cur.desc : '',
            progressText: `${Math.min(step, def.steps.length)}/${def.steps.length}`,
            canAccept: status === 'locked' && acc.ok,
            reason: acc.reason,
        };
    }

    private _canAccept(def: QuestDef): { ok: boolean; reason: string } {
        const ctx = this._ctx;
        const st = ctx.state;
        const rt = st.quests[def.id];
        if (rt && rt.status !== 'locked') return { ok: false, reason: '' };
        const req = def.requires;
        if (!req) return { ok: true, reason: '' };
        if (req.affinity !== undefined) {
            const npc = st.npcs.find((n) => n.defId === def.npc && n.alive);
            if (!npc) return { ok: false, reason: '此人不在寨中' };
            if (npc.affinity < req.affinity) return { ok: false, reason: `好感需 ${req.affinity}（当前 ${Math.round(npc.affinity)}）` };
        }
        if (req.questDone && this.statusOf(req.questDone) !== 'done') {
            const q = this.defOf(req.questDone);
            return { ok: false, reason: `需先完成「${q ? q.name : req.questDone}」` };
        }
        if (req.flag && !st.flags[req.flag]) return { ok: false, reason: '前置事件未达成' };
        return { ok: true, reason: '' };
    }

    /** 接下任务 */
    public accept(questId: string): boolean {
        const ctx = this._ctx;
        const def = this.defOf(questId);
        if (!def) return false;
        const can = this._canAccept(def);
        if (!can.ok) { if (can.reason) ctx.toast(can.reason, 'warn'); return false; }
        ctx.state.quests[questId] = { status: 'active', step: 0, acceptedDay: ctx.state.time.day, doneDay: -1 };
        ctx.bus.emit(GameEvents.QUEST_ACCEPTED, questId);
        ctx.log(`接下：「${def.name}」。`, 'quest');
        this._onTick();
        return true;
    }

    /** 推进检查 */
    private _onTick(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (!st) return;
        for (const def of ctx.cfg.quests.quests) {
            const rt = st.quests[def.id];
            if (!rt || rt.status !== 'active') continue;
            // 逐步骤判定
            let advanced = false;
            while (rt.step < def.steps.length && ctx.systems.cond.check(def.steps[rt.step].cond)) {
                rt.step++;
                advanced = true;
            }
            if (advanced) ctx.bus.emit(GameEvents.QUEST_UPDATED, def.id, rt.step);
            if (rt.step >= def.steps.length) this._complete(def);
        }
    }

    private _complete(def: QuestDef): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const rt = st.quests[def.id];
        rt.status = 'done';
        rt.doneDay = st.time.day;
        ctx.systems.effect.apply(def.reward.effects, `quest:${def.id}`);
        ctx.bus.emit(GameEvents.QUEST_COMPLETED, def.id);
        ctx.log(`完成：「${def.name}」。`, 'quest');
        ctx.toast(`任务完成：${def.name}`, 'good');
    }

    /** 任务失败（NPC 死亡等触发） */
    public fail(questId: string, reason = ''): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const rt = st.quests[questId];
        if (!rt || rt.status === 'done') return;
        const def = this.defOf(questId);
        rt.status = 'failed';
        if (def && def.failEffects) ctx.systems.effect.apply(def.failEffects, `questfail:${questId}`);
        ctx.bus.emit(GameEvents.QUEST_UPDATED, questId, rt.step);
        if (def) ctx.log(`「${def.name}」再也做不到了${reason ? '：' + reason : ''}。`, 'danger');
    }

    /** NPC 死亡时，其任务链全部失败 */
    public failQuestsOfNpc(npcDefId: string, reason: string): void {
        for (const q of this._ctx.cfg.quests.quests) {
            if (q.npc !== npcDefId) continue;
            const s = this.statusOf(q.id);
            if (s === 'active' || s === 'locked') this.fail(q.id, reason);
        }
    }
}
