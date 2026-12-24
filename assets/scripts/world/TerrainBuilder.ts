/**
 * world/TerrainBuilder.ts
 * ---------------------------------------------------------------------------
 * 黄土地形生成器：中心平整（寨院），四周渐起黄土梁峁。
 * 顶点色由低到高过渡，配合 PBR 材质形成苍凉黄土基调。
 * ---------------------------------------------------------------------------
 */
import { Color, Node, Vec3, MeshRenderer } from 'cc';
import { MeshBuilder } from './MeshBuilder';
import { MaterialLibrary } from './MaterialLibrary';
import { MapConfig } from '../data/ConfigTypes';
import { applyMesh } from './ProceduralMeshFactory';
import { Random } from '../core/Random';

export class TerrainBuilder {
    /** 高度函数：供建筑、单位、寻路取地面高度 */
    private static _cfg: MapConfig['world']['terrain'];
    private static _seed = 1628;

    public static init(map: MapConfig): void {
        TerrainBuilder._cfg = map.world.terrain;
        TerrainBuilder._seed = map.world.seed;
    }

    /** 确定性噪声（值噪声，双线性插值） */
    private static _noise(x: number, z: number): number {
        const s = TerrainBuilder._seed;
        const xi = Math.floor(x), zi = Math.floor(z);
        const xf = x - xi, zf = z - zi;
        const h = (a: number, b: number): number => {
            let n = (a * 374761393 + b * 668265263 + s * 1442695041) | 0;
            n = (n ^ (n >> 13)) * 1274126177;
            return ((n ^ (n >> 16)) >>> 0) / 4294967296;
        };
        const u = xf * xf * (3 - 2 * xf);
        const v = zf * zf * (3 - 2 * zf);
        const n00 = h(xi, zi), n10 = h(xi + 1, zi), n01 = h(xi, zi + 1), n11 = h(xi + 1, zi + 1);
        return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
    }

    /** 采样地形高度（寨内为 0，寨外渐起） */
    public static heightAt(x: number, z: number): number {
        const cfg = TerrainBuilder._cfg;
        if (!cfg) return 0;
        const r = Math.sqrt(x * x + z * z);
        const flat = cfg.flatRadius;
        if (r <= flat) return 0;
        const t = Math.min(1, (r - flat) / 26);
        const ramp = t * t * (3 - 2 * t);
        const n = TerrainBuilder._noise(x * cfg.noiseScale, z * cfg.noiseScale);
        const n2 = TerrainBuilder._noise(x * cfg.noiseScale * 2.7, z * cfg.noiseScale * 2.7);
        return ramp * cfg.outerHillHeight * (0.55 + n * 0.6 + n2 * 0.25);
    }

    /** 生成地形节点（分块，便于按距离剔除） */
    public static build(map: MapConfig, chunkSize: number): Node {
        TerrainBuilder.init(map);
        const root = new Node('Terrain');
        root.layer = 1 << 30;
        const size = map.world.size;
        const half = size * 0.5;
        const step = 3;                     // 每 3m 一个网格顶点（低模）
        const chunks = Math.max(1, Math.round(size / chunkSize));

        for (let cz = 0; cz < chunks; cz++) {
            for (let cx = 0; cx < chunks; cx++) {
                const ox = -half + cx * chunkSize;
                const oz = -half + cz * chunkSize;
                const b = new MeshBuilder();
                const cells = Math.max(1, Math.round(chunkSize / step));
                for (let i = 0; i < cells; i++) {
                    for (let j = 0; j < cells; j++) {
                        const x0 = ox + i * step, x1 = ox + (i + 1) * step;
                        const z0 = oz + j * step, z1 = oz + (j + 1) * step;
                        const y00 = TerrainBuilder.heightAt(x0, z0);
                        const y10 = TerrainBuilder.heightAt(x1, z0);
                        const y11 = TerrainBuilder.heightAt(x1, z1);
                        const y01 = TerrainBuilder.heightAt(x0, z1);
                        b.addQuad(
                            new Vec3(x0, y00, z0), new Vec3(x0, y01, z1),
                            new Vec3(x1, y11, z1), new Vec3(x1, y10, z0),
                            0.4,
                        );
                    }
                }
                if (b.isEmpty()) continue;
                const mesh = b.buildMesh(`terrain_${cx}_${cz}`);
                const n = new Node(`chunk_${cx}_${cz}`);
                n.layer = 1 << 30;
                n.parent = root;
                const mr: MeshRenderer = applyMesh(n, mesh, 'loess');
                void mr;
            }
        }
        return root;
    }

    /** 寨内夯土场地（把寨院地面做得更平整、颜色更实） */
    public static buildCampGround(map: MapConfig): Node {
        const b = new MeshBuilder();
        const r = map.camp.wallRadius + 1.5;
        const seg = 28;
        for (let i = 0; i < seg; i++) {
            const a0 = (i / seg) * Math.PI * 2;
            const a1 = ((i + 1) / seg) * Math.PI * 2;
            b.addTri(
                new Vec3(0, 0.02, 0),
                new Vec3(Math.cos(a1) * r, 0.02, Math.sin(a1) * r),
                new Vec3(Math.cos(a0) * r, 0.02, Math.sin(a0) * r),
                0.5,
            );
        }
        const node = new Node('CampGround');
        node.layer = 1 << 30;
        applyMesh(node, b.buildMesh('camp_ground'), 'loessLight');
        return node;
    }

    /** 寨外道路（通向四个出兵点） */
    public static buildRoads(map: MapConfig): Node {
        const root = new Node('Roads');
        root.layer = 1 << 30;
        const cfg = map.camp;
        for (const sp of cfg.spawnPoints) {
            const b = new MeshBuilder();
            const from = new Vec3(cfg.gatePos[0], 0.03, cfg.gatePos[2]);
            const to = new Vec3(sp.pos[0], 0.03, sp.pos[2]);
            const dir = new Vec3(to.x - from.x, 0, to.z - from.z);
            const len = dir.length();
            Vec3.normalize(dir, dir);
            const side = new Vec3(-dir.z, 0, dir.x);
            const w = 1.8;
            const p0 = new Vec3(from.x + side.x * w, 0.03, from.z + side.z * w);
            const p1 = new Vec3(from.x - side.x * w, 0.03, from.z - side.z * w);
            const p2 = new Vec3(to.x - side.x * w, TerrainBuilder.heightAt(to.x, to.z) + 0.04, to.z - side.z * w);
            const p3 = new Vec3(to.x + side.x * w, TerrainBuilder.heightAt(to.x, to.z) + 0.04, to.z + side.z * w);
            void len;
            b.addQuad(p0, p3, p2, p1, 0.3);
            const n = new Node(`road_${sp.id}`);
            n.layer = 1 << 30;
            n.parent = root;
            applyMesh(n, b.buildMesh('road'), 'loessDark');
        }
        return root;
    }

    /** 散布碎石与枯草（低模装饰，合并为一个网格） */
    public static buildScatter(map: MapConfig, count = 60): Node {
        const rng = new Random(map.world.seed ^ 0x5f3a);
        const stone = new MeshBuilder();
        const shrub = new MeshBuilder();
        const r0 = map.camp.wallRadius + 2.5;
        const r1 = map.world.size * 0.46;
        for (let i = 0; i < count; i++) {
            const a = rng.next() * Math.PI * 2;
            const rr = r0 + (r1 - r0) * Math.sqrt(rng.next());
            const x = Math.cos(a) * rr;
            const z = Math.sin(a) * rr;
            const y = TerrainBuilder.heightAt(x, z);
            if (rng.chance(0.55)) {
                const s = rng.range(0.5, 1.6);
                stone.addBox(x, y + s * 0.3, z, s * 1.3, s * 0.7, s, { rotY: rng.range(0, 360), taper: 0.78 });
            } else {
                const s = rng.range(0.6, 1.3);
                shrub.addBox(x, y + s * 0.3, z, s, s * 0.8, s, { rotY: rng.range(0, 360) });
                shrub.addBox(x + 0.3, y + s * 0.2, z + 0.2, s * 0.7, s * 0.5, s * 0.7, { rotY: rng.range(0, 360) });
            }
        }
        const root = new Node('Scatter');
        root.layer = 1 << 30;
        const sn = new Node('stones'); sn.layer = 1 << 30; sn.parent = root;
        applyMesh(sn, stone.buildMesh('scatter_stone'), 'stone');
        const bn = new Node('shrubs'); bn.layer = 1 << 30; bn.parent = root;
        applyMesh(bn, shrub.buildMesh('scatter_shrub'), 'crop');
        void MaterialLibrary;
        return root;
    }

    /** 地面射线求交（点击拾取用）：与 y=0 平面求交后再用高度函数修正 */
    public static raycastGround(origin: Vec3, dir: Vec3): Vec3 | null {
        if (Math.abs(dir.y) < 1e-6) return null;
        let t = -origin.y / dir.y;
        if (t < 0) return null;
        let hit = new Vec3(origin.x + dir.x * t, 0, origin.z + dir.z * t);
        // 两次迭代逼近真实地形高度
        for (let i = 0; i < 3; i++) {
            const h = TerrainBuilder.heightAt(hit.x, hit.z);
            t = (h - origin.y) / dir.y;
            hit = new Vec3(origin.x + dir.x * t, h, origin.z + dir.z * t);
        }
        return hit;
    }

    /** 颜色工具：线性插值黄土色（昼夜用） */
    public static lerpColor(a: [number, number, number], b: [number, number, number], t: number): Color {
        return new Color(
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t),
            255,
        );
    }
}
