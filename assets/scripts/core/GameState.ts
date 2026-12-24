/**
 * core/GameState.ts
 * ---------------------------------------------------------------------------
 * 运行时状态与存档数据结构。整个游戏的可变状态都集中在这里，SaveSystem 直接
 * 序列化该结构，做到「本地存储全部进度、资源、NPC 状态、弹药数」。
 * ---------------------------------------------------------------------------
 */

export type Vec3Tuple = [number, number, number];

/** 单个弹药池：total 为穿越携带总量（永久不变），left 为余量，used 为已消耗。 */
export interface AmmoPoolState { left: number; total: number; used: number }

/** 建筑实例 */
export interface BuildingInstanceState {
    uid: string;
    defId: string;
    slotId: string;
    hp: number;
    maxHp: number;
    /** 0~1，1 表示建成 */
    progress: number;
    built: boolean;
    level: number;
    rot: number;
    builtDay: number;
    /** 是否为城墙段/城门等特殊位 */
    wallSlot?: string;
}

export interface BuildTaskState { slotId: string; defId: string; progress: number; total: number; workers: number }
export interface ResearchTaskState { techId: string; progress: number; total: number }

/** NPC 运行时状态（含流动 NPC） */
export interface NpcRuntimeState {
    uid: string;
    defId: string;
    name: string;
    role: string;
    model: string;
    alive: boolean;
    /** 是否在寨中（流动 NPC 会离开） */
    present: boolean;
    affinity: number;
    hp: number;
    maxHp: number;
    behavior: string;
    pos: Vec3Tuple;
    homeSlot: string | null;
    arrivedDay: number;
    leaveHour: number;
    deathDay: number;
    deathReason: string;
    isWanderer: boolean;
    hostile: boolean;
    stats: { craft: number; combat: number; medicine: number; farming: number; learning: number; charm: number };
    flags: { [k: string]: unknown };
}

export type QuestStatus = 'locked' | 'active' | 'done' | 'failed';
export interface QuestRuntimeState { status: QuestStatus; step: number; acceptedDay: number; doneDay: number }

/** 特战小队成员 */
export interface SquadMemberState {
    id: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    pos: Vec3Tuple;
    weapon: string;
    ammoType: string;
    /** 是否允许自动开火（默认关闭，需玩家授权） */
    autoFire: boolean;
    kills: number;
}

export interface BattleRuntimeState {
    active: boolean;
    waveId: string;
    waveName: string;
    spawnId: string;
    warningHoursLeft: number;
    nextRaidDay: number;
    escalation: number;
    gateHp: number;
    gateMaxHp: number;
    campHp: number;
    campMaxHp: number;
    enemiesTotal: number;
    enemiesKilled: number;
    hoursElapsed: number;
    autoResolve: boolean;
    lastResult: string;
}

export interface LogEntry { day: number; hour: number; text: string; kind: string }

export interface GameStats {
    kills: number;
    battlesWon: number;
    battlesLost: number;
    jinBattlesWon: number;
    refugeesJoined: number;
    daysSurvived: number;
    ammoUsed: number;
    shotsFired: number;
    buildingsBuilt: number;
    techsResearched: number;
    npcsDied: number;
    popLost: number;
    tradesDone: number;
    gunshotAlerts: number;
}

/** 完整游戏状态（即存档内容） */
export interface GameStateData {
    version: number;
    seed: number;
    randCount: number;
    campName: string;

    time: { day: number; hour: number; seasonIndex: number; year: number; scale: number; totalHours: number };

    resources: { [id: string]: number };
    population: { total: number; able: number; weak: number; old: number; soldiers: number };
    morale: number;
    ration: string;
    renown: number;
    factions: { [id: string]: number };
    noise: number;
    noisePeak: number;

    ammo: { [ammoId: string]: AmmoPoolState };

    buildings: BuildingInstanceState[];
    buildQueue: BuildTaskState[];
    techs: string[];
    research: ResearchTaskState | null;
    units: { [unitId: string]: number };
    trainQueue: { unitId: string; leftHours: number }[];

    npcs: NpcRuntimeState[];
    lastRefugeeDay: number;
    lastDesertDay: number;
    lastWanderDay: number;

    squad: SquadMemberState[];

    battle: BattleRuntimeState;

    flags: { [k: string]: unknown };
    counters: { [k: string]: number };
    endingScore: { [endingId: string]: number };
    endingReached: string;
    endingDay: number;

    quests: { [questId: string]: QuestRuntimeState };

    events: { lastDay: { [eventId: string]: number }; firedOnce: string[]; pendingId: string; history: string[] };

    modifiers: { [k: string]: { value: number; expireHour: number; source: string }[] };

    logs: LogEntry[];
    stats: GameStats;
}

/** 玩家设置（独立于存档，跨局保留） */
export interface GameSettings {
    version: number;
    quality: string;
    autoQuality: boolean;
    musicVolume: number;
    sfxVolume: number;
    timeScale: number;
    showTip: boolean;
    cameraRotate: boolean;
    leftHanded: boolean;
}

/** 存档槽位元信息（用于读档列表） */
export interface SaveSlotMeta {
    slot: number;
    empty: boolean;
    campName: string;
    day: number;
    season: string;
    pop: number;
    ammoLeft: number;
    endingReached: string;
    savedAt: number;
    version: number;
}
