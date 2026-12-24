/**
 * tools/gfx-check.mjs
 * ---------------------------------------------------------------------------
 * 图形层校验：在 jsdom 中启动完整图形预览，用桩 2D 上下文记录绘制调用，
 * 验证地图真的画出了地形、建筑、人物、迷雾、小地图，且交互可用。
 * 用法：npm run preview:gfx
 * ---------------------------------------------------------------------------
 */
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'preview/index.html'), 'utf8');
const js = readFileSync(join(ROOT, 'preview/dist/app.js'), 'utf8');

const errors = [];
/* 记录绘制调用的 2D 上下文桩 */
function makeCtx() {
    const calls = {};
    const bump = (k) => { calls[k] = (calls[k] || 0) + 1; };
    const grad = { addColorStop: () => {} };
    const ctx = {
        canvas: null, _calls: calls,
        fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
        save: () => bump('save'), restore: () => bump('restore'),
        beginPath: () => bump('beginPath'), closePath: () => bump('closePath'),
        moveTo: () => bump('moveTo'), lineTo: () => bump('lineTo'),
        arc: () => bump('arc'), ellipse: () => bump('ellipse'),
        rect: () => bump('rect'), fillRect: () => bump('fillRect'), strokeRect: () => bump('strokeRect'),
        fill: () => bump('fill'), stroke: () => bump('stroke'),
        setLineDash: () => bump('setLineDash'), measureText: (t) => ({ width: String(t).length * 7 }),
        fillText: () => bump('fillText'), strokeText: () => bump('strokeText'),
        translate: () => bump('translate'), rotate: () => bump('rotate'), scale: () => bump('scale'),
        setTransform: () => bump('setTransform'), clearRect: () => bump('clearRect'),
        drawImage: () => bump('drawImage'),
        createLinearGradient: () => { bump('createLinearGradient'); return grad; },
        createRadialGradient: () => { bump('createRadialGradient'); return grad; },
        clip: () => bump('clip'),
    };
    return ctx;
}

const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost:5173/?seed=1628' });
const { window } = dom;
window.addEventListener('error', (e) => errors.push('window.error: ' + e.message));
const origErr = console.error;
console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); origErr(...a); };

/* 给 canvas 装上可记录的 2D 上下文 */
const ctxs = [];
window.HTMLCanvasElement.prototype.getContext = function () {
    if (!this.__ctx) { this.__ctx = makeCtx(); this.__ctx.canvas = this; ctxs.push(this.__ctx); }
    return this.__ctx;
};
window.HTMLCanvasElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: 390, height: 780, right: 390, bottom: 780, x: 0, y: 0, toJSON: () => ({}) };
};
/* jsdom 无 requestAnimationFrame 的高精度实现，用定时器顶替 */
let rafCount = 0;
window.requestAnimationFrame = (cb) => { rafCount++; return window.setTimeout(() => cb(Date.now()), 16); };
window.cancelAnimationFrame = (id) => window.clearTimeout(id);
if (!window.performance) {
    Object.defineProperty(window, 'performance', { value: { now: () => Date.now() }, configurable: true });
} else if (!window.performance.now) {
    window.performance.now = () => Date.now();
}
Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
window.localStorage.clear();

try { window.eval(js); } catch (e) { errors.push('eval: ' + (e && e.stack ? e.stack : String(e))); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(700);

const doc = window.document;
const $ = (id) => doc.getElementById(id);
const results = [];
const t = (name, ok, detail = '') => results.push({ name, ok, detail });
const txt = (id) => ($(id) ? $(id).textContent.replace(/\s+/g, ' ') : '');

t('启动无异常', errors.length === 0, errors.slice(0, 2).join(' | '));
t('创建了地图画布', ctxs.length >= 1, `${ctxs.length} 个 2D 上下文`);
t('帧循环已启动', rafCount > 3, `${rafCount} 帧`);

const calls = ctxs[0] ? ctxs[0]._calls : {};
t('绘制了地形（多边形填充）', (calls.fill || 0) > 200, `fill ${calls.fill || 0} 次`);
t('绘制了建筑与人物（矩形/圆弧）', (calls.fillRect || 0) > 20 && (calls.arc || 0) > 5, `fillRect ${calls.fillRect || 0} / arc ${calls.arc || 0}`);
t('绘制了线段（墙、兵器、田垄）', (calls.lineTo || 0) > 200, `lineTo ${calls.lineTo || 0}`);
t('绘制了小地图与文字', (calls.fillText || 0) > 3, `fillText ${calls.fillText || 0}`);
t('使用了渐变（天空/火光/迷雾）', (calls.createRadialGradient || 0) + (calls.createLinearGradient || 0) > 2,
    `gradient ${(calls.createRadialGradient || 0) + (calls.createLinearGradient || 0)}`);

/* HUD */
t('顶部显示了寨名与时辰', /年/.test(txt('clock')) && txt('campName').length > 0, `${txt('campName')} · ${txt('clock').slice(0, 30)}`);
t('弹药计数常驻', /全局弹药/.test(txt('ammo')), txt('ammo').slice(0, 56));
t('资源条显示六项资源', ($('resbar')?.querySelectorAll('.ri').length || 0) === 6, `${$('resbar')?.querySelectorAll('.ri').length || 0} 项（人口另置于状态栏）`);
t('状态栏含视野层级', /视野/.test(txt('statbar')), txt('statbar').slice(0, 70));
t('底部指令条存在', ($('dock')?.querySelectorAll('button').length || 0) >= 8, `${$('dock')?.querySelectorAll('button').length || 0} 个按钮`);
t('右侧指令与视角按钮存在', ($('sidectrl')?.querySelectorAll('button').length || 0) >= 4 && ($('zoomctrl')?.querySelectorAll('button').length || 0) >= 6);

/* 视角与图层开关 */
const click = (sel) => { const el = doc.querySelector(sel); if (el) el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); return !!el; };
const ui = window.__ui;
const cam0 = ui.renderer.proj.cam.scale;
click('[data-act="zoomIn"]'); await wait(60);
t('放大生效', ui.renderer.proj.cam.scale > cam0, `${cam0.toFixed(1)} → ${ui.renderer.proj.cam.scale.toFixed(1)}`);
click('[data-act="zoomOut"]'); await wait(60);
t('缩小生效', ui.renderer.proj.cam.scale < cam0 * 1.25);
const yaw0 = ui.renderer.proj.cam.yaw;
click('[data-act="rotR"]'); await wait(60);
t('旋转生效', ui.renderer.proj.cam.yaw !== yaw0, `${yaw0.toFixed(2)} → ${ui.renderer.proj.cam.yaw.toFixed(2)}`);
click('[data-act="toggleNames"]'); await wait(60);
t('建筑名牌可开关', ui.renderer.scene.showNames === true);
click('[data-act="toggleFog"]'); await wait(60);
t('战争迷雾可开关', ui.renderer.fog.enabled === false);
click('[data-act="toggleFog"]');

/* 图形层内部状态 */
t('场景中有建筑', ui.renderer.scene.buildings.length >= 4, `${ui.renderer.scene.buildings.length} 栋`);
t('场景中有在场人物与部队', ui.renderer.scene.units.length >= 5, `${ui.renderer.scene.units.length} 个`);
t('寨墙环已生成', ui.renderer.scene.wallRing.length === 8, `${ui.renderer.scene.wallRing.length} 段`);
t('装饰物已落位', ui.renderer.scene.decorations.length >= 10, `${ui.renderer.scene.decorations.length} 个`);
t('战争迷雾已初始化', ui.renderer.fog.exploredRatio > 0, `已探明 ${(ui.renderer.fog.exploredRatio * 100).toFixed(1)}%`);
t('地形高度场可采样', Number.isFinite(ui.renderer.terrain.heightAt(20, 20)) && Number.isFinite(ui.renderer.terrain.heightAt(0, 0)),
    `中心 ${ui.renderer.terrain.heightAt(0, 0).toFixed(2)}，外围 ${ui.renderer.terrain.heightAt(30, -28).toFixed(2)}`);
t('地块坐标可反解', (() => { const p = ui.renderer.proj.project(3, 0, 5); const w = ui.renderer.proj.unproject(p[0], p[1]); return Math.abs(w[0] - 3) < 0.6 && Math.abs(w[1] - 5) < 0.6; })());

/* 点选建筑 */
ui.renderer.proj.cam.tx = 0; ui.renderer.proj.cam.tz = 0; ui.renderer.proj.cam.scale = 22;
await wait(80);
const b0 = ui.renderer.scene.buildings.find((b) => b.defId === 'chief_hut') || ui.renderer.scene.buildings[0];
const p = ui.renderer.proj.project(b0.x, b0.h * 0.4, b0.z);
const picked = ui.renderer.pick(p[0], p[1]);
t('可拾取建筑', !!picked && picked.kind === 'building', picked ? `${picked.kind} ${picked.defId || ''}` : 'null');
if (picked) {
    ui._onPick(picked);
    await wait(60);
    t('点选后弹出信息卡', $('card').classList.contains('on'), txt('card').slice(0, 50));
}

/* 营造模式 */
click('[data-act="tab"][data-a="build"]'); await wait(60);
t('营造抽屉可展开', $('drawer').classList.contains('on'), txt('drawer').slice(0, 40));
click('[data-act="buildMode"]'); await wait(80);
t('营造模式显示可建地块', ui.view.buildMode === true && ui.renderer.scene.ghosts.length > 0,
    `${ui.renderer.scene.ghosts.length} 块空地`);

/* 时间推进与战斗画面 */
click('[data-act="closeTab"]');
for (let i = 0; i < 30; i++) {
    if ($('modal').classList.contains('on')) { const c = doc.querySelector('[data-act="choose"]'); if (c) c.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await wait(30); }
    if (ui.view.battle.active) break;
    click('[data-act="day"]'); await wait(40);
}
const sawBattle = ui.view.battle.active || ui.game.ctx.state.stats.battlesWon + ui.game.ctx.state.stats.battlesLost > 0;
t('守城战斗在画面上发生', sawBattle, `画面敌军 ${ui.view.battle.enemies.length}，累计 胜${ui.game.ctx.state.stats.battlesWon}/负${ui.game.ctx.state.stats.battlesLost}`);
t('战斗时有行军线或弹道', ui.renderer.effects.marches.length > 0 || ui.renderer.effects.projectiles.length > 0 || ui.view.battle.enemies.length > 0,
    `行军线 ${ui.renderer.effects.marches.length} 弹道 ${ui.renderer.effects.projectiles.length} 敌军 ${ui.view.battle.enemies.length}`);

/* 结束战斗 */
if (ui.game.ctx.state.battle.active) { click('[data-act="resolve"]'); await wait(80); }
t('守城结算后敌军退出画面', ui.view.battle.enemies.length === 0 || !ui.view.battle.active);

/* 存读档与重开 */
const campSaved = ui.game.ctx.state.campName;
click('[data-act="save"]'); await wait(40);
t('存档写入', window.localStorage.length > 0, `${window.localStorage.length} 项，寨名「${campSaved}」`);
/* 改一点状态再读档，验证确实还原 */
ui.game.ctx.state.resources['grain'] = 1;
const ammoSaved = ui.game.ctx.systems.ammo.totalLeft();
click('[data-act="load"]'); await wait(160);
t('读档还原资源', ui.game.ctx.state.resources['grain'] > 1, `粮 ${Math.floor(ui.game.ctx.state.resources['grain'])}`);
t('读档还原寨名', ui.game.ctx.state.campName === campSaved, ui.game.ctx.state.campName);
t('读档还原弹药', ui.game.ctx.systems.ammo.totalLeft() === ammoSaved, `${ui.game.ctx.systems.ammo.totalLeft()}/${ammoSaved}`);
t('读档后场景重建', ui.renderer.scene.buildings.length >= 4, `${ui.renderer.scene.buildings.length} 栋`);
const dayBefore = ui.game.ctx.state.time.day;
const campBefore = ui.game.ctx.state.campName;
t('底部有「重开」按钮', !!doc.querySelector('[data-act="new"]'));
click('[data-act="new"]'); await wait(60);
t('重开需二次确认', ui.game.ctx.state.time.day === dayBefore, `首次点击后仍是第 ${ui.game.ctx.state.time.day} 日`);
click('[data-act="new"]'); await wait(180);
const stAfter = ui.game.ctx.state;
t('重开回到第 1 日', stAfter.time.day === 1, `重开前第 ${dayBefore} 日 → 重开后第 ${stAfter.time.day} 日`);
t('重开时辰回到清晨', stAfter.time.hour === ui.game.ctx.cfg.balance.time.dayStartHour, `${stAfter.time.hour} 时`);
t('重开重置弹药', ui.game.ctx.systems.ammo.totalLeft() === ui.game.ctx.systems.ammo.totalCarried(),
    `${ui.game.ctx.systems.ammo.totalLeft()}/${ui.game.ctx.systems.ammo.totalCarried()}`);
t('重开清空结局与事件', !ui.game.endingId && !ui.game.gameOver && !ui.game.pendingEvent);
t('重开后场景重建', ui.renderer.scene.buildings.length >= 4, `${ui.renderer.scene.buildings.length} 栋`);
t('界面时钟同步到第 1 日', /第1日/.test(txt('clock').replace(/\s+/g, '')), txt('clock').slice(0, 34));
void campBefore;

console.log('');
let fail = 0;
for (const r of results) { if (!r.ok) fail++; console.log(`  ${r.ok ? '✓' : '✕'} ${r.name}${r.detail ? '  —— ' + r.detail : ''}`); }
console.log(`\n  共 ${results.length} 项，失败 ${fail} 项\n`);
if (errors.length) { console.log('运行时错误：'); errors.slice(0, 6).forEach((e) => console.log('  ' + e.slice(0, 240))); }
process.exit(fail > 0 || errors.length > 0 ? 1 : 0);
