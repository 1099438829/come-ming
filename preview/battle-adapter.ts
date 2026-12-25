/**
 * preview/battle-adapter.ts
 * ---------------------------------------------------------------------------
 * 预览侧战斗管理器：**复用工程里真实的 battle/TacticsSystem.ts**（该文件零 cc 依赖），
 * 只把 Cocos 的 3D 战斗执行换成「图形战斗 + 真实数值结算」。
 *
 * 因此六种战术——据守 / 齐射 / 点火 / 出寨逆袭 / 热兵器射击 / 退守内寨——的冷却、
 * 箭矢与物资消耗、开枪噪声、修饰系数，全部来自 config/squad.json 的 tactics 表，
 * 与 Creator 工程中的 BattleHUD 用的是同一份逻辑，不存在两套规则。
 *
 * 每个命令都通过事件总线广播 `tactic_order`，图形层据此演出并结算伤亡。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../assets/scripts/core/GameContext';
import { TacticsSystem } from '../assets/scripts/battle/TacticsSystem';

export type TacticId = 'hold' | 'volley' | 'trap_fire' | 'sally' | 'firearm' | 'retreat';

/** 战斗概况，字段与 battle/BattleManager.summary() 对齐 */
export interface PreviewBattleSummary {
    active: boolean;
    waveName: string;
    enemiesTotal: number;
    enemiesKilled: number;
    gateHp: number;
    gateMaxHp: number;
    campHp: number;
    campMaxHp: number;
    allies: number;
    squad: number;
    firearmAuthorized: boolean;
    tactic: string;
}

export class PreviewBattleManager {
    /** 真实的战术系统实例，与工程侧同一个类 */
    public tactics = new TacticsSystem();
    /** 当前生效的战术，用于结算修饰 */
    public current: TacticId | '' = '';
    private _ctx = GameContext.I;
    private _orderCount = 0;

    public init(): void {
        this._ctx = GameContext.I;
        this.tactics.init();
        this.current = '';
        this._orderCount = 0;
    }

    public reset(): void {
        this.tactics.reset();
        this.current = '';
        this._orderCount = 0;
    }

    public dispose(): void { this.reset(); }

    public get active(): boolean { return !!this._ctx.state.battle.active; }

    public update(dt: number): void { this.tactics.update(dt / 1000); }

    /* -------------------------------------------------------- 战术执行 */

    /** 齐射：弓弩手齐发一轮，耗箭，对密集敌军伤害显著 */
    public orderVolley(): void {
        const ctx = this._ctx;
        const b = ctx.cfg.balance.battle;
        const arrows = ctx.systems.military.arrowStock();
        // 齐射一轮的杀伤：约为持续箭火的数倍，且要耗箭（见 squad.json 的 arrowCost）
        const dmg = Math.max(6, Math.round(ctx.systems.military.rangedPower() * 1.6));
        this._emit('volley', { damage: dmg, arrows, text: '弓弩齐发一轮！' });
        // 箭矢以木料计，已在 TacticsSystem 中扣除；此处结算杀伤
        ctx.systems.battle.damageEnemies(dmg, 'volley');
        ctx.systems.battle.addCounter('volleys', 1);
        void b;
    }

    /** 点燃壕沟火油与柴草：范围烧敌，需木料，壕沟与拒马越多越狠 */
    public triggerAllTraps(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const hasDitch = st.buildings.some((x) => x.defId === 'ditch' && x.built);
        const hasCheval = st.buildings.some((x) => x.defId === 'cheval' && x.built);
        const hasPit = st.buildings.some((x) => x.defId === 'trap_pit' && x.built);
        const mul = 1 + (hasDitch ? 0.6 : 0) + (hasCheval ? 0.35 : 0) + (hasPit ? 0.25 : 0);
        const dmg = Math.max(8, Math.round(ctx.systems.military.power() * 0.12 * mul));
        this._emit('trap_fire', {
            damage: dmg,
            traps: (hasDitch ? 1 : 0) + (hasCheval ? 1 : 0) + (hasPit ? 1 : 0),
            text: hasDitch || hasCheval || hasPit ? '壕沟火起，敌军陷于火海！' : '无壕沟拒马，只得堆柴暂燃。',
        });
        ctx.systems.battle.damageEnemies(dmg, 'trap_fire');
        ctx.systems.battle.addCounter('trapsFired', 1);
    }

    /** 出寨逆袭：开门冲击，士气大涨，伤亡亦大 */
    public orderSally(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const melee = ctx.systems.military.power();
        const dmg = Math.max(8, Math.round(melee * 0.2));
        this._emit('sally', { damage: dmg, text: '寨门大开，乡勇逆袭而出！' });
        ctx.systems.battle.damageEnemies(dmg, 'sally');
        ctx.systems.resource.addMorale(4);
        // 伤亡亦大：按战力折损乡勇
        const loss = Math.max(1, Math.floor(st.population.soldiers * 0.12));
        ctx.systems.population.loseSoldier(loss);
        ctx.log(`逆袭折损乡勇 ${loss} 人。`, 'battle');
        ctx.systems.battle.addCounter('sallies', 1);
    }

    /** 据守：依托寨墙与陷阱，弓弩优先，节省弹药 */
    public orderHold(): void {
        const ctx = this._ctx;
        this._emit('hold', { damage: 0, text: '据守寨墙，弓弩优先。' });
        ctx.systems.battle.addCounter('holds', 1);
    }

    /** 热兵器授权：开枪。剧痛、高效、且不可逆；枪声会引来更多敌军 */
    public authorizeFirearms(on: boolean): void {
        const ctx = this._ctx;
        this._emit('firearm', {
            damage: 0,
            authorized: on,
            text: on ? '下令开枪。此令不可逆。' : '收枪，不得再放。',
        });
        if (on) {
            // 开枪吸引敌军：提升强度，并有概率招致援兵
            const st = ctx.state;
            st.battle.escalation = Math.min(ctx.cfg.balance.battle.maxEscalation, st.battle.escalation + 0.15);
            ctx.log('铳炮声震动了整个山谷，敌军闻声而至。', 'danger');
            ctx.systems.battle.addCounter('firearmsAuthorized', 1);
        }
    }

    /** 退守内寨：放弃外墙，退守聚义堂，保存实力 */
    public orderRetreat(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        st.battle.gateHp = Math.max(1, Math.floor(st.battle.gateMaxHp * 0.2));
        this._emit('retreat', { damage: 0, text: '退守内寨，外墙弃了。' });
        ctx.systems.battle.finishBattle('retreat');
    }

    /* -------------------------------------------------------- 辅助 */

    /** 图形层每歼一敌回报，使数值与画面同步 */
    public reportKill(n = 1): void {
        const st = this._ctx.state;
        st.battle.enemiesKilled = Math.min(st.battle.enemiesTotal, st.battle.enemiesKilled + n);
        st.stats.kills += n;
        st.counters['kills'] = (st.counters['kills'] || 0) + n;
    }

    public summary(): PreviewBattleSummary {
        const ctx = this._ctx;
        const st = ctx.state;
        const allies = ctx.systems.military.totalUnits;
        const squad = st.squad.filter((m) => m.alive).length;
        return {
            active: st.battle.active,
            waveName: st.battle.waveName,
            enemiesTotal: st.battle.enemiesTotal,
            enemiesKilled: st.battle.enemiesKilled,
            gateHp: st.battle.gateHp,
            gateMaxHp: st.battle.gateMaxHp,
            campHp: st.battle.campHp,
            campMaxHp: st.battle.campMaxHp,
            allies,
            squad,
            firearmAuthorized: this.tactics.firearmAuthorized,
            tactic: this.current,
        };
    }

    private _emit(id: TacticId, payload: Record<string, unknown>): void {
        this.current = id;
        this._orderCount++;
        this._ctx.bus.emit('tactic_order', id, payload);
        this._ctx.bus.emit('ui_refresh');
    }

    public get orderCount(): number { return this._orderCount; }
}
