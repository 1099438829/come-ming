/**
 * preview/gfx/MapMenu.ts
 * ---------------------------------------------------------------------------
 * 环形操作菜单 —— 《率土之滨》的核心交互手感。
 *
 * 点地图上的建筑 / 人物 / 空地，在其周围弹出环绕排布的操作圆盘：
 * 中央是名称牌，外圈每个操作是一枚「图标 + 名称」的圆形棋子，
 * 不出现文字列表。点在圆盘外的任意处即收起。
 *
 * 菜单在屏幕空间绘制，因此缩放旋转时大小恒定。
 * ---------------------------------------------------------------------------
 */
import { drawIcon } from './Icons';

export interface MenuItem {
    /** 回调标识，由 GameView / UI 解释 */
    id: string;
    /** 图标名，见 Icons.ts */
    icon: string;
    /** 名称，两到四字 */
    label: string;
    /** 补充说明，如耗粮、耗时 */
    sub?: string;
    enabled?: boolean;
    danger?: boolean;
}

interface Placed extends MenuItem {
    x: number;
    y: number;
    r: number;
}

export class MapMenu {
    public isOpen = false;
    public title = '';
    public subtitle = '';
    public anchorX = 0;
    public anchorY = 0;
    public items: MenuItem[] = [];
    public hoverId = '';
    /** 淡入进度 0→1 */
    private _t = 0;
    /** 圆心到菜单项的距离 */
    public radius = 62;
    public itemR = 26;

    private _placed: Placed[] = [];

    public open(sx: number, sy: number, title: string, subtitle: string, items: MenuItem[]): void {
        if (!items.length) { this.close(); return; }
        this.isOpen = true;
        this.title = title;
        this.subtitle = subtitle;
        this.anchorX = sx;
        this.anchorY = sy;
        this.items = items.slice(0, 8);
        this.hoverId = '';
        this._t = 0;
        this._layout();
    }

    public close(): void {
        this.isOpen = false;
        this.items = [];
        this._placed = [];
        this.hoverId = '';
        this.title = '';
        this.subtitle = '';
    }

    /** 相机移动时让菜单跟随世界坐标 */
    public moveTo(sx: number, sy: number): void {
        this.anchorX = sx;
        this.anchorY = sy;
        if (this.isOpen) this._layout();
    }

    private _layout(): void {
        const n = this.items.length;
        if (!n) { this._placed = []; return; }
        const R = this.radius;
        // 默认朝上展开；贴近屏幕上缘时改为朝下，避免被裁切
        const start = this.anchorY < R + 78 ? Math.PI / 2 : -Math.PI / 2;
        // 铺成一段圆弧（不足整圈），与《率土之滨》的环形操作盘一致
        const span = n === 1 ? 0 : Math.min(Math.PI * 2 * 0.82, (n - 1) * 0.62);
        const step = n === 1 ? 0 : span / (n - 1);
        this._placed = this.items.map((it, i) => {
            const ang = n === 1 ? start : (start - span / 2) + step * i;
            return {
                ...it,
                x: Math.max(this.itemR + 6, this.anchorX + Math.cos(ang) * R),
                y: Math.max(this.itemR + 6, this.anchorY + Math.sin(ang) * R),
                r: this.itemR,
            };
        });
    }

    /** 供外部按画布尺寸夹取，避免溢出屏幕 */
    public clampTo(w: number, h: number): void {
        if (!this.isOpen) return;
        let changed = false;
        for (const p of this._placed) {
            const cx = Math.max(p.r + 6, Math.min(w - p.r - 6, p.x));
            const cy = Math.max(p.r + 6, Math.min(h - p.r - 6, p.y));
            if (cx !== p.x || cy !== p.y) { p.x = cx; p.y = cy; changed = true; }
        }
        if (changed) return;
    }

    public hitTest(sx: number, sy: number): MenuItem | null {
        if (!this.isOpen) return null;
        for (const p of this._placed) {
            if (Math.hypot(sx - p.x, sy - p.y) <= p.r + 3) return p;
        }
        return null;
    }

    /** 点中中央名称牌（等价于取消） */
    public hitCenter(sx: number, sy: number): boolean {
        if (!this.isOpen) return false;
        return Math.hypot(sx - this.anchorX, sy - this.anchorY) <= 26;
    }

    public update(dt: number): void {
        if (this.isOpen) this._t = Math.min(1, this._t + dt / 180);
    }

    public draw(g: CanvasRenderingContext2D, w: number, h: number): void {
        if (!this.isOpen) return;
        this.clampTo(w, h);
        const e = 1 - Math.pow(1 - this._t, 3);
        const R = this.radius;

        g.save();

        // 外圈淡环，把视线收拢到操作盘
        g.globalAlpha = 0.5 * e;
        g.strokeStyle = 'rgba(232,214,176,0.30)';
        g.lineWidth = 1;
        g.beginPath(); g.arc(this.anchorX, this.anchorY, R, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;

        // 从圆心到每个棋子的辐条
        g.strokeStyle = 'rgba(200,161,101,0.42)';
        g.lineWidth = 1.2;
        for (const p of this._placed) {
            g.beginPath();
            g.moveTo(this.anchorX + (p.x - this.anchorX) * 0.28, this.anchorY + (p.y - this.anchorY) * 0.28);
            g.lineTo(p.x - (p.x - this.anchorX) * 0.2, p.y - (p.y - this.anchorY) * 0.2);
            g.stroke();
        }

        // 中央名称牌
        g.globalAlpha = e;
        const titleLen = Math.max(2, this.title.length);
        const plateW = Math.max(66, titleLen * 13 + 18);
        const plateH = this.subtitle ? 34 : 24;
        g.fillStyle = 'rgba(24,18,13,0.92)';
        g.strokeStyle = 'rgba(200,161,101,0.7)';
        g.lineWidth = 1.2;
        roundRect(g, this.anchorX - plateW / 2, this.anchorY - plateH / 2, plateW, plateH, 4);
        g.fill(); g.stroke();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#f0e2c4';
        g.font = '600 13px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
        g.fillText(this.title, this.anchorX, this.anchorY - (this.subtitle ? 6 : 0));
        if (this.subtitle) {
            g.fillStyle = '#b09a78';
            g.font = '400 10.5px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
            g.fillText(this.subtitle, this.anchorX, this.anchorY + 9);
        }

        // 操作棋子
        for (const p of this._placed) {
            const hov = this.hoverId === p.id;
            const en = p.enabled !== false;
            const px = this.anchorX + (p.x - this.anchorX) * e;
            const py = this.anchorY + (p.y - this.anchorY) * e;
            const r = p.r * (hov ? 1.1 : 1) * (0.6 + 0.4 * e);

            g.globalAlpha = e * (en ? 1 : 0.42);
            // 底盘
            const grd = g.createLinearGradient(px, py - r, px, py + r);
            if (p.danger) { grd.addColorStop(0, '#5c2a1e'); grd.addColorStop(1, '#2e150e'); }
            else if (hov) { grd.addColorStop(0, '#6b5236'); grd.addColorStop(1, '#3a2c1c'); }
            else { grd.addColorStop(0, '#48382a'); grd.addColorStop(1, '#251c14'); }
            g.fillStyle = grd;
            g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
            g.strokeStyle = hov ? '#e8cd96' : (p.danger ? 'rgba(200,90,64,0.8)' : 'rgba(200,161,101,0.62)');
            g.lineWidth = hov ? 1.8 : 1.2;
            g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.stroke();

            // 图标
            drawIcon(g, p.icon, px, py - 3, r * 0.86, hov ? '#fff2d6' : (p.danger ? '#e88a6a' : '#e3cea4'), Math.max(1.3, r * 0.075));

            // 名称（棋子下方）
            g.globalAlpha = e * (en ? 1 : 0.5);
            g.font = '600 11px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'top';
            const lw = g.measureText(p.label).width;
            g.fillStyle = 'rgba(16,12,8,0.8)';
            g.fillRect(px - lw / 2 - 3, py + r + 1, lw + 6, 13);
            g.fillStyle = p.danger ? '#eda08a' : '#eadbbb';
            g.fillText(p.label, px, py + r + 3);

            // 补充说明（悬停时才显示，避免杂乱）
            if (hov && p.sub) {
                g.font = '400 10px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
                const sw = g.measureText(p.sub).width;
                g.fillStyle = 'rgba(16,12,8,0.86)';
                g.fillRect(px - sw / 2 - 4, py - r - 16, sw + 8, 14);
                g.fillStyle = '#c8b28c';
                g.fillText(p.sub, px, py - r - 14);
            }
        }
        g.restore();
    }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
}
