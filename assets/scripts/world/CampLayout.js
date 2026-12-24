/**
 * world/CampLayout.ts
 * ---------------------------------------------------------------------------
 * 寨子布局：把 map.json 的槽位 + 当前建筑状态换算为世界坐标。
 * 建筑、NPC 工位、巡逻点、集结点、敌军出生点都从这里取。
 * ---------------------------------------------------------------------------
 */
import { Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { TerrainBuilder } from './TerrainBuilder';
export class CampLayout {
    constructor() {
        this._ctx = GameContext.I;
    }
    get map() { return this._ctx.cfg.map; }
    /** 建筑槽位定义 */
    slotDef(slotId) {
        return this.map.camp.slots.find((s) => s.id === slotId) || null;
    }
    /** 槽位世界坐标 */
    slotPos(slotId) {
        const s = this.slotDef(slotId);
        if (s)
            return new Vec3(s.pos[0], s.pos[1], s.pos[2]);
        const w = this.map.camp.wallSlots.find((x) => x.id === slotId);
        if (w)
            return new Vec3(w.pos[0], w.pos[1], w.pos[2]);
        // 陷阱类：按序号沿寨墙外圈分布
        if (slotId.startsWith('trap_')) {
            const parts = slotId.split('_');
            const idx = parseInt(parts[parts.length - 1], 10) || 0;
            const total = Math.max(1, this._ctx.state.buildings.filter((b) => b.slotId.startsWith('trap_')).length);
            const a = (idx / Math.max(6, total)) * Math.PI * 2 + 0.35;
            const r = this.map.camp.wallRadius + 1.8;
            return new Vec3(Math.cos(a) * r, 0, Math.sin(a) * r);
        }
        // 兜底：寨内随机空位
        return new Vec3(0, 0, 0);
    }
    /** 建筑占地尺寸 */
    slotSize(slotId) {
        const s = this.slotDef(slotId);
        if (s)
            return s.size;
        const w = this.map.camp.wallSlots.find((x) => x.id === slotId);
        if (w)
            return w.kind === 'tower' ? [3, 3] : [4, 1.4];
        return [2, 2];
    }
    /** 城墙段沿环分布：返回该段的角度与半径 */
    wallSegments(defId) {
        const ctx = this._ctx;
        const r = this.map.camp.wallRadius;
        const out = [];
        const gateAngle = (this.map.camp.gateAngleDeg * Math.PI) / 180;
        const segCount = 26; // 环寨分段数
        const hasGate = ctx.systems.building.hasGate();
        for (let i = 0; i < segCount; i++) {
            const a = (i / segCount) * Math.PI * 2;
            // 正门处留缺口
            let da = a - gateAngle;
            while (da > Math.PI)
                da -= Math.PI * 2;
            while (da < -Math.PI)
                da += Math.PI * 2;
            if (hasGate && Math.abs(da) < 0.19)
                continue;
            out.push({ pos: new Vec3(Math.cos(a) * r, 0, Math.sin(a) * r), rotY: -a * 180 / Math.PI + 90 });
        }
        return out;
    }
    /** 城门位置 */
    gatePos() {
        const g = this.map.camp.gatePos;
        return new Vec3(g[0], g[1], g[2]);
    }
    /** 集结点（乡勇与小队集结处） */
    rallyPos() {
        const r = this.map.camp.rallyPos;
        return new Vec3(r[0], r[1], r[2]);
    }
    centerPos() {
        const c = this.map.camp.centerPos;
        return new Vec3(c[0], c[1], c[2]);
    }
    /** 敌军出生点 */
    spawnPos(spawnId) {
        const sp = this.map.camp.spawnPoints.find((s) => s.id === spawnId) || this.map.camp.spawnPoints[0];
        const v = new Vec3(sp.pos[0], sp.pos[1], sp.pos[2]);
        v.y = TerrainBuilder.heightAt(v.x, v.z);
        return v;
    }
    /** NPC 工位：按 homeBuilding 求其建筑位置 */
    workPos(buildingId) {
        const ctx = this._ctx;
        if (!buildingId)
            return this.centerPos();
        const inst = ctx.state.buildings.find((b) => b.defId === buildingId && b.built);
        if (!inst)
            return this.centerPos();
        const p = this.slotPos(inst.slotId);
        const size = this.slotSize(inst.slotId);
        // 站在建筑门口外侧
        return new Vec3(p.x, 0, p.z + size[1] * 0.5 + 0.8);
    }
    /** 寨内随机点（闲逛/巡逻） */
    randomCampPoint(radius = -1) {
        const r = radius > 0 ? radius : this.map.camp.npcWanderRadius;
        const a = this._ctx.rng.next() * Math.PI * 2;
        const d = Math.sqrt(this._ctx.rng.next()) * r;
        return new Vec3(Math.cos(a) * d, 0, Math.sin(a) * d);
    }
    /** 寨墙上的巡逻点 */
    wallPoint() {
        const r = this.map.camp.wallRadius - 1.6;
        const a = this._ctx.rng.next() * Math.PI * 2;
        return new Vec3(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
    /** 寨门内侧警戒点 */
    gateGuardPoint() {
        const g = this.gatePos();
        return new Vec3(g.x + (this._ctx.rng.next() - 0.5) * 3, 0, g.z - 1.5 - this._ctx.rng.next() * 1.5);
    }
    /** 战斗防守点：沿寨墙内侧分布 */
    defenseSlot(index, total) {
        const r = this.map.camp.wallRadius - 1.4;
        const a = (index / Math.max(1, total)) * Math.PI * 2;
        return new Vec3(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
    /** 特战小队默认布防点（寨门内侧与聚义堂前） */
    squadSlot(index) {
        const g = this.gatePos();
        const offsets = [[-2.6, -2.2], [2.6, -2.2], [-1.2, -4.4], [1.2, -4.4], [0, -1.4]];
        const o = offsets[index % offsets.length];
        return new Vec3(g.x + o[0], 0, g.z + o[1]);
    }
}
