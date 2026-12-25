/**
 * preview/gfx/MapLabels.ts
 * ---------------------------------------------------------------------------
 * 地图浮标牌 —— 率土之滨地图上每块建筑上方都悬着「名称 + 等级 + 状态条」的小牌。
 *
 *   · 建成：名称牌，含等级与耐久条（受损才显示）
 *   · 营造中：名称牌 + 进度条 + 剩余时辰，牌面随进度填满
 *   · 可建空地：营造模式下显示「+」地契牌
 *   · 人物与部队：名牌 + 兵力
 *   · 行军：目的地落旗 + 剩余距离
 *
 * 全部在屏幕空间绘制，字号不随缩放变化。
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';
import { drawIcon } from './Icons';

export interface PlateInput {
    x: number; z: number; h: number;
    name: string;
    level?: number;
    /** 0..1，营造中为建造进度；建成为耐久比 */
    bar?: number;
    barKind?: 'build' | 'hp' | 'progress';
    note?: string;
    kind?: 'building' | 'site' | 'unit' | 'enemy' | 'slot';
    icon?: string;
    selected?: boolean;
    /** 屏幕坐标偏移，避免与相邻牌重叠 */
    lift?: number;
}

const FONT = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';

export class MapLabels {
    public enabled = true;
    /** 名牌最小字号 */
    public fontSize = 11;

    public draw(g: CanvasRenderingContext2D, proj: Projection, plates: PlateInput[]): void {
        if (!this.enabled) return;
        g.save();
        g.textAlign = 'center';
        g.textBaseline = 'middle';

        // 按屏幕 y 排序，近的后画，远的先画，形成叠压
        const list = plates
            .map((p) => {
                const s = proj.project(p.x, p.h + (p.lift || 0.6), p.z);
                return { p, sx: s[0], sy: s[1], depth: s[2] };
            })
            .sort((a, b) => a.sy - b.sy);

        const placed: { x: number; y: number; w: number }[] = [];

        for (const it of list) {
            const p = it.p;
            let y = it.sy;
            // 简单避让：与已放置的牌在垂直方向错开
            for (const q of placed) {
                if (Math.abs(q.x - it.sx) < (q.w + 70) / 2 && Math.abs(q.y - y) < 15) y = q.y - 15;
            }
            const w = this._plate(g, p, it.sx, y);
            placed.push({ x: it.sx, y, w });
        }
        g.restore();
    }

    private _plate(g: CanvasRenderingContext2D, p: PlateInput, cx: number, cy: number): number {
        const fs = this.fontSize;
        const kind = p.kind || 'building';
        const isSlot = kind === 'slot' || kind === 'site';
        const label = p.level && p.level > 1 ? `${p.name} ${romanNum(p.level)}` : p.name;

        g.font = `600 ${fs}px ${FONT}`;
        const tw = g.measureText(label).width;
        const iw = p.icon ? fs + 5 : 0;
        const nw = p.note ? (g.font = `400 ${fs - 1.5}px ${FONT}`, g.measureText(p.note).width) : 0;
        g.font = `600 ${fs}px ${FONT}`;
        const w = Math.max(tw + iw + 12, nw + 10, 34);
        const hasBar = typeof p.bar === 'number';
        const h = hasBar ? fs + 15 : fs + 8;

        const x = cx - w / 2;
        const y = cy - h - 4;

        // 牌面
        const bg = p.selected ? 'rgba(92,68,38,0.94)'
            : kind === 'enemy' ? 'rgba(64,22,16,0.9)'
                : isSlot ? 'rgba(30,26,20,0.62)'
                    : 'rgba(22,16,11,0.82)';
        g.fillStyle = bg;
        g.fillRect(x, y, w, h);
        g.strokeStyle = p.selected ? '#e8cd96'
            : kind === 'enemy' ? 'rgba(224,122,95,0.85)'
                : isSlot ? 'rgba(200,161,101,0.4)'
                    : 'rgba(200,161,101,0.55)';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

        // 指示小尖角
        g.fillStyle = g.strokeStyle;
        g.beginPath();
        g.moveTo(cx - 3, y + h); g.lineTo(cx + 3, y + h); g.lineTo(cx, y + h + 4);
        g.closePath(); g.fill();

        // 文字
        g.textBaseline = 'middle';
        let tx = cx + iw / 2;
        if (p.icon) {
            drawIcon(g, p.icon, x + 5 + fs / 2, y + (hasBar ? (h - 6) / 2 : h / 2), fs, isSlot ? '#c8a165' : '#e3cea4', 1.2);
        }
        g.fillStyle = isSlot ? '#c8a165' : kind === 'enemy' ? '#f0b0a0' : '#f0e2c4';
        g.font = `600 ${fs}px ${FONT}`;
        g.textAlign = 'center';
        g.fillText(label, tx, y + (hasBar ? (h - 6) / 2 : h / 2) + 0.5);

        // 状态条
        if (hasBar) {
            const bw = w - 6;
            const bx = x + 3;
            const by = y + h - 6;
            g.fillStyle = 'rgba(0,0,0,0.55)';
            g.fillRect(bx, by, bw, 4);
            const ratio = Math.max(0, Math.min(1, p.bar as number));
            g.fillStyle = p.barKind === 'hp' ? (ratio > 0.5 ? '#8aa86c' : ratio > 0.25 ? '#d9a441' : '#c05338')
                : p.barKind === 'progress' ? '#7fa8c8' : '#c8a165';
            g.fillRect(bx, by, bw * ratio, 4);
            g.strokeStyle = 'rgba(0,0,0,0.5)';
            g.lineWidth = 1;
            g.strokeRect(bx + 0.5, by + 0.5, bw - 1, 3);
        }
        return w;
    }

    /** 行军目的地落旗与剩余距离 */
    public drawMarchTarget(
        g: CanvasRenderingContext2D, proj: Projection,
        x: number, z: number, fromX: number, fromZ: number, color = '#e8cd96', t = 0,
    ): void {
        const s = proj.project(x, 0, z);
        const u = Math.max(6, proj.unit * 0.7);
        g.save();
        // 落旗
        g.strokeStyle = color;
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(s[0], s[1] - u * 2.4); g.stroke();
        const wob = Math.sin(t * 0.006) * u * 0.18;
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(s[0], s[1] - u * 2.4);
        g.lineTo(s[0] + u * 1.3, s[1] - u * 2.2 + wob);
        g.lineTo(s[0] + u * 1.3, s[1] - u * 1.3 + wob);
        g.lineTo(s[0], s[1] - u * 1.4);
        g.closePath(); g.fill();
        // 地面圈
        g.globalAlpha = 0.6;
        g.strokeStyle = color;
        g.lineWidth = 1.4;
        g.beginPath();
        g.ellipse(s[0], s[1], u * 1.1, u * 1.1 * Math.sin(proj.cam.pitch), 0, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
        // 剩余距离
        const dist = Math.hypot(x - fromX, z - fromZ);
        if (dist > 0.5) {
            g.font = `600 10.5px ${FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            const txt = `${dist.toFixed(0)} 步`;
            const w = g.measureText(txt).width;
            g.fillStyle = 'rgba(16,12,8,0.8)';
            g.fillRect(s[0] - w / 2 - 4, s[1] + u * 1.4, w + 8, 14);
            g.fillStyle = color;
            g.fillText(txt, s[0], s[1] + u * 1.4 + 7);
        }
        g.restore();
    }
}

const ROMAN = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export function romanNum(n: number): string { return ROMAN[n] || String(n); }
