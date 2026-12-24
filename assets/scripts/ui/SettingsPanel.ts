/**
 * ui/SettingsPanel.ts
 * ---------------------------------------------------------------------------
 * 设置面板：音量、画质、镜头旋转开关、时间流速、存档与回主菜单。
 * 设置独立于存档，跨局保留（本地存储）。
 * ---------------------------------------------------------------------------
 */
import { UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea } from './UIFactory';

export class SettingsPanel extends UIPanel {
    private _scroll!: ScrollArea;

    constructor(w: number, h: number) {
        super('settings', '设置', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        this._scroll = scrollArea(this.body, w, this.height - 30, 12);
        const ctr = this._scroll.node.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, 0, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        const s = ctx.settings;
        if (!s) return;
        this._scroll.clear();
        const w = this.width - 60;

        const addRow = (title: string, valueText: string, onMinus: () => void, onPlus: () => void): void => {
            const row = panel('srow', w, 92, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
            row.parent = this._scroll.content;
            label(row, title, UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 330 })
                .node.setPosition(-(w - 330) / 2 + 6, 0, 0);
            label(row, valueText, UITheme.fontBody, UITheme.accent, { align: 'center', w: 180 })
                .node.setPosition(w / 2 - 230, 0, 0);
            button(row, 84, 62, '－', onMinus, { fontSize: UITheme.fontHead }).setPosition(w / 2 - 120, 0, 0);
            button(row, 84, 62, '＋', onPlus, { fontSize: UITheme.fontHead }).setPosition(w / 2 - 46, 0, 0);
        };

        const pct = (v: number): string => `${Math.round(v * 100)}%`;

        addRow(ctx.t('panel', 'music_volume'), pct(s.musicVolume),
            () => { ctx.systems.audio.setMusicVolume(s.musicVolume - 0.1); this.refresh(); },
            () => { ctx.systems.audio.setMusicVolume(s.musicVolume + 0.1); this.refresh(); });

        addRow(ctx.t('panel', 'sfx_volume'), pct(s.sfxVolume),
            () => { ctx.systems.audio.setSfxVolume(s.sfxVolume - 0.1); this.refresh(); },
            () => { ctx.systems.audio.setSfxVolume(s.sfxVolume + 0.1); this.refresh(); });

        /* 画质档位 */
        const q = ctx.cfg.balance.performance.qualityLevels;
        const qIndex = Math.max(0, q.findIndex((x) => x.id === s.quality));
        addRow(ctx.t('panel', 'quality'), q[qIndex] ? q[qIndex].id : s.quality,
            () => this._setQuality(q[(qIndex + q.length - 1) % q.length].id),
            () => this._setQuality(q[(qIndex + 1) % q.length].id));
        label(this._scroll.content, ctx.t('panel', 'quality_hint'), UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });

        /* 布尔开关 */
        const addToggle = (title: string, value: boolean, onChange: (v: boolean) => void): void => {
            const row = panel('trow', w, 84, UITheme.panelDark, UITheme.radius, UITheme.borderDim);
            row.parent = this._scroll.content;
            label(row, title, UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 200 })
                .node.setPosition(-(w - 200) / 2 + 6, 0, 0);
            button(row, 160, 62, value ? ctx.t('ui', 'on') : ctx.t('ui', 'off'), () => {
                onChange(!value);
                this.refresh();
            }, { fontSize: UITheme.fontSmall, color: value ? UITheme.accentDim : UITheme.panelLight })
                .setPosition(w / 2 - 92, 0, 0);
        };

        addToggle(ctx.t('panel', 'camera_rotate'), s.cameraRotate, (v) => {
            s.cameraRotate = v;
            const rig = ctx.systems.world ? ctx.systems.world.rig : null;
            if (rig) rig.rotateEnabled = v;
            ctx.systems.save.saveSettings(s);
        });

        addToggle(ctx.t('panel', 'auto_quality'), s.autoQuality, (v) => {
            s.autoQuality = v;
            ctx.systems.save.saveSettings(s);
        });

        addToggle(ctx.t('panel', 'show_tip'), s.showTip, (v) => {
            s.showTip = v;
            ctx.systems.save.saveSettings(s);
        });

        /* 时间流速 */
        const scales = ctx.cfg.balance.time.timeScales;
        const cur = ctx.state ? ctx.state.time.scale : 1;
        const si = Math.max(0, scales.indexOf(cur));
        addRow(ctx.t('panel', 'time_scale'), `${cur}×`,
            () => { ctx.systems.time.setScale(scales[(si + scales.length - 1) % scales.length]); this.refresh(); },
            () => { ctx.systems.time.setScale(scales[(si + 1) % scales.length]); this.refresh(); });

        /* 操作 */
        button(this._scroll.content, w - 20, 80, ctx.t('ui', 'btn_save_now'), () => {
            const ok = ctx.systems.save.save(0);
            ctx.toast(ok ? ctx.t('panel', 'save_ok') : ctx.t('panel', 'save_fail'), ok ? 'good' : 'danger');
            if (ok) ctx.systems.audio.playSfx('autosave');
        }, { fontSize: UITheme.fontSmall, color: UITheme.accentDim });

        button(this._scroll.content, w - 20, 80, ctx.t('ui', 'btn_reset_camera'), () => {
            const rig = ctx.systems.world ? ctx.systems.world.rig : null;
            if (rig) rig.resetView();
            ctx.toast('视角已复位', 'info');
        }, { fontSize: UITheme.fontSmall });

        button(this._scroll.content, w - 20, 80, ctx.t('ui', 'btn_to_menu'), () => {
            this.hide();
            ctx.systems.ui.showMainMenu();
        }, { fontSize: UITheme.fontSmall });

        label(this._scroll.content, ctx.t('panel', 'ammo_rule_note'), UITheme.fontTiny, UITheme.ammo, { w: w - 20, align: 'left' });
    }

    private _setQuality(id: string): void {
        const ctx = this.ctx;
        ctx.settings.quality = id;
        ctx.systems.save.saveSettings(ctx.settings);
        if (ctx.systems.world) ctx.systems.world.applyQuality(id);
        ctx.toast(`画质：${id}`, 'info');
        this.refresh();
    }
}
