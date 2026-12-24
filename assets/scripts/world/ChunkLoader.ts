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
import { Node, Vec3, Camera, isValid } from 'cc';
import { GameContext } from '../core/GameContext';

export interface Chunk {
    key: string;
    node: Node;
    center: Vec3;
    loaded: boolean;
    visible: boolean;
    distance: number;
}

export class ChunkLoader {
    private _chunks = new Map<string, Chunk>();
    private _pending: Chunk[] = [];
    private _ctx = GameContext.I;
    private _camera: Camera | null = null;
    private _timer = 0;
    private _viewDistance = 78;
    private _loadPerFrame = 1;

    public init(viewDistance: number, loadPerFrame: number): void {
        this._viewDistance = viewDistance;
        this._loadPerFrame = loadPerFrame;
    }

    public attachCamera(cam: Camera): void { this._camera = cam; }

    public register(key: string, node: Node, center: Vec3): Chunk {
        const c: Chunk = { key, node, center: center.clone(), loaded: true, visible: true, distance: 0 };
        this._chunks.set(key, c);
        return c;
    }

    public unregister(key: string): void {
        this._chunks.delete(key);
    }

    public clear(): void {
        this._chunks.clear();
        this._pending.length = 0;
    }

    public setViewDistance(d: number): void { this._viewDistance = d; }

    public update(dt: number): void {
        this._timer -= dt;
        if (this._timer <= 0) {
            this._timer = 0.25;
            this._refreshVisibility();
        }
        // 分帧处理待加载队列
        let n = 0;
        while (this._pending.length > 0 && n < this._loadPerFrame) {
            const c = this._pending.shift() as Chunk;
            if (isValid(c.node)) c.node.active = true;
            c.visible = true;
            n++;
        }
    }

    private _refreshVisibility(): void {
        const cam = this._camera;
        if (!cam || !isValid(cam.node)) return;
        const p = cam.node.worldPosition;
        const half = this._viewDistance;
        this._chunks.forEach((c) => {
            if (!isValid(c.node)) return;
            const d = Vec3.distance(p, c.center);
            c.distance = d;
            const should = d <= half;
            if (should === c.visible) return;
            if (should) {
                if (this._pending.indexOf(c) < 0) this._pending.push(c);
            } else {
                c.node.active = false;
                c.visible = false;
            }
        });
    }

    public get count(): number { return this._chunks.size; }
    public get visibleCount(): number {
        let n = 0;
        this._chunks.forEach((c) => { if (c.visible) n++; });
        return n;
    }
}
