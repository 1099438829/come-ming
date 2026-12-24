var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
/**
 * world/LodController.ts
 * ---------------------------------------------------------------------------
 * 距离 LOD 与剔除控制器。
 *
 * 移动端 / 小游戏性能优化的一环：
 * - 远距时关闭子节点渲染（细节层级），只保留主体；
 * - 超出剔除距离整体隐藏，减少 draw call 与顶点数；
 * - 依据画质档位（low/mid/high）动态调整阈值。
 * 若模型自带 LODGroup（真实模型资源），则由引擎原生 LOD 接管，本组件自动让位。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, LODGroup, Vec3, director, Director } from 'cc';
import { GameContext } from '../core/GameContext';
const { ccclass, property } = _decorator;
let LodController = class LodController extends Component {
    constructor() {
        super(...arguments);
        this.objectHeight = 1.7;
        /** 是否为细节节点（可优先隐藏） */
        this.isDetail = false;
        this._ctx = GameContext.I;
        this._cam = null;
        this._state = -1; // -1 未初始化 0 全显 1 简显 2 隐藏
        this._timer = 0;
        this._hasNativeLod = false;
        this._renderers = [];
    }
    onLoad() {
        this._hasNativeLod = this.node.getComponent(LODGroup) !== null;
        this._collect(this.node, this._renderers);
        director.on(Director.EVENT_AFTER_SCENE_LAUNCH, this._findCamera, this);
    }
    onDestroy() {
        director.off(Director.EVENT_AFTER_SCENE_LAUNCH, this._findCamera, this);
    }
    _collect(n, out) {
        if (n.getComponent('cc.MeshRenderer'))
            out.push(n);
        for (const c of n.children)
            this._collect(c, out);
    }
    _findCamera() {
        this._cam = this._ctx.systems && this._ctx.systems.world ? this._ctx.systems.world.mainCamera : null;
    }
    update(dt) {
        // 原生 LODGroup 优先
        if (this._hasNativeLod)
            return;
        this._timer -= dt;
        if (this._timer > 0)
            return;
        this._timer = 0.35 + Math.random() * 0.1; // 分帧错峰，避免同帧大量计算
        if (!this._cam || !this._cam.isValid)
            this._findCamera();
        const cam = this._cam;
        if (!cam)
            return;
        const q = this._ctx.systems.world ? this._ctx.systems.world.quality : null;
        const viewDist = q ? q.viewDistance : 78;
        const lodBias = q ? q.lodBias : 1.0;
        const camPos = cam.node.worldPosition;
        const myPos = this.node.worldPosition;
        const d = Vec3.distance(camPos, myPos);
        const h = this.objectHeight;
        const cullDist = viewDist + h * 4;
        const detailDist = (26 + h * 6) * lodBias;
        let next;
        if (d > cullDist)
            next = 2;
        else if (d > detailDist)
            next = 1;
        else
            next = 0;
        if (next === this._state)
            return;
        this._state = next;
        this._apply(next);
    }
    _apply(state) {
        if (state === 2) {
            this.node.active = false;
            return;
        }
        if (!this.node.active)
            this.node.active = true;
        // 简显：只保留前两个网格（主体），其余（装饰细节）隐藏
        for (let i = 0; i < this._renderers.length; i++) {
            const n = this._renderers[i];
            if (!n.isValid)
                continue;
            n.active = state === 0 ? true : i < 2;
        }
    }
    /** 立即强制刷新状态（镜头瞬移后调用） */
    forceRefresh() {
        this._state = -1;
        this._timer = 0;
    }
};
__decorate([
    property
], LodController.prototype, "objectHeight", void 0);
__decorate([
    property
], LodController.prototype, "isDetail", void 0);
LodController = __decorate([
    ccclass('LodController')
], LodController);
export { LodController };
