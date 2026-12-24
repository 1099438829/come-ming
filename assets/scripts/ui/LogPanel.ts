/**
 * ui/LogPanel.ts
 * ---------------------------------------------------------------------------
 * 日志面板：按时间倒序显示寨中发生的大小事（含死亡、战事、事件与剧情）。
 * ---------------------------------------------------------------------------
 */
import { Label, UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea } from './UIFactory';
import { LogEntry } from '../core/GameState';

const KIND_COLOR: { [k: string]: () => import('cc').Color } = {
    danger: () => UITheme.danger,
    battle: () => UITheme.warn,
    story: () => UITheme.loess,
    build: () => UITheme.loessDim,
    tech: () => UITheme.good,
    quest: () => UITheme.accent,
    military: () => UITheme.ink,
    system: () => UITheme.inkDim,
    ending: () => UITheme.accent,
    pop: () => UITheme.water,
    season: () => UITheme.loess,
    info: () => UITheme.inkDim,
};

export class LogPanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _filter = 'all';
    private _tabs: { node: import('cc').Node; id: string }[] = [];

    constructor(w: number, h: number) {
        super('log', '日志 · 边塞纪事', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        const tabs = [
            { id: 'all', name: '全部' },
            { id: 'story', name: '纪事' },
            { id: 'danger', name: '危急' },
            { id: 'battle', name: '兵事' },
        ];
        const tw = (w - 8) / tabs.length;
        tabs.forEach((t, i) => {
            const b = button(this.body, tw - 6, 52, t.name, () => { this._filter = t.id; this.refresh(); },
                { fontSize: UITheme.fontSmall, color: UITheme.panelLight });
            const tr = b.getComponent(UITransform) as UITransform;
            tr.setAnchorPoint(0.5, 1);
            b.setPosition(-w / 2 + 4 + tw * (i + 0.5), 0, 0);
            this._tabs.push({ node: b, id: t.id });
        });

        this._scroll = scrollArea(this.body, w, this.height - 120, 8);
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
            const l = t.node.getComponentInChildren(Label);
            if (l) l.color = t.id === this._filter ? UITheme.accent : UITheme.ink;
        }

        const logs = ctx.state.logs.slice().reverse();
        let shown = 0;
        for (const e of logs) {
            if (this._filter !== 'all' && e.kind !== this._filter) continue;
            if (shown > 120) break;
            this._addEntry(e, w);
            shown++;
        }
        if (shown === 0) {
            label(this._scroll.content, ctx.t('panel', 'log_none'), UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });
        }
    }

    private _addEntry(e: LogEntry, w: number): void {
        const colorFn = KIND_COLOR[e.kind] || KIND_COLOR['info'];
        const row = panel('logRow', w, 0, UITheme.panelDark);
        row.destroy();
        const text = `第${e.day}日 ${String(e.hour).padStart(2, '0')}时　${e.text}`;
        label(this._scroll.content, text, UITheme.fontTiny, colorFn(), { w: w - 20, align: 'left' });
    }
}
