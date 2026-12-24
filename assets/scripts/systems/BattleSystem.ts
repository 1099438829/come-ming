/**
 * systems/BattleSystem.ts
 * ---------------------------------------------------------------------------
 * 战斗规则层：威胁调度（何时来、来多少、从哪来）、预警、开战与结算。
 * 具体的 3D 单位生成与即时战斗演算在 battle/BattleManager.ts。
 *
 * 设计要点：弓弩与陷阱优先；热武器有代价（弹药 + 枪声 → 更多敌军）。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { WaveDef } from '../data/ConfigTypes';
import { clamp } from './ResourceSystem';

export type BattleResult = 'victory' | 'defeat' | 'retreat';

export class BattleSystem {
    private _ctx = GameContext.I;
    /** 事件/效果排队的延迟波次 */
    private _pendingWaves: { waveId: string; atHour: number }[] = [];

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
    }

    public reset(): void { this._pendingWaves = []; }

    public get active(): boolean { return this._ctx.state.battle.active; }
    public get state(): GameContext['state']['battle'] { return this._ctx.state.battle; }

    /* -------------------------------------------------------- 威胁调度 */

    /** 下一次来袭的天数 */
    public get nextRaidDay(): number { return this._ctx.state.battle.nextRaidDay; }

    public hoursUntilRaid(): number {
        const st = this._ctx.state;
        return Math.max(0, (st.battle.nextRaidDay - st.time.day) * this._ctx.cfg.balance.time.hoursPerDay
            + (this._ctx.cfg.balance.time.hoursPerDay - st.time.hour));
    }

    /** 当前可用最高波次阶级（随声望与天数增长） */
    public maxTier(): number {
        const ctx = this._ctx;
        const st = ctx.state;
        const sched = ctx.cfg.waves.schedule;
        let tier = 1;
        for (const t of sched.tierByRenown) if (st.renown >= t.renownMin) tier = Math.max(tier, t.maxTier);
        tier += Math.floor(st.time.day / 10) * sched.tierGrowthPer10Days;
        return clamp(tier, 1, 5);
    }

    /** 抽取一次来袭波次 */
    public rollWave(): WaveDef | null {
        const ctx = this._ctx;
        const st = ctx.state;
        const maxTier = this.maxTier();
        const pool: WaveDef[] = [];
        for (const w of ctx.cfg.waves.waves) {
            if (w.noiseTriggered) continue;
            if (w.nightOnly && !ctx.systems.time.isNight) continue;
            if (w.tier > maxTier) continue;
            if (w.id === 'reinforce') continue;
            pool.push(w);
        }
        if (pool.length === 0) return ctx.idx.wave.get('wave_scout') || null;
        // 粮尽则易引发饥民围寨
        const grainPerPop = st.resources['grain'] / Math.max(1, st.population.total);
        const mob = ctx.idx.wave.get('wave_mob');
        if (mob && grainPerPop < ctx.cfg.waves.schedule.mobWhenGrainLow.grainPerPop
            && ctx.rng.chance(ctx.cfg.waves.schedule.mobWhenGrainLow.chance)) {
            return mob;
        }
        return ctx.rng.weighted(pool, (w) => w.tier * 10) || pool[0];
    }

    /** 排队一个延迟波次（事件效果用） */
    public scheduleWave(waveId: string, count: number, delayHours: number, source = ''): boolean {
        const ctx = this._ctx;
        const def = ctx.idx.wave.get(waveId);
        if (!def) return false;
        if (delayHours > 0) {
            this._pendingWaves.push({ waveId, atHour: ctx.state.time.totalHours + delayHours });
            return true;
        }
        if (this.active) {
            // 战斗中直接增援
            ctx.bus.emit(GameEvents.BATTLE_WAVE_SPAWNED, waveId, count);
            return true;
        }
        return this.warnWave(waveId, source);
    }

    /** 发出预警：敌军将至 */
    public warnWave(waveId: string, source = ''): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = ctx.idx.wave.get(waveId);
        if (!def) return false;
        if (st.battle.active) return false;
        const hours = Math.max(1, def.warningHours - ctx.systems.modifier.get('warningHours', undefined, 0));
        st.battle.waveId = waveId;
        st.battle.waveName = def.name;
        st.battle.spawnId = def.spawn;
        st.battle.warningHoursLeft = hours;
        st.battle.enemiesTotal = this.enemyCountOf(def);
        st.battle.enemiesKilled = 0;
        ctx.bus.emit(GameEvents.BATTLE_WARNING, waveId, hours);
        ctx.log(`哨楼来报：${def.name}，约 ${hours} 时辰后至${source ? '（' + source + '）' : ''}。`, 'danger');
        ctx.toast(ctx.fmt('hud', 'battle_warning') + '：' + def.name, 'danger');
        return true;
    }

    /** 波次敌军总数（含规模缩放） */
    public enemyCountOf(def: WaveDef): number {
        const ctx = this._ctx;
        let n = 0;
        for (const c of def.compose) n += c.count;
        return Math.round(n * this.scaleFactor());
    }

    /** 规模系数：随天数、声望、枪声噪声、escalation 增长 */
    public scaleFactor(): number {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.battle;
        const byDay = 1 + st.time.day * b.scalingByDay;
        const byRenown = ctx.systems.renown.threatMul();
        const byNoise = 1 + ctx.systems.ammo.attractBonus();
        const byEsc = clamp(st.battle.escalation, 1, b.maxEscalation);
        const season = ctx.systems.time.seasonMod.raid;
        return clamp(byDay * byRenown * byNoise * byEsc * season, 0.5, 3.5);
    }

    /* -------------------------------------------------------- 战斗流程 */

    /** 开战 */
    public startBattle(): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.battle;
        const def = ctx.idx.wave.get(st.battle.waveId);
        if (!def) return false;
        st.battle.active = true;
        st.battle.warningHoursLeft = 0;
        st.battle.hoursElapsed = 0;
        st.battle.enemiesKilled = 0;
        st.battle.enemiesTotal = this.enemyCountOf(def);
        st.battle.gateMaxHp = b.gateHpBase + ctx.systems.modifier.get('gateHp', undefined, 0);
        st.battle.campMaxHp = b.campHpBase + ctx.systems.modifier.get('defense', undefined, 0) * 6;
        if (st.battle.gateHp <= 0) st.battle.gateHp = st.battle.gateMaxHp;
        if (st.battle.campHp <= 0) st.battle.campHp = st.battle.campMaxHp;
        st.flags['battle_active'] = true;
        ctx.bus.emit(GameEvents.BATTLE_START, st.battle.waveId, def);
        ctx.log(`${def.name}——攻城！`, 'danger');
        return true;
    }

    /** 由 BattleManager 在战斗结束时调用 */
    public finishBattle(result: BattleResult): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const b = ctx.cfg.balance.battle;
        const def = ctx.idx.wave.get(st.battle.waveId);
        st.battle.active = false;
        st.flags['battle_active'] = false;
        st.battle.lastResult = result;
        st.battle.warningHoursLeft = 0;

        if (result === 'victory') {
            st.stats.battlesWon++;
            if (def && def.id.indexOf('jin') >= 0 || (def && def.name.indexOf('后金') >= 0)) st.stats.jinBattlesWon++;
            st.battle.enemiesKilled = st.battle.enemiesTotal;
            ctx.systems.resource.addMorale(b.victoryMoraleBonus);
            ctx.systems.renown.add(6);
            this.addCounter('battlesWon', 1);
            if (def && def.id.indexOf('jin') >= 0) this.addCounter('jinBattlesWon', 1);
            this._grantLoot();
            ctx.log(ctx.t('log', 'log_battle_won'), 'battle');
            ctx.toast(ctx.t('battle', 'victory'), 'good');
        } else if (result === 'retreat') {
            st.stats.battlesLost++;
            this.addCounter('battlesLost', 1);
            const lose = Math.floor(st.population.soldiers * b.retreatLoseRatio);
            ctx.systems.population.loseSoldier(lose);
            ctx.systems.resource.addMorale(-8);
            ctx.log('退守内寨。外墙丢了，人还在。', 'battle');
        } else {
            st.stats.battlesLost++;
            this.addCounter('battlesLost', 1);
            ctx.systems.resource.addMorale(-b.defeatMoralePenalty);
            const dead = Math.max(1, Math.floor(st.population.soldiers * 0.45));
            ctx.systems.population.loseSoldier(dead);
            ctx.systems.population.kill(Math.max(1, Math.floor(st.population.total * 0.15)), '城破');
            ctx.systems.renown.add(-10);
            ctx.log(ctx.t('log', 'log_battle_lost'), 'danger');
            ctx.toast(ctx.t('battle', 'defeat'), 'danger');
            st.battle.campHp = Math.max(1, Math.floor(st.battle.campMaxHp * 0.25));
            st.battle.gateHp = Math.max(1, Math.floor(st.battle.gateMaxHp * 0.25));
        }

        // 下一波排期 + 强度递增
        const gap = ctx.rng.int(b.raidIntervalDays[0], b.raidIntervalDays[1]);
        st.battle.nextRaidDay = st.time.day + gap;
        st.battle.escalation = clamp(st.battle.escalation + b.escalationPerRaid, 1, b.maxEscalation);
        ctx.bus.emit(GameEvents.BATTLE_END, result, st.battle.waveId);
    }

    /** 战利品 */
    private _grantLoot(): void {
        const ctx = this._ctx;
        const b = ctx.cfg.balance.battle;
        const mul = 1 + ctx.state.battle.escalation * 0.3;
        for (const res in b.loot) {
            const r = b.loot[res];
            const v = Math.round(ctx.rng.rangeInt(r) * mul);
            if (v > 0) ctx.systems.resource.add(res, v, 'loot');
        }
        ctx.log('清扫战场，缴获了些粮铁。', 'battle');
    }

    /** 对敌方全体造成伤害（事件效果） */
    public damageEnemies(damage: number, source = ''): void {
        const ctx = this._ctx;
        if (!ctx.state.battle.active) return;
        ctx.bus.emit('battle_player_damage', damage, source);
    }

    /** 计数器 */
    public addCounter(key: string, v: number): void {
        const st = this._ctx.state;
        if (!key) return;
        if (st.counters[key] !== undefined || !(key in (st.stats as unknown as { [k: string]: number }))) {
            st.counters[key] = (st.counters[key] || 0) + v;
        }
    }

    /** 自动结算（战力悬殊时可跳过即时战斗） */
    public autoResolve(): BattleResult {
        const ctx = this._ctx;
        const mine = ctx.systems.military.power() * ctx.cfg.balance.battle.autoResolvePowerFactor;
        const theirs = this.enemyPower();
        if (mine >= theirs * 1.35) return 'victory';
        if (theirs >= mine * 1.6) return 'defeat';
        return ctx.rng.chance(clamp(mine / Math.max(1, theirs), 0.1, 0.9)) ? 'victory' : 'defeat';
    }

    /** 敌军战力评估 */
    public enemyPower(): number {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = ctx.idx.wave.get(st.battle.waveId);
        if (!def) return 0;
        const scale = this.scaleFactor();
        let p = 0;
        for (const c of def.compose) {
            const e = ctx.idx.enemy.get(c.enemy);
            if (!e) continue;
            p += c.count * scale * (e.atk * 1.2 + e.hp * 0.25 + e.def * 1.4) * (1 + e.range * 0.04);
        }
        return Math.round(p);
    }

    /* -------------------------------------------------------- 时钟回调 */

    private _onHourTick(): void {
        const ctx = this._ctx;
        const st = ctx.state;

        // 延迟波次
        if (this._pendingWaves.length > 0) {
            for (let i = this._pendingWaves.length - 1; i >= 0; i--) {
                if (st.time.totalHours >= this._pendingWaves[i].atHour) {
                    const w = this._pendingWaves[i];
                    this._pendingWaves.splice(i, 1);
                    this.warnWave(w.waveId, '风声走漏');
                }
            }
        }

        // 预警倒计时
        if (!st.battle.active && st.battle.warningHoursLeft > 0) {
            st.battle.warningHoursLeft -= 1;
            if (st.battle.warningHoursLeft <= 0) {
                this.startBattle();
            }
        }
        if (st.battle.active) st.battle.hoursElapsed += 1;
    }

    private _onDayBegin(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const sched = ctx.cfg.waves.schedule;

        if (st.battle.active || st.battle.warningHoursLeft > 0) return;
        if (st.time.day < sched.firstRaidDay) return;

        if (st.time.day >= st.battle.nextRaidDay) {
            const w = this.rollWave();
            if (w) {
                this.warnWave(w.id);
            } else {
                st.battle.nextRaidDay = st.time.day + 2;
            }
        }

        // 寨墙自然缓慢修复（有人力时）
        if (!st.battle.active) {
            const repair = ctx.state.population.able * 0.4;
            st.battle.campHp = Math.min(st.battle.campMaxHp, st.battle.campHp + repair);
            if (st.battle.gateHp > 0) st.battle.gateHp = Math.min(st.battle.gateMaxHp, st.battle.gateHp + repair * 0.5);
        }
    }
}
