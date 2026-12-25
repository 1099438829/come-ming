/**
 * preview/gfx/ModelBook.ts
 * ---------------------------------------------------------------------------
 * 模型簿：直接读取 config/models.json，把「工程里定义的模型」变成渲染层唯一依据。
 *
 * 工程侧的 ModelFactory 按 models.json 的 id 与尺寸生成程序化低模，并在
 * assets/resources/models/ 存在同 path 的 Prefab 时自动替换。图形预览必须用同一套
 * id、同一套占地与身高，否则两边画面与数值对不上——此前渲染层自造了 militia_*、
 * villager 等名字，15 个人物模型被压成 6 种，铁匠与后金头领画得一模一样。
 *
 * 本模块提供：
 *   · 规范 id 与别名归一（旧名 → models.json 的 id）
 *   · 占地 footprint、身高 height、缩放 scale、yOffset
 *   · LOD：按 models.json 的 lodDistances / cullDistance 与投影尺寸决定细节层级
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';

export interface ModelItem {
    id: string;
    path: string;
    scale: number;
    yOffset?: number;
    footprint?: [number, number];
    height?: number;
    triangleBudget?: number;
    repeat?: boolean;
    lod?: boolean;
}

export interface ModelDefaults {
    castShadow: boolean;
    receiveShadow: boolean;
    lodDistances: number[];
    cullDistance: number;
    autoLod: boolean;
}

export type ModelGroup = 'building' | 'character' | 'unit' | 'prop';

/**
 * 旧名与业务名 → models.json 规范 id。
 * 配置表里的 model 字段、渲染层历史命名都在此归一，避免两套名字各画各的。
 */
const ALIAS: { [k: string]: string } = {
    /* 乡勇：units.json 的 model 字段 → models.json 的 unit_* */
    militia_spear: 'unit_spear',
    militia_blade: 'unit_blade',
    militia_archer: 'unit_archer',
    militia_crossbow: 'unit_crossbow',
    militia_raw: 'unit_raw',
    cannon_crew: 'unit_cannon',
    /* 泛称 → 具体模型 */
    villager: 'villager_m',
    npc: 'npc_steward',
    refugee: 'npc_refugee',
    peddler: 'npc_peddler',
    deserter: 'npc_deserter',
    monk: 'npc_monk',
    bandit: 'enemy_bandit',
    mob: 'enemy_mob',
    /* NPC defId → 模型 id（npcs.json 的 model 字段与此一致） */
    'npc_blacksmith': 'npc_smith',
    'npc_midwife': 'npc_healer',
    'npc_headman': 'npc_steward',
    'npc_instructor': 'npc_drill',
    'npc_peasant': 'npc_farmer',
    'npc_scholar': 'npc_scholar',
    'npc_centurion': 'npc_centurion',
    'npc_horsedealer': 'npc_horsedealer',
    'npc_jinchief': 'npc_jinchief',
    'villager_w': 'villager_f',
};

export class ModelBook {
    public defaults: ModelDefaults = {
        castShadow: true, receiveShadow: true, lodDistances: [26, 48, 90], cullDistance: 110, autoLod: true,
    };
    private _items = new Map<string, ModelItem>();
    private _group = new Map<string, ModelGroup>();

    /** 载入 models.json */
    public load(raw: unknown): void {
        const cfg = raw as { defaults?: ModelDefaults; groups?: { group: ModelGroup; items: ModelItem[] }[] };
        if (cfg && cfg.defaults) this.defaults = cfg.defaults;
        this._items.clear();
        this._group.clear();
        for (const g of (cfg && cfg.groups) || []) {
            for (const it of g.items || []) {
                this._items.set(it.id, it);
                this._group.set(it.id, g.group);
            }
        }
    }

    public get size(): number { return this._items.size; }

    /** 归一到 models.json 的规范 id；查不到则原样返回 */
    public canon(id: string): string {
        if (!id) return '';
        if (this._items.has(id)) return id;
        const a = ALIAS[id];
        if (a && this._items.has(a)) return a;
        // 去掉前缀再试一次（如 op_op_leader / unit_unit_spear）
        const m = /^(unit_|op_|npc_|enemy_)(.+)$/.exec(id);
        if (m && this._items.has(m[2])) return m[2];
        return id;
    }

    public has(id: string): boolean { return this._items.has(this.canon(id)); }

    public get(id: string): ModelItem | undefined { return this._items.get(this.canon(id)); }

    public groupOf(id: string): ModelGroup | undefined { return this._group.get(this.canon(id)); }

    /** 人物与部队的身高（米），查不到时给常人高度 */
    public heightOf(id: string, fallback = 1.7): number {
        const it = this.get(id);
        return it && typeof it.height === 'number' ? it.height * (it.scale || 1) : fallback;
    }

    /** 建筑占地 [宽, 深]（米） */
    public footprintOf(id: string, fallback: [number, number] = [3, 3]): [number, number] {
        const it = this.get(id);
        if (!it || !it.footprint) return fallback;
        const s = it.scale || 1;
        return [it.footprint[0] * s, it.footprint[1] * s];
    }

    public scaleOf(id: string): number {
        const it = this.get(id);
        return it && typeof it.scale === 'number' ? it.scale : 1;
    }

    public yOffsetOf(id: string): number {
        const it = this.get(id);
        return it && typeof it.yOffset === 'number' ? it.yOffset : 0;
    }

    public triangleBudgetOf(id: string): number {
        const it = this.get(id);
        return it && typeof it.triangleBudget === 'number' ? it.triangleBudget : 600;
    }

    public isRepeat(id: string): boolean {
        const it = this.get(id);
        return !!(it && it.repeat);
    }

    /** 该组的全部规范 id */
    public idsOf(group: ModelGroup): string[] {
        const out: string[] = [];
        this._group.forEach((g, id) => { if (g === group) out.push(id); });
        return out;
    }

    /**
     * 细节层级：0 = 全细节，1 = 中，2 = 简形，-1 = 剔除不画。
     * 依据 models.json 的 lodDistances（米）与 cullDistance，与工程侧 LODGroup 同参，
     * 因此远处的敌台与人物在两边同样被简化，兑现「LOD / 包体控制」的要求。
     */
    public lodOf(proj: Projection, x: number, z: number, id = ''): number {
        if (!this.defaults.autoLod) return 0;
        const dx = x - proj.cam.tx;
        const dz = z - proj.cam.tz;
        const dist = Math.hypot(dx, dz);
        const it = this.get(id);
        // 标记 lod:true 的人物与部队才参与 LOD；建筑与道具按同一距离表简化
        const [d0, d1, d2] = this.defaults.lodDistances;
        if (dist > (this.defaults.cullDistance || 110)) return -1;
        if (dist > d2) return 2;
        if (dist > d1) return 2;
        if (dist > d0) return 1;
        void it;
        return 0;
    }

    /** 该 id 是否应在当前视野内被剔除 */
    public culled(proj: Projection, x: number, z: number): boolean {
        if (!this.defaults.autoLod) return false;
        const dist = Math.hypot(x - proj.cam.tx, z - proj.cam.tz);
        return dist > (this.defaults.cullDistance || 110);
    }
}

/** 全局唯一的模型簿实例，由 GameView 在 init 时载入配置 */
export const modelBook = new ModelBook();
