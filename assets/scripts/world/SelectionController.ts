/**
 * world/SelectionController.ts
 * ---------------------------------------------------------------------------
 * 选择控制器：把屏幕点击转成世界拾取，识别建筑与 NPC，驱动选中态与交互。
 * 单指点击（位移很小）才算选择，避免与相机拖动冲突。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, EventTouch, input, Input, Vec2, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { SelectionTarget } from './WorldManager';
import { NpcAgent } from '../npc/NpcAgent';
import { UITheme } from '../ui/UITheme';

const { ccclass } = _decorator;

@ccclass('SelectionController')
export class SelectionController extends Component {
    private _ctx = GameContext.I;
    private _downPos = new Vec2();
    private _downTime = 0;
    private _moved = false;
    private _pickEnabled = true;

    onEnable(): void {
        input.on(Input.EventType.TOUCH_START, this._onDown, this);
        input.on(Input.EventType.TOUCH_END, this._onUp, this);
    }

    onDisable(): void {
        input.off(Input.EventType.TOUCH_START, this._onDown, this);
        input.off(Input.EventType.TOUCH_END, this._onUp, this);
    }

    public setPickEnabled(v: boolean): void { this._pickEnabled = v; }

    private _onDown(e: EventTouch): void {
        if (!this._pickEnabled) return;
        const p = e.getLocation();
        this._downPos.set(p.x, p.y);
        this._downTime = Date.now();
        this._moved = false;
    }

    private _onUp(e: EventTouch): void {
        const ctx = this._ctx;
        if (!this._pickEnabled || !ctx.worldReady) return;
        if (ctx.systems.ui && ctx.systems.ui.modalOpen) return;
        const p = e.getLocation();
        const dx = p.x - this._downPos.x;
        const dy = p.y - this._downPos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const dur = Date.now() - this._downTime;
        if (dist > 14 || dur > 420) return;      // 拖动或长按不算选择

        this.pickAtScreen(p.x, p.y);
    }

    /** 屏幕坐标拾取 */
    public pickAtScreen(sx: number, sy: number): void {
        const ctx = this._ctx;
        const world = ctx.systems.world;
        if (!world || !world.rig) return;
        const pos = world.rig.screenToWorld(sx, sy);
        if (!pos) return;
        this.pickAtWorld(pos);
    }

    /** 世界坐标拾取：先找 NPC，再找建筑，最后是空地 */
    public pickAtWorld(pos: Vec3): SelectionTarget {
        const ctx = this._ctx;
        const world = ctx.systems.world;

        // 1) NPC（半径 1.1m）
        const npc = this._nearestNpc(pos, 1.2);
        if (npc) {
            const target: SelectionTarget = { kind: 'npc', uid: npc.uid, name: npc.name, pos: npc.pos };
            world.select(target);
            ctx.systems.ui.toast(`${npc.name} · ${ctx.systems.npc.behaviorNameOf((npc.machine.current || 'idle'))}`, 'info');
            ctx.bus.emit(GameEvents.SELECTION_CHANGED, target);
            return target;
        }

        // 2) 建筑
        const view = world.buildingAt(pos);
        if (view) {
            const inst = ctx.state.buildings.find((b) => b.uid === view.uid);
            if (inst) {
                const target: SelectionTarget = {
                    kind: 'building', uid: inst.uid, defId: inst.defId, slotId: inst.slotId,
                    pos: view.node.worldPosition.clone(),
                };
                world.select(target);
                this._describeBuilding(inst.uid);
                return target;
            }
        }

        // 3) 空地
        const target: SelectionTarget = { kind: 'ground', pos: pos.clone() };
        world.select(target);
        world.flashAt(pos, UITheme.loess);
        return target;
    }

    private _nearestNpc(pos: Vec3, radius: number): NpcAgent | null {
        const ctx = this._ctx;
        let best: NpcAgent | null = null;
        let bestD = radius;
        for (const a of ctx.systems.npc.agents) {
            const st = a.state;
            if (!st || !st.alive || !st.present) continue;
            const d = Vec3.distance(a.pos, pos);
            if (d < bestD) { bestD = d; best = a; }
        }
        return best;
    }

    /** 选中建筑时给出可读描述 */
    private _describeBuilding(uid: string): void {
        const ctx = this._ctx;
        const inst = ctx.state.buildings.find((b) => b.uid === uid);
        if (!inst) return;
        const def = ctx.idx.building.get(inst.defId);
        if (!def) return;
        const hp = `${Math.round(inst.hp)}/${inst.maxHp}`;
        const state = inst.built ? `耐久 ${hp}` : `营造中 ${Math.floor(inst.progress * 100)}%`;
        ctx.systems.ui.toast(`${def.name} · ${state}`, 'info');
    }
}
