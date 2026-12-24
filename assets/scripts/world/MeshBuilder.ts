/**
 * world/MeshBuilder.ts
 * ---------------------------------------------------------------------------
 * 程序化网格构建器：把盒体、棱柱、圆柱、斜面等基本形体拼成一个 Mesh。
 * 每栋建筑只产生极少的 draw call（同材质合并），适配移动端与小游戏包体。
 * ---------------------------------------------------------------------------
 */
import { Vec3, Quat, utils, primitives, Mesh } from 'cc';

export interface BoxOpts {
    /** 绕 Y 轴旋转（度） */
    rotY?: number;
    /** 绕 X 轴旋转（度），用于屋面斜坡 */
    rotX?: number;
    /** 绕 Z 轴旋转（度） */
    rotZ?: number;
    /** 收分：顶部相对底部的缩放（夯土墙的收分） */
    taper?: number;
}

export class MeshBuilder {
    private _pos: number[] = [];
    private _nrm: number[] = [];
    private _uv: number[] = [];
    private _idx: number[] = [];

    public get vertexCount(): number { return this._pos.length / 3; }
    public get triangleCount(): number { return this._idx.length / 3; }
    public isEmpty(): boolean { return this._idx.length === 0; }

    /** 追加一个三角形（自动算法线） */
    public addTri(a: Vec3, b: Vec3, c: Vec3, uvScale = 1): void {
        const n = normalOf(a, b, c);
        const base = this.vertexCount;
        this._pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        for (let i = 0; i < 3; i++) this._nrm.push(n.x, n.y, n.z);
        this._uv.push(0, 0, uvScale, 0, 0, uvScale);
        this._idx.push(base, base + 1, base + 2);
    }

    /** 追加一个四边形（逆时针） */
    public addQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvScale = 1): void {
        const n = normalOf(a, b, c);
        const base = this.vertexCount;
        this._pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
        for (let i = 0; i < 4; i++) this._nrm.push(n.x, n.y, n.z);
        this._uv.push(0, 0, uvScale, 0, uvScale, uvScale, 0, uvScale);
        this._idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    /** 中心在 cx,cy,cz 的盒体 */
    public addBox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, opts?: BoxOpts): void {
        const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
        const taper = opts && opts.taper !== undefined ? opts.taper : 1;
        const q = quatFrom(opts);
        const c = new Vec3(cx, cy, cz);
        const p = (x: number, y: number, z: number): Vec3 => {
            const v = new Vec3(x, y, z);
            if (taper !== 1 && y > 0) { v.x *= taper; v.z *= taper; }
            if (q) Vec3.transformQuat(v, v, q);
            v.add(c);
            return v;
        };
        // 8 顶点
        const v000 = p(-hx, -hy, -hz), v100 = p(hx, -hy, -hz), v110 = p(hx, hy, -hz), v010 = p(-hx, hy, -hz);
        const v001 = p(-hx, -hy, hz), v101 = p(hx, -hy, hz), v111 = p(hx, hy, hz), v011 = p(-hx, hy, hz);
        // 6 面（外侧逆时针）
        this.addQuad(v001, v101, v111, v011); // 前 +z
        this.addQuad(v100, v000, v010, v110); // 后 -z
        this.addQuad(v101, v100, v110, v111); // 右 +x
        this.addQuad(v000, v001, v011, v010); // 左 -x
        this.addQuad(v011, v111, v110, v010); // 上 +y
        this.addQuad(v000, v100, v101, v001); // 下 -y
    }

    /** 圆台/圆柱（明代柱、烟囱、粮囤、盔顶） */
    public addCylinder(cx: number, cy: number, cz: number, rBottom: number, rTop: number, height: number, segments = 8, opts?: BoxOpts): void {
        const q = quatFrom(opts);
        const c = new Vec3(cx, cy, cz);
        const p = (x: number, y: number, z: number): Vec3 => {
            const v = new Vec3(x, y, z);
            if (q) Vec3.transformQuat(v, v, q);
            v.add(c);
            return v;
        };
        const hy = height * 0.5;
        for (let i = 0; i < segments; i++) {
            const a0 = (i / segments) * Math.PI * 2;
            const a1 = ((i + 1) / segments) * Math.PI * 2;
            const b0 = p(Math.cos(a0) * rBottom, -hy, Math.sin(a0) * rBottom);
            const b1 = p(Math.cos(a1) * rBottom, -hy, Math.sin(a1) * rBottom);
            const t0 = p(Math.cos(a0) * rTop, hy, Math.sin(a0) * rTop);
            const t1 = p(Math.cos(a1) * rTop, hy, Math.sin(a1) * rTop);
            this.addQuad(b1, b0, t0, t1);
        }
        if (rTop > 1e-4) {
            const ctr = p(0, hy, 0);
            for (let i = 0; i < segments; i++) {
                const a0 = (i / segments) * Math.PI * 2;
                const a1 = ((i + 1) / segments) * Math.PI * 2;
                this.addTri(ctr, p(Math.cos(a1) * rTop, hy, Math.sin(a1) * rTop), p(Math.cos(a0) * rTop, hy, Math.sin(a0) * rTop));
            }
        }
        if (rBottom > 1e-4) {
            const ctr = p(0, -hy, 0);
            for (let i = 0; i < segments; i++) {
                const a0 = (i / segments) * Math.PI * 2;
                const a1 = ((i + 1) / segments) * Math.PI * 2;
                this.addTri(ctr, p(Math.cos(a0) * rBottom, -hy, Math.sin(a0) * rBottom), p(Math.cos(a1) * rBottom, -hy, Math.sin(a1) * rBottom));
            }
        }
    }

    /** 双坡屋顶（硬山顶）：两片斜坡 + 两端山墙三角 */
    public addGableRoof(cx: number, cy: number, cz: number, width: number, length: number, height: number, overhang = 0.35): void {
        const hw = width * 0.5 + overhang;
        const hl = length * 0.5 + overhang;
        const ridgeH = height;
        // 南坡
        this.addQuad(
            new Vec3(cx - hw, cy, cz + hl), new Vec3(cx + hw, cy, cz + hl),
            new Vec3(cx + hw, cy + ridgeH, cz), new Vec3(cx - hw, cy + ridgeH, cz),
        );
        // 北坡
        this.addQuad(
            new Vec3(cx + hw, cy, cz - hl), new Vec3(cx - hw, cy, cz - hl),
            new Vec3(cx - hw, cy + ridgeH, cz), new Vec3(cx + hw, cy + ridgeH, cz),
        );
        // 两端山墙（夯土/木板）
        this.addTri(new Vec3(cx + hw, cy, cz + hl), new Vec3(cx + hw, cy, cz - hl), new Vec3(cx + hw, cy + ridgeH, cz));
        this.addTri(new Vec3(cx - hw, cy, cz - hl), new Vec3(cx - hw, cy, cz + hl), new Vec3(cx - hw, cy + ridgeH, cz));
        // 檐口厚度（让屋顶有体积）
        this.addBox(cx, cy - 0.06, cz + hl, hw * 2, 0.12, 0.18);
        this.addBox(cx, cy - 0.06, cz - hl, hw * 2, 0.12, 0.18);
        // 正脊
        this.addBox(cx, cy + ridgeH + 0.08, cz, hw * 2, 0.2, 0.26);
    }

    /** 攒尖顶（哨楼、井亭） */
    public addPyramidRoof(cx: number, cy: number, cz: number, size: number, height: number): void {
        const h = size * 0.5;
        const apex = new Vec3(cx, cy + height, cz);
        this.addQuad(new Vec3(cx - h, cy, cz + h), new Vec3(cx + h, cy, cz + h), apex, apex);
        this.addQuad(new Vec3(cx + h, cy, cz + h), new Vec3(cx + h, cy, cz - h), apex, apex);
        this.addQuad(new Vec3(cx + h, cy, cz - h), new Vec3(cx - h, cy, cz - h), apex, apex);
        this.addQuad(new Vec3(cx - h, cy, cz - h), new Vec3(cx - h, cy, cz + h), apex, apex);
    }

    /** 追加任意 primitives 几何（复用引擎基元） */
    public addGeometry(geo: primitives.IGeometry, offset: Vec3, scale = 1, rotY = 0): void {
        const pos = geo.positions;
        const nrm = geo.normals;
        const idx = geo.indices;
        if (!idx) return;
        const base = this.vertexCount;
        const q = new Quat();
        if (rotY) Quat.fromEuler(q, 0, rotY, 0);
        const v = new Vec3();
        const n = new Vec3();
        for (let i = 0; i < pos.length; i += 3) {
            v.set(pos[i] * scale, pos[i + 1] * scale, pos[i + 2] * scale);
            if (rotY) Vec3.transformQuat(v, v, q);
            v.add(offset);
            this._pos.push(v.x, v.y, v.z);
            if (nrm) {
                n.set(nrm[i], nrm[i + 1], nrm[i + 2]);
                if (rotY) Vec3.transformQuat(n, n, q);
                this._nrm.push(n.x, n.y, n.z);
            } else this._nrm.push(0, 1, 0);
            this._uv.push(pos[i] * 0.3, pos[i + 2] * 0.3);
        }
        for (let i = 0; i < idx.length; i++) this._idx.push(base + idx[i]);
    }

    /** 构建引擎几何 */
    public build(): primitives.IGeometry {
        return {
            positions: this._pos,
            normals: this._nrm,
            uvs: this._uv,
            indices: this._idx,
            minPos: new Vec3(0, 0, 0),
            maxPos: new Vec3(0, 0, 0),
            boundingRadius: 0,
        };
    }

    /** 直接生成 Mesh */
    public buildMesh(name = 'proc-mesh'): Mesh {
        const m = utils.MeshUtils.createMesh(this.build());
        m.name = name;
        return m;
    }

    public reset(): void {
        this._pos.length = 0; this._nrm.length = 0; this._uv.length = 0; this._idx.length = 0;
    }
}

function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
    const ab = new Vec3(b.x - a.x, b.y - a.y, b.z - a.z);
    const ac = new Vec3(c.x - a.x, c.y - a.y, c.z - a.z);
    const n = new Vec3();
    Vec3.cross(n, ab, ac);
    Vec3.normalize(n, n);
    if (!isFinite(n.x) || !isFinite(n.y) || !isFinite(n.z)) n.set(0, 1, 0);
    return n;
}

function quatFrom(opts?: BoxOpts): Quat | null {
    if (!opts) return null;
    if (!opts.rotY && !opts.rotX && !opts.rotZ) return null;
    const q = new Quat();
    Quat.fromEuler(q, opts.rotX || 0, opts.rotY || 0, opts.rotZ || 0);
    return q;
}
