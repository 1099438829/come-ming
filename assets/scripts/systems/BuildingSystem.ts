/**
 * systems/BuildingSystem.ts
 * ---------------------------------------------------------------------------
 * 建造系统：修寨筑堡。建筑落在地图槽位上，消耗资源与工时，建成后提供效果。
 * 城防主线：篱笆 → 夯土墙 → 石堡（升级通过 chain/next 字段驱动）。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { BuildingDef, CostMap } from '../data/ConfigTypes';
import { BuildingInstanceState } from '../core/GameState';

export interface BuildOption {
    slotId: string;
    def: BuildingDef;
    canBuild: boolean;
    reason: string;
    cost: CostMap;
    seconds: number;
    isUpgrade: boolean;
}

export class BuildingSystem {
    private _ctx = GameContext.I;

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
    }

    /* -------------------------------------------------------- 查询 */

    public instanceAt(slotId: string): BuildingInstanceState | null {
        return this._ctx.state.buildings.find((b) => b.slotId === slotId) || null;
    }

    public instancesOf(defId: string): BuildingInstanceState[] {
        return this._ctx.state.buildings.filter((b) => b.defId === defId);
    }

    public count(defId: string): number {
        return this.instancesOf(defId).length;
    }

    public has(defId: string): boolean { return this.count(defId) > 0; }

    public defOf(defId: string): BuildingDef | undefined { return this._ctx.idx.building.get(defId); }

    /** 是否可建（科技、前置、唯一性、数量上限） */
    public isUnlocked(defId: string): { ok: boolean; reason: string } {
        const ctx = this._ctx;
        const def = ctx.idx.building.get(defId);
        if (!def) return { ok: false, reason: '无此营造' };
        const st = ctx.state;

        if (def.tech && st.techs.indexOf(def.tech) < 0) {
            const t = ctx.idx.tech.get(def.tech);
            return { ok: false, reason: `需先研发「${t ? t.name : def.tech}」` };
        }
        if (def.requires && def.requires.building && !this.has(def.requires.building)) {
            const bd = ctx.idx.building.get(def.requires.building);
            return { ok: false, reason: `需先建成「${bd ? bd.name : def.requires.building}」` };
        }
        if (def.unique && this.count(defId) >= 1) {
            // 城墙链的升级例外
            const upgrading = this.instancesOf(defId).length > 0;
            if (upgrading) return { ok: false, reason: '已建成' };
        }
        if (def.maxCount && this.count(defId) >= def.maxCount) return { ok: false, reason: `至多 ${def.maxCount} 座` };
        if (def.id === 'chief_hut') return { ok: false, reason: '立寨之本，不可新建' };
        return { ok: true, reason: '' };
    }

    /** 某槽位可建造的选项列表 */
    public optionsForSlot(slotId: string): BuildOption[] {
        const ctx = this._ctx;
        const slot = ctx.cfg.map.camp.slots.find((s) => s.id === slotId);
        if (!slot) return [];
        const cur = this.instanceAt(slotId);
        const out: BuildOption[] = [];

        // 已有建筑 → 升级 / 修缮
        if (cur && cur.built) {
            const def = this.defOf(cur.defId);
            if (def && def.next) {
                const nd = this.defOf(def.next);
                if (nd) {
                    const un = this.isUnlocked(nd.id);
                    out.push({
                        slotId, def: nd, canBuild: un.ok && ctx.systems.resource.canAfford(nd.cost),
                        reason: un.ok ? (ctx.systems.resource.canAfford(nd.cost) ? '' : '物料不足') : un.reason,
                        cost: nd.cost, seconds: this.buildSeconds(nd), isUpgrade: true,
                    });
                }
            }
            return out;
        }

        for (const def of ctx.cfg.buildings.buildings) {
            if (!slot.accept.some((a) => a === def.cat || a === def.id || matchZone(a, def))) continue;
            if (def.id === 'chief_hut') continue;
            const un = this.isUnlocked(def.id);
            const afford = ctx.systems.resource.canAfford(def.cost);
            out.push({
                slotId, def,
                canBuild: un.ok && afford,
                reason: !un.ok ? un.reason : (afford ? '' : '物料不足'),
                cost: def.cost, seconds: this.buildSeconds(def), isUpgrade: false,
            });
        }
        return out;
    }

    /** 全部可建槽位（供建造面板列出） */
    public allOptions(): BuildOption[] {
        const out: BuildOption[] = [];
        for (const slot of this._ctx.cfg.map.camp.slots) {
            for (const op of this.optionsForSlot(slot.id)) {
                if (op.canBuild || op.reason.indexOf('已建成') < 0) out.push(op);
            }
        }
        // 城墙类（篱笆/夯土墙/石堡/寨门/哨楼/壕沟/拒马）有专用槽位
        for (const defId of ['palisade', 'earth_wall', 'stone_fort', 'gate', 'watchtower', 'ditch', 'cheval', 'trap_pit']) {
            const def = this.defOf(defId);
            if (!def) continue;
            const un = this.isUnlocked(defId);
            const afford = this._ctx.systems.resource.canAfford(def.cost);
            const wallSlot = this._wallSlotFor(defId);
            if (!wallSlot) continue;
            out.push({
                slotId: wallSlot, def, canBuild: un.ok && afford,
                reason: !un.ok ? un.reason : (afford ? '' : '物料不足'),
                cost: def.cost, seconds: this.buildSeconds(def), isUpgrade: !!def.chain,
            });
        }
        return out;
    }

    private _wallSlotFor(defId: string): string | null {
        const ctx = this._ctx;
        const slots = ctx.cfg.map.camp.wallSlots;
        const def = this.defOf(defId);
        if (!def) return null;
        if (def.chain === 'wall') {
            // 城墙主线：占据 w_north / w_east / w_west 三段，用统一逻辑返回首个空位或已有墙位
            const existing = ctx.state.buildings.find((b) => b.wallSlot && this._isWallChain(b.defId));
            if (existing) return existing.slotId;
            return 'w_north';
        }
        if (defId === 'gate') return 'w_gate';
        if (defId === 'watchtower') {
            for (const s of slots) if (s.kind === 'tower' && !ctx.state.buildings.find((b) => b.slotId === s.id)) return s.id;
            return null;
        }
        if (defId === 'ditch' || defId === 'cheval' || defId === 'trap_pit') {
            // 环寨布设：用 deco 槽（运行时按序号生成位置）
            return `trap_${defId}_${this.count(defId)}`;
        }
        return null;
    }

    private _isWallChain(defId: string): boolean {
        const d = this.defOf(defId);
        return !!(d && d.chain === 'wall');
    }

    /** 建造耗时（受劳工数与科技加成影响） */
    public buildSeconds(def: BuildingDef): number {
        const ctx = this._ctx;
        const b = ctx.cfg.balance.build;
        const builders = Math.min(b.maxBuilders, Math.max(1, Math.floor(ctx.state.population.able * 0.4)));
        const speed = 1 + ctx.systems.modifier.get('buildSpeed', def.cat, 0);
        const t = def.buildSeconds / (1 + (builders - 1) * 0.35 * b.speedPerBuilder) / Math.max(0.2, speed);
        return Math.max(b.minBuildSeconds, Math.round(t));
    }

    /* -------------------------------------------------------- 建造 */

    public startBuild(slotId: string, defId: string): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = this.defOf(defId);
        if (!def) return false;
        if (st.buildQueue.length >= ctx.cfg.balance.build.maxQueue) {
            ctx.toast('工匠都在忙，先等一等。', 'warn');
            return false;
        }
        const un = this.isUnlocked(defId);
        if (!un.ok) { ctx.toast(un.reason, 'warn'); return false; }
        if (!ctx.systems.resource.spend(def.cost, 1, 'build')) {
            ctx.toast('物料不足：' + ctx.systems.resource.missing(def.cost).join('、'), 'warn');
            return false;
        }
        const seconds = this.buildSeconds(def);
        st.buildQueue.push({ slotId, defId, progress: 0, total: seconds, workers: 1 });
        ctx.bus.emit(GameEvents.BUILD_STARTED, slotId, defId);
        ctx.log(`开始修筑「${def.name}」。`, 'build');
        ctx.systems.resource.recalcRates();
        return true;
    }

    /** 立即建成（事件奖励/开局用） */
    public grantBuilding(defId: string, source = ''): boolean {
        const ctx = this._ctx;
        const def = this.defOf(defId);
        if (!def) return false;
        const slotId = this._findFreeSlotFor(def) || `grant_${defId}_${ctx.state.buildings.length}`;
        this._completeBuild(slotId, def, true);
        if (source) ctx.log(`「${def.name}」落成（${source}）。`, 'build');
        return true;
    }

    private _findFreeSlotFor(def: BuildingDef): string | null {
        const ctx = this._ctx;
        for (const slot of ctx.cfg.map.camp.slots) {
            if (this.instanceAt(slot.id)) continue;
            if (slot.accept.some((a) => a === def.cat || a === def.id || matchZone(a, def))) return slot.id;
        }
        const w = this._wallSlotFor(def.id);
        return w;
    }

    private _onHourTick(): void {
        const ctx = this._ctx;
        const st = ctx.state;
        if (st.buildQueue.length === 0) return;
        const secPerHour = ctx.cfg.balance.time.secondsPerHour;
        for (let i = st.buildQueue.length - 1; i >= 0; i--) {
            const task = st.buildQueue[i];
            task.progress += secPerHour;
            ctx.bus.emit(GameEvents.BUILD_PROGRESS, task.slotId, task.progress / task.total);
            if (task.progress >= task.total) {
                const def = this.defOf(task.defId);
                st.buildQueue.splice(i, 1);
                if (def) this._completeBuild(task.slotId, def, false);
            }
        }
    }

    private _completeBuild(slotId: string, def: BuildingDef, instant: boolean): void {
        const ctx = this._ctx;
        const st = ctx.state;

        // 升级：替换原建筑
        const existing = this.instanceAt(slotId);
        if (existing) this._removeInstance(existing.uid);

        const inst: BuildingInstanceState = {
            uid: `b${Date.now().toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`,
            defId: def.id,
            slotId,
            hp: def.hp * (1 + ctx.systems.modifier.get('wallHpMul', undefined, 0)),
            maxHp: def.hp * (1 + ctx.systems.modifier.get('wallHpMul', undefined, 0)),
            progress: 1,
            built: true,
            level: def.chainLevel || 1,
            rot: 0,
            builtDay: st.time.day,
            wallSlot: slotId.startsWith('w_') ? slotId : undefined,
        };
        st.buildings.push(inst);
        st.stats.buildingsBuilt++;

        // 城墙链：同步门/墙的血量与防御
        if (def.chain === 'wall') {
            st.battle.campMaxHp = ctx.cfg.balance.battle.campHpBase + ctx.systems.modifier.get('defense', undefined, 0) * 6;
            st.battle.campHp = Math.min(st.battle.campMaxHp, st.battle.campHp + def.hp * 0.4);
        }
        if (def.id === 'gate') {
            st.battle.gateMaxHp = ctx.cfg.balance.battle.gateHpBase + ctx.systems.modifier.get('gateHp', undefined, 0);
            st.battle.gateHp = st.battle.gateMaxHp;
        }

        ctx.systems.modifier.markDirty();
        ctx.systems.modifier.rebuild();
        ctx.bus.emit(GameEvents.BUILD_FINISHED, slotId, def.id);
        ctx.bus.emit(GameEvents.BUILDING_CHANGED);
        ctx.bus.emit(GameEvents.TREE_CHANGED);
        ctx.systems.resource.recalcRates();

        if (!instant) {
            ctx.log(`「${def.name}」落成。`, 'build');
            ctx.toast(`${def.name} 已建成`, 'good');
            ctx.systems.resource.addMorale(1);
        }
    }

    /** 拆除（返还部分物料） */
    public demolish(uid: string): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const inst = st.buildings.find((b) => b.uid === uid);
        if (!inst) return false;
        const def = this.defOf(inst.defId);
        if (def && (def.id === 'chief_hut')) { ctx.toast('聚义堂不可拆。', 'warn'); return false; }
        if (def) {
            const refund = ctx.cfg.balance.build.demolishRefundRatio;
            for (const k in def.cost) ctx.systems.resource.add(k, def.cost[k] * refund, 'demolish');
        }
        this._removeInstance(uid);
        ctx.systems.modifier.markDirty();
        ctx.systems.modifier.rebuild();
        ctx.bus.emit(GameEvents.BUILDING_CHANGED);
        ctx.systems.resource.recalcRates();
        ctx.log(`拆除了「${def ? def.name : inst.defId}」。`, 'build');
        return true;
    }

    /** 修缮 */
    public repair(uid: string): boolean {
        const ctx = this._ctx;
        const inst = ctx.state.buildings.find((b) => b.uid === uid);
        if (!inst) return false;
        if (inst.hp >= inst.maxHp * ctx.cfg.balance.build.damageRepairThreshold) return false;
        const def = this.defOf(inst.defId);
        if (!def) return false;
        const ratio = ctx.cfg.balance.build.repairCostRatio;
        const cost: CostMap = {};
        for (const k in def.cost) cost[k] = Math.ceil(def.cost[k] * ratio);
        if (!ctx.systems.resource.spend(cost, 1, 'repair')) {
            ctx.toast('修缮物料不足。', 'warn');
            return false;
        }
        inst.hp = inst.maxHp;
        ctx.bus.emit(GameEvents.BUILD_DAMAGED, inst.uid, inst.hp);
        ctx.bus.emit(GameEvents.BUILDING_CHANGED);
        ctx.toast(`${def.name} 已修缮`, 'good');
        return true;
    }

    /** 按建筑定义扣血（战斗/事件用） */
    public damageByDef(defId: string, damage: number): boolean {
        const list = this.instancesOf(defId);
        if (list.length === 0) return false;
        return this.damage(list[0].uid, damage);
    }

    public damage(uid: string, damage: number): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        const inst = st.buildings.find((b) => b.uid === uid);
        if (!inst) return false;
        inst.hp = Math.max(0, inst.hp - damage);
        ctx.bus.emit(GameEvents.BUILD_DAMAGED, uid, inst.hp);
        if (inst.hp <= 0) {
            const def = this.defOf(inst.defId);
            ctx.bus.emit(GameEvents.BUILD_DESTROYED, uid, inst.defId);
            this._removeInstance(uid);
            ctx.systems.modifier.markDirty();
            ctx.systems.modifier.rebuild();
            ctx.bus.emit(GameEvents.BUILDING_CHANGED);
            ctx.log(`「${def ? def.name : inst.defId}」被毁。`, 'danger');
            ctx.systems.resource.addMorale(-4);
        }
        return true;
    }

    private _removeInstance(uid: string): void {
        const st = this._ctx.state;
        const i = st.buildings.findIndex((b) => b.uid === uid);
        if (i >= 0) st.buildings.splice(i, 1);
    }

    /** 城墙等级（0 无 / 1 篱笆 / 2 夯土 / 3 石堡） */
    public get wallLevel(): number {
        let lv = 0;
        for (const b of this._ctx.state.buildings) {
            const def = this.defOf(b.defId);
            if (def && def.chain === 'wall' && def.chainLevel) lv = Math.max(lv, def.chainLevel);
        }
        return lv;
    }

    /** 城防总值 */
    public get defenseValue(): number {
        return this._ctx.systems.modifier.get('defense', undefined, 0);
    }

    /** 陷阱列表（战斗系统读取） */
    public traps(): { kind: string; count: number }[] {
        const out: { [k: string]: number } = {};
        for (const b of this._ctx.state.buildings) {
            const def = this.defOf(b.defId);
            if (!def) continue;
            for (const e of def.effects) {
                if (e.type === 'trap' && e.target) out[e.target] = (out[e.target] || 0) + (typeof e.value === 'number' ? e.value : 1);
            }
        }
        return Object.keys(out).map((k) => ({ kind: k, count: out[k] }));
    }

    /** 城门/哨楼等是否建成 */
    public hasGate(): boolean { return this.has('gate'); }
}

function matchZone(accept: string, def: BuildingDef): boolean {
    if (accept === 'farm') return def.id === 'farm';
    if (accept === 'house') return def.id === 'house' || def.id === 'hovels' || def.id === 'refuge_camp';
    if (accept === 'store') return def.id === 'granary';
    return false;
}
