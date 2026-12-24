/**
 * ui/EndingPanel.ts
 * ---------------------------------------------------------------------------
 * 结局面板：扶明 / 割据 / 出海 / 覆灭。展示结局正文、后记与本局统计。
 * 结局全部来自 config/endings.json，判定由 EndingSystem 负责。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, scrollArea, ScrollArea, Layers_UI_2D, popIn } from './UIFactory';

export class EndingPanel {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;
    private _titleLabel!: Label;
    private _nameLabel!: Label;
    private _scroll!: ScrollArea;
    private _statLabel!: Label;
    private _bg!: Node;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('EndingPanel', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const w = this._w - 60;
        const h = Math.round(this._h * 0.78);

        const mask = panel('mask', this._w, this._h, new Color(6, 5, 4, 236));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;

        const bg = panel('bg', w, h, UITheme.panelDark, UITheme.radius, UITheme.accent);
        bg.layer = Layers_UI_2D();
        bg.parent = this.node;
        bg.setPosition(0, 0, 0);
        this._bg = bg;

        this._titleLabel = label(bg, '', UITheme.fontTitle, UITheme.accent, { align: 'center', w: w - 60 });
        this._titleLabel.node.setPosition(0, h / 2 - 60, 0);

        this._nameLabel = label(bg, '', UITheme.fontHead, UITheme.ink, { align: 'center', w: w - 60 });
        this._nameLabel.node.setPosition(0, h / 2 - 122, 0);

        this._scroll = scrollArea(bg, w - 50, h - 360, 14);
        const str = this._scroll.node.getComponent(UITransform) as UITransform;
        str.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, h / 2 - 160, 0);

        this._statLabel = label(bg, '', UITheme.fontSmall, UITheme.loess, { align: 'center', w: w - 50, h: 100 });
        this._statLabel.node.setPosition(0, -h / 2 + 140, 0);

        const bw = (w - 70) / 2;
        button(bg, bw, 78, this.ctx.t('ui', 'btn_continue_sandbox'), () => this.hide(),
            { fontSize: UITheme.fontSmall, color: UITheme.panelLight }).setPosition(-bw / 2 - 8, -h / 2 + 56, 0);
        button(bg, bw, 78, this.ctx.t('ui', 'btn_new_game'), () => {
            this.ctx.bus.emit('request_new_game');
            this.hide();
        }, { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(bw / 2 + 8, -h / 2 + 56, 0);
    }

    public showEnding(endingId: string): void {
        const ctx = this.ctx;
        const def = ctx.idx.ending.get(endingId);
        if (!def) return;
        this._visible = true;
        this.node.active = true;
        this._titleLabel.string = def.title;
        this._nameLabel.string = def.name;

        this._scroll.clear();
        const w = this._w - 110;
        label(this._scroll.content, def.text, UITheme.fontBody, UITheme.ink, { w: w - 20, align: 'left' });
        label(this._scroll.content, '——', UITheme.fontSmall, UITheme.loessDim, { w: w - 20, align: 'center' });
        label(this._scroll.content, def.epilogue, UITheme.fontSmall, UITheme.inkDim, { w: w - 20, align: 'left' });

        const st = ctx.state;
        const s = st.stats;
        this._statLabel.string = [
            `${ctx.t('ending', 'days')} ${st.time.day}`,
            `${ctx.t('ending', 'pop')} ${st.population.total}`,
            `${ctx.t('ending', 'battles')} ${s.battlesWon}/${s.battlesWon + s.battlesLost}`,
            `${ctx.t('ending', 'kills')} ${s.kills}`,
            `${ctx.t('ending', 'ammo_used')} ${ctx.systems.ammo.totalCarried() - ctx.systems.ammo.totalLeft()}`,
            `${ctx.t('ending', 'npcs_died')} ${s.npcsDied}`,
        ].join('　');

        ctx.systems.audio.playMusic('ending');
        ctx.systems.audio.playSfx('ending');
        ctx.systems.time.setPaused(true);
        popIn(this.node);
    }

    public hide(): void {
        if (!this._visible) return;
        this._visible = false;
        this.node.active = false;
        this.ctx.systems.time.setPaused(false);
    }

    public get visible(): boolean { return this._visible; }
}
