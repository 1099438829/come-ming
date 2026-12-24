/**
 * npc/DialogueRunner.ts
 * ---------------------------------------------------------------------------
 * 对话树执行器：解析 config/dialogues.json 的节点、条件分支与效果。
 * UI 层只负责展示当前节点并把玩家选择回传。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { DialogueChoice, DialogueNode } from '../data/ConfigTypes';

export interface DialogueView {
    nodeId: string;
    speaker: string;
    text: string;
    choices: { text: string; hint: string; enabled: boolean; index: number }[];
    ended: boolean;
}

export class DialogueRunner {
    private _ctx = GameContext.I;
    private _current: DialogueNode | null = null;
    private _npcUid = '';
    private _rootId = '';
    private _active = false;

    public init(): void {
        this._ctx.bus.on(GameEvents.DIALOGUE_START, this._onStart, this);
    }

    private _onStart(dialogueId: string, npcUid: string): void {
        this.start(dialogueId, npcUid);
    }

    /** 开始一段对话 */
    public start(dialogueId: string, npcUid: string): boolean {
        const ctx = this._ctx;
        const node = ctx.idx.dialogue.get(dialogueId);
        if (!node) return false;
        this._rootId = dialogueId;
        this._npcUid = npcUid || '';
        this._active = true;
        this._enterNode(node);
        return true;
    }

    private _enterNode(node: DialogueNode): void {
        this._current = node;
        const ctx = this._ctx;
        if (node.effects && node.effects.length) ctx.systems.effect.apply(node.effects, `dialogue:${node.id}`);
        ctx.bus.emit(GameEvents.DIALOGUE_NODE, this.view());
    }

    /** 当前展示内容 */
    public view(): DialogueView | null {
        const ctx = this._ctx;
        const n = this._current;
        if (!n) return null;
        const speakerName = this._speakerName(n.speaker);
        const choices: DialogueView['choices'] = [];
        if (n.choices) {
            n.choices.forEach((c, i) => {
                const ok = !c.cond || ctx.systems.cond.check(c.cond);
                if (!ok) return;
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

    private _speakerName(speaker: string): string {
        if (!speaker || speaker === 'self' || speaker === 'player') return this._ctx.t('ui', 'you');
        if (speaker.indexOf('npc_') === 0) {
            const st = this._ctx.state.npcs.find((x) => x.defId === speaker);
            if (st) return st.name;
            const def = this._ctx.idx.npc.get(speaker);
            if (def) return def.name;
        }
        if (this._npcUid) {
            const st = this._ctx.state.npcs.find((x) => x.uid === this._npcUid);
            if (st) return st.name;
        }
        return speaker;
    }

    /** 选择某一项 */
    public choose(index: number): DialogueView | null {
        const ctx = this._ctx;
        const n = this._current;
        if (!n || !n.choices) { this.finish(); return null; }
        const c: DialogueChoice | undefined = n.choices[index];
        if (!c) return this.view();
        if (c.effects && c.effects.length) ctx.systems.effect.apply(c.effects, `dialogue:${n.id}#${index}`);
        if (c.next) {
            const nx = ctx.idx.dialogue.get(c.next);
            if (nx) { this._enterNode(nx); return this.view(); }
        }
        this.finish();
        return null;
    }

    /** 继续（无选项节点） */
    public next(): DialogueView | null {
        const ctx = this._ctx;
        const n = this._current;
        if (!n) return null;
        if (n.next) {
            const nx = ctx.idx.dialogue.get(n.next);
            if (nx) { this._enterNode(nx); return this.view(); }
        }
        this.finish();
        return null;
    }

    public finish(): void {
        this._current = null;
        this._active = false;
        this._ctx.bus.emit(GameEvents.DIALOGUE_END, this._rootId, this._npcUid);
        this._rootId = '';
        this._npcUid = '';
    }

    public get active(): boolean { return this._active; }
    public get npcUid(): string { return this._npcUid; }
    public get currentNode(): DialogueNode | null { return this._current; }
}
