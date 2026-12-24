/**
 * preview/gfx/Projection.ts
 * ---------------------------------------------------------------------------
 * 斜俯视投影（率土之滨式 45° 俯角大地图）。
 * 世界坐标：x 向东、z 向南、y 向上，单位＝米。
 * 相机支持：偏航旋转、俯仰角、缩放、平移（拖动地图）。
 * 同时负责深度排序键与屏幕↔世界反解，供拾取使用。
 * ---------------------------------------------------------------------------
 */

export interface Camera2D {
    /** 注视点（世界坐标） */
    tx: number; tz: number;
    /** 偏航角（弧度），0 表示从正南向北看 */
    yaw: number;
    /** 俯仰角（弧度），越大越接近俯视 */
    pitch: number;
    /** 缩放：1 米对应多少像素 */
    scale: number;
    /** 画布像素尺寸 */
    w: number; h: number;
}

export class Projection {
    public cam: Camera2D = { tx: 0, tz: 0, yaw: 0, pitch: 0.92, scale: 18, w: 390, h: 600 };

    public resize(w: number, h: number): void { this.cam.w = w; this.cam.h = h; }

    /** 世界 → 屏幕。返回 [sx, sy, depth]，depth 越大越靠前（后画）。 */
    public project(x: number, y: number, z: number): [number, number, number] {
        const c = this.cam;
        const cos = Math.cos(c.yaw);
        const sin = Math.sin(c.yaw);
        const dx = x - c.tx;
        const dz = z - c.tz;
        // 绕 y 轴偏航
        const rx = dx * cos - dz * sin;
        const rz = dx * sin + dz * cos;
        const sp = Math.sin(c.pitch);
        const cp = Math.cos(c.pitch);
        const sx = c.w * 0.5 + rx * c.scale;
        const sy = c.h * 0.5 + (rz * sp - y * cp) * c.scale;
        return [sx, sy, rz];
    }

    /** 屏幕 → 地面（y=0）世界坐标 */
    public unproject(sx: number, sy: number): [number, number] {
        const c = this.cam;
        const sp = Math.sin(c.pitch);
        const rx = (sx - c.w * 0.5) / c.scale;
        const rz = ((sy - c.h * 0.5) / c.scale) / Math.max(0.05, sp);
        const cos = Math.cos(c.yaw);
        const sin = Math.sin(c.yaw);
        const dx = rx * cos + rz * sin;
        const dz = -rx * sin + rz * cos;
        return [dx + c.tx, dz + c.tz];
    }

    /** 屏幕上拖动的像素位移 → 地面位移（用于拖动地图） */
    public panByPixels(dx: number, dy: number): void {
        const c = this.cam;
        const sp = Math.sin(c.pitch);
        const rx = -dx / c.scale;
        const rz = -dy / c.scale / Math.max(0.05, sp);
        const cos = Math.cos(c.yaw);
        const sin = Math.sin(c.yaw);
        c.tx += rx * cos + rz * sin;
        c.tz += -rx * sin + rz * cos;
        this.clampCenter();
    }

    public clampCenter(worldSize = 96): void {
        const c = this.cam;
        const lim = worldSize * 0.5;
        c.tx = Math.max(-lim, Math.min(lim, c.tx));
        c.tz = Math.max(-lim, Math.min(lim, c.tz));
    }

    public zoomBy(factor: number, min = 6, max = 70): void {
        this.cam.scale = Math.max(min, Math.min(max, this.cam.scale * factor));
    }

    public rotateBy(rad: number): void { this.cam.yaw += rad; }

    /** 世界半径在屏幕上的像素长度 */
    public get unit(): number { return this.cam.scale; }

    /** 当前可视世界半径（用于视距裁剪与 LOD） */
    public visibleWorldRadius(): number {
        const c = this.cam;
        return Math.max(c.w, c.h) / c.scale * 0.6;
    }

    /** 缩放层级（率土之滨式三级：寨内 / 寨周 / 十里） */
    public level(): 0 | 1 | 2 {
        const s = this.cam.scale;
        if (s >= 26) return 0;   // 近：看得清每栋建筑与每个人
        if (s >= 13) return 1;   // 中：全寨
        return 2;                // 远：周边地形与来敌方向
    }

    public levelName(): string {
        return ['寨内', '寨周', '十里'][this.level()];
    }
}

/** 简易确定性值噪声（与地形生成配套，无需外部依赖） */
export function makeNoise(seed: number): (x: number, z: number) => number {
    const perm = new Uint8Array(512);
    let s = (seed | 0) || 1628;
    const rnd = (): number => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

    const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
    const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
    const grad = (h: number, x: number, y: number): number => {
        switch (h & 3) {
            case 0: return x + y; case 1: return -x + y; case 2: return x - y; default: return -x - y;
        }
    };
    return (x: number, z: number): number => {
        const X = Math.floor(x) & 255;
        const Z = Math.floor(z) & 255;
        const xf = x - Math.floor(x);
        const zf = z - Math.floor(z);
        const u = fade(xf);
        const v = fade(zf);
        const aa = perm[perm[X] + Z];
        const ab = perm[perm[X] + Z + 1];
        const ba = perm[perm[X + 1] + Z];
        const bb = perm[perm[X + 1] + Z + 1];
        const x1 = lerp(grad(aa, xf, zf), grad(ba, xf - 1, zf), u);
        const x2 = lerp(grad(ab, xf, zf - 1), grad(bb, xf - 1, zf - 1), u);
        return lerp(x1, x2, v) * 0.5;
    };
}

/** 分形叠加噪声 */
export function fbm(noise: (x: number, z: number) => number, x: number, z: number, oct = 4): number {
    let v = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < oct; i++) {
        v += noise(x * freq, z * freq) * amp;
        norm += amp;
        amp *= 0.5;
        freq *= 2;
    }
    return v / norm;
}
