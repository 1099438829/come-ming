/**
 * ui/BattleHUD.ts
 * ---------------------------------------------------------------------------
 * 战斗 HUD：寨门与内寨耐久、双方兵力、战术按钮、弹药授权与战果提示。
 * 「火器」按钮以醒目配色提示代价：开枪会引来更多敌军。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme, ratioColor } from './UITheme';
import { box, panel, label, button, progressBar, ProgressBarUI, Layers_UI_2D, fadeInUp } from './UIFactory';

export class BattleHUD {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;
    private _visible = false;

    private _waveLabel!: Label;
    private _countLabel!: Label;
    private _gateBar!: ProgressBarUI;
    private _gateText!: Label;
    private _campBar!: ProgressBarUI;
    private _campText!: Label;
    private _ammoLabel!: Label;
    private _tacticBox!: Node;
    private _resultBox: Node | null = null;
    private _timer = 0;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('BattleHUD', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }

    private _build(): void {
        const w = this._w;

        const bar = panel('battleBar', w - 24, 152, new Color(44, 22, 18, 232), UITheme.radius, UITheme.danger);
        bar.layer = Layers_UI_2D();
        bar.parent = this.node;
        const btr = bar.getComponent(UITransform) as UITransform;
        btr.setAnchorPoint(0.5, 1);
        bar.setPosition(0, this._h / 2 - 224, 0);

        this._waveLabel = label(bar, '', UITheme.fontHead, new Color(244, 210, 190, 255), { align: 'left', w: w * 0.58 });
        this._waveLabel.node.setPosition(-(w - 24) / 2 + 18, 50, 0);

        this._countLabel = label(bar, '', UITheme.fontBody, UITheme.ink, { align: 'right', w: w * 0.32 });
        this._countLabel.node.setPosition((w - 24) / 2 - 18, 50, 0);

        this._gateText = label(bar, '', UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: 210 });
        this._gateText.node.setPosition(-(w - 24) / 2 + 18, 14, 0);
        this._gateBar = progressBar(bar, w - 210, 16, UITheme.accent);
        this._gateBar.node.setPosition(70, 14, 0);

        this._campText = label(bar, '', UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: 210 });
        this._campText.node.setPosition(-(w - 24) / 2 + 18, -18, 0);
        this._campBar = progressBar(bar, w - 210, 16, UITheme.loess);
        this._campBar.node.setPosition(70, -18, 0);

        this._ammoLabel = label(bar, '', UITheme.fontSmall, UITheme.ammo, { align: 'left', w: w - 60 });
        this._ammoLabel.node.setPosition(-(w - 24) / 2 + 18, -54, 0);

        const tbox = panel('tactics', w - 24, 214, new Color(18, 15, 13, 226), UITheme.radius, UITheme.border);
        tbox.layer = Layers_UI_2D();
        tbox.parent = this.node;
        const ttr = tbox.getComponent(UITransform) as UITransform;
        ttr.setAnchorPoint(0.5, 0);
        tbox.setPosition(0, -this._h / 2 + 12, 0);
        this._tacticBox = tbox;
    }

    private _rebuildTactics(): void {
        const ctx = this.ctx;
        const box_ = this._tacticBox;
        box_.destroyAllChildren();
        const w = this._w - 44;
        const list = ctx.systems.battleMgr.tactics.list();
        const cols = 3;
        const bw = (w - 12) / cols;
        list.forEach((t, i) => {
            const col = i % cols;
            const row = Math.floor(i / cols);
            const isFirearm = t.def.id === 'firearm';
            const text = t.available ? t.def.name : `${t.def.name}\n${t.reason}`;
            const b = button(box_, bw - 8, 76, text, () => {
                const ok = ctx.systems.battleMgr.tactics.execute(t.def.id);
                if (ok) { ctx.systems.audio.playSfx('confirm'); this._rebuildTactics(); }
            }, {
                fontSize: UITheme.fontTiny,
                disabled: !t.available,
                color: isFirearm ? UITheme.blood : UITheme.panelLight,
            });
            b.setPosition(-w / 2 + 6 + bw * (col + 0.5), 62 - row * 92, 0);
        });

        label(box_, ctx.t('battle', 'firearm_hint'), UITheme.fontTiny, UITheme.ammo, { align: 'center', w: w - 10 })
            .node.setPosition(0, -84, 0);
    }

    public show(): void {
        this._visible = true;
        this.node.active = true;
        this._rebuildTactics();
        this.refresh();
    }

    public hide(): void {
        this._visible = false;
        this.node.active = false;
    }

    public get visible(): boolean { return this._visible; }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        const s = ctx.systems.battleMgr.summary();
        this._waveLabel.string = s.waveName || ctx.t('battle', 'defending');
        this._countLabel.string = `${ctx.t('battle', 'allies')} ${s.allies}　${ctx.t('battle', 'enemies')} ${s.enemies}`;
        this._gateText.string = `${ctx.t('battle', 'gate')} ${s.gateHp}/${s.gateMaxHp}`;
        const gr = s.gateMaxHp > 0 ? s.gateHp / s.gateMaxHp : 0;
        this._gateBar.setRatio(gr);
        this._gateBar.setColor(ratioColor(gr));
        this._campText.string = `${ctx.t('battle', 'camp')} ${s.campHp}/${s.campMaxHp}`;
        const cr = s.campMaxHp > 0 ? s.campHp / s.campMaxHp : 0;
        this._campBar.setRatio(cr);
        this._campBar.setColor(ratioColor(cr));
        const total = ctx.systems.ammo.totalCarried();
        this._ammoLabel.string = `${ctx.t('battle', 'ammo_left')} ${s.ammoLeft}/${total}`
            + (s.firearmAuthorized ? `　【${ctx.t('battle', 'firearm_authorized')}】` : '');
        this._ammoLabel.color = s.ammoLeft <= 0 ? UITheme.danger : UITheme.ammo;
    }

    public update(dt: number): void {
        if (!this._visible) return;
        this._timer -= dt;
        if (this._timer > 0) return;
        this._timer = 0.25;
        this.refresh();
        this._rebuildTactics();
    }

    /** 战果提示 */
    public showResult(result: string): void {
        const ctx = this.ctx;
        if (this._resultBox && this._resultBox.isValid) this._resultBox.destroy();
        const text = result === 'victory' ? ctx.t('battle', 'victory')
            : (result === 'defeat' ? ctx.t('battle', 'defeat') : ctx.t('battle', 'retreat'));
        const color = result === 'victory' ? UITheme.good : (result === 'defeat' ? UITheme.danger : UITheme.warn);
        const w = this._w - 80;
        const n = panel('result', w, 168, new Color(20, 17, 14, 240), UITheme.radius, color);
        n.layer = Layers_UI_2D();
        n.parent = this.node;
        n.setPosition(0, 0, 0);
        label(n, text, UITheme.fontTitle, color, { align: 'center', w: w - 20 }).node.setPosition(0, 28, 0);
        label(n, this._resultDetail(result), UITheme.fontSmall, UITheme.ink, { align: 'center', w: w - 40, h: 74 })
            .node.setPosition(0, -32, 0);
        fadeInUp(n);
        this._resultBox = n;
        setTimeout(() => { if (n.isValid) n.destroy(); }, 3600);
    }

    private _resultDetail(result: string): string {
        const ctx = this.ctx;
        const st = ctx.state;
        const left = ctx.systems.ammo.totalLeft();
        if (result === 'victory') return `${ctx.t('battle', 'result_victory')}　${ctx.t('battle', 'ammo_left')} ${left}`;
        if (result === 'retreat') return ctx.t('battle', 'result_retreat');
        return `${ctx.t('battle', 'result_defeat')}　${ctx.t('hud', 'pop')} ${st.population.total}`;
    }
}
