/**
 * ui/PopulationPanel.ts
 * ---------------------------------------------------------------------------
 * 民政面板：人口构成、配给政策、流民收留、士气与逃亡预警。
 * 「收流民」是核心循环的第一环，这里是它的主要入口。
 * ---------------------------------------------------------------------------
 */
import { Label, UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme, ratioColor } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea, progressBar, ProgressBarUI } from './UIFactory';

export class PopulationPanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _summary = new Map<string, Label>();
    private _moraleBar!: ProgressBarUI;
    private _moraleText!: Label;

    constructor(w: number, h: number) {
        super('population', '民政 · 流民与生计', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        let y = -6;

        const sum = panel('summary', w, 176, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
        sum.parent = this.body;
        const str = sum.getComponent(UITransform) as UITransform;
        str.setAnchorPoint(0.5, 1);
        sum.setPosition(0, y, 0);
        y -= 192;

        const keys = ['total', 'able', 'weak', 'old', 'soldiers', 'cap'];
        const names: { [k: string]: string } = {
            total: '人口', able: '丁壮', weak: '老弱', old: '孤老', soldiers: '乡勇', cap: '容纳',
        };
        const cw = (w - 24) / 3;
        keys.forEach((k, i) => {
            const cx = -w / 2 + 12 + cw * ((i % 3) + 0.5);
            const cy = 44 - Math.floor(i / 3) * 62;
            const n = label(sum, names[k], UITheme.fontTiny, UITheme.inkDim, { align: 'center', w: cw });
            n.node.setPosition(cx, cy + 16, 0);
            const v = label(sum, '0', UITheme.fontHead, UITheme.ink, { align: 'center', w: cw });
            v.node.setPosition(cx, cy - 16, 0);
            this._summary.set(k, v);
        });

        this._moraleText = label(this.body, '', UITheme.fontSmall, UITheme.morale, { align: 'left', w: w - 20 });
        const mtr = this._moraleText.node.getComponent(UITransform) as UITransform;
        mtr.setAnchorPoint(0, 1);
        this._moraleText.node.setPosition(-(w - 20) / 2, y, 0);
        y -= 36;
        const bar = progressBar(this.body, w - 24, 18, UITheme.morale);
        const btr = bar.node.getComponent(UITransform) as UITransform;
        btr.setAnchorPoint(0.5, 1);
        bar.node.setPosition(0, y, 0);
        this._moraleBar = bar;
        y -= 40;

        this._scroll = scrollArea(this.body, w, this.height + y - 30, 10);
        const ctr = this._scroll.node.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, y, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        const st = ctx.state;
        const pop = st.population;

        this._summary.get('total')!.string = `${pop.total}`;
        this._summary.get('able')!.string = `${pop.able}`;
        this._summary.get('weak')!.string = `${pop.weak}`;
        this._summary.get('old')!.string = `${pop.old}`;
        this._summary.get('soldiers')!.string = `${pop.soldiers}`;
        this._summary.get('cap')!.string = `${ctx.systems.population.capacity()}`;
        this._summary.get('total')!.color = pop.total >= ctx.systems.population.capacity() ? UITheme.warn : UITheme.ink;

        const th = ctx.systems.population._moraleThreshold();
        const mood = th && th.effects.combatMul >= 1 ? '军心可用' : '人心浮动';
        this._moraleText.string = `士气 ${Math.round(st.morale)}　${mood}`;
        this._moraleBar.setRatio(st.morale / 100);
        this._moraleBar.setColor(ratioColor(st.morale / 100));

        this._scroll.clear();
        const w = this.width - 60;

        /* 配给政策 */
        label(this._scroll.content, ctx.t('panel', 'ration'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        for (const r of ctx.systems.resource.listRations()) {
            const on = ctx.state.ration === r.id;
            const row = panel('ration', w, 96, on ? UITheme.panelLight : UITheme.panelDark, UITheme.radius,
                on ? UITheme.accent : UITheme.borderDim);
            row.parent = this._scroll.content;
            const nl = label(row, `${r.name}${on ? '（当前）' : ''}`, UITheme.fontBody, on ? UITheme.accent : UITheme.ink, { align: 'left', w: w - 190 });
            nl.node.setPosition(-(w - 190) / 2 + 6, 20, 0);
            const dl = label(row, `${r.desc}　粮耗×${r.grainMul}　士气 ${r.moralePerDay >= 0 ? '+' : ''}${r.moralePerDay}/日`,
                UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 190 });
            dl.node.setPosition(-(w - 190) / 2 + 6, -22, 0);
            const btn = button(row, 150, 62, on ? '施行中' : '改为', () => {
                ctx.systems.resource.setRation(r.id);
                ctx.systems.audio.playSfx('confirm');
                this.refresh();
            }, { fontSize: UITheme.fontSmall, disabled: on });
            btn.setPosition(w / 2 - 88, 0, 0);
        }

        /* 流民 */
        label(this._scroll.content, ctx.t('panel', 'refugee'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        const info = panel('rinfo', w, 118, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
        info.parent = this._scroll.content;
        const gap = st.time.day - st.lastRefugeeDay;
        const t1 = label(info, ctx.t('panel', 'refugee_hint'), UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 30, h: 76 });
        t1.node.setPosition(0, 16, 0);
        const t2 = label(info, `上次收留：第 ${st.lastRefugeeDay} 日（已过 ${gap} 日）　声望 ${Math.round(st.renown)}`,
            UITheme.fontSmall, UITheme.loess, { align: 'left', w: w - 30 });
        t2.node.setPosition(0, -34, 0);

        button(this._scroll.content, w - 20, 76, ctx.t('ui', 'btn_invite_refugee'), () => this._inviteRefugees(),
            { fontSize: UITheme.fontSmall, color: UITheme.accentDim });

        button(this._scroll.content, w - 20, 76, ctx.t('ui', 'btn_conscript'), () => this._conscript(),
            { fontSize: UITheme.fontSmall });

        const warn = ctx.systems.population._moraleThreshold();
        if (warn && warn.effects.desertPerDay > 0) {
            label(this._scroll.content, `${ctx.t('panel', 'desert_warn')} ${warn.effects.desertPerDay.toFixed(1)}/日`,
                UITheme.fontSmall, UITheme.danger, { w: w - 20, align: 'left' });
        }
    }

    /** 出寨招抚流民（消耗粮食，成功率受声望影响） */
    private _inviteRefugees(): void {
        const ctx = this.ctx;
        const cost = { grain: 40 };
        if (!ctx.systems.resource.canAfford(cost)) {
            ctx.toast('粮食不足，无法招抚', 'warn');
            ctx.systems.audio.playSfx('error');
            return;
        }
        ctx.systems.resource.spend(cost, 1, 'invite');
        const chance = Math.min(0.9, 0.35 + ctx.systems.renown.refugeeBonus());
        if (ctx.rng.chance(chance)) {
            const n = ctx.rng.int(3, 8);
            ctx.systems.population.addRefugees(n, 'invite');
            ctx.log(`出寨招抚，带回流民 ${n} 口。`, 'story');
            ctx.toast(`收留流民 ${n} 口`, 'good');
            ctx.systems.audio.playSfx('refugee');
        } else {
            ctx.log('走了一日，没遇上流民。', 'story');
            ctx.toast('此行无所获', 'info');
        }
        ctx.systems.renown.add(1, 'refugee');
        this.refresh();
    }

    /** 征募丁壮为乡勇 */
    private _conscript(): void {
        const ctx = this.ctx;
        const opts = ctx.systems.military.trainOptions();
        const first = opts.find((o) => o.can);
        if (!first) {
            ctx.toast('无法编练：缺人、缺粮或未解锁', 'warn');
            ctx.systems.audio.playSfx('error');
            return;
        }
        if (ctx.systems.military.train(first.def.id, 1)) {
            ctx.toast(`开始编练 ${first.def.name}`, 'good');
            ctx.systems.audio.playSfx('confirm');
            this.refresh();
        }
    }
}
