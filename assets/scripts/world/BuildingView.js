/**
 * world/BuildingView.ts
 * ---------------------------------------------------------------------------
 * 单座建筑的 3D 表现：建造中的虚影与升起动画、建成后的实体、
 * 受损时的倾斜与烟尘、被选中时的高亮圈。
 * ---------------------------------------------------------------------------
 */
import { Color, Node, Vec3, Tween, tween, MeshRenderer, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { ModelFactory } from './ModelFactory';
import { makeRingMarker, applyMesh } from './ProceduralMeshFactory';
import { MeshBuilder } from './MeshBuilder';
import { MaterialLibrary } from './MaterialLibrary';
export class BuildingView {
    constructor(inst, pos, rotY, size) {
        this.radius = 2;
        this.height = 3;
        this._ctx = GameContext.I;
        this._visual = null;
        this._scaffold = null;
        this._ring = null;
        this._built = false;
        this._baseScale = 1;
        this.uid = inst.uid;
        this.defId = inst.defId;
        this.slotId = inst.slotId;
        this.radius = Math.max(size[0], size[1]) * 0.5;
        this.node = new Node(`bld_${inst.defId}`);
        this.node.layer = 1 << 30;
        this.node.setPosition(pos);
        this.node.setRotationFromEuler(0, rotY, 0);
        this._built = inst.built;
        this._createVisual(inst);
    }
    _createVisual(inst) {
        const def = this._ctx.idx.building.get(inst.defId);
        const modelId = def ? def.model : inst.defId;
        this._visual = ModelFactory.create(modelId, 'building');
        this._visual.parent = this.node;
        this.height = def ? def.height : 3;
        this._baseScale = this._visual.scale.x;
        if (!inst.built) {
            this._createScaffold();
            this._visual.setScale(this._baseScale, this._baseScale * 0.06, this._baseScale);
        }
        else if (inst.hp < inst.maxHp * 0.45) {
            this._applyDamaged();
        }
    }
    /** 脚手架（建造中显示） */
    _createScaffold() {
        const b = new MeshBuilder();
        const h = Math.max(1.6, this.height * 0.8);
        const r = this.radius * 0.9;
        b.addBox(-r, h * 0.5, -r, 0.14, h, 0.14);
        b.addBox(r, h * 0.5, -r, 0.14, h, 0.14);
        b.addBox(-r, h * 0.5, r, 0.14, h, 0.14);
        b.addBox(r, h * 0.5, r, 0.14, h, 0.14);
        b.addBox(0, h, -r, r * 2, 0.12, 0.12);
        b.addBox(0, h, r, r * 2, 0.12, 0.12);
        b.addBox(-r, h, 0, 0.12, 0.12, r * 2);
        b.addBox(r, h, 0, 0.12, 0.12, r * 2);
        const n = new Node('scaffold');
        n.layer = 1 << 30;
        n.parent = this.node;
        applyMesh(n, b.buildMesh('scaffold'), 'timber');
        this._scaffold = n;
    }
    /** 建造完成动画：从地面升起 */
    playBuilt() {
        this._built = true;
        if (this._scaffold && isValid(this._scaffold)) {
            this._scaffold.destroy();
            this._scaffold = null;
        }
        const v = this._visual;
        if (!v || !isValid(v))
            return;
        v.setScale(this._baseScale, this._baseScale * 0.06, this._baseScale);
        tween(v)
            .to(0.55, { scale: new Vec3(this._baseScale, this._baseScale * 1.08, this._baseScale) }, { easing: 'backOut' })
            .to(0.16, { scale: new Vec3(this._baseScale, this._baseScale, this._baseScale) })
            .start();
    }
    /** 建造进度（0~1）：实体随进度长高 */
    setProgress(p) {
        if (this._built || !this._visual)
            return;
        const s = Math.max(0.06, Math.min(1, p));
        this._visual.setScale(this._baseScale, this._baseScale * s, this._baseScale);
    }
    /** 受损表现：轻微倾斜 + 色调变暗 */
    _applyDamaged() {
        if (!this._visual)
            return;
        this._visual.setRotationFromEuler(0, 0, 3.5);
        this._tint(new Color(150, 138, 124, 255));
    }
    _tint(c) {
        if (!this._visual)
            return;
        const stack = [this._visual];
        while (stack.length) {
            const n = stack.pop();
            const mr = n.getComponent(MeshRenderer);
            if (mr) {
                const m = mr.material;
                if (m) {
                    const cur = m.getProperty('albedo');
                    if (cur) {
                        const mixed = new Color(Math.round(cur.r * 0.7 + c.r * 0.3), Math.round(cur.g * 0.7 + c.g * 0.3), Math.round(cur.b * 0.7 + c.b * 0.3), cur.a);
                        mr.material = MaterialLibrary.solid(mixed);
                    }
                }
            }
            for (const ch of n.children)
                stack.push(ch);
        }
    }
    onDamaged(hpRatio) {
        if (hpRatio < 0.45)
            this._applyDamaged();
        if (hpRatio <= 0)
            this.playDestroyed();
    }
    playDestroyed() {
        const v = this._visual;
        if (!v || !isValid(v))
            return;
        Tween.stopAllByTarget(v);
        tween(v)
            .to(0.4, { scale: new Vec3(this._baseScale, this._baseScale * 0.15, this._baseScale) })
            .call(() => { if (isValid(this.node))
            this.node.destroy(); })
            .start();
    }
    /** 选中高亮圈 */
    setSelected(sel) {
        if (sel) {
            if (this._ring || !isValid(this.node))
                return;
            this._ring = makeRingMarker(this.radius + 0.5, new Color(226, 190, 108, 255));
            this._ring.parent = this.node;
        }
        else if (this._ring && isValid(this._ring)) {
            this._ring.destroy();
            this._ring = null;
        }
    }
    destroy() {
        if (isValid(this.node))
            this.node.destroy();
        this._visual = null;
        this._scaffold = null;
        this._ring = null;
    }
}
