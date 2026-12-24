/**
 * preview/gfx/IsoDraw.ts
 * ---------------------------------------------------------------------------
 * 等距绘制基元：方体（三面明暗）、硬山顶、墙体、圆柱、椭圆影、多边形。
 * 所有建筑都由这些基元拼出，形成写实低模观感（率土之滨式城池模型）。
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';
import { Palette, RGB } from './Palette';

export interface DrawCtx {
    g: CanvasRenderingContext2D;
    proj: Projection;
    pal: Palette;
}

/** 画一个轴对齐方体：中心 (x,z)，底面 y0，尺寸 w×d，高 h */
export function box(
    d: DrawCtx, x: number, z: number, w: number, dep: number, h: number,
    color: RGB, y0 = 0, opts?: { roofColor?: RGB; topShade?: number },
): void {
    const { g, proj, pal } = d;
    const hw = w * 0.5;
    const hd = dep * 0.5;
    const sh = pal.faceShades();
    const topShade = opts && opts.topShade !== undefined ? opts.topShade : sh.top;

    // 八个角
    const p000 = proj.project(x - hw, y0, z - hd);
    const p100 = proj.project(x + hw, y0, z - hd);
    const p101 = proj.project(x + hw, y0, z + hd);
    const p001 = proj.project(x - hw, y0, z + hd);
    const p010 = proj.project(x - hw, y0 + h, z - hd);
    const p110 = proj.project(x + hw, y0 + h, z - hd);
    const p111 = proj.project(x + hw, y0 + h, z + hd);
    const p011 = proj.project(x - hw, y0 + h, z + hd);

    // 依据偏航角决定哪两个侧面朝向观众
    const yaw = proj.cam.yaw;
    // 视线方向（世界空间，从相机指向场景）在 xz 平面上的投影
    const vx = Math.sin(yaw);
    const vz = Math.cos(yaw);

    const faces: { pts: [number, number][]; shade: number }[] = [];
    // -z 面（法向 0,0,-1）
    if (vz > 0.0001) faces.push({ pts: [[p000[0], p000[1]], [p100[0], p100[1]], [p110[0], p110[1]], [p010[0], p010[1]]], shade: sh.right });
    // +z 面（法向 0,0,1）
    if (vz < -0.0001) faces.push({ pts: [[p001[0], p001[1]], [p101[0], p101[1]], [p111[0], p111[1]], [p011[0], p011[1]]], shade: sh.left });
    // -x 面
    if (vx > 0.0001) faces.push({ pts: [[p000[0], p000[1]], [p001[0], p001[1]], [p011[0], p011[1]], [p010[0], p010[1]]], shade: sh.left });
    // +x 面
    if (vx < -0.0001) faces.push({ pts: [[p100[0], p100[1]], [p101[0], p101[1]], [p111[0], p111[1]], [p110[0], p110[1]]], shade: sh.right });

    for (const f of faces) {
        poly(g, f.pts, pal.css(color, f.shade));
    }
    poly(g, [[p010[0], p010[1]], [p110[0], p110[1]], [p111[0], p111[1]], [p011[0], p011[1]]],
        pal.css(opts && opts.roofColor ? opts.roofColor : color, topShade));
}

/** 硬山顶（明代灰瓦民居常见的悬山/硬山）：在方体之上加一个人字坡顶 */
export function gableRoof(
    d: DrawCtx, x: number, z: number, w: number, dep: number, y0: number, rise: number,
    color: RGB,
): void {
    const { g, proj, pal } = d;
    const hw = w * 0.5;
    const hd = dep * 0.5;
    const eave = 0.25;
    const ridgeA = proj.project(x, y0 + rise, z - hd - eave);
    const ridgeB = proj.project(x, y0 + rise, z + hd + eave);
    const c1 = proj.project(x - hw - eave, y0, z - hd - eave);
    const c2 = proj.project(x - hw - eave, y0, z + hd + eave);
    const c3 = proj.project(x + hw + eave, y0, z - hd - eave);
    const c4 = proj.project(x + hw + eave, y0, z + hd + eave);
    const sh = pal.faceShades();
    const vx = Math.sin(proj.cam.yaw);
    if (vx >= 0) poly(g, [[c1[0], c1[1]], [c2[0], c2[1]], [ridgeB[0], ridgeB[1]], [ridgeA[0], ridgeA[1]]], pal.css(color, sh.left));
    if (vx <= 0) poly(g, [[c3[0], c3[1]], [c4[0], c4[1]], [ridgeB[0], ridgeB[1]], [ridgeA[0], ridgeA[1]]], pal.css(color, sh.right));
    // 屋脊
    g.strokeStyle = pal.css(color, 1.1);
    g.lineWidth = Math.max(1, proj.unit * 0.06);
    g.beginPath();
    g.moveTo(ridgeA[0], ridgeA[1]);
    g.lineTo(ridgeB[0], ridgeB[1]);
    g.stroke();
}

/** 四坡顶（庑殿/歇山的简化，用于聚义堂、敌台顶） */
export function hipRoof(
    d: DrawCtx, x: number, z: number, w: number, dep: number, y0: number, rise: number, color: RGB,
): void {
    const { g, proj, pal } = d;
    const hw = w * 0.5 + 0.2;
    const hd = dep * 0.5 + 0.2;
    const apex = proj.project(x, y0 + rise, z);
    const c1 = proj.project(x - hw, y0, z - hd);
    const c2 = proj.project(x + hw, y0, z - hd);
    const c3 = proj.project(x + hw, y0, z + hd);
    const c4 = proj.project(x - hw, y0, z + hd);
    const yaw = proj.cam.yaw;
    const vx = Math.sin(yaw);
    const vz = Math.cos(yaw);
    const sh = pal.faceShades();
    if (vz > 0) poly(g, [[c1[0], c1[1]], [c2[0], c2[1]], [apex[0], apex[1]]], pal.css(color, sh.right));
    if (vz < 0) poly(g, [[c4[0], c4[1]], [c3[0], c3[1]], [apex[0], apex[1]]], pal.css(color, sh.left));
    if (vx > 0) poly(g, [[c1[0], c1[1]], [c4[0], c4[1]], [apex[0], apex[1]]], pal.css(color, sh.left * 0.95));
    if (vx < 0) poly(g, [[c2[0], c2[1]], [c3[0], c3[1]], [apex[0], apex[1]]], pal.css(color, sh.right * 0.95));
}

/** 竖直圆柱（水井、粮仓、烟筒、树干） */
export function cylinder(
    d: DrawCtx, x: number, z: number, r: number, h: number, color: RGB, y0 = 0, topColor?: RGB,
): void {
    const { g, proj, pal } = d;
    const seg = 14;
    const ring: [number, number][] = [];
    const ringTop: [number, number][] = [];
    for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        const b = proj.project(px, y0, pz);
        const t = proj.project(px, y0 + h, pz);
        ring.push([b[0], b[1]]);
        ringTop.push([t[0], t[1]]);
    }
    // 侧面：逐条竖条按朝向给不同明暗
    for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2 + Math.PI / seg;
        const nx = Math.cos(a0);
        const nz = Math.sin(a0);
        const yaw = proj.cam.yaw;
        const vx = Math.sin(yaw);
        const vz = Math.cos(yaw);
        // 仅画朝向观众的半边
        if (nx * vx + nz * vz <= -0.02) continue;
        const lit = 0.5 + 0.34 * Math.max(0, nx * 0.7 + nz * -0.7);
        poly(g, [ring[i], ring[i + 1], ringTop[i + 1], ringTop[i]], pal.css(color, lit));
    }
    poly(g, ringTop, pal.css(topColor || color, pal.faceShades().top));
}

/** 椭圆投影阴影 */
export function shadow(d: DrawCtx, x: number, z: number, rw: number, rd: number, alpha = 0.3, y0 = 0): void {
    const { g, proj } = d;
    const c = proj.project(x, y0, z);
    const u = proj.unit;
    g.save();
    g.fillStyle = `rgba(20,14,10,${alpha})`;
    g.beginPath();
    g.ellipse(c[0], c[1], rw * u, rd * u * Math.sin(proj.cam.pitch), 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
}

/** 地面矩形（田垄、校场、壕沟口） */
export function groundRect(
    d: DrawCtx, x: number, z: number, w: number, dep: number, color: RGB, alpha = 1, y0 = 0.02,
): void {
    const { g, proj, pal } = d;
    const hw = w * 0.5;
    const hd = dep * 0.5;
    const a = proj.project(x - hw, y0, z - hd);
    const b = proj.project(x + hw, y0, z - hd);
    const c = proj.project(x + hw, y0, z + hd);
    const e = proj.project(x - hw, y0, z + hd);
    poly(g, [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]], [e[0], e[1]]], pal.css(color, 1, alpha));
}

/** 描边多边形（地块格、选中框） */
export function groundOutline(
    d: DrawCtx, x: number, z: number, w: number, dep: number, stroke: string, width = 1.4, y0 = 0.05,
): void {
    const { g, proj } = d;
    const hw = w * 0.5;
    const hd = dep * 0.5;
    const a = proj.project(x - hw, y0, z - hd);
    const b = proj.project(x + hw, y0, z - hd);
    const c = proj.project(x + hw, y0, z + hd);
    const e = proj.project(x - hw, y0, z + hd);
    g.save();
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.lineTo(c[0], c[1]);
    g.lineTo(e[0], e[1]);
    g.closePath();
    g.stroke();
    g.restore();
}

/** 任意多边形填充 */
export function poly(g: CanvasRenderingContext2D, pts: [number, number][], fill: string): void {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    g.fill();
}

/** 线段（墙垛、旗杆、行军线） */
export function line(
    d: DrawCtx, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number,
    stroke: string, width: number,
): void {
    const { g, proj } = d;
    const a = proj.project(x1, y1, z1);
    const b = proj.project(x2, y2, z2);
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
}
