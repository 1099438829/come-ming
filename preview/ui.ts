/**
 * preview/ui.ts
 * ---------------------------------------------------------------------------
 * 图形化界面层（率土之滨式）：全屏地图 + 悬浮 HUD。
 *   顶部：年月时辰 / 七项资源 / 全局弹药计数（常驻）
 *   右侧：小地图下方为指令按钮列
 *   底部：页签抽屉（营造/科技/军械/人口/小队/日志）
 *   浮动：选中信息卡、事件弹窗、战报、提示条、结局层
 * 所有数值取自真实 GameContext，所有按钮调用真实系统。
 * ---------------------------------------------------------------------------
 */
import { PreviewGame } from './engine';
import { WorldRenderer, HitResult } from './gfx/WorldRenderer';
import { GameView } from './gfx/GameView';

type Tab = 'none' | 'build' | 'tech' | 'military' | 'people' | 'squad' | 'log';

const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export class PreviewUI {
    private _root: HTMLElement;
    private _game: PreviewGame;
    private _renderer!: WorldRenderer;
    private _view!: GameView;
    private _tab: Tab = 'none';
    private _auto = false;
    private _selectedCard: { name: string; desc: string; actions: { label: string; act: string; a?: string; b?: string }[] } | null = null;
    /** 重开需二次确认，避免误触丢档 */
    private _confirmNew = false;
    private _confirmNewT = 0;
    private _toastSeq = 0;

    constructor(root: HTMLElement, game: PreviewGame) {
        this._root = root;
        this._game = game;
    }

    /* ------------------------------------------------------------ 挂载 */

    public mount(): void {
        this._root.innerHTML = `
<div class="stage">
  <canvas id="cv"></canvas>

  <header class="hud-top">
    <div class="tl">
      <span class="seal">明</span>
      <div class="t1"><b id="campName">破山寨</b><i id="clock">—</i></div>
    </div>
    <div class="ammo-box" id="ammo"></div>
  </header>

  <div class="res-bar" id="resbar"></div>
  <div class="stat-bar" id="statbar"></div>

  <div class="alert-bar" id="alertbar"></div>

  <div class="side-ctrl" id="sidectrl"></div>
  <div class="zoom-ctrl" id="zoomctrl"></div>

  <div class="card" id="card"></div>
  <div class="toasts" id="toasts"></div>

  <nav class="dock" id="dock"></nav>
  <div class="drawer" id="drawer"></div>

  <div class="modal" id="modal"></div>
  <div class="ending" id="ending"></div>
  <div class="help" id="help"></div>
</div>`;

        const canvas = document.getElementById('cv') as HTMLCanvasElement;
        this._renderer = new WorldRenderer(canvas);
        this._view = new GameView(this._renderer, this._game);
        this._view.onMessage = (t, k) => this._toast(t, k);
        this._view.init();

        this._renderer.onPick = (h: HitResult) => this._onPick(h);
        this._renderer.onHover = (h) => { this._view.hoverInfo = h; this._view.rebuildScene(); };
        this._renderer.onFrame = (dt, t) => this._view.update(dt, t);
        this._renderer.onCamera = () => { /* 相机变化无需重建场景 */ };

        this._resize();
        window.addEventListener('resize', () => this._resize());
        this._root.addEventListener('click', this._onClick);
        this._renderer.start();

        // 把战斗结果接到画面
        this._hookEvents();
        this.render();
    }

    private _resize(): void {
        const el = this._root.querySelector('.stage') as HTMLElement;
        const r = el.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        this._renderer.resize(Math.max(200, r.width), Math.max(240, r.height), dpr);
    }

    private _hookEvents(): void {
        const c = this._game.ctx;
        c.bus.on('battle_visual_end', (result: 'victory' | 'defeat' | 'retreat') => {
            this._view.playBattleResult(result);
        }, this);
    }

    /* ------------------------------------------------------------ 交互 */

    private _onPick(h: HitResult): void {
        const info = this._view.handlePick(h);
        this._selectedCard = info;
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
            /* 指令 */
            case 'hour': this._advance(() => g.advanceHours(1)); break;
            case 'morning': this._advance(() => g.skipToMorning()); break;
            case 'day': this._advance(() => g.advanceOneDay()); break;
            case 'auto': this._auto = !this._auto; break;
            case 'resolve': g.resolveBattle(); break;

            /* 面板 */
            case 'tab': this._tab = (this._tab === a ? 'none' : a) as Tab; break;
            case 'closeTab': this._tab = 'none'; break;

            /* 玩法动作 */
            case 'build': {
                const ok = g.build(a, b);
                if (ok) {
                    const def = g.ctx.idx.building.get(b);
                    this._toast(`开始修筑「${def ? def.name : b}」`, 'build');
                    this._renderer.effects.spawnDust(this._view.slotPos(a)[0], this._view.slotPos(a)[1], 8);
                }
                this._view.pendingBuildDef = '';
                this._view.rebuildScene();
                break;
            }
            case 'buildMode': {
                this._view.buildMode = !this._view.buildMode;
                this._view.pendingBuildDef = a;
                this._selectedCard = this._view.buildMode
                    ? { name: '营造模式', desc: '点选寨中空地以修筑。拖动地图可平移，双指或滚轮缩放。', actions: [] }
                    : null;
                this._view.rebuildScene();
                break;
            }
            case 'research': if (g.research(a)) this._toast('开始研制。', 'tech'); break;
            case 'train': if (g.train(a, 1)) this._toast('开始编练。', 'military'); break;
            case 'ration': g.setRation(a); break;
            case 'refugee': g.inviteRefugees(); this._view.syncActors(); break;
            case 'quest': if (g.acceptQuest(a)) this._toast('任务已接。', 'quest'); this._view.syncActors(); break;
            case 'talk': this._talkTo(a); break;
            case 'fire': this._fire(a); break;
            case 'fireUnit': this._fireUnit(a); break;
            case 'choose': g.chooseEvent(parseInt(a, 10)); this._view.syncActors(); break;
            case 'dismiss': g.dismissEvent(); break;
            case 'deselect': this._view.clearSelection(); this._selectedCard = null; break;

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
            case 'toggleFog': this._renderer.fog.enabled = !this._renderer.fog.enabled; break;
            case 'toggleNames': this._renderer.scene.showNames = !this._renderer.scene.showNames; break;
            case 'help': this._toggleHelp(); break;

            /* 存读档 */
            case 'save': g.saveToLocal(); this._toast('已存档至本机浏览器', 'good'); break;
            case 'load': {
                if (g.loadFromLocal()) { this._view.reset(); this._toast('读档完成', 'good'); }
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
                    this._tab = 'none';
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
        const acts = qv.filter((q) => q.canAccept).map((q) => ({ label: `接下「${q.def.name}」`, act: 'quest', a: q.def.id }));
        this._selectedCard = {
            name: `${n.name} · ${n.role}`,
            desc: `${def ? def.desc : ''}　好感 ${Math.round(n.affinity)}`,
            actions: acts,
        };
        this._tab = 'people';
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
        }
        view.rebuildScene();
    }

    private _fireUnit(memberId: string): void {
        const c = this._game.ctx;
        const m = c.state.squad.find((x) => x.id === memberId);
        if (!m) return;
        this._fire(m.weapon);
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
          <p><b>操作</b><br>拖动地图平移　·　双指或滚轮缩放　·　按住 Shift 拖动旋转　·　双击复位<br>点建筑或人物可交互　·　点小地图快速移动视角</p>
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
        this._renderDock();
        this._renderDrawer();
        this._renderCard();
        this._renderToasts();
        this._renderModal();
        this._renderEnding();
    }

    private _renderTop(): void {
        const c = this._game.ctx;
        const t = c.systems.time;
        const st = c.state;
        const night = t.isNight;
        (document.getElementById('campName') as HTMLElement).textContent = st.campName;
        document.getElementById('clock')!.innerHTML =
            `${esc(c.systems.time.eraName)}${t.reignYear}年 · ${esc(t.seasonName)} · 第${st.time.day}日
             <em class="${night ? 'night' : ''}">${esc(t.hourText)}${night ? ' 夜' : ''}</em>`;

        const s = c.systems.ammo;
        const left = s.totalLeft();
        const total = s.totalCarried();
        const ratio = total > 0 ? left / total : 0;
        const pools = s.list().map((p) =>
            `<span class="${p.left <= 0 ? 'gone' : ''}">${esc(p.name)}<b>${p.left}</b></span>`).join('');
        document.getElementById('ammo')!.innerHTML =
            `<div class="ab-h">全局弹药 · 不可再生</div>
             <div class="ab-n"><b>${left}</b><i>/${total}</i></div>
             <div class="ab-bar"><div style="width:${Math.max(0, Math.min(100, ratio * 100))}%"></div></div>
             <div class="ab-p">${pools}</div>`;
    }

    private _renderRes(): void {
        const c = this._game.ctx;
        const s = c.systems.resource;
        const st = c.state;
        const items = c.cfg.resources.resources.filter((r) => r.id !== 'morale').map((r) => {
            const v = s.get(r.id);
            const rate = s.rateOf(r.id);
            const cls = v <= 0 ? 'zero' : (rate < 0 ? 'down' : 'up');
            return `<div class="ri ${cls}"><span>${esc(r.name)}</span><b>${Math.floor(v)}</b><i>${rate >= 0 ? '+' : ''}${rate.toFixed(1)}</i></div>`;
        }).join('');
        const renown = c.systems.renown;
        document.getElementById('resbar')!.innerHTML = items;
        document.getElementById('statbar')!.innerHTML =
            `<span>人口 <b>${st.population.total}</b>/<i>${c.systems.population.capacity()}</i></span>
             <span>士气 <b>${Math.round(st.morale)}</b></span>
             <span>声望 <b>${Math.round(st.renown)}</b> <i>${esc(renown.levelName())}</i></span>
             <span>乡勇 <b>${st.population.soldiers}</b></span>
             <span>视野 <b>${this._renderer.proj.levelName()}</b> ${Math.round(this._renderer.fog.exploredRatio * 100)}%</span>`;
    }

    private _renderAlert(): void {
        const c = this._game.ctx;
        const b = c.state.battle;
        const el = document.getElementById('alertbar')!;
        if (b.active) {
            el.className = 'alert-bar on';
            el.innerHTML = `<b>攻城 · ${esc(b.waveName)}</b>
                <span>寨门 ${Math.round(b.gateHp)}/${b.gateMaxHp}　内寨 ${Math.round(b.campHp)}/${b.campMaxHp}</span>
                <button data-act="resolve">守城结算</button>`;
        } else if (b.warningHoursLeft > 0) {
            el.className = 'alert-bar warn';
            el.innerHTML = `<b>敌军将至</b><span>约 ${Math.ceil(b.warningHoursLeft)} 时辰后抵达</span>`;
        } else {
            el.className = 'alert-bar';
            el.innerHTML = '';
        }
    }

    private _renderSideCtrl(): void {
        const g = this._game;
        document.getElementById('sidectrl')!.innerHTML =
            `<button data-act="hour" title="推进一个时辰">+1时辰</button>
             <button data-act="morning">守到天明</button>
             <button data-act="day">+1日</button>
             <button data-act="auto" class="${this._auto ? 'on' : ''}">${this._auto ? '■ 停' : '▶ 自动'}</button>`;
        document.getElementById('zoomctrl')!.innerHTML =
            `<button data-act="zoomIn">＋</button>
             <button data-act="zoomOut">－</button>
             <button data-act="rotL">⟲</button>
             <button data-act="rotR">⟳</button>
             <button data-act="resetCam">⌂</button>
             <button data-act="toggleNames">名</button>
             <button data-act="toggleFog">雾</button>
             <button data-act="help">?</button>`;
        void g;
    }

    private _renderDock(): void {
        const tabs: [Tab, string][] = [
            ['build', '营造'], ['tech', '科技'], ['military', '军械'],
            ['people', '人口'], ['squad', '小队'], ['log', '日志'],
        ];
        document.getElementById('dock')!.innerHTML =
            tabs.map(([id, n]) => `<button data-act="tab" data-a="${id}" class="${this._tab === id ? 'on' : ''}">${n}</button>`).join('')
            + `<button data-act="save">存档</button><button data-act="load">读档</button>`
            + `<button data-act="new" class="${this._confirmNew ? 'warn' : ''}">${this._confirmNew ? '确认重开？' : '重开'}</button>`;
    }

    private _renderDrawer(): void {
        const el = document.getElementById('drawer')!;
        if (this._tab === 'none') { el.className = 'drawer'; el.innerHTML = ''; return; }
        el.className = 'drawer on';
        const c = this._game.ctx;
        const s = c.systems;
        const st = c.state;
        let body = '';
        let title = '';

        if (this._tab === 'build') {
            title = '营造 · 篱笆 → 夯土墙 → 石堡';
            const modeBtn = `<div class="row"><div class="l"><b>在地块上直接修筑</b><i>开启后点选寨中空地即可营造</i></div>
                <div class="r"><button data-act="buildMode" class="${this._view.buildMode ? 'on' : ''}">${this._view.buildMode ? '退出营造模式' : '进入营造模式'}</button></div></div>`;
            const queue = st.buildQueue.map((q) => {
                const d = c.idx.building.get(q.defId);
                return `<div class="row q"><div class="l"><b>${esc(d ? d.name : q.defId)}</b></div>
                    <div class="r"><span>${Math.floor((q.progress / q.total) * 100)}%</span></div></div>`;
            }).join('');
            const rows = s.building.allOptions().map((o) => `<div class="row ${o.canBuild ? '' : 'off'}">
                <div class="l"><b>${esc(o.def.name)}${o.isUpgrade ? ' ↑' : ''}</b><i>${esc(o.def.desc)}</i>
                  <em>${esc(s.resource.costText(o.cost))}　${Math.round(o.seconds)}秒</em></div>
                <div class="r">${o.canBuild
                    ? `<button data-act="buildMode" data-a="${esc(o.def.id)}">选地块</button>`
                    : `<span class="why">${esc(o.reason)}</span>`}</div></div>`).join('');
            body = modeBtn + queue + rows;
        } else if (this._tab === 'tech') {
            title = `科技 · 上限：${c.cfg.balance.tech.eraCapName}`;
            body = s.tech.listAll().map((t) => {
                const beyond = s.tech.isBeyondEra(t.def);
                const cls = t.researched ? 'done' : (t.available ? '' : 'off');
                let right: string;
                if (t.researched) right = '<span class="ok">已得</span>';
                else if (t.researching) right = `<span class="ok">研制中 ${Math.floor(t.progress * 100)}%</span>`;
                else if (t.available) right = `<button data-act="research" data-a="${esc(t.def.id)}">研制</button>`;
                else right = `<span class="why">${esc(beyond ? c.t('panel', 'era_locked') : t.reason)}</span>`;
                return `<div class="row ${cls}"><div class="l"><b>${esc(t.def.name)}</b><i>${esc(t.def.desc)}</i>
                    <em>${esc(s.resource.costText(t.def.cost))}</em></div><div class="r">${right}</div></div>`;
            }).join('');
        } else if (this._tab === 'military') {
            title = `军械 · 战力 ${Math.round(s.military.power())}　城防 ${Math.round(s.building.defenseValue)}`;
            const own = s.military.composition().map((u) => `<span class="chip">${esc(u.def.name)} <b>${u.count}</b></span>`).join('');
            const rows = s.military.trainOptions().map((o) => `<div class="row ${o.can ? '' : 'off'}">
                <div class="l"><b>${esc(o.def.name)}</b><i>${esc(o.def.desc)}</i>
                  <em>${esc(s.resource.costText(o.cost))}　${Math.round(o.hours)}时辰</em></div>
                <div class="r">${o.can ? `<button data-act="train" data-a="${esc(o.def.id)}">编练</button>` : `<span class="why">${esc(o.reason)}</span>`}</div></div>`).join('');
            body = `<div class="chips">${own || '<span class="why">尚无乡勇</span>'}</div>` + rows;
        } else if (this._tab === 'people') {
            title = `人口 ${st.population.total}（丁壮 ${st.population.able}）　上限 ${s.population.capacity()}`;
            const rations = s.resource.listRations().map((r) =>
                `<button data-act="ration" data-a="${esc(r.id)}" class="${st.ration === r.id ? 'on' : ''}">${esc(r.name)}</button>`).join('');
            const npcs = st.npcs.map((n) => {
                const def = c.idx.npc.get(n.defId);
                const qv = def ? s.quest.questsOfNpc(def.id) : [];
                return `<div class="row ${n.alive ? '' : 'off'}"><div class="l"><b>${esc(n.name)} · ${esc(n.role)}</b>
                    <i>${esc(def ? def.desc : '')}</i>
                    <em>好感 ${Math.round(n.affinity)}（${esc(this._affName(n.affinity))}）${n.alive ? '' : '　亡故：' + esc(n.deathReason)}</em></div>
                    <div class="r">${qv.some((q) => q.canAccept)
                        ? qv.filter((q) => q.canAccept).map((q) => `<button data-act="quest" data-a="${esc(q.def.id)}">接「${esc(q.def.name)}」</button>`).join('')
                        : `<span class="beh">${esc(this._behName(n.behavior))}</span>`}</div></div>`;
            }).join('');
            body = `<div class="sub">口粮配给</div><div class="btns">${rations}</div>
                <div class="btns"><button data-act="refugee">出寨招抚流民（粮 40）</button></div>
                <div class="sub">寨中人物</div>${npcs}`;
        } else if (this._tab === 'squad') {
            title = '特战小队五人 · 枪是底牌';
            const rule = `<p class="rule">${esc(c.cfg.squad.rules.desc)}</p>`;
            const pools = s.ammo.list().map((p) => `<div class="row ${p.left > 0 ? '' : 'off'}">
                <div class="l"><b>${esc(p.name)}</b><em>余 ${p.left} / ${p.total}　已用 ${p.used}</em></div>
                <div class="r"><div class="mb"><div style="width:${p.total > 0 ? (p.left / p.total) * 100 : 0}%"></div></div></div></div>`).join('');
            const members = st.squad.map((m) => {
                const op = c.idx.operator.get(m.id);
                const w = c.idx.weapon.get(m.weapon);
                return `<div class="row ${m.alive ? '' : 'off'}"><div class="l"><b>${esc(op ? op.name : m.id)}　${esc(op ? op.codename : '')}</b>
                    <i>${esc(op ? op.perkDesc : '')}</i>
                    <em>${esc(w ? w.name : '')}　${esc(this._ammoName(m.ammoType))}　歼敌 ${m.kills}</em></div>
                    <div class="r">${m.alive ? `<button data-act="fire" data-a="${esc(m.weapon)}">开火</button>` : '<span class="why">阵亡</span>'}</div></div>`;
            }).join('');
            body = rule + `<div class="sub">弹药（不可再生）</div>` + pools + `<div class="sub">小队</div>` + members;
        } else {
            title = '边塞纪事';
            body = `<div class="logs">${st.logs.slice(-60).reverse().map((l) =>
                `<div class="log k-${esc(l.kind)}"><span>第${l.day}日 ${l.hour}时</span>${esc(l.text)}</div>`).join('')}</div>`;
        }

        el.innerHTML = `<div class="dh"><h4>${esc(title)}</h4><button data-act="closeTab">收起</button></div>
            <div class="db">${body}</div>`;
    }

    private _renderCard(): void {
        const el = document.getElementById('card')!;
        const card = this._selectedCard;
        if (!card) { el.className = 'card'; el.innerHTML = ''; return; }
        el.className = 'card on';
        el.innerHTML = `<div class="ch"><b>${esc(card.name)}</b><button data-act="deselect">✕</button></div>
            <p>${esc(card.desc)}</p>
            <div class="ca">${card.actions.map((a) =>
                `<button data-act="${esc(a.act)}" data-a="${esc(a.a || '')}" data-b="${esc(a.b || '')}">${esc(a.label)}</button>`).join('')}</div>`;
    }

    private _renderToasts(): void {
        document.getElementById('toasts')!.innerHTML =
            this._game.toasts.map((t) => `<div class="toast k-${esc(t.kind)}">${esc(t.text)}</div>`).join('');
    }

    private _renderModal(): void {
        const m = document.getElementById('modal')!;
        const ev = this._game.pendingEvent;
        if (!ev) { m.className = 'modal'; m.innerHTML = ''; return; }
        m.className = 'modal on';
        m.innerHTML = `<div class="dlg"><h3>${esc(ev.title)}</h3><p>${esc(ev.text)}</p>
            ${ev.comment ? `<p class="cmt">${esc(ev.comment)}</p>` : ''}
            <div class="chs">${ev.choices.map((ch, i) =>
                `<button data-act="choose" data-a="${i}" ${ch.enabled ? '' : 'disabled'}><b>${esc(ch.text)}</b>${ch.hint ? `<i>${esc(ch.hint)}</i>` : ''}</button>`).join('')}</div>
            <button class="dis" data-act="dismiss">按捺不提</button></div>`;
    }

    private _renderEnding(): void {
        const el = document.getElementById('ending')!;
        const g = this._game;
        const c = g.ctx;
        if (!g.endingId && !g.gameOver) { el.className = 'ending'; el.innerHTML = ''; return; }
        el.className = 'ending on';
        const st = c.state;
        const nums = `<div class="nums">
            <span>坚守 <b>${st.stats.daysSurvived}</b> 日</span>
            <span>人口 <b>${st.population.total}</b></span>
            <span>歼敌 <b>${st.stats.kills}</b></span>
            <span>用去弹药 <b>${st.stats.ammoUsed}</b></span></div>`;
        if (g.endingId) {
            const def = c.idx.ending.get(g.endingId);
            el.innerHTML = `<div class="box"><span class="tag">结局</span>
                <h2>${esc(def ? def.name : g.endingId)}</h2><h4>${esc(def ? def.title : '')}</h4>
                <p>${esc(def ? def.text : '')}</p><p class="ep">${esc(def ? def.epilogue : '')}</p>
                ${nums}<button data-act="restart">再守一次</button></div>`;
        } else {
            el.innerHTML = `<div class="box bad"><span class="tag">覆灭</span>
                <h2>${esc(c.t('ending', 'gameover_title'))}</h2><p>${esc(g.gameOver)}</p>
                ${nums}<button data-act="restart">再守一次</button></div>`;
        }
    }

    private _affName(v: number): string {
        for (const lv of this._game.ctx.cfg.npcs.affinityLevels) if (v >= lv.min && v <= lv.max) return lv.name;
        return '';
    }
    private _behName(id: string): string {
        const m: Record<string, string> = { idle: '空闲', work: '劳作', patrol: '巡逻', alert: '警戒', flee: '逃跑', fight: '战斗', rest: '歇息', travel: '远行' };
        return m[id] || id;
    }
    private _ammoName(id: string): string {
        const d = this._game.ctx.idx.ammoPool.get(id);
        return d ? d.name : id;
    }

    /* ------------------------------------------------------------ 帧循环 */

    /** 由外部定时调用：自动推进 + 战斗画面联动 + 重绘 HUD */
    public tick(): void {
        const g = this._game;
        if (this._auto && !g.pendingEvent && !g.endingId && !g.gameOver) {
            if (g.ctx.state.battle.active) g.resolveBattle();
            g.advanceHours(1);
            this._view.syncActors();
            this._view.rebuildScene();
        }
        const now = Date.now();
        if (this._confirmNew && now - this._confirmNewT > 4000) this._confirmNew = false;
        if (this._game.toasts.some((t) => now - t.t > 3600)) {
            this._game.toasts = this._game.toasts.filter((t) => now - t.t <= 3600);
            this._renderToasts();
        }
        this.render();
    }

    public get view(): GameView { return this._view; }
    public get renderer(): WorldRenderer { return this._renderer; }
    public get game(): PreviewGame { return this._game; }
}
