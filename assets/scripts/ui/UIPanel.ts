/**
 * ui/UIPanel.ts
 * ---------------------------------------------------------------------------
 * 面板基类：统一标题栏、遮罩、关闭按钮、生命周期与刷新约定。
 * 所有功能面板继承它，保证风格与行为一致。
 * ---------------------------------------------------------------------------
 */
import { Node, Color, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, divider, popIn, fadeOutDestroy, Layers_UI_2D } from './UIFactory';

export abstract class UIPanel {
    public node: Node;
    public readonly name: string;
    protected ctx = GameContext.I;
    protected body!: Node;
    protected width: number;
    protected height: number;
    protected title: string;
    protected closable: boolean;

    constructor(name: string, title: string, width: number, height: number, closable = true) {
        this.name = name;
        this.title = title;
        this.width = width;
        this.height = height;
        this.closable = closable;
        this.node = box(name, width, height);
        this._buildFrame();
        this.build();
    }

    /** 外框：背景 + 标题栏 + 关闭按钮 + 内容区 */
    private _buildFrame(): void {
        const w = this.width, h = this.height;
        const bg = panel('bg', w, h, UITheme.panel, UITheme.radius, UITheme.border);
        bg.parent = this.node;

        const titleH = 76;
        const bar = panel('titleBar', w - 12, titleH, UITheme.panelLight, 0);
        bar.parent = this.node;
        const btr = bar.getComponent(UITransform) as UITransform;
        btr.setAnchorPoint(0.5, 1);
        bar.setPosition(0, h / 2 - 6, 0);

        const tl = label(bar, this.title, UITheme.fontHead, UITheme.accent, { align: 'left', w: w - 140 });
        tl.node.setPosition(-(w - 140) / 2 + 20, 0, 0);

        if (this.closable) {
            const close = button(bar, 64, 52, '✕', () => this.hide(), { fontSize: 28, color: UITheme.panelDark });
            close.setPosition(w / 2 - 52, 0, 0);
        }
        divider(bar, w - 40, UITheme.borderDim).setPosition(0, -titleH / 2, 0);

        const bodyH = h - titleH - 24;
        this.body = box('body', w - 24, bodyH);
        this.body.parent = this.node;
        const tr = this.body.getComponent(UITransform) as UITransform;
        tr.setAnchorPoint(0.5, 1);
        this.body.setPosition(0, h / 2 - titleH - 14, 0);
    }

    /** 子类构建内容 */
    protected abstract build(): void;

    /** 显示（每次显示前刷新数据） */
    public show(): void {
        this.node.active = true;
        this.refresh();
        popIn(this.node);
        this.ctx.bus.emit('panel_opened', this.name);
    }

    public hide(): void {
        if (!this.node.active) return;
        this.node.active = false;
        this.onHide();
        this.ctx.bus.emit('panel_closed', this.name);
    }

    public destroy(): void {
        if (this.node.isValid) this.node.destroy();
    }

    public get visible(): boolean { return this.node.active; }

    /** 数据刷新（子类实现） */
    public refresh(): void { /* 子类覆写 */ }

    protected onHide(): void { /* 子类覆写 */ }

    /** 重建内容区（列表类面板常用） */
    protected clearBody(): void {
        this.body.destroyAllChildren();
    }

    /** 便捷：在内容区顶部追加一行文字 */
    protected addText(text: string, size: number, color: Color, y: number, align: 'left' | 'center' = 'left'): void {
        const l = label(this.body, text, size, color, { align, w: this.width - 60 });
        const tr = l.node.getComponent(UITransform) as UITransform;
        tr.setAnchorPoint(align === 'left' ? 0 : 0.5, 1);
        l.node.setPosition(align === 'left' ? -(this.width - 60) / 2 : 0, y, 0);
    }
}

/** 全屏半透明遮罩 */
export function makeMask(w: number, h: number, alpha = 200): Node {
    const n = panel('mask', w, h, new Color(10, 8, 6, alpha));
    n.layer = Layers_UI_2D();
    return n;
}

export { fadeOutDestroy };
