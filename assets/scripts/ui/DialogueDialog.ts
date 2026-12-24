/**
 * ui/DialogueDialog.ts
 * ---------------------------------------------------------------------------
 * 对话弹窗：NPC 对话树展示与选项。文本与分支全部来自 config/dialogues.json。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { DialogueView } from '../npc/DialogueRunner';
import { UITheme } from './UITheme';
import { box, panel, label, button, Layers_UI_2D, popIn } from './UIFactory';

export class DialogueDialog {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;
    private _speakerLabel!: Label;
    private _textLabel!: Label;
    private _choiceBox!: Node;
    private _hintLabel!: Label;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('DialogueDialog', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const w = this._w - 40;
        const h = Math.round(this._h * 0.44);

        const bg = panel('bg', w, h, new Color(22, 19, 16, 246), UITheme.radius, UITheme.loess);
        bg.layer = Layers_UI_2D();
        bg.parent = this.node;
        const btr = bg.getComponent(UITransform) as UITransform;
        btr.setAnchorPoint(0.5, 0);
        bg.setPosition(0, -this._h / 2 + 20, 0);

        this._speakerLabel = label(bg, '', UITheme.fontHead, UITheme.accent, { align: 'left', w: w - 60 });
        this._speakerLabel.node.setPosition(-(w - 60) / 2, h - 52, 0);

        this._textLabel = label(bg, '', UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 60, h: Math.round(h * 0.34) });
        this._textLabel.node.setPosition(0, h - 84 - h * 0.17, 0);

        this._choiceBox = box('choices', w - 50, Math.round(h * 0.42));
        this._choiceBox.layer = Layers_UI_2D();
        this._choiceBox.parent = bg;
        const ctr = this._choiceBox.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 1);
        this._choiceBox.setPosition(0, h - 92 - h * 0.36, 0);

        this._hintLabel = label(bg, '', UITheme.fontTiny, UITheme.inkDim, { align: 'right', w: w - 60 });
        this._hintLabel.node.setPosition((w - 60) / 2, 26, 0);
    }

    public showView(view: DialogueView | null): void {
        if (!view) { this.hide(); return; }
        this._visible = true;
        this.node.active = true;
        this._speakerLabel.string = view.speaker;
        this._textLabel.string = view.text;
        this._choiceBox.destroyAllChildren();

        const w = this._w - 100;
        if (view.choices.length === 0) {
            const b = button(this._choiceBox, w, 76,
                view.ended ? this.ctx.t('ui', 'btn_leave') : this.ctx.t('ui', 'btn_continue'),
                () => {
                    const v = this.ctx.systems.npc.dialogue.next();
                    if (v) this.showView(v);
                }, { fontSize: UITheme.fontSmall, color: UITheme.panelLight });
            const btr = b.getComponent(UITransform) as UITransform;
            btr.setAnchorPoint(0.5, 1);
            b.setPosition(0, 0, 0);
        } else {
            view.choices.forEach((c, i) => {
                const text = c.hint ? `${c.text}\n（${c.hint}）` : c.text;
                const b = button(this._choiceBox, w, 80, text, () => {
                    const v = this.ctx.systems.npc.dialogue.choose(c.index);
                    if (v) this.showView(v);
                }, { fontSize: UITheme.fontSmall, color: UITheme.panelLight });
                const btr = b.getComponent(UITransform) as UITransform;
                btr.setAnchorPoint(0.5, 1);
                b.setPosition(0, -i * 90, 0);
            });
        }
        this._hintLabel.string = this.ctx.t('ui', 'dialogue_hint');
        popIn(this.node);
        this.ctx.systems.audio.playSfx('dialogue');
        this.ctx.systems.time.setPaused(true);
    }

    public hide(): void {
        if (!this._visible) return;
        this._visible = false;
        this.node.active = false;
        const uid = this.ctx.systems.npc.dialogue.npcUid;
        if (uid) this.ctx.systems.npc.endDialogue(uid);
        this.ctx.systems.time.setPaused(false);
    }

    public get visible(): boolean { return this._visible; }
}
