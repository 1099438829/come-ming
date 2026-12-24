/**
 * battle/UnitAgent.ts
 * ---------------------------------------------------------------------------
 * 战斗单位代理：乡勇 / 特战小队 / 敌军。
 * 寻路走 NavMesh（自建），战斗属性来自 units.json / squad.json / enemies.json。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3, Color, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { NavMeshAgent, ensureAgent } from '../nav/NavMeshAgent';
import { ModelFactory } from '../world/ModelFactory';
import { makeRingMarker } from '../world/ProceduralMeshFactory';

export type UnitSide = 'ally' | 'enemy' | 'squad';

export interface UnitStats {
    id: string;
    name: string;
    model: string;
    hp: number;
    atk: number;
    def: number;
    range: number;
    attackInterval: number;
    speed: number;
    ranged: boolean;
    pierce: number;
    splash: number;
    suppress: number;
    armor: number;
    arrowResist: number;
    wallBonus: number;
    projectile: string;
    noise: number;
    chargeBonus: number;
    loot?: { [res: string]: [number, number] };
    renown?: number;
}

let _unitSeq = 0;

export class UnitAgent {
    public readonly uid: string;
    public node: Node;
    public nav: NavMeshAgent;
    public side: UnitSide;
    public defId: string;
    public stats: UnitStats;
    public hp: number;
    public maxHp: number;
    public alive = true;
    public target: UnitAgent | null = null;
    public attackCd = 0;
    public retargetCd = 0;
    public orderPos: Vec3 | null = null;
    public inPosition = false;
    public isSquad = false;
    public squadId = '';
    public spawnPos: Vec3;
    public radius = 0.36;
    public attackAnim = 0;

    private _ctx = GameContext.I;
    private _ring: Node | null = null;
    private _homePos: Vec3;

    constructor(side: UnitSide, defId: string, stats: UnitStats, pos: Vec3, parent: Node) {
        this.uid = `u${++_unitSeq}`;
        this.side = side;
        this.defId = defId;
        this.stats = stats;
        this.hp = stats.hp;
        this.maxHp = stats.hp;
        this.spawnPos = pos.clone();
        this._homePos = pos.clone();

        this.node = new Node(`unit_${this.uid}_${defId}`);
        this.node.layer = 1 << 30;
        this.node.parent = parent;
        const visual = ModelFactory.create(stats.model, 'unit');
        visual.parent = this.node;
        this.node.setWorldPosition(pos.x, pos.y, pos.z);

        this.nav = ensureAgent(this.node, stats.speed, this.radius);
        this.nav.stoppingDistance = Math.max(0.4, stats.range * 0.6);

        const color = side === 'enemy' ? new Color(150, 62, 52, 255)
            : (side === 'squad' ? new Color(78, 132, 138, 255) : new Color(206, 176, 112, 255));
        this._ring = makeRingMarker(this.radius * 1.5, color);
        this._ring.setPosition(0, 0.04, 0);
        this._ring.parent = this.node;
    }

    public get pos(): Vec3 { return this.node.worldPosition.clone(); }
    public get name(): string { return this.stats.name; }
    public get isEnemy(): boolean { return this.side === 'enemy'; }

    public moveTo(p: Vec3): void {
        this.orderPos = p.clone();
        this.nav.setDestination(p);
    }

    public hold(): void {
        this.nav.stop();
        this.orderPos = null;
        this.inPosition = true;
    }

    /** 受到伤害，返回是否死亡 */
    public takeDamage(amount: number, kind: string): boolean {
        if (!this.alive) return false;
        let dmg = amount;
        if (kind === 'arrow' && this.stats.arrowResist > 0) dmg = dmg * (1 - this.stats.arrowResist);
        if (kind === 'arrow' || kind === 'melee') {
            dmg = dmg * (100 / (100 + this.stats.def * 3));
        } else if (kind === 'gun') {
            dmg = dmg * (100 / (100 + this.stats.def * 0.4));
        } else if (kind === 'trap') {
            dmg = dmg * (100 / (100 + this.stats.def * 1.2));
        }
        dmg = Math.max(0.5, dmg);
        this.hp -= dmg;
        this._ctx.bus.emit('battle_unit_hit', this.uid, dmg);
        if (this.hp <= 0) {
            this.hp = 0;
            this.alive = false;
            return true;
        }
        return false;
    }

    /** 面向目标 */
    public faceTo(target: Vec3): void {
        const p = this.node.worldPosition;
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        if (dx * dx + dz * dz < 1e-6) return;
        const yaw = (Math.atan2(dx, dz) * 180) / Math.PI;
        this.node.setRotationFromEuler(0, yaw, 0);
    }

    public playAttack(): void {
        this.attackAnim = 0.25;
    }

    public updateVisual(dt: number): void {
        if (this.attackAnim > 0) {
            this.attackAnim -= dt;
            const k = Math.max(0, this.attackAnim / 0.25);
            const s = 1 + k * 0.06;
            this.node.setScale(s, 1 - k * 0.05, s);
        } else if (this.node.scale.x !== 1) {
            this.node.setScale(1, 1, 1);
        }
    }

    public destroy(): void {
        this.alive = false;
        if (this._ring && isValid(this._ring)) { this._ring.destroy(); this._ring = null; }
        if (isValid(this.node)) this.node.destroy();
        this.target = null;
    }

    public get homePos(): Vec3 { return this._homePos.clone(); }
}

/** 单位统计构造：乡勇 */
export function statsFromUnit(id: string): UnitStats | null {
    const def = GameContext.I.idx.unit.get(id);
    if (!def) return null;
    return {
        id: def.id, name: def.name, model: def.model,
        hp: def.hp, atk: def.atk, def: def.def, range: def.range,
        attackInterval: def.attackInterval, speed: def.speed,
        ranged: !!def.ranged, pierce: def.pierce || 0, splash: def.splash || 0, suppress: def.suppress || 0,
        armor: 0, arrowResist: 0, wallBonus: def.wallBonus || 0,
        projectile: def.projectile || '', noise: def.noise || 0, chargeBonus: 0,
    };
}

/** 单位统计构造：特战小队 */
export function statsFromOperator(id: string): UnitStats | null {
    const def = GameContext.I.idx.operator.get(id);
    if (!def) return null;
    return {
        id: def.id, name: def.name + '·' + def.codename, model: def.model,
        hp: def.hp, atk: def.atk, def: def.def, range: def.range,
        attackInterval: def.attackInterval, speed: def.speed,
        ranged: !!def.ranged, pierce: def.pierce || 1, splash: def.splash || 0, suppress: def.suppress || 0.4,
        armor: 0, arrowResist: 0, wallBonus: 0.4,
        projectile: 'bullet', noise: 1, chargeBonus: 0,
    };
}

/** 单位统计构造：敌军 */
export function statsFromEnemy(id: string, hpMul: number, atkMul: number): UnitStats | null {
    const def = GameContext.I.idx.enemy.get(id);
    if (!def) return null;
    return {
        id: def.id, name: def.name, model: def.model,
        hp: Math.round(def.hp * hpMul), atk: def.atk * atkMul, def: def.def,
        range: def.range, attackInterval: def.attackInterval, speed: def.speed,
        ranged: !!def.ranged, pierce: 0, splash: def.splash || 0, suppress: 0,
        armor: def.armor || 0, arrowResist: def.arrowResist || 0, wallBonus: 0,
        projectile: def.projectile || '', noise: 0, chargeBonus: def.chargeBonus || 0,
        loot: def.loot, renown: def.renown,
    };
}
