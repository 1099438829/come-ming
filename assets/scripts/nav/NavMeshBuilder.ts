/**
 * nav/NavMeshBuilder.ts
 * ---------------------------------------------------------------------------
 * 由「可行走栅格」构建多边形导航网格：
 *   1) 按障碍（建筑占地、寨墙、地形边界）栅格化可行走区域；
 *   2) 贪心合并同行同列的可行走格子为最大矩形 → 凸多边形；
 *   3) 依据矩形相邻关系生成共享门（portal）与邻接表。
 * 复杂度低，可在建造/拆毁后增量重建，适合小游戏端。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { NavMesh, NavPoly } from './NavMesh';

/** 障碍盒（世界坐标，轴对齐） */
export interface NavObstacleBox {
    id: string;
    minX: number; maxX: number; minZ: number; maxZ: number;
    enabled: boolean;
}

export interface NavBuildInput {
    /** 世界边长（以原点为中心） */
    worldSize: number;
    cellSize: number;
    /** 可行走半径（圆形边界，超出视为不可走） */
    walkRadius: number;
    obstacles: NavObstacleBox[];
}

export class NavMeshBuilder {
    /**
     * 构建导航网格。
     * @returns 新的 NavMesh 实例
     */
    public static build(input: NavBuildInput): NavMesh {
        const cell = input.cellSize;
        const half = input.worldSize * 0.5;
        const width = Math.max(1, Math.floor(input.worldSize / cell));
        const depth = Math.max(1, Math.floor(input.worldSize / cell));
        const originX = -width * cell * 0.5;
        const originZ = -depth * cell * 0.5;

        /* 1. 栅格化 */
        const walk = new Uint8Array(width * depth);
        const walkR2 = input.walkRadius * input.walkRadius;
        for (let cz = 0; cz < depth; cz++) {
            for (let cx = 0; cx < width; cx++) {
                const wx = originX + (cx + 0.5) * cell;
                const wz = originZ + (cz + 0.5) * cell;
                let ok = (wx * wx + wz * wz) <= walkR2 && Math.abs(wx) <= half && Math.abs(wz) <= half;
                if (ok) {
                    for (const ob of input.obstacles) {
                        if (!ob.enabled) continue;
                        if (wx >= ob.minX && wx <= ob.maxX && wz >= ob.minZ && wz <= ob.maxZ) { ok = false; break; }
                    }
                }
                walk[cz * width + cx] = ok ? 1 : 0;
            }
        }

        /* 2. 贪心合并为最大矩形 */
        const used = new Uint8Array(width * depth);
        const polys: NavPoly[] = [];
        const grid = new Int32Array(width * depth).fill(-1);
        let polyId = 0;

        for (let cz = 0; cz < depth; cz++) {
            for (let cx = 0; cx < width; cx++) {
                const idx = cz * width + cx;
                if (!walk[idx] || used[idx]) continue;
                // 向右扩展
                let w = 1;
                while (cx + w < width && walk[idx + w] && !used[idx + w]) w++;
                // 向下扩展
                let h = 1;
                outer: while (cz + h < depth) {
                    for (let k = 0; k < w; k++) {
                        const id2 = (cz + h) * width + (cx + k);
                        if (!walk[id2] || used[id2]) break outer;
                    }
                    h++;
                }
                // 标记占用
                for (let dz = 0; dz < h; dz++) {
                    for (let dx = 0; dx < w; dx++) {
                        const id2 = (cz + dz) * width + (cx + dx);
                        used[id2] = 1;
                        grid[id2] = polyId;
                    }
                }
                const x0 = originX + cx * cell;
                const z0 = originZ + cz * cell;
                const x1 = originX + (cx + w) * cell;
                const z1 = originZ + (cz + h) * cell;
                polys.push({
                    id: polyId,
                    verts: [new Vec3(x0, 0, z0), new Vec3(x0, 0, z1), new Vec3(x1, 0, z1), new Vec3(x1, 0, z0)],
                    center: new Vec3((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5),
                    neighbors: [],
                    area: (x1 - x0) * (z1 - z0),
                });
                polyId++;
            }
        }

        /* 3. 邻接：同一格子的四邻域若属于不同多边形，则建立共享门 */
        const mesh = new NavMesh();
        mesh.polys = polys;
        mesh.cellSize = cell;
        mesh.originX = originX;
        mesh.originZ = originZ;
        mesh.width = width;
        mesh.depth = depth;
        mesh.grid = grid;
        mesh.version++;

        const linkSet = new Set<string>();
        for (let cz = 0; cz < depth; cz++) {
            for (let cx = 0; cx < width; cx++) {
                const a = grid[cz * width + cx];
                if (a < 0) continue;
                // 右邻
                if (cx + 1 < width) {
                    const b = grid[cz * width + cx + 1];
                    if (b >= 0 && b !== a) this._link(mesh, a, b, linkSet);
                }
                // 下邻
                if (cz + 1 < depth) {
                    const b = grid[(cz + 1) * width + cx];
                    if (b >= 0 && b !== a) this._link(mesh, a, b, linkSet);
                }
            }
        }
        return mesh;
    }

    /** 两个矩形多边形的共享门（求交区间） */
    private static _link(mesh: NavMesh, aId: number, bId: number, seen: Set<string>): void {
        const key = aId < bId ? `${aId}_${bId}` : `${bId}_${aId}`;
        if (seen.has(key)) return;
        seen.add(key);
        const a = mesh.polys[aId];
        const b = mesh.polys[bId];
        if (!a || !b) return;

        const ab = bounds(a), bb = bounds(b);
        // 垂直相邻（共享 x 面）
        let pl: Vec3 | null = null, pr: Vec3 | null = null;
        if (Math.abs(ab.maxX - bb.minX) < 1e-4 || Math.abs(bb.maxX - ab.minX) < 1e-4) {
            const x = Math.abs(ab.maxX - bb.minX) < 1e-4 ? ab.maxX : bb.maxX;
            const z0 = Math.max(ab.minZ, bb.minZ);
            const z1 = Math.min(ab.maxZ, bb.maxZ);
            if (z1 - z0 > 1e-4) { pl = new Vec3(x, 0, z0); pr = new Vec3(x, 0, z1); }
        }
        // 水平相邻（共享 z 面）
        if (!pl && (Math.abs(ab.maxZ - bb.minZ) < 1e-4 || Math.abs(bb.maxZ - ab.minZ) < 1e-4)) {
            const z = Math.abs(ab.maxZ - bb.minZ) < 1e-4 ? ab.maxZ : bb.maxZ;
            const x0 = Math.max(ab.minX, bb.minX);
            const x1 = Math.min(ab.maxX, bb.maxX);
            if (x1 - x0 > 1e-4) { pl = new Vec3(x0, 0, z); pr = new Vec3(x1, 0, z); }
        }
        if (!pl || !pr) return;
        a.neighbors.push({ polyId: bId, portalLeft: pl, portalRight: pr });
        b.neighbors.push({ polyId: aId, portalLeft: pl.clone(), portalRight: pr.clone() });
    }
}

function bounds(p: NavPoly): { minX: number; maxX: number; minZ: number; maxZ: number } {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const v of p.verts) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.z < minZ) minZ = v.z;
        if (v.z > maxZ) maxZ = v.z;
    }
    return { minX, maxX, minZ, maxZ };
}
