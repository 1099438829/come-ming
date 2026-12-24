/**
 * nav/NavMeshAgent.ts
 * ---------------------------------------------------------------------------
 * 导航代理组件：挂载在 NPC / 战斗单位节点上，负责沿 NavMesh 路径移动。
 * 包含：路径跟随、平滑转向、到达判定、简单分离避障（local avoidance）。
 * 状态机（NPC 六态、战斗单位 AI）只需调用 setDestination / stop。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, Vec3, Node } from 'cc';
import { GameContext } from '../core/GameContext';

const { ccclass, property } = _decorator;

export type AgentArriveCallback = (agent: NavMeshAgent, reached: boolean) => void;

@ccclass('NavMeshAgent')
export class NavMeshAgent extends Component {
    @property public speed = 2.4;
    @property public angularSpeed = 10;
    @property public stoppingDistance = 0.25;
    @property public radius = 0.35;
    /** 是否参与互相分离（大量单位时可关闭以省性能） */
    @property public avoidance = true;

    private _path: Vec3[] = [];
    private _index = 0;
    private _moving = false;
    private _dest: Vec3 | null = null;
    private _onArrive: AgentArriveCallback | null = null;
    private _ctx = GameContext.I;
    private _stuckTime = 0;
    private _repathTimer = 0;
    private _agentEnabled = true;

    public onArrive(cb: AgentArriveCallback | null): void { this._onArrive = cb; }
    public get isMoving(): boolean { return this._moving; }
    public get destination(): Vec3 | null { return this._dest; }
    public get remainingDistance(): number {
        if (!this._moving || !this._dest) return 0;
        return Vec3.distance(this.node.worldPosition, this._dest);
    }
    public setEnabledAgent(v: boolean): void { this._agentEnabled = v; if (!v) this.stop(); }

    /** 设置目的地，返回是否找到路径 */
    public setDestination(target: Vec3, cb?: AgentArriveCallback): boolean {
        if (!this._agentEnabled) return false;
        const nav = this._ctx.systems.nav;
        if (!nav) return false;
        const from = this.node.worldPosition.clone();
        from.y = 0;
        const to = target.clone();
        to.y = 0;
        const path = nav.findPath(from, to);
        if (!path || path.length === 0) {
            this._moving = false;
            this._dest = null;
            if (cb) cb(this, false); else if (this._onArrive) this._onArrive(this, false);
            return false;
        }
        this._path = path;
        this._index = 0;
        this._dest = to;
        this._moving = true;
        this._stuckTime = 0;
        if (cb) this._onArrive = cb;
        return true;
    }

    /** 立即停止 */
    public stop(): void {
        this._moving = false;
        this._path.length = 0;
        this._dest = null;
    }

    /** 瞬间传送（生成/重放置） */
    public warp(pos: Vec3): void {
        this.stop();
        this.node.setWorldPosition(pos.x, pos.y, pos.z);
    }

    update(dt: number): void {
        if (!this._agentEnabled || !this._moving || this._path.length === 0) return;
        const ctx = this._ctx;
        if (ctx.paused) return;

        let remain = dt * this.speed;
        let guard = 0;
        while (remain > 0 && this._index < this._path.length && guard++ < 8) {
            const target = this._path[this._index];
            const cur = this.node.worldPosition;
            const dx = target.x - cur.x;
            const dz = target.z - cur.z;
            const dist = Math.sqrt(dx * dx + dz * dz);
            if (dist <= this.stoppingDistance) {
                this._index++;
                continue;
            }
            const step = Math.min(remain, dist);
            let nx = cur.x + (dx / dist) * step;
            let nz = cur.z + (dz / dist) * step;

            // 简单分离避障：与其他 agent 保持距离
            if (this.avoidance) {
                const sep = this._separate();
                nx += sep.x * step;
                nz += sep.z * step;
            }

            this.node.setWorldPosition(nx, cur.y, nz);
            // 朝向平滑转向
            const yaw = Math.atan2(dx, dz) * 180 / Math.PI;
            const e = this.node.eulerAngles;
            let delta = yaw - e.y;
            while (delta > 180) delta -= 360;
            while (delta < -180) delta += 360;
            const maxTurn = this.angularSpeed * 60 * dt;
            const ny = e.y + Math.max(-maxTurn, Math.min(maxTurn, delta));
            this.node.setRotationFromEuler(0, ny, 0);

            remain -= step;
            this._stuckTime = 0;
            if (step >= dist - 1e-4) this._index++;
        }

        if (this._index >= this._path.length) {
            this._moving = false;
            const reached = !!this._dest && Vec3.distance(this.node.worldPosition, this._dest) < this.stoppingDistance * 3;
            const cb = this._onArrive;
            this._dest = null;
            if (cb) cb(this, reached);
        } else {
            // 卡住检测：定期重新寻路
            this._repathTimer += dt;
            if (this._repathTimer > 2.5 && this._dest) {
                this._repathTimer = 0;
                const d = this._dest;
                const cb = this._onArrive;
                const p = ctx.systems.nav.findPath(this.node.worldPosition, d);
                if (p && p.length > 0) { this._path = p; this._index = 0; this._onArrive = cb; }
            }
        }
    }

    /** 与邻近 agent 的分离向量 */
    private _separate(): Vec3 {
        const out = new Vec3();
        const list = AgentRegistry.list;
        const p = this.node.worldPosition;
        for (let i = 0; i < list.length; i++) {
            const other = list[i];
            if (other === this || !other.isValid) continue;
            const op = other.node.worldPosition;
            const dx = p.x - op.x;
            const dz = p.z - op.z;
            const d2 = dx * dx + dz * dz;
            const minD = this.radius + other.radius;
            if (d2 > 1e-6 && d2 < minD * minD) {
                const d = Math.sqrt(d2);
                const push = (minD - d) / minD;
                out.x += (dx / d) * push;
                out.z += (dz / d) * push;
            }
        }
        out.x *= 0.6; out.z *= 0.6;
        return out;
    }

    onEnable(): void { AgentRegistry.add(this); }
    onDisable(): void { AgentRegistry.remove(this); }
}

/** 全局 agent 注册表（分离避障用，避免每帧全场景查找） */
export class AgentRegistry {
    public static list: NavMeshAgent[] = [];
    static add(a: NavMeshAgent): void { if (AgentRegistry.list.indexOf(a) < 0) AgentRegistry.list.push(a); }
    static remove(a: NavMeshAgent): void {
        const i = AgentRegistry.list.indexOf(a);
        if (i >= 0) AgentRegistry.list.splice(i, 1);
    }
    static clear(): void { AgentRegistry.list.length = 0; }
}

/** 便捷：为一个节点挂上导航代理 */
export function ensureAgent(node: Node, speed = 2.4, radius = 0.35): NavMeshAgent {
    let a = node.getComponent(NavMeshAgent);
    if (!a) a = node.addComponent(NavMeshAgent);
    a.speed = speed;
    a.radius = radius;
    return a;
}
