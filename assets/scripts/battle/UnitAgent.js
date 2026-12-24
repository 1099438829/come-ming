/**
 * battle/UnitAgent.ts
 * ---------------------------------------------------------------------------
 * 战斗单位代理：乡勇 / 特战小队 / 敌军。
 * 寻路走 NavMesh（自建），战斗属性来自 units.json / squad.json / enemies.json。
 * ---------------------------------------------------------------------------
 */
import { Node, Color, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { ensureAgent } from '../nav/NavMeshAgent';
import { ModelFactory } from '../world/ModelFactory';
import { makeRingMarker } from '../world/ProceduralMeshFactory';
let _unitSeq = 0;
export class UnitAgent {
    constructor(side, defId, stats, pos, parent) {
        this.alive = true;
        this.target = null;
        this.attackCd = 0;
        this.retargetCd = 0;
        this.orderPos = null;
        this.inPosition = false;
        this.isSquad = false;
        this.squadId = '';
        this.radius = 0.36;
        this.attackAnim = 0;
        this._ctx = GameContext.I;
        this._ring = null;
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
    get pos() { return this.node.worldPosition.clone(); }
    get name() { return this.stats.name; }
    get isEnemy() { return this.side === 'enemy'; }
    moveTo(p) {
        this.orderPos = p.clone();
        this.nav.setDestination(p);
    }
    hold() {
        this.nav.stop();
        this.orderPos = null;
        this.inPosition = true;
    }
    /** 受到伤害，返回是否死亡 */
    takeDamage(amount, kind) {
        if (!this.alive)
            return false;
        let dmg = amount;
        if (kind === 'arrow' && this.stats.arrowResist > 0)
            dmg = dmg * (1 - this.stats.arrowResist);
        if (kind === 'arrow' || kind === 'melee') {
            dmg = dmg * (100 / (100 + this.stats.def * 3));
        }
        else if (kind === 'gun') {
            dmg = dmg * (100 / (100 + this.stats.def * 0.4));
        }
        else if (kind === 'trap') {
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
    faceTo(target) {
        const p = this.node.worldPosition;
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        if (dx * dx + dz * dz < 1e-6)
            return;
        const yaw = (Math.atan2(dx, dz) * 180) / Math.PI;
        this.node.setRotationFromEuler(0, yaw, 0);
    }
    playAttack() {
        this.attackAnim = 0.25;
    }
    updateVisual(dt) {
        if (this.attackAnim > 0) {
            this.attackAnim -= dt;
            const k = Math.max(0, this.attackAnim / 0.25);
            const s = 1 + k * 0.06;
            this.node.setScale(s, 1 - k * 0.05, s);
        }
        else if (this.node.scale.x !== 1) {
            this.node.setScale(1, 1, 1);
        }
    }
    destroy() {
        this.alive = false;
        if (this._ring && isValid(this._ring)) {
            this._ring.destroy();
            this._ring = null;
        }
        if (isValid(this.node))
            this.node.destroy();
        this.target = null;
    }
    get homePos() { return this._homePos.clone(); }
}
/** 单位统计构造：乡勇 */
export function statsFromUnit(id) {
    const def = GameContext.I.idx.unit.get(id);
    if (!def)
        return null;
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
export function statsFromOperator(id) {
    const def = GameContext.I.idx.operator.get(id);
    if (!def)
        return null;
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
export function statsFromEnemy(id, hpMul, atkMul) {
    const def = GameContext.I.idx.enemy.get(id);
    if (!def)
        return null;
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
