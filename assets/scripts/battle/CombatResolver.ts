/**
 * battle/CombatResolver.ts
 * ---------------------------------------------------------------------------
 * 战斗结算器：命中判定、克制关系、城墙加成、伤亡与战利品。
 * 规则「弓弩陷阱优先，热武器有代价」在这里落地。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UnitAgent } from './UnitAgent';

export class CombatResolver {
    private _ctx = GameContext.I;

    /** 计算一次攻击的伤害（含克制、城墙、士气、修饰器） */
    public computeDamage(attacker: UnitAgent, target: UnitAgent, kind: string): number {
        const ctx = this._ctx;
        let dmg = attacker.stats.atk;

        const unitDef = ctx.idx.unit.get(attacker.defId);
        if (unitDef && unitDef.counters && unitDef.counters.indexOf(target.defId) >= 0) dmg = dmg * 1.5;
        if (unitDef && unitDef.weakTo && unitDef.weakTo.indexOf(target.defId) >= 0) dmg = dmg * 0.7;
        const enemyDef = ctx.idx.enemy.get(attacker.defId);
        if (enemyDef && enemyDef.weakTo && enemyDef.weakTo.indexOf(target.defId) >= 0) dmg = dmg * 1.45;

        // 城墙加成：守方在寨墙内时弓弩更强
        if (!attacker.isEnemy && attacker.stats.ranged) {
            const wallBonus = attacker.stats.wallBonus + ctx.systems.building.wallLevel * ctx.cfg.balance.battle.wallHeightBonus;
            dmg = dmg * (1 + wallBonus);
        }

        dmg = dmg * ctx.systems.population.combatMul();

        if (!attacker.isEnemy && attacker.side === 'ally') {
            dmg = dmg * (1 + ctx.systems.modifier.get('militiaPower'));
            if (attacker.stats.ranged) dmg = dmg * (1 + ctx.systems.modifier.get('arrowDamage'));
            if (attacker.defId === 'cannon_crew') dmg = dmg * (1 + ctx.systems.modifier.get('cannonDamage'));
        }
        if (attacker.isEnemy) {
            dmg = dmg * (1 - Math.min(0.5, ctx.systems.modifier.get('defense')));
        }

        if (attacker.stats.chargeBonus > 0 && attacker.hp === attacker.maxHp) dmg = dmg * (1 + attacker.stats.chargeBonus);

        const v = 0.88 + ctx.rng.next() * 0.24;
        dmg = dmg * v;
        void kind;
        return dmg;
    }

    /** 应用伤害并处理死亡 */
    public applyDamage(target: UnitAgent, amount: number, kind: string, attacker: UnitAgent | null): boolean {
        const died = target.takeDamage(amount, kind);
        const ctx = this._ctx;
        ctx.bus.emit(GameEvents.BATTLE_DAMAGE, target.pos, amount, kind);
        if (died) {
            ctx.bus.emit(GameEvents.BATTLE_UNIT_DIED, target.side, target.defId);
            if (target.side === 'enemy') {
                ctx.state.stats.kills++;
                ctx.state.battle.enemiesKilled++;
                if (attacker && attacker.isSquad) {
                    const m = ctx.state.squad.find((s) => s.id === attacker.squadId);
                    if (m) m.kills++;
                }
            }
        }
        return died;
    }

    /** 击杀敌军掉落 */
    public grantLoot(victim: UnitAgent): void {
        const ctx = this._ctx;
        const loot = victim.stats.loot;
        if (!loot) return;
        for (const res in loot) {
            const range = loot[res];
            const v = Math.round(range[0] + ctx.rng.next() * Math.max(0, range[1] - range[0]));
            if (v > 0) ctx.systems.resource.add(res, v, 'battle');
        }
        if (victim.stats.renown) ctx.systems.renown.add(victim.stats.renown, 'jin');
    }

    /** 近战攻击（含溅射） */
    public meleeAttack(attacker: UnitAgent, target: UnitAgent, allies: UnitAgent[], enemies: UnitAgent[]): void {
        const kind = 'melee';
        const dmg = this.computeDamage(attacker, target, kind);
        const died = this.applyDamage(target, dmg, kind, attacker);
        attacker.playAttack();
        attacker.faceTo(target.pos);
        if (died && target.isEnemy) this.grantLoot(target);

        if (attacker.stats.splash > 0) {
            const pool = target.isEnemy ? enemies : allies;
            const center = target.pos;
            for (const u of pool) {
                if (u === target || !u.alive) continue;
                if (Vec3.distance(u.pos, center) <= 1.8) {
                    const d2 = this.computeDamage(attacker, u, kind) * attacker.stats.splash;
                    if (this.applyDamage(u, d2, kind, attacker) && u.isEnemy) this.grantLoot(u);
                }
            }
        }
    }

    /** 远程命中结算 */
    public rangedHit(target: UnitAgent | null, pos: Vec3, damage: number, kind: string,
        allies: UnitAgent[], enemies: UnitAgent[], attacker: UnitAgent | null, splash: number): void {
        const ctx = this._ctx;
        if (target && target.alive) {
            const died = this.applyDamage(target, damage, kind, attacker);
            if (died && target.isEnemy) this.grantLoot(target);
        }
        if (splash > 0) {
            const pool = target && target.isEnemy ? enemies : allies;
            for (const u of pool) {
                if (!u.alive || u === target) continue;
                if (Vec3.distance(u.pos, pos) <= 2.4) {
                    const died = this.applyDamage(u, damage * splash, kind, attacker);
                    if (died && u.isEnemy) this.grantLoot(u);
                }
            }
        }
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    /** 对城门的伤害 */
    public damageGate(amount: number): void {
        const ctx = this._ctx;
        const b = ctx.state.battle;
        const reduce = 1 - Math.min(0.6, ctx.systems.modifier.get('defense'));
        b.gateHp = Math.max(0, b.gateHp - amount * reduce);
        if (b.gateHp <= 0) {
            ctx.bus.emit(GameEvents.GATE_DESTROYED);
            ctx.toast('寨门被攻破！', 'danger');
            ctx.log('寨门被攻破了。', 'danger');
        }
    }

    public damageCamp(amount: number): void {
        const ctx = this._ctx;
        ctx.state.battle.campHp = Math.max(0, ctx.state.battle.campHp - amount);
    }
}
