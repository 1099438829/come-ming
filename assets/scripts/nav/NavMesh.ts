/**
 * nav/NavMesh.ts
 * ---------------------------------------------------------------------------
 * 运行时导航网格（NavMesh）数据结构与寻路。
 *
 * 说明：Cocos Creator 3.8 运行时未内置 NavMesh 接口，因此本工程自行实现了一套
 * 完整的「多边形导航网格」：可行走区被合并为若干凸多边形，相邻多边形之间共享
 * 门（portal），寻路时先在多边形图上跑 A*，再用 funnel（拉绳）算法在门序列中
 * 求出最短平滑路径。NPC 与战斗单位均通过 NavMeshAgent 使用它寻路。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';

/** 凸多边形（当前实现为轴对齐矩形，结构上支持任意凸多边形） */
export interface NavPoly {
    id: number;
    /** 世界坐标顶点，逆时针 */
    verts: Vec3[];
    /** 质心 */
    center: Vec3;
    /** 邻接：邻居多边形 id 与共享门（portal）两端点 */
    neighbors: { polyId: number; portalLeft: Vec3; portalRight: Vec3 }[];
    /** 面积，用于 A* 代价微调 */
    area: number;
}

export interface NavPathPoint { pos: Vec3 }

const EPS = 1e-5;

export class NavMesh {
    public polys: NavPoly[] = [];
    public cellSize = 1.6;
    public originX = 0;
    public originZ = 0;
    public width = 0;   // 列数
    public depth = 0;   // 行数
    /** 每个格子所属多边形 id（-1 不可走） */
    public grid: Int32Array = new Int32Array(0);
    public version = 0;

    /** 世界坐标 → 格子索引 */
    public worldToCell(x: number, z: number): { cx: number; cz: number; index: number } {
        const cx = Math.floor((x - this.originX) / this.cellSize);
        const cz = Math.floor((z - this.originZ) / this.cellSize);
        if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return { cx, cz, index: -1 };
        return { cx, cz, index: cz * this.width + cx };
    }

    /** 格子中心世界坐标 */
    public cellCenter(cx: number, cz: number, out: Vec3): Vec3 {
        out.set(
            this.originX + (cx + 0.5) * this.cellSize,
            0,
            this.originZ + (cz + 0.5) * this.cellSize,
        );
        return out;
    }

    /** 该点是否落在可行走多边形内 */
    public isWalkable(x: number, z: number): boolean {
        const c = this.worldToCell(x, z);
        if (c.index < 0) return false;
        return this.grid[c.index] >= 0;
    }

    /** 某点所属多边形 id（不可走返回 -1） */
    public polyAt(x: number, z: number): number {
        const c = this.worldToCell(x, z);
        if (c.index < 0) return -1;
        return this.grid[c.index];
    }

    /** 找最近的可行走点（同心环搜索） */
    public nearestWalkable(x: number, z: number, maxRing = 8): Vec3 | null {
        if (this.isWalkable(x, z)) return new Vec3(x, 0, z);
        const c = this.worldToCell(x, z);
        const cx0 = Math.min(Math.max(c.cx, 0), this.width - 1);
        const cz0 = Math.min(Math.max(c.cz, 0), this.depth - 1);
        for (let r = 1; r <= maxRing; r++) {
            for (let dz = -r; dz <= r; dz++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                    const cx = cx0 + dx, cz = cz0 + dz;
                    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) continue;
                    if (this.grid[cz * this.width + cx] >= 0) return this.cellCenter(cx, cz, new Vec3());
                }
            }
        }
        return null;
    }

    /** 在指定半径内随机取一个可行走点 */
    public randomPointNear(x: number, z: number, radius: number, rand: () => number): Vec3 | null {
        for (let i = 0; i < 12; i++) {
            const a = rand() * Math.PI * 2;
            const r = Math.sqrt(rand()) * radius;
            const px = x + Math.cos(a) * r;
            const pz = z + Math.sin(a) * r;
            if (this.isWalkable(px, pz)) return new Vec3(px, 0, pz);
        }
        return this.nearestWalkable(x, z, 4);
    }

    /**
     * 寻路：A*（多边形图）+ funnel（拉绳）。
     * @returns 路径点数组（含终点），失败返回 null
     */
    public findPath(from: Vec3, to: Vec3): Vec3[] | null {
        const start = this.nearestWalkable(from.x, from.z, 6);
        const end = this.nearestWalkable(to.x, to.z, 6);
        if (!start || !end) return null;
        const sp = this.polyAt(start.x, start.z);
        const ep = this.polyAt(end.x, end.z);
        if (sp < 0 || ep < 0) return null;
        if (sp === ep) return [start.clone(), end.clone()];

        const polyPath = this._astar(sp, ep, end);
        if (!polyPath) return null;
        return this._funnel(start, end, polyPath);
    }

    /** 多边形图上的 A* */
    private _astar(startPoly: number, endPoly: number, endPos: Vec3): number[] | null {
        const n = this.polys.length;
        const gScore = new Float64Array(n).fill(Infinity);
        const fScore = new Float64Array(n).fill(Infinity);
        const cameFrom = new Int32Array(n).fill(-1);
        const closed = new Uint8Array(n);
        const open: number[] = [startPoly];
        gScore[startPoly] = 0;
        fScore[startPoly] = this._heur(startPoly, endPoly, endPos);

        let guard = 0;
        while (open.length > 0 && guard++ < 20000) {
            // 取 f 最小
            let bi = 0;
            for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
            const cur = open.splice(bi, 1)[0];
            if (cur === endPoly) {
                const path: number[] = [cur];
                let p = cameFrom[cur];
                while (p >= 0) { path.push(p); p = cameFrom[p]; }
                path.reverse();
                return path;
            }
            closed[cur] = 1;
            const poly = this.polys[cur];
            for (const nb of poly.neighbors) {
                const nid = nb.polyId;
                if (closed[nid]) continue;
                const portalMid = midPoint(nb.portalLeft, nb.portalRight);
                const d = Vec3.distance(this.polys[cur].center, portalMid) + Vec3.distance(portalMid, this.polys[nid].center);
                const tentative = gScore[cur] + d;
                if (tentative < gScore[nid]) {
                    cameFrom[nid] = cur;
                    gScore[nid] = tentative;
                    fScore[nid] = tentative + this._heur(nid, endPoly, endPos);
                    if (open.indexOf(nid) < 0) open.push(nid);
                }
            }
        }
        return null;
    }

    private _heur(polyId: number, endPoly: number, endPos: Vec3): number {
        return Vec3.distance(this.polys[polyId].center, endPos);
    }

    /**
     * Simple Stupid Funnel Algorithm（拉绳算法）：
     * 在相邻多边形的门序列中求出从起点到终点的最短路径。
     */
    private _funnel(start: Vec3, end: Vec3, polyPath: number[]): Vec3[] {
        const portals: { left: Vec3; right: Vec3 }[] = [];
        portals.push({ left: start.clone(), right: start.clone() });
        for (let i = 0; i < polyPath.length - 1; i++) {
            const a = this.polys[polyPath[i]];
            const b = polyPath[i + 1];
            const link = a.neighbors.find((nb) => nb.polyId === b);
            if (!link) continue;
            // 保证门的左右相对行进方向一致
            portals.push(orderPortal(link.portalLeft, link.portalRight, a.center, this.polys[b].center));
        }
        portals.push({ left: end.clone(), right: end.clone() });

        const out: Vec3[] = [start.clone()];
        let apex = start.clone();
        let left = portals[0].left.clone();
        let right = portals[0].right.clone();
        let apexIndex = 0, leftIndex = 0, rightIndex = 0;

        for (let i = 1; i < portals.length; i++) {
            const pLeft = portals[i].left;
            const pRight = portals[i].right;

            // 更新右边界
            if (triArea2(apex, right, pRight) <= 0) {
                if (veq(apex, right) || triArea2(apex, left, pRight) > 0) {
                    right = pRight.clone();
                    rightIndex = i;
                } else {
                    // 右边界越过左边界 → 左顶点成为新路径点
                    out.push(left.clone());
                    apex = left.clone();
                    apexIndex = leftIndex;
                    left = apex.clone(); right = apex.clone();
                    leftIndex = apexIndex; rightIndex = apexIndex;
                    i = apexIndex;
                    continue;
                }
            }
            // 更新左边界
            if (triArea2(apex, left, pLeft) >= 0) {
                if (veq(apex, left) || triArea2(apex, right, pLeft) < 0) {
                    left = pLeft.clone();
                    leftIndex = i;
                } else {
                    out.push(right.clone());
                    apex = right.clone();
                    apexIndex = rightIndex;
                    left = apex.clone(); right = apex.clone();
                    leftIndex = apexIndex; rightIndex = apexIndex;
                    i = apexIndex;
                    continue;
                }
            }
        }
        out.push(end.clone());
        return simplify(out);
    }
}

/* ---------------------------------------------------------------- 工具 */

function midPoint(a: Vec3, b: Vec3): Vec3 {
    return new Vec3((a.x + b.x) * 0.5, 0, (a.z + b.z) * 0.5);
}

/** 二维叉积（y 轴朝上，只看 x/z） */
function triArea2(a: Vec3, b: Vec3, c: Vec3): number {
    return (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
}

function veq(a: Vec3, b: Vec3): boolean {
    return Math.abs(a.x - b.x) < EPS && Math.abs(a.z - b.z) < EPS;
}

/** 依据行进方向统一门的左右端点 */
function orderPortal(p1: Vec3, p2: Vec3, from: Vec3, to: Vec3): { left: Vec3; right: Vec3 } {
    const dir = new Vec3(to.x - from.x, 0, to.z - from.z);
    const side = new Vec3(-(p2.z - p1.z), 0, p2.x - p1.x);
    const dot = dir.x * side.x + dir.z * side.z;
    return dot >= 0 ? { left: p1.clone(), right: p2.clone() } : { left: p2.clone(), right: p1.clone() };
}

/** 去掉重复点 */
function simplify(pts: Vec3[]): Vec3[] {
    const out: Vec3[] = [];
    for (const p of pts) {
        if (out.length === 0 || !veq(out[out.length - 1], p)) out.push(p);
    }
    return out;
}
