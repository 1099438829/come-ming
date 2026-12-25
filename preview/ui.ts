/**
 * preview/ui.ts
 * ---------------------------------------------------------------------------
 * 图形化界面层（率土之滨式）：地图即界面。
 *
 *   地图      点建筑 / 人物 / 空地，就地弹出环形操作盘；点部队再点地下达行军
 *   浮标牌    每栋建筑头上挂名称、等级、营造进度与耐久
 *   左上      寨名、年号、时辰
 *   顶部      六项资源，右接人口士气声望乡勇视野
 *   右上      全局弹药计数，常驻不隐藏
 *   右下      圆形指令图标盘（营造/科技/军械/人口/小队/日志）——拇指可及
 *   右侧      视角与缩放
 *   底部中央  时间推进
 *   面板      以图标网格呈现；科技为真正的树，节点连线可见
 *   浮动      选中信息卡、事件弹窗、提示条、结局层、帮助层
 *
 * 所有数值取自真实 GameContext，所有操作调用真实系统。
 * ---------------------------------------------------------------------------
 */
import { PreviewGame } from './engine';
import { WorldRenderer, HitResult } from './gfx/WorldRenderer';
import { solveHud, estimate, HudItem, HudResult } from './gfx/HudLayout';
import { GameView, buildIcon } from './gfx/GameView';
import { MenuItem } from './gfx/MapMenu';
import { iconSVG, hasIcon } from './gfx/Icons';

type Panel = 'none' | 'status' | 'build' | 'tech' | 'military' | 'people' | 'squad' | 'ending' | 'log';

const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const ic = (name: string, px = 22): string => iconSVG(hasIcon(name) ? name : 'info', px);

export class PreviewUI {
    private _root: HTMLElement;
    private _game: PreviewGame;
    private _renderer!: WorldRenderer;
    private _view!: GameView;
    private _panel: Panel = 'none';
    private _auto = false;
    private _selectedCard: { name: string; desc: string; actions: { label: string; act: string; a?: string; b?: string; icon?: string }[] } | null = null;
    private _confirmNew = false;
    private _confirmNewT = 0;
    private _toastSeq = 0;
    private _buildVer = '';
    private _hud: HudResult | null = null;

    constructor(root: HTMLElement, game: PreviewGame) {
        this._root = root;
        this._game = game;
    }

    public get view(): GameView { return this._view; }
    public get renderer(): WorldRenderer { return this._renderer; }
    public get game(): PreviewGame { return this._game; }

    /* ------------------------------------------------------------ 挂载 */

    public mount(): void {
        this._buildVer = String(Date.now()).slice(-6);
        this._root.innerHTML = `
<div class="stage">
  <canvas id="cv"></canvas>

  <header class="hud-top">
    <button class="tl" data-act="panel" data-a="status" title="寨中属性">
      <span class="seal">明</span>
      <div class="t1"><b id="campName">破山寨</b><i id="clock">—</i></div>
      <s class="tmore"></s>
    </button>
    <div class="hud-right" id="ammo"></div>
  </header>

  <div class="res-bar" id="resbar"></div>
  <div class="alert-bar" id="alertbar"></div>

  <div class="side-ctrl" id="sidectrl"></div>
  <div class="zoom-ctrl" id="zoomctrl"></div>
  <div class="zoom-ctrl util-ctrl" id="zoomutil"></div>

  <div class="order-hint" id="orderhint"></div>
  <div class="tactics" id="tactics"></div>
  <div class="card" id="card"></div>
  <div class="toasts" id="toasts"></div>

  <nav class="cmd-cluster" id="cluster"></nav>
  <div class="time-bar" id="timebar"></div>
  <div class="sheet" id="sheet"></div>

  <div class="modal" id="modal"></div>
  <div class="ending" id="ending"></div>
  <div class="help" id="help"></div>
</div>`;
        // 版本号不再单独占一角（原 .ver 与时间条相压），改挂在根节点属性与帮助面板中
        this._root.setAttribute('data-ver', this._buildVer);

        const canvas = document.getElementById('cv') as HTMLCanvasElement;
        this._renderer = new WorldRenderer(canvas);
        this._view = new GameView(this._renderer, this._game);
        this._view.onMessage = (t, k) => this._toast(t, k);
        this._view.init();
        // 空地槽位始终可被点中：点地即营造，无须先进入营造模式
        this._renderer.slotProbe = (x, z) => this._view.slotAt(x, z);

        /* 地图即界面：点选就地弹出环形操作盘 */
        this._renderer.onOpenMenu = (h: HitResult, sx: number, sy: number) => this._onOpenMenu(h, sx, sy);
        this._renderer.onMenuPick = (item: MenuItem) => this._onMenuPick(item);
        this._renderer.onPick = (h: HitResult) => this._onPick(h);
        this._renderer.onHover = (h) => {
            this._view.hoverInfo = h;
            const it = h && h.kind === 'menu' ? null : h;
            this._renderer.menu.hoverId = it ? (this._renderer.menu.hitTest(
                this._lastPt[0], this._lastPt[1]) || { id: '' }).id : '';
            this._view.rebuildScene();
        };
        this._renderer.onFrame = (dt, t) => this._view.update(dt, t);
        this._renderer.onCamera = () => { /* 菜单锚点已在 GameView 中跟随世界坐标 */ };

        this._resize();
        window.addEventListener('resize', () => this._resize());
        this._root.addEventListener('click', this._onClick);
        this._root.addEventListener('mousemove', (e) => { this._lastPt = [(e as MouseEvent).offsetX, (e as MouseEvent).offsetY]; });
        this._renderer.start();

        this._hookEvents();
        window.addEventListener('resize', () => { this._resize(); });
        this.render();
    }

    private _lastPt: [number, number] = [0, 0];

    private _resize(): void {
        const el = this._root.querySelector('.stage') as HTMLElement;
        const r = el ? el.getBoundingClientRect() : null;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        // 布局尚未完成时（小游戏 webview 常见）量到 0，退回窗口尺寸，避免画布退化成 200×240
        const w = r && r.width > 1 ? r.width : (window.innerWidth || 390);
        const h = r && r.height > 1 ? r.height : (window.innerHeight || 780);
        this._renderer.resize(Math.max(200, w), Math.max(240, h), dpr);
        this._applyHud();
    }

    private _hookEvents(): void {
        const c = this._game.ctx;
        c.bus.on('battle_visual_end', (result: 'victory' | 'defeat' | 'retreat') => {
            this._view.playBattleResult(result);
        }, this);
    }

    /* ------------------------------------------ 地图交互：环形操作盘 */

    private _onOpenMenu(h: HitResult, sx: number, sy: number): boolean {
        // 事件弹窗或结局层打开时不弹菜单
        if (this._game.pendingEvent || this._game.endingId) return true;
        const handled = this._view.openMenuFor(h, sx, sy);
        if (handled) { this._selectedCard = null; this._panel = 'none'; }
        this.render();
        return handled;
    }

    private _onMenuPick(item: MenuItem): void {
        const msg = this._view.applyMenu(item.id);
        if (msg) this._toast(msg, 'act');
        // GameView 把需要 UI 介入的动作暂存于 _pending*
        const v = this._view;
        if (v._pendingTalk) { const uid = v._pendingTalk; v._pendingTalk = ''; this._talkTo(uid); }
        if (v._pendingFireUnit) { const id = v._pendingFireUnit; v._pendingFireUnit = ''; this._fireUnit(id); }
        if (v._pendingFireSquad) { v._pendingFireSquad = false; this._fireSquadVolley(); }
        if (v._pendingPanel) { const p = v._pendingPanel as Panel; v._pendingPanel = ''; this._panel = (this._panel === p ? 'none' : p); }
        v.rebuildScene();
        this.render();
    }

    private _onPick(h: HitResult): void {
        // 空白点击：关面板、清选择
        if (h.kind === 'ground') {
            if (this._view.pendingOrder) { this._view.issueOrder(h.x, h.z); this.render(); return; }
            this._view.clearSelection();
            this._selectedCard = null;
            this._panel = 'none';
            this.render();
            return;
        }
        this._selectedCard = this._view.handlePick(h);
        this.render();
    }

    private _onClick = (e: Event): void => {
        const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
        if (!el) return;
        const act = el.dataset.act || '';
        const a = el.dataset.a || '';
        const b = el.dataset.b || '';
        const g = this._game;

        switch (act) {
            /* 时间 */
            case 'hour': this._advance(() => g.advanceHours(1)); break;
            case 'morning': this._advance(() => g.skipToMorning()); break;
            case 'day': this._advance(() => g.advanceOneDay()); break;
            case 'auto': this._auto = !this._auto; break;
            case 'resolve': g.resolveBattle(); break;

            /* 面板 */
            case 'panel': this._panel = (this._panel === a ? 'none' : a) as Panel; this._selectedCard = null; this._renderer.menu.close(); break;
            case 'closePanel': this._panel = 'none'; break;

            /* 玩法 */
            case 'build': {
                const ok = g.build(a, b);
                if (ok) {
                    const def = g.ctx.idx.building.get(b);
                    this._toast(`开始修筑「${def ? def.name : b}」`, 'build');
                    this._renderer.effects.spawnDust(this._view.slotPos(a)[0], this._view.slotPos(a)[1], 8);
                } else this._toast('物力不足，未能动工。', 'warn');
                this._view.pendingBuildDef = '';
                this._view.rebuildScene();
                break;
            }
            case 'buildMode': {
                this._view.buildMode = !this._view.buildMode;
                this._view.pendingBuildDef = a;
                this._panel = 'none';
                this._toast(this._view.buildMode ? '营造模式：点寨中空地修筑。' : '已退出营造模式。', 'hint');
                this._view.rebuildScene();
                break;
            }
            case 'research': this._toast(g.research(a) ? '开始研制。' : '眼下研制不了。', 'tech'); break;
            case 'train': this._toast(g.train(a, 1) ? '开始编练。' : '眼下编练不了。', 'military'); break;
            case 'ration': g.setRation(a); break;
            case 'refugee': this._toast(g.inviteRefugees() ? '开门纳流民，寨中添丁。' : '眼下无人可纳，或粮草不足。', 'pop'); this._view.syncActors(); break;
            case 'quest': this._toast(g.acceptQuest(a) ? '任务已接。' : '此任务眼下接不了。', 'quest'); this._view.syncActors(); break;
            case 'talk': this._talkTo(a); break;
            case 'fire': this._fire(a); break;
            case 'fireUnit': this._fireUnit(a); break;
            case 'volley': this._fireSquadVolley(); break;
            case 'tactic': {
                const bm = g.ctx.systems.battleMgr as unknown as { tactics: { execute(id: string): boolean } };
                const ok = bm.tactics.execute(a);
                if (ok) this._toast(`已执行：${tacticName(g.ctx, a)}`, 'battle');
                this._view.rebuildScene();
                break;
            }
            case 'choose': g.chooseEvent(parseInt(a, 10)); this._view.syncActors(); break;
            case 'dismiss': g.dismissEvent(); break;
            case 'deselect': this._view.clearSelection(); this._selectedCard = null; break;

            /* 行军 */
            case 'orderMarch': {
                this._view.pendingOrder = { kind: 'march', group: (a as 'squad' | 'militia') || 'squad' };
                this._view.selectedGroup = (a as 'squad' | 'militia') || 'squad';
                this._renderer.menu.close();
                this._panel = 'none';
                this._toast('点地图任意处，定为行军落点。', 'hint');
                break;
            }
            case 'orderGuard': this._view.orderGuard((a as 'squad' | 'militia') || 'squad'); this._toast('就地列阵驻守。', 'march'); break;
            case 'orderRecall': this._view.orderRecall((a as 'squad' | 'militia') || 'squad'); this._toast('已撤回本寨。', 'march'); break;
            case 'cancelOrder': this._view.pendingOrder = null; break;

            /* 视角 */
            case 'zoomIn': this._renderer.proj.zoomBy(1.25); break;
            case 'zoomOut': this._renderer.proj.zoomBy(1 / 1.25); break;
            case 'rotL': this._renderer.proj.rotateBy(-0.32); break;
            case 'rotR': this._renderer.proj.rotateBy(0.32); break;
            case 'resetCam': {
                const cam = this._renderer.proj.cam;
                cam.tx = 0; cam.tz = 0; cam.yaw = 0; cam.scale = 22; cam.pitch = 0.92;
                break;
            }
            case 'toggleFog': this._renderer.fog.enabled = !this._renderer.fog.enabled; this._toast(this._renderer.fog.enabled ? '战争迷雾已开启' : '战争迷雾已关闭', 'hint'); break;
            case 'toggleLabels': this._renderer.labels.enabled = !this._renderer.labels.enabled; break;
            case 'help': this._toggleHelp(); break;

            /* 存读档 */
            case 'save': g.saveToLocal(); this._toast('已存档至本机浏览器', 'good'); break;
            case 'load': {
                if (g.loadFromLocal()) { this._view.reset(); this._selectedCard = null; this._toast('读档完成', 'good'); }
                else this._toast('没有存档', 'warn');
                break;
            }
            case 'new': {
                if (!this._confirmNew) {
                    this._confirmNew = true;
                    this._confirmNewT = Date.now();
                    this._toast('再点一次「重开」确认，当前进度将丢失（存档保留）。', 'warn');
                } else {
                    this._confirmNew = false;
                    g.newGame(1628 + Math.floor(Math.random() * 9000));
                    this._view.reset();
                    this._selectedCard = null;
                    this._panel = 'none';
                    this._toast('崇祯元年，冬。北边，破寨。', 'story');
                }
                break;
            }
            case 'restart': g.newGame(1628 + Math.floor(Math.random() * 9000)); this._view.reset(); this._selectedCard = null; break;
            default: break;
        }
        this.render();
    };

    private _advance(fn: () => void): void {
        const g = this._game;
        if (g.endingId || g.gameOver) { this._toast('这一局已经结束。', 'warn'); return; }
        if (g.pendingEvent) { this._toast('先决断眼前的事。', 'warn'); return; }
        const before = g.ctx.state.time.totalHours;
        fn();
        if (g.ctx.state.time.totalHours === before && !g.pendingEvent) this._toast('此刻无法再推进。', 'warn');
        this._view.syncActors();
        this._view.rebuildScene();
    }

    private _talkTo(uid: string): void {
        const c = this._game.ctx;
        const n = c.state.npcs.find((x) => x.uid === uid);
        if (!n) return;
        const def = c.idx.npc.get(n.defId);
        const qv = def ? c.systems.quest.questsOfNpc(def.id) : [];
        const acts = qv.filter((q) => q.canAccept).map((q) => ({ label: `接下「${q.def.name}」`, act: 'quest', a: q.def.id, icon: 'quest' }));
        this._selectedCard = {
            name: `${n.name} · ${n.role}`,
            desc: `${def ? def.desc : ''}　好感 ${Math.round(n.affinity)}　${this._affName(n.affinity)}`,
            actions: acts,
        };
    }

    private _fire(weaponId: string): void {
        const g = this._game;
        const view = this._view;
        const c = g.ctx;
        const op = c.cfg.squad.squad.find((o) => o.weapon === weaponId);
        const actor = view.actors.find((a) => a.uid === 'sq:' + (op ? op.id : ''));
        const enemy = view.battle.enemies.find((e) => e.alive);
        const ok = g.fireWeapon(weaponId);
        if (ok && actor) {
            const tx = enemy ? enemy.x : actor.x + Math.sin(actor.face) * 6;
            const tz = enemy ? enemy.z : actor.z + Math.cos(actor.face) * 6;
            view.playGunshot(actor.x, actor.z, tx, tz, !!enemy);
            if (enemy && Math.random() < 0.6) {
                enemy.hpRatio -= 0.34;
                if (enemy.hpRatio <= 0) {
                    enemy.alive = false;
                    g.ctx.state.stats.kills += 1;
                    g.ctx.state.battle.enemiesKilled += 1;
                }
            }
        } else if (!ok) this._toast('弹药已尽，枪只能当棍使。', 'danger');
        view.rebuildScene();
    }

    /** 小队齐射：五人各射一发 */
    private _fireSquadVolley(): void {
        const c = this._game.ctx;
        const st = c.state;
        if (!st.squad.some((m) => m.alive)) { this._toast('小队已无人。', 'warn'); return; }
        let n = 0;
        for (const m of st.squad) {
            if (!m.alive) continue;
            if (c.systems.ammo.totalLeft() <= 0) break;
            this._fire(m.weapon);
            n++;
        }
        this._toast(n ? `小队齐射，用去 ${n} 发。枪声传出山谷。` : '弹药已尽。', n ? 'danger' : 'warn');
    }

    private _fireUnit(memberId: string): void {
        const c = this._game.ctx;
        const m = c.state.squad.find((x) => x.id === memberId);
        if (!m) return;
        this._fire(m.weapon);
        this._toast('一发不可复得。', 'danger');
    }

    private _toast(text: string, kind: string): void {
        this._game.toasts.push({ text, kind, t: Date.now() });
        if (this._game.toasts.length > 4) this._game.toasts.shift();
        this._toastSeq++;
        this._renderToasts();
    }

    private _toggleHelp(): void {
        const el = document.getElementById('help')!;
        if (el.classList.contains('on')) { el.classList.remove('on'); return; }
        el.classList.add('on');
        el.innerHTML = `<div class="hbox">
          <h3>玩法与操作</h3>
          <p><b>核心循环</b><br>收流民 → 屯田囤粮 → 修寨筑堡 → 训练乡勇 → 改良本土军械 → 事件抉择 → 守城战斗</p>
          <p><b>地图即界面</b><br>点建筑、人物或空地，就地弹出<b>环形操作盘</b>，选图标即行事。<br>
             点小队或乡勇，选「行军」，再点地图任意处即落点，画面上会拉出行军线。<br>
             建筑头上挂着名称、等级、营造进度与耐久；营造模式下空地浮出「可造」地契牌。</p>
          <p><b>视角</b><br>拖动地图平移　·　双指或滚轮缩放（寨内/寨周/十里）　·　按住 Shift 拖动旋转　·　双击复位<br>点右上小地图可直接移动视角</p>
          <p><b>枪是底牌</b><br>弹药穿越时带多少就是多少，一发也不会多。开枪会惊动山谷，引来更多敌军。弹药耗尽后，枪只能当棍使。</p>
          <p><b>时代上限</b><br>科技不会超过明代手工业。篱笆→夯土墙→石堡，农具→弓弩→土炮→拒马壕沟。</p>
          <button data-act="help">知道了</button></div>`;
    }

    /* ------------------------------------------------------------ 渲染 */

    public render(): void {
        const c = this._game.ctx;
        if (!c || !c.state) return;
        this._renderTop();
        this._renderRes();
        this._renderAlert();
        this._renderSideCtrl();
        this._renderCluster();
        this._renderTimeBar();
        this._renderOrderHint();
        this._renderTactics();
        this._renderSheet();
        this._renderCard();
        this._renderToasts();
        this._renderModal();
        this._renderEnding();
        this._applyHud();
    }

    private _renderTop(): void {
        const c = this._game.ctx;
        const t = c.systems.time;
        const st = c.state;
        const night = t.isNight;
        (document.getElementById('campName') as HTMLElement).textContent = st.campName;
        // 时辰只留数字与一枚昼夜图标，尽量少占一行
        document.getElementById('clock')!.innerHTML =
            `${esc(t.eraName)}${t.reignYear}年·${esc(t.seasonName)}·${st.time.day}日` +
            `<em class="${night ? 'night' : ''}">${ic(night ? 'moon' : 'sun', 9)}${esc(t.hourText)}</em>`;

        const s = c.systems.ammo;
        const left = s.totalLeft();
        const total = s.totalCarried();
        const ratio = total > 0 ? left / total : 0;
        // 枪声（noise）是 specials 表里的特殊资源：开枪即涨，涨则引敌，必须常驻可见
        const noise = Math.round(st.noise || 0);
        const noiseLevel = noise >= 60 ? '敌军云集' : noise >= 30 ? '山谷皆闻' : noise > 0 ? '隐隐可闻' : '寂静';
        // 顶部只留两个小签：弹药与枪声。各枪种余量与说明收进「寨中属性」面板。
        document.getElementById('ammo')!.innerHTML =
            `<button class="chip ammo-chip ${left <= 0 ? 'gone' : ''}" data-act="panel" data-a="status"
                 title="全局弹药 · 不可再生">
                ${ic('ammo', 14)}<b>${left}</b><i>/${total}</i>
                <s class="abar"><s style="width:${Math.max(0, Math.min(100, ratio * 100))}%"></s></s>
             </button>
             <button class="chip noise-chip ${noise >= 30 ? 'hot' : ''}" data-act="panel" data-a="status"
                 title="枪声 · ${noiseLevel}">${ic('noise', 13)}<b>${noise}</b></button>`;
    }

    /**
     * 顶部物资图标条。
     *
     * 只有图标与数字，不带名称与增减文字，各自独立字形，一眼可辨；
     * 增减以左下角升/降小三角与颜色表示，详情一律收进「寨中属性」面板。
     */
    private _renderRes(): void {
        const c = this._game.ctx;
        const s = c.systems.resource;
        const st = c.state;
        const resIcon: { [k: string]: string } = {
            grain: 'grain', water: 'water', wood: 'wood', iron: 'iron', herb: 'herb',
        };
        const cell = (icon: string, val: string, cls: string, tip: string, bar?: number): string =>
            `<button class="rc ${cls}" data-act="panel" data-a="status" title="${esc(tip)}">
                ${ic(icon, 15)}<b>${val}</b>${bar === undefined ? '' : `<s class="rbar"><s style="width:${Math.max(0, Math.min(100, bar))}%"></s></s>`}
             </button>`;

        const items = c.cfg.resources.resources.filter((r) => resIcon[r.id]).map((r) => {
            const v = s.get(r.id);
            const rate = s.rateOf(r.id);
            const cls = v <= 0 ? 'zero' : (rate < 0 ? 'down' : 'up');
            return cell(resIcon[r.id], String(Math.floor(v)), cls,
                `${r.name} ${Math.floor(v)}　每时辰 ${rate >= 0 ? '+' : ''}${rate.toFixed(1)}`);
        }).join('');

        const popCap = c.systems.population.capacity();
        const morale = Math.round(st.morale);
        const renown = Math.round(st.renown);
        const stats = [
            cell('pop', `${st.population.total}`, st.population.total >= popCap ? 'down' : 'up',
                `人口 ${st.population.total}/${popCap}`, (st.population.total / Math.max(1, popCap)) * 100),
            cell('soldier', `${st.population.soldiers}`, st.population.soldiers > 0 ? 'up' : 'zero',
                `乡勇 ${st.population.soldiers} 人`),
            cell('morale', `${morale}`, morale < 25 ? 'zero' : (morale < 50 ? 'down' : 'up'),
                `士气 ${morale}`, morale),
            cell('renown', `${renown}`, 'up',
                `声望 ${renown}　${c.systems.renown.levelName()}`),
        ].join('');

        document.getElementById('resbar')!.innerHTML = items + `<span class="rsep"></span>` + stats;
    }

    /* ------------------------------------------------------------ 控件排布 */

    /**
     * 声明当前可见的控件及其期望尺寸。
     *
     * 尺寸按内容量推算；浏览器里若已渲染，则取推算值与实测值之大者，
     * 以免字号、字距差异导致预留不足。jsdom 中无真实排版，即用推算值，
     * 校验脚本据此验证排布结果，两端走的是同一段代码。
     */
    public hudItems(): HudItem[] {
        const vw = this._stageW();
        const items: HudItem[] = [];
        const el = (id: string): HTMLElement | null => document.getElementById(id);
        const visible = (id: string): boolean => {
            const e = el(id);
            if (!e) return false;
            if (e.classList.contains('on')) return true;
            return e.innerHTML.trim().length > 0;
        };
        const size = (id: string, w: number, h: number): { w: number; h: number } => {
            const e = el(id);
            let mw = 0; let mh = 0;
            if (e && e.getBoundingClientRect) {
                const r = e.getBoundingClientRect();
                mw = r && r.width ? r.width : 0;
                mh = r && r.height ? r.height : 0;
            }
            return { w: Math.max(w, Math.ceil(mw)), h: Math.max(h, Math.ceil(mh)) };
        };

        /* 顶带：寨名牌与小签 / 物资图标条 / 警讯 / 提示 */
        const top = size('hudtop', 0, 34);
        items.push({ id: 'hudtop', region: 'top', align: 'left', w: -1, h: Math.max(34, top.h), required: true });

        const icons = document.querySelectorAll('#resbar .rc').length || 9;
        const iconW = 30; const iconH = 31; const iconGap = 3;
        const avail = Math.max(iconW, vw - 16);
        const perRow = Math.max(1, Math.floor((avail + iconGap) / (iconW + iconGap)));
        const resRows = Math.ceil(icons / perRow);
        const resW = Math.min(avail, icons * iconW + (icons - 1) * iconGap + (icons > 5 ? 6 : 0));
        const resSize = size('resbar', resW, resRows * iconH + (resRows - 1) * iconGap);
        items.push({ id: 'resbar', region: 'top', align: 'left', w: resSize.w, h: resSize.h, required: true });

        const alertEl = el('alertbar');
        if (alertEl && alertEl.classList.contains('on')) {
            const a = size('alertbar', Math.min(280, vw - 16), 28);
            items.push({ id: 'alertbar', region: 'top', align: 'center', w: a.w, h: a.h, required: true });
        }
        if (visible('toasts')) {
            const t = size('toasts', Math.min(280, vw - 16), 44);
            items.push({ id: 'toasts', region: 'top', align: 'center', w: t.w, h: t.h, required: false });
        }

        /* 右侧带：视角五件与开关三件 */
        const zc = document.querySelectorAll('#zoomctrl button').length;
        if (zc > 0) {
            const z = size('zoomctrl', 30, zc * 30 + (zc - 1) * 4);
            items.push({ id: 'zoomctrl', region: 'right', align: 'right', w: z.w, h: z.h, required: true });
        }
        const zu = document.querySelectorAll('#zoomutil button').length;
        if (zu > 0) {
            const z = size('zoomutil', 30, zu * 30 + (zu - 1) * 4);
            items.push({ id: 'zoomutil', region: 'right', align: 'right', w: z.w, h: z.h, required: false });
        }

        /* 底带：指令盘贴底居右（拇指可及），时间推进居左与同行，
           同排放不下时时间条另起一行在其上；再上依次是提示条、战术盘、信息卡 */
        const cmdN = document.querySelectorAll('#cluster .cmd-main .cmd').length;
        const utilN = document.querySelectorAll('#cluster .cmd-util button').length;
        if (cmdN > 0) {
            const cols = 4;                                // 指令盘固定四列
            const rows = Math.ceil(cmdN / cols);
            const est = estimate(cols, rows, 42, 42, 5);
            const c = size('cluster', est.w, est.h + (utilN > 0 ? 42 + 6 : 0));
            items.push({ id: 'cluster', region: 'bottom', align: 'right', w: c.w, h: c.h, required: true });
        }
        const timeBtns = document.querySelectorAll('#timebar button').length;
        if (timeBtns > 0) {
            const est = estimate(timeBtns, 1, 58, 28, 4);
            const t = size('timebar', Math.min(est.w, Math.max(110, vw - 150)), est.h);
            items.push({ id: 'timebar', region: 'bottom', align: 'left', w: t.w, h: t.h, required: true });
        }
        const hint = el('orderhint');
        if (hint && hint.classList.contains('on')) {
            const h = size('orderhint', Math.min(260, vw - 16), 32);
            items.push({ id: 'orderhint', region: 'bottom', align: 'center', w: h.w, h: h.h, required: false });
        }
        const tac = el('tactics');
        if (tac && tac.classList.contains('on')) {
            const n = document.querySelectorAll('#tactics .tac').length;
            const cols = Math.min(3, Math.max(1, n));
            const rows = Math.max(1, Math.ceil(n / cols)) + 1;   // 加标题行
            const est = estimate(cols, rows, 78, 30, 5);
            const t = size('tactics', Math.min(est.w, vw - 16), est.h);
            items.push({ id: 'tactics', region: 'bottom', align: 'left', w: t.w, h: t.h, required: false });
        }
        const card = el('card');
        if (card && card.classList.contains('on')) {
            const c = size('card', vw - 16, 96);
            items.push({ id: 'card', region: 'bottom', align: 'left', w: Math.min(c.w, vw - 16), h: c.h, required: false });
        }
        return items;
    }

    /**
     * 底部面板打开时所占的高度——底带须整体抬到其上，否则按钮被面板盖住。
     *
     * 但也不能由着面板把地方占尽：那样会把缩放、时间推进等按钮挤掉。
     * 故先算出「扣掉顶带、底带与中段最小需求后还能给面板多少」，
     * 把这个上限写回面板的 maxHeight，面板内部自行滚动，按钮一个不丢。
     */
    private _reserved(): { top: number; bottom: number } {
        const sheet = document.getElementById('sheet');
        let bottom = 0;
        if (sheet && sheet.classList.contains('on')) {
            const vh = this._stageH();
            // 顶带最多约 3 行，底带至少留指令盘与时间条，中段至少留一列视角按钮
            const keep = 118 + 150 + 96;
            const cap = Math.max(150, vh - keep);
            sheet.style.maxHeight = `${Math.round(cap)}px`;
            const r = sheet.getBoundingClientRect ? sheet.getBoundingClientRect() : null;
            bottom = r && r.height ? Math.min(Math.ceil(r.height), cap) : Math.min(Math.round(vh * 0.5), cap);
        }
        return { top: 0, bottom };
    }

    private _stageW(): number {
        const st = this._root.querySelector ? this._root.querySelector('.stage') as HTMLElement | null : null;
        const r = st && st.getBoundingClientRect ? st.getBoundingClientRect() : null;
        if (r && r.width > 0) return Math.round(r.width);
        return window.innerWidth > 0 ? window.innerWidth : 390;
    }

    private _stageH(): number {
        const st = this._root.querySelector ? this._root.querySelector('.stage') as HTMLElement | null : null;
        const r = st && st.getBoundingClientRect ? st.getBoundingClientRect() : null;
        if (r && r.height > 0) return Math.round(r.height);
        return window.innerHeight > 0 ? window.innerHeight : 780;
    }

    /**
     * 求解并落定控件位置。
     *
     * 各按钮组不再各自手调 top/left/bottom/right，而是由 solveHud 统一给出矩形，
     * 因此不可能互相压；放不下时按「可省」者收起，并把 dropped 记下来供提示。
     */
    private _applyHud(): void {
        const vw = this._stageW();
        const vh = this._stageH();
        const reserved = this._reserved();
        const items = this.hudItems();
        const res: HudResult = solveHud(vw, vh, items, reserved, 8);
        this._hud = res;
        for (const it of items) {
            const e = document.getElementById(it.id);
            if (!e) continue;
            const r = res.rects[it.id];
            if (!r) { e.style.display = 'none'; continue; }
            e.style.display = '';
            e.style.position = 'absolute';
            e.style.left = `${Math.round(r.x)}px`;
            e.style.top = `${Math.round(r.y)}px`;
            e.style.right = 'auto';
            e.style.bottom = 'auto';
            e.style.transform = 'none';
            e.style.width = `${Math.round(r.w)}px`;
            e.style.height = `${Math.round(r.h)}px`;
        }
    }

    /** 最近一次排布结果，供校验与调试查看。 */
    public get hud(): HudResult | null { return this._hud; }

    /**
     * 寨中属性面板。
     *
     * 顶部只留图标与数字，名称、上限、增减速率、枪种余量、名分、形势等明细
     * 一律收在这里，点开寨名牌、任一物资图标或指令盘的「属性」即可查看。
     */
    private _statusPanel(): string {
        const c = this._game.ctx;
        const s = c.systems;
        const st = c.state;
        const t = s.time;

        /* 一、钱粮物资：名称 · 现有/上限 · 每时辰增减 */
        const resIcon: { [k: string]: string } = {
            grain: 'grain', water: 'water', wood: 'wood', iron: 'iron', herb: 'herb', pop: 'pop', morale: 'morale',
        };
        const resRows = c.cfg.resources.resources.map((r) => {
            const v = s.resource.get(r.id);
            const cap = r.id === 'pop' ? s.population.capacity() : s.resource.capOf(r.id);
            const rate = s.resource.rateOf(r.id);
            const pct = cap > 0 ? Math.max(0, Math.min(100, (v / cap) * 100)) : 0;
            const cls = v <= 0 ? 'zero' : (rate < 0 ? 'down' : 'up');
            return `<div class="srow ${cls}">
                <span class="si">${ic(resIcon[r.id] || 'star', 16)}</span>
                <b>${esc(r.name)}</b>
                <em>${Math.floor(v)}<i>/${cap}</i></em>
                <u class="rate ${rate < 0 ? 'neg' : ''}">${rate >= 0 ? '+' : ''}${rate.toFixed(1)}</u>
                <div class="sbar"><div style="width:${pct}%"></div></div>
            </div>`;
        }).join('');

        /* 二、人丁与武备 */
        const popCap = s.population.capacity();
        const ration = s.resource.ration;
        const pplRows = [
            ['pop', '人口', `${st.population.total}`, `上限 ${popCap}　可劳 ${s.population.ableFree}`],
            ['soldier', '乡勇', `${st.population.soldiers}`, s.military.totalUnits > 0 ? `成军 ${s.military.totalUnits} 人` : '尚未成军'],
            ['refugee', '在途流民', `${st.population.pendingRefugees || 0}`, st.population.pendingRefugees ? '将至寨门' : '无人来投'],
            ['morale', '士气', `${Math.round(st.morale)}`, st.morale >= 70 ? '用命' : st.morale >= 40 ? '安堵' : st.morale >= 20 ? '浮动' : '溃散在即'],
            ['ration', '口粮配给', `${esc(ration ? ration.name : '—')}`, ration ? esc(ration.desc || '') : ''],
        ].map((r) => `<div class="srow plain">
                <span class="si">${ic(String(r[0]), 16)}</span><b>${esc(String(r[1]))}</b>
                <em>${esc(String(r[2]))}</em><u>${esc(String(r[3]))}</u></div>`).join('');

        /* 三、火器：弹药是全局的，不可再生 */
        const left = s.ammo.totalLeft();
        const total = s.ammo.totalCarried();
        const noise = Math.round(st.noise || 0);
        const noiseLevel = noise >= 60 ? '敌军云集' : noise >= 30 ? '山谷皆闻' : noise > 0 ? '隐隐可闻' : '寂静';
        const ammoRows = s.ammo.list().map((p) => {
            const pct = p.total > 0 ? (p.left / p.total) * 100 : 0;
            return `<div class="srow ${p.left <= 0 ? 'zero' : 'up'}">
                <span class="si">${ic('ammo', 16)}</span><b>${esc(p.name)}</b>
                <em>${p.left}<i>/${p.total}</i></em>
                <u>${p.left <= 0 ? '已尽' : '可用'}</u>
                <div class="sbar"><div style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>
            </div>`;
        }).join('');

        /* 四、名望与形势 */
        const renown = s.renown;
        const b = st.battle;
        const nextRaid = b.active ? `正在攻城 · ${b.waveName}`
            : b.warningHoursLeft > 0 ? `约 ${Math.ceil(b.warningHoursLeft)} 时辰后`
            : `第 ${st.time.day} 日 · 尚无警讯`;
        const worldRows = [
            ['renown', '声望', `${Math.round(st.renown)}`, `${renown.levelName()}　${renown.levelDesc()}`],
            ['hour', '时辰', `${esc(t.eraName)}${t.reignYear}年`, `${esc(t.seasonName)}　第${st.time.day}日 ${esc(t.hourText)}${t.isNight ? ' 夜' : ''}`],
            ['scout', '视野', `${this._renderer.proj.levelName()}`, `已探明 ${Math.round(this._renderer.fog.exploredRatio * 100)}%`],
            ['warn', '敌情', b.active ? '临城' : (b.warningHoursLeft > 0 ? '将至' : '暂安'), nextRaid],
        ].map((r) => `<div class="srow plain">
                <span class="si">${ic(String(r[0]), 16)}</span><b>${esc(String(r[1]))}</b>
                <em>${esc(String(r[2]))}</em><u>${esc(String(r[3]))}</u></div>`).join('');

        return `
        <div class="banner stat-head">
            <div>${ic('camp', 22)}<span><b>${esc(st.campName)}</b><i>${esc(t.eraName)}${t.reignYear}年 · ${esc(t.seasonName)} · 第${st.time.day}日</i></span></div>
            <button data-act="closePanel">${ic('close', 13)}收起</button>
        </div>

        <div class="sub">${ic('granary', 13)} 钱粮物资 <i class="hint">每时辰增减标在右侧</i></div>
        <div class="slist">${resRows}</div>

        <div class="sub">${ic('pop', 13)} 人丁与武备</div>
        <div class="slist">${pplRows}</div>

        <div class="sub">${ic('ammo', 13)} 火器 <i class="hint">穿越带来多少就是多少，不可再生</i></div>
        <div class="slist">${ammoRows}
            <div class="srow ${left <= 0 ? 'zero' : 'up'}">
                <span class="si">${ic('ammo', 16)}</span><b>全局弹药</b>
                <em>${left}<i>/${total}</i></em><u>${left <= 0 ? '已尽，枪只能当棍使' : '共用一个总数'}</u>
                <div class="sbar hot"><div style="width:${total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0}%"></div></div>
            </div>
            <div class="srow plain ${noise >= 30 ? 'zero' : ''}">
                <span class="si">${ic('noise', 16)}</span><b>枪声</b>
                <em>${noise}</em><u>${noiseLevel}　开枪即涨，涨则引敌</u></div>
        </div>

        <div class="sub">${ic('renown', 13)} 名望与形势</div>
        <div class="slist">${worldRows}</div>

        <div class="sub">${ic('ration', 13)} 口粮配给</div>
        <div class="btns">${s.resource.listRations().map((r) =>
            `<button data-act="ration" data-a="${esc(r.id)}" class="${st.ration === r.id ? 'on' : ''}">${esc(r.name)}<i>${esc(r.desc || '')}</i></button>`).join('')}</div>
        `;
    }

    private _renderAlert(): void {
        const c = this._game.ctx;
        const b = c.state.battle;
        const el = document.getElementById('alertbar')!;
        if (b.active) {
            el.className = 'alert-bar on';
            el.innerHTML = `${ic('warn', 15)}<b>攻城 · ${esc(b.waveName)}</b>
                <span>寨门 ${Math.round(b.gateHp)}/${b.gateMaxHp}　内寨 ${Math.round(b.campHp)}/${b.campMaxHp}</span>
                <button data-act="resolve">${ic('guard', 14)}守城结算</button>`;
        } else if (b.warningHoursLeft > 0) {
            el.className = 'alert-bar warn';
            el.innerHTML = `${ic('warn', 15)}<b>敌军将至</b><span>约 ${Math.ceil(b.warningHoursLeft)} 时辰后抵达</span>`;
        } else {
            el.className = 'alert-bar';
            el.innerHTML = '';
        }
    }

    private _renderSideCtrl(): void {
        document.getElementById('sidectrl')!.innerHTML = '';
        // 视角五件与开关三件分为两组，空间不足时后者可被收起而不影响操作
        document.getElementById('zoomctrl')!.innerHTML =
            `<button data-act="zoomIn" title="放大">${ic('plus', 16)}</button>
             <button data-act="zoomOut" title="缩小">${ic('minus', 16)}</button>
             <button data-act="rotL" title="左旋">${ic('rotate', 16)}</button>
             <button data-act="rotR" title="右旋">${ic('rotate', 16)}</button>
             <button data-act="resetCam" title="回中">${ic('home', 16)}</button>`;
        document.getElementById('zoomutil')!.innerHTML =
            `<button data-act="toggleFog" class="${this._renderer.fog.enabled ? 'on' : ''}" title="战争迷雾">${ic('fog', 16)}</button>
             <button data-act="toggleLabels" class="${this._renderer.labels.enabled ? 'on' : ''}" title="名牌">${ic('map', 16)}</button>
             <button data-act="help" title="玩法">${ic('help', 16)}</button>`;
    }

    /** 右下角圆形指令图标盘 —— 取代原来的文字页签 */
    private _renderCluster(): void {
        const c = this._game.ctx;
        const st = c.state;
        const entries: { id: Panel; icon: string; name: string; badge?: string }[] = [
            { id: 'status', icon: 'status', name: '属性' },
            { id: 'build', icon: 'build', name: '营造', badge: st.buildQueue.length ? String(st.buildQueue.length) : '' },
            { id: 'tech', icon: 'tech', name: '科技', badge: c.state.research ? '研' : '' },
            { id: 'military', icon: 'sword', name: '军械' },
            { id: 'people', icon: 'people', name: '人口', badge: st.npcs.filter((n) => n.alive && c.idx.npc.get(n.defId) && c.systems.quest.questsOfNpc(n.defId).some((q) => q.canAccept)).length ? '!' : '' },
            { id: 'squad', icon: 'squad', name: '小队' },
            { id: 'ending', icon: 'renown', name: '大势' },
            { id: 'log', icon: 'log', name: '日志', badge: st.battle.active ? '!' : '' },
        ];
        const main = entries.map((e) =>
            `<button class="cmd ${this._panel === e.id ? 'on' : ''}" data-act="panel" data-a="${e.id}">
                ${ic(e.icon, 21)}<s>${e.name}</s>${e.badge ? `<u>${esc(e.badge)}</u>` : ''}</button>`).join('');
        const util =
            `<button class="cmd sm" data-act="save" title="存档">${ic('save', 17)}<s>存</s></button>
             <button class="cmd sm" data-act="load" title="读档">${ic('load', 17)}<s>读</s></button>
             <button class="cmd sm ${this._confirmNew ? 'warn' : ''}" data-act="new" title="重开">${ic('reset', 17)}<s>${this._confirmNew ? '确认' : '重开'}</s></button>`;
        document.getElementById('cluster')!.innerHTML = `<div class="cmd-main">${main}</div><div class="cmd-util">${util}</div>`;
    }

    private _renderTimeBar(): void {
        const b = this._game.ctx.state.battle;
        document.getElementById('timebar')!.innerHTML =
            `<button data-act="hour">${ic('hour', 15)}时辰</button>
             <button data-act="morning">${ic('sun', 15)}守到天明</button>
             <button data-act="day">${ic('ration', 15)}一日</button>
             <button data-act="auto" class="${this._auto ? 'on' : ''}">${ic(this._auto ? 'pause' : 'auto', 15)}${this._auto ? '停' : '自动'}</button>
             ${b.active ? `<button data-act="resolve" class="warn">${ic('guard', 15)}结算</button>` : ''}`;
    }

    /** 战术盘：攻城时列出 squad.json 的六种战术，冷却与消耗皆来自真实系统 */
    private _renderTactics(): void {
        const el = document.getElementById('tactics')!;
        const c = this._game.ctx;
        if (!c.state.battle.active) { el.className = 'tactics'; el.innerHTML = ''; return; }
        const bm = c.systems.battleMgr as unknown as {
            tactics: { list(): { def: { id: string; name: string; desc: string; cooldownSec?: number; arrowCost?: number; cost?: Record<string, number> }; available: boolean; reason: string }[] };
        };
        let list: { def: { id: string; name: string; desc: string; cooldownSec?: number; arrowCost?: number; cost?: Record<string, number> }; available: boolean; reason: string }[] = [];
        try { list = bm.tactics.list(); } catch { list = []; }
        el.className = 'tactics on';
        el.innerHTML = `<div class="th">${ic('sword', 14)}<b>守城战术</b></div><div class="tgrid">` + list.map((v) => {
            const d = v.def;
            const sub = v.available
                ? (d.arrowCost ? `耗箭 ${d.arrowCost}` : d.cost ? Object.keys(d.cost).map((k) => `${resName(c, k)} ${d.cost![k]}`).join(' ') : d.cooldownSec ? `冷却 ${d.cooldownSec} 时辰` : '无消耗')
                : v.reason;
            return `<button class="tac ${v.available ? '' : 'off'} ${d.id === 'firearm' ? 'danger' : ''}"
                ${v.available ? `data-act="tactic" data-a="${esc(d.id)}"` : ''} title="${esc(d.desc)}">
                ${ic(tacticIcon(d.id), 19)}<s>${esc(d.name)}</s><u>${esc(sub)}</u></button>`;
        }).join('') + '</div>';
    }

    /** 待下令提示条 */
    private _renderOrderHint(): void {
        const el = document.getElementById('orderhint')!;
        const o = this._view.pendingOrder;
        if (o) {
            el.className = 'order-hint on';
            el.innerHTML = `${ic('march', 15)}<b>为${o.group === 'squad' ? '特战小队' : '乡勇'}${o.kind === 'march' ? '指定行军落点' : '指定驻守之处'}</b>
                <span>点地图任意处</span><button data-act="cancelOrder">${ic('close', 13)}取消</button>`;
        } else if (this._view.buildMode) {
            el.className = 'order-hint on';
            el.innerHTML = `${ic('build', 15)}<b>营造模式</b><span>点寨中空地修筑</span>
                <button data-act="buildMode">${ic('close', 13)}退出</button>`;
        } else {
            el.className = 'order-hint';
            el.innerHTML = '';
        }
    }

    /* -------------------------------------------------- 面板（图标网格） */

    private _renderSheet(): void {
        const el = document.getElementById('sheet')!;
        if (this._panel === 'none') { el.className = 'sheet'; el.innerHTML = ''; return; }
        el.className = 'sheet on';
        const c = this._game.ctx;
        const s = c.systems;
        const st = c.state;
        let title = '';
        let icon = 'info';
        let body = '';

        if (this._panel === 'status') {
            title = '寨中属性'; icon = 'status';
            body = this._statusPanel();
        } else if (this._panel === 'build') {
            title = '营造'; icon = 'build';
            const queue = st.buildQueue.length
                ? `<div class="sub">${ic('hour', 13)} 营造中</div><div class="tiles">` + st.buildQueue.map((q) => {
                    const d = c.idx.building.get(q.defId);
                    const r = Math.max(0, Math.min(1, q.progress / q.total));
                    return `<div class="tile q"><div class="ti">${ic(buildIcon(q.defId), 24)}</div>
                        <b>${esc(d ? d.name : q.defId)}</b>
                        <div class="pb"><div style="width:${r * 100}%"></div></div>
                        <em>${Math.floor(r * 100)}%</em></div>`;
                }).join('') + '</div>'
                : '';
            const mode = `<div class="banner ${this._view.buildMode ? 'on' : ''}">
                <div>${ic('build', 20)}<span><b>在地块上直接修筑</b><i>开启后，点寨中空地弹出营造轮盘</i></span></div>
                <button data-act="buildMode" class="${this._view.buildMode ? 'on' : ''}">${this._view.buildMode ? '退出营造模式' : '进入营造模式'}</button></div>`;
            const tiles = s.building.allOptions().map((o) => {
                const can = o.canBuild;
                return `<div class="tile ${can ? '' : 'off'}" ${can ? `data-act="buildMode" data-a="${esc(o.def.id)}"` : ''}>
                    <div class="ti">${ic(buildIcon(o.def.id), 26)}</div>
                    <b>${esc(o.def.name)}${o.isUpgrade ? ' ↑' : ''}</b>
                    <i>${esc(o.def.desc.slice(0, 16))}</i>
                    <em>${esc(s.resource.costText(o.cost))}</em>
                    <em>${Math.round(o.seconds)} 时辰</em>
                    ${can ? '' : `<span class="why">${esc(o.reason)}</span>`}</div>`;
            }).join('');
            body = mode + queue + `<div class="sub">${ic('wall', 13)} 可造 · 篱笆 → 夯土墙 → 石堡</div><div class="tiles">${tiles}</div>`;

        } else if (this._panel === 'tech') {
            title = '科技'; icon = 'tech';
            body = `<div class="banner"><div>${ic('lock', 20)}<span><b>上限：${esc(c.cfg.balance.tech.eraCapName)}</b><i>不出明代手工业之物</i></span></div></div>` + this._techTree();

        } else if (this._panel === 'military') {
            title = '军械'; icon = 'sword';
            const own = s.military.composition();
            const ownTiles = own.length ? own.map((u) =>
                `<div class="tile own"><div class="ti">${ic('shield', 24)}</div><b>${esc(u.def.name)}</b><em>${u.count} 人</em></div>`).join('')
                : '<div class="why">尚无乡勇，先在校场编练。</div>';
            const queue = st.trainQueue.length ? `<div class="sub">${ic('hour', 13)} 编练中</div><div class="tiles">` +
                st.trainQueue.map((q) => {
                    const d = c.idx.unit.get(q.defId);
                    const r = Math.max(0, Math.min(1, q.progress / q.total));
                    return `<div class="tile q"><div class="ti">${ic('train', 24)}</div><b>${esc(d ? d.name : q.defId)}</b>
                        <div class="pb"><div style="width:${r * 100}%"></div></div></div>`;
                }).join('') + '</div>' : '';
            const opts = s.military.trainOptions().map((o) =>
                `<div class="tile ${o.can ? '' : 'off'}" ${o.can ? `data-act="train" data-a="${esc(o.def.id)}"` : ''}>
                    <div class="ti">${ic(unitIcon(o.def.id), 26)}</div><b>${esc(o.def.name)}</b>
                    <i>${esc(o.def.desc.slice(0, 16))}</i>
                    <em>${esc(s.resource.costText(o.cost))}</em><em>${Math.round(o.hours)} 时辰</em>
                    ${o.can ? '' : `<span class="why">${esc(o.reason)}</span>`}</div>`).join('');
            body = `<div class="banner"><div>${ic('shield', 20)}<span><b>战力 ${Math.round(s.military.power())}　城防 ${Math.round(s.building.defenseValue)}</b><i>弓弩陷阱为主，火器为底牌</i></span></div></div>`
                + `<div class="sub">${ic('squad', 13)} 现有</div><div class="tiles">${ownTiles}</div>` + queue
                + `<div class="sub">${ic('train', 13)} 编练</div><div class="tiles">${opts}</div>`
                + this._counterPanel()
                + `<div class="sub">${ic('march', 13)} 调遣</div><div class="btns">
                    <button data-act="orderMarch" data-a="militia">${ic('march', 15)}令乡勇行军</button>
                    <button data-act="orderGuard" data-a="militia">${ic('guard', 15)}就地驻守</button>
                    <button data-act="orderRecall" data-a="militia">${ic('back', 15)}撤回校场</button></div>`;

        } else if (this._panel === 'people') {
            title = '人口'; icon = 'people';
            const rations = s.resource.listRations().map((r) =>
                `<button data-act="ration" data-a="${esc(r.id)}" class="${st.ration === r.id ? 'on' : ''}">${ic('ration', 15)}${esc(r.name)}</button>`).join('');
            const npcs = st.npcs.map((n) => {
                const def = c.idx.npc.get(n.defId) as unknown as NpcDefLite | undefined;
                const best = bestSkill(def);
                const level = affinityLevelName(c, n.affinity);
                const chain = def && def.deathChain && def.deathChain.length
                    ? def.deathChain.filter((e) => e.type === 'morale' || e.type === 'craftSpeed' || e.type === 'endingScore').length
                    : 0;
                return `<div class="tile npc ${n.alive ? '' : 'off'}" data-act="talk" data-a="${esc(n.uid)}">
                    <div class="ti">${ic(npcIcon(n.defId), 24)}</div>
                    <b>${esc(n.name)}</b><i>${esc(n.role)}</i>
                    <em class="aff">${esc(level)} ${Math.round(n.affinity)}</em>
                    ${best ? `<em class="skill">${esc(best[0])} ${best[1]}</em>` : ''}
                    ${n.alive
                        ? `<span class="beh">${esc(this._behName(n.behavior))}</span>`
                        : `<span class="why">${esc(n.deathReason || '亡故')}</span>`}
                    ${!n.alive && chain ? `<span class="why">连锁 ${chain} 项</span>` : ''}</div>`;
            }).join('');
            // state.quests 是 { 任务id: 运行状态 } 字典，不是数组
            // 任务链：显示当前步骤与进度，条件来自 quests.json 的 steps
            const quests = Object.keys(st.quests).map((qid) => {
                const rt = st.quests[qid] as unknown as { status: string; step?: number };
                if (!rt || (rt.status !== 'active' && rt.status !== 'completed')) return '';
                const def = c.idx.quest.get(qid) as unknown as { name: string; steps?: { desc?: string }[] } | undefined;
                const steps = def && def.steps ? def.steps : [];
                const idx = Math.max(0, Math.min(steps.length - 1, rt.step || 0));
                const stepDesc = steps[idx] && steps[idx].desc ? steps[idx].desc : '';
                const ratio = steps.length ? Math.max(0, Math.min(1, ((rt.step || 0) + (rt.status === 'completed' ? 1 : 0)) / steps.length)) : (rt.status === 'completed' ? 1 : 0);
                return `<div class="qrow ${esc(rt.status)}">
                    <div><b>${esc(def ? def.name : qid)}</b>
                        <i>${esc(rt.status === 'completed' ? '已办成，可去复命' : (stepDesc || '进行中'))}</i></div>
                    <span>${steps.length ? `${(rt.step || 0) + (rt.status === 'completed' ? 1 : 0)}/${steps.length}` : esc(rt.status === 'completed' ? '可复命' : '进行中')}</span>
                    <div class="pb"><div style="width:${ratio * 100}%"></div></div></div>`;
            }).filter((x) => x).join('');
            body = `<div class="banner"><div>${ic('people', 20)}<span><b>人口 ${st.population.total}（丁壮 ${st.population.able}）　上限 ${s.population.capacity()}</b><i>流民来投，寨中方有人烟</i></span></div>
                    <button data-act="refugee">${ic('refugee', 15)}招抚流民</button></div>`
                + `<div class="sub">${ic('ration', 13)} 口粮配给 <i class="hint">亦在「属性」面板中</i></div><div class="btns">${rations}</div>`
                + `<div class="sub">${ic('talk', 13)} 寨中人物（点卡片即交谈）</div><div class="tiles">${npcs}</div>`
                + (quests ? `<div class="sub">${ic('quest', 13)} 任务</div>${quests}` : '');

        } else if (this._panel === 'squad') {
            title = '小队'; icon = 'squad';
            const rule = `<div class="banner warn"><div>${ic('warn', 20)}<span><b>枪是底牌</b><i>${esc(c.cfg.squad.rules.desc)}</i></span></div></div>`;
            const ammoTiles = s.ammo.list().map((p) =>
                `<div class="tile ${p.left > 0 ? '' : 'gone'}"><div class="ti">${ic('ammo', 24)}</div>
                    <b>${esc(p.name)}</b><em class="big">${p.left}<s>/${p.total}</s></em>
                    <div class="pb"><div style="width:${p.total > 0 ? (p.left / p.total) * 100 : 0}%"></div></div>
                    <i>已用 ${p.used}</i></div>`).join('');
            const members = st.squad.map((m) => {
                const op = c.idx.operator.get(m.id);
                const w = c.idx.weapon.get(m.weapon);
                return `<div class="tile op ${m.alive ? '' : 'off'}">
                    <div class="ti">${ic('squad', 24)}</div>
                    <b>${esc(op ? op.name : m.id)}</b><i>${esc(op ? op.codename : '')}</i>
                    <em>${esc(w ? w.name : '')}</em>
                    <em>歼敌 ${m.kills}</em>
                    <div class="pb hp"><div style="width:${(m.hp / Math.max(1, m.maxHp)) * 100}%"></div></div>
                    ${m.alive ? `<button data-act="fireUnit" data-a="${esc(m.id)}" class="danger">${ic('fire', 13)}开火</button>` : '<span class="why">阵亡</span>'}</div>`;
            }).join('');
            body = rule + `<div class="sub">${ic('ammo', 13)} 全局弹药 · 用一发少一发</div><div class="tiles">${ammoTiles}</div>`
                + `<div class="sub">${ic('squad', 13)} 五人</div><div class="tiles">${members}</div>`
                + `<div class="btns">
                    <button data-act="orderMarch" data-a="squad">${ic('march', 15)}令小队行军</button>
                    <button data-act="orderGuard" data-a="squad">${ic('guard', 15)}就地驻守</button>
                    <button data-act="orderRecall" data-a="squad">${ic('back', 15)}撤回聚义堂</button>
                    <button data-act="volley" class="danger">${ic('fire', 15)}全队齐射</button></div>`;

        } else if (this._panel === 'ending') {
            title = '大势'; icon = 'renown';
            body = this._endingPanel();
        } else if (this._panel === 'log') {
            title = '日志'; icon = 'log';
            const b = st.battle;
            const bat = b.active || b.warningHoursLeft > 0
                ? `<div class="banner warn"><div>${ic('warn', 20)}<span><b>${b.active ? '攻城 · ' + esc(b.waveName) : '敌军将至'}</b>
                    <i>寨门 ${Math.round(b.gateHp)}/${b.gateMaxHp}　内寨 ${Math.round(b.campHp)}/${b.campMaxHp}</i></span></div>
                    ${b.active ? `<button data-act="resolve">${ic('guard', 15)}守城结算</button>` : ''}</div>` : '';
            const lines = st.logs.slice(-40).reverse().map((l) =>
                `<div class="log k-${esc(l.kind)}"><t>第${l.day}日</t>${esc(l.text)}</div>`).join('');
            const stats = `<div class="statgrid">
                <span>收流民 <b>${st.stats.refugeesTaken || 0}</b></span>
                <span>歼敌 <b>${st.stats.kills || 0}</b></span>
                <span>守城 <b>${st.stats.battlesWon || 0}</b></span>
                <span>耗弹 <b>${s.ammo.totalCarried() - s.ammo.totalLeft()}</b></span></div>`;
            body = bat + stats + `<div class="sub">${ic('log', 13)} 寨中记事</div><div class="logs">${lines || '<div class="why">尚无记载。</div>'}</div>`;
        }

        el.innerHTML = `<div class="sh">${ic(icon, 18)}<b>${esc(title)}</b>
                <button data-act="closePanel">${ic('close', 16)}</button></div>
            <div class="sb">${body}</div>`;
    }

    /** 兵种克制：units.json 的 counters / weakTo，与当前来犯敌军对照 */
    private _counterPanel(): string {
        const c = this._game.ctx;
        const st = c.state;
        const rows: string[] = [];
        for (const uid in st.units) {
            const n = st.units[uid];
            if (n <= 0) continue;
            const def = c.idx.unit.get(uid) as unknown as { name: string; counters?: string[]; weakTo?: string[]; ranged?: boolean; desc: string };
            if (!def) continue;
            rows.push(`<div class="crow"><b>${esc(def.name)}<i>${n}</i></b>
                ${def.counters && def.counters.length ? `<em class="good">克 ${esc(def.counters.map(enemyKindName).join('·'))}</em>` : ''}
                ${def.weakTo && def.weakTo.length ? `<em class="bad">畏 ${esc(def.weakTo.map(enemyKindName).join('·'))}</em>` : ''}</div>`);
        }
        // 当前来袭敌军的兵种构成，据以提示该出什么
        let threat = '';
        if (st.battle.active) {
            const wave = c.idx.wave.get(st.battle.waveId);
            if (wave) {
                const kinds = wave.compose.map((x) => {
                    const e = c.idx.enemy.get(x.enemy);
                    return e ? `${e.name}×${x.count}` : x.enemy;
                }).join('　');
                threat = `<div class="banner warn"><div>${ic('warn', 20)}<span><b>来犯：${esc(wave.name)}</b><i>${esc(kinds)}</i></span></div></div>`;
            }
        }
        if (!rows.length && !threat) return '';
        return threat + (rows.length ? `<div class="sub">${ic('bow', 13)} 兵种克制</div><div class="counters">${rows.join('')}</div>` : '');
    }

    /** 大势：四条结局之路的进度与所需条件，数据来自 EndingSystem.evaluateAll() */
    private _endingPanel(): string {
        const c = this._game.ctx;
        const s = c.systems;
        let checks: { def: { id: string; name: string; title?: string; text?: string }; ok: boolean; score: number; threshold: number; missing?: string[] }[] = [];
        try { checks = s.ending.evaluateAll() as never; } catch { checks = []; }
        const rows = checks.map((ck) => {
            const prog = s.ending.progressOf(ck.def.id);
            const ratio = prog.threshold > 0 ? Math.max(0, Math.min(1, prog.score / prog.threshold)) : (prog.ok ? 1 : 0);
            const need = (ck.missing || []).slice(0, 5).map((m) => `<li>${esc(m)}</li>`).join('');
            return `<div class="ero ${prog.ok ? 'ok' : ''}">
                <div class="eh">${ic(endingIcon(ck.def.id), 20)}<b>${esc(ck.def.name)}</b>
                    <em>${esc(ck.def.title || '')}</em>
                    <span>${prog.ok ? '条件已足' : `${prog.score}/${prog.threshold}`}</span></div>
                <div class="pb"><div style="width:${ratio * 100}%"></div></div>
                ${need ? `<ul class="need">${need}</ul>` : ''}</div>`;
        }).join('');

        /* 势力：明 / 后金 / 流民 / 商户四方好感 */
        const facs = (c.cfg as unknown as { resources: { factions: { id: string; name: string; desc?: string }[] } }).resources;
        const facRows = (facs && facs.factions ? facs.factions : []).map((f) => {
            const v = s.renown.faction(f.id);
            return `<div class="frow"><b>${esc(f.name)}</b>
                <div class="pb fac"><div style="width:${Math.max(0, Math.min(100, (v + 100) / 2))}%"></div><i style="left:50%"></i></div>
                <span>${esc(s.renown.factionText(f.id))} ${Math.round(v)}</span></div>`;
        }).join('');

        return `<div class="banner"><div>${ic('renown', 20)}<span><b>声望 ${Math.round(s.renown.value)}　${esc(s.renown.levelName())}</b>
                <i>${esc(s.renown.levelDesc())}</i></span></div></div>`
            + `<div class="sub">${ic('star', 13)} 四条路 · 扶明 / 割据 / 出海 / 覆灭</div>${rows}`
            + (facRows ? `<div class="sub">${ic('people', 13)} 四方归属</div>${facRows}` : '');
    }

    /** 科技树：按层绘制，节点之间连线，状态三色。 */
    private _techTree(): string {
        const c = this._game.ctx;
        const s = c.systems;
        const all = s.tech.listAll();
        // 按 tier 分层
        const tiers: { [k: number]: typeof all } = {};
        for (const t of all) {
            const tier = (t.def as unknown as { tier?: number }).tier || 1;
            (tiers[tier] = tiers[tier] || []).push(t);
        }
        const keys = Object.keys(tiers).map(Number).sort((a, b) => a - b);
        const rows = keys.map((k, ri) => {
            const nodes = tiers[k].map((t) => {
                const beyond = s.tech.isBeyondEra(t.def);
                const cls = t.researched ? 'done' : t.researching ? 'doing' : t.available ? 'open' : 'lock';
                const pre = ((t.def as unknown as { requires?: string[] }).requires || [])
                    .map((r) => { const d = c.idx.tech.get(r); return d ? d.name : r; });
                let foot: string;
                if (t.researched) foot = `<span class="ok">${ic('check', 12)}已得</span>`;
                else if (t.researching) foot = `<span class="ok">研制中 ${Math.floor(t.progress * 100)}%</span><div class="pb"><div style="width:${t.progress * 100}%"></div></div>`;
                else if (t.available) foot = `<button data-act="research" data-a="${esc(t.def.id)}">${ic('tech', 12)}研制</button>`;
                else foot = `<span class="why">${esc(beyond ? '超出时代' : t.reason)}</span>`;
                return `<div class="tnode ${cls}">
                    <div class="ti">${ic(techIcon(t.def.id), 22)}</div>
                    <b>${esc(t.def.name)}</b>
                    <i>${esc(t.def.desc.slice(0, 14))}</i>
                    ${pre.length ? `<em class="pre">承 ${esc(pre.join('·'))}</em>` : ''}
                    <em>${esc(s.resource.costText(t.def.cost))}</em>
                    ${foot}</div>`;
            }).join('');
            const arrow = ri < keys.length - 1 ? `<div class="tarrow">${ic('upgrade', 15)}</div>` : '';
            return `<div class="trow">${nodes}</div>${arrow}`;
        }).join('');
        return `<div class="tree">${rows}</div>`;
    }

    private _renderCard(): void {
        const el = document.getElementById('card')!;
        const card = this._selectedCard;
        if (!card) { el.className = 'card'; el.innerHTML = ''; return; }
        el.className = 'card on';
        const acts = card.actions.map((a) =>
            `<button data-act="${esc(a.act)}" data-a="${esc(a.a || '')}" data-b="${esc(a.b || '')}">${a.icon ? ic(a.icon, 13) : ''}${esc(a.label)}</button>`).join('');
        el.innerHTML = `<div class="ch"><b>${esc(card.name)}</b>
                <button data-act="deselect">${ic('close', 14)}</button></div>
            <p>${esc(card.desc)}</p>
            ${acts ? `<div class="ca">${acts}</div>` : ''}`;
    }

    private _renderToasts(): void {
        const now = Date.now();
        const list = this._game.toasts.filter((t) => now - t.t < 3600).slice(-4);
        document.getElementById('toasts')!.innerHTML = list.map((t) =>
            `<div class="toast k-${esc(t.kind)}">${esc(t.text)}</div>`).join('');
    }

    private _renderModal(): void {
        const el = document.getElementById('modal')!;
        const ev = this._game.pendingEvent;
        if (!ev) { el.className = 'modal'; el.innerHTML = ''; return; }
        el.className = 'modal on';
        const c = this._game.ctx;
        const choices = c.systems.event.availableChoices();
        const chs = choices.map((x, i) =>
            `<button data-act="choose" data-a="${i}" class="${x.enabled ? '' : 'dis'}">${esc(x.choice.text)}${x.hint ? `<i>${esc(x.hint)}</i>` : ''}</button>`).join('');
        el.innerHTML = `<div class="dlg">
            <div class="ev-h">${ic('quest', 18)}<b>${esc(ev.title)}</b></div>
            <p>${esc(ev.text)}</p>
            <div class="chs">${chs}</div>
            <button class="dis" data-act="dismiss">暂且按下</button></div>`;
    }

    private _renderEnding(): void {
        const el = document.getElementById('ending')!;
        const id = this._game.endingId;
        if (!id) { el.className = 'ending'; el.innerHTML = ''; return; }
        el.className = 'ending on';
        const c = this._game.ctx;
        const def = c.idx.ending.get(id);
        const st = c.state;
        const bad = id === 'ending_fumie';
        el.innerHTML = `<div class="box ${bad ? 'bad' : ''}">
            <div class="es">${ic(bad ? 'warn' : 'star', 40)}</div>
            <h2>${esc(def ? def.name : id)}</h2>
            <p>${esc(def ? def.text : '')}</p>
            <div class="nums">
              <span>坚守 <b>${st.time.day}</b> 日</span>
              <span>人口 <b>${st.population.total}</b></span>
              <span>声望 <b>${Math.round(st.renown)}</b></span>
              <span>耗弹 <b>${c.systems.ammo.totalCarried() - c.systems.ammo.totalLeft()}</b></span>
            </div>
            <button data-act="restart">${ic('reset', 16)}再守一次</button></div>`;
    }

    /** 好感层级名取自 npcs.json 的 affinityLevels */
    private _affName(v: number): string { return affinityLevelName(this._game.ctx, v); }
    private _behName(b: string): string {
        return b === 'idle' ? '空闲' : b === 'work' ? '劳作' : b === 'patrol' ? '巡逻' : b === 'alert' ? '警戒' : b === 'flee' ? '逃跑' : b === 'fight' ? '战斗' : b;
    }

    /** 低频刷新：自动推进、提示过期、状态同步 */
    public tick(): void {
        const now = Date.now();
        if (this._confirmNew && now - this._confirmNewT > 4000) this._confirmNew = false;
        if (this._auto && !this._game.pendingEvent && !this._game.endingId) {
            const ok = this._game.stepHour();
            if (!ok) this._auto = false;
            this._view.syncActors();
            this._view.rebuildScene();
        }
        /* 地图菜单悬停高亮 */
        const menu = this._renderer.menu;
        if (menu.isOpen) {
            const it = menu.hitTest(this._lastPt[0], this._lastPt[1]);
            menu.hoverId = it ? it.id : '';
        }
        if (this._game.toasts.some((t) => now - t.t > 3600)) {
            this._game.toasts = this._game.toasts.filter((t) => now - t.t <= 3600);
        }
        this.render();
    }
}

/* ---------------------------------------------------------------- 图标映射 */

function unitIcon(id: string): string {
    if (id.indexOf('spear') >= 0) return 'sword';
    if (id.indexOf('blade') >= 0) return 'sword';
    if (id.indexOf('archer') >= 0) return 'bow';
    if (id.indexOf('crossbow') >= 0) return 'bow';
    if (id.indexOf('cannon') >= 0) return 'cannon';
    return 'shield';
}

function npcIcon(defId: string): string {
    const k = defId.replace('npc_', '');
    return k === 'smith' ? 'smith' : k === 'healer' ? 'heal' : k === 'steward' ? 'log'
        : k === 'drill' ? 'train' : k === 'farmer' ? 'farm' : k === 'scholar' ? 'tech'
            : k === 'centurion' ? 'shield' : k === 'horsedealer' ? 'market' : k === 'jinchief' ? 'warn' : 'people';
}

function tacticIcon(id: string): string {
    return id === 'hold' ? 'guard' : id === 'volley' ? 'bow' : id === 'trap_fire' ? 'fire'
        : id === 'sally' ? 'march' : id === 'firearm' ? 'rifle' : id === 'retreat' ? 'back' : 'sword';
}
function tacticName(c: { idx: { tactic: Map<string, { name: string }> } }, id: string): string {
    const d = c.idx.tactic.get(id);
    return d ? d.name : id;
}
function resName(c: { idx: { resource: Map<string, { name: string }> } }, id: string): string {
    const d = c.idx.resource.get(id);
    return d ? d.name : id;
}
function endingIcon(id: string): string {
    return id === 'ending_feiming' ? 'shield' : id === 'ending_geju' ? 'wall'
        : id === 'ending_chuhai' ? 'map' : 'warn';
}
interface NpcDefLite {
    id: string; name: string; role: string; job?: string;
    stats?: { [k: string]: number };
    deathChain?: { type: string; target?: string; value?: number }[];
    deathDesc?: string;
}
const SKILL_NAME: { [k: string]: string } = {
    craft: '工巧', combat: '武艺', medicine: '医术', farming: '农事', learning: '学问', charm: '辩才',
};
/** 取该 NPC 最擅长的一项，来自 npcs.json 的 stats */
function bestSkill(def: NpcDefLite | undefined): [string, number] | null {
    if (!def || !def.stats) return null;
    let best: [string, number] | null = null;
    for (const k in def.stats) {
        const v = def.stats[k];
        if (typeof v !== 'number') continue;
        if (!best || v > best[1]) best = [SKILL_NAME[k] || k, v];
    }
    return best;
}
/** 好感层级名取自 npcs.json 的 affinityLevels，不写死 */
function affinityLevelName(c: { cfg: unknown }, v: number): string {
    const cfg = c.cfg as { npcs?: { affinityLevels?: { min: number; max: number; name: string }[] } };
    const lv = cfg.npcs && cfg.npcs.affinityLevels ? cfg.npcs.affinityLevels : [];
    for (const l of lv) if (v >= l.min && v <= l.max) return l.name;
    return v >= 0 ? '寻常' : '冷淡';
}

const ENEMY_KIND_NAME: { [k: string]: string } = {
    cav: '骑兵', inf: '步卒', archer: '弓手', heavy: '重甲',
};
function enemyKindName(k: string): string { return ENEMY_KIND_NAME[k] || k; }

function techIcon(id: string): string {
    if (id.indexOf('farm') >= 0 || id.indexOf('agri') >= 0) return 'farm';
    if (id.indexOf('bow') >= 0 || id.indexOf('crossbow') >= 0) return 'bow';
    if (id.indexOf('cannon') >= 0 || id.indexOf('fire') >= 0) return 'cannon';
    if (id.indexOf('wall') >= 0 || id.indexOf('fort') >= 0) return 'wall';
    if (id.indexOf('trap') >= 0 || id.indexOf('ditch') >= 0) return 'trap';
    if (id.indexOf('metal') >= 0 || id.indexOf('smith') >= 0 || id.indexOf('iron') >= 0) return 'smith';
    return 'tech';
}
