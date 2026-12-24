/**
 * core/GameContext.ts
 * ---------------------------------------------------------------------------
 * 全局上下文：持有配置、事件总线、随机源、运行状态与全部系统实例。
 * 采用显式注册（Service Container），系统之间通过 ctx 取用依赖，便于替换与测试。
 * ---------------------------------------------------------------------------
 */
import { GameConfigs, LocaleConfig } from '../data/ConfigTypes';
import { EventBus } from './EventBus';
import { ConfigLoader, ConfigIndex } from './ConfigLoader';
import { Random } from './Random';
import { GameSettings, GameStateData } from './GameState';
import type { TimeSystem } from '../systems/TimeSystem';
import type { ResourceSystem } from '../systems/ResourceSystem';
import type { PopulationSystem } from '../systems/PopulationSystem';
import type { BuildingSystem } from '../systems/BuildingSystem';
import type { TechSystem } from '../systems/TechSystem';
import type { MilitarySystem } from '../systems/MilitarySystem';
import type { AmmoSystem } from '../systems/AmmoSystem';
import type { RenownSystem } from '../systems/RenownSystem';
import type { ModifierSystem } from '../systems/ModifierSystem';
import type { ConditionEvaluator } from '../systems/ConditionEvaluator';
import type { EffectApplier } from '../systems/EffectApplier';
import type { EventSystem } from '../systems/EventSystem';
import type { QuestSystem } from '../systems/QuestSystem';
import type { EndingSystem } from '../systems/EndingSystem';
import type { BattleSystem } from '../systems/BattleSystem';
import type { NpcSystem } from '../npc/NpcSystem';
import type { SaveSystem } from './SaveSystem';
import type { AudioManager } from '../audio/AudioManager';
import type { NavMeshService } from '../nav/NavMeshService';
import type { WorldManager } from '../world/WorldManager';
import type { BattleManager } from '../battle/BattleManager';
import type { UIRoot } from '../ui/UIRoot';

/** 系统容器 */
export interface Systems {
    time: TimeSystem;
    resource: ResourceSystem;
    population: PopulationSystem;
    building: BuildingSystem;
    tech: TechSystem;
    military: MilitarySystem;
    ammo: AmmoSystem;
    renown: RenownSystem;
    modifier: ModifierSystem;
    cond: ConditionEvaluator;
    effect: EffectApplier;
    event: EventSystem;
    quest: QuestSystem;
    ending: EndingSystem;
    battle: BattleSystem;
    npc: NpcSystem;
    save: SaveSystem;
    audio: AudioManager;
    nav: NavMeshService;
    world: WorldManager;
    battleMgr: BattleManager;
    ui: UIRoot;
}

export class GameContext {
    private static _i: GameContext | null = null;
    public static get I(): GameContext {
        if (!GameContext._i) GameContext._i = new GameContext();
        return GameContext._i;
    }
    public static reset(): void { GameContext._i = null; }

    public bus = new EventBus();
    public configLoader = new ConfigLoader();
    public rng = new Random(1628);
    public state!: GameStateData;
    public settings!: GameSettings;
    public systems!: Systems;
    /** 运行期是否暂停（打开全屏面板、弹窗时使用） */
    public paused = false;
    /** 世界是否已构建完成 */
    public worldReady = false;

    public get cfg(): GameConfigs {
        return this.configLoader.configs as GameConfigs;
    }
    public get idx(): ConfigIndex {
        return this.configLoader.index as ConfigIndex;
    }

    /** 文案快捷方式 */
    public t(group: keyof Omit<LocaleConfig, 'version'>, key: string): string {
        return this.configLoader.text(group, key);
    }
    public fmt(group: keyof Omit<LocaleConfig, 'version'>, key: string, args?: { [k: string]: string | number }): string {
        return this.configLoader.format(group, key, args);
    }

    /** 便捷：写一条游戏日志 */
    public log(text: string, kind = 'info'): void {
        if (!this.state) return;
        const e = { day: this.state.time.day, hour: Math.floor(this.state.time.hour), text, kind };
        this.state.logs.push(e);
        if (this.state.logs.length > 200) this.state.logs.splice(0, this.state.logs.length - 200);
        this.bus.emit('log_added', e);
    }

    /** 便捷：提示浮字 */
    public toast(text: string, kind = 'info'): void {
        this.bus.emit('toast', text, kind);
    }

    public get day(): number { return this.state.time.day; }
    public get hour(): number { return this.state.time.hour; }
}
