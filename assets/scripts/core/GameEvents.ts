/**
 * core/GameEvents.ts
 * ---------------------------------------------------------------------------
 * 全局事件名常量。所有跨模块通信使用这里定义的字符串，避免拼写漂移。
 * ---------------------------------------------------------------------------
 */
export const GameEvents = {
    /* ---- 生命周期 ---- */
    CONFIG_LOADED: 'config_loaded',
    NEW_GAME_STARTED: 'new_game_started',
    GAME_LOADED: 'game_loaded',
    GAME_PAUSED: 'game_paused',
    GAME_RESUMED: 'game_resumed',
    GAME_OVER: 'game_over',
    ENDING_REACHED: 'ending_reached',

    /* ---- 时间 ---- */
    HOUR_TICK: 'hour_tick',           // (hour:number)
    DAY_BEGIN: 'day_begin',           // (day:number)
    DAY_END: 'day_end',               // (day:number)
    SEASON_CHANGED: 'season_changed', // (season:string)
    TIME_SCALE_CHANGED: 'time_scale_changed',

    /* ---- 资源 ---- */
    RESOURCE_CHANGED: 'resource_changed',   // (id, value, delta)
    RESOURCE_RATE_CHANGED: 'resource_rate_changed',
    MORALE_CHANGED: 'morale_changed',
    RENOWN_CHANGED: 'renown_changed',
    POPULATION_CHANGED: 'population_changed',
    RATION_CHANGED: 'ration_changed',
    STARVING: 'starving',                   // (kind:'grain'|'water')
    AMMO_CHANGED: 'ammo_changed',           // (ammoId, left, total)
    AMMO_EMPTY: 'ammo_empty',               // (ammoId)
    NOISE_CHANGED: 'noise_changed',

    /* ---- 建造 / 科技 ---- */
    BUILD_STARTED: 'build_started',         // (slotId, buildingId)
    BUILD_PROGRESS: 'build_progress',       // (slotId, progress)
    BUILD_FINISHED: 'build_finished',       // (slotId, buildingId)
    BUILD_DAMAGED: 'build_damaged',         // (instanceId, hp)
    BUILD_DESTROYED: 'build_destroyed',     // (instanceId, buildingId)
    BUILDING_CHANGED: 'building_changed',   // 建筑增删后广播（视图重建）
    TECH_STARTED: 'tech_started',
    TECH_FINISHED: 'tech_finished',         // (techId)
    TREE_CHANGED: 'tree_changed',           // 科技/建筑可用性变化

    /* ---- 人口 / 军事 ---- */
    REFUGEES_ARRIVED: 'refugees_arrived',   // (count)
    REFUGEES_JOINED: 'refugees_joined',
    POP_DESERTED: 'pop_deserted',           // (count)
    UNIT_TRAINED: 'unit_trained',           // (unitId)
    UNITS_CHANGED: 'units_changed',
    TRAP_TRIGGERED: 'trap_triggered',

    /* ---- NPC ---- */
    NPC_ARRIVED: 'npc_arrived',             // (npcUid)
    NPC_LEFT: 'npc_left',
    NPC_DIED: 'npc_died',                   // (npcUid, reason)
    NPC_AFFINITY_CHANGED: 'npc_affinity_changed',
    NPC_STATE_CHANGED: 'npc_state_changed', // (npcUid, state)
    DIALOGUE_START: 'dialogue_start',       // (dialogueId, npcUid)
    DIALOGUE_END: 'dialogue_end',
    DIALOGUE_NODE: 'dialogue_node',
    QUEST_ACCEPTED: 'quest_accepted',
    QUEST_UPDATED: 'quest_updated',
    QUEST_COMPLETED: 'quest_completed',

    /* ---- 事件 ---- */
    EVENT_TRIGGERED: 'event_triggered',     // (eventId)
    EVENT_CHOOSEN: 'event_chosen',          // (eventId, choiceIndex)
    LOG_ADDED: 'log_added',                 // (entry)

    /* ---- 战斗 ---- */
    BATTLE_WARNING: 'battle_warning',       // (waveId, hours)
    BATTLE_START: 'battle_start',           // (waveId)
    BATTLE_WAVE_SPAWNED: 'battle_wave_spawned',
    BATTLE_UNIT_DIED: 'battle_unit_died',   // (side, defId)
    BATTLE_DAMAGE: 'battle_damage',         // (pos, amount, kind)
    BATTLE_END: 'battle_end',               // (result)
    FIRED_SHOT: 'fired_shot',               // (weaponId, noise)
    GATE_DESTROYED: 'gate_destroyed',

    /* ---- 交互 / UI ---- */
    SELECTION_CHANGED: 'selection_changed', // (target)
    CAMERA_MOVED: 'camera_moved',
    TOAST: 'toast',                         // (text, kind)
    UI_REFRESH: 'ui_refresh',
    PANEL_OPENED: 'panel_opened',
    PANEL_CLOSED: 'panel_closed',
} as const;

export type GameEventName = typeof GameEvents[keyof typeof GameEvents];
