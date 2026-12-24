import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { NavMesh } from './NavMesh';
import { NavMeshBuilder } from './NavMeshBuilder';
import { Logger } from '../core/Logger';
export class NavMeshService {
    constructor() {
        this._ctx = GameContext.I;
        this._mesh = new NavMesh();
        this._obstacles = new Map();
        this._dirty = true;
        this._rebuilding = false;
        this._walkRadius = 30;
        this._worldSize = 96;
        this._cellSize = 1.6;
    }
    init() {
        const bus = this._ctx.bus;
        bus.on(GameEvents.BUILDING_CHANGED, this.markDirty, this);
        bus.on(GameEvents.BUILD_FINISHED, this.markDirty, this);
        bus.on(GameEvents.BUILD_DESTROYED, this.markDirty, this);
    }
    get mesh() { return this._mesh; }
    configure(worldSize, cellSize, walkRadius) {
        this._worldSize = worldSize;
        this._cellSize = cellSize;
        this._walkRadius = walkRadius;
        this._dirty = true;
    }
    /* ------------------------------------------------------------ 障碍 */
    /** 注册/更新障碍（建筑占地、寨墙等） */
    setObstacle(id, centerX, centerZ, sizeX, sizeZ, enabled = true) {
        this._obstacles.set(id, {
            id, enabled,
            minX: centerX - sizeX * 0.5, maxX: centerX + sizeX * 0.5,
            minZ: centerZ - sizeZ * 0.5, maxZ: centerZ + sizeZ * 0.5,
        });
        this._dirty = true;
    }
    removeObstacle(id) {
        if (this._obstacles.delete(id))
            this._dirty = true;
    }
    clearObstacles() {
        this._obstacles.clear();
        this._dirty = true;
    }
    markDirty() { this._dirty = true; }
    /** 立即重建（少量多边形，一次构建耗时很低） */
    rebuild(force = false) {
        if (!this._dirty && !force)
            return;
        if (this._rebuilding)
            return;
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
    isWalkable(x, z) {
        if (this._dirty)
            this.rebuild();
        return this._mesh.isWalkable(x, z);
    }
    /** 寻路；失败返回 null */
    findPath(from, to) {
        if (this._dirty)
            this.rebuild();
        return this._mesh.findPath(from, to);
    }
    /** 最近可行走点 */
    nearestWalkable(pos, maxRing = 6) {
        if (this._dirty)
            this.rebuild();
        return this._mesh.nearestWalkable(pos.x, pos.z, maxRing) || pos.clone();
    }
    /** 在指定点附近随机取可行走点（NPC 闲逛/巡逻用） */
    randomPointNear(pos, radius) {
        if (this._dirty)
            this.rebuild();
        const p = this._mesh.randomPointNear(pos.x, pos.z, radius, () => this._ctx.rng.next());
        return p || pos.clone();
    }
    /** 两点之间是否可直达（同多边形） */
    isDirectPath(a, b) {
        if (this._dirty)
            this.rebuild();
        const pa = this._mesh.polyAt(a.x, a.z);
        const pb = this._mesh.polyAt(b.x, b.z);
        return pa >= 0 && pa === pb;
    }
    get polyCount() { return this._mesh.polys.length; }
}
