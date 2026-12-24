/**
 * preview/gfx/Terrain.ts
 * ---------------------------------------------------------------------------
 * 黄土高原地形：沟壑、梯田、官道、西河滩。地形按高度场逐格绘制，
 * 远处为黄土山峁（率土之滨式大地图的地貌层次），寨内为平地。
 * ---------------------------------------------------------------------------
 */
import { Projection, makeNoise, fbm } from './Projection';
import { Palette, RGB, mix, scaleColor } from './Palette';
import { DrawCtx, poly } from './IsoDraw';

export interface TerrainConfig {
    size: number;
    cellSize: number;
    outerHillHeight: number;
    flatRadius: number;
    noiseScale: number;
    colorLow: RGB;
    colorHigh: RGB;
    roadColor: RGB;
}

export class Terrain {
    public cfg: TerrainConfig;
    private _noise: (x: number, z: number) => number;
    private _heightCache = new Map<number, number>();

    constructor(cfg: TerrainConfig, seed: number) {
        this.cfg = cfg;
        this._noise = makeNoise(seed);
    }

    /**
     * 高度场：寨内平整，寨外渐起黄土山峁，并冲出北面的沟壑与西面的河滩。
     */
    public heightAt(x: number, z: number): number {
        const key = Math.round(x * 4) * 100000 + Math.round(z * 4);
        const hit = this._heightCache.get(key);
        if (hit !== undefined) return hit;

        const c = this.cfg;
        const r = Math.sqrt(x * x + z * z);
        const t = Math.max(0, Math.min(1, (r - c.flatRadius) / (c.size * 0.5 - c.flatRadius)));
        const n = fbm(this._noise, x * c.noiseScale, z * c.noiseScale, 4);
        let h = n * c.outerHillHeight * (t * t);
        // 北面沟壑（后金来向）：压低
        if (z < -18) {
            const gully = Math.max(0, 1 - Math.abs(x + 4) / 9) * Math.max(0, (-z - 18) / 20);
            h -= gully * 3.4;
        }
        // 西河滩：河道下切
        if (x < -22) {
            const river = Math.max(0, 1 - Math.abs(z + 2) / 11) * Math.max(0, (-x - 22) / 16);
            h -= river * 3.0;
        }
        // 东山坡：抬高
        if (x > 22) h += Math.max(0, (x - 22) / 18) * 3.2 * (0.6 + 0.4 * n);
        // 南面官道：压平便于行走
        if (z > 16 && Math.abs(x - 2) < 5) h *= 0.25;
        if (r < c.flatRadius) h = 0;
        this._heightCache.set(key, h);
        return h;
    }

    /** 地表颜色：按高度与坡度混合黄土两色，冬加薄霜 */
    public colorAt(x: number, z: number, pal: Palette): RGB {
        const c = this.cfg;
        const h = this.heightAt(x, z);
        const t = Math.max(0, Math.min(1, (h + 1) / (c.outerHillHeight * 0.8)));
        let col = mix(c.colorLow, c.colorHigh, t);
        // 细微斑驳
        const n = fbm(this._noise, x * 0.35, z * 0.35, 2);
        col = scaleColor(col, 1 + n * 0.08);
        // 河滩泛白
        if (x < -22 && Math.abs(z + 2) < 8) col = mix(col, [150, 148, 140], 0.35);
        // 官道
        const onRoad = (z > 13 && Math.abs(x - 2) < 2.6) || (Math.abs(z - 4) < 1.8 && x > 3 && x < 22);
        if (onRoad) col = mix(col, c.roadColor, 0.75);
        return pal.seasonTint(col);
    }

    /** 绘制地形网格（带视距裁剪与层级降采样） */
    public draw(d: DrawCtx, worldView: number): void {
        const { proj, pal } = d;
        const c = this.cfg;
        const level = proj.level();
        // 远处降采样，近处细看
        const step = level === 0 ? c.cellSize : (level === 1 ? c.cellSize * 1.6 : c.cellSize * 3.2);
        const half = c.size * 0.5;
        const n = Math.ceil(c.size / step);
        const cx = proj.cam.tx;
        const cz = proj.cam.tz;
        const vis = proj.visibleWorldRadius() * 1.5 + step * 2;

        interface Quad { pts: [number, number][]; fill: string; depth: number }
        const quads: Quad[] = [];

        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                const x = -half + i * step;
                const z = -half + j * step;
                if (Math.abs(x - cx) > vis || Math.abs(z - cz) > vis) continue;
                const h00 = this.heightAt(x, z);
                const h10 = this.heightAt(x + step, z);
                const h11 = this.heightAt(x + step, z + step);
                const h01 = this.heightAt(x, z + step);
                const p00 = proj.project(x, h00, z);
                const p10 = proj.project(x + step, h10, z);
                const p11 = proj.project(x + step, h11, z + step);
                const p01 = proj.project(x, h01, z + step);
                // 屏幕裁剪
                const minX = Math.min(p00[0], p10[0], p11[0], p01[0]);
                const maxX = Math.max(p00[0], p10[0], p11[0], p01[0]);
                const minY = Math.min(p00[1], p10[1], p11[1], p01[1]);
                const maxY = Math.max(p00[1], p10[1], p11[1], p01[1]);
                if (maxX < -4 || minX > proj.cam.w + 4 || maxY < -4 || minY > proj.cam.h + 4) continue;

                // 坡度明暗
                const slope = ((h10 + h11) - (h00 + h01)) / Math.max(0.001, step) * 0.5
                    + ((h11 + h01) - (h00 + h10)) / Math.max(0.001, step) * 0.5;
                const shade = Math.max(0.6, Math.min(1.25, 1 - slope * 0.35));
                const col = this.colorAt(x + step * 0.5, z + step * 0.5, pal);
                quads.push({
                    pts: [[p00[0], p00[1]], [p10[0], p10[1]], [p11[0], p11[1]], [p01[0], p01[1]]],
                    fill: pal.css(col, shade),
                    depth: (p00[2] + p10[2] + p11[2] + p01[2]) * 0.25,
                });
            }
        }
        quads.sort((a, b) => a.depth - b.depth);
        for (const q of quads) poly(d.g, q.pts, q.fill);
    }

    /** 地块网格线（营造模式下显示，率土之滨式可建地块） */
    public drawGrid(d: DrawCtx, alpha = 0.22): void {
        const { g, proj } = d;
        const c = this.cfg;
        const half = c.size * 0.5;
        const r = 15;
        g.save();
        g.strokeStyle = `rgba(60,44,32,${alpha})`;
        g.lineWidth = 1;
        for (let i = -r; i <= r; i++) {
            const p1 = proj.project(i * c.cellSize, 0.03, -r * c.cellSize);
            const p2 = proj.project(i * c.cellSize, 0.03, r * c.cellSize);
            g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke();
            const q1 = proj.project(-r * c.cellSize, 0.03, i * c.cellSize);
            const q2 = proj.project(r * c.cellSize, 0.03, i * c.cellSize);
            g.beginPath(); g.moveTo(q1[0], q1[1]); g.lineTo(q2[0], q2[1]); g.stroke();
        }
        void half;
        g.restore();
    }

    /** 耕地：田垄随季节变化（春播绿、夏茂、秋黄、冬茬） */
    public drawField(d: DrawCtx, x: number, z: number, w: number, dep: number, pal: Palette, t: number): void {
        const { g, proj } = d;
        const season = pal.seasonIndex;
        const soil: RGB = season === 3 ? [150, 138, 120] : [128, 104, 78];
        const crop: RGB = season === 0 ? [122, 138, 96] : season === 1 ? [104, 124, 74] : season === 2 ? [176, 148, 84] : [156, 146, 126];
        const hw = w * 0.5;
        const hd = dep * 0.5;
        const rows = Math.max(3, Math.round(dep / 0.7));
        // 底面
        const a = proj.project(x - hw, 0.02, z - hd);
        const b = proj.project(x + hw, 0.02, z - hd);
        const cc = proj.project(x + hw, 0.02, z + hd);
        const e = proj.project(x - hw, 0.02, z + hd);
        poly(g, [[a[0], a[1]], [b[0], b[1]], [cc[0], cc[1]], [e[0], e[1]]], pal.css(soil, 0.95));
        for (let i = 0; i < rows; i++) {
            const zz = z - hd + (i + 0.5) * (dep / rows);
            const grow = season === 3 ? 0.05 : 0.18 + 0.1 * Math.sin(t * 0.002 + i);
            const p1 = proj.project(x - hw + 0.2, 0.06 + grow, zz);
            const p2 = proj.project(x + hw - 0.2, 0.06 + grow, zz);
            g.strokeStyle = pal.css(crop, 1);
            g.lineWidth = Math.max(1, proj.unit * 0.22);
            g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke();
        }
    }
}

export { Projection };
