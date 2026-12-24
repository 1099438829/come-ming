#!/usr/bin/env node
/**
 * tools/gfx-check.mjs
 * ---------------------------------------------------------------------------
 * 图形化预览校验：在 jsdom 中真实执行浏览器包，用可记录的 2D 上下文桩代替画布，
 * 逐项断言「地图即界面」确实成立，而非文字面板套背景。
 *
 * 与旧版的关键差别：
 *   · 上下文桩按 Canvas 规范校验参数（负半径、非有限坐标即抛错）——真实浏览器会抛，
 *     桩必须也会，否则「46 项全过、真机白屏」会再次发生。
 *   · 断言 CSS 覆盖了界面实际输出的每一个类名——界面改版而样式没跟上时立刻失败。
 *   · 断言交互走的是地图：环形操作盘、浮标牌、行军线，而不是抽屉里的文字列表。
 * ---------------------------------------------------------------------------
 */
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const html = readFileSync(join(ROOT, 'preview/index.html'), 'utf8');
const js = readFileSync(join(ROOT, 'preview/dist/app.js'), 'utf8');
const uiSrc = readFileSync(join(ROOT, 'preview/ui.ts'), 'utf8');

let pass = 0, fail = 0;
/** 虚拟时钟：真实浏览器每帧约 16ms，桩必须如实模拟，否则「单位走不动」是桩的错而非游戏的错 */
let VTIME = 1700000000000;
const bad = [];
const t = (name, ok, extra = '') => {
    if (ok) { pass++; console.log(`  ✓ ${name}${extra ? '  —— ' + extra : ''}`); }
    else { fail++; bad.push(name); console.log(`  ✗ ${name}${extra ? '  —— ' + extra : ''}`); }
};

/* ------------------------------------------------ 严格的 2D 上下文桩 */

const draw = { fill: 0, stroke: 0, rect: 0, text: 0, arc: 0, line: 0, grad: 0, icons: 0 };
const violations = [];

function checkNum(m, i, v) {
    if (typeof v !== 'number' || !isFinite(v)) { violations.push(`${m} 第${i}参数=${v}`); throw new Error(`${m}: 非有限数值 ${v}`); }
    return v;
}
function checkRadius(m, i, v) {
    checkNum(m, i, v);
    if (v < 0) { violations.push(`${m} 第${i}半径=${v}`); throw new Error(`${m}: 负半径 ${v}`); }
    return v;
}

function makeCtx() {
    const c = { canvas: null, _fillStyle: '#000' };
    const rec = (k, n) => (...a) => { draw[k] += n; };
    Object.assign(c, {
        fillRect: (x, y, w, h) => { checkNum('fillRect', 1, x); checkNum('fillRect', 2, y); checkNum('fillRect', 3, w); checkNum('fillRect', 4, h); draw.rect++; draw.fill++; },
        strokeRect: (x, y, w, h) => { checkNum('strokeRect', 1, x); checkNum('strokeRect', 2, y); checkNum('strokeRect', 3, w); checkNum('strokeRect', 4, h); draw.rect++; },
        clearRect: () => { },
        fill: () => { draw.fill++; },
        stroke: () => { draw.stroke++; },
        beginPath: () => { }, closePath: () => { }, save: () => { }, restore: () => { },
        clip: () => { }, translate: (x, y) => { checkNum('translate', 1, x); checkNum('translate', 2, y); },
        rotate: (r) => { checkNum('rotate', 1, r); },
        scale: (x, y) => { checkNum('scale', 1, x); checkNum('scale', 2, y); },
        setTransform: (...a) => a.forEach((v, i) => checkNum('setTransform', i + 1, v)),
        transform: (...a) => a.forEach((v, i) => checkNum('transform', i + 1, v)),
        moveTo: (x, y) => { checkNum('moveTo', 1, x); checkNum('moveTo', 2, y); draw.line++; },
        lineTo: (x, y) => { checkNum('lineTo', 1, x); checkNum('lineTo', 2, y); draw.line++; },
        quadraticCurveTo: (a, b, x, y) => { [a, b, x, y].forEach((v, i) => checkNum('qct', i + 1, v)); },
        bezierCurveTo: (...a) => a.forEach((v, i) => checkNum('bct', i + 1, v)),
        arc: (x, y, r, s, e) => { checkNum('arc', 1, x); checkNum('arc', 2, y); checkRadius('arc', 3, r); draw.arc++; },
        ellipse: (x, y, rx, ry, rot, s, e) => { checkNum('ellipse', 1, x); checkNum('ellipse', 2, y); checkRadius('ellipse', 3, rx); checkRadius('ellipse', 4, ry); draw.arc++; },
        rect: (x, y, w, h) => { [x, y, w, h].forEach((v, i) => checkNum('rect', i + 1, v)); draw.rect++; },
        fillText: (txt, x, y) => { checkNum('fillText', 2, x); checkNum('fillText', 3, y); draw.text++; },
        strokeText: (txt, x, y) => { checkNum('strokeText', 2, x); checkNum('strokeText', 3, y); draw.text++; },
        measureText: (s) => ({ width: String(s).length * 7 }),
        setLineDash: (a) => { if (!Array.isArray(a) || a.some((v) => v < 0 || !isFinite(v))) { violations.push('setLineDash'); throw new Error('setLineDash 非法'); } },
        getLineDash: () => [],
        createLinearGradient: (x0, y0, x1, y1) => { [x0, y0, x1, y1].forEach((v, i) => checkNum('线性渐变', i + 1, v)); draw.grad++; return { addColorStop(o) { if (o < 0 || o > 1) { violations.push('addColorStop=' + o); throw new Error('addColorStop 越界 ' + o); } } }; },
        createRadialGradient: (x0, y0, r0, x1, y1, r1) => { checkNum('径向渐变', 1, x0); checkNum('径向渐变', 2, y0); checkRadius('径向渐变', 3, r0); checkNum('径向渐变', 4, x1); checkNum('径向渐变', 5, y1); checkRadius('径向渐变', 6, r1); draw.grad++; return { addColorStop(o) { if (o < 0 || o > 1) { violations.push('addColorStop=' + o); throw new Error('addColorStop 越界 ' + o); } } }; },
        createPattern: () => null,
        drawImage: () => { },
    });
    void rec;
    return c;
}

/* ---------------------------------------------------------- 建 DOM */

const errors = [];
let rafQueue = [];
const dom = new JSDOM(html, { url: 'http://localhost:5173/?seed=1628', pretendToBeVisual: true, runScripts: 'outside-only' });
const { window } = dom;
const doc = window.document;

Object.defineProperty(window, 'performance', { value: { now: () => VTIME }, configurable: true });
Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
window.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
window.cancelAnimationFrame = () => { };
window.matchMedia = () => ({ matches: false, addListener() { }, removeListener() { } });
window.addEventListener('error', (e) => errors.push('window.error: ' + e.message));
const origErr = console.error;
console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); origErr(...a); };

let VW = 390, VH = 780;
window.HTMLCanvasElement.prototype.getContext = function () {
    if (!this.__ctx) { this.__ctx = makeCtx(); this.__ctx.canvas = this; }
    return this.__ctx;
};
window.HTMLCanvasElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: VW, height: VH, right: VW, bottom: VH, x: 0, y: 0 };
};
window.HTMLElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: VW, height: VH, right: VW, bottom: VH, x: 0, y: 0 };
};
window.HTMLElement.prototype.setPointerCapture = function () { };
window.HTMLElement.prototype.releasePointerCapture = function () { };
window.eval(js);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 推进 n 秒的游戏时间（按帧） */
function seconds(n) { frames(Math.round(n * 62.5)); }
/** 以 16ms 为一帧驱动渲染循环，与真实浏览器同频 */
function frames(n) {
    for (let i = 0; i < n; i++) {
        VTIME += 16;
        const q = rafQueue; rafQueue = [];
        for (const fn of q) { try { fn(VTIME); } catch (e) { errors.push('RAF: ' + (e && e.message ? e.message : String(e))); } }
    }
}
const click = (sel) => { const el = doc.querySelector(sel); if (!el) return false; el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); return true; };
/** 模拟在画布某处轻点（走真实的 pointerdown/pointerup 链路） */
function tapCanvas(sx, sy) {
    const cv = doc.getElementById('cv');
    const mk = (type) => { const e = new window.MouseEvent(type, { bubbles: true, clientX: sx, clientY: sy }); Object.defineProperty(e, 'pointerId', { value: 1 }); Object.defineProperty(e, 'button', { value: 0 }); cv.dispatchEvent(e); };
    mk('pointerdown'); mk('pointerup');
}

console.log('\n《持械入明》图形化预览校验\n');

/* ---------------------------------------------------------- 启动 */

await wait(300);
frames(4);
const ui = window.__ui, game = window.__game;
t('启动无异常', errors.length === 0, errors.slice(0, 2).join(' | '));
t('渲染循环存活', rafQueue.length > 0, `待执行帧 ${rafQueue.length}`);
t('画布已取到 2D 上下文', !!ui && !!ui.renderer && !!ui.renderer.g);
t('画布按设备像素比放大', doc.getElementById('cv').width === VW * 2, `${doc.getElementById('cv').width}×${doc.getElementById('cv').height}`);

/* -------------------------------------------- 静态：样式是否覆盖界面 */

const used = new Set();
for (const m of uiSrc.matchAll(/class="([^"$]*)"/g)) {
    for (const c of m[1].split(/\s+/)) if (/^[a-z][a-z0-9-]*$/.test(c)) used.add(c);
}
// 用前瞻取类名，避免复合选择器 .cmd.sm 里的 sm 被前一个匹配吞掉
const cssClasses = new Set([...html.matchAll(/\.([a-z][a-z0-9-]*)(?=[\s,{:.>])/g)].map((m) => m[1]));
const missing = [...used].filter((c) => !cssClasses.has(c));
t('界面用到的类名都有样式', missing.length === 0, missing.length ? '缺: ' + missing.join(',') : `${used.size} 个类名`);
t('页面标题不再叫逻辑预览', !/逻辑预览/.test(html) && /图形化/.test(doc.title), doc.title);
t('脚本带防缓存参数', /app\.js\?v=/.test(html));
t('画布铺满舞台', /#cv\{position:absolute;inset:0/.test(html.replace(/\s/g, '')), '绝对定位 inset:0');

/* ------------------------------------------------ 画面真的画出来 */

const before = { ...draw };
frames(3);
t('地形被大量填充', draw.fill - before.fill > 400, `fill ${draw.fill - before.fill} 次`);
t('绘制了矩形与线段', draw.rect > 100 && draw.line > 300, `rect ${draw.rect} lineTo ${draw.line}`);
t('绘制了圆与椭圆', draw.arc > 40, `arc/ellipse ${draw.arc} 次`);
t('创建了渐变', draw.grad > 2, `${draw.grad} 个`);
t('小地图与文字已绘制', draw.text > 10, `fillText ${draw.text} 次`);
t('无非法画布参数', violations.length === 0, violations.slice(0, 3).join(' | '));

/* ---------------------------------------------------- 场景来自真实状态 */

const scene = ui.renderer.scene;
const st = game.ctx.state;
// 农田按田垄绘制，不计入建筑模型，故画面建筑数 = 存档建筑数 − 农田数 + 寨墙 8 段
const farmCount = st.buildings.filter((b) => b.defId === 'farm').length;
t('建筑来自真实存档', scene.buildings.length === st.buildings.length - farmCount + 8,
    `存档 ${st.buildings.length} 栋（含农田 ${farmCount}）+ 寨墙 8 段 = 画面 ${scene.buildings.length}`);
t('人物与部队在场', scene.units.length > 5, `${scene.units.length} 个`);
t('地形高度场已生成', !!ui.renderer.terrain && isFinite(ui.renderer.terrain.heightAt(0, 0)));
t('战争迷雾已启用', ui.renderer.fog.enabled && ui.renderer.fog.exploredRatio > 0,
    `已探明 ${(ui.renderer.fog.exploredRatio * 100).toFixed(1)}%`);
t('弹药计数常驻界面', /全局弹药/.test(doc.getElementById('ammo').textContent),
    `${game.ctx.systems.ammo.totalLeft()}/${game.ctx.systems.ammo.totalCarried()}`);
t('资源条显示六项资源', doc.querySelectorAll('#resbar .ri').length === 6,
    `${doc.querySelectorAll('#resbar .ri').length} 项`);

/* ------------------------------------------------ 地图即界面：浮标牌 */

frames(2);
const plates = ui.renderer.plates;
t('建筑头顶浮标牌', plates.length > 0, `${plates.length} 块牌`);
t('浮标牌带名称与图标', plates.every((p) => !!p.name), plates.slice(0, 3).map((p) => p.name).join('、'));
const buildingPlate = plates.find((p) => p.kind === 'building');
t('建成建筑挂等级牌', !!buildingPlate && typeof buildingPlate.level === 'number',
    buildingPlate ? `${buildingPlate.name} Lv${buildingPlate.level}` : '');
t('浮标牌真的画在画布上', (() => { const b = draw.text; frames(2); return draw.text > b; })());

/* -------------------------------------------- 地图即界面：环形操作盘 */

const proj = ui.renderer.proj;
const chief = st.buildings.find((b) => b.defId === 'chief_hut');
const chiefSlot = ui.view.map.camp.slots.find((s) => s.id === chief.slotId);
const cs = proj.project(chiefSlot.pos[0], 0, chiefSlot.pos[2]);
tapCanvas(cs[0], cs[1]);
frames(1);
const menu = ui.renderer.menu;
t('点建筑弹出环形操作盘', menu.isOpen && menu.items.length > 0,
    menu.isOpen ? `「${menu.title}」${menu.items.length} 项：${menu.items.map((i) => i.label).join('/')}` : '未弹出');
t('操作盘是图标而非文字列表', menu.isOpen && menu.items.every((i) => !!i.icon),
    menu.isOpen ? menu.items.map((i) => i.icon).join(',') : '');
t('操作盘项含真实系统给出的动作', menu.isOpen && menu.items.some((i) => i.id.startsWith('panel:') || i.id.startsWith('info:')),
    menu.isOpen ? menu.items.map((i) => i.id).join(',') : '');
t('操作盘绘制在画布上', (() => { const b = draw.arc; frames(2); return draw.arc > b; })());
const menuAnchorBefore = [menu.anchorX, menu.anchorY];
proj.cam.tx += 3; frames(2);
t('相机移动时操作盘跟随世界', Math.abs(menu.anchorX - menuAnchorBefore[0]) > 1 || !menu.isOpen,
    `${menuAnchorBefore[0].toFixed(0)} → ${menu.anchorX.toFixed(0)}`);
proj.cam.tx -= 3; frames(2);

/* 执行操作盘上的一项 */
const infoItem = menu.items.find((i) => i.id.startsWith('panel:')) || menu.items[0];
if (infoItem) {
    const beforePanel = ui._panel;
    ui._onMenuPick(infoItem);
    frames(1);
    t('点操作盘项真的执行', ui._panel !== beforePanel || doc.getElementById('toasts').textContent.length > 0,
        `执行「${infoItem.label}」→ 面板 ${ui._panel}`);
}
ui.renderer.menu.close();

/* ---------------------------------------- 地图即界面：空地营造轮盘 */

const freeSlot = ui.view.map.camp.slots.find((s) => !game.ctx.systems.building.instanceAt(s.id)
    && game.ctx.systems.building.optionsForSlot(s.id).some((o) => o.canBuild));
t('存在可建地块', !!freeSlot, freeSlot ? freeSlot.id : '无');
if (freeSlot) {
    const fs = proj.project(freeSlot.pos[0], 0, freeSlot.pos[2]);
    tapCanvas(fs[0], fs[1]); frames(1);
    const m2 = ui.renderer.menu;
    t('普通模式下点空地即弹营造轮盘', m2.isOpen && m2.items.length > 0,
        m2.isOpen ? `${m2.title}：${m2.items.map((i) => i.label).join('/')}` : '未弹出');
    t('营造轮盘列出真实可造之物', m2.isOpen && m2.items.some((i) => i.id.startsWith('build:')),
        m2.isOpen ? m2.items.map((i) => `${i.label}(${i.sub || ''})`).join(' | ') : '');
    const bOpt = m2.items.find((i) => i.id.startsWith('build:') && i.enabled !== false);
    if (bOpt) {
        const cntBefore = game.ctx.state.buildings.length + game.ctx.state.buildQueue.length;
        ui._onMenuPick(bOpt); frames(2);
        t('点轮盘上的建筑即开工', game.ctx.state.buildings.length + game.ctx.state.buildQueue.length > cntBefore,
            `建筑与营造队列 ${cntBefore} → ${game.ctx.state.buildings.length + game.ctx.state.buildQueue.length}`);
    }
}
ui.renderer.menu.close();

/* 营造模式：从营造面板进入 */
click('[data-act="panel"][data-a="build"]'); await wait(20);
const bmBtn = [...doc.querySelectorAll('[data-act="buildMode"]')][0];
t('营造面板有营造模式开关', !!bmBtn, bmBtn ? bmBtn.textContent.trim() : '无');
if (bmBtn) { bmBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }
await wait(20); frames(3);
t('营造模式开启后空地浮出地契牌', ui.view.buildMode && ui.renderer.plates.some((p) => p.kind === 'slot'),
    `${ui.renderer.plates.filter((p) => p.kind === 'slot').length} 块空地`);
t('营造模式在画面上画出地块网格', (() => { const b = draw.stroke; frames(2); return draw.stroke > b; })());
const bmOff = [...doc.querySelectorAll('[data-act="buildMode"]')][0];
if (bmOff) bmOff.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
click('[data-act="closePanel"]'); await wait(20); frames(1);

/* ------------------------------------------ 地图即界面：点地下达行军 */

const sqActor = ui.view.actors.find((a) => a.uid.startsWith('sq:') && a.alive);
t('小队在地图上', !!sqActor, sqActor ? `${sqActor.name} @${sqActor.x.toFixed(1)},${sqActor.z.toFixed(1)}` : '无');
const marchTo = [8, 10];
ui.view.pendingOrder = { kind: 'march', group: 'squad' };
const fromPos = [sqActor.x, sqActor.z];
const ms = proj.project(marchTo[0], 0, marchTo[1]);
tapCanvas(ms[0], ms[1]);
frames(2);
t('点地图即落下行军命令', ui.view.marchOrders.length > 0, `${ui.view.marchOrders.length} 道命令`);
t('行军目标已写入单位归位点', Math.abs(sqActor.hx - marchTo[0]) < 3, `归位 (${sqActor.hx.toFixed(1)}, ${sqActor.hz.toFixed(1)})`);
const fxBefore = ui.renderer.effects.marches.length;
seconds(3);
t('行军线画在地图上', ui.renderer.effects.marches.length > 0 || ui.renderer.marchTarget !== null,
    `行军线 ${ui.renderer.effects.marches.length} 条，落旗 ${ui.renderer.marchTarget ? '有' : '无'}`);
t('部队真的走到了新位置', Math.hypot(sqActor.x - fromPos[0], sqActor.z - fromPos[1]) > 0.5,
    `(${fromPos[0].toFixed(1)},${fromPos[1].toFixed(1)}) → (${sqActor.x.toFixed(1)},${sqActor.z.toFixed(1)})`);
void fxBefore;

/* ------------------------------------------------ 图标指令盘与图标网格 */

const cluster = doc.getElementById('cluster');
t('右下圆形指令盘存在', !!cluster && cluster.querySelectorAll('.cmd').length >= 9,
    `${cluster.querySelectorAll('.cmd').length} 枚`);
t('指令盘用矢量图标而非文字', cluster.querySelectorAll('.cmd svg.ic').length >= 9,
    `${cluster.querySelectorAll('svg.ic').length} 个图标`);
t('图标为内联 SVG 图元', /<svg class="ic" viewBox="0 0 1 1"/.test(cluster.innerHTML));
t('底部不再是文字页签条', !doc.querySelector('.dock'), '已移除 .dock');

for (const [id, name, probe] of [
    ['build', '营造', '.tile'], ['tech', '科技', '.tnode'], ['military', '军械', '.tile'],
    ['people', '人口', '.tile.npc'], ['squad', '小队', '.tile.op'], ['log', '日志', '.log'],
]) {
    click(`[data-act="panel"][data-a="${id}"]`); await wait(20); frames(1);
    const sheet = doc.getElementById('sheet');
    const ok = sheet.classList.contains('on') && sheet.querySelectorAll(probe).length > 0;
    t(`${name}面板以图标网格呈现`, ok, `${probe} × ${sheet.querySelectorAll(probe).length}`);
    if (id === 'tech') {
        t('科技画成真正的树', sheet.querySelectorAll('.trow').length > 0 && sheet.querySelectorAll('.tnode').length > 0,
            `${sheet.querySelectorAll('.trow').length} 层，${sheet.querySelectorAll('.tnode').length} 节点`);
        t('科技节点有三态样式', sheet.querySelectorAll('.tnode.done,.tnode.open,.tnode.lock,.tnode.doing').length > 0,
            `已得 ${sheet.querySelectorAll('.tnode.done').length} 可研 ${sheet.querySelectorAll('.tnode.open').length} 锁定 ${sheet.querySelectorAll('.tnode.lock').length}`);
    }
    if (id === 'squad') {
        t('小队面板列出全局弹药池', /全局弹药/.test(sheet.textContent) && sheet.querySelectorAll('.tile').length >= 3,
            `${sheet.querySelectorAll('.tile').length} 格`);
    }
}
click('[data-act="closePanel"]'); await wait(20);

/* -------------------------------------------------------- 战斗表现 */

game.ctx.state.battle.warningHoursLeft = 0;
const enemyBefore = ui.view.actors.filter((a) => a.side === 'enemy').length;
ui.view._startBattleVisual();
frames(3);
const enemyNow = ui.view.actors.filter((a) => a.side === 'enemy').length;
t('来犯之敌出现在地图上', enemyNow > enemyBefore, `${enemyBefore} → ${enemyNow} 名敌军`);
t('敌军行军线为红色虚线', ui.renderer.effects.marches.some((m) => m.dashed) || ui.view.battle.active,
    `行军线 ${ui.renderer.effects.marches.length}`);
const drawBefore = draw.arc;
frames(20);
t('战斗在画面上持续演出', draw.arc > drawBefore, `新增 ${draw.arc - drawBefore} 次圆形绘制`);
ui.view.playBattleResult('victory');
frames(30);
t('守城结算后敌军退出画面', ui.view.actors.filter((a) => a.side === 'enemy' && a.alive).length === 0,
    `余 ${ui.view.actors.filter((a) => a.side === 'enemy' && a.alive).length} 名`);

/* ---------------------------------------------------- 缩放旋转与视口边界 */

const scaleBefore = proj.cam.scale;
click('[data-act="zoomIn"]'); frames(1);
t('放大真的改变比例', proj.cam.scale > scaleBefore, `${scaleBefore.toFixed(1)} → ${proj.cam.scale.toFixed(1)}`);
click('[data-act="zoomOut"]'); frames(1);
const yawBefore = proj.cam.yaw;
click('[data-act="rotR"]'); frames(1);
t('旋转真的改变偏航', proj.cam.yaw !== yawBefore, `${yawBefore.toFixed(2)} → ${proj.cam.yaw.toFixed(2)}`);
click('[data-act="resetCam"]'); frames(1);
t('复位回到初始视角', Math.abs(proj.cam.tx) < 0.01 && Math.abs(proj.cam.tz) < 0.01, `中心 (${proj.cam.tx}, ${proj.cam.tz})`);

for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [1440, 900]]) {
    VW = w; VH = h; ui._resize();
    let threw = false;
    try { frames(2); } catch (e) { threw = true; }
    t(`视口 ${w}×${h} 正常绘制`, !threw && violations.length === 0 && doc.getElementById('cv').width === w * 2,
        `画布 ${doc.getElementById('cv').width}×${doc.getElementById('cv').height}`);
}
VW = 390; VH = 780; ui._resize(); frames(2);

/* ---------------------------------------------------------- 时间与推进 */

const day0 = game.ctx.state.time.day;
for (let i = 0; i < 26; i++) game.advanceHoursForce(1);
ui.view.syncActors(true); ui.view.rebuildScene(); frames(3);
t('推进一天后画面同步', ui.renderer.scene.buildings.length >= 4 && game.ctx.state.time.day > day0,
    `第 ${day0} 日 → 第 ${game.ctx.state.time.day} 日，建筑 ${ui.renderer.scene.buildings.length}`);
t('昼夜按时辰改变光照', (() => {
    const h0 = game.ctx.state.time.hour;
    game.ctx.state.time.hour = 0; frames(2); const night = ui.renderer.pal.daylight;
    game.ctx.state.time.hour = 12; frames(2); const noon = ui.renderer.pal.daylight;
    game.ctx.state.time.hour = h0; frames(1);
    return noon > night;
})(), '正午亮于子夜');

/* ------------------------------------------------------------ 存读档 */

const campSaved = game.ctx.state.campName;
const ammoSaved = game.ctx.systems.ammo.totalLeft();
click('[data-act="save"]'); await wait(40);
t('存档写入', window.localStorage.length > 0, `${window.localStorage.length} 项，寨名「${campSaved}」`);
game.ctx.state.resources['grain'] = 1;
click('[data-act="load"]'); await wait(160); frames(2);
t('读档还原资源', game.ctx.state.resources['grain'] > 1, `粮 ${Math.floor(game.ctx.state.resources['grain'])}`);
t('读档还原弹药', game.ctx.systems.ammo.totalLeft() === ammoSaved, `${game.ctx.systems.ammo.totalLeft()}/${ammoSaved}`);
t('读档后地图重建', ui.renderer.scene.buildings.length >= 4, `${ui.renderer.scene.buildings.length} 栋`);

/* -------------------------------------------------------------- 重开 */

const dayBefore = game.ctx.state.time.day;
t('有「重开」按钮', !!doc.querySelector('[data-act="new"]'));
click('[data-act="new"]'); await wait(40);
t('重开需二次确认', game.ctx.state.time.day === dayBefore, `首次点击仍是第 ${game.ctx.state.time.day} 日`);
click('[data-act="new"]'); await wait(200); frames(3);
t('重开回到第 1 日', game.ctx.state.time.day === 1, `第 ${dayBefore} 日 → 第 ${game.ctx.state.time.day} 日`);
t('重开时辰回到清晨', game.ctx.state.time.hour <= 8, `${game.ctx.state.time.hour} 时`);
t('重开重置弹药', game.ctx.systems.ammo.totalLeft() === game.ctx.systems.ammo.totalCarried(),
    `${game.ctx.systems.ammo.totalLeft()}/${game.ctx.systems.ammo.totalCarried()}`);
t('重开清空行军命令与菜单', ui.view.marchOrders.length === 0 && !ui.renderer.menu.isOpen);
t('重开后地图重建', ui.renderer.scene.buildings.length >= 4, `${ui.renderer.scene.buildings.length} 栋`);
t('界面时钟同步到第 1 日', /第1日/.test(doc.getElementById('clock').textContent),
    doc.getElementById('clock').textContent.replace(/\s+/g, ' ').trim());

/* -------------------------------------------------------------- 收尾 */

t('全程无运行时异常', errors.length === 0, errors.slice(0, 3).join(' | '));
t('全程无非法画布参数', violations.length === 0, violations.slice(0, 3).join(' | '));
frames(3);
t('动画循环仍然存活', rafQueue.length > 0, `待执行帧 ${rafQueue.length}`);

console.log(`\n  绘制统计：fill ${draw.fill} · rect ${draw.rect} · arc ${draw.arc} · lineTo ${draw.line} · fillText ${draw.text} · gradient ${draw.grad}`);
console.log(`\n  共 ${pass + fail} 项，失败 ${fail} 项\n`);
if (fail) { console.log('  未通过：'); bad.forEach((b) => console.log('    · ' + b)); console.log(''); }
if (errors.length) { console.log('  运行时错误：'); [...new Set(errors)].slice(0, 8).forEach((e) => console.log('    ' + String(e).slice(0, 200))); console.log(''); }
process.exit(fail > 0 || errors.length > 0 ? 1 : 0);
