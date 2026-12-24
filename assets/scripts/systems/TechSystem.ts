/**
 * systems/TechSystem.ts
 * ---------------------------------------------------------------------------
 * 科技系统：农具 → 弓弩 → 土炮 → 拒马壕沟；城防：篱笆 → 夯土墙 → 石堡。
 * 硬约束：科技上限不超明代手工业水平（eraCap = ming_handicraft）。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { CostMap, TechDef } from '../data/ConfigTypes';

export interface TechStatus {
    def: TechDef;
    researched: boolean;
    researching: boolean;
    available: boolean;
    reason: string;
    progress: number;
}

export class TechSystem {
    private _ctx = GameContext.I;

    public init(): void {
        this._ctx.bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
    }

    public has(techId: string): boolean {
        return this._ctx.state.techs.indexOf(techId) >= 0;
    }

    /** 是否超出「明代手工业」上限 */
    public isBeyondEra(def: TechDef): boolean {
        const cfg = this._ctx.cfg.techs;
        const capEra = cfg.eras.find((e) => e.id === cfg.eraCap);
        const myEra = cfg.eras.find((e) => e.id === def.era);
        if (!capEra || !myEra) return false;
        return myEra.level > capEra.level;
    }

    public statusOf(techId: string): TechStatus | null {
        const ctx = this._ctx;
        const def = ctx.idx.tech.get(techId);
        if (!def) return null;
        const st = ctx.state;
        const researched = this.has(techId);
        const researching = !!st.research && st.research.techId === techId;
        let available = true;
        let reason = '';

        if (researched) { available = false; reason = '已研发'; }
        else if (this.isBeyondEra(def)) { available = false; reason = `超出${ctx.cfg.balance.tech.eraCapName}`; }
        else {
            for (const r of def.requires) {
                if (!this.has(r)) {
                    const rd = ctx.idx.tech.get(r);
                    available = false;
                    reason = `需先研发「${rd ? rd.name : r}」`;
                    break;
                }
            }
        }
        if (available && !ctx.systems.resource.canAfford(def.cost)) {
            available = false;
            reason = '物料不足：' + ctx.systems.resource.missing(def.cost).join('、');
        }
        return {
            def, researched, researching, available, reason,
            progress: researching && st.research ? st.research.progress / st.research.total : (researched ? 1 : 0),
        };
    }

    public listAll(): TechStatus[] {
        return this._ctx.cfg.techs.techs.map((t) => this.statusOf(t.id)).filter((x): x is TechStatus => !!x);
    }

    public listByBranch(branch: string): TechStatus[] {
        return this.listAll().filter((s) => s.def.branch === branch);
    }

    /** 研究耗时（受秀才/社学加成） */
    public researchSeconds(def: TechDef): number {
        const ctx = this._ctx;
        const scholars = this._aliveScholars();
        const base = ctx.cfg.balance.tech.researchSpeedPerScholar;
        let speed = 1 + Math.max(0, scholars) * 0.25 * base + ctx.systems.modifier.get('techSpeed', undefined, 0);
        speed = Math.max(0.3, speed);
        return Math.max(10, Math.round(def.seconds / speed));
    }

    private _aliveScholars(): number {
        let n = 0;
        for (const npc of this._ctx.state.npcs) {
            if (!npc.alive || !npc.present) continue;
            if (npc.role === '秀才' || npc.defId === 'npc_scholar') n++;
            n += npc.stats.learning >= 70 ? 0.5 : 0;
        }
        return n;
    }

    /** 开始研发 */
    public start(techId: string): boolean {
        const ctx = this._ctx;
        const st = ctx.state;
        if (st.research) { ctx.toast('已有工程在进行。', 'warn'); return false; }
        const s = this.statusOf(techId);
        if (!s) return false;
        if (!s.available) { ctx.toast(s.reason, 'warn'); return false; }
        if (!ctx.systems.resource.spend(s.def.cost, 1, 'research')) {
            ctx.toast('物料不足：' + ctx.systems.resource.missing(s.def.cost).join('、'), 'warn');
            return false;
        }
        const seconds = this.researchSeconds(s.def);
        st.research = { techId, progress: 0, total: seconds };
        ctx.bus.emit(GameEvents.TECH_STARTED, techId);
        ctx.log(`开始研习「${s.def.name}」。`, 'tech');
        return true;
    }

    /** 直接增加研发进度（事件奖励） */
    public addProgress(techId: string, ratio: number): boolean {
        const st = this._ctx.state;
        if (this.has(techId)) return false;
        if (st.research && st.research.techId === techId) {
            st.research.progress += st.research.total * ratio;
            if (st.research.progress >= st.research.total) this._finish(techId);
            return true;
        }
        const def = this._ctx.idx.tech.get(techId);
        if (!def) return false;
        const seconds = this.researchSeconds(def);
        st.research = { techId, progress: seconds * ratio, total: seconds };
        this._ctx.bus.emit(GameEvents.TECH_STARTED, techId);
        if (st.research.progress >= st.research.total) this._finish(techId);
        return true;
    }

    private _onHourTick(): void {
        const st = this._ctx.state;
        if (!st.research) return;
        st.research.progress += this._ctx.cfg.balance.time.secondsPerHour;
        if (st.research.progress >= st.research.total) {
            this._finish(st.research.techId);
        }
    }

    private _finish(techId: string): void {
        const ctx = this._ctx;
        const st = ctx.state;
        const def = ctx.idx.tech.get(techId);
        st.research = null;
        if (!def) return;
        if (st.techs.indexOf(techId) < 0) st.techs.push(techId);
        st.stats.techsResearched++;
        ctx.systems.modifier.markDirty();
        ctx.systems.modifier.rebuild();
        ctx.systems.resource.recalcRates();
        ctx.bus.emit(GameEvents.TECH_FINISHED, techId);
        ctx.bus.emit(GameEvents.TREE_CHANGED);
        ctx.log(`「${def.name}」研成。`, 'tech');
        ctx.toast(`${def.name} 已研成`, 'good');
        ctx.systems.resource.addMorale(2);
    }

    /** 可解锁的单位（科技 + 建筑双重校验） */
    public isUnitUnlocked(unitId: string): boolean {
        const ctx = this._ctx;
        const def = ctx.idx.unit.get(unitId);
        if (!def) return false;
        if (def.requiresTech && !this.has(def.requiresTech)) return false;
        if (def.requiresBuilding && !ctx.systems.building.has(def.requiresBuilding)) return false;
        return true;
    }

    /** 军械改良进度：农具/弓弩/土炮/拒马壕沟 四段 */
    public armsProgress(): { id: string; name: string; done: boolean }[] {
        const ids = ['farm_tool', 'bow_crossbow', 'cannon_tech', 'cheval_tech'];
        return ids.map((id) => {
            const d = this._ctx.idx.tech.get(id);
            return { id, name: d ? d.name : id, done: this.has(id) };
        });
    }

    /** 已研发科技名（供 UI） */
    public researchedNames(): string[] {
        return this._ctx.state.techs.map((t) => {
            const d = this._ctx.idx.tech.get(t);
            return d ? d.name : t;
        });
    }

    public costText(cost: CostMap): string {
        const out: string[] = [];
        for (const k in cost) {
            const d = this._ctx.idx.resource.get(k);
            out.push(`${d ? d.name : k} ${cost[k]}`);
        }
        return out.join(' ');
    }
}
