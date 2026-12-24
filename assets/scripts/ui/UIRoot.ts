/**
 * ui/UIRoot.ts
 * ---------------------------------------------------------------------------
 * 界面总控：挂载画布下的各层（HUD / 面板 / 弹窗 / 提示 / 战斗浮字），
 * 负责面板注册与互斥、事件弹窗调度、世界坐标 → UI 坐标的浮字投影。
 * 竖屏 750×1334，H5 与微信小游戏优先。
 * ---------------------------------------------------------------------------
 */
import { Camera, Color, Label, Node, UITransform, Vec3, view, ResolutionPolicy, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UITheme } from './UITheme';
import { box, label, Layers_UI_2D, panel } from './UIFactory';
import { UIPanel, makeMask } from './UIPanel';
import { ToastLayer } from './ToastLayer';
import { HUDPanel } from './HUDPanel';
import { BuildPanel } from './BuildPanel';
import { TechPanel } from './TechPanel';
import { PopulationPanel } from './PopulationPanel';
import { MilitaryPanel } from './MilitaryPanel';
import { NpcPanel } from './NpcPanel';
import { SquadPanel } from './SquadPanel';
import { LogPanel } from './LogPanel';
import { SettingsPanel } from './SettingsPanel';
import { SavePanel } from './SavePanel';
import { MainMenuPanel } from './MainMenuPanel';
import { BattleHUD } from './BattleHUD';
import { EventDialog } from './EventDialog';
import { DialogueDialog } from './DialogueDialog';
import { EndingPanel } from './EndingPanel';
import { GameOverPanel } from './GameOverPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { LoadingPanel } from './LoadingPanel';

export type PanelName =
    | 'build' | 'tech' | 'population' | 'military' | 'npc' | 'squad'
    | 'log' | 'settings' | 'save' | 'mainmenu' | 'ending' | 'gameover';

interface FloatTextItem { node: Node; worldPos: Vec3; life: number; dy: number; }

export class UIRoot {
    private _ctx = GameContext.I;
    public canvas: Node;

    private _hudLayer!: Node;
    private _panelLayer!: Node;
    private _dialogLayer!: Node;
    private _floatLayer!: Node;
    private _toastLayer!: ToastLayer;
    private _loading!: LoadingPanel;
    private _confirm!: ConfirmDialog;
    private _mask: Node | null = null;

    private _hud!: HUDPanel;
    private _battleHUD!: BattleHUD;
    private _panels = new Map<string, UIPanel>();
    private _eventDialog!: EventDialog;
    private _dialogueDialog!: DialogueDialog;
    private _endingPanel!: EndingPanel;
    private _gameOverPanel!: GameOverPanel;
    private _mainMenu!: MainMenuPanel;

    private _floats: FloatTextItem[] = [];
    private _width = UITheme.designW;
    private _height = UITheme.designH;

    constructor(canvas: Node) {
        this.canvas = canvas;
    }

    /* -------------------------------------------------------- 初始化 */

    public init(): void {
        const ctx = this._ctx;
        this._setupResolution();

        this._hudLayer = this._makeLayer('HUDLayer', UITheme.zHUD);
        this._floatLayer = this._makeLayer('FloatLayer', UITheme.zHUD + 2);
        this._panelLayer = this._makeLayer('PanelLayer', UITheme.zPanel);
        this._dialogLayer = this._makeLayer('DialogLayer', UITheme.zDialog);
        const toastRoot = this._makeLayer('ToastRoot', UITheme.zToast);
        const loadingRoot = this._makeLayer('LoadingRoot', UITheme.zLoading);

        this._toastLayer = new ToastLayer(toastRoot, this._width, this._height);
        this._confirm = new ConfirmDialog(this._dialogLayer, this._width, this._height);
        this._loading = new LoadingPanel(loadingRoot, this._width, this._height);

        this._hud = new HUDPanel(this._hudLayer, this._width, this._height);
        this._battleHUD = new BattleHUD(this._hudLayer, this._width, this._height);
        this._eventDialog = new EventDialog(this._dialogLayer, this._width, this._height);
        this._dialogueDialog = new DialogueDialog(this._dialogLayer, this._width, this._height);
        this._endingPanel = new EndingPanel(this._dialogLayer, this._width, this._height);
        this._gameOverPanel = new GameOverPanel(this._dialogLayer, this._width, this._height);
        this._mainMenu = new MainMenuPanel(this._dialogLayer, this._width, this._height);

        this._registerPanels();
        this._bindEvents();

        this.showLoading(ctx.t('ui', 'loading') || '正在进入崇祯元年……');
    }

    private _setupResolution(): void {
        view.setDesignResolutionSize(this._width, this._height, ResolutionPolicy.FIXED_WIDTH);
        const size = view.getVisibleSize();
        this._height = Math.max(1100, Math.round(size.height));
    }

    private _makeLayer(name: string, z: number): Node {
        const n = box(name, this._width, this._height);
        n.layer = Layers_UI_2D();
        n.parent = this.canvas;
        const tr = n.getComponent(UITransform) as UITransform;
        tr.setAnchorPoint(0.5, 0.5);
        n.setPosition(0, 0, 0);
        n.setSiblingIndex(z);
        return n;
    }

    private _registerPanels(): void {
        const w = this._width - 40;
        const h = Math.round(this._height * 0.74);
        const list: UIPanel[] = [
            new BuildPanel(w, h),
            new TechPanel(w, h),
            new PopulationPanel(w, h),
            new MilitaryPanel(w, h),
            new NpcPanel(w, h),
            new SquadPanel(w, h),
            new LogPanel(w, h),
            new SettingsPanel(w, h),
            new SavePanel(w, h),
        ];
        for (const p of list) {
            p.node.parent = this._panelLayer;
            p.node.setPosition(0, -20, 0);
            p.node.active = false;
            this._panels.set(p.name, p);
        }
    }

    private _bindEvents(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.TOAST, this._onToast, this);
        bus.on(GameEvents.EVENT_TRIGGERED, this._onEventTriggered, this);
        bus.on(GameEvents.DIALOGUE_NODE, this._onDialogueNode, this);
        bus.on(GameEvents.DIALOGUE_END, this._onDialogueEnd, this);
        bus.on(GameEvents.ENDING_REACHED, this._onEnding, this);
        bus.on(GameEvents.GAME_OVER, this._onGameOver, this);
        bus.on(GameEvents.BATTLE_START, this._onBattleStart, this);
        bus.on(GameEvents.BATTLE_END, this._onBattleEnd, this);
        bus.on(GameEvents.BATTLE_WARNING, this._onBattleWarning, this);
        bus.on(GameEvents.BUILD_DAMAGED, this._onBuildDamaged, this);
        bus.on(GameEvents.UI_REFRESH, this.refreshAll, this);
        bus.on('input_any', this._onAnyInput, this);
    }

    /* -------------------------------------------------------- 每帧 */

    public update(dt: number): void {
        this._toastLayer.update(dt);
        this._hud.update(dt);
        this._battleHUD.update(dt);
        this._loading.update(dt);
        this._updateFloats(dt);
        this._refreshWarningBar();
    }

    /* -------------------------------------------------------- 面板 */

    public openPanel(name: PanelName | string): void {
        this._ctx.systems.audio.playSfx('click');
        this._panels.forEach((p) => { if (p.visible) p.hide(); });
        const p = this._panels.get(name);
        if (!p) return;
        this._showMask(true);
        p.show();
    }

    public closePanel(name?: string): void {
        if (name) {
            const p = this._panels.get(name);
            if (p) p.hide();
        } else {
            this._panels.forEach((p) => { if (p.visible) p.hide(); });
        }
        if (!this.anyPanelOpen()) this._showMask(false);
    }

    public togglePanel(name: string): void {
        const p = this._panels.get(name);
        if (!p) return;
        if (p.visible) this.closePanel(name);
        else this.openPanel(name);
    }

    public anyPanelOpen(): boolean {
        let open = false;
        this._panels.forEach((p) => { if (p.visible) open = true; });
        return open;
    }

    public get modalOpen(): boolean {
        return this.anyPanelOpen() || this._eventDialog.visible || this._dialogueDialog.visible
            || this._endingPanel.visible || this._gameOverPanel.visible || this._mainMenu.visible
            || this._confirm.visible;
    }

    private _showMask(on: boolean): void {
        if (on) {
            if (this._mask && isValid(this._mask)) return;
            const m = makeMask(this._width, this._height, 170);
            m.parent = this._panelLayer;
            m.setSiblingIndex(0);
            m.setPosition(0, 0, 0);
            this._mask = m;
        } else if (this._mask && isValid(this._mask)) {
            this._mask.destroy();
            this._mask = null;
        }
    }

    /* -------------------------------------------------------- HUD */

    public get hud(): HUDPanel { return this._hud; }
    public get battleHUD(): BattleHUD { return this._battleHUD; }
    public get toasts(): ToastLayer { return this._toastLayer; }

    public refreshAll(): void {
        if (!this._ctx.state) return;
        this._hud.refresh();
        this._battleHUD.refresh();
        this._panels.forEach((p) => { if (p.visible) p.refresh(); });
    }

    public setHudVisible(v: boolean): void {
        this._hudLayer.active = v;
    }

    /* -------------------------------------------------------- 提示 */

    public toast(text: string, kind = 'info'): void {
        this._toastLayer.push(text, kind);
    }

    public confirm(title: string, text: string, onOk: () => void, onCancel?: () => void): void {
        this._confirm.show(title, text, onOk, onCancel);
    }

    public showLoading(text: string): void { this._loading.show(text); }
    public setLoadingProgress(p: number, text?: string): void { this._loading.setProgress(p, text); }
    public hideLoading(): void { this._loading.hide(); }

    public showMainMenu(): void { this._mainMenu.show(); }
    public hideMainMenu(): void { this._mainMenu.hide(); }
    public get mainMenuVisible(): boolean { return this._mainMenu.visible; }

    /* -------------------------------------------------------- 浮字 */

    /** 世界坐标处的飘字 */
    public floatText(worldPos: Vec3, text: string, color: Color): void {
        if (this._floats.length > 18) {
            const old = this._floats.shift();
            if (old && old.node.isValid) old.node.destroy();
        }
        const l = label(this._floatLayer, text, UITheme.fontSmall, color, { align: 'center' });
        l.node.layer = Layers_UI_2D();
        this._floats.push({ node: l.node, worldPos: worldPos.clone(), life: 1.1, dy: 0 });
    }

    private _updateFloats(dt: number): void {
        const cam: Camera | null = this._ctx.systems.world ? this._ctx.systems.world.mainCamera : null;
        const out = new Vec3();
        for (let i = this._floats.length - 1; i >= 0; i--) {
            const f = this._floats[i];
            f.life -= dt;
            f.dy += dt * 42;
            if (f.life <= 0 || !isValid(f.node)) {
                if (isValid(f.node)) f.node.destroy();
                this._floats.splice(i, 1);
                continue;
            }
            if (cam && cam.isValid) {
                cam.worldToScreen(f.worldPos, out);
                const tr = this._floatLayer.getComponent(UITransform) as UITransform;
                const local = tr.convertToNodeSpaceAR(new Vec3(out.x, out.y, 0));
                f.node.setPosition(local.x, local.y + f.dy, 0);
            }
            const l = f.node.getComponent(Label);
            if (l) l.color = new Color(l.color.r, l.color.g, l.color.b, Math.round(255 * Math.min(1, f.life / 0.4)));
        }
    }

    /* -------------------------------------------------------- 事件回调 */

    private _onToast(text: string, kind: string): void { this.toast(String(text), String(kind || 'info')); }

    private _onEventTriggered(): void {
        const ev = this._ctx.systems.event.current;
        if (!ev) return;
        this._eventDialog.showEvent(ev);
    }

    private _onDialogueNode(v: unknown): void {
        this._dialogueDialog.showView(v as never);
    }

    private _onDialogueEnd(): void { this._dialogueDialog.hide(); }

    private _onEnding(endingId: string): void {
        this._endingPanel.showEnding(String(endingId));
    }

    private _onGameOver(reason: string): void {
        this._gameOverPanel.showReason(String(reason || ''));
    }

    private _onBattleStart(): void {
        this.closePanel();
        this._battleHUD.show();
        this._hud.setBattleMode(true);
    }

    private _onBattleEnd(result: string): void {
        this._battleHUD.hide();
        this._hud.setBattleMode(false);
        this._battleHUD.showResult(String(result));
    }

    private _onBattleWarning(waveId: string, hours: number): void {
        void waveId;
        void hours;
        this._refreshWarningBar();
    }

    private _onBuildDamaged(uid: string): void {
        const inst = this._ctx.state.buildings.find((b) => b.uid === uid);
        if (!inst) return;
        const pos = this._ctx.systems.world.layout.slotPos(inst.slotId);
        pos.y = 3;
        this.floatText(pos, '－', UITheme.danger);
    }

    private _onAnyInput(): void {
        this._ctx.systems.audio.unlock();
    }

    private _refreshWarningBar(): void {
        const ctx = this._ctx;
        if (!ctx.state) return;
        const b = ctx.state.battle;
        if (b.active) { this._toastLayer.setWarning(''); return; }
        if (b.warningHoursLeft > 0) {
            const def = ctx.idx.wave.get(b.waveId);
            const name = def ? def.name : '敌军';
            this._toastLayer.setWarning(`${name} 将至 · 约 ${Math.ceil(b.warningHoursLeft)} 时辰`);
        } else {
            this._toastLayer.setWarning('');
        }
    }

    public get width(): number { return this._width; }
    public get height(): number { return this._height; }

    public static makeText(parent: Node, text: string, size: number, color: Color): Label {
        return label(parent, text, size, color);
    }

    public static makeBox(parent: Node, name: string, w: number, h: number, color: Color): Node {
        const n = panel(name, w, h, color);
        n.parent = parent;
        return n;
    }
}
