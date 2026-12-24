/**
 * ui/TechPanel.ts
 * ---------------------------------------------------------------------------
 * 科技树面板：农具 → 弓弩 → 土炮 → 拒马壕沟；城防：篱笆 → 夯土 → 石堡。
 * 明确标注时代上限「明代手工业」，越阶科技显示为不可达。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, Node, UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme, enabledColor } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea, progressBar } from './UIFactory';
import { TechStatus } from '../systems/TechSystem';

export class TechPanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _branch = 'all';
    private _tabs: { node: Node; id: string }[] = [];

    constructor(w: number, h: number) {
        super('tech', '技艺 · 军械改良', w, h);
    }

    protected build(): void {
        const ctx = this.ctx;
        const w = this.width - 24;
        const branches = [{ id: 'all', name: '全部' }].concat(ctx.cfg.techs.branches.map((b) => ({ id: b.id, name: b.name })));
        const tw = (w - 8) / branches.length;
        branches.forEach((b, i) => {
            const btn = button(this.body, tw - 6, 52, b.name, () => { this._branch = b.id; this.refresh(); },
                { fontSize: UITheme.fontSmall, color: UITheme.panelLight });
            const tr = btn.getComponent(UITransform) as UITransform;
            tr.setAnchorPoint(0.5, 1);
            btn.setPosition(-w / 2 + 4 + tw * (i + 0.5), 0, 0);
            this._tabs.push({ node: btn, id: b.id });
        });

        this._scroll = scrollArea(this.body, w, this.height - 232, 10);
        const str = this._scroll.node.getComponent(UITransform) as UITransform;
        str.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, -66, 0);

        const cap = label(this.body, '', UITheme.fontTiny, UITheme.warn, { align: 'center', w: w - 20 });
        const ctr = cap.node.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 0);
        cap.node.setPosition(0, -this.height / 2 + 8, 0);
        cap.node.name = 'eraCap';
    }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        this._scroll.clear();
        const w = this.width - 60;

        for (const t of this._tabs) {
            const l = t.node.getComponentInChildren(Label);
            if (l) l.color = t.id === this._branch ? UITheme.accent : UITheme.ink;
        }
        const capNode = this.body.getChildByName('eraCap');
        if (capNode) {
            const l = capNode.getComponent(Label);
            if (l) l.string = `${ctx.t('panel', 'era_cap')}：${ctx.cfg.balance.tech.eraCapName}`;
        }

        const sys = ctx.systems.tech;
        const list = this._branch === 'all' ? sys.listAll() : sys.listByBranch(this._branch);
        const arms = sys.armsProgress();
        const done = arms.filter((a) => a.done).length;
        label(this._scroll.content, `${ctx.t('panel', 'arms_progress')} ${done}/${arms.length}`,
            UITheme.fontSmall, UITheme.loess, { w: w - 20, align: 'left' });

        if (ctx.state.research) {
            const r = ctx.state.research;
            const def = ctx.idx.tech.get(r.techId);
            const row = panel('research', w, 78, UITheme.panelLight, UITheme.radius, UITheme.accent);
            row.parent = this._scroll.content;
            const l = label(row, `${ctx.t('panel', 'researching')}：${def ? def.name : r.techId}`,
                UITheme.fontSmall, UITheme.accent, { align: 'left', w: w - 40 });
            l.node.setPosition(0, 18, 0);
            const bar = progressBar(row, w - 40, 12, UITheme.accent);
            bar.node.setPosition(0, -18, 0);
            bar.setRatio(r.total > 0 ? r.progress / r.total : 0);
        }

        for (const st of list) this._addCard(st, w);
    }

    private _addCard(st: TechStatus, w: number): void {
        const ctx = this.ctx;
        const def = st.def;
        const beyond = ctx.systems.tech.isBeyondEra(def);
        const cardH = 158;
        const bg = st.researched ? new Color(38, 46, 36, 255) : UITheme.panelDark;
        const card = panel('card', w, cardH, bg, UITheme.radius,
            st.researched ? UITheme.good : (st.available ? UITheme.border : UITheme.borderDim));
        card.parent = this._scroll.content;

        const branchName = ctx.cfg.techs.branches.find((b) => b.id === def.branch);
        const eraName = ctx.cfg.techs.eras.find((e) => e.id === def.era);
        const nameL = label(card, def.name, UITheme.fontHead, enabledColor(st.researched || st.available), { align: 'left', w: w - 200 });
        nameL.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 26, 0);

        const tag = label(card, `${branchName ? branchName.name : def.branch} · ${eraName ? eraName.name : def.era}`,
            UITheme.fontTiny, UITheme.loessDim, { align: 'left', w: w - 200 });
        tag.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 56, 0);

        const desc = label(card, def.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 200, h: 58 });
        desc.node.setPosition(-(w - 200) / 2 + 8, cardH / 2 - 96, 0);

        const costStr = ctx.systems.resource.costText(def.cost);
        const info = label(card, `${costStr}　${Math.max(1, Math.round(def.seconds / ctx.cfg.balance.time.secondsPerHour))} 时辰`,
            UITheme.fontSmall, st.available ? UITheme.loess : UITheme.inkDim, { align: 'left', w: w - 200 });
        info.node.setPosition(-(w - 200) / 2 + 8, -cardH / 2 + 22, 0);

        if (!st.researched && !st.available && st.reason) {
            const r = label(card, beyond ? ctx.t('panel', 'era_locked') : st.reason, UITheme.fontTiny, UITheme.danger,
                { align: 'left', w: w - 200 });
            r.node.setPosition(-(w - 200) / 2 + 8, -cardH / 2 + 50, 0);
        }

        let text = ctx.t('ui', 'btn_research');
        if (st.researched) text = ctx.t('ui', 'btn_researched');
        else if (st.researching) text = ctx.t('ui', 'btn_researching');
        else if (!st.available) text = ctx.t('ui', 'btn_locked');
        const btn = button(card, 158, 66, text, () => this._research(def.id),
            { fontSize: UITheme.fontSmall, disabled: !st.available || st.researched || st.researching, color: UITheme.accentDim });
        btn.setPosition(w / 2 - 92, 0, 0);
    }

    private _research(techId: string): void {
        const ctx = this.ctx;
        const ok = ctx.systems.tech.start(techId);
        if (ok) {
            ctx.systems.audio.playSfx('confirm');
            ctx.toast('开始研制', 'good');
            this.refresh();
        } else {
            ctx.systems.audio.playSfx('error');
        }
    }
}
