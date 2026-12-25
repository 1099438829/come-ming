/**
 * preview/gfx/WorldRenderer.ts
 * ---------------------------------------------------------------------------
 * 世界渲染总控：Canvas 生命周期、绘制顺序、拾取、相机手势、帧循环。
 * 绘制顺序（率土之滨式由远及近）：
 *   地形 → 地块网格 → 地面装饰 → 建筑与单位（按深度排序）→ 动效 → 战争迷雾 → 小地图 → 顶栏信息
 * ---------------------------------------------------------------------------
 */
import { Projection } from './Projection';
import { MapMenu, MenuItem } from './MapMenu';
import { MapLabels, PlateInput } from './MapLabels';
import { modelBook } from './ModelBook';
import { Palette, RGB } from './Palette';
import { DrawCtx } from './IsoDraw';
import { Terrain } from './Terrain';
import { BuildingArt, BuildingRenderer } from './Buildings';
import { UnitArt, UnitRenderer } from './Units';
import { EffectsRenderer } from './Effects';
import { FogOfWar, FogSource } from './Fog';
import { MiniMap, MiniDot, MiniRect } from './MiniMap';

export interface DecorArt { type: string; x: number; z: number; scale: number }
export interface FieldArt { x: number; z: number; w: number; d: number }
export interface GhostArt { slotId: string; x: number; z: number; w: number; d: number; ok: boolean }

export interface HitResult {
    kind: 'building' | 'unit' | 'slot' | 'ground' | 'menu';
    uid?: string;
    defId?: string;
    slotId?: string;
    /** 命中环形菜单项时的标识 */
    menuId?: string;
    x: number; z: number;
}

export interface SceneSnapshot {
    buildings: BuildingArt[];
    units: UnitArt[];
    decorations: DecorArt[];
    fields: FieldArt[];
    ghosts: GhostArt[];
    selectedSlot: string | null;
    hoverSlot: string | null;
    hoverUid: string | null;
    buildMode: boolean;
    wallRing: { x: number; z: number; r: number; kind: string; defId: string; hpRatio: number }[];
    braziers: { x: number; z: number }[];
    showNames: boolean;
}

export class WorldRenderer {
    public canvas: HTMLCanvasElement;
    public g: CanvasRenderingContext2D;
    public proj = new Projection();
    public pal = new Palette();
    public terrain!: Terrain;
    public buildings = new BuildingRenderer();
    public units = new UnitRenderer();
    public effects = new EffectsRenderer();
    public fog = new FogOfWar(96);
    public minimap = new MiniMap();

    public scene: SceneSnapshot = {
        buildings: [], units: [], decorations: [], fields: [], ghosts: [],
        selectedSlot: null, hoverSlot: null, hoverUid: null, buildMode: false,
        wallRing: [], braziers: [], showNames: false,
    };

    /** 环形操作菜单（率土之滨式），点建筑/人物/空地时弹出 */
    public menu = new MapMenu();
    /** 地图浮标牌（名称 / 等级 / 进度 / 耐久） */
    public labels = new MapLabels();
    /** 每帧由 GameView 提供的浮标牌数据 */
    public plates: PlateInput[] = [];
    /** 逐帧取最新浮标牌（等级、耐久、营造进度会变），由 GameView 注入 */
    public platesFn: (() => PlateInput[]) | null = null;
    /** 行军目的地标记 */
    public marchTarget: { x: number; z: number; fromX: number; fromZ: number; color: string } | null = null;
    /** 点中环形菜单某项 */
    public onMenuPick: ((item: MenuItem) => void) | null = null;
    /** 给定世界坐标返回该处的空地槽位 id（由 GameView 提供），使空地在普通模式下也能被点中 */
    public slotProbe: ((x: number, z: number) => string | null) | null = null;
    /** 点中地图上的对象，请求打开环形菜单；返回 true 表示已处理 */
    public onOpenMenu: ((h: HitResult, sx: number, sy: number) => boolean) | null = null;

    public onPick: ((h: HitResult) => void) | null = null;
    public onHover: ((h: HitResult | null) => void) | null = null;
    public onCamera: (() => void) | null = null;

    private _raf = 0;
    private _last = 0;
    private _time = 0;
    private _down = false;
    private _downX = 0;
    private _downY = 0;
    private _moved = 0;
    private _rotating = false;
    private _pinchDist = 0;
    private _pointers = new Map<number, { x: number; y: number }>();
    /** 可拾取对象的屏幕包围盒（每帧重建） */
    private _hits: { hit: HitResult; x: number; y: number; r: number }[] = [];
    /** 每帧回调（由 GameView 提供，用于驱动动画与状态） */
    public onFrame: ((dt: number, time: number) => void) | null = null;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('无法获取 2D 上下文');
        this.g = g;
        this._bindInput();
    }

    public attachTerrain(t: Terrain): void { this.terrain = t; }

    public start(): void {
        if (this._raf) return;
        this._last = performance.now();
        const loop = (now: number): void => {
            const dt = Math.min(64, now - this._last);
            this._last = now;
            this._time += dt;
            if (this.onFrame) this.onFrame(dt, this._time);
            this.effects.update(dt);
            this.render(this._time);
            this._raf = requestAnimationFrame(loop);
        };
        this._raf = requestAnimationFrame(loop);
    }

    public stop(): void {
        if (this._raf) cancelAnimationFrame(this._raf);
        this._raf = 0;
    }

    public resize(cssW: number, cssH: number, dpr: number): void {
        this.canvas.width = Math.max(1, Math.round(cssW * dpr));
        this.canvas.height = Math.max(1, Math.round(cssH * dpr));
        this.canvas.style.width = cssW + 'px';
        this.canvas.style.height = cssH + 'px';
        this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.proj.resize(cssW, cssH);
    }

    /* ---------------------------------------------------------- 主绘制 */

    public render(time: number): void {
        const d: DrawCtx = { g: this.g, proj: this.proj, pal: this.pal };
        const g = this.g;
        const W = this.proj.cam.w;
        const H = this.proj.cam.h;

        // 天空/背景
        const skyTop = this.pal.daylight > 0.5 ? '#b8a184' : '#141824';
        const skyBot = this.pal.daylight > 0.5 ? '#8a7458' : '#0a0c14';
        const grd = g.createLinearGradient(0, 0, 0, H);
        grd.addColorStop(0, skyTop);
        grd.addColorStop(1, skyBot);
        g.fillStyle = grd;
        g.fillRect(0, 0, W, H);

        // 地形
        if (this.terrain) this.terrain.draw(d, this.fog.exploredRatio);

        // 地块网格（营造模式）
        if (this.scene.buildMode && this.terrain) this.terrain.drawGrid(d, 0.26);

        // 农田
        if (this.terrain) {
            for (const f of this.scene.fields) this.terrain.drawField(d, f.x, f.z, f.w, f.d, this.pal, time);
        }

        // 装饰（地面物）
        for (const dec of this.scene.decorations) this._drawDecor(d, dec, time);

        // 可建地块虚影
        if (this.scene.buildMode) {
            for (const gh of this.scene.ghosts) {
                this.buildings.drawGhost(d, gh.x, gh.z, gh.w, gh.d, gh.ok, this.scene.hoverSlot === gh.slotId);
            }
        }

        // 深度排序：建筑 + 单位混排（按 models.json 的 cullDistance 剔除远处之物）
        this._hits.length = 0;
        const items: { depth: number; draw: () => void }[] = [];

        for (const b of this.scene.buildings) {
            if (this.modelsCulled(b.x, b.z)) continue;
            const p = this.proj.project(b.x, 0, b.z);
            const uid = (b as BuildingArt & { uid?: string; defId?: string; slotId?: string });
            items.push({
                depth: p[2] + Math.max(b.w, b.d) * 0.4,
                draw: () => {
                    this.buildings.draw(d, b, time);
                    this._hits.push({
                        hit: { kind: 'building', uid: uid.uid, defId: uid.defId, slotId: uid.slotId, x: b.x, z: b.z },
                        x: p[0], y: p[1] - b.h * this.proj.unit * 0.35, r: Math.max(10, Math.max(b.w, b.d) * this.proj.unit * 0.55),
                    });
                },
            });
        }
        const lod = this.proj.level();
        for (const u of this.scene.units) {
            const p = this.proj.project(u.x, 0, u.z);
            const h = u.mounted ? 2.2 : 1.7;
            items.push({
                depth: p[2],
                draw: () => {
                    this.units.draw(d, u, time, lod);
                    this._hits.push({
                        hit: { kind: 'unit', uid: u.uid, x: u.x, z: u.z },
                        x: p[0], y: p[1] - h * this.proj.unit * 0.5, r: Math.max(8, this.proj.unit * 0.8),
                    });
                },
            });
        }
        items.sort((a, b) => a.depth - b.depth);
        for (const it of items) it.draw();

        // 地图浮标牌（名称 / 等级 / 营造进度 / 耐久）。
        // 操作盘打开时，名牌主动让开其圆形范围与各棋子，并整体压暗，
        // 不再出现「灰瓦民居」「水坊」「马市货栈」压在圆环上的情形。
        this._drawPlates(g);

        // 动效
        this.effects.draw(d);

        // 夜间火把
        this._drawBrazierLight(d, time);

        // 战争迷雾
        this.fog.draw(g, this.proj, this.pal.daylight);

        // 小地图
        this._drawMiniMap();

        // 环形操作菜单置于最上层
        if (this.menu.isOpen) {
            this.menu.update(16);
            this.menu.draw(g, this.proj.cam.w, this.proj.cam.h);
        }

        // 夜间整体冷色叠加
        if (this.pal.daylight < 0.45) {
            g.fillStyle = `rgba(18,26,48,${(0.45 - this.pal.daylight) * 0.62})`;
            g.fillRect(0, 0, W, H);
        }
    }

    private _drawDecor(d: DrawCtx, dec: DecorArt, time: number): void {
        const { g, proj, pal } = d;
        const u = proj.unit * dec.scale;
        const c = proj.project(dec.x, 0, dec.z);
        const p = pal.p;
        switch (dec.type) {
            case 'rock': {
                g.fillStyle = pal.css([124, 116, 104], 1);
                g.beginPath();
                g.ellipse(c[0], c[1] - u * 0.4, u * 0.9, u * 0.62, 0, 0, Math.PI * 2);
                g.fill();
                g.fillStyle = pal.css([150, 142, 128], 1);
                g.beginPath();
                g.ellipse(c[0] - u * 0.2, c[1] - u * 0.56, u * 0.5, u * 0.34, 0, 0, Math.PI * 2);
                g.fill();
                break;
            }
            case 'deadtree': {
                g.strokeStyle = pal.css([92, 76, 60], 1);
                g.lineWidth = Math.max(1.4, u * 0.16);
                g.beginPath();
                g.moveTo(c[0], c[1]);
                g.lineTo(c[0] + u * 0.1, c[1] - u * 3.4);
                g.moveTo(c[0] + u * 0.06, c[1] - u * 2.2);
                g.lineTo(c[0] - u * 0.9, c[1] - u * 3.0);
                g.moveTo(c[0] + u * 0.08, c[1] - u * 1.6);
                g.lineTo(c[0] + u * 0.9, c[1] - u * 2.4);
                g.stroke();
                break;
            }
            case 'shrub': {
                g.fillStyle = pal.css(pal.seasonIndex === 3 ? [126, 122, 104] : [116, 116, 84], 1);
                for (let i = 0; i < 3; i++) {
                    g.beginPath();
                    g.arc(c[0] + (i - 1) * u * 0.44, c[1] - u * 0.34, u * 0.4, 0, Math.PI * 2);
                    g.fill();
                }
                break;
            }
            case 'grave': {
                g.fillStyle = pal.css([128, 118, 104], 1);
                g.beginPath();
                g.ellipse(c[0], c[1] - u * 0.3, u * 0.9, u * 0.5, 0, Math.PI, Math.PI * 2);
                g.fill();
                g.strokeStyle = pal.css([104, 96, 86], 1);
                g.lineWidth = Math.max(1, u * 0.12);
                g.beginPath();
                g.moveTo(c[0], c[1] - u * 0.5);
                g.lineTo(c[0], c[1] - u * 1.3);
                g.stroke();
                break;
            }
            case 'boundary_stele': {
                g.fillStyle = pal.css([136, 128, 118], 1);
                g.fillRect(c[0] - u * 0.3, c[1] - u * 1.7, u * 0.6, u * 1.7);
                g.fillStyle = pal.css([96, 90, 82], 1);
                g.fillRect(c[0] - u * 0.22, c[1] - u * 1.5, u * 0.44, u * 0.3);
                break;
            }
            case 'woodpile': {
                g.fillStyle = pal.css(p.timber, 1);
                for (let i = 0; i < 3; i++) g.fillRect(c[0] - u * 1.1, c[1] - u * 0.3 - i * u * 0.3, u * 2.2, u * 0.26);
                g.fillStyle = pal.css(p.timberLight, 1);
                g.beginPath(); g.arc(c[0] - u * 1.1, c[1] - u * 0.75, u * 0.26, 0, Math.PI * 2); g.fill();
                break;
            }
            case 'cart': {
                g.fillStyle = pal.css(p.timber, 1);
                g.fillRect(c[0] - u * 1.2, c[1] - u * 1.1, u * 2.4, u * 0.5);
                g.strokeStyle = pal.css(p.timberLight, 1);
                g.lineWidth = Math.max(1.2, u * 0.16);
                g.beginPath();
                g.moveTo(c[0] - u * 0.7, c[1] - u * 0.6); g.lineTo(c[0] - u * 0.7, c[1]);
                g.moveTo(c[0] + u * 0.7, c[1] - u * 0.6); g.lineTo(c[0] + u * 0.7, c[1]);
                g.stroke();
                break;
            }
            case 'flag': {
                g.strokeStyle = pal.css(p.timber, 1);
                g.lineWidth = Math.max(1.2, u * 0.12);
                g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0], c[1] - u * 4.6); g.stroke();
                const w = Math.sin(time * 0.004 + dec.x) * u * 0.16;
                g.fillStyle = pal.css(p.banner, 1);
                g.beginPath();
                g.moveTo(c[0], c[1] - u * 4.6);
                g.lineTo(c[0] + u * 1.5, c[1] - u * 4.4 + w);
                g.lineTo(c[0] + u * 1.5, c[1] - u * 3.3 + w);
                g.lineTo(c[0], c[1] - u * 3.4);
                g.closePath(); g.fill();
                break;
            }
            case 'brazier': {
                g.fillStyle = pal.css([86, 74, 62], 1);
                g.fillRect(c[0] - u * 0.4, c[1] - u * 0.7, u * 0.8, u * 0.7);
                const fl = 0.6 + 0.4 * Math.sin(time * 0.011 + dec.x * 3);
                const grd = g.createRadialGradient(c[0], c[1] - u * 0.9, 0, c[0], c[1] - u * 0.9, u * 1.5);
                grd.addColorStop(0, `rgba(255,176,84,${0.7 * fl})`);
                grd.addColorStop(1, 'rgba(255,120,40,0)');
                g.fillStyle = grd;
                g.beginPath(); g.arc(c[0], c[1] - u * 0.9, u * 1.5, 0, Math.PI * 2); g.fill();
                break;
            }
            default: break;
        }
    }

    /**
     * 绘制地图浮标牌。
     *
     * 此前这里是一段就地画字的简陋实现：矩形加一行文字，既无等级与耐久条，
     * 也不做避让，故「水坊」压着「水井」、「马市货栈」压着操作盘。
     * 真正的名牌系统 MapLabels 一直写好了却从未被调用，现接上。
     */
    private _drawPlates(g: CanvasRenderingContext2D): void {
        if (!this.labels.enabled) return;
        const menuOpen = this.menu.isOpen;
        if (!menuOpen && !this.scene.showNames && this.proj.level() !== 0) return;
        const plates = this.platesFn ? this.platesFn() : this.plates;
        if (!plates || !plates.length) return;
        const occ = menuOpen ? this.menu.occlusion() : null;
        this.labels.draw(g, this.proj, plates, {
            blockCircle: occ ? occ.circle : undefined,
            block: occ ? occ.rects : undefined,
            alpha: menuOpen ? 1 : 1,
        });
    }

    private _drawBrazierLight(d: DrawCtx, time: number): void {
        if (this.pal.daylight > 0.7) return;
        const { g, proj } = d;
        for (const b of this.scene.braziers) {
            const c = proj.project(b.x, 1.2, b.z);
            const u = proj.unit;
            const fl = 0.6 + 0.4 * Math.sin(time * 0.01 + b.x * 2);
            const grd = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], u * 4.5);
            grd.addColorStop(0, `rgba(255,178,90,${0.24 * fl * (1 - this.pal.daylight)})`);
            grd.addColorStop(1, 'rgba(255,140,60,0)');
            g.fillStyle = grd;
            g.beginPath(); g.arc(c[0], c[1], u * 4.5, 0, Math.PI * 2); g.fill();
        }
    }

    private _drawMiniMap(): void {
        if (!this.terrain) return;
        const rects: MiniRect[] = [];
        for (const b of this.scene.buildings) {
            if (this.modelsCulled(b.x, b.z)) continue;
            rects.push({ x: b.x, z: b.z, w: b.w, d: b.d, color: '#c8a165' });
        }
        for (const w of this.scene.wallRing) {
            rects.push({ x: w.x, z: w.z, w: 1.6, d: 1.6, color: w.hpRatio > 0.4 ? '#8a6f45' : '#a04a34' });
        }
        const dots: MiniDot[] = this.scene.units.map((u) => ({
            x: u.x, z: u.z,
            color: u.side === 'enemy' ? '#e07a5f' : u.side === 'ally' ? '#f0dfae' : '#9fb0c0',
            r: u.side === 'enemy' ? 2.2 : 1.5,
        }));
        this.minimap.draw(
            this.g, this.proj,
            (x, z) => this.terrain.colorAt(x, z, this.pal),
            rects, dots,
            (x, z) => this.fog.visibilityAt(x, z),
        );
    }

    /* ---------------------------------------------------------- 拾取 */

    public pick(sx: number, sy: number): HitResult | null {
        // 环形菜单优先
        if (this.menu.isOpen) {
            const it = this.menu.hitTest(sx, sy);
            if (it) return { kind: 'menu', x: sx, z: sy, menuId: it.id } as HitResult;
        }
        // 小地图优先
        const mini = this.minimap.hitTest(sx, sy, this.proj.cam.w, this.proj.cam.h);
        if (mini) return { kind: 'ground', x: mini[0], z: mini[1] };
        // 单位优先于建筑（更小的目标）
        let best: { hit: HitResult; d: number } | null = null;
        for (const h of this._hits) {
            const d = Math.hypot(h.x - sx, h.y - sy);
            if (d <= h.r) {
                const score = d + (h.hit.kind === 'unit' ? 0 : 4);
                if (!best || score < best.d) best = { hit: h.hit, d: score };
            }
        }
        if (best) return best.hit;
        const w = this.proj.unproject(sx, sy);
        // 空地槽位优先于「地面」：点在地块范围内即视为点中该地块，可直接营造
        if (this.slotProbe) {
            const sid = this.slotProbe(w[0], w[1]);
            if (sid) return { kind: 'slot', slotId: sid, x: w[0], z: w[1] };
        }
        return { kind: 'ground', x: w[0], z: w[1] };
    }

    /* ---------------------------------------------------------- 输入 */

    private _bindInput(): void {
        const cv = this.canvas;
        cv.style.touchAction = 'none';
        const pos = (e: PointerEvent): { x: number; y: number } => {
            const r = cv.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        };

        cv.addEventListener('pointerdown', (e: PointerEvent) => {
            const p = pos(e);
            this._pointers.set(e.pointerId, p);
            if (this._pointers.size === 1) {
                this._down = true;
                this._downX = p.x; this._downY = p.y; this._moved = 0;
                this._rotating = e.button === 2 || e.shiftKey;
            } else if (this._pointers.size === 2) {
                const [a, b] = [...this._pointers.values()];
                this._pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
                this._down = false;
            }
            cv.setPointerCapture(e.pointerId);
        });

        cv.addEventListener('pointermove', (e: PointerEvent) => {
            const p = pos(e);
            const prev = this._pointers.get(e.pointerId);
            if (!prev) {
                const h = this.pick(p.x, p.y);
                if (this.onHover) this.onHover(h);
                return;
            }
            const dx = p.x - prev.x;
            const dy = p.y - prev.y;
            this._pointers.set(e.pointerId, p);

            if (this._pointers.size === 2) {
                const [a, b] = [...this._pointers.values()];
                const dist = Math.hypot(a.x - b.x, a.y - b.y);
                if (this._pinchDist > 0) this.proj.zoomBy(dist / this._pinchDist);
                this._pinchDist = dist;
                if (this.onCamera) this.onCamera();
                return;
            }
            if (this._down) {
                this._moved += Math.abs(dx) + Math.abs(dy);
                if (this._moved > 6) {
                    if (this._rotating) this.proj.rotateBy(-dx * 0.006);
                    else this.proj.panByPixels(dx, dy);
                    if (this.onCamera) this.onCamera();
                }
            }
        });

        const up = (e: PointerEvent): void => {
            const p = pos(e);
            this._pointers.delete(e.pointerId);
            if (this._pointers.size < 2) this._pinchDist = 0;
            if (this._down && this._moved <= 6) this._tap(p.x, p.y);
            if (this._pointers.size === 0) this._down = false;
        };
        cv.addEventListener('pointerup', up);
        cv.addEventListener('pointercancel', up);
        cv.addEventListener('contextmenu', (e) => e.preventDefault());
        cv.addEventListener('wheel', (e: WheelEvent) => {
            e.preventDefault();
            this.proj.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12);
            if (this.onCamera) this.onCamera();
        }, { passive: false });
        // 双击复位
        let lastTap = 0;
        cv.addEventListener('pointerup', () => {
            const now = Date.now();
            if (now - lastTap < 300) {
                this.proj.cam.tx = 0; this.proj.cam.tz = 0;
                this.proj.cam.yaw = 0; this.proj.cam.scale = Math.max(16, Math.min(26, this.proj.cam.scale));
            }
            lastTap = now;
        });
    }

    /** 一次轻点：依次判定环形菜单 → 小地图 → 地图对象 */
    private _tap(sx: number, sy: number): void {
        // 1) 环形菜单打开时：点中棋子执行；点中央牌或空白则收起
        if (this.menu.isOpen) {
            const it = this.menu.hitTest(sx, sy);
            if (it) {
                this.menu.close();
                if (this.onMenuPick) this.onMenuPick(it);
                return;
            }
            if (this.menu.hitCenter(sx, sy)) { this.menu.close(); return; }
            const insideRing = Math.hypot(sx - this.menu.anchorX, sy - this.menu.anchorY) <= this.menu.radius + this.menu.itemR + 6;
            if (insideRing) return;                 // 环内空白不动作，避免误关
            this.menu.close();                      // 环外轻点收起，同时继续按地图处理
        }
        // 2) 小地图跳转视角
        const mini = this.minimap.hitTest(sx, sy, this.proj.cam.w, this.proj.cam.h);
        if (mini) { this.proj.cam.tx = mini[0]; this.proj.cam.tz = mini[1]; if (this.onCamera) this.onCamera(); return; }
        // 3) 地图对象：优先交给「打开环形菜单」的处理器
        const hit = this.pick(sx, sy);
        if (!hit) return;
        if (this.onOpenMenu && this.onOpenMenu(hit, sx, sy)) return;
        if (this.onPick) this.onPick(hit);
    }

    /** 按 models.json 的 cullDistance 判定远处之物是否剔除（与工程侧 LODGroup 同参） */
    public modelsCulled(x: number, z: number): boolean { return modelBook.culled(this.proj, x, z); }

    public setFogSources(s: FogSource[]): void { this.fog.setSources(s); }
}
