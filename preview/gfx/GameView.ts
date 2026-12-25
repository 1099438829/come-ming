/**
 * preview/gfx/GameView.ts
 * ---------------------------------------------------------------------------
 * 把真实的 GameContext 状态映射成可渲染场景，并驱动表现层的时间流动：
 *   · 建筑/寨墙/城门按 state.buildings 与 map.json 落位
 *   · NPC、特战小队、乡勇有各自的巡行与驻守位置
 *   · 守城战斗在画面上真实发生：敌军自出兵点行军而来，箭矢往来，墙门掉血
 *   · 战争迷雾随哨楼与巡逻揭开
 * 这里只做表现，所有数值判定仍由 systems/ 负责。
 * ---------------------------------------------------------------------------
 */
import { PreviewGame } from '../engine';
import { WorldRenderer, SceneSnapshot, DecorArt, FieldArt, GhostArt, HitResult } from './WorldRenderer';
import { BuildingArt } from './Buildings';
import { UnitArt, UnitKind } from './Units';
import { Terrain } from './Terrain';
import { MenuItem } from './MapMenu';
import { PlateInput } from './MapLabels';
import { modelBook } from './ModelBook';
import { NpcBehaviorSystem, behaviorName } from './NpcBehavior';

interface SlotDef { id: string; pos: number[]; rot: number; size: number[]; zone: string; accept: string[]; start: string | null }
interface WallSlot { id: string; pos: number[]; rot: number; kind: string }
interface SpawnPoint { id: string; pos: number[]; name: string }
interface DecorDef { type: string; pos: number[]; scale: number }

interface MapConfig {
    world: { size: number; cellSize: number; seed: number; terrain: { outerHillHeight: number; flatRadius: number; noiseScale: number; colorLow: number[]; colorHigh: number[]; roadColor: number[] }; palette: Record<string, number[]>; lighting: Record<string, unknown> };
    camp: {
        center: number[]; halfSize: number; wallRadius: number;
        slots: SlotDef[]; wallSlots: WallSlot[];
        gatePos: number[]; rallyPos: number[]; centerPos: number[];
        spawnPoints: SpawnPoint[]; npcWanderRadius: number; decorations: DecorDef[];
    };
}

/** 一个在场单位的运行时表现状态 */
/** 建筑 id → 图标名，供环形菜单与浮标牌使用 */
export function buildIcon(defId: string): string {
    switch (defId) {
        case 'farm': return 'farm';
        case 'well': return 'well';
        case 'granary': return 'granary';
        case 'house': case 'hovels': return 'house';
        case 'refuge_camp': return 'refugee';
        case 'clinic': return 'heal';
        case 'smithy': return 'smith';
        case 'workshop': return 'rifle';
        case 'drill_ground': return 'train';
        case 'lumber_camp': return 'build';
        case 'iron_mine': return 'smith';
        case 'kiln': return 'cannon';
        case 'market': return 'market';
        case 'chief_hut': return 'star';
        case 'gate': return 'wall';
        case 'watchtower': return 'scout';
        case 'palisade': case 'earth_wall': case 'stone_fort': return 'wall';
        case 'ditch': case 'cheval': case 'trap_pit': return 'trap';
        default: return 'build';
    }
}

interface Actor {
    uid: string;
    kind: UnitKind;
    name: string;
    side: 'ally' | 'enemy' | 'civil';
    x: number; z: number;
    hx: number; hz: number;      // 归位点
    tx: number; tz: number;      // 目标点
    face: number;
    speed: number;
    hpRatio: number;
    count: number;
    mounted: boolean;
    mark: 'quest' | 'talk' | 'alert' | null;
    attack: number;
    wanderT: number;
    alive: boolean;
    fade: number;
    /** 真实血量：取自 enemies.json / units.json / squad.json，伤害按绝对数值结算 */
    hp?: number;
    maxHp?: number;
    /** 敌军定义 id，用于取护甲与名字 */
    enemyDefId?: string;
    /** 行为状态：idle/work/patrol/alert/flee/fight，来自 NPC 状态机 */
    behavior?: string;
}

export interface BattleVisual {
    active: boolean;
    spawnId: string;
    waveName: string;
    /** 0~1 敌军推进进度 */
    progress: number;
    enemies: Actor[];
    volleyT: number;
    resolved: boolean;
    /** 敌军攻门与枪火的计时 */
    enemyActT?: number;
    fireT?: number;
}

export class GameView {
    public renderer: WorldRenderer;
    public game: PreviewGame;
    public map!: MapConfig;

    public buildMode = false;
    public pendingBuildDef = '';
    public selected: { kind: string; uid?: string; slotId?: string; defId?: string; name: string; desc: string } | null = null;
    public hoverInfo: HitResult | null = null;

    public actors: Actor[] = [];
    public battle: BattleVisual = { active: false, spawnId: 'sp_south', waveName: '', progress: 0, enemies: [], volleyT: 0, resolved: false };

    /** 待下达的命令：点了「行军/驻守」后，下一次点地图决定落点 */
    public pendingOrder: { kind: 'march' | 'guard'; group: 'squad' | 'militia' } | null = null;
    /** 已下达的行军命令，画面上会拉出行军线并真的走过去 */
    public marchOrders: { group: string; x: number; z: number; fromX: number; fromZ: number; t: number }[] = [];
    /** 当前选中的编组，用于整队下令 */
    public selectedGroup: 'squad' | 'militia' | null = null;
    /** 正在执行行军命令的单位，其归位点不受周期同步影响 */
    private _marching = new Set<string>();
    /** 战斗演出已结束而战斗状态仍为真时，抑制重复刷出敌军 */
    private _suppressBattleVisual = false;
    /** 人物行为 AI：复用工程里真实的 NpcStateMachine，按 npcs.json 的作息与参数决策 */
    public behavior = new NpcBehaviorSystem();

    private _smokeT = 0;
    private _syncT = 0;
    private _lastDay = -1;
    private _lastBattleActive = false;
    /** 命中反馈：飘字与闪光 */
    public onMessage: ((text: string, kind: string) => void) | null = null;

    constructor(renderer: WorldRenderer, game: PreviewGame) {
        this.renderer = renderer;
        this.game = game;
    }

    /* ------------------------------------------------------------ 初始化 */

    public init(): void {
        // 战术命令由工程里的 TacticsSystem 广播，此处据以演出并结算伤亡
        this.game.ctx.bus.on('tactic_order', (id: string, payload: Record<string, unknown>) => {
            this._onTacticOrder(id, payload || {});
        }, this);
        const cfg = this.game.ctx.cfg as unknown as { map: MapConfig; models: unknown };
        this.map = cfg.map;
        // 模型簿：渲染层的 id、占地、身高、LOD 一律以 models.json 为准
        modelBook.load(cfg.models);
        const w = this.map.world;
        this.renderer.pal.load(w.palette);
        this.renderer.attachTerrain(new Terrain({
            size: w.size,
            cellSize: w.cellSize,
            outerHillHeight: w.terrain.outerHillHeight,
            flatRadius: w.terrain.flatRadius,
            noiseScale: w.terrain.noiseScale,
            colorLow: [w.terrain.colorLow[0], w.terrain.colorLow[1], w.terrain.colorLow[2]],
            colorHigh: [w.terrain.colorHigh[0], w.terrain.colorHigh[1], w.terrain.colorHigh[2]],
            roadColor: [w.terrain.roadColor[0], w.terrain.roadColor[1], w.terrain.roadColor[2]],
        }, w.seed));
        this.renderer.fog.reset();
        this.renderer.fog.revealCircle(0, 0, 20);
        this.behavior.init();
        this.syncActors(true);
        this.rebuildScene();
    }

    /** 新开局后重置表现层 */
    public reset(): void {
        this.actors = [];
        this.pendingOrder = null;
        this.marchOrders = [];
        this.selectedGroup = null;
        this._marching.clear();
        this._suppressBattleVisual = false;
        this.behavior.reset();
        this.renderer.menu.close();
        this.renderer.marchTarget = null;
        this.battle = { active: false, spawnId: 'sp_south', waveName: '', progress: 0, enemies: [], volleyT: 0, resolved: false, enemyActT: 0, fireT: 0 };
        this.renderer.effects.clear();
        this.renderer.fog.reset();
        this.renderer.fog.revealCircle(0, 0, 20);
        this.selected = null;
        this.syncActors(true);
        this.rebuildScene();
    }

    /* ------------------------------------------------------------ 坐标 */

    public slotPos(slotId: string): [number, number] {
        const s = this.map.camp.slots.find((x) => x.id === slotId) || this.map.camp.wallSlots.find((x) => x.id === slotId);
        return s ? [s.pos[0], s.pos[2]] : [0, 0];
    }
    public slotSize(slotId: string): [number, number] {
        const s = this.map.camp.slots.find((x) => x.id === slotId);
        return s ? [s.size[0], s.size[1]] : [3, 3];
    }
    public spawnPos(id: string): [number, number] {
        const s = this.map.camp.spawnPoints.find((x) => x.id === id) || this.map.camp.spawnPoints[0];
        return [s.pos[0], s.pos[2]];
    }

    /* ------------------------------------------------------- 场景装配 */

    /** 把当前状态装配为渲染快照 */
    public rebuildScene(): void {
        const c = this.game.ctx;
        const st = c.state;
        const scene: SceneSnapshot = this.renderer.scene;

        /* --- 建筑 --- */
        const buildings: (BuildingArt & { uid?: string; defId?: string; slotId?: string; label?: string })[] = [];
        const fields: FieldArt[] = [];

        for (const inst of st.buildings) {
            const def = c.idx.building.get(inst.defId);
            if (!def) continue;
            const [x, z] = this.slotPos(inst.slotId);
            const [sw, sd] = this.slotSize(inst.slotId);
            // 占地与身高以 models.json 为准（与工程侧 ModelFactory 生成的模型同尺寸），
            // 槽位尺寸只作上限，避免模型大到压住邻位
            const [mw, md] = modelBook.footprintOf(def.model, [sw, sd]);
            const scale = Math.min(def.scale || 1, Math.max(sw, sd) / Math.max(0.01, Math.max(mw, md)) || 1);
            const w = Math.min(sw, mw);
            const d = Math.min(sd, md);
            const mh = modelBook.heightOf(def.model, def.height);
            if (def.id === 'farm') {
                fields.push({ x, z, w, d });
                continue;
            }
            buildings.push({
                id: def.model, x, z,
                w: w * scale, d: d * scale, h: mh,
                progress: inst.progress, hpRatio: inst.maxHp > 0 ? inst.hp / inst.maxHp : 1,
                built: inst.built,
                selected: !!this.selected && this.selected.uid === inst.uid,
                uid: inst.uid, defId: def.id, slotId: inst.slotId, label: def.name,
            });
        }

        /* --- 寨墙环 --- */
        const wallDefId = this._currentWallDef();
        const wallDef = c.idx.building.get(wallDefId);
        const wallRing: SceneSnapshot['wallRing'] = [];
        for (const ws of this.map.camp.wallSlots) {
            const inst = st.buildings.find((b) => b.slotId === ws.id);
            const kind = ws.kind;
            let defId = wallDefId;
            if (kind === 'gate') defId = 'gate';
            else if (kind === 'tower') defId = 'watchtower';
            const def = c.idx.building.get(defId);
            // 寨墙各段高度同样取自 models.json
            const h = def ? modelBook.heightOf(def.model, def.height) : 2.4;
            const segLen = kind === 'tower' ? 2.6 : (kind === 'gate' ? 4.4 : 9.6);
            const thick = kind === 'tower' ? 2.6 : (wallDefId === 'stone_fort' ? 1.6 : (wallDefId === 'earth_wall' ? 1.3 : 0.8));
            const rot = ((ws.rot || 0) * Math.PI) / 180;
            const along = Math.abs(Math.cos(rot)) > 0.5;
            const hpRatio = inst ? (inst.maxHp > 0 ? inst.hp / inst.maxHp : 1) : (wallDef ? 1 : 0);
            buildings.push({
                id: defId, x: ws.pos[0], z: ws.pos[2],
                w: along ? segLen : thick, d: along ? thick : segLen, h,
                progress: inst ? inst.progress : 1,
                hpRatio: kind === 'gate' ? st.battle.gateHp / Math.max(1, st.battle.gateMaxHp) : hpRatio,
                built: !!inst || kind === 'tower',
                selected: !!this.selected && this.selected.slotId === ws.id,
                slotId: ws.id, defId, label: def ? def.name : '',
            });
            wallRing.push({ x: ws.pos[0], z: ws.pos[2], r: segLen, kind, defId, hpRatio });
        }
        scene.wallRing = wallRing;

        /* --- 装饰 --- */
        const decorations: DecorArt[] = this.map.camp.decorations.map((d) => ({
            type: d.type, x: d.pos[0], z: d.pos[2], scale: d.scale,
        }));
        scene.decorations = decorations;
        scene.braziers = this.map.camp.decorations.filter((d) => d.type === 'brazier').map((d) => ({ x: d.pos[0], z: d.pos[2] }));

        /* --- 可建地块 --- */
        const ghosts: GhostArt[] = [];
        if (this.buildMode) {
            const sys = c.systems.building;
            for (const slot of this.map.camp.slots) {
                if (sys.instanceAt(slot.id)) continue;
                const [x, z] = this.slotPos(slot.id);
                const [w, d] = this.slotSize(slot.id);
                let ok = false;
                if (this.pendingBuildDef) {
                    const opts = sys.optionsForSlot(slot.id);
                    ok = opts.some((o) => o.def.id === this.pendingBuildDef && o.canBuild);
                } else {
                    ok = sys.optionsForSlot(slot.id).length > 0;
                }
                ghosts.push({ slotId: slot.id, x, z, w, d, ok });
            }
        }

        /* --- 农田 --- */
        scene.fields = fields;
        scene.buildings = buildings;
        scene.ghosts = ghosts;
        scene.buildMode = this.buildMode;
        scene.selectedSlot = this.selected && this.selected.slotId ? this.selected.slotId : null;
        scene.hoverSlot = this.hoverInfo && this.hoverInfo.slotId ? this.hoverInfo.slotId : null;
        scene.units = this._unitArts();
    }

    private _currentWallDef(): string {
        const st = this.game.ctx.state;
        for (const id of ['stone_fort', 'earth_wall', 'palisade']) {
            if (st.buildings.some((b) => b.defId === id && b.built)) return id;
        }
        return 'palisade';
    }

    private _unitArts(): UnitArt[] {
        const out: UnitArt[] = [];
        for (const a of this.actors) {
            if (!a.alive && a.fade <= 0) continue;
            out.push({
                uid: a.uid, kind: a.kind, name: a.name,
                x: a.x, z: a.z, face: a.face,
                hpRatio: a.alive ? a.hpRatio : Math.max(0, a.fade),
                count: a.count > 1 ? a.count : undefined,
                side: a.side,
                selected: !!this.selected && this.selected.uid === a.uid,
                attack: a.attack,
                mounted: a.mounted,
                mark: a.mark,
                behavior: a.behavior,
            });
        }
        return out;
    }

    /* ------------------------------------------------------- 在场单位 */

    /** 依据真实状态生成/更新在场人物与部队 */
    public syncActors(force = false): void {
        const c = this.game.ctx;
        const st = c.state;
        const seen = new Set<string>();
        const ensure = (uid: string, make: () => Actor): Actor => {
            seen.add(uid);
            let a = this.actors.find((x) => x.uid === uid);
            if (!a) { a = make(); this.actors.push(a); }
            a.alive = true;
            a.fade = 1;
            return a;
        };

        /* NPC：按居所落位，在寨内巡行 */
        for (const n of st.npcs) {
            if (!n.alive || !n.present) continue;
            const def = c.idx.npc.get(n.defId);
            const slot = def && def.homeBuilding ? def.homeBuilding : 's_chief';
            const [sx, sz] = this.slotPos(slot);
            // 模型 id 直接取配置表：铁牛是 npc_smith、额尔赫是 npc_jinchief，各有其形
            const kind: UnitKind = modelBook.canon((def && def.model) || n.model || 'npc_steward');
            const a = ensure('npc:' + n.uid, () => ({
                uid: 'npc:' + n.uid, kind, name: n.name, side: 'civil',
                x: sx + 0.8, z: sz + 1.4, hx: sx + 0.8, hz: sz + 1.4, tx: sx, tz: sz,
                face: Math.random() * Math.PI * 2, speed: 1.1 + Math.random() * 0.5,
                hpRatio: n.hp / Math.max(1, n.maxHp), count: 1, mounted: false,
                mark: (def && def.quests && def.quests.length > 0) ? 'talk' : null,
                attack: 0, wanderT: Math.random() * 3, alive: true, fade: 1,
            }));
            a.hpRatio = n.hp / Math.max(1, n.maxHp);
            a.behavior = n.behavior;
            // 有可接任务时头顶感叹号
            if (def && def.quests && def.quests.length > 0) {
                const qv = c.systems.quest.questsOfNpc(n.defId);
                a.mark = qv.some((q) => q.canAccept) ? 'quest' : (qv.some((q) => q.status === 'active') ? 'talk' : null);
            } else a.mark = null;
        }

        /* 村民：人数随人口 */
        const villagers = Math.max(0, Math.min(8, Math.floor(st.population.total / 4)));
        for (let i = 0; i < villagers; i++) {
            const ang = (i / Math.max(1, villagers)) * Math.PI * 2;
            const hx = Math.cos(ang) * 6.5;
            const hz = Math.sin(ang) * 6.5;
            ensure('vil:' + i, () => ({
                uid: 'vil:' + i, kind: i % 2 === 0 ? 'villager_m' : 'villager_f', name: i % 2 === 0 ? '寨中丁口' : '寨中妇孺', side: 'civil',
                x: hx, z: hz, hx, hz, tx: hx, tz: hz,
                face: Math.random() * Math.PI * 2, speed: 0.9 + Math.random() * 0.6,
                hpRatio: 1, count: 1, mounted: false, mark: null,
                attack: 0, wanderT: Math.random() * 4, alive: true, fade: 1,
            }));
        }

        /* 特战小队：五人，平时在聚义堂前，守城时上墙 */
        const rally = this.map.camp.rallyPos;
        st.squad.forEach((m, i) => {
            const op = c.idx.operator.get(m.id);
            const onWall = st.battle.active;
            const ang = onWall ? (i / 5) * Math.PI * 2 : 0;
            const hx = onWall ? Math.cos(ang) * (this.map.camp.wallRadius - 1) : rally[0] + (i - 2) * 1.6;
            const hz = onWall ? Math.sin(ang) * (this.map.camp.wallRadius - 1) : rally[2];
            const kind: UnitKind = modelBook.canon(op ? op.model : 'op_leader');
            const a = ensure('sq:' + m.id, () => ({
                uid: 'sq:' + m.id, kind, name: op ? op.name : m.id, side: 'ally',
                x: hx, z: hz, hx, hz, tx: hx, tz: hz,
                face: Math.PI, speed: 2.4, hpRatio: m.hp / Math.max(1, m.maxHp),
                count: 1, mounted: false, mark: null, attack: 0, wanderT: 0, alive: true, fade: 1,
            }));
            // 行军途中不可把归位点拉回集结处，否则命令会被周期性同步吞掉
            if (!this._marching.has(a.uid)) { a.hx = hx; a.hz = hz; }
            a.hpRatio = m.hp / Math.max(1, m.maxHp);
            if (!m.alive) { a.alive = false; }
        });

        /* 乡勇：按兵种成群，守城时列于墙上 */
        const drill = this.map.camp.slots.find((s) => s.id === 's_drill');
        const dpos: [number, number] = drill ? [drill.pos[0], drill.pos[2]] : [0, 0];
        let gi = 0;
        for (const unitId in st.units) {
            const n = st.units[unitId];
            if (n <= 0) continue;
            const def = c.idx.unit.get(unitId);
            const kind: UnitKind = modelBook.canon(def ? def.model : 'unit_spear');
            const onWall = st.battle.active;
            const t = gi * 0.9;
            const hx = onWall ? Math.cos(t) * (this.map.camp.wallRadius - 1.2) : dpos[0] + Math.cos(t) * 2.4;
            const hz = onWall ? Math.sin(t) * (this.map.camp.wallRadius - 1.2) : dpos[1] + Math.sin(t) * 2.0;
            const a = ensure('un:' + unitId, () => ({
                uid: 'un:' + unitId, kind, name: def ? def.name : unitId, side: 'ally',
                x: hx, z: hz, hx, hz, tx: hx, tz: hz,
                face: Math.PI, speed: 1.8, hpRatio: 1, count: n,
                mounted: false, mark: null, attack: 0, wanderT: 0, alive: true, fade: 1,
            }));
            a.count = n;
            if (!this._marching.has(a.uid)) { a.hx = hx; a.hz = hz; }
            gi++;
        }

        /* 流动 NPC 与流民：在场者 */
        for (const n of st.npcs) {
            if (!n.isWanderer || !n.present || !n.alive) continue;
            const ang = (this._hash(n.uid) % 360) * (Math.PI / 180);
            const hx = Math.cos(ang) * 12;
            const hz = Math.sin(ang) * 12;
            // 流动 NPC 的模型同样取自配置表（npcs.json wanderers[].model）
            const wdef = c.idx.wanderer.get(n.defId);
            const kind: UnitKind = modelBook.canon(
                (wdef && (wdef as { model?: string }).model)
                || n.model
                || (n.role === '行商' || n.role === '货郎' ? 'npc_peddler'
                    : n.role === '游方僧' || n.role === '僧' ? 'npc_monk'
                        : n.role === '溃卒' ? 'npc_deserter' : 'npc_refugee'));
            ensure('wan:' + n.uid, () => ({
                uid: 'wan:' + n.uid, kind, name: n.name, side: 'civil',
                x: hx, z: hz, hx, hz, tx: hx, tz: hz,
                face: 0, speed: 1.2, hpRatio: 1, count: 1, mounted: false,
                mark: 'talk', attack: 0, wanderT: 1, alive: true, fade: 1,
            }));
        }

        /* 离场者淡出 */
        for (const a of this.actors) {
            if (!seen.has(a.uid) && a.side !== 'enemy') {
                if (force) { a.alive = false; a.fade = 0; }
                else if (a.alive) { a.alive = false; }
            }
        }
        this.actors = this.actors.filter((a) => a.alive || a.fade > 0);
    }

    private _hash(s: string): number {
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return Math.abs(h);
    }

    /* ------------------------------------------------------- 每帧推进 */

    public update(dt: number, time: number): void {
        const c = this.game.ctx;
        if (!c || !c.state) return;
        const st = c.state;
        const pal = this.renderer.pal;

        /* 昼夜与季节 */
        pal.setHour(st.time.hour);
        pal.seasonIndex = st.time.seasonIndex;

        /* 每日或状态变化时重建场景 */
        this._syncT += dt;
        if (this._syncT > 420 || st.time.day !== this._lastDay) {
            this._syncT = 0;
            this._lastDay = st.time.day;
            this.syncActors();
            this.rebuildScene();
            this._updateFogSources();
        }

        /* 人物移动 */
        const night = st.time.hour >= 21 || st.time.hour < 5;
        for (const a of this.actors) {
            if (!a.alive) { a.fade = Math.max(0, a.fade - dt / 900); continue; }
            a.attack = Math.max(0, a.attack - dt / 420);
            if (a.side === 'enemy') { this._stepEnemy(a, dt); continue; }
            // 人物按行为状态机行动：空闲 / 劳作 / 巡逻 / 警戒 / 逃跑 / 战斗
            if (a.side === 'civil' && !a.uid.startsWith('sq:') && !a.uid.startsWith('un:')) {
                this._driveByBehavior(a, dt, night);
            } else {
                a.tx = a.hx; a.tz = a.hz;
            }
            this._moveToward(a, dt);
        }

        /* 炊烟 */
        this._smokeT += dt;
        if (this._smokeT > 340) {
            this._smokeT = 0;
            for (const b of st.buildings) {
                if (!b.built) continue;
                const def = c.idx.building.get(b.defId);
                if (!def) continue;
                if (['chief_hut', 'house', 'smithy', 'clinic', 'kiln', 'granary'].indexOf(def.id) < 0) continue;
                if (Math.random() > 0.4) continue;
                const [x, z] = this.slotPos(b.slotId);
                this.renderer.effects.spawnSmoke(x, def.height * 0.9, z, def.id === 'smithy' || def.id === 'kiln');
            }
        }

        /* 战斗表现 */
        this._updateBattle(dt, time);

        /* 行军命令推进：拉出行军线，抵达后撤线 */
        this._updateMarches(dt);

        /* 浮标牌每帧跟随真实状态 */
        this.renderer.plates = this.buildPlates();
        // 名牌随等级、耐久与营造进度而变，故逐帧取最新，而非只在重建场景时取一次
        this.renderer.platesFn = () => this.buildPlates();

        /* 环形菜单跟随世界锚点，缩放平移时不脱靶 */
        const menu = this.renderer.menu;
        if (menu.isOpen && this._menuWorldAnchor) {
            const [ax, az] = this._menuWorldAnchor;
            const s2 = this.renderer.proj.project(ax, 0, az);
            menu.moveTo(s2[0], s2[1]);
        }

        this.renderer.fog.update();
    }

    /** 行军线推进与抵达判定 */
    private _updateMarches(dt: number): void {
        const fx = this.renderer.effects;
        // 重建我方行军线（敌军行军线由战斗表现维护）
        fx.marches = fx.marches.filter((m) => m.color !== '#e8cd96');
        let target: { x: number; z: number; fromX: number; fromZ: number; color: string } | null = null;
        for (const m of this.marchOrders) {
            m.t += dt;
            const members = this.actors.filter((a) => a.alive && (
                m.group === 'squad' ? a.uid.startsWith('sq:') : a.uid.startsWith('un:')));
            if (!members.length) { m.t = 1e9; continue; }
            let moving = false;
            let cx = 0; let cz = 0;
            for (const a of members) {
                cx += a.x; cz += a.z;
                if (Math.hypot(a.x - a.hx, a.z - a.hz) > 0.5) moving = true;
            }
            cx /= members.length; cz /= members.length;
            if (moving) {
                fx.marches.push({ pts: [[cx, cz], [m.x, m.z]], progress: Math.min(1, m.t / 4000), color: '#e8cd96', dashed: true });
                if (!target) target = { x: m.x, z: m.z, fromX: cx, fromZ: cz, color: '#e8cd96' };
            } else {
                m.t = 1e9;   // 已抵达
                for (const a of members) this._marching.delete(a.uid);
            }
        }
        this.marchOrders = this.marchOrders.filter((m) => m.t < 1e9);
        this.renderer.marchTarget = target;
    }

    /**
     * 按行为状态机驱动一个人物：先按 npcs.json 的作息与敌情决策，
     * 再在目标点周围以其状态对应的半径活动。写回 state.npcs[].behavior，
     * 使任务、事件与画面看到的是同一个状态。
     */
    private _driveByBehavior(a: Actor, dt: number, night: boolean): void {
        const c = this.game.ctx;
        const st = c.state;
        const isNpc = a.uid.startsWith('npc:') || a.uid.startsWith('wan:');
        const stateUid = isNpc ? a.uid.replace(/^(npc:|wan:)/, '') : '';

        // 百姓无独立状态，仍按作息作简略劳作与归家
        if (!isNpc) {
            a.wanderT -= dt / 1000;
            if (a.wanderT <= 0) {
                a.wanderT = 3 + Math.random() * 4;
                const r = night ? 1.0 : 3.2;
                a.tx = a.hx + (Math.random() - 0.5) * r * 2;
                a.tz = a.hz + (Math.random() - 0.5) * r * 2;
                a.behavior = night ? 'idle' : 'work';
            }
            return;
        }

        const n = st.npcs.find((x) => x.uid === stateUid);
        const rt = this.behavior.ensure(a.uid, stateUid, n ? n.defId : '');

        rt.thinkT -= dt / 1000;
        if (rt.thinkT <= 0) {
            rt.thinkT = (c.cfg.npcs.behavior.thinkInterval || 0.6) + Math.random() * 0.4;
            // 最近的敌军距离，用于警戒判定
            let nearest = 999;
            for (const e of this.battle.enemies) {
                if (!e.alive) continue;
                nearest = Math.min(nearest, Math.hypot(e.x - a.x, e.z - a.z));
            }
            const hour = st.time.hour;
            const res = this.behavior.decide(a.uid, { x: a.x, z: a.z }, {
                hour,
                battleActive: st.battle.active,
                nearestEnemyDist: nearest,
                morale: st.morale,
                resolvePlace: (at: string, defId: string) => this._placeFor(at, defId),
            });
            a.behavior = res.state;
            if (res.target) {
                a.hx = res.target.x;
                a.hz = res.target.z;
            }
        }
        // 在目标点周围按状态对应的半径活动
        const radius = rt.target ? rt.target.radius : 1.5;
        a.wanderT -= dt / 1000;
        if (a.wanderT <= 0) {
            a.wanderT = 1.8 + Math.random() * 3.2;
            const ang = Math.random() * Math.PI * 2;
            const r = Math.random() * radius;
            a.tx = a.hx + Math.cos(ang) * r;
            a.tz = a.hz + Math.sin(ang) * r;
        }
        a.speed = a.behavior === 'flee' ? 2.6 : a.behavior === 'fight' ? 2.2 : a.behavior === 'patrol' ? 1.6 : 1.1;
    }

    /** 把配置里的去处名（home / yard / wall / gate / 建筑 id）解算为世界坐标 */
    private _placeFor(at: string, defId: string): { x: number; z: number } | null {
        const c = this.game.ctx;
        const camp = this.map.camp;
        if (at === 'gate') return { x: camp.gatePos[0], z: camp.gatePos[2] - 1.5 };
        if (at === 'wall') {
            const a = (this._hash(defId) % 360) * (Math.PI / 180);
            return { x: Math.cos(a) * (camp.wallRadius - 1.2), z: Math.sin(a) * (camp.wallRadius - 1.2) };
        }
        if (at === 'yard') {
            const a = (this._hash(defId + 'yard') % 360) * (Math.PI / 180);
            return { x: Math.cos(a) * 5.5, z: Math.sin(a) * 5.5 };
        }
        // home 或具名建筑：取该 NPC 的 homeBuilding 对应槽位
        const def = c.idx.npc.get(defId) as unknown as { homeBuilding?: string } | undefined;
        const buildingId = at === 'home' ? (def && def.homeBuilding) : at;
        if (buildingId) {
            const inst = c.state.buildings.find((b) => b.defId === buildingId);
            if (inst) {
                const [x, z] = this.slotPos(inst.slotId);
                return { x: x + 1.2, z: z + 1.4 };
            }
            // 建筑未造时退回寨院
            const slot = this.map.camp.slots.find((s) => s.accept && s.accept.length >= 0 && buildingId === 'farm' ? s.zone === 'farm' : false);
            if (slot) return { x: slot.pos[0], z: slot.pos[2] };
        }
        const a2 = (this._hash(defId + at) % 360) * (Math.PI / 180);
        return { x: Math.cos(a2) * 4.5, z: Math.sin(a2) * 4.5 };
    }

    private _moveToward(a: Actor, dt: number): void {
        const dx = a.tx - a.x;
        const dz = a.tz - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.06) return;
        const step = Math.min(d, a.speed * dt / 1000);
        a.x += (dx / d) * step;
        a.z += (dz / d) * step;
        a.face = Math.atan2(dx, dz);
    }

    private _updateFogSources(): void {
        const c = this.game.ctx;
        const st = c.state;
        const src: { x: number; z: number; r: number }[] = [{ x: 0, z: 0, r: 19 }];
        for (const b of st.buildings) {
            if (!b.built) continue;
            const def = c.idx.building.get(b.defId);
            if (!def) continue;
            if (def.id === 'watchtower') { const [x, z] = this.slotPos(b.slotId); src.push({ x, z, r: 26 }); }
        }
        // 斥候/小队在寨外时揭开
        for (const a of this.actors) {
            if (a.side === 'ally' && Math.hypot(a.x, a.z) > 14) src.push({ x: a.x, z: a.z, r: 14 });
        }
        // 来敌方向可见
        if (st.battle.active || st.battle.warningHoursLeft > 0) {
            const [sx, sz] = this.spawnPos(st.battle.spawnId || 'sp_south');
            src.push({ x: sx, z: sz, r: 20 });
        }
        void c;
        this.renderer.setFogSources(src);
    }

    /* ------------------------------------------------------- 战斗表现 */

    private _updateBattle(dt: number, time: number): void {
        const c = this.game.ctx;
        const st = c.state;
        const b = st.battle;
        const fx = this.renderer.effects;

        if (!b.active) this._suppressBattleVisual = false;
        if (b.active && !this._lastBattleActive && !this._suppressBattleVisual) {
            this._startBattleVisual();
        }
        this._lastBattleActive = b.active;

        if (!this.battle.active) { fx.marches.length = 0; return; }

        this.battle.progress = Math.min(1, this.battle.progress + dt / 14000);
        this.battle.volleyT += dt;
        this.battle.enemyActT = (this.battle.enemyActT || 0) + dt;
        this.battle.fireT = (this.battle.fireT || 0) + dt;

        const holding = this._tacticIsActive('hold');
        const sallying = this._tacticIsActive('sally');
        const retreated = this._tacticIsActive('retreat');

        /* 墙上弓弩齐射：伤害取自真实军力，据守时更准，出寨时墙上火力转弱 */
        const volleyGap = holding ? 780 : (sallying ? 1500 : 1000);
        if (this.battle.volleyT > volleyGap) {
            this.battle.volleyT = 0;
            const archers = this.actors.filter((a) => a.side === 'ally'
                && (a.kind === 'unit_archer' || a.kind === 'unit_crossbow'
                    || a.kind === 'militia_archer' || a.kind === 'militia_crossbow'));
            let shots = 0;
            for (const s of archers) {
                const target = this._nearestEnemy(s.x, s.z);
                if (!target) continue;
                fx.addProjectile({
                    x1: s.x, y1: 1.6, z1: s.z,
                    x2: target.x, y2: 1.0, z2: target.z,
                    t: 0, kind: modelBook.canon(s.kind) === 'unit_crossbow' ? 'bolt' : 'arrow',
                });
                s.attack = 1;
                shots++;
            }
            // 弓弩杀伤：以真实远程战力折算，据守加成来自战术表
            if (shots > 0) {
                // 每轮墙上弓弩的杀伤：以远程战力折算，据守有加成，出寨则转弱
                const mul = holding ? 1.15 : (sallying ? 0.6 : 1);
                const dmg = c.systems.military.rangedPower() * 0.5 * mul * (c.systems.modifier.mul('rangedMul', undefined) || 1);
                this._damageEnemies(dmg, 'arrow');
            }
        }

        /* 小队枪火：仅在热兵器被授权后自动射击，每一发都从全局弹药里扣掉 */
        const bm = c.systems.battleMgr as unknown as { tactics: { firearmAuthorized: boolean } };
        if (bm && bm.tactics && bm.tactics.firearmAuthorized && this.battle.fireT > 1300) {
            this.battle.fireT = 0;
            const shooters = this.actors.filter((a) => a.side === 'ally' && a.uid.startsWith('sq:') && a.alive);
            for (const s of shooters) {
                if (c.systems.ammo.totalLeft() <= 0) break;
                const target = this._nearestEnemy(s.x, s.z);
                if (!target) continue;
                const m = st.squad.find((x) => 'sq:' + x.id === s.uid);
                if (!m) continue;
                if (!c.systems.ammo.fire(m.weapon, m.id)) continue;    // 真实扣弹，不可复得
                fx.addProjectile({ x1: s.x, y1: 1.5, z1: s.z, x2: target.x, y2: 1.0, z2: target.z, t: 0, kind: 'shot' });
                fx.spawnMuzzleFlash(s.x, 1.5, s.z);
                s.attack = 1;
                fx.spawnSmoke(s.x, 1.5, s.z, true);
                this._damageEnemies(38 + Math.random() * 14, 'shot');
                // 枪声吸引更多敌军：这是「开枪的代价」
                if (Math.random() < 0.22) this._reinforceFromNoise();
            }
        }

        /* 敌军攻门：按波次战力与战术修饰扣寨门耐久 */
        if (this.battle.enemyActT > 1100) {
            this.battle.enemyActT = 0;
            const alive = this.battle.enemies.filter((e) => e.alive).length;
            if (alive > 0) {
                const pressure = c.systems.battle.enemyPower() * 0.0035 * alive
                    * (holding ? 0.85 : 1) * (retreated ? 0.75 : 1)
                    / Math.max(1, 1 + c.systems.building.defenseValue * 0.02);
                this._damageGate(pressure);
                // 攻门演出
                const gate = this.map.camp.gatePos;
                for (const e of this.battle.enemies) {
                    if (!e.alive) continue;
                    if (Math.hypot(e.x - gate[0], e.z - gate[2]) < 4 && Math.random() < 0.3) {
                        e.attack = 1;
                        fx.spawnHit(e.x, 1.2, e.z, false);
                        fx.spawnDust(e.x, e.z, 2);
                    }
                }
            }
        }

        /* 胜负判定：敌军尽殁则胜，内寨破则败 */
        const aliveEnemies = this.battle.enemies.filter((e) => e.alive).length;
        if (aliveEnemies === 0 && !this.battle.resolved) {
            this.battle.resolved = true;
            c.systems.battle.finishBattle('victory');
            return;
        }
        if (st.battle.campHp <= 0 && !this.battle.resolved) {
            this.battle.resolved = true;
            c.systems.battle.finishBattle('defeat');
            return;
        }

        void time;
    }

    /** 当前战术是否在生效期（冷却未走完即视为生效） */
    private _tacticIsActive(id: string): boolean {
        const bm = this.game.ctx.systems.battleMgr as unknown as { current?: string; tactics: { list(): { def: { id: string }; available: boolean; reason: string }[] } };
        if (!bm) return false;
        if (bm.current === id) return true;
        try {
            const v = bm.tactics.list().find((x) => x.def.id === id);
            return !!v && !v.available && v.reason.indexOf('冷却') >= 0;
        } catch { return false; }
    }

    /**
     * 对在场敌军造成伤害并演出；返回阵亡数。
     * 伤害按绝对血量结算，逐敌按其护甲减免，先伤逼近寨门者——
     * 数值全部来自 enemies.json 与 units.json，不写死比例。
     */
    private _damageEnemies(total: number, source: string): number {
        const c = this.game.ctx;
        const st = c.state;
        const living = this.battle.enemies.filter((e) => e.alive);
        if (!living.length || total <= 0) return 0;
        const gate = this.map.camp.gatePos;
        living.sort((a, b) =>
            Math.hypot(a.x - gate[0], a.z - gate[2]) - Math.hypot(b.x - gate[0], b.z - gate[2]));
        let kills = 0;
        let remaining = total;
        for (const e of living) {
            if (remaining <= 0.5) break;
            const def = e.enemyDefId ? c.idx.enemy.get(e.enemyDefId) : null;
            const armor = def ? def.def : 2;
            const mitigate = 1 / (1 + armor * 0.05);       // 护甲减免
            const maxHp = e.maxHp || 60;
            if (e.hp === undefined) e.hp = maxHp * e.hpRatio;
            const dealt = Math.min(e.hp, remaining * mitigate);
            e.hp = Math.max(0, e.hp - dealt);
            remaining -= dealt / Math.max(0.05, mitigate);
            e.hpRatio = Math.max(0, e.hp / maxHp);
            if (e.hp <= 0) {
                e.alive = false;
                e.fade = 1;
                this.renderer.effects.spawnHit(e.x, 1, e.z, true);
                this.renderer.effects.spawnText(e.x, 2.4, e.z, '溃', '#d9a441');
                kills++;
            } else {
                this.renderer.effects.spawnHit(e.x, 1, e.z, false);
            }
        }
        if (kills > 0) {
            st.battle.enemiesKilled = Math.min(st.battle.enemiesTotal, st.battle.enemiesKilled + kills);
            st.stats.kills += kills;
            st.counters['kills'] = (st.counters['kills'] || 0) + kills;
        }
        void source;
        return kills;
    }

    /** 寨门与内寨承伤 */
    private _damageGate(amount: number): void {
        const c = this.game.ctx;
        const st = c.state;
        if (st.battle.gateHp > 0) {
            st.battle.gateHp = Math.max(0, st.battle.gateHp - amount);
            if (st.battle.gateHp <= 0) {
                c.log('寨门被攻破了！', 'danger');
                this.renderer.effects.spawnDust(this.map.camp.gatePos[0], this.map.camp.gatePos[2], 14);
                this.onMessage && this.onMessage('寨门告破，退守内寨！', 'danger');
            }
        } else {
            st.battle.campHp = Math.max(0, st.battle.campHp - amount * 1.3);
        }
    }

    /** 枪声引来的敌军：这是开枪的代价，写进硬规则 */
    private _reinforceFromNoise(): void {
        const c = this.game.ctx;
        const st = c.state;
        const b = st.battle;
        if (!b.active || this.battle.enemies.length > 26) return;
        const [sx, sz] = this.spawnPos(b.spawnId || 'sp_south');
        const def = c.idx.enemy.get('jin_infantry');
        const kind: UnitKind = modelBook.canon(def ? def.model : 'enemy_infantry');
        const i = this.battle.enemies.length;
        const maxHp = Math.max(10, Math.round((def ? def.hp : 105) * (1 + (b.escalation - 1) * 0.5)));
        const a: Actor = {
            uid: `en:n${i}`, kind, name: '闻声而至的敌军', side: 'enemy',
            x: sx + (Math.random() - 0.5) * 4, z: sz + (Math.random() - 0.5) * 4,
            hx: sx, hz: sz, tx: this.map.camp.gatePos[0], tz: this.map.camp.gatePos[2],
            face: 0, speed: 1.6 + Math.random() * 0.6,
            hpRatio: 1, count: 1, hp: maxHp, maxHp, enemyDefId: 'jin_infantry',
            mounted: false, mark: 'alert', attack: 0, wanderT: 0, alive: true, fade: 1,
        };
        this.battle.enemies.push(a);
        this.actors.push(a);
        b.enemiesTotal += 1;
        this.renderer.fog.revealCircle(sx, sz, 16);
        this.onMessage && this.onMessage('枪声引来了更多敌军！', 'danger');
    }

    private _startBattleVisual(): void {
        const c = this.game.ctx;
        const st = c.state;
        const b = st.battle;
        const [sx, sz] = this.spawnPos(b.spawnId || 'sp_south');
        const wave = c.idx.wave.get(b.waveId);
        const name = wave ? wave.name : (b.waveName || '敌军');

        this.battle = {
            active: true, spawnId: b.spawnId || 'sp_south', waveName: name, progress: 0,
            enemies: [], volleyT: 0, resolved: false, enemyActT: 0, fireT: 0,
        };

        // 按波次配置生成可见敌军（数量按配置，上限受控以保证帧率）
        // 按波次配置生成可见敌军，血量取自 enemies.json，随袭扰强度放大。
        // 画面上的敌军数与 state.battle.enemiesTotal 严格一致：结算说杀了几个，画面上就是几个。
        const cap = c.cfg.balance.battle.maxConcurrentEnemies || 40;
        const want = Math.max(1, Math.min(cap, b.enemiesTotal || 0));
        const raw: { kind: UnitKind; defId: string; weight: number }[] = [];
        if (wave) {
            for (const comp of wave.compose) {
                const def = c.idx.enemy.get(comp.enemy);
                if (!def) continue;
                raw.push({ kind: modelBook.canon(def.model) as UnitKind, defId: comp.enemy, weight: Math.max(1, comp.count) });
            }
        }
        const spawns: { kind: UnitKind; defId: string }[] = [];
        if (raw.length) {
            const sum = raw.reduce((n, r) => n + r.weight, 0);
            let left = want;
            raw.forEach((r, ri) => {
                const n = ri === raw.length - 1 ? left : Math.max(1, Math.round((want * r.weight) / sum));
                const use = Math.max(0, Math.min(left, n));
                for (let i = 0; i < use; i++) spawns.push({ kind: r.kind, defId: r.defId });
                left -= use;
            });
            while (spawns.length < want) spawns.push({ kind: raw[0].kind, defId: raw[0].defId });
        } else {
            for (let i = 0; i < Math.max(1, want); i++) spawns.push({ kind: 'enemy_infantry', defId: 'jin_infantry' });
        }
        b.enemiesTotal = spawns.length;

        spawns.forEach((sp, i) => {
            const ang = (i / spawns.length) * Math.PI * 2;
            const def = c.idx.enemy.get(sp.defId);
            // 血量随袭扰强度放大，与 BattleSystem.scaleFactor 同调
            const maxHp = Math.max(10, Math.round((def ? def.hp : 60) * (1 + (b.escalation - 1) * 0.5)));
            const a: Actor = {
                uid: `en:${i}`, kind: sp.kind, name: def ? def.name : '敌军', side: 'enemy',
                x: sx + Math.cos(ang) * 3, z: sz + Math.sin(ang) * 3,
                hx: sx, hz: sz, tx: this.map.camp.gatePos[0], tz: this.map.camp.gatePos[2],
                face: 0, speed: 1.5 + Math.random() * 0.7,
                hpRatio: 1, count: 1,
                hp: maxHp, maxHp, enemyDefId: sp.defId,
                mounted: sp.kind === 'enemy_cavalry' || sp.kind === 'enemy_scout',
                mark: null, attack: 0, wanderT: 0, alive: true, fade: 1,
            };
            this.battle.enemies.push(a);
            this.actors.push(a);
        });

        // 行军线（率土之滨式红色进军箭头）
        this.renderer.effects.marches = [{
            pts: [[sx, sz], [this.map.camp.gatePos[0], this.map.camp.gatePos[2]]],
            progress: 0, color: 'rgba(214,96,72,0.9)', dashed: true,
        }];
        this.renderer.fog.revealCircle(sx, sz, 22);
        if (this.onMessage) this.onMessage(`${name}自${this._spawnName(b.spawnId)}杀来！`, 'danger');
    }

    /** 战术命令落地：演出 + 结算，数值与画面同步 */
    private _onTacticOrder(id: string, payload: Record<string, unknown>): void {
        const c = this.game.ctx;
        const fx = this.renderer.effects;
        const dmg = Number(payload.damage || 0);
        const text = String(payload.text || '');
        if (text) this.onMessage && this.onMessage(text, id === 'firearm' ? 'danger' : 'battle');

        switch (id) {
            case 'volley': {
                // 弓弩手齐发一轮：满墙箭矢
                const archers = this.actors.filter((a) => a.side === 'ally' && a.alive
                    && ['unit_archer', 'unit_crossbow', 'militia_archer', 'militia_crossbow'].indexOf(modelBook.canon(a.kind)) >= 0);
                for (const a of archers) {
                    for (let k = 0; k < 3; k++) {
                        const t = this._nearestEnemy(a.x, a.z) || this.battle.enemies[0];
                        if (!t) break;
                        fx.addProjectile({ x1: a.x, y1: 1.7, z1: a.z, x2: t.x + (Math.random() - 0.5) * 1.4, y2: 0.9, z2: t.z + (Math.random() - 0.5) * 1.4, t: 0, kind: modelBook.canon(a.kind) === 'unit_crossbow' ? 'bolt' : 'arrow' });
                    }
                    a.attack = 1;
                }
                const kills = this._damageEnemies(dmg, 'volley');
                if (kills) c.log(`齐射射杀敌军 ${kills} 人。`, 'battle');
                break;
            }
            case 'trap_fire': {
                // 壕沟火油：沿寨墙一线起火
                const rad = this.map.camp.wallRadius;
                const n = Math.max(8, Math.round(rad * 2.4));
                for (let i = 0; i < n; i++) {
                    const a = (i / n) * Math.PI * 2;
                    fx.spawnMuzzleFlash(Math.cos(a) * rad * 1.04, 0.4, Math.sin(a) * rad * 1.04);
                    fx.spawnSmoke(Math.cos(a) * rad * 1.04, 0.8, Math.sin(a) * rad * 1.04, true);
                }
                const kills = this._damageEnemies(dmg, 'trap');
                if (kills) c.log(`壕沟火烧死敌军 ${kills} 人。`, 'battle');
                break;
            }
            case 'sally': {
                // 出寨逆袭：乡勇开城冲出，贴身搏杀
                const gate = this.map.camp.gatePos;
                const mil = this.actors.filter((a) => a.side === 'ally' && a.alive && a.uid.startsWith('un:'));
                mil.forEach((a, i) => {
                    a.hx = gate[0] + (i - mil.length / 2) * 1.2;
                    a.hz = gate[2] + 3.2;
                    a.wanderT = 999;
                    this._marching.add(a.uid);
                });
                this.marchOrders.push({ group: 'militia', x: gate[0], z: gate[2] + 3.2, fromX: 0, fromZ: 0, t: 0 });
                const kills = this._damageEnemies(dmg, 'sally');
                for (const a of mil) fx.spawnHit(a.x, 1.1, a.z, false);
                if (kills) c.log(`逆袭斩敌 ${kills} 人。`, 'battle');
                this.renderer.fog.revealCircle(gate[0], gate[2] + 4, 16);
                break;
            }
            case 'hold': {
                // 据守：乡勇上墙
                const rad = this.map.camp.wallRadius - 1;
                const mil = this.actors.filter((a) => a.side === 'ally' && a.alive && a.uid.startsWith('un:'));
                mil.forEach((a, i) => {
                    const ang = (i / Math.max(1, mil.length)) * Math.PI * 2;
                    a.hx = Math.cos(ang) * rad; a.hz = Math.sin(ang) * rad;
                    a.wanderT = 999;
                });
                break;
            }
            case 'firearm': {
                // 热兵器：小队齐射，硝烟与巨响
                if (payload.authorized) {
                    const sq = this.actors.filter((a) => a.side === 'ally' && a.alive && a.uid.startsWith('sq:'));
                    for (const a of sq) {
                        const t = this._nearestEnemy(a.x, a.z) || this.battle.enemies[0];
                        if (!t) continue;
                        fx.addProjectile({ x1: a.x, y1: 1.5, z1: a.z, x2: t.x, y2: 1.0, z2: t.z, t: 0, kind: 'shot' });
                        fx.spawnMuzzleFlash(a.x, 1.5, a.z);
                        fx.spawnSmoke(a.x, 1.6, a.z, true);
                        a.attack = 1;
                    }
                    const kills = this._damageEnemies(dmg || sq.length * 5, 'shot');
                    if (kills) c.log(`排枪打倒敌军 ${kills} 人。`, 'battle');
                }
                break;
            }
            case 'retreat': {
                // 退守内寨：众人收拢到聚义堂
                const cp = this.map.camp.centerPos;
                for (const a of this.actors) {
                    if (a.side !== 'ally' || !a.alive) continue;
                    a.hx = cp[0] + (Math.random() - 0.5) * 5;
                    a.hz = cp[2] + (Math.random() - 0.5) * 5;
                    a.wanderT = 999;
                }
                break;
            }
            default: break;
        }
        this.rebuildScene();
    }

    private _spawnName(id: string): string {
        const s = this.map.camp.spawnPoints.find((x) => x.id === id);
        return s ? s.name : '寨外';
    }

    private _stepEnemy(a: Actor, dt: number): void {
        const gate = this.map.camp.gatePos;
        const rad = this.map.camp.wallRadius;
        const ang = Math.atan2(a.x - gate[0], a.z - gate[2]);
        // 在墙外散开成围攻弧线
        const spread = ((this._hash(a.uid) % 100) / 100 - 0.5) * 1.5;
        const tx = gate[0] + Math.sin(ang + spread * 0.3) * rad * 1.06;
        const tz = gate[2] + Math.cos(ang + spread * 0.3) * rad * 1.06;
        a.tx = tx; a.tz = tz;
        this._moveToward(a, dt);
        a.face = Math.atan2(gate[0] - a.x, gate[2] - a.z);
    }

    private _nearestEnemy(x: number, z: number): Actor | null {
        let best: Actor | null = null;
        let bd = 1e9;
        for (const e of this.battle.enemies) {
            if (!e.alive) continue;
            const d = Math.hypot(e.x - x, e.z - z);
            if (d < bd) { bd = d; best = e; }
        }
        return bd < 26 ? best : null;
    }

    /** 守城结果落到画面：敌军溃散或寨破 */
    public playBattleResult(result: 'victory' | 'defeat' | 'retreat'): void {
        const fx = this.renderer.effects;
        this.renderer.effects.marches.length = 0;
        for (const e of this.battle.enemies) {
            if (!e.alive) continue;
            e.alive = false;
            if (result === 'victory') {
                fx.spawnHit(e.x, 1, e.z, true);
                fx.spawnText(e.x, 2.4, e.z, '溃', '#d9a441');
            } else {
                fx.spawnDust(e.x, e.z, 5);
            }
        }
        if (result === 'victory') {
            const g = this.map.camp.gatePos;
            fx.spawnText(g[0], 5, g[2], '守住了', '#f0dfae');
        }
        this.battle.active = false;
        this.battle.enemies = [];
        // 战斗演出已落幕；若战斗状态仍为真，抑制重复刷出敌军，直至其结束
        this._suppressBattleVisual = this.game.ctx.state.battle.active;
        this._lastBattleActive = this.game.ctx.state.battle.active;
        this.syncActors();
        this.rebuildScene();
    }

    /** 小队开枪的画面表现 */
    public playGunshot(x: number, z: number, tx: number, tz: number, hit: boolean): void {
        const fx = this.renderer.effects;
        fx.spawnMuzzleFlash(x, 1.5, z);
        fx.addProjectile({ x1: x, y1: 1.5, z1: z, x2: tx, y2: 1.1, z2: tz, t: 0, kind: 'shot' });
        if (hit) fx.spawnHit(tx, 1.1, tz, true);
    }

    /* ---------------------------------------------------------- 拾取 */

    public describeHit(h: HitResult): { name: string; desc: string; actions: { label: string; act: string; a?: string; b?: string }[] } | null {
        const c = this.game.ctx;
        if (h.kind === 'building' && h.slotId) {
            const inst = c.state.buildings.find((b) => b.slotId === h.slotId);
            const defId = inst ? inst.defId : h.defId || '';
            const def = c.idx.building.get(defId);
            if (!def) return null;
            const opts = c.systems.building.optionsForSlot(h.slotId).filter((o) => o.canBuild);
            const acts = opts.slice(0, 4).map((o) => ({
                label: `${o.isUpgrade ? '升级为' : '营造'}${o.def.name}`,
                act: 'build', a: h.slotId as string, b: o.def.id,
            }));
            return {
                name: def.name,
                desc: inst
                    ? `${def.desc}　耐久 ${Math.round(inst.hp)}/${inst.maxHp}`
                    : `${def.desc}　尚未修筑`,
                actions: acts,
            };
        }
        if (h.kind === 'unit' && h.uid) {
            const a = this.actors.find((x) => x.uid === h.uid);
            if (!a) return null;
            const acts: { label: string; act: string; a?: string; b?: string }[] = [];
            if (a.uid.startsWith('npc:')) acts.push({ label: '交谈', act: 'talk', a: a.uid.slice(4) });
            if (a.uid.startsWith('sq:')) acts.push({ label: '下令开火', act: 'fireUnit', a: a.uid.slice(3) });
            return {
                name: a.name,
                desc: a.side === 'enemy' ? '来犯之敌。' : (a.side === 'ally' ? '我方战力。' : '寨中人物。'),
                actions: acts,
            };
        }
        if (h.kind === 'ground') {
            return null;
        }
        return null;
    }

    /** 点击后的统一处理：选中 + 返回描述 */
    public handlePick(h: HitResult): { name: string; desc: string; actions: { label: string; act: string; a?: string; b?: string }[] } | null {
        if (this.buildMode && h.kind === 'building' && h.slotId) {
            this.selected = { kind: 'slot', slotId: h.slotId, name: '', desc: '' };
            this.rebuildScene();
            const c = this.game.ctx;
            const opts = c.systems.building.optionsForSlot(h.slotId);
            const acts = opts.filter((o) => o.canBuild).slice(0, 5).map((o) => ({
                label: `${o.def.name}（${c.systems.resource.costText(o.cost)}）`,
                act: 'build', a: h.slotId as string, b: o.def.id,
            }));
            const slot = this.map.camp.slots.find((s) => s.id === h.slotId);
            return {
                name: slot ? `空地 · ${this._zoneName(slot.zone)}` : '空地',
                desc: opts.length === 0 ? '此处暂无可造之物。' : opts.map((o) => `${o.def.name}${o.canBuild ? '' : '：' + o.reason}`).join('　'),
                actions: acts,
            };
        }
        const info = this.describeHit(h);
        if (h.kind === 'building') {
            this.selected = { kind: 'building', uid: h.uid, slotId: h.slotId, defId: h.defId, name: info ? info.name : '', desc: info ? info.desc : '' };
        } else if (h.kind === 'unit') {
            this.selected = { kind: 'unit', uid: h.uid, name: info ? info.name : '', desc: info ? info.desc : '' };
        } else {
            this.selected = null;
        }
        this.rebuildScene();
        return info;
    }


    /* ================================================================
     *  地图即界面 —— 率土之滨式交互
     *  点建筑出环形操作盘，点空地出营造轮盘，点部队再点地下达行军。
     *  所有可用项与禁用的原因都来自真实系统，不写死。
     * ================================================================ */

    /** 依据点中的对象生成环形操作菜单；返回 null 表示此处无菜单，按普通选中处理。 */
    public menuFor(h: HitResult): { title: string; subtitle: string; items: MenuItem[] } | null {
        const c = this.game.ctx;
        const st = c.state;

        /* --- 建筑或空地 --- */
        if ((h.kind === 'building' || h.kind === 'slot') && h.slotId) {
            const slotId = h.slotId;
            const inst = st.buildings.find((b) => b.slotId === slotId);
            const sys = c.systems.building;
            const opts = sys.optionsForSlot(slotId);
            const items: MenuItem[] = [];

            if (inst && inst.built) {
                const def = c.idx.building.get(inst.defId);
                // 该建筑自身能做什么，由建筑类别决定
                if (inst.defId === 'farm') items.push({ id: 'act:farm', icon: 'farm', label: '屯田', sub: '安排农户耕作' });
                if (inst.defId === 'smithy' || inst.defId === 'workshop') items.push({ id: 'panel:military', icon: 'sword', label: '军械', sub: '改良本土军械' });
                if (inst.defId === 'drill_ground') items.push({ id: 'act:trainMenu', icon: 'train', label: '编练', sub: '操练乡勇' });
                if (inst.defId === 'clinic') items.push({ id: 'act:healAll', icon: 'heal', label: '医治', sub: '为伤者诊治' });
                if (inst.defId === 'market') items.push({ id: 'act:trade', icon: 'market', label: '交易', sub: '以草药换粮' });
                if (inst.defId === 'refuge_camp' || inst.defId === 'hovels') items.push({ id: 'act:refugee', icon: 'refugee', label: '收流民', sub: '开门纳人' });
                if (inst.defId === 'chief_hut') items.push({ id: 'panel:people', icon: 'people', label: '内政', sub: '人口与粮政' });
                if (inst.defId === 'granary') items.push({ id: 'act:rationMenu', icon: 'ration', label: '配给', sub: '调整口粮' });
                if (inst.defId === 'watchtower') items.push({ id: 'act:scout', icon: 'scout', label: '远望', sub: '揭开周遭迷雾' });
                if (inst.defId === 'gate') items.push({ id: 'act:guardGate', icon: 'guard', label: '守门', sub: '小队登门守御' });
                // 升级
                const up = opts.find((o) => o.isUpgrade);
                if (up) items.push({
                    id: `build:${slotId}:${up.def.id}`, icon: 'upgrade', label: '升级',
                    sub: up.canBuild ? c.systems.resource.costText(up.cost) : up.reason, enabled: up.canBuild,
                });
                items.push({ id: `info:${slotId}`, icon: 'info', label: '查看', sub: def ? def.desc.slice(0, 14) : '' });
            } else if (inst && !inst.built) {
                items.push({ id: `info:${slotId}`, icon: 'hour', label: '营造中', sub: `余 ${Math.max(0, Math.ceil((1 - inst.progress) * 24))} 时辰` });
            } else {
                // 空地：把可造之物直接铺成轮盘
                const ok = opts.filter((o) => o.canBuild);
                const no = opts.filter((o) => !o.canBuild);
                for (const o of ok.slice(0, 6)) {
                    items.push({
                        id: `build:${slotId}:${o.def.id}`, icon: buildIcon(o.def.id), label: o.def.name,
                        sub: c.systems.resource.costText(o.cost), enabled: true,
                    });
                }
                if (!ok.length) {
                    for (const o of no.slice(0, 4)) {
                        items.push({ id: `no`, icon: buildIcon(o.def.id), label: o.def.name, sub: o.reason, enabled: false });
                    }
                }
                if (!items.length) items.push({ id: 'no', icon: 'lock', label: '不可营造', sub: '需先研制相应技艺', enabled: false });
            }
            const slot = this.map.camp.slots.find((s2) => s2.id === slotId)
                || this.map.camp.wallSlots.find((s2) => s2.id === slotId);
            const zname = slot && 'zone' in slot ? this._zoneName((slot as { zone: string }).zone) : '寨墙';
            const title = inst ? (c.idx.building.get(inst.defId) || { name: '建筑' }).name : `空地 · ${zname}`;
            const subtitle = inst
                ? (inst.built ? `耐久 ${Math.round(inst.hp)}/${inst.maxHp}` : `营造中 ${Math.round(inst.progress * 100)}%`)
                : `可造 ${opts.filter((o) => o.canBuild).length} 项`;
            return { title, subtitle, items };
        }

        /* --- 人物与部队 --- */
        if (h.kind === 'unit' && h.uid) {
            const a = this.actors.find((x) => x.uid === h.uid);
            if (!a) return null;
            const items: MenuItem[] = [];
            if (a.side === 'enemy') {
                items.push({ id: 'act:focusEnemy', icon: 'scout', label: '查看敌情', sub: '来袭之势' });
                items.push({ id: 'act:fireSquad', icon: 'fire', label: '小队齐射', sub: '消耗弹药，声惊敌军', danger: true, enabled: c.systems.ammo.totalLeft() > 0 });
                items.push({ id: 'act:resolve', icon: 'guard', label: '守城结算', sub: '以弓弩陷阱却敌' });
                return { title: a.name, subtitle: `敌军 ${Math.max(1, a.count)} 人`, items };
            }
            if (a.uid.startsWith('sq:')) {
                items.push({ id: 'order:march:squad', icon: 'march', label: '行军', sub: '点地图定落点' });
                items.push({ id: 'order:guard:squad', icon: 'guard', label: '驻守', sub: '就地列阵' });
                items.push({ id: `fireUnit:${a.uid.slice(3)}`, icon: 'fire', label: '开火', sub: '耗一发，不可复得', danger: true, enabled: c.systems.ammo.totalLeft() > 0 });
                items.push({ id: `infoUnit:${a.uid}`, icon: 'info', label: '查看', sub: '兵器与弹药' });
                return { title: a.name, subtitle: '特战小队 · 五人', items };
            }
            if (a.uid.startsWith('un:')) {
                items.push({ id: 'order:march:militia', icon: 'march', label: '行军', sub: '点地图定落点' });
                items.push({ id: 'order:guard:militia', icon: 'guard', label: '驻守', sub: '就地列阵' });
                items.push({ id: 'act:trainMenu', icon: 'train', label: '编练', sub: '再练一队' });
                items.push({ id: `infoUnit:${a.uid}`, icon: 'info', label: '查看', sub: '兵种与克制' });
                return { title: a.name, subtitle: `乡勇 ${a.count} 人`, items };
            }
            if (a.uid.startsWith('npc:') || a.uid.startsWith('wan:')) {
                items.push({ id: `talk:${a.uid.replace(/^(npc:|wan:)/, '')}`, icon: 'talk', label: '交谈', sub: '探其心意' });
                const defId = this._npcDefIdOf(a.uid);
                if (defId) {
                    const qv = c.systems.quest.questsOfNpc(defId);
                    const can = qv.find((q) => q.canAccept);
                    if (can) items.push({ id: `quest:${can.def.id}`, icon: 'quest', label: '接任务', sub: can.def.name });
                }
                items.push({ id: `infoUnit:${a.uid}`, icon: 'info', label: '查看', sub: '好感与所长' });
                return { title: a.name, subtitle: '寨中人物', items };
            }
            items.push({ id: 'no', icon: 'info', label: a.name, sub: '寨中百姓', enabled: false });
            return { title: a.name, subtitle: '百姓', items };
        }

        /* --- 空地：直接出营造 / 行军 --- */
        if (h.kind === 'ground') {
            if (this.buildMode) return null;
            const items: MenuItem[] = [];
            const hasSquad = st.squad.some((m) => m.alive);
            const hasMil = Object.keys(st.units).some((k) => st.units[k] > 0);
            if (hasSquad) items.push({ id: 'order:march:squad', icon: 'march', label: '小队至此', sub: '特战五人前往' });
            if (hasMil) items.push({ id: 'order:march:militia', icon: 'march', label: '乡勇至此', sub: '全队前往' });
            items.push({ id: 'act:buildMode', icon: 'build', label: '营造', sub: '显示可建之地' });
            items.push({ id: 'act:refugee', icon: 'refugee', label: '收流民', sub: '开门纳人' });
            items.push({ id: 'act:scout', icon: 'scout', label: '远望', sub: '探开此地迷雾' });
            return { title: '此处', subtitle: '下令', items };
        }
        return null;
    }

    /** 打开环形菜单；返回 true 表示已接管此次点击 */
    public openMenuFor(h: HitResult, sx: number, sy: number): boolean {
        // 正在下达行军命令时，点地即落点，不开菜单
        if (this.pendingOrder && h.kind === 'ground') {
            this.issueOrder(h.x, h.z);
            return true;
        }
        const m = this.menuFor(h);
        if (!m) return false;
        // 选中该对象以便高亮
        if (h.kind === 'building' || h.kind === 'slot') {
            this.selected = { kind: 'building', uid: h.uid, slotId: h.slotId, defId: h.defId, name: m.title, desc: m.subtitle };
        } else if (h.kind === 'unit') {
            this.selected = { kind: 'unit', uid: h.uid, name: m.title, desc: m.subtitle };
            this.selectedGroup = h.uid && h.uid.startsWith('sq:') ? 'squad' : (h.uid && h.uid.startsWith('un:') ? 'militia' : null);
        } else {
            this.selected = null;
        }
        this._menuWorldAnchor = [h.x, h.z];
        this.rebuildScene();
        this.renderer.menu.open(sx, sy, m.title, m.subtitle, m.items);
        return true;
    }

    /** 菜单锚点对应的世界坐标，相机移动时让菜单跟随 */
    private _menuWorldAnchor: [number, number] | null = null;

    /** 把环形菜单的项转成真实操作；返回提示文本（空串表示无提示） */
    public applyMenu(id: string): string {
        const c = this.game.ctx;
        const st = c.state;
        const [kind, a, b] = id.split(':');

        if (id === 'no') return '';

        if (kind === 'build' && a && b) {
            if (!this.game.build(a, b)) return '物力不足，未能动工。';
            const def = c.idx.building.get(b);
            const [x, z] = this.slotPos(a);
            this.renderer.effects.spawnDust(x, z, 10);
            this.rebuildScene();
            return `开始修筑「${def ? def.name : b}」`;
        }
        if (kind === 'info') { this._inspectSlot(a); return ''; }
        if (kind === 'infoUnit') { this._inspectUnit(a); return ''; }
        if (kind === 'talk') { this._pendingTalk = a; return ''; }
        if (kind === 'quest') { return this.game.acceptQuest(a) ? '任务已接。' : '此任务眼下接不了。'; }
        if (kind === 'fireUnit') { this._pendingFireUnit = a; return ''; }

        if (kind === 'order') {
            const mode = a as 'march' | 'guard';
            const group = (b as 'squad' | 'militia') || 'squad';
            if (mode === 'guard') { this.orderGuard(group); return '就地列阵驻守。'; }
            this.pendingOrder = { kind: 'march', group };
            this.selectedGroup = group;
            this.onMessage && this.onMessage('点地图任意处，定为行军落点。', 'hint');
            return '';
        }
        if (kind === 'panel') { this._pendingPanel = a; return ''; }

        switch (id) {
            case 'act:farm': {
                const f = st.buildings.find((x) => x.defId === 'farm' && x.built);
                if (!f) return '尚无屯田。';
                c.systems.resource.add('grain', 0, '');
                this.renderer.effects.spawnText(this.slotPos(f.slotId)[0], 1, this.slotPos(f.slotId)[1], '耕作', '#c8a165');
                return '农户下田，粮草自日生息。';
            }
            case 'act:refugee': {
                const ok = this.game.inviteRefugees();
                this.syncActors();
                return ok ? '开门纳流民，寨中添丁。' : '眼下无人可纳，或粮草不足。';
            }
            case 'act:scout': {
                if (this._menuWorldAnchor) {
                    const [ax, az] = this._menuWorldAnchor;
                    this.renderer.fog.revealCircle(ax, az, 22);
                    this.renderer.effects.spawnText(ax, 1.4, az, '已探明', '#9fb0c0');
                }
                return '已遣人探视，此地明了。';
            }
            case 'act:healAll': {
                let n = 0;
                for (const m of st.squad) if (m.alive && m.hp < m.maxHp) { m.hp = Math.min(m.maxHp, m.hp + 20); n++; }
                return n ? `医者施药，${n} 人稍愈。` : '寨中无人受伤。';
            }
            case 'act:trade': {
                const ok = c.systems.resource.spend({ herb: 4 }, '');
                if (ok) { c.systems.resource.add('grain', 12, ''); return '以草药四斤换粮十二斤。'; }
                return '草药不足。';
            }
            case 'act:guardGate': { this.orderGuard('squad'); return '小队登门守御。'; }
            case 'act:trainMenu': { this._pendingPanel = 'military'; return ''; }
            case 'act:rationMenu': { this._pendingPanel = 'people'; return ''; }
            case 'act:buildMode': { this.buildMode = !this.buildMode; this.rebuildScene(); return this.buildMode ? '营造模式：点寨中空地修筑。' : '已退出营造模式。'; }
            case 'act:focusEnemy': { this._pendingPanel = 'log'; return ''; }
            case 'act:fireSquad': { this._pendingFireSquad = true; return ''; }
            case 'act:resolve': { this.game.resolveBattle(); return ''; }
            default: return '';
        }
    }

    /* 供 UI 取用的待处理动作 */
    public _pendingTalk = '';
    public _pendingFireUnit = '';
    public _pendingFireSquad = false;
    public _pendingPanel = '';

    private _npcDefIdOf(uid: string): string {
        const key = uid.replace(/^(npc:|wan:)/, '');
        const st = this.game.ctx.state;
        const n = st.npcs.find((x) => x.uid === key);
        return n ? n.defId : '';
    }

    private _inspectSlot(slotId: string): void {
        const h: HitResult = { kind: 'building', slotId, x: 0, z: 0 };
        const info = this.describeHit(h);
        if (info) this.onMessage && this.onMessage(`${info.name}：${info.desc}`, 'info');
    }

    private _inspectUnit(uid: string): void {
        const h: HitResult = { kind: 'unit', uid, x: 0, z: 0 };
        const info = this.describeHit(h);
        if (info) this.onMessage && this.onMessage(`${info.name}：${info.desc}`, 'info');
    }

    /* ------------------------------------------------------- 行军与驻守 */

    /** 对某一编组下达行军命令：真的走过去，并在画面上拉出行军线。 */
    public issueOrder(x: number, z: number): void {
        const order = this.pendingOrder;
        this.pendingOrder = null;
        if (!order) return;
        this._sendGroup(order.group, x, z);
    }

    /** 直接命令某编组前往某地 */
    public _sendGroup(group: 'squad' | 'militia', x: number, z: number): void {
        const members = this.actors.filter((a) => a.alive && (
            group === 'squad' ? a.uid.startsWith('sq:') : a.uid.startsWith('un:')));
        if (!members.length) {
            this.onMessage && this.onMessage(group === 'squad' ? '小队已无人可遣。' : '寨中尚无乡勇。', 'warn');
            return;
        }
        let cx = 0; let cz = 0;
        for (const a of members) { cx += a.x; cz += a.z; }
        cx /= members.length; cz /= members.length;
        // 目标夹在寨周可行动范围内
        const R = this.map.world.size * 0.42;
        const d = Math.hypot(x, z);
        if (d > R) { x = (x / d) * R; z = (z / d) * R; }
        // 迷雾中不可行军至未探明之处
        if (!this.renderer.fog.enabled || this.renderer.fog.visibilityAt(x, z) > 0.25) {
            const n = members.length;
            members.forEach((a, i) => {
                const off = (i - (n - 1) / 2) * 1.5;
                a.hx = x + off * 0.7;
                a.hz = z + off * 0.7;
                a.tx = a.hx; a.tz = a.hz;
                a.wanderT = 999;             // 行军途中不再自行巡行
                this._marching.add(a.uid);
            });
            this.marchOrders = this.marchOrders.filter((m) => m.group !== group);
            this.marchOrders.push({ group, x, z, fromX: cx, fromZ: cz, t: 0 });
            this.renderer.fog.revealCircle(x, z, 13);
            this.onMessage && this.onMessage(
                `${group === 'squad' ? '小队' : '乡勇'}开拔，前往该处。`, 'march');
        } else {
            this.onMessage && this.onMessage('彼处未探明，先遣人远望。', 'warn');
        }
    }

    /** 就地驻守：解除行军，令其在当前位置列阵 */
    public orderGuard(group: 'squad' | 'militia'): void {
        const members = this.actors.filter((a) => a.alive && (
            group === 'squad' ? a.uid.startsWith('sq:') : a.uid.startsWith('un:')));
        for (const a of members) { a.hx = a.x; a.hz = a.z; a.tx = a.x; a.tz = a.z; a.wanderT = 999; this._marching.delete(a.uid); }
        this.marchOrders = this.marchOrders.filter((m) => m.group !== group);
    }

    /** 撤回应守位置（聚义堂前 / 校场） */
    public orderRecall(group: 'squad' | 'militia'): void {
        const st = this.game.ctx.state;
        if (group === 'squad') {
            const rally = this.map.camp.rallyPos;
            st.squad.forEach((m, i) => {
                const a = this.actors.find((x) => x.uid === 'sq:' + m.id);
                if (!a) return;
                a.hx = rally[0] + (i - 2) * 1.6; a.hz = rally[2]; a.wanderT = 0;
            });
        } else {
            const drill = this.map.camp.slots.find((s2) => s2.id === 's_drill');
            const dx = drill ? drill.pos[0] : 0; const dz = drill ? drill.pos[2] : 0;
            let i = 0;
            for (const uid in st.units) {
                const a = this.actors.find((x) => x.uid === 'un:' + uid);
                if (!a) continue;
                a.hx = dx + Math.cos(i * 0.9) * 2.4; a.hz = dz + Math.sin(i * 0.9) * 2.0; a.wanderT = 0; i++;
            }
        }
        this.marchOrders = this.marchOrders.filter((m) => m.group !== group);
        for (const uid of [...this._marching]) {
            if (group === 'squad' ? uid.startsWith('sq:') : uid.startsWith('un:')) this._marching.delete(uid);
        }
    }

    /** 给定世界坐标返回该处的空地槽位 id */
    public slotAt(x: number, z: number): string | null {
        const c = this.game.ctx;
        const sys = c.systems.building;
        for (const slot of this.map.camp.slots) {
            const [sx, sz] = this.slotPos(slot.id);
            const [w, d] = this.slotSize(slot.id);
            if (Math.abs(x - sx) <= w / 2 && Math.abs(z - sz) <= d / 2) {
                if (sys.instanceAt(slot.id)) return null;      // 已有建筑者交给建筑拾取
                if (sys.optionsForSlot(slot.id).length > 0) return slot.id;
                return null;
            }
        }
        return null;
    }

    /* ------------------------------------------------------- 地图浮标牌 */

    /** 依据真实状态生成地图上的浮标牌：名称、等级、进度、耐久。 */
    public buildPlates(): PlateInput[] {
        const c = this.game.ctx;
        const st = c.state;
        const out: PlateInput[] = [];

        for (const inst of st.buildings) {
            const def = c.idx.building.get(inst.defId);
            if (!def) continue;
            const [x, z] = this.slotPos(inst.slotId);
            const [w, d] = this.slotSize(inst.slotId);
            if (def.id === 'farm') {
                out.push({
                    x, z, h: 0.8, name: def.name, icon: 'farm', kind: 'building',
                    level: inst.built ? (inst.level || 1) : undefined,
                    bar: inst.built ? undefined : inst.progress,
                    note: inst.built ? undefined : `营造 ${Math.round(inst.progress * 100)}%`,
                    selected: !!this.selected && this.selected.slotId === inst.slotId,
                });
                continue;
            }
            const isWall = ['palisade', 'earth_wall', 'stone_fort', 'gate', 'watchtower', 'ditch'].indexOf(def.id) >= 0;
            const hpRatio = inst.maxHp > 0 ? inst.hp / inst.maxHp : 1;
            out.push({
                x, z, h: def.height, name: def.name, icon: buildIcon(def.id), kind: 'building',
                level: inst.built ? (inst.level || 1) : undefined,
                bar: inst.built ? (hpRatio < 0.98 ? hpRatio : undefined) : inst.progress,
                barKind: inst.built ? 'hp' : 'build',
                note: inst.built
                    ? (hpRatio < 0.98 ? `耐久 ${Math.round(inst.hp)}/${inst.maxHp}` : undefined)
                    : `营造 ${Math.round(inst.progress * 100)}%`,
                selected: !!this.selected && (this.selected.slotId === inst.slotId || this.selected.uid === inst.uid),
                lift: isWall ? 0.4 : 0.8,
            });
        }

        // 营造模式下的空地地契牌
        if (this.buildMode) {
            const sys = c.systems.building;
            for (const slot of this.map.camp.slots) {
                if (sys.instanceAt(slot.id)) continue;
                const opts = sys.optionsForSlot(slot.id).filter((o) => o.canBuild);
                if (!opts.length) continue;
                const [x, z] = this.slotPos(slot.id);
                out.push({
                    x, z, h: 0.4, name: '可造', icon: 'build', kind: 'slot',
                    note: `${opts.length} 项`, selected: !!this.selected && this.selected.slotId === slot.id,
                });
            }
        }

        // 在场人物与部队：只给有标记或已选中的挂牌，避免满屏牌子
        for (const a of this.actors) {
            if (!a.alive) continue;
            const sel = !!this.selected && this.selected.uid === a.uid;
            const showMark = !!a.mark;
            if (!sel && !showMark && a.side !== 'enemy' && a.count <= 1) continue;
            if (a.side === 'enemy' && !sel && this.renderer.proj.level() === 0) continue;
            out.push({
                x: a.x, z: a.z, h: 2.2, name: a.name, kind: a.side === 'enemy' ? 'enemy' : 'unit',
                icon: a.mark === 'quest' ? 'quest' : a.mark === 'talk' ? 'talk' : undefined,
                bar: (a.count > 1 || a.hpRatio < 0.98) ? a.hpRatio : undefined,
                barKind: 'hp',
                note: a.count > 1 ? `${a.count} 人` : undefined,
                selected: sel, lift: 0.4,
            });
        }

        // 敌军来袭时给出兵点挂牌
        if (st.battle.active) {
            const sp = this.spawnPos(st.battle.spawnId);
            out.push({
                x: sp[0], z: sp[1], h: 1.2, name: st.battle.waveName || '来犯之敌', kind: 'enemy',
                icon: 'warn', note: `余 ${Math.max(0, st.battle.enemiesTotal - st.battle.enemiesKilled)} 敌`,
                bar: st.battle.enemiesTotal ? st.battle.enemiesKilled / st.battle.enemiesTotal : 0,
                barKind: 'progress',
            });
        }
        return out;
    }

    private _zoneName(z: string): string {
        return z === 'field' ? '田亩' : z === 'edge' ? '寨缘' : '寨院';
    }

    public clearSelection(): void { this.selected = null; this.rebuildScene(); }
}
