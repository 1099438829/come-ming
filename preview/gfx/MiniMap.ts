/**
 * preview/gfx/MiniMap.ts
 * ---------------------------------------------------------------------------
 * 小地图（率土之滨左下/右上）：地形底色、寨墙、建筑点、部队点、视野框。
 * 点击可快速移动视角。
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';
import { RGB, cssOf } from './Palette';

export interface MiniDot { x: number; z: number; color: string; r: number }
export interface MiniRect { x: number; z: number; w: number; d: number; color: string }

export class MiniMap {
    public w = 108;
    public h = 108;
    public pad = 8;
    public worldSize = 96;
    public onClickWorld: ((x: number, z: number) => void) | null = null;

    private _originX = 0;
    private _originY = 0;

    /** 返回小地图所占矩形（供命中测试） */
    public rect(canvasW: number): { x: number; y: number; w: number; h: number } {
        this._originX = canvasW - this.w - this.pad;
        this._originY = this.pad;
        return { x: this._originX, y: this._originY, w: this.w, h: this.h };
    }

    /** 屏幕坐标是否落在小地图上；是则返回对应世界坐标 */
    public hitTest(sx: number, sy: number, canvasW: number, canvasH: number): [number, number] | null {
        void canvasH;
        const r = this.rect(canvasW);
        if (sx < r.x || sy < r.y || sx > r.x + r.w || sy > r.y + r.h) return null;
        const u = (sx - r.x) / r.w;
        const v = (sy - r.y) / r.h;
        const half = this.worldSize * 0.5;
        return [-half + u * this.worldSize, -half + v * this.worldSize];
    }

    public draw(
        g: CanvasRenderingContext2D, proj: Projection,
        terrainAt: (x: number, z: number) => RGB,
        rects: MiniRect[], dots: MiniDot[], fogAt: (x: number, z: number) => number,
    ): void {
        const r = this.rect(proj.cam.w);
        g.save();
        // 底板
        g.fillStyle = 'rgba(14,10,7,0.82)';
        g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
        g.strokeStyle = 'rgba(200,161,101,0.7)';
        g.lineWidth = 1.2;
        g.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);

        const half = this.worldSize * 0.5;
        const toMini = (x: number, z: number): [number, number] =>
            [r.x + ((x + half) / this.worldSize) * r.w, r.y + ((z + half) / this.worldSize) * r.h];

        // 地形底色（粗采样）
        const step = 8;
        const cell = this.worldSize / step;
        for (let i = 0; i < step; i++) {
            for (let j = 0; j < step; j++) {
                const wx = -half + (i + 0.5) * cell;
                const wz = -half + (j + 0.5) * cell;
                const c = terrainAt(wx, wz);
                g.fillStyle = cssOf(c);
                g.fillRect(r.x + (i / step) * r.w, r.y + (j / step) * r.h, r.w / step + 0.6, r.h / step + 0.6);
            }
        }
        // 迷雾
        for (let i = 0; i < step; i++) {
            for (let j = 0; j < step; j++) {
                const wx = -half + (i + 0.5) * cell;
                const wz = -half + (j + 0.5) * cell;
                const v = fogAt(wx, wz);
                if (v > 0.98) continue;
                g.fillStyle = `rgba(12,10,14,${(1 - v) * 0.72})`;
                g.fillRect(r.x + (i / step) * r.w, r.y + (j / step) * r.h, r.w / step + 0.6, r.h / step + 0.6);
            }
        }
        // 建筑/寨墙
        for (const q of rects) {
            const [mx, my] = toMini(q.x, q.z);
            g.fillStyle = q.color;
            const pw = Math.max(1.5, (q.w / this.worldSize) * r.w);
            const ph = Math.max(1.5, (q.d / this.worldSize) * r.h);
            g.fillRect(mx - pw * 0.5, my - ph * 0.5, pw, ph);
        }
        // 部队
        for (const d of dots) {
            const [mx, my] = toMini(d.x, d.z);
            g.fillStyle = d.color;
            g.beginPath(); g.arc(mx, my, d.r, 0, Math.PI * 2); g.fill();
        }
        // 视野框
        const vw = proj.cam.w / proj.cam.scale;
        const vh = proj.cam.h / proj.cam.scale / Math.max(0.2, Math.sin(proj.cam.pitch));
        const [cx, cy] = toMini(proj.cam.tx, proj.cam.tz);
        g.strokeStyle = 'rgba(240,222,180,0.9)';
        g.lineWidth = 1;
        g.strokeRect(
            Math.max(r.x, cx - (vw / this.worldSize) * r.w * 0.5),
            Math.max(r.y, cy - (vh / this.worldSize) * r.h * 0.5),
            Math.min(r.w, (vw / this.worldSize) * r.w),
            Math.min(r.h, (vh / this.worldSize) * r.h),
        );
        g.restore();
    }
}
