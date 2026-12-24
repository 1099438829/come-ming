/**
 * battle/FirearmSystem.ts
 * ---------------------------------------------------------------------------
 * 火器系统（硬性规则落地处）：
 *  - 弹药全局总量固定，不可再生，用一发少一发；
 *  - 开枪会产生巨大噪音，吸引敌军、提高后续袭击强度；
 *  - 弹药耗尽后火器退化为近战（枪托/匕首）。
 * 这里是特战小队开火的唯一入口。
 * ---------------------------------------------------------------------------
 */
import { Color, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UnitAgent } from './UnitAgent';
import { CombatResolver } from './CombatResolver';
import { ProjectileSystem } from './ProjectileSystem';

export interface FireResult {
    fired: boolean;
    reason: string;
    damage: number;
}

export class FirearmSystem {
    private _ctx = GameContext.I;
    private _resolver = new CombatResolver();
    private _projectiles: ProjectileSystem | null = null;

    public init(projectiles: ProjectileSystem): void {
        this._projectiles = projectiles;
    }

    /**
     * 特战小队成员对目标开火。
     * @param shooter 小队单位
     * @param target 目标敌军
     * @param authorized 玩家是否授权开火（默认不自动开火）
     */
    public fire(shooter: UnitAgent, target: UnitAgent, authorized: boolean): FireResult {
        const ctx = this._ctx;
        if (!shooter.alive) return { fired: false, reason: 'shooter_dead', damage: 0 };
        if (!target.alive) return { fired: false, reason: 'target_dead', damage: 0 };

        const opDef = ctx.idx.operator.get(shooter.squadId);
        if (!opDef) return { fired: false, reason: 'no_member', damage: 0 };

        const ammoType = opDef.ammoType;
        const left = ctx.systems.ammo.left(ammoType);

        // 弹药耗尽 → 近战（枪托/工兵铲）
        if (left <= 0) {
            const rules = ctx.cfg.squad.rules;
            if (!rules.meleeWhenEmpty) return { fired: false, reason: 'empty_no_melee', damage: 0 };
            const dmg = shooter.stats.atk * 0.35;
            const died = this._resolver.applyDamage(target, dmg, 'melee', shooter);
            shooter.playAttack();
            shooter.faceTo(target.pos);
            if (died) this._resolver.grantLoot(target);
            return { fired: false, reason: 'ammo_empty_melee', damage: dmg };
        }

        if (!authorized) return { fired: false, reason: 'not_authorized', damage: 0 };

        // 消耗一发：唯一的扣减路径
        const weapon = ctx.idx.weapon.get(opDef.weapon);
        const ok = ctx.systems.ammo.fire(opDef.weapon, shooter.stats.name);
        if (!ok) return { fired: false, reason: 'consume_failed', damage: 0 };

        let dmg = weapon ? weapon.damage : shooter.stats.atk;
        dmg = dmg * (0.92 + ctx.rng.next() * 0.16);
        const pierce = weapon ? weapon.armorPierce : 1;
        dmg = dmg * (0.5 + Math.min(1, pierce) * 0.5);
        dmg = dmg * ctx.systems.population.combatMul();

        shooter.faceTo(target.pos);
        shooter.playAttack();
        ctx.state.stats.shotsFired++;

        const noise = weapon ? weapon.noise : 8;
        ctx.systems.ammo.addNoise(noise);
        const rules = ctx.cfg.squad.rules;
        ctx.systems.resource.addMorale(rules.panicMoraleBonus * 0.25);
        ctx.state.stats.gunshotAlerts++;

        if (this._projectiles) {
            const from = shooter.pos.clone(); from.y += 1.4;
            const to = target.pos.clone(); to.y += 1.1;
            this._projectiles.fire(from, target, to, { damage: 0, kind: 'bullet', speed: 120 });
        }
        const died = this._resolver.applyDamage(target, dmg, 'gun', shooter);
        if (died) this._resolver.grantLoot(target);

        this._attractEnemies(shooter.pos, noise);

        ctx.bus.emit(GameEvents.FIRED_SHOT, opDef.weapon, noise);
        ctx.bus.emit(GameEvents.UI_REFRESH);
        ctx.systems.world.flashAt(shooter.pos, new Color(226, 196, 132, 255));
        return { fired: true, reason: 'ok', damage: dmg };
    }

    /** 枪声吸引敌军 */
    private _attractEnemies(pos: Vec3, noise: number): void {
        const ctx = this._ctx;
        const bonus = ctx.systems.ammo.attractBonus();
        const radius = ctx.cfg.squad.rules.attractRadiusPerNoise * noise * (1 + bonus);
        const mgr = ctx.systems.battleMgr;
        if (!mgr) return;
        let attracted = 0;
        for (const e of mgr.enemies) {
            if (!e.alive) continue;
            if (Vec3.distance(e.pos, pos) > radius) continue;
            e.target = null;
            e.retargetCd = 0;
            e.moveTo(pos);
            attracted++;
        }
        if (attracted > 0) ctx.toast(`枪声惊动了 ${attracted} 名敌军！`, 'danger');
    }

    public get hasAmmo(): boolean { return this._ctx.systems.ammo.totalLeft() > 0; }

    public ammoText(): string {
        const list = this._ctx.systems.ammo.list();
        if (list.length === 0) return '';
        return list.map((a) => `${a.name} ${a.left}`).join('  ');
    }
}
