/**
 * battle/TrapSystem.ts
 * ---------------------------------------------------------------------------
 * 陷阱系统：壕沟、拒马、陷坑。敌军接近时触发伤害与减速。
 * 「弓弩陷阱优先」的核心一环：不消耗弹药即可有效削弱敌军。
 * ---------------------------------------------------------------------------
 */
import { Color, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UnitAgent } from './UnitAgent';
import { CombatResolver } from './CombatResolver';

interface TrapInstance {
    id: string;
    kind: string;
    pos: Vec3;
    radius: number;
    damage: number;
    used: boolean;
    rearmCd: number;
}

export class TrapSystem {
    private _ctx = GameContext.I;
    private _traps: TrapInstance[] = [];
    private _resolver = new CombatResolver();

    /** 战斗开始时依据已建成的陷阱布置 */
    public setup(): void {
        const ctx = this._ctx;
        this._traps.length = 0;
        const kinds = ctx.systems.building.traps();
        const wallRadius = ctx.cfg.map.camp.wallRadius;
        const total = Math.max(8, kinds.reduce((s, x) => s + x.count, 0));
        let idx = 0;

        for (const k of kinds) {
            const def = ctx.idx.building.get(k.kind);
            if (!def) continue;
            for (let i = 0; i < k.count; i++) {
                const a = (idx / total) * Math.PI * 2 + 0.2;
                const r = wallRadius + (k.kind === 'ditch' ? 1.4 : 0.8);
                this._traps.push({
                    id: `${k.kind}_${idx}`,
                    kind: k.kind,
                    pos: new Vec3(Math.cos(a) * r, 0, Math.sin(a) * r),
                    radius: k.kind === 'ditch' ? 2.6 : 1.6,
                    damage: this._damageOf(k.kind, def.wallValue || 0),
                    used: false,
                    rearmCd: 0,
                });
                idx++;
            }
        }
    }

    private _damageOf(kind: string, wallValue: number): number {
        const base = kind === 'trap_pit' ? 22 : (kind === 'cheval' ? 12 : 8);
        const power = 1 + this._ctx.systems.modifier.get('trapPower');
        return (base + wallValue * 0.6) * power;
    }

    /** 每帧检测触发 */
    public update(dt: number, enemies: UnitAgent[]): void {
        const ctx = this._ctx;
        const color = new Color(196, 158, 96, 255);
        for (const t of this._traps) {
            if (t.used) {
                t.rearmCd -= dt;
                if (t.rearmCd <= 0) t.used = false;
                continue;
            }
            for (const e of enemies) {
                if (!e.alive) continue;
                if (Vec3.distance(e.pos, t.pos) > t.radius) continue;
                const dmg = t.damage * (1 + ctx.systems.modifier.get('trap'));
                const died = this._resolver.applyDamage(e, dmg, 'trap', null);
                ctx.bus.emit(GameEvents.TRAP_TRIGGERED, t.kind, t.pos);
                ctx.systems.world.flashAt(t.pos, color);
                if (died) this._resolver.grantLoot(e);
                if (t.kind !== 'trap_pit') e.nav.speed = Math.max(0.5, e.stats.speed * 0.45);
                t.used = true;
                t.rearmCd = t.kind === 'trap_pit' ? 9999 : 4;
                break;
            }
        }
    }

    public get count(): number { return this._traps.length; }

    public clear(): void { this._traps.length = 0; }

    /** 对敌军的减速恢复 */
    public restore(enemies: UnitAgent[]): void {
        for (const e of enemies) {
            if (e.alive) e.nav.speed = e.stats.speed;
        }
    }
}
