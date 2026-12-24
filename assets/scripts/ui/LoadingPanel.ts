/**
 * ui/LoadingPanel.ts
 * ---------------------------------------------------------------------------
 * 加载面板：配置表读取、世界分批构建时的进度与提示文案。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, progressBar, ProgressBarUI, Layers_UI_2D } from './UIFactory';

export class LoadingPanel {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _textLabel!: Label;
    private _tipLabel!: Label;
    private _bar!: ProgressBarUI;
    private _visible = false;
    private _tips: string[] = [];
    private _tipTimer = 0;
    private _tipIndex = 0;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('LoadingPanel', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const mask = panel('mask', this._w, this._h, new Color(14, 12, 10, 255));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;

        label(this.node, '持 械 入 明', UITheme.fontTitle + 12, UITheme.accent, { align: 'center', w: this._w - 60 })
            .node.setPosition(0, this._h * 0.18, 0);
        label(this.node, '崇祯元年 · 北边 · 一座破寨', UITheme.fontSmall, UITheme.loessDim, { align: 'center', w: this._w - 60 })
            .node.setPosition(0, this._h * 0.18 - 74, 0);

        this._bar = progressBar(this.node, this._w - 160, 18, UITheme.accent);
        this._bar.node.setPosition(0, -60, 0);

        this._textLabel = label(this.node, '', UITheme.fontBody, UITheme.ink, { align: 'center', w: this._w - 80 });
        this._textLabel.node.setPosition(0, -112, 0);

        this._tipLabel = label(this.node, '', UITheme.fontSmall, UITheme.inkDim, { align: 'center', w: this._w - 100, h: 120 });
        this._tipLabel.node.setPosition(0, -230, 0);
    }

    public show(text: string): void {
        this._visible = true;
        this.node.active = true;
        this._textLabel.string = text;
        const tips = this.ctx.cfg ? this.ctx.cfg.locale.tips : null;
        this._tips = tips ? Object.keys(tips).map((k) => tips[k]) : [];
        this._tipIndex = 0;
        this._tipTimer = 0;
        this._nextTip();
    }

    private _nextTip(): void {
        if (this._tips.length === 0) { this._tipLabel.string = ''; return; }
        this._tipLabel.string = this._tips[this._tipIndex % this._tips.length];
        this._tipIndex++;
    }

    public setProgress(p: number, text?: string): void {
        this._bar.setRatio(p);
        if (text) this._textLabel.string = text;
    }

    public update(dt: number): void {
        if (!this._visible) return;
        this._tipTimer -= dt;
        if (this._tipTimer <= 0) {
            this._tipTimer = 2.6;
            this._nextTip();
        }
    }

    public hide(): void {
        this._visible = false;
        this.node.active = false;
    }

    public get visible(): boolean { return this._visible; }
}
