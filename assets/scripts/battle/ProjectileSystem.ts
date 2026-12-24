/**
 * battle/ProjectileSystem.ts
 * ---------------------------------------------------------------------------
 * 投射物系统：箭矢、弩矢、土炮弹。走抛物线的轻量实现（无需物理引擎），
 * 命中后由 CombatResolver 结算伤害。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3, Color, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { MeshBuilder } from '../world/MeshBuilder';
import { applyMesh } from '../world/ProceduralMeshFactory';
import { MaterialLibrary } from '../world/MaterialLibrary';
import { UnitAgent } from './UnitAgent';

export interface Projectile {
    node: Node;
    from: Vec3;
    to: Vec3;
    t: number;
    dur: number;
    arc: number;
    damage: number;
    kind: string;
    target: UnitAgent | null;
    targetPos: Vec3;
    splash: number;
    done: boolean;
}

export class ProjectileSystem {
    private _ctx = GameContext.I;
    private _list: Projectile[] = [];
    private _parent: Node | null = null;
    private _meshes = new Map<string, import('cc').Mesh>();

    public init(parent: Node): void {
        this._parent = parent;
    }

    private _meshFor(kind: string): import('cc').Mesh {
        const hit = this._meshes.get(kind);
        if (hit) return hit;
        const b = new MeshBuilder();
        if (kind === 'cannonball') {
            b.addBox(0, 0, 0, 0.22, 0.22, 0.22);
        } else if (kind === 'bullet') {
            b.addBox(0, 0, 0, 0.05, 0.05, 0.3);
        } else {
            // 箭矢：细长杆
            b.addBox(0, 0, 0, 0.05, 0.05, 0.62);
            b.addBox(0, 0, 0.34, 0.1, 0.1, 0.1, { taper: 0.1 });
        }
        const mesh = b.buildMesh(`proj_${kind}`);
        this._meshes.set(kind, mesh);
        return mesh;
    }

    /** 发射一枚投射物 */
    public fire(from: Vec3, target: UnitAgent | null, targetPos: Vec3, opts: {
        damage: number; kind: string; splash?: number; speed?: number;
    }): void {
        if (!this._parent || !isValid(this._parent)) return;
        const kind = opts.kind || 'arrow';
        const n = new Node('proj');
        n.layer = 1 << 30;
        n.parent = this._parent;
        const matKey = kind === 'cannonball' ? 'iron' : (kind === 'bullet' ? 'fire' : 'timber');
        applyMesh(n, this._meshFor(kind), matKey);
        n.setWorldPosition(from.x, from.y, from.z);

        const cfg = this._ctx.cfg.balance.battle;
        const dist = Vec3.distance(from, targetPos);
        const speed = opts.speed || cfg.projectileSpeed;
        const dur = Math.max(0.12, dist / speed);
        const arc = kind === 'bullet' ? 0 : Math.min(3.2, dist * 0.22 * (cfg.arrowGravity || 1));

        const p: Projectile = {
            node: n, from: from.clone(), to: targetPos.clone(), t: 0, dur, arc,
            damage: opts.damage, kind, target, targetPos: targetPos.clone(),
            splash: opts.splash || 0, done: false,
        };
        this._list.push(p);
    }

    /** 每帧推进，返回命中列表 */
    public update(dt: number): Projectile[] {
        const hits: Projectile[] = [];
        for (let i = this._list.length - 1; i >= 0; i--) {
            const p = this._list[i];
            if (!isValid(p.node)) { this._list.splice(i, 1); continue; }
            // 追踪活着的目标
            if (p.target && p.target.alive && isValid(p.target.node)) {
                p.to = p.target.pos.clone();
                p.to.y += 1.0;
            }
            p.t += dt;
            const k = Math.min(1, p.t / p.dur);
            const x = p.from.x + (p.to.x - p.from.x) * k;
            const z = p.from.z + (p.to.z - p.from.z) * k;
            const y = p.from.y + (p.to.y - p.from.y) * k + Math.sin(Math.PI * k) * p.arc;
            p.node.setWorldPosition(x, y, z);
            if (k >= 1) {
                p.done = true;
                hits.push(p);
                p.node.destroy();
                this._list.splice(i, 1);
            }
        }
        return hits;
    }

    public clear(): void {
        for (const p of this._list) if (isValid(p.node)) p.node.destroy();
        this._list.length = 0;
    }

    public get count(): number { return this._list.length; }

    /** 命中特效：地面闪一下 */
    public impactFlash(pos: Vec3, color: Color): void {
        const world = this._ctx.systems.world;
        if (!world) return;
        world.flashAt(pos, color);
    }

    /** 释放共享网格 */
    public dispose(): void {
        this.clear();
        this._meshes.forEach((m) => m.destroy());
        this._meshes.clear();
        void MaterialLibrary;
    }
}
