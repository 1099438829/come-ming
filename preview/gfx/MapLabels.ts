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

/** 屏幕空间矩形，用于名牌之间、名牌与操作盘之间的避让 */
export interface PlateRect { x: number; y: number; w: number; h: number }

/** 圆形禁区：以 (x,y) 为心、r 为半径的范围内不得落牌 */
export interface PlateCircle { x: number; y: number; r: number }

export interface DrawOptions {
    /** 矩形禁区，如操作盘的棋子与名称标签 */
    block?: PlateRect[];
    /** 圆形禁区，如操作盘本身 */
    blockCircle?: PlateCircle;
    /** 整体透明度，操作盘打开时把周围名牌压暗 */
    alpha?: number;
}

const hitRect = (a: PlateRect, b: PlateRect, pad = 2): boolean =>
    a.x < b.x + b.w + pad && a.x + a.w > b.x - pad
    && a.y < b.y + b.h + pad && a.y + a.h > b.y - pad;

const hitCircle = (a: PlateRect, c: PlateCircle, pad = 4): boolean => {
    const nx = Math.max(a.x, Math.min(c.x, a.x + a.w));
    const ny = Math.max(a.y, Math.min(c.y, a.y + a.h));
    return Math.hypot(c.x - nx, c.y - ny) <= c.r + pad;
};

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
    /** 上一次绘制时真正落下的名牌矩形，供校验断言「不互相压、不压操作盘」 */
    public lastPlaced: PlateRect[] = [];
    /** 上一次因无处可落而弃画的名牌数 */
    public lastSkipped = 0;

    public draw(
        g: CanvasRenderingContext2D, proj: Projection, plates: PlateInput[], opts: DrawOptions = {},
    ): void {
        if (!this.enabled) return;
        g.save();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const baseAlpha = opts.alpha === undefined ? 1 : opts.alpha;
        const block = opts.block || [];
        const circle = opts.blockCircle;

        // 选中的、敌人的、建筑的名牌优先落位，可造空地等次要名牌让路
        const prio = (p: PlateInput): number => {
            if (p.selected) return 0;
            if (p.kind === 'enemy') return 1;
            if (p.kind === 'building' || !p.kind) return 2;
            if (p.kind === 'unit') return 3;
            return 4;
        };
        const list = plates
            .map((p) => {
                const s = proj.project(p.x, p.h + (p.lift || 0.6), p.z);
                return { p, sx: s[0], sy: s[1] };
            })
            .sort((a, b) => (prio(a.p) - prio(b.p)) || (a.sy - b.sy));

        const placed: PlateRect[] = [];
        let skipped = 0;

        for (const it of list) {
            const p = it.p;
            const m = this._measure(g, p);
            // 依次试几个落点：原位 → 上移 → 再上移 → 下移 → 左右错开，取第一个不相撞的
            const cands: [number, number][] = [
                [it.sx, it.sy],
                [it.sx, it.sy - (m.h + 4)],
                [it.sx, it.sy - (m.h + 4) * 2],
                [it.sx, it.sy + m.h + 8],
                [it.sx - (m.w / 2 + 8), it.sy],
                [it.sx + (m.w / 2 + 8), it.sy],
                [it.sx - (m.w / 2 + 8), it.sy - (m.h + 4)],
                [it.sx + (m.w / 2 + 8), it.sy - (m.h + 4)],
            ];
            let spot: PlateRect | null = null;
            for (const [cx, cy] of cands) {
                const r: PlateRect = { x: cx - m.w / 2, y: cy - m.h - 4, w: m.w, h: m.h + 4 };
                if (circle && hitCircle(r, circle)) continue;             // 让开操作盘
                if (block.some((b) => hitRect(r, b))) continue;           // 让开操作盘的棋子与标签
                if (placed.some((q) => hitRect(r, q))) continue;          // 让开已落的名牌
                spot = r;
                break;
            }
            if (!spot) { skipped++; continue; }                             // 实在无处可落，宁可不画
            g.globalAlpha = baseAlpha * (p.selected ? 1 : (circle || block.length ? 0.45 : 1));
            this._plate(g, p, spot.x + spot.w / 2, spot.y + spot.h - 4, m);
            placed.push(spot);
        }
        this.lastPlaced = placed;
        this.lastSkipped = skipped;
        g.restore();
    }

    /** 量出名牌所需尺寸，供落位前做碰撞判断。 */
    private _measure(g: CanvasRenderingContext2D, p: PlateInput): { w: number; h: number; label: string } {
        const fs = this.fontSize;
        const label = p.level && p.level > 1 ? `${p.name} ${romanNum(p.level)}` : p.name;
        g.font = `600 ${fs}px ${FONT}`;
        const tw = g.measureText(label).width;
        const iw = p.icon ? fs + 5 : 0;
        let nw = 0;
        if (p.note) { g.font = `400 ${fs - 1.5}px ${FONT}`; nw = g.measureText(p.note).width; }
        const w = Math.max(tw + iw + 12, nw + 10, 34);
        const hasBar = typeof p.bar === 'number';
        const h = hasBar ? fs + 15 : fs + 8;
        return { w, h, label };
    }

    private _plate(
        g: CanvasRenderingContext2D, p: PlateInput, cx: number, cy: number,
        m: { w: number; h: number; label: string },
    ): number {
        const fs = this.fontSize;
        const kind = p.kind || 'building';
        const isSlot = kind === 'slot' || kind === 'site';
        const label = m.label;
        const iw = p.icon ? fs + 5 : 0;
        const w = m.w;
        const hasBar = typeof p.bar === 'number';
        const h = m.h;
        g.font = `600 ${fs}px ${FONT}`;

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
