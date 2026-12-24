var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
/**
 * nav/NavMeshObstacle.ts
 * ---------------------------------------------------------------------------
 * 导航障碍组件：挂在需要阻挡寻路的节点上（建筑、寨墙、杂物），
 * onEnable 时注册到 NavMeshService，onDisable 时注销并触发网格重建。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component } from 'cc';
import { GameContext } from '../core/GameContext';
const { ccclass, property } = _decorator;
let NavMeshObstacle = class NavMeshObstacle extends Component {
    constructor() {
        super(...arguments);
        this.sizeX = 3;
        this.sizeZ = 3;
        this.offsetX = 0;
        this.offsetZ = 0;
        this.obstacleId = '';
        this.blockNav = true;
        this._ctx = GameContext.I;
    }
    onEnable() { this._register(true); }
    onDisable() { this._register(false); }
    _register(enabled) {
        const nav = this._ctx.systems ? this._ctx.systems.nav : null;
        if (!nav || !this.blockNav)
            return;
        const id = this.obstacleId || `obs_${this.node.uuid}`;
        if (!enabled) {
            nav.removeObstacle(id);
            return;
        }
        const p = this.node.worldPosition;
        nav.setObstacle(id, p.x + this.offsetX, p.z + this.offsetZ, this.sizeX, this.sizeZ, true);
    }
    /** 位置变化后手动刷新 */
    refresh() {
        this._register(false);
        this._register(true);
    }
    /** 以世界坐标直接设置 */
    setBox(center, sizeX, sizeZ, id) {
        this.sizeX = sizeX;
        this.sizeZ = sizeZ;
        if (id)
            this.obstacleId = id;
        const nav = this._ctx.systems ? this._ctx.systems.nav : null;
        if (!nav)
            return;
        nav.setObstacle(this.obstacleId || `obs_${this.node.uuid}`, center.x, center.z, sizeX, sizeZ, true);
    }
};
__decorate([
    property
], NavMeshObstacle.prototype, "sizeX", void 0);
__decorate([
    property
], NavMeshObstacle.prototype, "sizeZ", void 0);
__decorate([
    property
], NavMeshObstacle.prototype, "offsetX", void 0);
__decorate([
    property
], NavMeshObstacle.prototype, "offsetZ", void 0);
__decorate([
    property
], NavMeshObstacle.prototype, "obstacleId", void 0);
__decorate([
    property
], NavMeshObstacle.prototype, "blockNav", void 0);
NavMeshObstacle = __decorate([
    ccclass('NavMeshObstacle')
], NavMeshObstacle);
export { NavMeshObstacle };
