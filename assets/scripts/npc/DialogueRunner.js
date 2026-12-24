/**
 * npc/DialogueRunner.ts
 * ---------------------------------------------------------------------------
 * 对话树执行器：解析 config/dialogues.json 的节点、条件分支与效果。
 * UI 层只负责展示当前节点并把玩家选择回传。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
export class DialogueRunner {
    constructor() {
        this._ctx = GameContext.I;
        this._current = null;
        this._npcUid = '';
        this._rootId = '';
        this._active = false;
    }
    init() {
        this._ctx.bus.on(GameEvents.DIALOGUE_START, this._onStart, this);
    }
    _onStart(dialogueId, npcUid) {
        this.start(dialogueId, npcUid);
    }
    /** 开始一段对话 */
    start(dialogueId, npcUid) {
        const ctx = this._ctx;
        const node = ctx.idx.dialogue.get(dialogueId);
        if (!node)
            return false;
        this._rootId = dialogueId;
        this._npcUid = npcUid || '';
        this._active = true;
        this._enterNode(node);
        return true;
    }
    _enterNode(node) {
        this._current = node;
        const ctx = this._ctx;
        if (node.effects && node.effects.length)
            ctx.systems.effect.apply(node.effects, `dialogue:${node.id}`);
        ctx.bus.emit(GameEvents.DIALOGUE_NODE, this.view());
    }
    /** 当前展示内容 */
    view() {
        const ctx = this._ctx;
        const n = this._current;
        if (!n)
            return null;
        const speakerName = this._speakerName(n.speaker);
        const choices = [];
        if (n.choices) {
            n.choices.forEach((c, i) => {
                const ok = !c.cond || ctx.systems.cond.check(c.cond);
                if (!ok)
                    return;
                choices.push({ text: c.text, hint: c.hint || '', enabled: true, index: i });
            });
        }
        return {
            nodeId: n.id,
            speaker: speakerName,
            text: n.text,
            choices,
            ended: choices.length === 0 && !n.next,
        };
    }
    _speakerName(speaker) {
        if (!speaker || speaker === 'self' || speaker === 'player')
            return this._ctx.t('ui', 'you');
        if (speaker.indexOf('npc_') === 0) {
            const st = this._ctx.state.npcs.find((x) => x.defId === speaker);
            if (st)
                return st.name;
            const def = this._ctx.idx.npc.get(speaker);
            if (def)
                return def.name;
        }
        if (this._npcUid) {
            const st = this._ctx.state.npcs.find((x) => x.uid === this._npcUid);
            if (st)
                return st.name;
        }
        return speaker;
    }
    /** 选择某一项 */
    choose(index) {
        const ctx = this._ctx;
        const n = this._current;
        if (!n || !n.choices) {
            this.finish();
            return null;
        }
        const c = n.choices[index];
        if (!c)
            return this.view();
        if (c.effects && c.effects.length)
            ctx.systems.effect.apply(c.effects, `dialogue:${n.id}#${index}`);
        if (c.next) {
            const nx = ctx.idx.dialogue.get(c.next);
            if (nx) {
                this._enterNode(nx);
                return this.view();
            }
        }
        this.finish();
        return null;
    }
    /** 继续（无选项节点） */
    next() {
        const ctx = this._ctx;
        const n = this._current;
        if (!n)
            return null;
        if (n.next) {
            const nx = ctx.idx.dialogue.get(n.next);
            if (nx) {
                this._enterNode(nx);
                return this.view();
            }
        }
        this.finish();
        return null;
    }
    finish() {
        this._current = null;
        this._active = false;
        this._ctx.bus.emit(GameEvents.DIALOGUE_END, this._rootId, this._npcUid);
        this._rootId = '';
        this._npcUid = '';
    }
    get active() { return this._active; }
    get npcUid() { return this._npcUid; }
    get currentNode() { return this._current; }
}
