/**
 * systems/EffectApplier.ts
 * ---------------------------------------------------------------------------
 * 统一效果解释器。所有配置表（建筑/科技/事件/对话/任务/NPC 死亡连锁）里的
 * effects 数组都由这里执行，实现「数据驱动」。
 *
 * 硬规则在此强制：弹药不可再生——任何正向 ammo 效果都会被拒绝并记日志。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { Effect } from '../data/ConfigTypes';
import { Logger } from '../core/Logger';

export interface ApplyResult { applied: number; rejected: string[] }

export class EffectApplier {
    private _ctx = GameContext.I;

    public init(): void { /* 无状态 */ }

    /** 执行一组效果 */
    public apply(effects: Effect[] | undefined | null, source = 'unknown'): ApplyResult {
        const res: ApplyResult = { applied: 0, rejected: [] };
        if (!effects || effects.length === 0) return res;
        for (const e of effects) {
            if (this.applyOne(e, source)) res.applied++;
            else res.rejected.push(e.type);
        }
        return res;
    }

    /** 执行单条效果，返回是否生效 */
    public applyOne(e: Effect, source = 'unknown'): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        if (!st || !e) return false;
        const num = typeof e.value === 'number' ? e.value : 0;

        switch (e.type) {
            case 'resource':
                return ctx.systems.resource.add(e.target || '', num, source);

            case 'morale':
                ctx.systems.resource.addMorale(num);
                return true;

            case 'moralePerDay':
            case 'produceMul':
            case 'capacity':
            case 'craftSpeed':
            case 'healRate':
            case 'sicknessReduce':
            case 'sicknessChance':
            case 'refugeeChance':
            case 'refugeeSize':
            case 'tradeRate':
            case 'techSpeed':
            case 'militiaPower':
            case 'trainSpeed':
            case 'storageLossReduce':
            case 'corruptionReduce':
            case 'armsCraft':
            case 'warningHours':
            case 'rangeBonus':
            case 'gateHp':
            case 'wallTier':
            case 'wallHpMul':
            case 'buildSpeed':
            case 'arrowDamage':
            case 'cannonDamage':
            case 'trapPower':
            case 'noisePerBattle':
            case 'noiseMul':
            case 'droughtReduce':
            case 'sicknessReduce2':
            case 'jobs':
            case 'defense':
            case 'trainCap':
            case 'trap':
            case 'unitUnlock':
            case 'unlockBuilding':
            case 'unlockUnit':
            case 'tradeUnlock':
                return this._modifier(e, num);

            case 'renown':
                ctx.systems.renown.add(num, e.target);
                return true;

            case 'affinity': {
                const npc = st.npcs.find((n) => n.defId === e.target && n.alive);
                if (!npc) return false;
                ctx.systems.npc.changeAffinity(npc.uid, num);
                return true;
            }

            case 'flag':
                st.flags[e.target || ''] = e.value === undefined ? true : e.value;
                ctx.bus.emit(GameEvents.UI_REFRESH);
                return true;

            case 'counter':
                ctx.systems.battle.addCounter(e.target || '', num);
                return true;

            case 'recruit':
                ctx.systems.population.addRefugees(num, source);
                return true;

            case 'populationLoss':
                ctx.systems.population.kill(num, source);
                return true;

            case 'unit':
                return ctx.systems.military.addUnit(e.target || '', num);

            case 'ammo': {
                // ★ 硬规则：弹药只减不增
                if (num > 0) {
                    Logger.w('[硬规则] 拒绝正向弹药补给（弹药不可再生）', e.target, num, '来源:', source);
                    return false;
                }
                return ctx.systems.ammo.consume(e.target || '', -num, source);
            }

            case 'noise':
                ctx.systems.ammo.addNoise(num);
                return true;

            case 'battle': {
                const delay = e.delayHours || 0;
                return ctx.systems.battle.scheduleWave(e.target || '', num || 1, delay, source);
            }

            case 'battleDamage':
                ctx.systems.battle.damageEnemies(num, source);
                return true;

            case 'building':
                return ctx.systems.building.grantBuilding(e.target || '', source);

            case 'damageBuilding':
                return ctx.systems.building.damageByDef(e.target || '', num);

            case 'techProgress':
                return ctx.systems.tech.addProgress(e.target || '', num);

            case 'time':
                ctx.systems.time.advanceHours(num);
                return true;

            case 'ration':
                ctx.systems.resource.setRation(e.target || '');
                return true;

            case 'debt':
                st.counters['debt'] = (st.counters['debt'] || 0) + num;
                return true;

            case 'log': {
                const key = e.target || '';
                const text = ctx.t('log', key);
                ctx.log(text, 'story');
                return true;
            }

            case 'endingScore': {
                const id = e.target || '';
                st.endingScore[id] = (st.endingScore[id] || 0) + num;
                return true;
            }

            case 'dialogue':
                ctx.bus.emit(GameEvents.DIALOGUE_START, e.target, '');
                return true;

            default:
                Logger.w('未知效果类型，按永久修饰器处理:', e.type);
                return this._modifier(e, num);
        }
    }

    /** 修饰器类效果：带 hours/days 为限时，否则永久 */
    private _modifier(e: Effect, num: number): boolean {
        const mod = this._ctx.systems.modifier;
        const hours = e.hours !== undefined ? e.hours : (e.days !== undefined ? e.days * this._ctx.cfg.balance.time.hoursPerDay : 0);
        if (hours > 0) mod.addTimed(e.type + (e.target ? `:${e.target}` : ''), num, hours, 'effect');
        else mod.grantPermanent(e.type, e.target, num);
        mod.markDirty();
        return true;
    }
}
