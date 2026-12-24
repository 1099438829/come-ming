/**
 * ui/BuildPanel.ts
 * ---------------------------------------------------------------------------
 * 建造面板：显示各槽位可建建筑、造价、工期、前置条件。
 * 建筑链「篱笆 → 夯土墙 → 石堡」在这里直观呈现。
 * ---------------------------------------------------------------------------
 */
import { Label, UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme, enabledColor } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea, durationText, progressBar } from './UIFactory';
import { BuildingDef } from '../data/ConfigTypes';
import { BuildOption } from '../systems/BuildingSystem';

export class BuildPanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _tab = 'all';
    private _tabs: { node: import('cc').Node; id: string }[] = [];

    constructor(w: number, h: number) {
        super('build', '营造 · 修寨筑堡', w, h);
    }

    protected build(): void {
        const ctx = this.ctx;
        const w = this.width - 24;

        const cats = [{ id: 'all', name: '全部' }].concat(ctx.cfg.buildings.categories.map((c) => ({ id: c.id, name: c.name })));
        const tw = (w - 8) / cats.length;
        cats.forEach((c, i) => {
            const b = button(this.body, tw - 6, 52, c.name, () => { this._tab = c.id; this.refresh(); },
                { fontSize: UITheme.fontSmall, color: UITheme.panelLight });
            const tr = b.getComponent(UITransform) as UITransform;
            tr.setAnchorPoint(0.5, 1);
            b.setPosition(-w / 2 + 4 + tw * (i + 0.5), 0, 0);
            this._tabs.push({ node: b, id: c.id });
        });

        this._scroll = scrollArea(this.body, w, this.height - 190, 12);
        const str = this._scroll.node.getComponent(UITransform) as UITransform;
        str.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, -66, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        this._scroll.clear();
        const w = this.width - 60;

        for (const t of this._tabs) {
            const isOn = t.id === this._tab;
            const l = t.node.getComponentInChildren(Label);
            if (l) l.color = isOn ? UITheme.accent : UITheme.ink;
        }

        const sys = ctx.systems.building;
        const options = sys.allOptions();
        let shown = 0;

        for (const opt of options) {
            const def = opt.def;
            if (this._tab !== 'all' && def.cat !== this._tab) continue;
            if (!opt.canBuild && opt.reason && opt.reason.indexOf('已建成') >= 0) continue;
            this._addCard(opt, w);
            shown++;
        }

        if (shown === 0) {
            label(this._scroll.content, ctx.t('panel', 'build_none'), UITheme.fontBody, UITheme.inkDim, { w: w - 20 });
        }

        const queue = ctx.state.buildQueue;
        if (queue.length > 0) {
            label(this._scroll.content, ctx.t('panel', 'building_now'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
            for (const q of queue) {
                const def = ctx.idx.building.get(q.defId);
                const row = panel('qrow', w, 66, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
                row.parent = this._scroll.content;
                const l = label(row, `${def ? def.name : q.defId} · ${Math.floor(q.progress * 100)}%`,
                    UITheme.fontSmall, UITheme.ink, { align: 'left', w: w - 40 });
                l.node.setPosition(0, 14, 0);
                const bar = progressBar(row, w - 40, 10, UITheme.accent);
                bar.node.setPosition(0, -16, 0);
                bar.setRatio(q.progress);
            }
        }
    }

    private _addCard(opt: BuildOption, w: number): void {
        const ctx = this.ctx;
        const def: BuildingDef = opt.def;
        const cardH = 182;
        const card = panel('card', w, cardH, UITheme.panelDark, UITheme.radius, opt.canBuild ? UITheme.border : UITheme.borderDim);
        card.parent = this._scroll.content;

        const nameL = label(card, def.name, UITheme.fontHead, enabledColor(opt.canBuild), { align: 'left', w: w - 200 });
        nameL.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 26, 0);

        const catName = ctx.cfg.buildings.categories.find((c) => c.id === def.cat);
        const prev = opt.def.chain && opt.def.chainLevel && opt.def.chainLevel > 1
            ? this._chainPrevName(opt.def) : '';
        const tag = label(card, `${catName ? catName.name : def.cat}　${prev ? '← ' + prev : ''}`,
            UITheme.fontTiny, UITheme.loessDim, { align: 'left', w: w - 200 });
        tag.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 58, 0);

        const desc = label(card, def.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 200, h: 62 });
        desc.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 102, 0);

        const cost = ctx.systems.resource.costText(def.cost);
        const hours = def.buildSeconds / ctx.cfg.balance.time.secondsPerHour;
        const info = label(card, `${cost}　${durationText(hours, ctx.cfg.balance.time.hoursPerDay)}`,
            UITheme.fontSmall, opt.canBuild ? UITheme.loess : UITheme.danger, { align: 'left', w: w - 200 });
        info.node.setPosition(-(w - 200) / 2 + 8, -cardH / 2 + 24, 0);

        if (!opt.canBuild && opt.reason) {
            const r = label(card, opt.reason, UITheme.fontTiny, UITheme.danger, { align: 'left', w: w - 200 });
            r.node.setPosition(-(w - 200) / 2 + 8, -cardH / 2 + 54, 0);
        }

        const btn = button(card, 158, 68, opt.canBuild ? ctx.t('ui', 'btn_build_go') : ctx.t('ui', 'btn_build_no'),
            () => { this._build(opt.slotId, def.id); },
            { fontSize: UITheme.fontSmall, disabled: !opt.canBuild, color: UITheme.accentDim });
        btn.setPosition(w / 2 - 92, 0, 0);
    }

    /** 建筑链上一级名称（篱笆 → 夯土墙 → 石堡） */
    private _chainPrevName(def: BuildingDef): string {
        const list = this.ctx.cfg.buildings.buildings.filter((b) => b.chain === def.chain);
        const prev = list.find((b) => (b.chainLevel || 0) === (def.chainLevel || 0) - 1);
        return prev ? prev.name : '';
    }

    private _build(slotId: string, defId: string): void {
        const ctx = this.ctx;
        const ok = ctx.systems.building.startBuild(slotId, defId);
        if (ok) {
            ctx.systems.audio.playSfx('build_start');
            ctx.toast('开始营造', 'good');
            this.refresh();
        } else {
            ctx.systems.audio.playSfx('error');
        }
    }
}
