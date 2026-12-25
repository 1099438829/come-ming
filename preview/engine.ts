/**
 * preview/engine.ts
 * ---------------------------------------------------------------------------
 * 逻辑预览的游戏驱动器：**直接装配工程里真实的 systems/ 与 core/ 代码**，
 * 只把表现层（3D 世界、UI、音频、导航、NPC 代理）换成收集输出的桩。
 *
 * 因此预览里跑的时间推进、资源消耗、建造队列、科技研制、乡勇编练、弹药扣减、
 * 事件抽取与分支、袭扰调度与结算、任务进度、结局判定，全部是游戏本体逻辑。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../assets/scripts/core/GameContext';
import { GameEvents } from '../assets/scripts/core/GameEvents';
import { SaveSystem } from '../assets/scripts/core/SaveSystem';
import { createDefaultSettings, createNewState, makeNpcState } from '../assets/scripts/core/StateFactory';
import { GameStateData } from '../assets/scripts/core/GameState';

import { TimeSystem } from '../assets/scripts/systems/TimeSystem';
import { ResourceSystem } from '../assets/scripts/systems/ResourceSystem';
import { PopulationSystem } from '../assets/scripts/systems/PopulationSystem';
import { BuildingSystem } from '../assets/scripts/systems/BuildingSystem';
import { TechSystem } from '../assets/scripts/systems/TechSystem';
import { MilitarySystem } from '../assets/scripts/systems/MilitarySystem';
import { AmmoSystem } from '../assets/scripts/systems/AmmoSystem';
import { RenownSystem } from '../assets/scripts/systems/RenownSystem';
import { ModifierSystem } from '../assets/scripts/systems/ModifierSystem';
import { ConditionEvaluator } from '../assets/scripts/systems/ConditionEvaluator';
import { EffectApplier } from '../assets/scripts/systems/EffectApplier';
import { EventSystem } from '../assets/scripts/systems/EventSystem';
import { QuestSystem } from '../assets/scripts/systems/QuestSystem';
import { EndingSystem } from '../assets/scripts/systems/EndingSystem';
import { BattleSystem } from '../assets/scripts/systems/BattleSystem';
import { PreviewBattleManager } from './battle-adapter';
import { SfxDef } from '../assets/scripts/data/ConfigTypes';

/** 预览日志条目（含提示条） */
export interface FeedItem { day: number; hour: number; text: string; kind: string }
/** 待展示的随机事件 */
export interface PendingEvent { id: string; title: string; text: string; comment?: string; choices: { text: string; enabled: boolean; hint: string }[] }

const CONFIG_KEYS: { file: string; key: string }[] = [
    { file: 'balance', key: 'balance' }, { file: 'resources', key: 'resources' },
    { file: 'buildings', key: 'buildings' }, { file: 'techs', key: 'techs' },
    { file: 'units', key: 'units' }, { file: 'squad', key: 'squad' },
    { file: 'enemies', key: 'enemies' }, { file: 'waves', key: 'waves' },
    { file: 'npcs', key: 'npcs' }, { file: 'dialogues', key: 'dialogues' },
    { file: 'quests', key: 'quests' }, { file: 'events', key: 'events' },
    { file: 'endings', key: 'endings' }, { file: 'names', key: 'names' },
    { file: 'locale.zh', key: 'locale' }, { file: 'models', key: 'models' },
    { file: 'map', key: 'map' }, { file: 'audio', key: 'audio' },
];

/** 任意属性都返回可调用函数的桩，用于被逻辑层引用但预览不实现的表现层 */
function noopStub<T extends object>(extra: T): T {
    return new Proxy(extra, {
        get(target, prop: string) {
            if (prop in target) return (target as Record<string, unknown>)[prop];
            if (prop === 'then') return undefined;
            return (): undefined => undefined;
        },
    }) as T;
}

export class PreviewGame {
    public ctx = GameContext.I;
    public feed: FeedItem[] = [];
    public toasts: { text: string; kind: string; t: number }[] = [];
    public pendingEvent: PendingEvent | null = null;
    public endingId = '';
    public gameOver = '';
    public booted = false;
    /** 每推进一次就 +1，UI 据此重绘 */
    public revision = 0;

    private _seed = 1628;

    /* ------------------------------------------------------------ 启动 */

    /** 用打包进来的 18 张配置表启动（见 preview/main.ts 的静态 import） */
    public async boot(configs: { [k: string]: unknown }, seed = 1628): Promise<void> {
        const ctx = this.ctx;
        this._seed = seed;
        GameContext.reset();
        this.ctx = GameContext.I;
        const c = this.ctx;

        // 配置：直接注入 ConfigLoader（等价于 resources.load 全部完成）
        const bag: Record<string, unknown> = {};
        for (const it of CONFIG_KEYS) bag[it.key] = configs[it.file];
        const loader = c.configLoader as unknown as { configs: unknown; index: unknown; _loaded: boolean };
        loader.configs = bag;
        loader.index = buildIndex(bag as never);
        loader._loaded = true;

        c.settings = createDefaultSettings(c.cfg);
        c.rng.restore(seed, 0);
        c.state = createNewState(c.cfg, seed);
        c.state.seed = seed;
        c.worldReady = true;

        this._createSystems();
        this._initSystems();
        this._bindEvents();
        this._spawnNpcs();
        this._openingStory();
        this.booted = true;
        this.revision++;
        void ctx;
    }

    private _createSystems(): void {
        const c = this.ctx;
        const save = new SaveSystem();
        const systems: Record<string, unknown> = {
            save,
            modifier: new ModifierSystem(),
            cond: new ConditionEvaluator(),
            effect: new EffectApplier(),
            time: new TimeSystem(),
            resource: new ResourceSystem(),
            population: new PopulationSystem(),
            building: new BuildingSystem(),
            tech: new TechSystem(),
            military: new MilitarySystem(),
            ammo: new AmmoSystem(),
            renown: new RenownSystem(),
            event: new EventSystem(),
            quest: new QuestSystem(),
            ending: new EndingSystem(),
            battle: new BattleSystem(),
            audio: noopStub({ playSfx: (_id: string): void => { /* 预览静音 */ }, playMusic: (): void => { /* noop */ }, setMusicVolume: (): void => { /* noop */ }, setSfxVolume: (): void => { /* noop */ } }),
            nav: noopStub({ rebuild: (): void => { /* noop */ } }),
            world: noopStub({ applyQuality: (): void => { /* noop */ } }),
            // 战斗管理器换成预览实现：战术系统仍是工程里那个真实的 TacticsSystem，
            // 只是把 3D 战斗执行替换为图形战斗与真实数值结算（见 preview/battle-adapter.ts）
            battleMgr: new PreviewBattleManager(),
            ui: noopStub({ modalOpen: false, toast: (t: string, k: string): void => this._pushToast(t, k) }),
            npc: this._makeNpcStub(),
        };
        c.systems = systems as never;
    }

    /**
     * NPC 桩：直接操作 state.npcs 里的真实数据。
     * 3D 代理、寻路、状态机在 Creator 场景里，这里只保留与数值有关的部分，
     * 因此好感度、死亡连锁、NPC 出场条件等逻辑仍然真实生效。
     */
    private _makeNpcStub(): unknown {
        const self = this;
        return noopStub({
            agents: [] as unknown[],
            spawnAll(): void { /* 状态已在 state.npcs 中 */ },
            resetForNewGame(): void { /* noop */ },
            update(_dt: number): void { /* noop */ },
            aliveNpcs(): number { return self.ctx.state.npcs.filter((n) => n.alive).length; },
            stateOfDef(defId: string) { return self.ctx.state.npcs.find((n) => n.defId === defId); },
            changeAffinity(uid: string, delta: number): void {
                const st = self.ctx.state;
                const n = st.npcs.find((x) => x.uid === uid);
                if (!n) return;
                n.affinity = Math.max(-100, Math.min(100, n.affinity + delta));
                self.ctx.bus.emit(GameEvents.NPC_AFFINITY_CHANGED, uid, n.affinity);
            },
            arriveFixedNpc(defId: string): void {
                const st = self.ctx.state;
                if (st.npcs.some((n) => n.defId === defId)) return;
                const def = self.ctx.idx.npc.get(defId);
                if (!def) return;
                st.npcs.push(makeNpcState(`n${st.npcs.length + 1}_${defId}`, def, st.time.day));
                self.ctx.log(`${def.name}（${def.role}）来到了寨中。`, 'pop');
            },
            killNpc(uid: string, reason: string): void {
                const st = self.ctx.state;
                const n = st.npcs.find((x) => x.uid === uid);
                if (!n || !n.alive) return;
                n.alive = false; n.hp = 0; n.deathDay = st.time.day; n.deathReason = reason;
                st.stats.npcsDied++;
                const def = self.ctx.idx.npc.get(n.defId);
                const line = self.ctx.t('log', `log_${shortNpcKey(n.defId)}_dead`);
                self.ctx.log(line === `log_${shortNpcKey(n.defId)}_dead` ? `${n.name} 死了。${reason}` : line, 'pop');
                (def && def.deathChain) && self.ctx.systems.effect.apply(def.deathChain, `death:${n.defId}`);
                self.ctx.bus.emit(GameEvents.NPC_DIED, uid, reason);
            },
        });
    }

    private _initSystems(): void {
        const s = this.ctx.systems;
        s.save.init();
        s.modifier.init();
        s.time.init();
        s.resource.init();
        s.population.init();
        s.building.init();
        s.tech.init();
        s.military.init();
        s.ammo.init();
        s.renown.init();
        s.event.init();
        s.quest.init();
        s.ending.init();
        s.battle.init();
        s.battleMgr.init();
    }

    private _spawnNpcs(): void {
        const c = this.ctx;
        // presence !== 'start' 的 NPC 由各系统的每日判定触发 arriveFixedNpc
        for (const n of c.state.npcs) c.bus.emit(GameEvents.NPC_ARRIVED, n.uid);
    }

    private _openingStory(): void {
        const c = this.ctx;
        c.log(`${c.systems.time.reignYear}年，${c.systems.time.seasonName}。`, 'story');
        for (let i = 1; i <= 4; i++) c.log(c.t('tips', `opening_${i}`), 'story');
        this.feed = c.state.logs.slice();
    }

    /* ---------------------------------------------------------- 事件总线 */

    private _bindEvents(): void {
        const c = this.ctx;
        c.bus.on('toast', (text: string, kind: string) => this._pushToast(text, kind), this);
        c.bus.on(GameEvents.LOG_ADDED, () => { this.feed = c.state.logs.slice(-160); this.revision++; }, this);
        c.bus.on(GameEvents.EVENT_TRIGGERED, (id: string) => this._openEvent(id), this);
        c.bus.on(GameEvents.ENDING_REACHED, (id: string) => { this.endingId = id; this.revision++; }, this);
        c.bus.on(GameEvents.GAME_OVER, (reason: string) => { this.gameOver = reason; this.revision++; }, this);
        c.bus.on(GameEvents.BATTLE_START, () => this._onBattleStart(), this);
        c.bus.on(GameEvents.BATTLE_WARNING, () => { this.revision++; }, this);
    }

    private _pushToast(text: string, kind = 'info'): void {
        this.toasts.push({ text, kind, t: Date.now() });
        if (this.toasts.length > 4) this.toasts.shift();
        this.revision++;
    }

    /* ------------------------------------------------------------ 事件 */

    private _openEvent(id: string): void {
        const c = this.ctx;
        const def = c.idx.event.get(id) || c.systems.event.current;
        if (!def) return;
        const view = c.systems.event.availableChoices();
        this.pendingEvent = {
            id: def.id,
            title: def.title,
            text: def.text,
            comment: (def as { comment?: string }).comment,
            choices: view.map((v) => ({
                text: v.choice.text,
                enabled: v.enabled,
                hint: v.hint || '',
            })),
        };
        this.revision++;
    }

    public chooseEvent(i: number): void {
        const c = this.ctx;
        const before = c.systems.event.current;
        const choice = this.pendingEvent ? this.pendingEvent.choices[i] : null;
        c.systems.event.choose(i);
        if (choice && before) {
            const def = c.idx.event.get(before.id);
            const res = def && def.choices[i] ? def.choices[i].result : '';
            if (res) this._pushToast(res, 'story');
        }
        this.pendingEvent = null;
        this.revision++;
    }

    public dismissEvent(): void {
        this.ctx.systems.event.dismiss();
        this.pendingEvent = null;
        this.revision++;
    }

    /* ------------------------------------------------------------ 战斗 */

    private _onBattleStart(): void {
        const c = this.ctx;
        const b = c.state.battle;
        c.log(`敌军自 ${b.spawnId} 方向攻来：${b.waveName}。`, 'battle');
        this.revision++;
    }

    /** 预览里没有 3D 战场，守城用真实的 BattleSystem.autoResolve 结算 */
    public resolveBattle(): void {
        const c = this.ctx;
        const s = c.systems;
        if (!c.state.battle.active) return;
        const power = s.battle.enemyPower();
        const own = s.military.power() + s.building.defenseValue;
        c.log(`我军战力 ${Math.round(own)}，来敌 ${Math.round(power)}。`, 'battle');
        const result = s.battle.autoResolve();
        // 通知表现层播放战果（敌军溃散/寨破）
        c.bus.emit('battle_visual_end', result);
        this.revision++;
    }

    /** 开枪：真实扣弹药、加噪声、提高袭扰强度。返回是否成功击发 */
    public fireWeapon(weaponId: string): boolean {
        const c = this.ctx;
        const s = c.systems;
        const w = c.idx.weapon.get(weaponId);
        if (!w) return false;
        const op = c.cfg.squad.squad.find((o) => o.weapon === weaponId);
        const left = s.ammo.totalLeft();
        const ok = s.ammo.fire(weaponId, op ? op.name : '小队');
        if (!ok) {
            this._pushToast(s.ammo.totalLeft() <= 0 ? c.t('hud', 'ammo_empty') : '未能击发', 'ammo');
        } else {
            const now = s.ammo.totalLeft();
            this._pushToast(`枪声在山谷里滚出去。余弹 ${now}${now < left ? '' : ''}`, 'ammo');
        }
        this.revision++;
        return ok;
    }

    /* ---------------------------------------------------------- 时间推进 */

    /**
     * 推进一个游戏小时。
     * 返回是否真的推进了：有待决事件或已到结局时不推进（与正式游戏中
     * 「事件弹窗暂停时间」的行为一致）。
     */
    public stepHour(): boolean {
        const c = this.ctx;
        if (c.state.endingReached) return false;
        if (this.pendingEvent) return false;
        // 真实时间推进：HOUR_TICK / DAY_BEGIN / DAY_END 由 TimeSystem 广播，
        // 资源、人口、建造、科技、军事、弹药、事件、任务、袭扰、结局各自订阅并结算
        c.systems.time.advanceHours(1);
        // 战术冷却按游戏时辰推进（工程侧由 BattleManager.update(dt) 递减，此处等价换算）
        (c.systems.battleMgr as unknown as { update(ms: number): void }).update(
            (c.cfg.balance.time.secondsPerHour || 60) * 1000);
        this._checkNpcArrivals();
        this._checkCollapse();
        this.feed = c.state.logs.slice(-160);
        this.revision++;
        return true;
    }

    /** 推进 n 小时，遇到待决事件即停（真实玩法：事件弹窗会暂停时间） */
    public advanceHours(n: number): void {
        for (let i = 0; i < n; i++) {
            if (!this.stepHour()) break;
        }
    }

    /** 无视事件推进，供测试与「守到天明」在结算后继续 */
    public advanceHoursForce(n: number): void {
        for (let i = 0; i < n; i++) {
            const c = this.ctx;
            if (c.state.endingReached) break;
            this.pendingEvent = null;
            c.systems.event.dismiss();
            this.stepHour();
        }
    }

    public advanceOneDay(): void { this.advanceHours(24); }

    /** 守到天明 */
    public skipToMorning(): void {
        const c = this.ctx;
        let guard = 0;
        const target = c.cfg.balance.time.dayStartHour;
        // 已在清晨时先推一小时，保证「守到天明」必定推进
        if (c.state.time.hour === target) { if (!this.stepHour()) { this.revision++; return; } }
        while (c.state.time.hour !== target && guard++ < c.cfg.balance.time.hoursPerDay + 2) {
            if (!this.stepHour()) break;
        }
        this.revision++;
    }

    /**
     * NPC 出场：配置里 presence 为 conditional / eventual 的人物，
     * 按 arrival.dayMin + chance + condition 判定是否来到寨中。
     * 条件求值走真实的 ConditionEvaluator。
     */
    private _checkNpcArrivals(): void {
        const c = this.ctx;
        const day = c.state.time.day;
        if (c.state.time.hour !== c.cfg.balance.time.dayStartHour) return;
        for (const def of c.cfg.npcs.npcs) {
            if (def.presence === 'start') continue;
            if (c.state.npcs.some((n) => n.defId === def.id)) continue;
            const arr = def.arrival;
            if (!arr) continue;
            if (day < (arr.dayMin || 0)) continue;
            if (arr.condition && !c.systems.cond.check(arr.condition)) continue;
            if (arr.chance !== undefined && !c.rng.chance(arr.chance)) continue;
            c.systems.npc.arriveFixedNpc(def.id);
        }
    }

    /** 覆灭判定：结局系统已处理扶明/割据/出海/覆灭，这里只兜底人口归零 */
    private _checkCollapse(): void {
        const c = this.ctx;
        if (c.state.endingReached) return;
        if (c.state.population.total <= c.cfg.balance.ending.collapsePopulation) {
            c.state.endingReached = 'ending_fumie';
            c.state.endingDay = c.day;
            this.gameOver = c.t('ending', 'collapse_pop');
            c.bus.emit(GameEvents.GAME_OVER, this.gameOver);
        }
    }

    /* ---------------------------------------------------------- 玩家动作 */

    public build(slotId: string, defId: string): boolean {
        const ok = this.ctx.systems.building.startBuild(slotId, defId);
        this.revision++;
        return ok;
    }

    public research(techId: string): boolean {
        const ok = this.ctx.systems.tech.start(techId);
        this.revision++;
        return ok;
    }

    public train(unitId: string, count = 1): boolean {
        const ok = this.ctx.systems.military.train(unitId, count);
        this.revision++;
        return ok;
    }

    public setRation(id: string): void { this.ctx.systems.resource.setRation(id); this.revision++; }
    public inviteRefugees(): void {
        const c = this.ctx;
        if (!c.systems.resource.spend({ grain: 40 }, 1, 'invite')) {
            this._pushToast('粮食不足，出不了寨。', 'warn');
            return;
        }
        const bonus = c.systems.renown.refugeeBonus();
        const n = c.rng.int(3, 7) + Math.floor(bonus);
        c.systems.population.addRefugees(n, 'invite');
        this.revision++;
    }
    public acceptQuest(id: string): boolean { const ok = this.ctx.systems.quest.accept(id); this.revision++; return ok; }

    /* ------------------------------------------------------------ 读档 */

    public saveToLocal(): boolean { return this.ctx.systems.save.save(0); }
    public loadFromLocal(): GameStateData | null {
        const d = this.ctx.systems.save.load(0);
        if (d) { this.ctx.state = d; this.revision++; }
        return d;
    }
    public newGame(seed?: number): void {
        const c = this.ctx;
        this.endingId = ''; this.gameOver = ''; this.pendingEvent = null;
        this.feed = []; this.toasts = [];
        c.state = createNewState(c.cfg, seed ?? this._seed);
        c.rng.restore(c.state.seed, 0);
        c.systems.modifier.init();
        c.systems.resource.init();
        c.systems.population.init();
        c.systems.building.init();
        c.systems.tech.init();
        c.systems.military.init();
        c.systems.ammo.init();
        c.systems.renown.init();
        c.systems.ending.reset();
        c.systems.battle.reset();
        c.systems.battleMgr.reset();
        c.systems.time.resetClock();
        this._initSquadAmmo();
        this._openingStory();
        this.revision++;
    }
    private _initSquadAmmo(): void { this.ctx.bus.emit(GameEvents.NEW_GAME_STARTED); }
}

/* --------------------------------------------------------------- 工具 */

function shortNpcKey(defId: string): string { return defId.replace(/^npc_/, ''); }

function toMap<T extends { id: string }>(arr: T[]): Map<string, T> {
    const m = new Map<string, T>();
    for (const it of arr) m.set(it.id, it);
    return m;
}

/** 与 core/ConfigLoader.buildIndex 等价（该函数未导出，此处复刻） */
function buildIndex(c: Record<string, never>): unknown {
    const cfg = c as unknown as {
        buildings: { buildings: { id: string }[] }; techs: { techs: { id: string }[] };
        units: { units: { id: string }[] }; enemies: { enemies: { id: string }[] };
        waves: { waves: { id: string }[] }; npcs: { npcs: { id: string }[]; wanderers: { id: string }[] };
        dialogues: { dialogues: { id: string }[] }; quests: { quests: { id: string }[] };
        events: { events: { id: string }[] }; endings: { endings: { id: string }[] };
        resources: { resources: { id: string }[] };
        squad: { weapons: { id: string }[]; squad: { id: string }[]; ammoPools: { id: string }[]; tactics: { id: string }[] };
        models: { groups: { items: { id: string }[] }[] };
    };
    const model = new Map<string, { id: string }>();
    for (const g of cfg.models.groups) for (const it of g.items) model.set(it.id, it);
    return {
        building: toMap(cfg.buildings.buildings), tech: toMap(cfg.techs.techs),
        unit: toMap(cfg.units.units), enemy: toMap(cfg.enemies.enemies),
        wave: toMap(cfg.waves.waves), npc: toMap(cfg.npcs.npcs), wanderer: toMap(cfg.npcs.wanderers),
        dialogue: toMap(cfg.dialogues.dialogues), quest: toMap(cfg.quests.quests),
        event: toMap(cfg.events.events), ending: toMap(cfg.endings.endings),
        resource: toMap(cfg.resources.resources), weapon: toMap(cfg.squad.weapons),
        operator: toMap(cfg.squad.squad), ammoPool: toMap(cfg.squad.ammoPools),
        tactic: toMap(cfg.squad.tactics), model,
    };
}

export { SfxDef };
