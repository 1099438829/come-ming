/**
 * world/WorldManager.ts
 * ---------------------------------------------------------------------------
 * 世界管理器：装配 3D 场景（地形、寨墙、建筑、装饰、光照、相机），
 * 并负责建筑状态 → 视图的同步、导航障碍登记、分块加载与画质档位。
 * ---------------------------------------------------------------------------
 */
import { Camera, Color, DirectionalLight, Node, Vec3, director, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { MapConfig, QualityLevelDef } from '../data/ConfigTypes';
import { MaterialLibrary } from './MaterialLibrary';
import { ModelFactory, newWorldNode } from './ModelFactory';
import { TerrainBuilder } from './TerrainBuilder';
import { CampLayout } from './CampLayout';
import { BuildingView } from './BuildingView';
import { ProceduralMeshFactory, applyMesh, makeRingMarker } from './ProceduralMeshFactory';
import { MeshBuilder } from './MeshBuilder';
import { ChunkLoader } from './ChunkLoader';
import { CameraRig } from './CameraRig';
import { DayNightSky } from './DayNightSky';
import { NavMeshObstacle } from '../nav/NavMeshObstacle';
import { BuildingInstanceState } from '../core/GameState';
import { Logger } from '../core/Logger';

export type SelectionTarget =
    | { kind: 'building'; uid: string; defId: string; slotId: string; pos: Vec3 }
    | { kind: 'npc'; uid: string; name: string; pos: Vec3 }
    | { kind: 'ground'; pos: Vec3 }
    | null;

export class WorldManager {
    private _ctx = GameContext.I;
    public worldRoot: Node | null = null;
    public mainCamera: Camera | null = null;
    public sun: DirectionalLight | null = null;
    public rig: CameraRig | null = null;
    public layout = new CampLayout();
    public chunks = new ChunkLoader();
    public sky = new DayNightSky();

    /** 角色/单位的挂点 */
    public actorRoot: Node | null = null;
    public effectRoot: Node | null = null;

    private _terrain: Node | null = null;
    private _buildingRoot: Node | null = null;
    private _wallRoot: Node | null = null;
    private _propRoot: Node | null = null;
    private _views = new Map<string, BuildingView>();
    private _quality: QualityLevelDef;
    private _selected: SelectionTarget = null;
    private _selectRing: Node | null = null;
    private _wallLevelBuilt = -1;

    public constructor() {
        this._quality = this._ctx.cfg.balance.performance.qualityLevels[1];
    }

    public get quality(): QualityLevelDef { return this._quality; }
    public get selected(): SelectionTarget { return this._selected; }

    /* -------------------------------------------------------- 初始化 */

    /** 由 GameBootstrap 调用，构建整个世界 */
    public build(worldRoot: Node, mainCamera: Camera): void {
        const ctx = this._ctx;
        const map = ctx.cfg.map;
        this.worldRoot = worldRoot;
        this.mainCamera = mainCamera;

        MaterialLibrary.init(map.world.palette);
        ModelFactory.init();

        this._createSun(map);

        // 相机控制
        this.rig = mainCamera.node.getComponent(CameraRig) || mainCamera.node.addComponent(CameraRig);
        this.rig.setup(mainCamera);

        // 容器
        this._buildingRoot = newWorldNode('Buildings');
        this._wallRoot = newWorldNode('Walls');
        this._propRoot = newWorldNode('Props');
        this.actorRoot = newWorldNode('Actors');
        this.effectRoot = newWorldNode('Effects');
        this._buildingRoot.parent = worldRoot;
        this._wallRoot.parent = worldRoot;
        this._propRoot.parent = worldRoot;
        this.actorRoot.parent = worldRoot;
        this.effectRoot.parent = worldRoot;

        // 地形
        this._terrain = TerrainBuilder.build(map, ctx.cfg.balance.performance.chunkSize);
        this._terrain.parent = worldRoot;
        TerrainBuilder.buildCampGround(map).parent = worldRoot;
        TerrainBuilder.buildRoads(map).parent = worldRoot;
        TerrainBuilder.buildScatter(map, 70).parent = worldRoot;

        this._buildDecorations(map);

        // 导航
        const nav = ctx.systems.nav;
        nav.configure(map.world.size, map.world.cellSize, map.world.size * 0.46);

        this.rebuildBuildings(true);

        // 光照与画质
        if (this.sun) this.sky.init(this.sun);
        this.chunks.init(this._quality.viewDistance, ctx.cfg.balance.performance.chunkLoadPerFrame);
        this.chunks.attachCamera(mainCamera);
        this._registerTerrainChunks();

        this.applyQuality(ctx.settings ? ctx.settings.quality : 'mid');

        // 事件
        ctx.bus.on(GameEvents.BUILDING_CHANGED, this._onBuildingsChanged, this);
        ctx.bus.on(GameEvents.BUILD_FINISHED, this._onBuildFinished, this);
        ctx.bus.on(GameEvents.BUILD_DAMAGED, this._onBuildDamaged, this);
        ctx.bus.on(GameEvents.BUILD_PROGRESS, this._onBuildProgress, this);
        Logger.i('世界构建完成：地形 + 建筑', this._views.size, '座');
    }

    private _createSun(map: MapConfig): void {
        const lighting = map.world.lighting;
        const n = new Node('Sun');
        n.layer = 1 << 30;
        n.parent = this.worldRoot;
        n.setRotationFromEuler(lighting.sunEuler[0], lighting.sunEuler[1], lighting.sunEuler[2]);
        const dl = n.addComponent(DirectionalLight);
        dl.color = new Color(lighting.sunColor[0], lighting.sunColor[1], lighting.sunColor[2], 255);
        dl.illuminance = lighting.sunIlluminance;
        dl.shadowEnabled = true;
        dl.shadowSaturation = 0.7;
        dl.shadowDistance = 60;
        dl.shadowPcf = 2;
        this.sun = dl;
    }

    private _registerTerrainChunks(): void {
        if (!this._terrain) return;
        const size = this._ctx.cfg.balance.performance.chunkSize;
        for (const c of this._terrain.children) {
            const p = c.worldPosition;
            this.chunks.register(c.name, c, new Vec3(p.x + size * 0.5, 0, p.z + size * 0.5));
        }
    }

    private _buildDecorations(map: MapConfig): void {
        if (!this._propRoot) return;
        for (const d of map.camp.decorations) {
            const n = ModelFactory.create(d.type, 'prop');
            n.name = `prop_${d.type}`;
            n.setPosition(d.pos[0], d.pos[1], d.pos[2]);
            n.setScale(d.scale, d.scale, d.scale);
            n.parent = this._propRoot;
            const ob = n.addComponent(NavMeshObstacle);
            ob.obstacleId = `prop_${d.type}_${d.pos[0]}_${d.pos[2]}`;
            const s = d.type === 'rock' ? 1.6 : 1.0;
            ob.sizeX = s;
            ob.sizeZ = s;
            if (d.pos[0] * d.pos[0] + d.pos[2] * d.pos[2] < (map.camp.wallRadius - 1) * (map.camp.wallRadius - 1)) {
                this._ctx.systems.nav.setObstacle(ob.obstacleId, d.pos[0], d.pos[2], s, s, true);
            }
        }
    }

    /* -------------------------------------------------------- 建筑 */

    /** 依据状态重建全部建筑视图 */
    public rebuildBuildings(force = false): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (!this._buildingRoot) return;
        void force;

        const alive = new Set<string>();
        for (const b of st.buildings) alive.add(b.uid);
        const dead: string[] = [];
        this._views.forEach((v, uid) => { if (!alive.has(uid)) dead.push(uid); });
        for (const uid of dead) {
            const v = this._views.get(uid);
            if (v) v.destroy();
            this._views.delete(uid);
            ctx.systems.nav.removeObstacle(`bld_${uid}`);
        }

        for (const b of st.buildings) {
            if (this._views.has(b.uid)) continue;
            this._createBuildingView(b);
        }

        this._rebuildWalls();
        ctx.systems.nav.markDirty();
    }

    private _createBuildingView(b: BuildingInstanceState): void {
        const ctx = this._ctx;
        const pos = this.layout.slotPos(b.slotId);
        const size = this.layout.slotSize(b.slotId);
        const def = ctx.idx.building.get(b.defId);
        const slot = this.layout.slotDef(b.slotId);
        const rot = b.wallSlot ? this._wallRotFor(b.slotId) : (slot ? slot.rot : 0);
        const view = new BuildingView(b, pos, rot, size);
        view.node.parent = this._buildingRoot as Node;
        if (def) view.height = def.height;
        this._views.set(b.uid, view);
        if (def && def.cat !== 'wall') {
            ctx.systems.nav.setObstacle(`bld_${b.uid}`, pos.x, pos.z, size[0] * 0.85, size[1] * 0.85, true);
        }
        if (!b.built) view.setProgress(b.progress);
    }

    private _wallRotFor(slotId: string): number {
        const w = this._ctx.cfg.map.camp.wallSlots.find((x) => x.id === slotId);
        return w ? w.rot : 0;
    }

    /** 寨墙（篱笆/夯土/石堡）+ 城门 */
    private _rebuildWalls(): void {
        const ctx = this._ctx;
        const sys = ctx.systems.building;
        const level = sys.wallLevel;
        if (!this._wallRoot) return;

        const key = level * 10 + (sys.hasGate() ? 1 : 0) + sys.count('watchtower') * 100;
        if (key === this._wallLevelBuilt) return;
        this._wallLevelBuilt = key;

        this._wallRoot.destroyAllChildren();
        if (level <= 0) return;

        const wallDefId = level >= 3 ? 'stone_fort' : (level === 2 ? 'earth_wall' : 'palisade');
        const segments = this.layout.wallSegments(wallDefId);
        const root = new Node('WallRing');
        root.layer = 1 << 30;
        root.parent = this._wallRoot;

        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const n = ModelFactory.create(wallDefId, 'building');
            n.name = wallDefId;
            n.setPosition(seg.pos.x, seg.pos.y, seg.pos.z);
            n.setRotationFromEuler(0, seg.rotY, 0);
            n.parent = root;
        }

        const r = ctx.cfg.map.camp.wallRadius;
        const gateAngle = (ctx.cfg.map.camp.gateAngleDeg * Math.PI) / 180;
        const hasGate = sys.hasGate();
        const segCount = 24;
        for (let i = 0; i < segCount; i++) {
            const a = (i / segCount) * Math.PI * 2;
            let da = a - gateAngle;
            while (da > Math.PI) da -= Math.PI * 2;
            while (da < -Math.PI) da += Math.PI * 2;
            if (hasGate && Math.abs(da) < 0.22) { ctx.systems.nav.removeObstacle(`wall_${i}`); continue; }
            ctx.systems.nav.setObstacle(`wall_${i}`, Math.cos(a) * r, Math.sin(a) * r, 2.6, 2.6, true);
        }

        if (hasGate) {
            const gp = this.layout.gatePos();
            const gate = ModelFactory.create('gate', 'building');
            gate.name = 'gate';
            gate.setPosition(gp.x, 0, gp.z);
            gate.parent = this._wallRoot;
        }
    }

    private _onBuildingsChanged(): void { this.rebuildBuildings(); }

    private _onBuildFinished(slotId: string, defId: string): void {
        const ctx = this._ctx;
        const inst = ctx.state.buildings.find((b) => b.slotId === slotId && b.defId === defId);
        if (!inst) return;
        let v = this._views.get(inst.uid);
        if (!v) { this._createBuildingView(inst); v = this._views.get(inst.uid); }
        if (v) v.playBuilt();
        this._rebuildWalls();
        this.flashAt(this.layout.slotPos(slotId), new Color(226, 190, 108, 255));
    }

    private _onBuildDamaged(uid: string, hp: number): void {
        const inst = this._ctx.state.buildings.find((b) => b.uid === uid);
        if (!inst) return;
        const v = this._views.get(uid);
        if (v) v.onDamaged(inst.maxHp > 0 ? hp / inst.maxHp : 1);
    }

    private _onBuildProgress(slotId: string, progress: number): void {
        const inst = this._ctx.state.buildings.find((b) => b.slotId === slotId);
        if (!inst) return;
        const v = this._views.get(inst.uid);
        if (v) v.setProgress(progress);
    }

    /* -------------------------------------------------------- 特效 */

    /** 地面上一圈扩散的光（建造完成、集结点提示） */
    public flashAt(pos: Vec3, color: Color): void {
        if (!this.effectRoot || !isValid(this.effectRoot)) return;
        const ring = makeRingMarker(1.6, color);
        ring.setPosition(pos.x, 0.05, pos.z);
        ring.parent = this.effectRoot;
        ring.setScale(0.3, 1, 0.3);
        const start = Date.now();
        const node = ring;
        const tick = (): void => {
            if (!isValid(node)) return;
            const t = Math.min(1, (Date.now() - start) / 900);
            const s = 0.3 + t * 2.2;
            node.setScale(s, 1, s);
            if (t >= 1) { node.destroy(); return; }
            director.getScheduler().schedule(() => tick(), node, 0.016, 0, 0, false);
        };
        tick();
    }

    /* -------------------------------------------------------- 选择 */

    public select(target: SelectionTarget): void {
        if (this._selected && this._selected.kind === 'building') {
            const old = this._views.get(this._selected.uid);
            if (old) old.setSelected(false);
        }
        this._selected = target;
        if (target && target.kind === 'building') {
            const v = this._views.get(target.uid);
            if (v) v.setSelected(true);
        }
        this._ctx.bus.emit(GameEvents.SELECTION_CHANGED, target);
    }

    public clearSelection(): void { this.select(null); }

    /** 命中测试：给定世界坐标找建筑 */
    public buildingAt(pos: Vec3): BuildingView | null {
        let best: BuildingView | null = null;
        let bestD = Infinity;
        this._views.forEach((v) => {
            const p = v.node.worldPosition;
            const dx = p.x - pos.x, dz = p.z - pos.z;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d < v.radius + 0.8 && d < bestD) { bestD = d; best = v; }
        });
        return best;
    }

    public viewOf(uid: string): BuildingView | null { return this._views.get(uid) || null; }

    public get buildingViews(): BuildingView[] {
        const out: BuildingView[] = [];
        this._views.forEach((v) => out.push(v));
        return out;
    }

    /* -------------------------------------------------------- 画质 */

    public applyQuality(id: string): void {
        const list = this._ctx.cfg.balance.performance.qualityLevels;
        const q = list.find((x) => x.id === id) || list[1];
        this._quality = q;
        if (this.mainCamera) this.mainCamera.far = q.viewDistance + 60;
        this.chunks.setViewDistance(q.viewDistance);
        this.sky.applyQuality(q.shadow);
        Logger.i('画质档位：', q.id, '视距', q.viewDistance, '阴影', q.shadow);
    }

    /* -------------------------------------------------------- 帧循环 */

    public update(dt: number): void {
        this.chunks.update(dt);
    }

    public dispose(): void {
        this._views.forEach((v) => v.destroy());
        this._views.clear();
        this.chunks.clear();
        if (this._selectRing && isValid(this._selectRing)) this._selectRing.destroy();
        this._wallLevelBuilt = -1;
    }
}

/** 便捷：合并一组静态盒体为一个网格 */
export function mergeBoxes(boxes: { pos: Vec3; size: Vec3 }[], matKey: string, name: string): Node {
    const b = new MeshBuilder();
    for (const bx of boxes) {
        b.addBox(bx.pos.x, bx.pos.y, bx.pos.z, bx.size.x, bx.size.y, bx.size.z);
    }
    const n = new Node(name);
    n.layer = 1 << 30;
    applyMesh(n, b.buildMesh(name), matKey);
    return n;
}

export { ProceduralMeshFactory };
