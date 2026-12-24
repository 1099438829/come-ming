/**
 * ui/SquadPanel.ts
 * ---------------------------------------------------------------------------
 * 特战小队面板：五名现代穿越者的状态、武器、剩余弹药与开火授权。
 * 「弹药不可再生」「开枪会引来敌军」在此以醒目文案反复提示。
 * ---------------------------------------------------------------------------
 */
import { Color, UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea, progressBar } from './UIFactory';

export class SquadPanel extends UIPanel {
    private _scroll!: ScrollArea;

    constructor(w: number, h: number) {
        super('squad', '小队 · 五名持械入明者', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        this._scroll = scrollArea(this.body, w, this.height - 30, 10);
        const ctr = this._scroll.node.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, 0, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        this._scroll.clear();
        const w = this.width - 60;

        /* 硬性规则提示 */
        const rule = panel('rule', w, 132, new Color(46, 24, 20, 255), UITheme.radius, UITheme.ammo);
        rule.parent = this._scroll.content;
        const r1 = label(rule, ctx.cfg.squad.rules.desc || ctx.t('panel', 'squad_rule'), UITheme.fontTiny,
            new Color(236, 196, 176, 255), { align: 'left', w: w - 30, h: 104 });
        r1.node.setPosition(0, 0, 0);

        /* 弹药池 */
        label(this._scroll.content, ctx.t('panel', 'ammo_pools'), UITheme.fontSmall, UITheme.ammo, { w: w - 20, align: 'left' });
        for (const a of ctx.systems.ammo.list()) {
            const row = panel('ammo', w, 78, UITheme.panelDark, UITheme.radius, a.left <= 0 ? UITheme.danger : UITheme.borderDim);
            row.parent = this._scroll.content;
            const l = label(row, `${a.name}　余 ${a.left} / 携 ${a.total}　已用 ${a.used}`, UITheme.fontBody,
                a.left <= 0 ? UITheme.danger : UITheme.ink, { align: 'left', w: w - 200 });
            l.node.setPosition(-(w - 200) / 2 + 6, 0, 0);
            const bar = progressBar(row, 150, 16, UITheme.ammo);
            bar.node.setPosition(w / 2 - 96, 0, 0);
            bar.setRatio(a.total > 0 ? a.left / a.total : 0);
        }
        const totalLeft = ctx.systems.ammo.totalLeft();
        const totalCarried = ctx.systems.ammo.totalCarried();
        const sum = label(this._scroll.content,
            totalLeft <= 0 ? ctx.t('panel', 'ammo_all_gone') : `${ctx.t('panel', 'ammo_total_line')} ${totalLeft}/${totalCarried}`,
            UITheme.fontSmall, totalLeft <= 0 ? UITheme.danger : UITheme.warn, { w: w - 20, align: 'left' });
        void sum;

        /* 小队成员 */
        label(this._scroll.content, ctx.t('panel', 'squad_members'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        ctx.state.squad.forEach((m) => {
            const def = ctx.idx.operator.get(m.id);
            if (!def) return;
            const card = panel('op', w, 148, m.alive ? UITheme.panelDark : new Color(32, 26, 24, 255), UITheme.radius,
                m.alive ? UITheme.borderDim : UITheme.danger);
            card.parent = this._scroll.content;
            const nl = label(card, `${def.name} · ${def.codename}　${def.role}`, UITheme.fontHead,
                m.alive ? UITheme.ink : UITheme.danger, { align: 'left', w: w - 200 });
            nl.node.setPosition(-(w - 200) / 2 + 6, 44, 0);
            const dl = label(card, `${def.perkDesc}`, UITheme.fontTiny, UITheme.loess, { align: 'left', w: w - 200, h: 46 });
            dl.node.setPosition(-(w - 200) / 2 + 6, 8, 0);
            const weapon = ctx.idx.weapon.get(def.weapon);
            const ammoLeft = ctx.systems.ammo.left(def.ammoType);
            const il = label(card,
                `${weapon ? weapon.name : def.weapon}　余弹 ${ammoLeft}　斩敌 ${m.kills}　${m.alive ? '' : '（阵亡）'}`,
                UITheme.fontSmall, ammoLeft <= 0 ? UITheme.danger : UITheme.inkDim, { align: 'left', w: w - 200 });
            il.node.setPosition(-(w - 200) / 2 + 6, -40, 0);

            const hpBar = progressBar(card, w - 240, 12, m.alive ? UITheme.good : UITheme.danger);
            hpBar.node.setPosition(-(w - 200) / 2 + 6 + (w - 240) / 2, -60, 0);
            hpBar.setRatio(m.maxHp > 0 ? m.hp / m.maxHp : 0);

            const fireText = m.autoFire ? ctx.t('ui', 'btn_fire_on') : ctx.t('ui', 'btn_fire_off');
            const btn = button(card, 176, 62, fireText, () => {
                m.autoFire = !m.autoFire;
                ctx.toast(m.autoFire ? `${def.name}：准许开火` : `${def.name}：严禁开火`, m.autoFire ? 'danger' : 'info');
                ctx.systems.audio.playSfx('click');
                this.refresh();
            }, { fontSize: UITheme.fontSmall, disabled: !m.alive, color: m.autoFire ? UITheme.blood : UITheme.panelLight });
            btn.setPosition(w / 2 - 100, 26, 0);
        });

        /* 战术说明 */
        label(this._scroll.content, ctx.t('panel', 'tactics'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        for (const t of ctx.cfg.squad.tactics) {
            label(this._scroll.content, `${t.name}　—　${t.desc}`, UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });
        }
    }
}
