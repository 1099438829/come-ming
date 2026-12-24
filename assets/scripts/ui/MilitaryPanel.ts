/**
 * ui/MilitaryPanel.ts
 * ---------------------------------------------------------------------------
 * 军务面板：乡勇编练、兵种构成、军械改良进度、城防工事一览。
 * 强调「弓弩陷阱优先」与「军械不超明代手工业」。
 * ---------------------------------------------------------------------------
 */
import { UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme, enabledColor } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea } from './UIFactory';

export class MilitaryPanel extends UIPanel {
    private _scroll!: ScrollArea;

    constructor(w: number, h: number) {
        super('military', '军务 · 训练乡勇与守城', w, h);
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
        const st = ctx.state;
        this._scroll.clear();
        const w = this.width - 60;

        const head = panel('power', w, 116, UITheme.panelDark, UITheme.radius, UITheme.border);
        head.parent = this._scroll.content;
        const h1 = label(head,
            `${ctx.t('panel', 'military_power')} ${Math.round(ctx.systems.military.power())}　${ctx.t('panel', 'defense')} ${(ctx.systems.building.defenseValue * 100).toFixed(0)}`,
            UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 30 });
        h1.node.setPosition(0, 22, 0);
        const h2 = label(head,
            `${ctx.t('panel', 'arrow_stock')} ${ctx.systems.military.arrowStock()}　${ctx.t('panel', 'wall_level')} ${this._wallName()}`,
            UITheme.fontSmall, UITheme.loess, { align: 'left', w: w - 30 });
        h2.node.setPosition(0, -24, 0);

        /* 兵种构成 */
        label(this._scroll.content, ctx.t('panel', 'units_own'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        const comp = ctx.systems.military.composition();
        if (comp.length === 0) {
            label(this._scroll.content, ctx.t('panel', 'units_none'), UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });
        } else {
            for (const c of comp) {
                const row = panel('urow', w, 88, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
                row.parent = this._scroll.content;
                const nl = label(row, `${c.def.name} × ${c.count}`, UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 180 });
                nl.node.setPosition(-(w - 180) / 2 + 6, 18, 0);
                const dl = label(row, c.def.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 180 });
                dl.node.setPosition(-(w - 180) / 2 + 6, -20, 0);
                const tl = label(row, c.def.ranged ? '远程' : '近战', UITheme.fontTiny,
                    c.def.ranged ? UITheme.good : UITheme.loessDim, { align: 'center', w: 130 });
                tl.node.setPosition(w / 2 - 76, 0, 0);
            }
        }

        /* 训练队列 */
        if (st.trainQueue.length > 0) {
            label(this._scroll.content, ctx.t('panel', 'training'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
            for (const q of st.trainQueue) {
                const def = ctx.idx.unit.get(q.unitId);
                const row = panel('tq', w, 72, UITheme.panelLight, UITheme.radius, UITheme.accent);
                row.parent = this._scroll.content;
                label(row, `${def ? def.name : q.unitId}　还需 ${Math.ceil(q.leftHours)} 时辰`,
                    UITheme.fontSmall, UITheme.ink, { align: 'left', w: w - 30 }).node.setPosition(0, 0, 0);
            }
        }

        /* 可编练兵种 */
        label(this._scroll.content, ctx.t('panel', 'train_new'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        for (const opt of ctx.systems.military.trainOptions()) {
            const def = opt.def;
            const card = panel('tcard', w, 138, UITheme.panelDark, UITheme.radius, opt.can ? UITheme.border : UITheme.borderDim);
            card.parent = this._scroll.content;
            const nl = label(card, def.name, UITheme.fontHead, enabledColor(opt.can), { align: 'left', w: w - 200 });
            nl.node.setPosition(-(w - 200) / 2 + 6, 38, 0);
            const dl = label(card, def.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 200, h: 54 });
            dl.node.setPosition(-(w - 200) / 2 + 6, 2, 0);
            const costStr = ctx.systems.resource.costText(opt.cost);
            const il = label(card, opt.can ? `${costStr}　${Math.ceil(opt.hours)} 时辰` : opt.reason,
                UITheme.fontSmall, opt.can ? UITheme.loess : UITheme.danger, { align: 'left', w: w - 200 });
            il.node.setPosition(-(w - 200) / 2 + 6, -44, 0);
            const btn = button(card, 156, 66, ctx.t('ui', 'btn_train'),
                () => this._train(def.id), { fontSize: UITheme.fontSmall, disabled: !opt.can, color: UITheme.accentDim });
            btn.setPosition(w / 2 - 92, 0, 0);
        }

        /* 军械改良进度 */
        label(this._scroll.content, ctx.t('panel', 'arms_progress'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        for (const a of ctx.systems.tech.armsProgress()) {
            label(this._scroll.content, `${a.done ? '✓' : '○'} ${a.name}`,
                UITheme.fontSmall, a.done ? UITheme.good : UITheme.inkDim, { w: w - 20, align: 'left' });
        }

        /* 城防工事 */
        label(this._scroll.content, ctx.t('panel', 'fortifications'), UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });
        const fort = [
            { id: 'palisade', name: '木栅' }, { id: 'earth_wall', name: '夯土墙' }, { id: 'stone_fort', name: '石堡' },
            { id: 'gate', name: '寨门' }, { id: 'watchtower', name: '敌台' },
            { id: 'ditch', name: '壕沟' }, { id: 'cheval', name: '拒马' }, { id: 'trap_pit', name: '陷坑' },
        ];
        for (const f of fort) {
            const n = ctx.systems.building.count(f.id);
            label(this._scroll.content, `${n > 0 ? '✓' : '○'} ${f.name}${n > 1 ? ' ×' + n : ''}`,
                UITheme.fontSmall, n > 0 ? UITheme.good : UITheme.inkDim, { w: w - 20, align: 'left' });
        }
    }

    private _wallName(): string {
        const lv = this.ctx.systems.building.wallLevel;
        if (lv >= 3) return '石堡';
        if (lv === 2) return '夯土墙';
        if (lv === 1) return '木栅';
        return '无墙';
    }

    private _train(unitId: string): void {
        const ctx = this.ctx;
        if (ctx.systems.military.train(unitId, 1)) {
            ctx.systems.audio.playSfx('confirm');
            ctx.toast('开始编练', 'good');
            this.refresh();
        } else {
            ctx.systems.audio.playSfx('error');
        }
    }
}
