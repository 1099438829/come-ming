/**
 * battle/UnitFactory.ts
 * ---------------------------------------------------------------------------
 * 单位生成：把状态里的乡勇数量、特战小队成员、敌军波次组合生成 3D 单位。
 * 性能控制：单位数受 balance.battle.maxConcurrentEnemies 与画质档位限制。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { WaveDef } from '../data/ConfigTypes';
import { UnitAgent, UnitSide, statsFromUnit, statsFromOperator, statsFromEnemy } from './UnitAgent';

export class UnitFactory {
    private _ctx = GameContext.I;

    /** 生成我方全部乡勇 */
    public spawnAllies(parent: Node): UnitAgent[] {
        const ctx = this._ctx;
        const layout = ctx.systems.world.layout;
        const out: UnitAgent[] = [];
        const composition = ctx.systems.military.composition();
        const maxAgents = ctx.systems.world.quality.maxAgents;
        let index = 0;

        for (const item of composition) {
            const n = Math.min(item.count, Math.max(0, maxAgents - out.length));
            for (let i = 0; i < n; i++) {
                const stats = statsFromUnit(item.def.id);
                if (!stats) continue;
                const p = layout.defenseSlot(index, Math.max(6, composition.length * 2));
                out.push(new UnitAgent('ally', item.def.id, stats, p, parent));
                index++;
            }
        }
        return out;
    }

    /** 生成特战小队（始终 5 人） */
    public spawnSquad(parent: Node): UnitAgent[] {
        const ctx = this._ctx;
        const layout = ctx.systems.world.layout;
        const out: UnitAgent[] = [];
        ctx.state.squad.forEach((m, i) => {
            if (!m.alive) return;
            const stats = statsFromOperator(m.id);
            if (!stats) return;
            stats.hp = m.hp;
            stats.ranged = true;
            const p = layout.squadSlot(i);
            const a = new UnitAgent('squad', m.id, stats, p, parent);
            a.isSquad = true;
            a.squadId = m.id;
            a.attackCd = 0.5;
            out.push(a);
        });
        return out;
    }

    /** 生成一波敌军 */
    public spawnEnemies(wave: WaveDef, spawnId: string, countMul: number, parent: Node): UnitAgent[] {
        const ctx = this._ctx;
        const layout = ctx.systems.world.layout;
        const base = layout.spawnPos(spawnId);
        const out: UnitAgent[] = [];
        const maxEnemies = Math.min(
            ctx.cfg.balance.battle.maxConcurrentEnemies,
            ctx.systems.world.quality.maxAgents,
        );
        const scale = ctx.systems.battle.scaleFactor();
        const hpMul = Math.max(0.6, 0.85 + scale * 0.15);
        const atkMul = Math.max(0.6, 0.8 + scale * 0.2);

        for (const c of wave.compose) {
            const n = Math.max(1, Math.round(c.count * countMul));
            for (let k = 0; k < n; k++) {
                if (out.length >= maxEnemies) return out;
                const stats = statsFromEnemy(c.enemy, hpMul, atkMul);
                if (!stats) continue;
                const jitter = new Vec3(
                    base.x + (ctx.rng.next() - 0.5) * 5,
                    base.y,
                    base.z + (ctx.rng.next() - 0.5) * 5,
                );
                out.push(new UnitAgent('enemy', c.enemy, stats, jitter, parent));
            }
        }
        return out;
    }

    /** 生成单个敌军（增援、事件） */
    public spawnEnemyAt(enemyId: string, pos: Vec3, parent: Node): UnitAgent | null {
        const ctx = this._ctx;
        const scale = ctx.systems.battle.scaleFactor();
        const stats = statsFromEnemy(enemyId, Math.max(0.6, 0.85 + scale * 0.15), Math.max(0.6, 0.8 + scale * 0.2));
        if (!stats) return null;
        return new UnitAgent('enemy', enemyId, stats, pos, parent);
    }

    public static sideName(side: UnitSide): string {
        return side === 'enemy' ? '敌军' : (side === 'squad' ? '小队' : '乡勇');
    }
}
