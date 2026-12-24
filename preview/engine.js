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
const CONFIG_KEYS = [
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
function noopStub(extra) {
    return new Proxy(extra, {
        get(target, prop) {
            if (prop in target)
                return target[prop];
            if (prop === 'then')
                return undefined;
            return () => undefined;
        },
    });
}
export class PreviewGame {
    constructor() {
        this.ctx = GameContext.I;
        this.feed = [];
        this.toasts = [];
        this.pendingEvent = null;
        this.endingId = '';
        this.gameOver = '';
        this.booted = false;
        /** 每推进一次就 +1，UI 据此重绘 */
        this.revision = 0;
        this._seed = 1628;
    }
    /* ------------------------------------------------------------ 启动 */
    /** 用打包进来的 18 张配置表启动（见 preview/main.ts 的静态 import） */
    async boot(configs, seed = 1628) {
        const ctx = this.ctx;
        this._seed = seed;
        GameContext.reset();
        this.ctx = GameContext.I;
        const c = this.ctx;
        // 配置：直接注入 ConfigLoader（等价于 resources.load 全部完成）
        const bag = {};
        for (const it of CONFIG_KEYS)
            bag[it.key] = configs[it.file];
        const loader = c.configLoader;
        loader.configs = bag;
        loader.index = buildIndex(bag);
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
    _createSystems() {
        const c = this.ctx;
        const save = new SaveSystem();
        const systems = {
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
            audio: noopStub({ playSfx: (_id) => { }, playMusic: () => { }, setMusicVolume: () => { }, setSfxVolume: () => { } }),
            nav: noopStub({ rebuild: () => { } }),
            world: noopStub({ applyQuality: () => { } }),
            battleMgr: noopStub({ active: false, summary: () => null }),
            ui: noopStub({ modalOpen: false, toast: (t, k) => this._pushToast(t, k) }),
            npc: this._makeNpcStub(),
        };
        c.systems = systems;
    }
    /**
     * NPC 桩：直接操作 state.npcs 里的真实数据。
     * 3D 代理、寻路、状态机在 Creator 场景里，这里只保留与数值有关的部分，
     * 因此好感度、死亡连锁、NPC 出场条件等逻辑仍然真实生效。
     */
    _makeNpcStub() {
        const self = this;
        return noopStub({
            agents: [],
            spawnAll() { },
            resetForNewGame() { },
            update(_dt) { },
            aliveNpcs() { return self.ctx.state.npcs.filter((n) => n.alive).length; },
            stateOfDef(defId) { return self.ctx.state.npcs.find((n) => n.defId === defId); },
            changeAffinity(uid, delta) {
                const st = self.ctx.state;
                const n = st.npcs.find((x) => x.uid === uid);
                if (!n)
                    return;
                n.affinity = Math.max(-100, Math.min(100, n.affinity + delta));
                self.ctx.bus.emit(GameEvents.NPC_AFFINITY_CHANGED, uid, n.affinity);
            },
            arriveFixedNpc(defId) {
                const st = self.ctx.state;
                if (st.npcs.some((n) => n.defId === defId))
                    return;
                const def = self.ctx.idx.npc.get(defId);
                if (!def)
                    return;
                st.npcs.push(makeNpcState(`n${st.npcs.length + 1}_${defId}`, def, st.time.day));
                self.ctx.log(`${def.name}（${def.role}）来到了寨中。`, 'pop');
            },
            killNpc(uid, reason) {
                const st = self.ctx.state;
                const n = st.npcs.find((x) => x.uid === uid);
                if (!n || !n.alive)
                    return;
                n.alive = false;
                n.hp = 0;
                n.deathDay = st.time.day;
                n.deathReason = reason;
                st.stats.npcsDied++;
                const def = self.ctx.idx.npc.get(n.defId);
                const line = self.ctx.t('log', `log_${shortNpcKey(n.defId)}_dead`);
                self.ctx.log(line === `log_${shortNpcKey(n.defId)}_dead` ? `${n.name} 死了。${reason}` : line, 'pop');
                (def && def.deathChain) && self.ctx.systems.effect.apply(def.deathChain, `death:${n.defId}`);
                self.ctx.bus.emit(GameEvents.NPC_DIED, uid, reason);
            },
        });
    }
    _initSystems() {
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
    }
    _spawnNpcs() {
        const c = this.ctx;
        // presence !== 'start' 的 NPC 由各系统的每日判定触发 arriveFixedNpc
        for (const n of c.state.npcs)
            c.bus.emit(GameEvents.NPC_ARRIVED, n.uid);
    }
    _openingStory() {
        const c = this.ctx;
        c.log(`${c.systems.time.reignYear}年，${c.systems.time.seasonName}。`, 'story');
        for (let i = 1; i <= 4; i++)
            c.log(c.t('tips', `opening_${i}`), 'story');
        this.feed = c.state.logs.slice();
    }
    /* ---------------------------------------------------------- 事件总线 */
    _bindEvents() {
        const c = this.ctx;
        c.bus.on('toast', (text, kind) => this._pushToast(text, kind), this);
        c.bus.on(GameEvents.LOG_ADDED, () => { this.feed = c.state.logs.slice(-160); this.revision++; }, this);
        c.bus.on(GameEvents.EVENT_TRIGGERED, (id) => this._openEvent(id), this);
        c.bus.on(GameEvents.ENDING_REACHED, (id) => { this.endingId = id; this.revision++; }, this);
        c.bus.on(GameEvents.GAME_OVER, (reason) => { this.gameOver = reason; this.revision++; }, this);
        c.bus.on(GameEvents.BATTLE_START, () => this._onBattleStart(), this);
        c.bus.on(GameEvents.BATTLE_WARNING, () => { this.revision++; }, this);
    }
    _pushToast(text, kind = 'info') {
        this.toasts.push({ text, kind, t: Date.now() });
        if (this.toasts.length > 4)
            this.toasts.shift();
        this.revision++;
    }
    /* ------------------------------------------------------------ 事件 */
    _openEvent(id) {
        const c = this.ctx;
        const def = c.idx.event.get(id) || c.systems.event.current;
        if (!def)
            return;
        const view = c.systems.event.availableChoices();
        this.pendingEvent = {
            id: def.id,
            title: def.title,
            text: def.text,
            comment: def.comment,
            choices: view.map((v) => ({
                text: v.choice.text,
                enabled: v.enabled,
                hint: v.hint || '',
            })),
        };
        this.revision++;
    }
    chooseEvent(i) {
        const c = this.ctx;
        const before = c.systems.event.current;
        const choice = this.pendingEvent ? this.pendingEvent.choices[i] : null;
        c.systems.event.choose(i);
        if (choice && before) {
            const def = c.idx.event.get(before.id);
            const res = def && def.choices[i] ? def.choices[i].result : '';
            if (res)
                this._pushToast(res, 'story');
        }
        this.pendingEvent = null;
        this.revision++;
    }
    dismissEvent() {
        this.ctx.systems.event.dismiss();
        this.pendingEvent = null;
        this.revision++;
    }
    /* ------------------------------------------------------------ 战斗 */
    _onBattleStart() {
        const c = this.ctx;
        const b = c.state.battle;
        c.log(`敌军自 ${b.spawnId} 方向攻来：${b.waveName}。`, 'battle');
        this.revision++;
    }
    /** 预览里没有 3D 战场，守城用真实的 BattleSystem.autoResolve 结算 */
    resolveBattle() {
        const c = this.ctx;
        const s = c.systems;
        if (!c.state.battle.active)
            return;
        const power = s.battle.enemyPower();
        const own = s.military.power() + s.building.defenseValue();
        c.log(`我军战力 ${Math.round(own)}，来敌 ${Math.round(power)}。`, 'battle');
        s.battle.autoResolve();
        this.revision++;
    }
    /** 开枪：真实扣弹药、加噪声、提高袭扰强度 */
    fireWeapon(weaponId) {
        const c = this.ctx;
        const s = c.systems;
        const w = c.idx.weapon.get(weaponId);
        if (!w)
            return;
        const shooter = c.idx.operator.values().next().value;
        const r = s.ammo.fire(weaponId, shooter ? shooter.name : '小队');
        if (!r.fired)
            this._pushToast(r.reason || '无法开火', 'warn');
        this.revision++;
    }
    /* ---------------------------------------------------------- 时间推进 */
    /** 推进 n 小时（真实 TimeSystem 驱动全部每日结算） */
    advanceHours(n) {
        const c = this.ctx;
        const s = c.systems;
        for (let i = 0; i < n; i++) {
            if (c.state.endingReached)
                break;
            if (this.pendingEvent)
                break;
            // 真实时间推进：HOUR_TICK / DAY_BEGIN / DAY_END 由 TimeSystem 广播，
            // 资源、人口、建造、科技、军事、弹药、事件、任务、袭扰、结局各自订阅并结算
            s.time.advanceHours(1);
            this._checkNpcArrivals();
            this._checkCollapse();
        }
        this.feed = c.state.logs.slice(-160);
        this.revision++;
    }
    advanceOneDay() { this.advanceHours(24); }
    /** 守到天明 */
    skipToMorning() {
        const c = this.ctx;
        let guard = 0;
        const target = c.cfg.balance.time.dayStartHour;
        while (c.state.time.hour !== target && guard++ < 30) {
            if (this.pendingEvent || c.state.endingReached)
                break;
            c.systems.time.advanceHours(1);
            this._checkNpcArrivals();
            this._checkCollapse();
        }
        this.feed = c.state.logs.slice(-160);
        this.revision++;
    }
    /**
     * NPC 出场：配置里 presence 为 conditional / eventual 的人物，
     * 按 arrival.dayMin + chance + condition 判定是否来到寨中。
     * 条件求值走真实的 ConditionEvaluator。
     */
    _checkNpcArrivals() {
        const c = this.ctx;
        const day = c.state.time.day;
        if (c.state.time.hour !== c.cfg.balance.time.dayStartHour)
            return;
        for (const def of c.cfg.npcs.npcs) {
            if (def.presence === 'start')
                continue;
            if (c.state.npcs.some((n) => n.defId === def.id))
                continue;
            const arr = def.arrival;
            if (!arr)
                continue;
            if (day < (arr.dayMin || 0))
                continue;
            if (arr.condition && !c.systems.cond.check(arr.condition))
                continue;
            if (arr.chance !== undefined && !c.rng.chance(arr.chance))
                continue;
            c.systems.npc.arriveFixedNpc(def.id);
        }
    }
    /** 覆灭判定：结局系统已处理扶明/割据/出海/覆灭，这里只兜底人口归零 */
    _checkCollapse() {
        const c = this.ctx;
        if (c.state.endingReached)
            return;
        if (c.state.population.total <= c.cfg.balance.ending.collapsePopulation) {
            c.state.endingReached = 'ending_fumie';
            c.state.endingDay = c.day;
            this.gameOver = c.t('ending', 'collapse_pop');
            c.bus.emit(GameEvents.GAME_OVER, this.gameOver);
        }
    }
    /* ---------------------------------------------------------- 玩家动作 */
    build(slotId, defId) {
        const ok = this.ctx.systems.building.startBuild(slotId, defId);
        this.revision++;
        return ok;
    }
    research(techId) {
        const ok = this.ctx.systems.tech.start(techId);
        this.revision++;
        return ok;
    }
    train(unitId, count = 1) {
        const ok = this.ctx.systems.military.train(unitId, count);
        this.revision++;
        return ok;
    }
    setRation(id) { this.ctx.systems.resource.setRation(id); this.revision++; }
    inviteRefugees() {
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
    acceptQuest(id) { this.ctx.systems.quest.accept(id); this.revision++; }
    /* ------------------------------------------------------------ 读档 */
    saveToLocal() { return this.ctx.systems.save.save(0); }
    loadFromLocal() {
        const d = this.ctx.systems.save.load(0);
        if (d) {
            this.ctx.state = d;
            this.revision++;
        }
        return d;
    }
    newGame(seed) {
        const c = this.ctx;
        this.endingId = '';
        this.gameOver = '';
        this.pendingEvent = null;
        this.feed = [];
        this.toasts = [];
        c.state = createNewState(c.cfg, seed !== null && seed !== void 0 ? seed : this._seed);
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
        c.systems.time.resetClock();
        this._initSquadAmmo();
        this._openingStory();
        this.revision++;
    }
    _initSquadAmmo() { this.ctx.bus.emit(GameEvents.NEW_GAME_STARTED); }
}
/* --------------------------------------------------------------- 工具 */
function shortNpcKey(defId) { return defId.replace(/^npc_/, ''); }
function toMap(arr) {
    const m = new Map();
    for (const it of arr)
        m.set(it.id, it);
    return m;
}
/** 与 core/ConfigLoader.buildIndex 等价（该函数未导出，此处复刻） */
function buildIndex(c) {
    const cfg = c;
    const model = new Map();
    for (const g of cfg.models.groups)
        for (const it of g.items)
            model.set(it.id, it);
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
