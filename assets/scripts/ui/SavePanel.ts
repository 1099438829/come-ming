/**
 * ui/SavePanel.ts
 * ---------------------------------------------------------------------------
 * 存档面板：本地存储的存档槽位列表（进度、资源、NPC 状态、弹药数一并保存），
 * 支持保存 / 读取 / 清除 / 导入导出文本。
 * ---------------------------------------------------------------------------
 */
import { UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea } from './UIFactory';
import { SaveSlotMeta } from '../core/GameState';

export class SavePanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _mode: 'load' | 'save' = 'save';

    constructor(w: number, h: number) {
        super('save', '存档 · 本地存储', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        const bw = (w - 16) / 2;
        button(this.body, bw, 56, this.ctx.t('ui', 'btn_save_mode'), () => { this._mode = 'save'; this.refresh(); },
            { fontSize: UITheme.fontSmall }).setPosition(-bw / 2 - 4, 0, 0);
        button(this.body, bw, 56, this.ctx.t('ui', 'btn_load_mode'), () => { this._mode = 'load'; this.refresh(); },
            { fontSize: UITheme.fontSmall }).setPosition(bw / 2 + 4, 0, 0);

        this._scroll = scrollArea(this.body, w, this.height - 130, 12);
        const str = this._scroll.node.getComponent(UITransform) as UITransform;
        str.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, -66, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        this._scroll.clear();
        const w = this.width - 60;
        const slots = ctx.systems.save.listSlots();

        label(this._scroll.content, this._mode === 'save' ? ctx.t('panel', 'save_hint') : ctx.t('panel', 'load_hint'),
            UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });

        for (const meta of slots) this._addSlot(meta, w);

        const note = label(this._scroll.content, ctx.t('panel', 'save_note'), UITheme.fontTiny, UITheme.loessDim,
            { w: w - 20, align: 'left' });
        void note;
    }

    private _addSlot(meta: SaveSlotMeta, w: number): void {
        const ctx = this.ctx;
        const card = panel('slot', w, 158, UITheme.panelDark, UITheme.radius,
            meta.empty ? UITheme.borderDim : UITheme.border);
        card.parent = this._scroll.content;

        const title = meta.empty ? `${ctx.t('panel', 'slot')} ${meta.slot + 1}　${ctx.t('panel', 'slot_empty')}`
            : `${ctx.t('panel', 'slot')} ${meta.slot + 1}　${meta.campName}`;
        label(card, title, UITheme.fontHead, meta.empty ? UITheme.inkDim : UITheme.ink, { align: 'left', w: w - 220 })
            .node.setPosition(-(w - 220) / 2 + 6, 44, 0);

        const info = meta.empty ? '' :
            `第 ${meta.day} 日 · ${meta.season}　人口 ${meta.pop}　余弹 ${meta.ammoLeft}` +
            (meta.endingReached ? `　【已结局】` : '');
        label(card, info, UITheme.fontSmall, UITheme.loess, { align: 'left', w: w - 220 })
            .node.setPosition(-(w - 220) / 2 + 6, 4, 0);

        const time = meta.empty ? '' : new Date(meta.savedAt).toLocaleString();
        label(card, time, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 220 })
            .node.setPosition(-(w - 220) / 2 + 6, -32, 0);

        if (this._mode === 'save') {
            button(card, 190, 66, ctx.t('ui', 'btn_save'), () => this._doSave(meta.slot),
                { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(w / 2 - 106, 0, 0);
        } else {
            button(card, 190, 66, ctx.t('ui', 'btn_load'), () => this._doLoad(meta.slot),
                { fontSize: UITheme.fontSmall, disabled: meta.empty, color: UITheme.accentDim }).setPosition(w / 2 - 106, 22, 0);
            button(card, 190, 56, ctx.t('ui', 'btn_clear'), () => this._doClear(meta.slot),
                { fontSize: UITheme.fontTiny, disabled: meta.empty }).setPosition(w / 2 - 106, -40, 0);
        }
    }

    private _doSave(slot: number): void {
        const ctx = this.ctx;
        ctx.systems.ui.confirm(ctx.t('ui', 'btn_save'), `${ctx.t('panel', 'confirm_save')} ${slot + 1}？`, () => {
            const ok = ctx.systems.save.save(slot);
            ctx.toast(ok ? ctx.t('panel', 'save_ok') : ctx.t('panel', 'save_fail'), ok ? 'good' : 'danger');
            if (ok) ctx.systems.audio.playSfx('autosave');
            this.refresh();
        });
    }

    private _doLoad(slot: number): void {
        const ctx = this.ctx;
        ctx.systems.ui.confirm(ctx.t('ui', 'btn_load'), `${ctx.t('panel', 'confirm_load')} ${slot + 1}？`, () => {
            const data = ctx.systems.save.load(slot);
            if (!data) { ctx.toast(ctx.t('panel', 'load_fail'), 'danger'); return; }
            ctx.bus.emit('request_apply_save', data);
            this.hide();
        });
    }

    private _doClear(slot: number): void {
        const ctx = this.ctx;
        ctx.systems.ui.confirm(ctx.t('ui', 'btn_clear'), `${ctx.t('panel', 'confirm_clear')} ${slot + 1}？`, () => {
            ctx.systems.save.clear(slot);
            ctx.toast(ctx.t('panel', 'cleared'), 'info');
            this.refresh();
        });
    }

    public setMode(m: 'load' | 'save'): void { this._mode = m; this.refresh(); }
}
