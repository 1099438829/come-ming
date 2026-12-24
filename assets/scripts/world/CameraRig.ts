/**
 * world/CameraRig.ts
 * ---------------------------------------------------------------------------
 * 竖屏斜俯视角相机控制器。
 * - 单指拖动：平移；水平拖动亦可轻微旋转（可开关）；
 * - 双指捏合：缩放；鼠标滚轮（H5）：缩放；
 * - 双击 / 双指轻点：复位；
 * - 全部范围受 balance.json 的 camera 配置限制。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, Camera, Vec3, Vec2, input, Input, EventTouch, EventMouse, geometry } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { TerrainBuilder } from './TerrainBuilder';

const { ccclass, property } = _decorator;

@ccclass('CameraRig')
export class CameraRig extends Component {
    @property public rotateEnabled = true;

    private _ctx = GameContext.I;
    private _yaw = 0;
    private _pitch = 50;
    private _dist = 22;
    private _target = new Vec3(0, 0, 0);
    private _cam: Camera | null = null;

    private _touches = new Map<number, Vec2>();
    private _lastPinch = 0;
    private _dragMode: 'none' | 'pan' | 'rotate' | 'pinch' = 'none';
    private _dragStart = new Vec2();
    private _lastTapTime = 0;
    private _anim: { from: Vec3; to: Vec3; t: number; dur: number } | null = null;

    public setup(cam: Camera): void {
        this._cam = cam;
        const c = this._ctx.cfg.balance.camera;
        this._yaw = c.yawDeg;
        this._pitch = c.pitchDeg;
        this._dist = c.defaultDist;
        this._target.set(0, 0, 0);
        this.apply();
    }

    onEnable(): void {
        input.on(Input.EventType.TOUCH_START, this._onTouchStart, this);
        input.on(Input.EventType.TOUCH_MOVE, this._onTouchMove, this);
        input.on(Input.EventType.TOUCH_END, this._onTouchEnd, this);
        input.on(Input.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
        input.on(Input.EventType.MOUSE_WHEEL, this._onWheel, this);
    }

    onDisable(): void {
        input.off(Input.EventType.TOUCH_START, this._onTouchStart, this);
        input.off(Input.EventType.TOUCH_MOVE, this._onTouchMove, this);
        input.off(Input.EventType.TOUCH_END, this._onTouchEnd, this);
        input.off(Input.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
        input.off(Input.EventType.MOUSE_WHEEL, this._onWheel, this);
    }

    /* ------------------------------------------------------------ 输入 */

    private _onTouchStart(e: EventTouch): void {
        const p = e.getLocation();
        const id = touchId(e);
        this._touches.set(id, new Vec2(p.x, p.y));
        if (this._touches.size === 1) {
            this._dragMode = 'pan';
            this._dragStart.set(p.x, p.y);
            // 双击检测
            const now = Date.now();
            if (now - this._lastTapTime < 280) {
                this.resetView();
                this._lastTapTime = 0;
            } else this._lastTapTime = now;
        } else if (this._touches.size === 2) {
            this._dragMode = 'pinch';
            this._lastPinch = this._pinchDistance();
        }
    }

    private _onTouchMove(e: EventTouch): void {
        const c = this._ctx.cfg.balance.camera;
        const p = e.getLocation();
        const id = touchId(e);
        if (!this._touches.has(id)) return;
        this._touches.set(id, new Vec2(p.x, p.y));
        const d = e.getDelta();

        if (this._dragMode === 'pinch' && this._touches.size >= 2) {
            const dist = this._pinchDistance();
            if (this._lastPinch > 0) {
                const delta = (this._lastPinch - dist) * c.zoomSpeed * 60;
                this.zoom(delta);
            }
            this._lastPinch = dist;
            return;
        }
        if (this._touches.size !== 1) return;

        // 水平拖动幅度大于垂直 → 轻微旋转；否则平移
        const settings = this._ctx.settings;
        const canRotate = this.rotateEnabled && (!settings || settings.cameraRotate);
        if (canRotate && Math.abs(d.x) > Math.abs(d.y) * 1.8 && Math.abs(d.x) > 3) {
            this._dragMode = 'rotate';
            this.rotate(-d.x * c.rotateSpeed * 0.4);
        } else {
            this._dragMode = 'pan';
            this.pan(d.x, d.y);
        }
    }

    private _onTouchEnd(e: EventTouch): void {
        this._touches.delete(touchId(e));
        if (this._touches.size === 0) this._dragMode = 'none';
        else if (this._touches.size === 1) this._dragMode = 'pan';
        if (this._dragMode !== 'pinch') this._lastPinch = 0;
    }

    private _onWheel(e: EventMouse): void {
        const c = this._ctx.cfg.balance.camera;
        this.zoom(e.getScrollY() * c.zoomSpeed * 40);
    }

    private _pinchDistance(): number {
        const arr: Vec2[] = [];
        this._touches.forEach((v) => arr.push(v));
        if (arr.length < 2) return 0;
        const dx = arr[0].x - arr[1].x;
        const dy = arr[0].y - arr[1].y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /* -------------------------------------------------------- 变换操作 */

    /** 屏幕位移 → 世界平移（沿相机右向与前向投影） */
    public pan(dx: number, dy: number): void {
        const c = this._ctx.cfg.balance.camera;
        const scale = this._dist * c.panSpeed * 0.1;
        const yawRad = (this._yaw * Math.PI) / 180;
        // 相机右向量
        const rx = Math.cos(yawRad), rz = -Math.sin(yawRad);
        // 相机前向量（地面投影）
        const fx = Math.sin(yawRad), fz = Math.cos(yawRad);
        this._target.x += (-dx * rx - dy * fx) * scale;
        this._target.z += (-dx * rz - dy * fz) * scale;
        this._clampTarget();
        this.apply();
    }

    /** 轻微旋转（受限） */
    public rotate(deltaDeg: number): void {
        const c = this._ctx.cfg.balance.camera;
        this._yaw = clamp(this._yaw + deltaDeg, c.minYawDeg, c.maxYawDeg);
        this.apply();
    }

    /** 缩放（受限） */
    public zoom(delta: number): void {
        const c = this._ctx.cfg.balance.camera;
        this._dist = clamp(this._dist + delta, c.minDist, c.maxDist);
        this.apply();
    }

    public setPitch(deg: number): void {
        const c = this._ctx.cfg.balance.camera;
        this._pitch = clamp(deg, c.pitchRange[0], c.pitchRange[1]);
        this.apply();
    }

    /** 复位视角 */
    public resetView(): void {
        const c = this._ctx.cfg.balance.camera;
        this._yaw = c.yawDeg;
        this._pitch = c.pitchDeg;
        this._dist = c.defaultDist;
        this._target.set(0, 0, 0);
        this.apply();
        this._ctx.bus.emit(GameEvents.CAMERA_MOVED);
    }

    /** 平滑移动到某点 */
    public focusOn(pos: Vec3, dur = 0.5): void {
        this._anim = { from: this._target.clone(), to: new Vec3(pos.x, 0, pos.z), t: 0, dur };
    }

    private _clampTarget(): void {
        const c = this._ctx.cfg.balance.camera;
        this._target.x = clamp(this._target.x, -c.panBounds, c.panBounds);
        this._target.z = clamp(this._target.z, -c.panBounds, c.panBounds);
        this._target.y = 0;
    }

    /** 应用到位（斜俯视：绕目标点球面定位） */
    public apply(): void {
        const cam = this._cam;
        if (!cam || !cam.isValid) return;
        const pitchRad = (this._pitch * Math.PI) / 180;
        const yawRad = (this._yaw * Math.PI) / 180;
        const horiz = Math.cos(pitchRad) * this._dist;
        const x = this._target.x + Math.sin(yawRad) * horiz;
        const z = this._target.z + Math.cos(yawRad) * horiz;
        const y = this._target.y + Math.sin(pitchRad) * this._dist;
        cam.node.setWorldPosition(x, y, z);
        cam.node.lookAt(new Vec3(this._target.x, this._target.y, this._target.z));
        this._ctx.bus.emit(GameEvents.CAMERA_MOVED);
    }

    update(dt: number): void {
        if (this._anim) {
            this._anim.t += dt;
            const k = Math.min(1, this._anim.t / this._anim.dur);
            const e = k * k * (3 - 2 * k);
            this._target.set(
                this._anim.from.x + (this._anim.to.x - this._anim.from.x) * e,
                0,
                this._anim.from.z + (this._anim.to.z - this._anim.from.z) * e,
            );
            this.apply();
            if (k >= 1) this._anim = null;
        }
    }

    /* ------------------------------------------------------------ 拾取 */

    /** 屏幕坐标 → 世界坐标（与地面求交） */
    public screenToWorld(sx: number, sy: number): Vec3 | null {
        const cam = this._cam;
        if (!cam) return null;
        const ray = new geometry.Ray();
        cam.screenPointToRay(sx, sy, ray);
        return TerrainBuilder.raycastGround(ray.o, ray.d);
    }

    public get target(): Vec3 { return this._target; }
    public get distance(): number { return this._dist; }
    public get yaw(): number { return this._yaw; }
    public get pitch(): number { return this._pitch; }
}

function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : (v > hi ? hi : v); }

/** 触点 id（引擎类型声明为 number|null） */
function touchId(e: EventTouch): number { const id = e.getID(); return id === null || id === undefined ? 0 : id; }
