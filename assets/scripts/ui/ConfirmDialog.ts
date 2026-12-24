/**
 * ui/ConfirmDialog.ts
 * ---------------------------------------------------------------------------
 * 通用确认弹窗。用于拆除建筑、处决 NPC、清空存档等不可逆操作。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, Layers_UI_2D, popIn } from './UIFactory';

export class ConfirmDialog {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;
    private _titleLabel!: Label;
    private _textLabel!: Label;
    private _onOk: (() => void) | null = null;
    private _onCancel: (() => void) | null = null;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('ConfirmDialog', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const w = this._w - 120;
        const h = 340;

        const mask = panel('mask', this._w, this._h, new Color(6, 5, 4, 190));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;

        const bg = panel('bg', w, h, UITheme.panel, UITheme.radius, UITheme.border);
        bg.layer = Layers_UI_2D();
        bg.parent = this.node;

        this._titleLabel = label(bg, '', UITheme.fontHead, UITheme.accent, { align: 'center', w: w - 40 });
        this._titleLabel.node.setPosition(0, h / 2 - 54, 0);

        this._textLabel = label(bg, '', UITheme.fontBody, UITheme.ink, { align: 'center', w: w - 60, h: 140 });
        this._textLabel.node.setPosition(0, 10, 0);

        const bw = (w - 60) / 2;
        button(bg, bw, 78, this.ctx.t('ui', 'btn_cancel'), () => this._cancel(),
            { fontSize: UITheme.fontSmall }).setPosition(-bw / 2 - 6, -h / 2 + 60, 0);
        button(bg, bw, 78, this.ctx.t('ui', 'btn_confirm'), () => this._ok(),
            { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(bw / 2 + 6, -h / 2 + 60, 0);
    }

    public show(title: string, text: string, onOk: () => void, onCancel?: () => void): void {
        this._titleLabel.string = title;
        this._textLabel.string = text;
        this._onOk = onOk;
        this._onCancel = onCancel || null;
        this._visible = true;
        this.node.active = true;
        popIn(this.node);
    }

    private _ok(): void {
        const f = this._onOk;
        this.hide();
        this.ctx.systems.audio.playSfx('confirm');
        if (f) f();
    }

    private _cancel(): void {
        const f = this._onCancel;
        this.hide();
        this.ctx.systems.audio.playSfx('cancel');
        if (f) f();
    }

    public hide(): void {
        this._visible = false;
        this.node.active = false;
        this._onOk = null;
        this._onCancel = null;
    }

    public get visible(): boolean { return this._visible; }
}
