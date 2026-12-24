/**
 * ui/HUDPanel.ts
 * ---------------------------------------------------------------------------
 * 主界面 HUD：时间、资源、人口、士气、声望、弹药总计数与底部导航。
 * 「全局弹药计数」常驻醒目显示 —— 这是本作的核心规则，玩家必须时刻看得到。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme, ratioColor } from './UITheme';
import { box, panel, label, button, progressBar, Layers_UI_2D, ProgressBarUI } from './UIFactory';

interface ResChip { id: string; label: Label; }

export class HUDPanel {
    public node: Node;
    private ctx = GameContext.I;
    private _w: number;
    private _h: number;

    private _timeLabel!: Label;
    private _dateLabel!: Label;
    private _rateLabels = new Map<string, Label>();
    private _resChips: ResChip[] = [];
    private _popLabel!: Label;
    private _moraleBar!: ProgressBarUI;
    private _moraleLabel!: Label;
    private _renownLabel!: Label;
    private _ammoLabel!: Label;
    private _ammoBar!: ProgressBarUI;
    private _raidLabel!: Label;
    private _noiseLabel!: Label;
    private _bottom!: Node;
    private _battleMode = false;
    private _timer = 0;

    constructor(parent: Node, width: number, height: number) {
        this._w = width;
        this._h = height;
        this.node = box('HUD', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this._buildTop();
        this._buildBottom();
        this.refresh();
    }

    /* ------------------------------------------------------------ 顶部 */

    private _buildTop(): void {
        const ctx = this.ctx;
        const w = this._w;
        const topH = UITheme.topBarH + 46;
        const top = panel('topBar', w, topH, new Color(18, 15, 13, 226));
        top.layer = Layers_UI_2D();
        top.parent = this.node;
        const tr = top.getComponent(UITransform) as UITransform;
        tr.setAnchorPoint(0.5, 1);
        top.setPosition(0, this._h / 2, 0);

        let y = -22;

        /* 第一行：日期 + 时间控制 */
        this._dateLabel = label(top, '', UITheme.fontSmall, UITheme.loess, { align: 'left', w: w * 0.46 });
        this._dateLabel.node.setPosition(-w / 2 + 20, y, 0);

        this._timeLabel = label(top, '', UITheme.fontSmall, UITheme.ink, { align: 'right', w: w * 0.22 });
        this._timeLabel.node.setPosition(w / 2 - 250, y, 0);

        const scales = ctx.cfg.balance.time.timeScales;
        let bx = w / 2 - 22;
        for (let i = scales.length - 1; i >= 0; i--) {
            const s = scales[i];
            const b = button(top, 66, 44, `${s}×`, () => {
                ctx.systems.time.setScale(s);
                ctx.systems.audio.playSfx('click');
                this.refresh();
            }, { fontSize: UITheme.fontTiny, color: UITheme.panelLight });
            b.setPosition(bx - 33, y, 0);
            bx -= 72;
        }

        y -= 50;

        /* 第二行：资源 */
        const res = ctx.cfg.resources.resources;
        const cw = (w - 32) / Math.max(1, res.length);
        res.forEach((r, i) => {
            const cx = -w / 2 + 16 + cw * (i + 0.5);
            const nameL = label(top, r.short, UITheme.fontTiny, new Color(r.color[0], r.color[1], r.color[2], 255),
                { align: 'center', w: cw });
            nameL.node.setPosition(cx, y, 0);
            const val = label(top, '0', UITheme.fontBody, UITheme.ink, { align: 'center', w: cw });
            val.node.setPosition(cx, y - 34, 0);
            this._resChips.push({ id: r.id, label: val });
            const rate = label(top, '', UITheme.fontTiny, UITheme.inkDim, { align: 'center', w: cw });
            rate.node.setPosition(cx, y - 62, 0);
            this._rateLabels.set(r.id, rate);
        });

        y -= 96;

        /* 第三行：人口 / 士气 / 声望 */
        this._popLabel = label(top, '', UITheme.fontSmall, UITheme.ink, { align: 'left', w: w * 0.4 });
        this._popLabel.node.setPosition(-w / 2 + 20, y, 0);

        this._moraleLabel = label(top, '', UITheme.fontTiny, UITheme.morale, { align: 'left', w: 160 });
        this._moraleLabel.node.setPosition(-w / 2 + 20, y - 34, 0);

        this._moraleBar = progressBar(top, w * 0.34, 16, UITheme.morale);
        this._moraleBar.node.setPosition(-w / 2 + 28 + w * 0.17, y - 62, 0);

        this._renownLabel = label(top, '', UITheme.fontSmall, UITheme.loess, { align: 'right', w: w * 0.4 });
        this._renownLabel.node.setPosition(w / 2 - 20, y, 0);

        this._raidLabel = label(top, '', UITheme.fontTiny, UITheme.warn, { align: 'right', w: w * 0.44 });
        this._raidLabel.node.setPosition(w / 2 - 20, y - 34, 0);

        this._noiseLabel = label(top, '', UITheme.fontTiny, UITheme.inkDim, { align: 'right', w: w * 0.44 });
        this._noiseLabel.node.setPosition(w / 2 - 20, y - 62, 0);

        y -= 92;

        /* 第四行：全局弹药计数（核心规则，常驻显示） */
        const ammoBox = panel('ammoBox', w - 24, 62, new Color(48, 24, 20, 236), UITheme.radius, UITheme.ammo);
        ammoBox.layer = Layers_UI_2D();
        ammoBox.parent = top;
        ammoBox.setPosition(0, y, 0);

        const title = label(ammoBox, ctx.t('hud', 'ammo_total'), UITheme.fontSmall, UITheme.ammo, { align: 'left', w: 250 });
        title.node.setPosition(-w / 2 + 46, 0, 0);

        this._ammoLabel = label(ammoBox, '', UITheme.fontBody, new Color(246, 226, 206, 255), { align: 'right', w: w - 270 });
        this._ammoLabel.node.setPosition(w / 2 - 42, 0, 0);

        this._ammoBar = progressBar(ammoBox, 8, 44, UITheme.ammo, new Color(60, 30, 26, 255));
        this._ammoBar.node.setPosition(-w / 2 + 30, 0, 0);
    }

    /* ------------------------------------------------------------ 底部 */

    private _buildBottom(): void {
        const ctx = this.ctx;
        const w = this._w;
        const barH = UITheme.bottomBarH;
        const bottom = panel('bottomBar', w, barH, new Color(18, 15, 13, 232));
        bottom.layer = Layers_UI_2D();
        bottom.parent = this.node;
        const tr = bottom.getComponent(UITransform) as UITransform;
        tr.setAnchorPoint(0.5, 0);
        bottom.setPosition(0, -this._h / 2, 0);
        this._bottom = bottom;

        const items: { key: string; panel: string }[] = [
            { key: 'btn_build', panel: 'build' },
            { key: 'btn_tech', panel: 'tech' },
            { key: 'btn_pop', panel: 'population' },
            { key: 'btn_military', panel: 'military' },
            { key: 'btn_npc', panel: 'npc' },
            { key: 'btn_squad', panel: 'squad' },
            { key: 'btn_log', panel: 'log' },
            { key: 'btn_settings', panel: 'settings' },
        ];
        const bw = (w - 20) / items.length;
        items.forEach((it, i) => {
            const text = ctx.t('ui', it.key);
            const b = button(bottom, bw - 8, barH - 22, text, () => {
                ctx.systems.ui.togglePanel(it.panel);
            }, { fontSize: UITheme.fontTiny, color: UITheme.panelLight });
            b.setPosition(-w / 2 + 10 + bw * (i + 0.5), 0, 0);
        });

        const pauseBtn = button(this.node, 132, 56, ctx.t('ui', 'btn_pause'), () => {
            const t = ctx.systems.time;
            t.setPaused(!t.paused);
            ctx.systems.ui.toast(t.paused ? '时间已暂停' : '时间继续', 'info');
            this.refresh();
        }, { fontSize: UITheme.fontSmall });
        pauseBtn.layer = Layers_UI_2D();
        pauseBtn.setPosition(-w / 2 + 82, -this._h / 2 + barH + 46, 0);
        pauseBtn.name = 'btnPause';

        const skipBtn = button(this.node, 152, 56, ctx.t('ui', 'btn_skip_night'), () => {
            if (ctx.state.battle.active) { ctx.systems.ui.toast('战事正急，无法歇息', 'warn'); return; }
            ctx.systems.time.skipToNextMorning();
            ctx.systems.ui.toast('守到天明。', 'story');
            this.refresh();
        }, { fontSize: UITheme.fontSmall });
        skipBtn.layer = Layers_UI_2D();
        skipBtn.setPosition(w / 2 - 90, -this._h / 2 + barH + 46, 0);
        skipBtn.name = 'btnSkip';
    }

    /* ------------------------------------------------------------ 刷新 */

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        const st = ctx.state;

        this._dateLabel.string = `${ctx.systems.time.reignYear}年 ${ctx.systems.time.seasonName} · 第${st.time.day}日`;
        this._timeLabel.string = `${ctx.systems.time.hourText}${ctx.systems.time.paused ? ' ‖' : ''}`;

        for (const chip of this._resChips) {
            const v = ctx.systems.resource.get(chip.id);
            const cap = ctx.systems.resource.capOf(chip.id);
            chip.label.string = `${Math.floor(v)}`;
            const def = ctx.idx.resource.get(chip.id);
            const critical = def ? def.critical : 0;
            chip.label.color = v <= critical ? UITheme.danger : (v >= cap * 0.98 ? UITheme.warn : UITheme.ink);
            const rate = this._rateLabels.get(chip.id);
            if (rate) {
                const r = ctx.systems.resource.rateOf(chip.id);
                rate.string = r === 0 ? '—' : (r > 0 ? `+${r.toFixed(1)}` : r.toFixed(1));
                rate.color = r > 0 ? new Color(140, 176, 122, 255) : (r < 0 ? new Color(190, 120, 104, 255) : UITheme.inkDim);
            }
        }

        const pop = st.population;
        const cap = ctx.systems.population.capacity();
        this._popLabel.string = `${ctx.t('hud', 'pop')} ${pop.total}/${cap}　丁 ${pop.able}　兵 ${pop.soldiers}`;
        const morale = st.morale;
        this._moraleLabel.string = `${ctx.t('hud', 'morale')} ${Math.round(morale)}`;
        this._moraleBar.setRatio(morale / 100);
        this._moraleBar.setColor(ratioColor(morale / 100));

        this._renownLabel.string = `${ctx.t('hud', 'renown')} ${Math.round(st.renown)} · ${ctx.systems.renown.levelName()}`;
        const hours = ctx.systems.battle.hoursUntilRaid();
        if (st.battle.active) {
            this._raidLabel.string = ctx.t('hud', 'in_battle');
            this._raidLabel.color = UITheme.danger;
        } else if (hours > 0 && hours < 240) {
            this._raidLabel.string = `${ctx.t('hud', 'next_raid')} ${hours >= 24 ? Math.ceil(hours / 24) + ' 日' : Math.ceil(hours) + ' 时辰'}`;
            this._raidLabel.color = hours <= 24 ? UITheme.danger : UITheme.warn;
        } else {
            this._raidLabel.string = ctx.t('hud', 'next_raid_far');
            this._raidLabel.color = UITheme.inkDim;
        }

        const noise = st.noise;
        const alarm = ctx.systems.ammo.alarmLevel();
        this._noiseLabel.string = noise < 1 ? ctx.t('hud', 'noise_calm')
            : `${ctx.t('hud', 'noise')} ${Math.round(noise)}${alarm >= 2 ? ' ⚠' : (alarm === 1 ? ' ·' : '')}`;
        this._noiseLabel.color = alarm >= 2 ? UITheme.danger : (alarm === 1 ? UITheme.warn : UITheme.inkDim);

        /* 弹药总计数：总量固定，用一发少一发 */
        const left = ctx.systems.ammo.totalLeft();
        const total = ctx.systems.ammo.totalCarried();
        const parts = ctx.systems.ammo.list().map((a) => `${a.name} ${a.left}`).join('  ');
        this._ammoLabel.string = total <= 0 ? ctx.t('hud', 'ammo_none') : `${left}/${total}　${parts}`;
        this._ammoLabel.color = left <= 0 ? UITheme.danger : (left <= total * 0.25 ? UITheme.warn : new Color(246, 226, 206, 255));
        this._ammoBar.setRatio(total > 0 ? left / total : 0);
        this._ammoBar.setColor(left <= 0 ? UITheme.danger : UITheme.ammo);

        const pauseBtn = this.node.getChildByName('btnPause');
        if (pauseBtn) {
            const l = pauseBtn.getComponentInChildren(Label);
            if (l) l.string = ctx.systems.time.paused ? ctx.t('ui', 'btn_resume') : ctx.t('ui', 'btn_pause');
        }
    }

    public update(dt: number): void {
        this._timer -= dt;
        if (this._timer > 0) return;
        this._timer = 0.25;
        if (this.ctx.state) this.refresh();
    }

    public setBattleMode(on: boolean): void {
        this._battleMode = on;
        this._bottom.active = !on;
        const pause = this.node.getChildByName('btnPause');
        const skip = this.node.getChildByName('btnSkip');
        if (pause) pause.active = !on;
        if (skip) skip.active = !on;
    }

    public get battleMode(): boolean { return this._battleMode; }
}
