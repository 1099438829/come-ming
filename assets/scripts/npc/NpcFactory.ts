/**
 * npc/NpcFactory.ts
 * ---------------------------------------------------------------------------
 * NPC 工厂：由配置表/运行时状态生成 NPC 数据与 3D 代理。
 * 命名来自 config/names.json，做到零硬编码。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { NpcRuntimeState } from '../core/GameState';
import { NpcDef, WandererDef } from '../data/ConfigTypes';
import { makeNpcState } from '../core/StateFactory';
import { NpcAgent } from './NpcAgent';

let _uidSeq = 0;

export class NpcFactory {
    private _ctx = GameContext.I;

    /** 生成固定 NPC 的运行时状态 */
    public createFromDef(defId: string): NpcRuntimeState | null {
        const ctx = this._ctx;
        const def = ctx.idx.npc.get(defId);
        if (!def) return null;
        const uid = `n${++_uidSeq}_${defId}`;
        const st = makeNpcState(uid, def, ctx.day);
        st.homeSlot = def.homeBuilding;
        return st;
    }

    /** 生成流动 NPC（流民、货郎、溃兵、探子、游方僧） */
    public createWanderer(defId: string): NpcRuntimeState | null {
        const ctx = this._ctx;
        const def = ctx.idx.wanderer.get(defId);
        if (!def) return null;
        const uid = `w${++_uidSeq}_${defId}`;
        const name = this.pickNameFor(def);
        const hp = def.hostile ? 70 : 100;
        const gate = ctx.cfg.map.camp.gatePos;
        return {
            uid,
            defId: def.id,
            name,
            role: def.role,
            model: def.model,
            alive: true,
            present: true,
            affinity: def.initialAffinity,
            hp,
            maxHp: hp,
            behavior: 'travel',
            pos: [gate[0], gate[1], gate[2]],
            homeSlot: null,
            arrivedDay: ctx.day,
            leaveHour: ctx.state.time.totalHours + def.stayHours,
            deathDay: -1,
            deathReason: '',
            isWanderer: true,
            hostile: !!def.hostile,
            stats: { craft: 3, combat: def.hostile ? 8 : 2, medicine: 1, farming: 3, learning: 2, charm: 4 },
            flags: {},
        };
    }

    /** 按配置取名 */
    public pickNameFor(def: WandererDef): string {
        const names = this._ctx.cfg.names;
        const poolMap: { [k: string]: string[] } = {
            refugee: names.refugee, merchant: names.merchant, soldier: names.soldier,
            jin: names.jin, monk: names.monk,
        };
        const pool = poolMap[def.namePool] || names.refugee;
        const given = pool[Math.floor(this._ctx.rng.next() * pool.length) % pool.length];
        const surname = names.surnames[Math.floor(this._ctx.rng.next() * names.surnames.length) % names.surnames.length];
        return `${surname}${given}`;
    }

    /** 随机人名（流民、乡勇等） */
    public randomName(): string {
        const names = this._ctx.cfg.names;
        const male = this._ctx.rng.chance(0.62);
        const pool = male ? names.givenMale : names.givenFemale;
        const surname = names.surnames[Math.floor(this._ctx.rng.next() * names.surnames.length) % names.surnames.length];
        const given = pool[Math.floor(this._ctx.rng.next() * pool.length) % pool.length];
        return `${surname}${given}`;
    }

    /** 由状态生成 3D 代理 */
    public createAgent(state: NpcRuntimeState, parent: Node): NpcAgent {
        const agent = new NpcAgent(state, parent);
        if (state.pos[0] === 0 && state.pos[2] === 0) {
            const layout = this._ctx.systems.world.layout;
            const p: Vec3 = state.homeSlot ? layout.workPos(state.homeSlot) : layout.randomCampPoint(6);
            state.pos = [p.x, p.y, p.z];
            agent.node.setWorldPosition(p.x, p.y, p.z);
            agent.nav.warp(p);
        }
        return agent;
    }

    /** 依好感取好感度等级名 */
    public affinityName(value: number): string {
        const levels = this._ctx.cfg.npcs.affinityLevels;
        for (const l of levels) if (value >= l.min && value <= l.max) return l.name;
        return levels.length ? levels[0].name : '';
    }
}

export type { NpcDef };
