/**
 * ui/GameOverPanel.ts
 * ---------------------------------------------------------------------------
 * 覆灭面板：寨破人亡时的失败结算。可读取存档或重开一局。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, Layers_UI_2D, popIn } from './UIFactory';

export class GameOverPanel {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;
    private _reasonLabel!: Label;
    private _statLabel!: Label;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('GameOverPanel', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const w = this._w - 60;
        const h = Math.round(this._h * 0.56);

        const mask = panel('mask', this._w, this._h, new Color(10, 4, 4, 236));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;

        const bg = panel('bg', w, h, new Color(30, 18, 16, 250), UITheme.radius, UITheme.danger);
        bg.layer = Layers_UI_2D();
        bg.parent = this.node;

        label(bg, this.ctx.t('ending', 'gameover_title'), UITheme.fontTitle, UITheme.danger, { align: 'center', w: w - 60 })
            .node.setPosition(0, h / 2 - 70, 0);

        this._reasonLabel = label(bg, '', UITheme.fontBody, UITheme.ink, { align: 'center', w: w - 60, h: 120 });
        this._reasonLabel.node.setPosition(0, h / 2 - 180, 0);

        this._statLabel = label(bg, '', UITheme.fontSmall, UITheme.loess, { align: 'center', w: w - 60, h: 110 });
        this._statLabel.node.setPosition(0, -40, 0);

        const bw = (w - 70) / 2;
        button(bg, bw, 80, this.ctx.t('ui', 'btn_load_save'), () => {
            this.hide();
            this.ctx.systems.ui.openPanel('save');
        }, { fontSize: UITheme.fontSmall }).setPosition(-bw / 2 - 8, -h / 2 + 66, 0);
        button(bg, bw, 80, this.ctx.t('ui', 'btn_new_game'), () => {
            this.ctx.bus.emit('request_new_game');
            this.hide();
        }, { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(bw / 2 + 8, -h / 2 + 66, 0);
    }

    public showReason(reason: string): void {
        const ctx = this.ctx;
        this._visible = true;
        this.node.active = true;
        this._reasonLabel.string = reason || ctx.t('ending', 'gameover_reason');
        const st = ctx.state;
        const s = st.stats;
        this._statLabel.string = [
            `${ctx.t('ending', 'days')} ${st.time.day}`,
            `${ctx.t('ending', 'pop')} ${st.population.total}`,
            `${ctx.t('ending', 'kills')} ${s.kills}`,
            `${ctx.t('ending', 'ammo_used')} ${ctx.systems.ammo.totalCarried() - ctx.systems.ammo.totalLeft()}`,
        ].join('　');
        ctx.systems.audio.playSfx('defeat');
        ctx.systems.time.setPaused(true);
        popIn(this.node);
    }

    public hide(): void {
        if (!this._visible) return;
        this._visible = false;
        this.node.active = false;
    }

    public get visible(): boolean { return this._visible; }
}
