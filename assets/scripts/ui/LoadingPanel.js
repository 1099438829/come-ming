/**
 * ui/LoadingPanel.ts
 * ---------------------------------------------------------------------------
 * 加载面板：配置表读取、世界分批构建时的进度与提示文案。
 * ---------------------------------------------------------------------------
 */
import { Color } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, progressBar, Layers_UI_2D } from './UIFactory';
export class LoadingPanel {
    constructor(parent, width, height) {
        this.ctx = GameContext.I;
        this._visible = false;
        this._tips = [];
        this._tipTimer = 0;
        this._tipIndex = 0;
        this._w = width;
        this._h = height;
        this.node = box('LoadingPanel', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }
    _build() {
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
    show(text) {
        this._visible = true;
        this.node.active = true;
        this._textLabel.string = text;
        const tips = this.ctx.cfg ? this.ctx.cfg.locale.tips : null;
        this._tips = tips ? Object.keys(tips).map((k) => tips[k]) : [];
        this._tipIndex = 0;
        this._tipTimer = 0;
        this._nextTip();
    }
    _nextTip() {
        if (this._tips.length === 0) {
            this._tipLabel.string = '';
            return;
        }
        this._tipLabel.string = this._tips[this._tipIndex % this._tips.length];
        this._tipIndex++;
    }
    setProgress(p, text) {
        this._bar.setRatio(p);
        if (text)
            this._textLabel.string = text;
    }
    update(dt) {
        if (!this._visible)
            return;
        this._tipTimer -= dt;
        if (this._tipTimer <= 0) {
            this._tipTimer = 2.6;
            this._nextTip();
        }
    }
    hide() {
        this._visible = false;
        this.node.active = false;
    }
    get visible() { return this._visible; }
}
