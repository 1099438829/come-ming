/**
 * core/StateFactory.ts
 * ---------------------------------------------------------------------------
 * 开局状态工厂：依据配置表生成一局新游戏的完整初始状态。
 * ---------------------------------------------------------------------------
 */
import { GameConfigs } from '../data/ConfigTypes';
import { GameSettings, GameStateData } from './GameState';
import { Random } from './Random';

export const SETTINGS_VERSION = 1;

/** 默认设置 */
export function createDefaultSettings(cfg: GameConfigs): GameSettings {
    return {
        version: SETTINGS_VERSION,
        quality: 'mid',
        autoQuality: true,
        musicVolume: 0.6,
        sfxVolume: 0.8,
        timeScale: 1,
        showTip: true,
        cameraRotate: true,
        leftHanded: false,
    };
}

/** 由配置表生成初始状态 */
export function createNewState(cfg: GameConfigs, seed?: number): GameStateData {
    const b = cfg.balance;
    const names = cfg.names;
    const rng = new Random(seed ?? (1628 + Math.floor(Math.random() * 100000)));
    const campName = names.campNames[Math.floor(rng.next() * names.campNames.length) % names.campNames.length];

    /* 资源 */
    const resources: { [id: string]: number } = {};
    for (const r of cfg.resources.resources) {
        resources[r.id] = b.start.resources[r.id] !== undefined ? b.start.resources[r.id] : 0;
    }

    /* 弹药池：总量固定，left = total */
    const ammo: GameStateData['ammo'] = {};
    for (const p of cfg.squad.ammoPools) {
        const start = b.start.ammo[p.id] !== undefined ? b.start.ammo[p.id] : p.start;
        ammo[p.id] = { left: start, total: start, used: 0 };
    }

    /* 初始建筑：按 map.json 的 slot.start 落位 */
    const buildings: GameStateData['buildings'] = [];
    let n = 0;
    for (const slot of cfg.map.camp.slots) {
        if (!slot.start) continue;
        const def = cfg.buildings.buildings.find((d) => d.id === slot.start);
        if (!def) continue;
        buildings.push({
            uid: `b${++n}`,
            defId: def.id,
            slotId: slot.id,
            hp: def.hp,
            maxHp: def.hp,
            progress: 1,
            built: true,
            level: 1,
            rot: slot.rot,
            builtDay: 1,
        });
    }

    /* 初始 NPC：presence = start 的功能 NPC */
    const npcs: GameStateData['npcs'] = [];
    let m = 0;
    for (const def of cfg.npcs.npcs) {
        if (def.presence !== 'start') continue;
        npcs.push(makeNpcState(`n${++m}`, def, 1));
    }

    /* 特战小队 */
    const squad: GameStateData['squad'] = [];
    for (const op of cfg.squad.squad) {
        squad.push({
            id: op.id,
            hp: op.hp,
            maxHp: op.hp,
            alive: true,
            pos: [0, 0, 6],
            weapon: op.weapon,
            ammoType: op.ammoType,
            autoFire: cfg.squad.rules.autoFireDefault,
            kills: 0,
        });
    }

    /* 乡勇 */
    const units: { [id: string]: number } = {};
    for (const k in b.start.units) units[k] = b.start.units[k];

    /* 建筑解锁：开局建筑自带的 effects 由 BuildingSystem 在新游戏时统一施加，
       这里只登记科技为空，保证顺序可控。 */
    const state: GameStateData = {
        version: b.save.version,
        seed: rng.seed,
        randCount: 0,
        campName,

        time: {
            day: b.start.day,
            hour: b.time.dayStartHour,
            seasonIndex: b.start.seasonIndex,
            year: b.time.startYear,
            scale: 1,
            totalHours: 0,
        },

        resources,
        population: {
            total: b.start.population.able + b.start.population.weak + b.start.population.old,
            able: b.start.population.able,
            weak: b.start.population.weak,
            old: b.start.population.old,
            soldiers: countUnits(units),
        },
        morale: resources['morale'] !== undefined ? resources['morale'] : 60,
        ration: b.consumption.defaultRation,
        renown: b.start.renown,
        factions: { ...b.start.factions },
        noise: b.start.noise,
        noisePeak: 0,

        ammo,

        buildings,
        buildQueue: [],
        techs: [],
        research: null,
        units,
        trainQueue: [],

        npcs,
        lastRefugeeDay: 0,
        lastDesertDay: 0,
        lastWanderDay: 0,

        squad,

        battle: {
            active: false, waveId: '', waveName: '', spawnId: 'sp_south',
            warningHoursLeft: 0, nextRaidDay: b.battle.firstRaidDay, escalation: 1,
            gateHp: b.battle.gateHpBase, gateMaxHp: b.battle.gateHpBase,
            campHp: b.battle.campHpBase, campMaxHp: b.battle.campHpBase,
            enemiesTotal: 0, enemiesKilled: 0, hoursElapsed: 0, autoResolve: false, lastResult: '',
        },

        flags: { ...b.start.flags },
        counters: {},
        endingScore: {},
        endingReached: '',
        endingDay: 0,

        quests: {},

        events: { lastDay: {}, firedOnce: [], pendingId: '', history: [] },

        modifiers: {},

        logs: [],
        stats: {
            kills: 0, battlesWon: 0, battlesLost: 0, jinBattlesWon: 0,
            refugeesJoined: 0, daysSurvived: 0, ammoUsed: 0, shotsFired: 0,
            buildingsBuilt: buildings.length, techsResearched: 0, npcsDied: 0,
            popLost: 0, tradesDone: 0, gunshotAlerts: 0,
        },
    };
    return state;
}

function countUnits(units: { [id: string]: number }): number {
    let n = 0;
    for (const k in units) n += units[k];
    return n;
}

/** 由 NPC 配置生成运行时状态 */
export function makeNpcState(uid: string, def: GameConfigs['npcs']['npcs'][number], day: number): GameStateData['npcs'][number] {
    return {
        uid,
        defId: def.id,
        name: def.name,
        role: def.role,
        model: def.model,
        alive: true,
        present: true,
        affinity: def.initialAffinity,
        hp: 100,
        maxHp: 100,
        behavior: 'idle',
        pos: [0, 0, 0],
        homeSlot: def.homeBuilding,
        arrivedDay: day,
        leaveHour: -1,
        deathDay: -1,
        deathReason: '',
        isWanderer: false,
        hostile: !!def.hostile,
        stats: { ...def.stats },
        flags: {},
    };
}
