/**
 * ui/MainMenuPanel.ts
 * ---------------------------------------------------------------------------
 * 主菜单：新开一局 / 继续存档 / 设置 / 关于。
 * 竖屏布局，标题与副标题取自 config/locale.zh.json。
 * ---------------------------------------------------------------------------
 */
import { Color, Node, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, Layers_UI_2D, fadeInUp } from './UIFactory';

export class MainMenuPanel {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;
    private _subLabel!: Node;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('MainMenuPanel', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const ctx = this.ctx;
        const w = this._w;
        const h = this._h;

        const mask = panel('mask', w, h, new Color(16, 13, 11, 250));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;

        const title = label(this.node, '持 械 入 明', UITheme.fontTitle + 22, UITheme.accent, { align: 'center', w: w - 60 });
        title.node.setPosition(0, h * 0.28, 0);
        const sub = label(this.node, '崇祯元年 · 北边 · 一座破寨 · 五个人 · 最后几十发子弹',
            UITheme.fontSmall, UITheme.loess, { align: 'center', w: w - 60, h: 80 });
        sub.node.setPosition(0, h * 0.28 - 92, 0);
        this._subLabel = sub.node;

        const bw = w - 200;
        let y = h * 0.02;
        const gap = 104;

        button(this.node, bw, 88, ctx.t('ui', 'menu_new'), () => {
            ctx.systems.audio.playSfx('confirm');
            ctx.bus.emit('request_new_game');
        }, { fontSize: UITheme.fontHead, color: UITheme.accentDim }).setPosition(0, y, 0);
        y -= gap;

        button(this.node, bw, 88, ctx.t('ui', 'menu_continue'), () => {
            ctx.systems.audio.playSfx('confirm');
            ctx.bus.emit('request_continue');
        }, { fontSize: UITheme.fontHead, color: UITheme.panelLight }).setPosition(0, y, 0);
        y -= gap;

        button(this.node, bw, 88, ctx.t('ui', 'menu_load'), () => {
            ctx.systems.audio.playSfx('click');
            ctx.systems.ui.openPanel('save');
        }, { fontSize: UITheme.fontHead, color: UITheme.panelLight }).setPosition(0, y, 0);
        y -= gap;

        button(this.node, bw, 88, ctx.t('ui', 'menu_settings'), () => {
            ctx.systems.audio.playSfx('click');
            ctx.systems.ui.openPanel('settings');
        }, { fontSize: UITheme.fontHead, color: UITheme.panelLight }).setPosition(0, y, 0);
        y -= gap;

        button(this.node, bw, 88, ctx.t('ui', 'menu_about'), () => this._about(),
            { fontSize: UITheme.fontHead, color: UITheme.panelLight }).setPosition(0, y, 0);

        const foot = label(this.node, ctx.t('ui', 'menu_foot'), UITheme.fontTiny, UITheme.inkDim, { align: 'center', w: w - 80, h: 110 });
        foot.node.setPosition(0, -h * 0.34, 0);
    }

    private _about(): void {
        const ctx = this.ctx;
        ctx.systems.ui.confirm(ctx.t('ui', 'menu_about'),
            ctx.t('ui', 'about_text'),
            () => { void 0; });
    }

    public show(): void {
        this._visible = true;
        this.node.active = true;
        fadeInUp(this.node, 30, 0.28);
    }

    public hide(): void {
        this._visible = false;
        this.node.active = false;
    }

    public get visible(): boolean { return this._visible; }
    public get subLabel(): Node { return this._subLabel; }
}
