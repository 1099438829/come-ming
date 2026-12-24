/**
 * core/GameBootstrap.ts
 * ---------------------------------------------------------------------------
 * 游戏总引导：场景挂载的唯一入口组件。
 *
 * 职责：
 *  1) 加载外置 JSON 配置表（assets/resources/config/*.json）；
 *  2) 建立全部系统实例并注入 GameContext（显式服务容器，无全局单例滥用）；
 *  3) 构建 3D 世界（地形/寨墙/建筑/光照/相机）与自建 NavMesh；
 *  4) 装配竖屏 UI，进入主菜单；
 *  5) 每帧驱动时间、NPC AI、即时战斗、UI、音频与性能采样；
 *  6) 新开局 / 读档 / 自动存档 / 结局与覆灭判定。
 *
 * 场景结构（assets/scenes/Main.scene，由 tools/gen-project.mjs 生成）：
 *   MainCamera(Camera + CameraRig + SelectionController)
 *   UICamera(Camera) → Canvas(UITransform + Canvas + Widget)
 *   World                                  ← worldRoot
 *   GameRoot(GameBootstrap)                ← worldRoot / mainCamera / uiCanvas 引用
 * ---------------------------------------------------------------------------
 */
import { _decorator, Camera, Component, Node, Vec3, director, Color } from 'cc';
import { GameContext } from './GameContext';
import { GameEvents } from './GameEvents';
import { Logger } from './Logger';
import { Platform } from './Platform';
import { PerfManager } from './PerfManager';
import { SaveSystem } from './SaveSystem';
import { createDefaultSettings, createNewState } from './StateFactory';
import { GameStateData } from './GameState';

import { TimeSystem } from '../systems/TimeSystem';
import { ResourceSystem } from '../systems/ResourceSystem';
import { PopulationSystem } from '../systems/PopulationSystem';
import { BuildingSystem } from '../systems/BuildingSystem';
import { TechSystem } from '../systems/TechSystem';
import { MilitarySystem } from '../systems/MilitarySystem';
import { AmmoSystem } from '../systems/AmmoSystem';
import { RenownSystem } from '../systems/RenownSystem';
import { ModifierSystem } from '../systems/ModifierSystem';
import { ConditionEvaluator } from '../systems/ConditionEvaluator';
import { EffectApplier } from '../systems/EffectApplier';
import { EventSystem } from '../systems/EventSystem';
import { QuestSystem } from '../systems/QuestSystem';
import { EndingSystem } from '../systems/EndingSystem';
import { BattleSystem } from '../systems/BattleSystem';

import { NavMeshService } from '../nav/NavMeshService';
import { WorldManager } from '../world/WorldManager';
import { SelectionController } from '../world/SelectionController';
import { NpcSystem } from '../npc/NpcSystem';
import { BattleManager } from '../battle/BattleManager';
import { AudioManager } from '../audio/AudioManager';
import { UIRoot } from '../ui/UIRoot';
import { UITheme } from '../ui/UITheme';

const { ccclass, property } = _decorator;

@ccclass('GameBootstrap')
export class GameBootstrap extends Component {
    @property({ type: Node, tooltip: '3D 世界根节点' })
    public worldRoot: Node = null!;

    @property({ type: Camera, tooltip: '主相机（斜俯视）' })
    public mainCamera: Camera = null!;

    @property({ type: Node, tooltip: 'UI 画布节点' })
    public uiCanvas: Node = null!;

    private _ctx = GameContext.I;
    private _platform = new Platform();
    private _perf = new PerfManager();
    private _booted = false;
    private _autosaveDay = -1;
    private _endingShown = '';

    onLoad(): void {
        Logger.init();
        Logger.i('《持械入明》启动');
        this._bootstrap().catch((e) => {
            Logger.e('启动失败', e);
            this._showFatal(String(e));
        });
    }

    private async _bootstrap(): Promise<void> {
        const ctx = this._ctx;

        /* 1) 配置表 */
        await ctx.configLoader.load((p) => {
            if (ctx.systems && ctx.systems.ui) ctx.systems.ui.setLoadingProgress(p * 0.5, '读取配置表……');
        });

        /* 2) 设置（跨局保留） */
        const save = new SaveSystem();
        ctx.systems = {} as never;
        (ctx.systems as unknown as { save: SaveSystem }).save = save;
        save.init();
        ctx.settings = save.loadSettings();
        if (!ctx.settings) ctx.settings = createDefaultSettings(ctx.cfg);

        /* 3) 平台 */
        this._platform.init();

        /* 4) 系统装配（顺序即依赖顺序） */
        this._createSystems();

        /* 5) UI 先起，便于显示加载进度 */
        const ui = new UIRoot(this.uiCanvas);
        (ctx.systems as unknown as { ui: UIRoot }).ui = ui;
        ui.init();
        ui.setLoadingProgress(0.5, '构建边塞地形……');

        /* 6) 空状态（主菜单背景也要能渲染） */
        ctx.state = createNewState(ctx.cfg, 1628);

        /* 7) 世界 */
        await this._buildWorld();
        ui.setLoadingProgress(0.95, '点验人马……');

        /* 8) 系统 init（全部系统已就位） */
        this._initSystems();

        /* 9) 交互控制器 */
        this._installSelection();

        ctx.worldReady = true;
        this._booted = true;
        ui.setLoadingProgress(1, '就绪');
        ui.hideLoading();
        ui.setHudVisible(false);
        ui.showMainMenu();
        ctx.systems.audio.playMusic('title');

        this._bindAppEvents();
        Logger.i('启动完成');
    }

    private _createSystems(): void {
        const ctx = this._ctx;
        const s = ctx.systems as unknown as Record<string, unknown>;
        s.bus = undefined;
        s.modifier = new ModifierSystem();
        s.cond = new ConditionEvaluator();
        s.effect = new EffectApplier();
        s.time = new TimeSystem();
        s.resource = new ResourceSystem();
        s.population = new PopulationSystem();
        s.building = new BuildingSystem();
        s.tech = new TechSystem();
        s.military = new MilitarySystem();
        s.ammo = new AmmoSystem();
        s.renown = new RenownSystem();
        s.event = new EventSystem();
        s.quest = new QuestSystem();
        s.ending = new EndingSystem();
        s.battle = new BattleSystem();
        s.npc = new NpcSystem();
        s.nav = new NavMeshService();
        s.audio = new AudioManager();
        s.battleMgr = new BattleManager();
        s.world = new WorldManager();
    }

    private _initSystems(): void {
        const ctx = this._ctx;
        const s = ctx.systems;
        // 初始化顺序：修饰器 → 时间 → 资源 → 人口 → 建造 → 科技 → 军事 → 弹药 → 声望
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
        s.nav.init();
        s.npc.init();
        s.battleMgr.init();
        s.audio.init();
        this._perf.init();
    }

    private async _buildWorld(): Promise<void> {
        const ctx = this._ctx;
        const world = ctx.systems.world;
        if (!this.worldRoot || !this.mainCamera) {
            Logger.e('场景引用缺失：worldRoot / mainCamera');
            return;
        }
        world.build(this.worldRoot, this.mainCamera);
        // 让出一帧，保证加载界面能刷新
        await new Promise<void>((resolve) => this.scheduleOnce(() => resolve(), 0.02));
    }

    private _installSelection(): void {
        if (!this.mainCamera) return;
        const node = this.mainCamera.node;
        let sel = node.getComponent(SelectionController);
        if (!sel) sel = node.addComponent(SelectionController);
    }

    private _bindAppEvents(): void {
        const bus = this._ctx.bus;
        bus.on('request_new_game', this.startNewGame, this);
        bus.on('request_continue', this.continueGame, this);
        bus.on('request_apply_save', this.applySave, this);
        bus.on(GameEvents.ENDING_REACHED, this._onEnding, this);
        bus.on(GameEvents.GAME_OVER, this._onGameOver, this);
        bus.on(GameEvents.DAY_BEGIN, this._onDayBegin, this);
        bus.on(GameEvents.BATTLE_DAMAGE, this._onBattleDamage, this);
        bus.on(GameEvents.FIRED_SHOT, this._onFiredShot, this);
        bus.on(GameEvents.BUILD_FINISHED, this._onBuildFinished, this);
        bus.on(GameEvents.RESOURCE_CHANGED, this._onResourceFloat, this);
    }

    /* ---------------------------------------------------------- 开局 */

    /** 新开一局 */
    public startNewGame(): void {
        const ctx = this._ctx;
        const ui = ctx.systems.ui;
        ui.hideMainMenu();
        ui.showLoading('崇祯元年，冬。北边，破寨。');
        this.scheduleOnce(() => {
            this._resetForNewGame();
            const seed = 1628 + Math.floor(Math.random() * 9000);
            ctx.state = createNewState(ctx.cfg, seed);
            ctx.rng.restore(ctx.state.seed, 0);
            this._enterGame(true);
            ui.hideLoading();
        }, 0.05);
    }

    /** 继续最近存档 */
    public continueGame(): void {
        const ctx = this._ctx;
        const save = ctx.systems.save;
        const slots = save.listSlots();
        let best = -1, bestAt = -1;
        for (const s of slots) {
            if (s.empty) continue;
            if (s.savedAt > bestAt) { bestAt = s.savedAt; best = s.slot; }
        }
        if (best < 0) {
            ctx.systems.ui.toast('没有存档，开始新的一局。', 'info');
            this.startNewGame();
            return;
        }
        const data = save.load(best);
        if (!data) {
            ctx.systems.ui.toast('存档损坏，开始新的一局。', 'warn');
            this.startNewGame();
            return;
        }
        this.applySave(data);
    }

    /** 应用存档并进入游戏 */
    public applySave(data: GameStateData): void {
        const ctx = this._ctx;
        const ui = ctx.systems.ui;
        ui.hideMainMenu();
        ui.showLoading('读取存档……');
        this.scheduleOnce(() => {
            this._resetForNewGame();
            ctx.state = data;
            ctx.rng.restore(data.seed, data.randCount || 0);
            this._enterGame(false);
            ui.hideLoading();
            ui.toast(ctx.t('panel', 'load_ok'), 'good');
        }, 0.05);
    }

    private _resetForNewGame(): void {
        const ctx = this._ctx;
        ctx.systems.battleMgr.dispose();
        ctx.systems.npc.resetForNewGame();
        ctx.systems.world.dispose();
        ctx.systems.nav.clearObstacles();
        ctx.systems.battle.reset();
        ctx.systems.ending.reset();
        ctx.systems.event.dismiss();
        ctx.systems.ui.closePanel();
        ctx.systems.ui.toasts.clear();
        ctx.worldReady = false;
        this._endingShown = '';
        this._autosaveDay = -1;
    }

    private _enterGame(isNew: boolean): void {
        const ctx = this._ctx;
        const s = ctx.systems;

        // 世界按当前状态重建
        if (this.worldRoot && this.mainCamera) s.world.build(this.worldRoot, this.mainCamera);

        // 系统重新挂载到新状态
        s.modifier.init();
        s.resource.init();
        s.population.init();
        s.building.init();
        s.tech.init();
        s.military.init();
        s.ammo.init();
        s.time.resetClock();
        s.time.setPaused(false);
        s.nav.rebuild(true);
        s.npc.spawnAll();

        ctx.worldReady = true;
        s.ui.setHudVisible(true);
        s.ui.refreshAll();
        s.audio.playMusic(ctx.state.battle.active ? 'battle' : 'day');

        if (isNew) {
            this._openingStory();
            ctx.bus.emit(GameEvents.NEW_GAME_STARTED);
        } else {
            ctx.bus.emit(GameEvents.GAME_LOADED);
            ctx.log('读档：又回到了这座寨子。', 'system');
        }
        // 视野回到寨心
        if (s.world.rig) s.world.rig.resetView();
    }

    /** 开场叙述（文案来自配置表） */
    private _openingStory(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        ctx.log(`${ctx.systems.time.reignYear}年，${ctx.systems.time.seasonName}。`, 'story');
        ctx.log(ctx.t('tips', 'opening_1'), 'story');
        ctx.log(ctx.t('tips', 'opening_2'), 'story');
        ctx.log(ctx.t('tips', 'opening_3'), 'story');
        ctx.log(ctx.t('tips', 'opening_4'), 'story');
        ctx.toast(ctx.t('tips', 'opening_toast'), 'story');
        ctx.toast(`${ctx.t('hud', 'ammo_total')} ${ctx.systems.ammo.totalLeft()}`, 'ammo');
        void st;
    }

    /* ------------------------------------------------------ 每帧驱动 */

    update(dt: number): void {
        if (!this._booted) return;
        const ctx = this._ctx;
        const s = ctx.systems;
        if (!s || !s.ui) return;

        const d = Math.min(0.1, dt);      // 掉帧保护，避免逻辑跳变过大

        // UI 与性能常驻（主菜单也要动）
        s.ui.update(d);
        s.audio.update(d);
        this._perf.update(d);
        if (s.world) s.world.update(d);

        if (!ctx.worldReady || !ctx.state) return;

        // 世界逻辑
        s.nav.rebuild();
        s.time.update(d);
        s.npc.update(d);
        s.battleMgr.update(d);

        // 自动存档
        this._checkAutosave();
        // 覆灭判定
        this._checkCollapse();
    }

    /* ------------------------------------------------------ 事件回调 */

    private _onDayBegin(day: number): void {
        const ctx = this._ctx;
        const b = ctx.cfg.balance;
        if (day % b.save.autosaveEveryDays === 0) ctx.systems.save.autosave();
        if (ctx.settings && ctx.settings.showTip && day % 5 === 0) {
            const tips = ctx.cfg.locale.tips;
            const keys = Object.keys(tips);
            if (keys.length > 0) {
                const k = keys[Math.floor(ctx.rng.next() * keys.length) % keys.length];
                ctx.toast(tips[k], 'info');
            }
        }
    }

    private _onEnding(endingId: string): void {
        if (this._endingShown === endingId) return;
        this._endingShown = endingId;
        this._ctx.systems.save.autosave();
    }

    private _onGameOver(reason: string): void {
        this._ctx.systems.save.autosave();
        void reason;
    }

    private _onBattleDamage(pos: Vec3, amount: number, kind: string): void {
        const ui = this._ctx.systems.ui;
        if (!ui) return;
        const color = kind === 'gun' ? UITheme.ammo
            : (kind === 'trap' ? UITheme.warn : UITheme.ink);
        ui.floatText(pos, `-${Math.round(amount)}`, color);
    }

    private _onFiredShot(weaponId: string): void {
        const ctx = this._ctx;
        this._platform.vibrate();
        const left = ctx.systems.ammo.totalLeft();
        if (left <= 0) ctx.toast(ctx.t('tips', 'ammo_gone'), 'ammo');
        else if (left <= 10) ctx.toast(ctx.fmt('tips', 'ammo_low', { n: left }), 'ammo');
        void weaponId;
    }

    private _onBuildFinished(slotId: string, defId: string): void {
        const ctx = this._ctx;
        const inst = ctx.state.buildings.find((b) => b.slotId === slotId && b.defId === defId);
        if (!inst) return;
        const def = ctx.idx.building.get(defId);
        ctx.log(`${def ? def.name : defId} 建成了。`, 'build');
        const pos = ctx.systems.world.layout.slotPos(slotId);
        pos.y = 3;
        ctx.systems.ui.floatText(pos, def ? def.name : '', new Color(226, 190, 108, 255));
    }

    private _onResourceFloat(id: string, value: number, delta: number): void {
        if (!delta || Math.abs(delta) < 1) return;
        void id; void value;
    }

    /* ------------------------------------------------------ 判定 */

    private _checkAutosave(): void {
        const ctx = this._ctx;
        const day = ctx.state.time.day;
        if (day === this._autosaveDay) return;
        this._autosaveDay = day;
    }

    /** 覆灭判定：人口归零或内寨耐久耗尽 */
    private _checkCollapse(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (st.endingReached) return;
        const rules = ctx.cfg.balance.ending;
        if (st.population.total <= rules.collapsePopulation) {
            this._gameOver(ctx.t('ending', 'collapse_pop'));
            return;
        }
        const b = st.battle;
        if (b.campMaxHp > 0 && b.campHp <= b.campMaxHp * rules.collapseCampHpRatio && !b.active) {
            this._gameOver(ctx.t('ending', 'collapse_camp'));
        }
    }

    private _gameOver(reason: string): void {
        const ctx = this._ctx;
        if (ctx.state.endingReached) return;
        ctx.state.endingReached = 'ending_fumie';
        ctx.state.endingDay = ctx.day;
        ctx.bus.emit(GameEvents.GAME_OVER, reason);
    }

    /* ------------------------------------------------------ 杂项 */

    private _showFatal(msg: string): void {
        Logger.e(msg);
    }

    /** 供外部（AutoBoot）读取 */
    public get platform(): Platform { return this._platform; }
    public get perf(): PerfManager { return this._perf; }
    public get booted(): boolean { return this._booted; }
}

export { director };
