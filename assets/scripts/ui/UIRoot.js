/**
 * ui/UIRoot.ts
 * ---------------------------------------------------------------------------
 * 界面总控：挂载画布下的各层（HUD / 面板 / 弹窗 / 提示 / 战斗浮字），
 * 负责面板注册与互斥、事件弹窗调度、世界坐标 → UI 坐标的浮字投影。
 * 竖屏 750×1334，H5 与微信小游戏优先。
 * ---------------------------------------------------------------------------
 */
import { Color, Label, UITransform, Vec3, view, ResolutionPolicy, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { UITheme } from './UITheme';
import { box, label, Layers_UI_2D, panel } from './UIFactory';
import { makeMask } from './UIPanel';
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
export class UIRoot {
    constructor(canvas) {
        this._ctx = GameContext.I;
        this._mask = null;
        this._panels = new Map();
        this._floats = [];
        this._width = UITheme.designW;
        this._height = UITheme.designH;
        this.canvas = canvas;
    }
    /* -------------------------------------------------------- 初始化 */
    init() {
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
    _setupResolution() {
        view.setDesignResolutionSize(this._width, this._height, ResolutionPolicy.FIXED_WIDTH);
        const size = view.getVisibleSize();
        this._height = Math.max(1100, Math.round(size.height));
    }
    _makeLayer(name, z) {
        const n = box(name, this._width, this._height);
        n.layer = Layers_UI_2D();
        n.parent = this.canvas;
        const tr = n.getComponent(UITransform);
        tr.setAnchorPoint(0.5, 0.5);
        n.setPosition(0, 0, 0);
        n.setSiblingIndex(z);
        return n;
    }
    _registerPanels() {
        const w = this._width - 40;
        const h = Math.round(this._height * 0.74);
        const list = [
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
    _bindEvents() {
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
    update(dt) {
        this._toastLayer.update(dt);
        this._hud.update(dt);
        this._battleHUD.update(dt);
        this._loading.update(dt);
        this._updateFloats(dt);
        this._refreshWarningBar();
    }
    /* -------------------------------------------------------- 面板 */
    openPanel(name) {
        this._ctx.systems.audio.playSfx('click');
        this._panels.forEach((p) => { if (p.visible)
            p.hide(); });
        const p = this._panels.get(name);
        if (!p)
            return;
        this._showMask(true);
        p.show();
    }
    closePanel(name) {
        if (name) {
            const p = this._panels.get(name);
            if (p)
                p.hide();
        }
        else {
            this._panels.forEach((p) => { if (p.visible)
                p.hide(); });
        }
        if (!this.anyPanelOpen())
            this._showMask(false);
    }
    togglePanel(name) {
        const p = this._panels.get(name);
        if (!p)
            return;
        if (p.visible)
            this.closePanel(name);
        else
            this.openPanel(name);
    }
    anyPanelOpen() {
        let open = false;
        this._panels.forEach((p) => { if (p.visible)
            open = true; });
        return open;
    }
    get modalOpen() {
        return this.anyPanelOpen() || this._eventDialog.visible || this._dialogueDialog.visible
            || this._endingPanel.visible || this._gameOverPanel.visible || this._mainMenu.visible
            || this._confirm.visible;
    }
    _showMask(on) {
        if (on) {
            if (this._mask && isValid(this._mask))
                return;
            const m = makeMask(this._width, this._height, 170);
            m.parent = this._panelLayer;
            m.setSiblingIndex(0);
            m.setPosition(0, 0, 0);
            this._mask = m;
        }
        else if (this._mask && isValid(this._mask)) {
            this._mask.destroy();
            this._mask = null;
        }
    }
    /* -------------------------------------------------------- HUD */
    get hud() { return this._hud; }
    get battleHUD() { return this._battleHUD; }
    get toasts() { return this._toastLayer; }
    refreshAll() {
        if (!this._ctx.state)
            return;
        this._hud.refresh();
        this._battleHUD.refresh();
        this._panels.forEach((p) => { if (p.visible)
            p.refresh(); });
    }
    setHudVisible(v) {
        this._hudLayer.active = v;
    }
    /* -------------------------------------------------------- 提示 */
    toast(text, kind = 'info') {
        this._toastLayer.push(text, kind);
    }
    confirm(title, text, onOk, onCancel) {
        this._confirm.show(title, text, onOk, onCancel);
    }
    showLoading(text) { this._loading.show(text); }
    setLoadingProgress(p, text) { this._loading.setProgress(p, text); }
    hideLoading() { this._loading.hide(); }
    showMainMenu() { this._mainMenu.show(); }
    hideMainMenu() { this._mainMenu.hide(); }
    get mainMenuVisible() { return this._mainMenu.visible; }
    /* -------------------------------------------------------- 浮字 */
    /** 世界坐标处的飘字 */
    floatText(worldPos, text, color) {
        if (this._floats.length > 18) {
            const old = this._floats.shift();
            if (old && old.node.isValid)
                old.node.destroy();
        }
        const l = label(this._floatLayer, text, UITheme.fontSmall, color, { align: 'center' });
        l.node.layer = Layers_UI_2D();
        this._floats.push({ node: l.node, worldPos: worldPos.clone(), life: 1.1, dy: 0 });
    }
    _updateFloats(dt) {
        const cam = this._ctx.systems.world ? this._ctx.systems.world.mainCamera : null;
        const out = new Vec3();
        for (let i = this._floats.length - 1; i >= 0; i--) {
            const f = this._floats[i];
            f.life -= dt;
            f.dy += dt * 42;
            if (f.life <= 0 || !isValid(f.node)) {
                if (isValid(f.node))
                    f.node.destroy();
                this._floats.splice(i, 1);
                continue;
            }
            if (cam && cam.isValid) {
                cam.worldToScreen(f.worldPos, out);
                const tr = this._floatLayer.getComponent(UITransform);
                const local = tr.convertToNodeSpaceAR(new Vec3(out.x, out.y, 0));
                f.node.setPosition(local.x, local.y + f.dy, 0);
            }
            const l = f.node.getComponent(Label);
            if (l)
                l.color = new Color(l.color.r, l.color.g, l.color.b, Math.round(255 * Math.min(1, f.life / 0.4)));
        }
    }
    /* -------------------------------------------------------- 事件回调 */
    _onToast(text, kind) { this.toast(String(text), String(kind || 'info')); }
    _onEventTriggered() {
        const ev = this._ctx.systems.event.current;
        if (!ev)
            return;
        this._eventDialog.showEvent(ev);
    }
    _onDialogueNode(v) {
        this._dialogueDialog.showView(v);
    }
    _onDialogueEnd() { this._dialogueDialog.hide(); }
    _onEnding(endingId) {
        this._endingPanel.showEnding(String(endingId));
    }
    _onGameOver(reason) {
        this._gameOverPanel.showReason(String(reason || ''));
    }
    _onBattleStart() {
        this.closePanel();
        this._battleHUD.show();
        this._hud.setBattleMode(true);
    }
    _onBattleEnd(result) {
        this._battleHUD.hide();
        this._hud.setBattleMode(false);
        this._battleHUD.showResult(String(result));
    }
    _onBattleWarning(waveId, hours) {
        void waveId;
        void hours;
        this._refreshWarningBar();
    }
    _onBuildDamaged(uid) {
        const inst = this._ctx.state.buildings.find((b) => b.uid === uid);
        if (!inst)
            return;
        const pos = this._ctx.systems.world.layout.slotPos(inst.slotId);
        pos.y = 3;
        this.floatText(pos, '－', UITheme.danger);
    }
    _onAnyInput() {
        this._ctx.systems.audio.unlock();
    }
    _refreshWarningBar() {
        const ctx = this._ctx;
        if (!ctx.state)
            return;
        const b = ctx.state.battle;
        if (b.active) {
            this._toastLayer.setWarning('');
            return;
        }
        if (b.warningHoursLeft > 0) {
            const def = ctx.idx.wave.get(b.waveId);
            const name = def ? def.name : '敌军';
            this._toastLayer.setWarning(`${name} 将至 · 约 ${Math.ceil(b.warningHoursLeft)} 时辰`);
        }
        else {
            this._toastLayer.setWarning('');
        }
    }
    get width() { return this._width; }
    get height() { return this._height; }
    static makeText(parent, text, size, color) {
        return label(parent, text, size, color);
    }
    static makeBox(parent, name, w, h, color) {
        const n = panel(name, w, h, color);
        n.parent = parent;
        return n;
    }
}
