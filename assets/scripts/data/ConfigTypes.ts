/**
 * data/ConfigTypes.ts
 * ---------------------------------------------------------------------------
 * 全部 JSON 配置表的类型定义。配置外置于 assets/resources/config/*.json，
 * 代码中只依赖此处的接口，做到「数据驱动、表可替换」。
 * ---------------------------------------------------------------------------
 */

/* ------------------------------------------------------------------ 通用 */

/** 条件完整式：带 type 判别字段。 */
export type TypedCond =
    | { type: 'all'; conds: Cond[] }
    | { type: 'any'; conds: Cond[] }
    | { type: 'not'; cond: Cond }
    | { type: 'day'; min?: number; max?: number }
    | { type: 'season'; in: string[] }
    | { type: 'resource'; target: string; min?: number; max?: number }
    | { type: 'morale'; min?: number; max?: number }
    | { type: 'renown'; target?: string; min?: number; max?: number }
    | { type: 'building'; target: string; min?: number }
    | { type: 'tech'; target: string }
    | { type: 'npc'; target: string; state?: 'alive' | 'dead' | 'present'; affinityMin?: number }
    | { type: 'affinity'; target: string; min?: number; max?: number }
    | { type: 'flag'; target: string; value: unknown; and?: Cond; or?: Cond }
    | { type: 'ammo'; target?: string; min?: number; max?: number }
    | { type: 'population'; min?: number; max?: number }
    | { type: 'units'; target: string; min?: number }
    | { type: 'unitsTotal'; min?: number }
    | { type: 'counter'; target: string; min?: number }
    | { type: 'random'; chance: number }
    | { type: 'endingScore'; target: string; min: number }
    | { type: 'questDone'; target: string }
    | { type: 'always' };

/**
 * 条件（由 ConditionEvaluator 解释）。支持 all / any / not 组合。
 * 配置表可直接写简写式 { all: [...] } / { any: [...] } / { not: {...} }，
 * 运行时与完整式 { type: 'all', conds: [...] } 完全等价。
 */
export type Cond =
    | TypedCond
    | { all: Cond[] }
    | { any: Cond[] }
    | { not: Cond };

/** 效果（由 EffectApplier 解释）。所有配置表共用同一套效果语义。 */
export interface Effect {
    type: string;
    target?: string;
    value?: number | string | boolean;
    per?: 'day' | 'hour' | 'once';
    hours?: number;
    days?: number;
    seasonScale?: string;
    delayHours?: number;
    faction?: string;
}

export interface CostMap { [resId: string]: number }

/* --------------------------------------------------------------- balance */

export interface SeasonModDef { farm: number; consumption: number; raid: number; desc: string }
export interface RationDef { id: string; name: string; grainMul: number; soldierMul?: number; moralePerDay: number; desc: string }
export interface MoraleThresholdDef { id: string; max: number; desc: string; effects: { desertPerDay: number; combatMul: number } }
export interface AmmoConsequenceDef { id: string; threshold: number; desc: string; effects: Effect[] }
export interface QualityLevelDef { id: string; pixelRatio: number; viewDistance: number; shadow: boolean; maxAgents: number; lodBias: number; particleRatio: number }
export interface RenownLevelDef { id: string; max: number; name: string; desc: string }

export interface BalanceConfig {
    version: number;
    time: {
        secondsPerHour: number; hoursPerDay: number; dayStartHour: number;
        daysPerSeason: number; seasonsPerYear: number; seasons: string[];
        seasonMods: { [season: string]: SeasonModDef };
        startYear: number; eraName: string; reignStart: number;
        timeScales: number[]; maxDays: number;
    };
    start: {
        day: number; seasonIndex: number;
        resources: { [id: string]: number };
        population: { able: number; weak: number; old: number };
        ammo: { [id: string]: number };
        renown: number; factions: { [id: string]: number }; noise: number;
        buildings: string[]; units: { [id: string]: number }; flags: { [id: string]: unknown };
    };
    consumption: {
        perPopPerDay: { [id: string]: number };
        garrisonPerSoldierPerDay: { [id: string]: number };
        rations: RationDef[]; defaultRation: string;
    };
    morale: { min: number; max: number; startOr: string; thresholds: MoraleThresholdDef[]; starvePenaltyPerDay: number; thirstPenaltyPerDay: number; wallBonusPerTier: number };
    population: {
        ableRatioPerRefugee: number; weakRatioPerRefugee: number; oldRatioPerRefugee: number;
        maxPopBase: number; popPerHouse: number; popPerHovel: number;
        refugeeArrivalBaseChance: number; refugeeMinGapDays: number; desertCooldownDays: number;
        trainCost: CostMap; trainHours: number; maxTrainPerDay: number; roles: string[];
    };
    build: {
        maxBuilders: number; speedPerBuilder: number; minBuildSeconds: number;
        repairCostRatio: number; repairSeconds: number; damageRepairThreshold: number;
        demolishRefundRatio: number; maxQueue: number;
    };
    tech: { scholarsNeeded: number; researchSpeedPerScholar: number; eraCap: string; eraCapName: string; failRefundRatio: number };
    ammo: {
        nonRenewable: boolean;
        noisePerShot: { [weapon: string]: number };
        noiseDecayPerHour: number; noiseDecayPerDay: number;
        noiseAlarmThreshold: number; noiseReinforceThreshold: number; noiseMax: number;
        attractRadiusBonusPerNoise: number;
        consequences: AmmoConsequenceDef[];
    };
    battle: {
        warningHours: number; maxConcurrentEnemies: number; unitThinkInterval: number;
        projectileSpeed: number; arrowGravity: number; wallHeightBonus: number;
        gateHpBase: number; campHpBase: number; defeatMoralePenalty: number; victoryMoraleBonus: number;
        recoverWoundedRatio: number; captivesRatio: number;
        loot: { [res: string]: [number, number] };
        autoResolvePowerFactor: number; retreatLoseRatio: number;
        firstRaidDay: number; raidIntervalDays: [number, number]; escalationPerRaid: number; maxEscalation: number; scalingByDay: number;
    };
    renown: { min: number; max: number; levels: RenownLevelDef[] };
    save: { version: number; slots: number; autosaveEveryDays: number; storageKey: string; settingsKey: string; exportPrefix: string };
    ending: { earliestDay: number; checkEveryDays: number; collapsePopulation: number; collapseCampHpRatio: number };
    performance: {
        targetFrameRate: number; autoQuality: boolean; qualityLevels: QualityLevelDef[];
        lowFpsThreshold: number; highFpsThreshold: number; chunkSize: number; chunkLoadPerFrame: number;
    };
    camera: {
        pitchDeg: number; yawDeg: number; minYawDeg: number; maxYawDeg: number;
        minDist: number; maxDist: number; defaultDist: number; panBounds: number;
        rotateSpeed: number; zoomSpeed: number; panSpeed: number; pitchRange: [number, number];
    };
}

/* ------------------------------------------------------------- resources */

export interface ResourceDef { id: string; name: string; short: string; order: number; baseCap: number; color: [number, number, number]; critical: number; icon: string; desc: string }
export interface SpecialDef { id: string; name: string; color: [number, number, number]; icon: string; desc: string }
export interface FactionDef { id: string; name: string; desc: string }
export interface ResourcesConfig { version: number; resources: ResourceDef[]; specials: SpecialDef[]; factions: FactionDef[] }

/* ------------------------------------------------------------- buildings */

export interface BuildingDef {
    id: string; name: string; cat: string; unique?: boolean; maxCount?: number; tier: number;
    chain?: string; chainLevel?: number; hp: number; model: string; scale: number; height: number;
    workerSlots: number; jobs?: string; wallValue?: number; next?: string;
    cost: CostMap; buildSeconds: number; requires: { building?: string }; tech: string | null;
    effects: Effect[]; desc: string;
}
export interface BuildingCategoryDef { id: string; name: string; order: number }
export interface BuildingsConfig { version: number; categories: BuildingCategoryDef[]; buildings: BuildingDef[] }

/* ----------------------------------------------------------------- techs */

export interface TechDef {
    id: string; name: string; branch: string; tier: number; era: string;
    cost: CostMap; seconds: number; requires: string[]; effects: Effect[]; desc: string; isEraLimit?: boolean;
}
export interface TechEraDef { id: string; level: number; name: string; desc: string }
export interface TechBranchDef { id: string; name: string; order: number; desc: string }
export interface TechsConfig { version: number; eraCap: string; eras: TechEraDef[]; branches: TechBranchDef[]; techs: TechDef[] }

/* ----------------------------------------------------------------- units */

export interface UnitDef {
    id: string; name: string; kind: string; model: string;
    hp: number; atk: number; def: number; range: number; attackInterval: number; speed: number;
    ranged?: boolean; pierce?: number; splash?: number; suppress?: number; noise?: number;
    projectile?: string; ammoPerBattle?: number;
    trainCost: CostMap; trainHours: number; requiresBuilding: string | null; requiresTech: string | null;
    counters: string[]; weakTo: string[]; wallBonus: number; upkeep: CostMap; desc: string;
}
export interface UnitsConfig { version: number; units: UnitDef[] }

/* ----------------------------------------------------------------- squad */

export interface OperatorDef {
    id: string; name: string; codename: string; role: string; model: string;
    hp: number; atk: number; def: number; range: number; attackInterval: number; speed: number;
    ranged?: boolean; pierce?: number; splash?: number; suppress?: number;
    weapon: string; ammoType: string; portrait: [number, number, number];
    perk: string; perkDesc: string; desc: string;
}
export interface WeaponDef {
    id: string; name: string; ammoType: string; damage: number; range: number; interval: number;
    noise: number; armorPierce: number; suppliesAmmo: boolean; splash?: number; desc: string;
}
export interface AmmoPoolDef { id: string; name: string; start: number; color: [number, number, number]; icon: string }
export interface TacticDef {
    id: string; name: string; desc: string; cooldownSec?: number; arrowCost?: number;
    cost?: CostMap; warnNoise?: boolean; modifiers?: { [k: string]: number };
}
export interface SquadConfig {
    version: number; squad: OperatorDef[]; weapons: WeaponDef[]; ammoPools: AmmoPoolDef[];
    rules: {
        autoFireDefault: boolean; ammoNonRenewable: boolean; meleeWhenEmpty: boolean; emptyWeaponName: string;
        volleyAmmoPerShot: number; panicMoraleBonus: number; panicMoraleCooldownHours: number; attractRadiusPerNoise: number; desc: string;
    };
    tactics: TacticDef[];
}

/* --------------------------------------------------------------- enemies */

export interface EnemyDef {
    id: string; name: string; side: string; model: string;
    hp: number; atk: number; def: number; range: number; attackInterval: number; speed: number;
    kind: string; ranged?: boolean; armor?: number; arrowResist?: number; chargeBonus?: number;
    weakTo?: string[]; projectile?: string; splash?: number;
    aura?: { atk: number; morale: number }; loot: { [res: string]: [number, number] }; renown: number; desc: string;
}
export interface EnemiesConfig { version: number; enemies: EnemyDef[] }

/* ----------------------------------------------------------------- waves */

export interface WaveDef {
    id: string; name: string; tier: number; warningHours: number; spawn: string;
    compose: { enemy: string; count: number }[];
    ai: string; targetGate: boolean; ramGate?: boolean; leader?: boolean; loot?: boolean;
    spareable?: boolean; nightOnly?: boolean; noiseTriggered?: boolean; desc: string;
}
export interface WavesConfig {
    version: number; waves: WaveDef[];
    schedule: {
        firstRaidDay: number; intervalDays: [number, number];
        tierByRenown: { renownMin: number; maxTier: number }[];
        tierGrowthPer10Days: number; noiseTriggerReinforce: number;
        mobWhenGrainLow: { grainPerPop: number; chance: number };
    };
}

/* ------------------------------------------------------------------ npcs */

export interface ScheduleEntry { hour: number; state: string; at: string }
export interface NpcDef {
    id: string; name: string; role: string; type: 'functional' | 'story' | 'wanderer'; job: string;
    homeBuilding: string | null; model: string; gender: string; age: number;
    portrait: [number, number, number]; schedule: string;
    stats: { craft: number; combat: number; medicine: number; farming: number; learning: number; charm: number };
    initialAffinity: number; presence: 'start' | 'conditional' | 'eventual';
    startBuilding?: string; arrival?: { dayMin: number; chance: number; condition?: Cond };
    dialogue: string; quests: string[]; bonuses: Effect[]; deathChain: Effect[]; deathDesc: string;
    storyFlags?: string[]; hostile?: boolean; desc: string;
}
export interface WandererDef {
    id: string; namePool: string; role: string; type: 'wanderer'; model: string;
    portrait: [number, number, number]; schedule: string; initialAffinity: number;
    arrival: { chance: number; dayMin: number; gapDays?: number; condition?: Cond };
    stayHours: number; recruitable: boolean; recruitCost?: CostMap; recruitPop?: number;
    recruitUnit?: string; trade?: boolean; blessing?: boolean; hostile?: boolean;
    risk?: number; riskDesc?: string; dialogue: string; desc: string;
}
export interface NpcsConfig {
    version: number;
    affinityLevels: { id: string; min: number; max: number; name: string }[];
    schedulePresets: { [key: string]: ScheduleEntry[] };
    npcs: NpcDef[]; wanderers: WandererDef[];
    behavior: {
        alertOnEnemyRadius: number; fleeMoraleThreshold: number; fightCourage: number;
        workRadius: number; patrolRadius: number; idleWanderRadius: number; thinkInterval: number; scaredHours: number;
    };
}

/* ------------------------------------------------------------- dialogues */

export interface DialogueChoice { text: string; cond?: Cond; effects?: Effect[]; next?: string | null; hint?: string }
export interface DialogueNode { id: string; speaker: string; text: string; choices?: DialogueChoice[]; next?: string | null; effects?: Effect[] }
export interface DialoguesConfig { version: number; dialogues: DialogueNode[] }

/* ---------------------------------------------------------------- quests */

export interface QuestStep { desc: string; cond: Cond }
export interface QuestDef {
    id: string; npc: string; name: string; type: string; index: number;
    requires?: { affinity?: number; questDone?: string; flag?: string };
    steps: QuestStep[]; reward: { effects: Effect[] }; failEffects?: Effect[]; desc: string;
}
export interface QuestsConfig { version: number; quests: QuestDef[] }

/* ---------------------------------------------------------------- events */

export interface EventChoice {
    text: string; cond?: Cond; effects?: Effect[]; result?: string; hint?: string;
    ammoRefund?: { target: string; value: number };
}
export interface EventDef {
    id: string; title: string; category: string; weight: number; cooldownDays: number; once?: boolean;
    conditions: Cond; text: string; choices: EventChoice[]; comment?: string;
}
export interface EventsConfig { version: number; events: EventDef[] }

/* --------------------------------------------------------------- endings */

export interface EndingDef {
    id: string; name: string; order: number; priority: number; scoreThreshold: number;
    title: string; conditions: Cond; altConditions?: Cond; text: string; epilogue: string; unlocks: string[];
}
export interface EndingsConfig {
    version: number; endings: EndingDef[];
    rules: { earliestDay: number; mutuallyExclusive: boolean; priorityOrder: string[]; scorePerFlagWeight: number; desc: string };
}

/* ----------------------------------------------------------------- names */

export interface NamesConfig {
    version: number; surnames: string[]; givenMale: string[]; givenFemale: string[];
    refugee: string[]; merchant: string[]; soldier: string[]; jin: string[]; monk: string[];
    campNames: string[]; nicknames: string[];
}

/* ---------------------------------------------------------------- locale */

export interface LocaleConfig {
    version: number;
    ui: { [key: string]: string };
    hud: { [key: string]: string };
    panel: { [key: string]: string };
    tips: { [key: string]: string };
    battle: { [key: string]: string };
    ending: { [key: string]: string };
    log: { [key: string]: string };
}

/* ---------------------------------------------------------------- models */

export interface ModelItemDef { id: string; path: string; scale: number; yOffset?: number; footprint?: [number, number]; height: number; triangleBudget: number; lod?: boolean; repeat?: boolean }
export interface ModelsConfig {
    version: number; root: string; format: string;
    defaults: { castShadow: boolean; receiveShadow: boolean; lodDistances: number[]; cullDistance: number; autoLod: boolean };
    groups: { group: string; items: ModelItemDef[] }[];
}

/* ----------------------------------------------------------------- audio */

/** 程序化音效合成参数（WebAudio / 微信 WebAudioContext，无音频文件依赖） */
export interface SfxDef {
    id: string; type: string;
    freq: number; freqEnd?: number; dur: number;
    wave: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';
    gain: number; attack?: number; decay?: number; noiseMix?: number; lowpass?: number;
}
export interface MusicDef {
    id: string; name: string; tempo: number; scale: number[]; wave: 'sine' | 'triangle' | 'noise';
    gain: number; droneFreq: number; droneGain: number;
}
export interface AudioConfig {
    version: number; enabled: boolean;
    masterGain: number; maxVoices: number;
    sfx: SfxDef[]; music: MusicDef[];
    /** 事件 → 音效 id 绑定表（事件驱动，避免代码里硬绑） */
    bindings: { [eventName: string]: string };
}

/* ------------------------------------------------------------------- map */

export interface BuildSlotDef { id: string; pos: [number, number, number]; rot: number; size: [number, number]; zone: string; accept: string[]; start: string | null }
export interface WallSlotDef { id: string; pos: [number, number, number]; rot: number; kind: string }
export interface DecorationDef { type: string; pos: [number, number, number]; scale: number }
export interface MapConfig {
    version: number;
    world: {
        size: number; cellSize: number; chunkSize: number; groundY: number; seed: number;
        terrain: { outerHillHeight: number; flatRadius: number; noiseScale: number; colorLow: [number, number, number]; colorHigh: [number, number, number]; roadColor: [number, number, number] };
        palette: { [key: string]: [number, number, number] };
        lighting: {
            sunColor: [number, number, number]; sunIlluminance: number; sunEuler: [number, number, number];
            ambientSky: [number, number, number]; ambientGround: [number, number, number];
            fogColor: [number, number, number]; fogDensity: number;
            nightSunColor: [number, number, number]; nightIlluminance: number;
        };
    };
    camp: {
        center: [number, number, number]; halfSize: number; wallRadius: number; gateAngleDeg: number;
        slots: BuildSlotDef[]; wallSlots: WallSlotDef[];
        gatePos: [number, number, number]; rallyPos: [number, number, number]; centerPos: [number, number, number];
        spawnPoints: { id: string; pos: [number, number, number]; name: string }[];
        npcWanderRadius: number; decorations: DecorationDef[];
    };
}

/* ------------------------------------------------------------ 配置总集 */

/** ConfigLoader 加载完成后的全部配置，游戏运行期只读。 */
export interface GameConfigs {
    balance: BalanceConfig;
    resources: ResourcesConfig;
    buildings: BuildingsConfig;
    techs: TechsConfig;
    units: UnitsConfig;
    squad: SquadConfig;
    enemies: EnemiesConfig;
    waves: WavesConfig;
    npcs: NpcsConfig;
    dialogues: DialoguesConfig;
    quests: QuestsConfig;
    events: EventsConfig;
    endings: EndingsConfig;
    names: NamesConfig;
    locale: LocaleConfig;
    models: ModelsConfig;
    map: MapConfig;
    audio: AudioConfig;
}
