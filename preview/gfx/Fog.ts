/**
 * preview/gfx/Fog.ts
 * ---------------------------------------------------------------------------
 * 战争迷雾（率土之滨式）：寨内与已探明区域常亮，寨外随探索度逐步揭开。
 * 用低分辨率遮罩画布实现，避免昂贵的逐像素计算。
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';

export interface FogSource { x: number; z: number; r: number }

export class FogOfWar {
    /** 已探索度：世界坐标 → 0~1（粗网格缓存） */
    private _grid: Float32Array;
    private _n = 64;
    private _size = 96;
    private _scouts: FogSource[] = [];
    public enabled = true;
    public exploredRatio = 0;

    constructor(size = 96) {
        this._size = size;
        this._grid = new Float32Array(this._n * this._n);
    }

    public reset(): void {
        this._grid.fill(0);
        // 寨内初始可见
        this.revealCircle(0, 0, 17);
    }

    public setSources(s: FogSource[]): void { this._scouts = s; }

    /** 揭开一个圆形区域（建筑落成、斥候巡逻、战斗接触） */
    public revealCircle(x: number, z: number, r: number): void {
        const n = this._n;
        const half = this._size * 0.5;
        const cell = this._size / n;
        const i0 = Math.max(0, Math.floor((x - r + half) / cell));
        const i1 = Math.min(n - 1, Math.ceil((x + r + half) / cell));
        const j0 = Math.max(0, Math.floor((z - r + half) / cell));
        const j1 = Math.min(n - 1, Math.ceil((z + r + half) / cell));
        for (let i = i0; i <= i1; i++) {
            for (let j = j0; j <= j1; j++) {
                const wx = -half + (i + 0.5) * cell;
                const wz = -half + (j + 0.5) * cell;
                const d = Math.hypot(wx - x, wz - z);
                if (d > r) continue;
                const v = 1 - Math.max(0, (d - r * 0.72) / (r * 0.28));
                const idx = j * n + i;
                if (v > this._grid[idx]) this._grid[idx] = Math.min(1, v);
            }
        }
    }

    /** 每帧按斥候/哨楼揭开 */
    public update(): void {
        for (const s of this._scouts) this.revealCircle(s.x, s.z, s.r);
        let sum = 0;
        for (let i = 0; i < this._grid.length; i++) sum += this._grid[i];
        this.exploredRatio = sum / this._grid.length;
    }

    public visibilityAt(x: number, z: number): number {
        const n = this._n;
        const half = this._size * 0.5;
        const cell = this._size / n;
        const i = Math.floor((x + half) / cell);
        const j = Math.floor((z + half) / cell);
        if (i < 0 || j < 0 || i >= n || j >= n) return 0;
        return this._grid[j * n + i];
    }

    /** 绘制迷雾：用径向渐变在已揭开处「挖洞」 */
    public draw(g: CanvasRenderingContext2D, proj: Projection, daylight: number): void {
        if (!this.enabled) return;
        const n = this._n;
        const half = this._size * 0.5;
        const cell = this._size / n;
        g.save();
        g.fillStyle = daylight > 0.4 ? 'rgba(30,24,18,0.62)' : 'rgba(8,8,14,0.76)';
        const pts: { x: number; y: number; v: number }[] = [];
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const v = this._grid[j * n + i];
                if (v >= 0.995) continue;
                const wx = -half + (i + 0.5) * cell;
                const wz = -half + (j + 0.5) * cell;
                const p = proj.project(wx, 0.2, wz);
                if (p[0] < -40 || p[1] < -40 || p[0] > proj.cam.w + 40 || p[1] > proj.cam.h + 40) continue;
                pts.push({ x: p[0], y: p[1], v });
            }
        }
        // 逐格绘制，已揭开处透明
        const u = proj.unit * cell * 0.78;
        for (const p of pts) {
            g.globalAlpha = 1 - p.v;
            g.fillRect(p.x - u, p.y - u * 0.62, u * 2, u * 1.24);
        }
        g.globalAlpha = 1;
        g.restore();
    }
}
