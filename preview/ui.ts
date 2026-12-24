/**
 * preview/ui.ts
 * ---------------------------------------------------------------------------
 * 竖屏预览界面。所有数值与文案都从真实的 GameContext 读取，
 * 所有按钮都调用真实系统的公开方法（startBuild / start / train / setRation /
 * addRefugees / choose / fire），因此预览即玩法。
 * ---------------------------------------------------------------------------
 */
import { PreviewGame } from './engine';
import { GameContext } from '../assets/scripts/core/GameContext';

type Tab = 'build' | 'tech' | 'military' | 'people' | 'squad' | 'log';

const esc = (s: unknown): string => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));

export class PreviewUI {
    private _root: HTMLElement;
    private _game: PreviewGame;
    private _tab: Tab = 'build';
    private _timer = 0;
    private _auto = false;
    private _flash: { [k: string]: number } = {};

    constructor(root: HTMLElement, game: PreviewGame) {
        this._root = root;
        this._game = game;
    }

    public mount(): void {
        this._root.innerHTML = `
<div class="phone">
  <header class="topbar">
    <div class="title"><span class="seal">明</span><div><b>持械入明</b><i>崇祯元年 · 北边塞 · 逻辑预览</i></div></div>
    <div class="clock" id="clock"></div>
  </header>

  <section class="ammo" id="ammo"></section>
  <section class="stats" id="stats"></section>
  <section class="res" id="res"></section>
  <section class="alert" id="alert"></section>

  <nav class="tabs" id="tabs"></nav>
  <main class="panel" id="panel"></main>

  <section class="chronicle"><h3>边塞纪事</h3><div class="feed" id="feed"></div></section>

  <footer class="ctrl" id="ctrl"></footer>
  <div class="toasts" id="toasts"></div>
  <div class="modal" id="modal"></div>
  <div class="ending" id="ending"></div>
  <p class="disclaimer">
    本页由工程内真实的 <code>core/</code> 与 <code>systems/</code> 代码在浏览器中运行：
    时间、资源、人口、建造、科技、编练、弹药、事件、任务、袭扰、结局均为游戏本体逻辑，
    文案与数值全部来自 <code>assets/resources/config/*.json</code>。
    3D 场景、自建导航、NPC 状态机与即时战斗的画面表现，需用 Cocos Creator 3.8.8 打开工程预览。
  </p>
</div>`;
        this._root.addEventListener('click', this._onClick);
        this.render();
        this._timer = window.setInterval(() => this._tick(), 100);
    }

    /* -------------------------------------------------------------- 事件 */

    private _onClick = (e: Event): void => {
        const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
        if (!el) return;
        const act = el.dataset.act || '';
        const a = el.dataset.a || '';
        const b = el.dataset.b || '';
        const g = this._game;

        switch (act) {
            case 'tab': this._tab = a as Tab; break;
            case 'hour': this._advance(() => g.advanceHours(1)); break;
            case 'day': this._advance(() => g.advanceOneDay()); break;
            case 'morning': this._advance(() => g.skipToMorning()); break;
            case 'auto': this._auto = !this._auto; break;
            case 'build': g.build(a, b); break;
            case 'research': g.research(a); break;
            case 'train': g.train(a, 1); break;
            case 'ration': g.setRation(a); break;
            case 'refugee': g.inviteRefugees(); break;
            case 'quest': g.acceptQuest(a); break;
            case 'fire': g.fireWeapon(a); break;
            case 'resolve': g.resolveBattle(); break;
            case 'choose': g.chooseEvent(parseInt(a, 10)); break;
            case 'dismiss': g.dismissEvent(); break;
            case 'save': g.saveToLocal(); this._toast('已存档至本机浏览器', 'good'); break;
            case 'load': if (g.loadFromLocal()) this._toast('读档完成', 'good'); else this._toast('没有存档', 'warn'); break;
            case 'new': g.newGame(); break;
            case 'restart': g.newGame(1628 + Math.floor(Math.random() * 9000)); break;
            default: break;
        }
        this.render();
    };

    /** 时间推进的统一入口：被事件弹窗或结局拦住时给出反馈，而不是静默无反应 */
    private _advance(fn: () => void): void {
        const g = this._game;
        if (g.endingId || g.gameOver) { this._toast('这一局已经结束。', 'warn'); return; }
        if (g.pendingEvent) { this._toast('先决断眼前的事。', 'warn'); return; }
        const before = g.ctx.state.time.totalHours;
        fn();
        if (g.ctx.state.time.totalHours === before && !g.pendingEvent) {
            this._toast('此刻无法再推进。', 'warn');
        }
    }

    private _toast(text: string, kind: string): void {
        this._game.toasts.push({ text, kind, t: Date.now() });
    }

    private _tick(): void {
        const g = this._game;
        const now = Date.now();
        g.toasts = g.toasts.filter((t) => now - t.t < 3200);
        if (this._auto && !g.pendingEvent && !g.endingId && !g.gameOver) {
            if (g.ctx.state.battle.active) g.resolveBattle();
            g.advanceHours(1);
        }
        if (g.revision !== (this._flash['_rev'] || -1) || g.toasts.length) {
            this._flash['_rev'] = g.revision;
            this.render();
        } else {
            this._renderToasts();
        }
    }

    /* -------------------------------------------------------------- 绘制 */

    public render(): void {
        const c = this._game.ctx;
        if (!c || !c.state) return;
        this._renderClock();
        this._renderAmmo();
        this._renderStats();
        this._renderResources();
        this._renderAlert();
        this._renderTabs();
        this._renderPanel();
        this._renderFeed();
        this._renderControls();
        this._renderToasts();
        this._renderModal();
        this._renderEnding();
    }

    private _renderClock(): void {
        const c = this._game.ctx;
        const t = c.systems.time;
        const st = c.state;
        const night = t.isNight;
        document.getElementById('clock')!.innerHTML =
            `<b>${esc(c.systems.time.eraName)}${t.reignYear}年</b>
             <span class="season">${esc(t.seasonName)}</span>
             <span class="day">第 ${st.time.day} 日</span>
             <span class="hour ${night ? 'night' : ''}">${esc(t.hourText)}${night ? ' · 夜' : ''}</span>`;
    }

    private _renderAmmo(): void {
        const c = this._game.ctx;
        const s = c.systems.ammo;
        const left = s.totalLeft();
        const total = s.totalCarried();
        const ratio = total > 0 ? left / total : 0;
        const pools = s.list().map((p) =>
            `<span class="pool ${p.left <= 0 ? 'gone' : ''}">${esc(p.name)} <b>${p.left}</b>/${p.total}</span>`).join('');
        const warn = left === 0 ? '弹药已尽' : (left <= 10 ? '将尽' : '');
        document.getElementById('ammo')!.innerHTML = `
          <div class="ammo-h"><span>全局弹药 · 不可再生</span><em>${warn}</em></div>
          <div class="ammo-n"><b>${left}</b><i>/ ${total}</i></div>
          <div class="bar"><div style="width:${Math.max(0, Math.min(100, ratio * 100))}%"></div></div>
          <div class="pools">${pools}</div>`;
    }

    private _renderStats(): void {
        const c = this._game.ctx;
        const st = c.state;
        const pop = c.systems.population;
        const renown = c.systems.renown;
        const noise = st.noise;
        const noiseTxt = noise < 5 ? c.t('hud', 'noise_calm') : `${Math.round(noise)}`;
        const nextRaid = c.systems.battle.nextRaidDay - st.time.day;
        const cells = [
            ['人口', `${st.population.total}<i>/${pop.capacity()}</i>`],
            ['丁壮', `${st.population.able}`],
            ['士气', `${Math.round(st.morale)}`],
            ['声望', `${Math.round(st.renown)}<i>${esc(renown.levelName())}</i>`],
            ['枪声', `${noiseTxt}`],
            ['乡勇', `${st.population.soldiers}`],
        ];
        document.getElementById('stats')!.innerHTML =
            cells.map(([k, v]) => `<div class="cell"><span>${esc(k)}</span><b>${v}</b></div>`).join('')
            + `<div class="cell wide"><span>下次袭扰</span><b>${nextRaid > 0 ? `约 ${nextRaid} 日后` : '随时'}</b></div>`;
    }

    private _renderResources(): void {
        const c = this._game.ctx;
        const s = c.systems.resource;
        const items = c.cfg.resources.resources.filter((r) => r.id !== 'morale').map((r) => {
            const v = s.get(r.id);
            const rate = s.rateOf(r.id);
            const sign = rate >= 0 ? '+' : '';
            const cls = v <= 0 ? 'zero' : (rate < 0 ? 'down' : 'up');
            return `<div class="r ${cls}"><span>${esc(r.name)}</span><b>${Math.floor(v)}</b><i>${sign}${rate.toFixed(1)}/日</i></div>`;
        }).join('');
        document.getElementById('res')!.innerHTML = items;
    }

    private _renderAlert(): void {
        const c = this._game.ctx;
        const b = c.state.battle;
        const box = document.getElementById('alert')!;
        if (b.active) {
            box.className = 'alert on';
            box.innerHTML = `<b>攻城！${esc(b.waveName)}</b>
                <span>寨门 ${Math.round(b.gateHp)}/${b.gateMaxHp}　内寨 ${Math.round(b.campHp)}/${b.campMaxHp}　来敌 ${b.enemiesTotal}</span>
                <button data-act="resolve">守城结算</button>`;
        } else if (b.warningHoursLeft > 0) {
            box.className = 'alert warn';
            box.innerHTML = `<b>敌军将至</b><span>约 ${Math.ceil(b.warningHoursLeft)} 时辰后抵达</span>`;
        } else {
            box.className = 'alert';
            box.innerHTML = '';
        }
    }

    private _renderTabs(): void {
        const tabs: [Tab, string][] = [
            ['build', '营造'], ['tech', '科技'], ['military', '军械'],
            ['people', '人口'], ['squad', '小队'], ['log', '日志'],
        ];
        document.getElementById('tabs')!.innerHTML = tabs.map(([id, name]) =>
            `<button data-act="tab" data-a="${id}" class="${this._tab === id ? 'on' : ''}">${name}</button>`).join('');
    }

    private _renderPanel(): void {
        const el = document.getElementById('panel')!;
        const c = this._game.ctx;
        const s = c.systems;
        const st = c.state;

        if (this._tab === 'build') {
            const opts = s.building.allOptions();
            const queue = st.buildQueue.map((q) => {
                const d = c.idx.building.get(q.defId);
                return `<div class="row q"><b>${esc(d ? d.name : q.defId)}</b>
                    <span>营造中 ${Math.floor((q.progress / q.total) * 100)}%</span></div>`;
            }).join('');
            const rows = opts.slice(0, 14).map((o) => {
                const costStr = Object.keys(o.cost || {}).map((k) =>
                    `${esc(s.resource.nameOf(k))} ${o.cost![k]}`).join('　');
                return `<div class="row ${o.canBuild ? '' : 'off'}">
                    <div class="l"><b>${esc(o.def.name)}${o.isUpgrade ? ' ↑' : ''}</b>
                      <i>${esc(o.def.desc || '')}</i>
                      <em>${esc(costStr)}　${Math.round(o.seconds)}秒</em></div>
                    <div class="r">
                      ${o.canBuild
                        ? `<button data-act="build" data-a="${esc(o.slotId)}" data-b="${esc(o.def.id)}">${c.t('ui', 'btn_build_go')}</button>`
                        : `<span class="why">${esc(o.reason || '')}</span>`}
                    </div></div>`;
            }).join('');
            el.innerHTML = `<h4>营造 · 篱笆 → 夯土墙 → 石堡</h4>${queue}${rows || '<p class="empty">无可建之处。</p>'}`;
            return;
        }

        if (this._tab === 'tech') {
            const list = s.tech.listAll();
            const researching = st.research;
            const head = researching
                ? (() => {
                    const d = c.idx.tech.get(researching.techId);
                    return `<div class="row q"><b>研制中：${esc(d ? d.name : researching.techId)}</b>
                        <span>${Math.floor((researching.progress / researching.total) * 100)}%</span></div>`;
                })() : '';
            const rows = list.map((t) => {
                const cost = s.resource.costText(t.def.cost);
                const beyond = s.tech.isBeyondEra(t.def);
                const cls = t.researched ? 'done' : (t.available ? '' : 'off');
                let right: string;
                if (t.researched) right = `<span class="ok">${c.t('ui', 'btn_researched')}</span>`;
                else if (t.researching) right = `<span class="ok">${c.t('ui', 'btn_researching')} ${Math.floor(t.progress * 100)}%</span>`;
                else if (t.available) right = `<button data-act="research" data-a="${esc(t.def.id)}">${c.t('ui', 'btn_research')}</button>`;
                else right = `<span class="why">${esc(beyond ? c.t('panel', 'era_locked') : (t.reason || ''))}</span>`;
                return `<div class="row ${cls}">
                    <div class="l"><b>${esc(t.def.name)}</b><i>${esc(t.def.desc || '')}</i><em>${esc(cost)}</em></div>
                    <div class="r">${right}</div></div>`;
            }).join('');
            el.innerHTML = `<h4>科技 · 上限：${esc(c.cfg.balance.tech.eraCapName)}</h4>${head}${rows}`;
            return;
        }

        if (this._tab === 'military') {
            const opts = s.military.trainOptions();
            const own = s.military.composition().map((u) =>
                `<span class="chip">${esc(u.def.name)} <b>${u.count}</b></span>`).join('') || '<span class="why">尚无乡勇</span>';
            const rows = opts.map((o) => {
                const cost = Object.keys(o.cost || {}).map((k) =>
                    `${esc(s.resource.nameOf(k))} ${(o.cost as Record<string, number>)[k]}`).join('　');
                return `<div class="row ${o.can ? '' : 'off'}">
                    <div class="l"><b>${esc(o.def.name)}</b><i>${esc(o.def.desc || '')}</i>
                      <em>${esc(cost)}　${Math.round(o.hours)}时辰</em></div>
                    <div class="r">${o.can
                        ? `<button data-act="train" data-a="${esc(o.def.id)}">${c.t('ui', 'btn_train')}</button>`
                        : `<span class="why">${esc(o.reason || '')}</span>`}</div></div>`;
            }).join('');
            el.innerHTML = `<h4>军械 · 战力 ${Math.round(s.military.power())}　城防 ${Math.round(s.building.defenseValue)}</h4>
                <div class="chips">${own}</div>${rows}`;
            return;
        }

        if (this._tab === 'people') {
            const rations = s.resource.listRations().map((r) =>
                `<button data-act="ration" data-a="${esc(r.id)}" class="${st.ration === r.id ? 'on' : ''}">${esc(r.name)}</button>`).join('');
            const npcs = st.npcs.map((n) => {
                const def = c.idx.npc.get(n.defId);
                const lv = this._affinityName(n.affinity);
                return `<div class="row ${n.alive ? '' : 'off'}">
                    <div class="l"><b>${esc(n.name)} · ${esc(n.role)}</b><i>${esc(def ? def.desc : '')}</i>
                      <em>好感 ${Math.round(n.affinity)}（${esc(lv)}）${n.alive ? '' : '　已亡故：' + esc(n.deathReason)}</em></div>
                    <div class="r"><span class="beh">${esc(this._behaviorName(n.behavior))}</span></div></div>`;
            }).join('');
            const pending = c.cfg.npcs.npcs.filter((d) => !st.npcs.some((n) => n.defId === d.id))
                .map((d) => `<span class="chip dim">${esc(d.name)} · ${esc(d.role)}</span>`).join('');
            const pop = st.population;
            el.innerHTML = `<h4>人口 ${pop.total}（丁壮 ${pop.able} · 老弱 ${pop.weak + pop.old}）　上限 ${s.population.capacity()}</h4>
                <div class="sub">${c.t('panel', 'ration')}</div><div class="btns">${rations}</div>
                <div class="btns"><button data-act="refugee">${c.t('ui', 'btn_invite_refugee')}</button></div>
                <div class="sub">${c.t('panel', 'npc_alive')}</div>${npcs}
                ${pending ? `<div class="sub">${c.t('panel', 'npc_pending')}</div><div class="chips">${pending}</div>` : ''}`;
            return;
        }

        if (this._tab === 'squad') {
            const members = st.squad.map((m) => {
                const op = c.idx.operator.get(m.id);
                const w = c.idx.weapon.get(m.weapon);
                return `<div class="row ${m.alive ? '' : 'off'}">
                    <div class="l"><b>${esc(op ? op.name : m.id)}　${esc(op ? op.role : '')}</b>
                      <i>${esc(op ? op.perkDesc : '')}</i>
                      <em>${esc(w ? w.name : '')}　${esc(this._ammoName(m.ammoType))}　歼敌 ${m.kills}</em></div>
                    <div class="r">${m.alive
                        ? `<button data-act="fire" data-a="${esc(m.weapon)}">${c.t('ui', 'btn_fire')}</button>`
                        : '<span class="why">阵亡</span>'}</div></div>`;
            }).join('');
            const pools = s.ammo.list().map((p) =>
                `<div class="row ${p.left > 0 ? '' : 'off'}"><div class="l"><b>${esc(p.name)}</b>
                    <em>余 ${p.left} / ${p.total}　已用 ${p.used}</em></div>
                    <div class="r"><div class="minibar"><div style="width:${p.total > 0 ? (p.left / p.total) * 100 : 0}%"></div></div></div></div>`).join('');
            el.innerHTML = `<h4>特战小队五人</h4>
                <p class="rule">${esc(c.cfg.squad.rules.desc || c.t('panel', 'squad_rule'))}</p>
                <div class="sub">${c.t('panel', 'ammo_pools')}</div>${pools}
                <div class="sub">${c.t('panel', 'squad_members')}</div>${members}`;
            return;
        }

        /* log */
        const logs = st.logs.slice(-70).reverse().map((l) =>
            `<div class="log k-${esc(l.kind)}"><span>第${l.day}日 ${l.hour}时</span>${esc(l.text)}</div>`).join('');
        el.innerHTML = `<h4>日志</h4><div class="logs">${logs || '<p class="empty">尚无记述。</p>'}</div>`;
    }

    private _ammoName(id: string): string {
        const def = this._game.ctx.idx.ammoPool.get(id);
        return def ? def.name : id;
    }

    private _affinityName(v: number): string {
        const c = this._game.ctx;
        for (const lv of c.cfg.npcs.affinityLevels) if (v >= lv.min && v <= lv.max) return lv.name;
        return '';
    }

    private _behaviorName(id: string): string {
        const m: { [k: string]: string } = {
            idle: '空闲', work: '劳作', patrol: '巡逻', alert: '警戒',
            flee: '逃跑', fight: '战斗', rest: '歇息', travel: '远行',
        };
        return m[id] || id;
    }

    private _renderFeed(): void {
        const feed = this._game.feed.slice(-26).reverse();
        document.getElementById('feed')!.innerHTML = feed.map((l) =>
            `<div class="f k-${esc(l.kind)}"><span>第${l.day}日</span>${esc(l.text)}</div>`).join('');
    }

    private _renderControls(): void {
        const g = this._game;
        document.getElementById('ctrl')!.innerHTML = `
            <button data-act="hour">+1 时辰</button>
            <button data-act="morning">守到天明</button>
            <button data-act="day">+1 日</button>
            <button data-act="auto" class="${this._auto ? 'on' : ''}">${this._auto ? '■ 停' : '▶ 自动'}</button>
            <button data-act="save">存档</button>
            <button data-act="load">读档</button>
            <button data-act="new">重开</button>`;
    }

    private _renderToasts(): void {
        document.getElementById('toasts')!.innerHTML =
            this._game.toasts.map((t) => `<div class="toast k-${esc(t.kind)}">${esc(t.text)}</div>`).join('');
    }

    private _renderModal(): void {
        const m = document.getElementById('modal')!;
        const ev = this._game.pendingEvent;
        if (!ev) { m.innerHTML = ''; m.className = 'modal'; return; }
        m.className = 'modal on';
        m.innerHTML = `<div class="dlg">
            <h3>${esc(ev.title)}</h3>
            <p>${esc(ev.text)}</p>
            ${ev.comment ? `<p class="cmt">${esc(ev.comment)}</p>` : ''}
            <div class="chs">${ev.choices.map((c, i) =>
                `<button data-act="choose" data-a="${i}" ${c.enabled ? '' : 'disabled'}>
                    <b>${esc(c.text)}</b>${c.hint ? `<i>${esc(c.hint)}</i>` : ''}</button>`).join('')}</div>
            <button class="dis" data-act="dismiss">按捺不提</button>
        </div>`;
    }

    private _renderEnding(): void {
        const el = document.getElementById('ending')!;
        const g = this._game;
        const c = g.ctx;
        const id = g.endingId;
        if (!id && !g.gameOver) { el.className = 'ending'; el.innerHTML = ''; return; }
        el.className = 'ending on';
        const st = c.state;
        const ammoUsed = st.stats.ammoUsed;
        if (id) {
            const def = c.idx.ending.get(id);
            el.innerHTML = `<div class="box">
                <span class="tag">结局</span>
                <h2>${esc(def ? def.name : id)}</h2>
                <h4>${esc(def ? def.title : '')}</h4>
                <p>${esc(def ? def.text : '')}</p>
                <p class="ep">${esc(def ? def.epilogue : '')}</p>
                <div class="nums">
                  <span>${c.t('ending', 'days')} <b>${st.stats.daysSurvived}</b></span>
                  <span>${c.t('ending', 'pop')} <b>${st.population.total}</b></span>
                  <span>${c.t('ending', 'kills')} <b>${st.stats.kills}</b></span>
                  <span>${c.t('ending', 'ammo_used')} <b>${ammoUsed}</b></span>
                </div>
                <button data-act="restart">${c.t('ending', 'ending_again')}</button></div>`;
        } else {
            el.innerHTML = `<div class="box bad">
                <span class="tag">覆灭</span>
                <h2>${c.t('ending', 'gameover_title')}</h2>
                <p>${esc(g.gameOver)}</p>
                <div class="nums">
                  <span>${c.t('ending', 'days')} <b>${st.stats.daysSurvived}</b></span>
                  <span>${c.t('ending', 'kills')} <b>${st.stats.kills}</b></span>
                  <span>${c.t('ending', 'ammo_used')} <b>${ammoUsed}</b></span>
                </div>
                <button data-act="restart">${c.t('ending', 'ending_again')}</button></div>`;
        }
    }
}

export { GameContext };
