/**
 * world/ChunkLoader.ts
 * ---------------------------------------------------------------------------
 * 场景分批加载控制器。
 *
 * 目标：控制小游戏包体与首帧开销。
 * - 世界按 chunkSize 分块，进入视野才显示/加载；
 * - 每帧最多处理 N 个分块（可配），避免卡顿；
 * - 分块内的静态装饰会在隐藏时释放渲染开销。
 * ---------------------------------------------------------------------------
 */
import { Vec3, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
export class ChunkLoader {
    constructor() {
        this._chunks = new Map();
        this._pending = [];
        this._ctx = GameContext.I;
        this._camera = null;
        this._timer = 0;
        this._viewDistance = 78;
        this._loadPerFrame = 1;
    }
    init(viewDistance, loadPerFrame) {
        this._viewDistance = viewDistance;
        this._loadPerFrame = loadPerFrame;
    }
    attachCamera(cam) { this._camera = cam; }
    register(key, node, center) {
        const c = { key, node, center: center.clone(), loaded: true, visible: true, distance: 0 };
        this._chunks.set(key, c);
        return c;
    }
    unregister(key) {
        this._chunks.delete(key);
    }
    clear() {
        this._chunks.clear();
        this._pending.length = 0;
    }
    setViewDistance(d) { this._viewDistance = d; }
    update(dt) {
        this._timer -= dt;
        if (this._timer <= 0) {
            this._timer = 0.25;
            this._refreshVisibility();
        }
        // 分帧处理待加载队列
        let n = 0;
        while (this._pending.length > 0 && n < this._loadPerFrame) {
            const c = this._pending.shift();
            if (isValid(c.node))
                c.node.active = true;
            c.visible = true;
            n++;
        }
    }
    _refreshVisibility() {
        const cam = this._camera;
        if (!cam || !isValid(cam.node))
            return;
        const p = cam.node.worldPosition;
        const half = this._viewDistance;
        this._chunks.forEach((c) => {
            if (!isValid(c.node))
                return;
            const d = Vec3.distance(p, c.center);
            c.distance = d;
            const should = d <= half;
            if (should === c.visible)
                return;
            if (should) {
                if (this._pending.indexOf(c) < 0)
                    this._pending.push(c);
            }
            else {
                c.node.active = false;
                c.visible = false;
            }
        });
    }
    get count() { return this._chunks.size; }
    get visibleCount() {
        let n = 0;
        this._chunks.forEach((c) => { if (c.visible)
            n++; });
        return n;
    }
}
