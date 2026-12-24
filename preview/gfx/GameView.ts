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
        const cfg = this.game.ctx.cfg as unknown as { map: MapConfig };
        this.map = cfg.map;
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
        this.syncActors(true);
        this.rebuildScene();
    }

    /** 新开局后重置表现层 */
    public reset(): void {
        this.actors = [];
        this.battle = { active: false, spawnId: 'sp_south', waveName: '', progress: 0, enemies: [], volleyT: 0, resolved: false };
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
            const [w, d] = this.slotSize(inst.slotId);
            const scale = def.scale || 1;
            if (def.id === 'farm') {
                fields.push({ x, z, w, d });
                continue;
            }
            buildings.push({
                id: def.model, x, z,
                w: w * scale, d: d * scale, h: def.height,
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
            const h = def ? def.height : 2.4;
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
            const key = n.defId.replace('npc_', '');
            const kind: UnitKind = (['smith', 'healer', 'steward', 'drill', 'farmer', 'scholar', 'centurion', 'horsedealer', 'jinchief'].indexOf(key) >= 0
                ? 'npc' : 'npc') as UnitKind;
            const a = ensure('npc:' + n.uid, () => ({
                uid: 'npc:' + n.uid, kind, name: n.name, side: 'civil',
                x: sx + 0.8, z: sz + 1.4, hx: sx + 0.8, hz: sz + 1.4, tx: sx, tz: sz,
                face: Math.random() * Math.PI * 2, speed: 1.1 + Math.random() * 0.5,
                hpRatio: n.hp / Math.max(1, n.maxHp), count: 1, mounted: false,
                mark: (def && def.quests && def.quests.length > 0) ? 'talk' : null,
                attack: 0, wanderT: Math.random() * 3, alive: true, fade: 1,
            }));
            a.hpRatio = n.hp / Math.max(1, n.maxHp);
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
                uid: 'vil:' + i, kind: 'villager', name: '寨中百姓', side: 'civil',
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
            const kind = (op ? op.model.replace('op_', 'op_') : 'op_leader') as UnitKind;
            const a = ensure('sq:' + m.id, () => ({
                uid: 'sq:' + m.id, kind, name: op ? op.name : m.id, side: 'ally',
                x: hx, z: hz, hx, hz, tx: hx, tz: hz,
                face: Math.PI, speed: 2.4, hpRatio: m.hp / Math.max(1, m.maxHp),
                count: 1, mounted: false, mark: null, attack: 0, wanderT: 0, alive: true, fade: 1,
            }));
            a.hx = hx; a.hz = hz;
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
            const kind = (def ? def.model : 'unit_spear') as UnitKind;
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
            a.hx = hx; a.hz = hz;
            gi++;
        }

        /* 流动 NPC 与流民：在场者 */
        for (const n of st.npcs) {
            if (!n.isWanderer || !n.present || !n.alive) continue;
            const ang = (this._hash(n.uid) % 360) * (Math.PI / 180);
            const hx = Math.cos(ang) * 12;
            const hz = Math.sin(ang) * 12;
            const kind: UnitKind = n.role === '货郎' ? 'peddler' : n.role === '僧' ? 'monk' : n.role === '溃卒' ? 'deserter' : 'refugee';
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
            // 白天巡行，夜里归位
            if (a.side === 'civil') {
                a.wanderT -= dt / 1000;
                if (a.wanderT <= 0) {
                    a.wanderT = 2.4 + Math.random() * 4.5;
                    const r = night ? 1.2 : 4.4;
                    a.tx = a.hx + (Math.random() - 0.5) * r * 2;
                    a.tz = a.hz + (Math.random() - 0.5) * r * 2;
                }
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

        this.renderer.fog.update();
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

        if (b.active && !this._lastBattleActive) {
            this._startBattleVisual();
        }
        this._lastBattleActive = b.active;

        if (!this.battle.active) { fx.marches.length = 0; return; }

        this.battle.progress = Math.min(1, this.battle.progress + dt / 14000);
        this.battle.volleyT += dt;

        /* 墙上齐射 */
        if (this.battle.volleyT > 900) {
            this.battle.volleyT = 0;
            const archers = this.actors.filter((a) => a.side === 'ally' && (a.kind === 'militia_archer' || a.kind === 'militia_crossbow'));
            const shooters = this.actors.filter((a) => a.side === 'ally' && a.uid.startsWith('sq:'));
            for (const s of [...archers, ...shooters]) {
                const target = this._nearestEnemy(s.x, s.z);
                if (!target) continue;
                const isGun = s.uid.startsWith('sq:');
                fx.addProjectile({
                    x1: s.x, y1: 1.6, z1: s.z,
                    x2: target.x, y2: 1.0, z2: target.z,
                    t: 0, kind: isGun ? 'shot' : (s.kind === 'militia_crossbow' ? 'bolt' : 'arrow'),
                });
                s.attack = 1;
                if (isGun) fx.spawnMuzzleFlash(s.x, 1.5, s.z);
            }
        }

        /* 敌军逼近后攻击寨门与寨墙 */
        for (const e of this.battle.enemies) {
            if (!e.alive) continue;
            const gate = this.map.camp.gatePos;
            const d = Math.hypot(e.x - gate[0], e.z - gate[2]);
            if (d < 3.2 && Math.random() < dt / 1400) {
                e.attack = 1;
                fx.spawnHit(e.x, 1.2, e.z, false);
                fx.spawnDust(e.x, e.z, 3);
            }
        }

        void time;
    }

    private _startBattleVisual(): void {
        const c = this.game.ctx;
        const st = c.state;
        const b = st.battle;
        const [sx, sz] = this.spawnPos(b.spawnId || 'sp_south');
        const wave = c.idx.wave.get(b.waveId);
        const name = wave ? wave.name : (b.waveName || '敌军');

        this.battle = { active: true, spawnId: b.spawnId || 'sp_south', waveName: name, progress: 0, enemies: [], volleyT: 0, resolved: false };

        // 按波次配置生成可见敌军（数量按配置，上限受控以保证帧率）
        const kinds: UnitKind[] = [];
        if (wave) {
            for (const comp of wave.compose) {
                const def = c.idx.enemy.get(comp.enemy);
                if (!def) continue;
                const k = def.model as UnitKind;
                const n = Math.max(1, Math.min(8, Math.round(comp.count * (1 + (b.escalation - 1) * 0.5))));
                for (let i = 0; i < n; i++) kinds.push(k);
            }
        }
        if (kinds.length === 0) for (let i = 0; i < 6; i++) kinds.push('enemy_infantry');

        kinds.forEach((k, i) => {
            const ang = (i / kinds.length) * Math.PI * 2;
            const a: Actor = {
                uid: `en:${i}`, kind: k, name: '敌军', side: 'enemy',
                x: sx + Math.cos(ang) * 3, z: sz + Math.sin(ang) * 3,
                hx: sx, hz: sz, tx: this.map.camp.gatePos[0], tz: this.map.camp.gatePos[2],
                face: 0, speed: 1.5 + Math.random() * 0.7,
                hpRatio: 1, count: 1,
                mounted: k === 'enemy_cavalry' || k === 'enemy_scout',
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

    private _zoneName(z: string): string {
        return z === 'field' ? '田亩' : z === 'edge' ? '寨缘' : '寨院';
    }

    public clearSelection(): void { this.selected = null; this.rebuildScene(); }
}
