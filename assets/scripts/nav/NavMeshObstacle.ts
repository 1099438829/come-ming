/**
 * nav/NavMeshObstacle.ts
 * ---------------------------------------------------------------------------
 * 导航障碍组件：挂在需要阻挡寻路的节点上（建筑、寨墙、杂物），
 * onEnable 时注册到 NavMeshService，onDisable 时注销并触发网格重建。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, Vec3 } from 'cc';
import { GameContext } from '../core/GameContext';

const { ccclass, property } = _decorator;

@ccclass('NavMeshObstacle')
export class NavMeshObstacle extends Component {
    @property public sizeX = 3;
    @property public sizeZ = 3;
    @property public offsetX = 0;
    @property public offsetZ = 0;
    @property public obstacleId = '';
    @property public blockNav = true;

    private _ctx = GameContext.I;

    onEnable(): void { this._register(true); }
    onDisable(): void { this._register(false); }

    private _register(enabled: boolean): void {
        const nav = this._ctx.systems ? this._ctx.systems.nav : null;
        if (!nav || !this.blockNav) return;
        const id = this.obstacleId || `obs_${this.node.uuid}`;
        if (!enabled) { nav.removeObstacle(id); return; }
        const p = this.node.worldPosition;
        nav.setObstacle(id, p.x + this.offsetX, p.z + this.offsetZ, this.sizeX, this.sizeZ, true);
    }

    /** 位置变化后手动刷新 */
    public refresh(): void {
        this._register(false);
        this._register(true);
    }

    /** 以世界坐标直接设置 */
    public setBox(center: Vec3, sizeX: number, sizeZ: number, id?: string): void {
        this.sizeX = sizeX;
        this.sizeZ = sizeZ;
        if (id) this.obstacleId = id;
        const nav = this._ctx.systems ? this._ctx.systems.nav : null;
        if (!nav) return;
        nav.setObstacle(this.obstacleId || `obs_${this.node.uuid}`, center.x, center.z, sizeX, sizeZ, true);
    }
}
