/**
 * nav/NavMeshService.ts
 * ---------------------------------------------------------------------------
 * 全局导航服务：持有导航网格、管理障碍、按需重建、提供路径查询。
 * NPC 与战斗单位通过 NavMeshAgent 使用本服务。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { NavMesh } from './NavMesh';
import { NavMeshBuilder, NavObstacleBox } from './NavMeshBuilder';
import { Logger } from '../core/Logger';

export class NavMeshService {
    private _ctx = GameContext.I;
    private _mesh: NavMesh = new NavMesh();
    private _obstacles = new Map<string, NavObstacleBox>();
    private _dirty = true;
    private _rebuilding = false;
    private _walkRadius = 30;

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.BUILDING_CHANGED, this.markDirty, this);
        bus.on(GameEvents.BUILD_FINISHED, this.markDirty, this);
        bus.on(GameEvents.BUILD_DESTROYED, this.markDirty, this);
    }

    public get mesh(): NavMesh { return this._mesh; }

    public configure(worldSize: number, cellSize: number, walkRadius: number): void {
        this._worldSize = worldSize;
        this._cellSize = cellSize;
        this._walkRadius = walkRadius;
        this._dirty = true;
    }
    private _worldSize = 96;
    private _cellSize = 1.6;

    /* ------------------------------------------------------------ 障碍 */

    /** 注册/更新障碍（建筑占地、寨墙等） */
    public setObstacle(id: string, centerX: number, centerZ: number, sizeX: number, sizeZ: number, enabled = true): void {
        this._obstacles.set(id, {
            id, enabled,
            minX: centerX - sizeX * 0.5, maxX: centerX + sizeX * 0.5,
            minZ: centerZ - sizeZ * 0.5, maxZ: centerZ + sizeZ * 0.5,
        });
        this._dirty = true;
    }

    public removeObstacle(id: string): void {
        if (this._obstacles.delete(id)) this._dirty = true;
    }

    public clearObstacles(): void {
        this._obstacles.clear();
        this._dirty = true;
    }

    public markDirty(): void { this._dirty = true; }

    /** 立即重建（少量多边形，一次构建耗时很低） */
    public rebuild(force = false): void {
        if (!this._dirty && !force) return;
        if (this._rebuilding) return;
        this._rebuilding = true;
        const t0 = Date.now();
        this._mesh = NavMeshBuilder.build({
            worldSize: this._worldSize,
            cellSize: this._cellSize,
            walkRadius: this._walkRadius,
            obstacles: Array.from(this._obstacles.values()),
        });
        this._dirty = false;
        this._rebuilding = false;
        Logger.d('NavMesh 重建完成：多边形', this._mesh.polys.length, '耗时', (Date.now() - t0), 'ms');
    }

    /* ------------------------------------------------------------ 查询 */

    public isWalkable(x: number, z: number): boolean {
        if (this._dirty) this.rebuild();
        return this._mesh.isWalkable(x, z);
    }

    /** 寻路；失败返回 null */
    public findPath(from: Vec3, to: Vec3): Vec3[] | null {
        if (this._dirty) this.rebuild();
        return this._mesh.findPath(from, to);
    }

    /** 最近可行走点 */
    public nearestWalkable(pos: Vec3, maxRing = 6): Vec3 {
        if (this._dirty) this.rebuild();
        return this._mesh.nearestWalkable(pos.x, pos.z, maxRing) || pos.clone();
    }

    /** 在指定点附近随机取可行走点（NPC 闲逛/巡逻用） */
    public randomPointNear(pos: Vec3, radius: number): Vec3 {
        if (this._dirty) this.rebuild();
        const p = this._mesh.randomPointNear(pos.x, pos.z, radius, () => this._ctx.rng.next());
        return p || pos.clone();
    }

    /** 两点之间是否可直达（同多边形） */
    public isDirectPath(a: Vec3, b: Vec3): boolean {
        if (this._dirty) this.rebuild();
        const pa = this._mesh.polyAt(a.x, a.z);
        const pb = this._mesh.polyAt(b.x, b.z);
        return pa >= 0 && pa === pb;
    }

    public get polyCount(): number { return this._mesh.polys.length; }
}
