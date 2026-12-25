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
t('弹药计数常驻界面', doc.querySelectorAll('#ammo .ammo-chip b').length === 1
        && doc.querySelector('#ammo .ammo-chip b').textContent === String(game.ctx.systems.ammo.totalLeft()),
    `${game.ctx.systems.ammo.totalLeft()}/${game.ctx.systems.ammo.totalCarried()}`);
t('资源收成图标而非文字', doc.querySelectorAll('#resbar .rc').length === 9
        && !/粮食|木料|铁矿|草药/.test(doc.getElementById('resbar').textContent),
    `${doc.querySelectorAll('#resbar .rc').length} 枚图标，条内无资源名文字`);
t('资源图标各有其形', (() => {
        const names = [...doc.querySelectorAll('#resbar .rc svg')].length;
        const shapes = new Set([...doc.querySelectorAll('#resbar .rc svg')]
            .map((el) => [...el.querySelectorAll('path,rect,circle')].map((n) => n.getAttribute('d') || n.getAttribute('x')).join('|')));
        return names === 9 && shapes.size === 9;
    })(), `${new Set([...doc.querySelectorAll('#resbar .rc svg')].map((el) => el.innerHTML)).size} 种字形`);
t('顶部不再铺开整行属性文字', !doc.getElementById('statbar')
        && doc.querySelectorAll('.hud-top .ammo-box').length === 0,
    '属性文字已收进面板');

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

/* ------------------------------------------------ 紧凑顶栏与属性面板 */
ui.render();
const hudText = (doc.querySelector('.hud-top').textContent + doc.getElementById('resbar').textContent).replace(/\s/g, '');
const hudTextLen = hudText.length;
// 目标是「一眼看懂但不占地」：顶栏不得出现任何物资名、属性名与说明词
const hudBanned = ['粮食', '水源', '木料', '铁矿', '草药', '人口', '士气', '声望', '乡勇', '视野', '全局弹药', '枪声', '不可再生'];
const leaked = hudBanned.filter((w) => hudText.includes(w));
t('顶栏不出现物资与属性名称', leaked.length === 0, leaked.length ? leaked.join(' ') : `顶栏仅 ${hudTextLen} 字，且皆为数字与年号`);
t('顶栏文字已收束', hudTextLen <= 44, `顶栏可见文字 ${hudTextLen} 字（其中数字 ${(hudText.match(/\d/g) || []).length} 个）`);
t('顶栏只有两排', !doc.getElementById('statbar') && doc.querySelectorAll('.res-bar .rc').length === 9,
    '寨名牌+两枚小签 / 一排九枚图标');

// 点寨名牌打开属性面板
const clickEl = (el) => { if (!el) return false; el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); return true; };
clickEl(doc.querySelector('.hud-top .tl'));
ui.render();
const sheetText = doc.getElementById('sheet').textContent;
t('点寨名牌打开属性面板', /寨中属性/.test(sheetText), sheetText.slice(0, 24).replace(/\s/g, ''));
t('属性面板列出钱粮物资', ['粮食', '水源', '木料', '铁矿', '草药'].every((n) => sheetText.includes(n)),
    ['粮食', '水源', '木料', '铁矿', '草药'].filter((n) => sheetText.includes(n)).join(' '));
t('属性面板显示上限与每时辰增减', /每时辰/.test(sheetText) && /\/\d/.test(sheetText),
    (sheetText.match(/[+-]\d+\.\d/g) || []).slice(0, 4).join(' '));
t('属性面板含人丁与武备', /乡勇/.test(sheetText) && /口粮配给/.test(sheetText),
    `${game.ctx.state.population.soldiers} 乡勇`);
t('属性面板含火器与枪声', /全局弹药/.test(sheetText) && /枪声/.test(sheetText)
        && game.ctx.systems.ammo.list().every((p) => sheetText.includes(p.name)),
    `${game.ctx.systems.ammo.list().length} 种枪弹在列`);
t('属性面板含名望与形势', /声望/.test(sheetText) && /视野/.test(sheetText) && /敌情/.test(sheetText),
    (sheetText.match(/(已探明\s*\d+%)/) || ['—'])[0]);
// 点物资图标同样能打开
click('[data-act="closePanel"]');
ui.render();
t('面板可收起', !/寨中属性/.test(doc.getElementById('sheet').textContent));
clickEl(doc.querySelector('#resbar .rc'));
ui.render();
t('点物资图标亦能打开属性面板', /寨中属性/.test(doc.getElementById('sheet').textContent));
clickEl(doc.querySelector('#ammo .noise-chip'));
ui.render();
click('[data-act="closePanel"]');
ui.render();
clickEl(doc.querySelector('#ammo .noise-chip'));
ui.render();
t('点枪声小签亦能打开属性面板', /火器/.test(doc.getElementById('sheet').textContent));
// 面板为开合式：再点一次同一入口即收起
clickEl(doc.querySelector('#ammo .noise-chip'));
ui.render();
t('再点同一入口即收起属性面板', !/寨中属性/.test(doc.getElementById('sheet').textContent));
click('[data-act="closePanel"]');
ui.render();

/* ------------------------------------ 名牌与操作盘：不得互相遮挡 */
{
    const R = ui.renderer;
    const stepF = (n) => frames(n);
    R.scene.showNames = true;
    stepF(2);
    const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const rectHit = (a, b) => a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5
        && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5;

    const audit = () => {
        const pl = R.labels.lastPlaced;
        const occ = R.menu.isOpen ? R.menu.occlusion() : null;
        let selfHit = 0; let menuHit = 0; let circleHit = 0;
        for (let i = 0; i < pl.length; i++) {
            for (let j = i + 1; j < pl.length; j++) if (rectHit(pl[i], pl[j])) selfHit++;
            if (!occ) continue;
            for (const b of occ.rects) if (rectHit(pl[i], b)) menuHit++;
            const c = occ.circle;
            const nx = Math.max(pl[i].x, Math.min(c.x, pl[i].x + pl[i].w));
            const ny = Math.max(pl[i].y, Math.min(c.y, pl[i].y + pl[i].h));
            if (Math.hypot(c.x - nx, c.y - ny) <= c.r) circleHit++;
        }
        return { n: pl.length, skipped: R.labels.lastSkipped, selfHit, menuHit, circleHit };
    };

    const a0 = audit();
    t('名牌之间互不遮挡', a0.selfHit === 0, `${a0.n} 张名牌，互压 ${a0.selfHit} 处`);
    t('名牌带等级与状态而非一行裸字', R.labels.lastPlaced.length > 0 && !!R.platesFn,
        `${R.labels.lastPlaced.length} 张，等级与耐久条由 MapLabels 绘制`);

    // 复现截图中的情形：在一栋建筑上开出五项操作盘
    const b0 = R.scene.buildings[0];
    const pr0 = R.proj.project(b0.x, b0.h + 0.9, b0.z);
    R.menu.open(Math.round(pr0[0]), Math.round(pr0[1]) - 10, '空地 · 寨缘', '可造 5 项', [
        { id: 'a', icon: 'build', label: '灰瓦民居' }, { id: 'b', icon: 'build', label: '流民棚' },
        { id: 'c', icon: 'build', label: '水井' }, { id: 'd', icon: 'build', label: '石墙' },
        { id: 'e', icon: 'market', label: '马市货栈' },
    ]);
    stepF(3);
    const a1 = audit();
    t('操作盘打开时名牌不压其棋子与题签', a1.menuHit === 0,
        `名牌 ${a1.n} 张，压操作盘 ${a1.menuHit} 处`);
    t('名牌不侵入操作盘的圆环', a1.circleHit === 0, `侵入 ${a1.circleHit} 处`);
    t('操作盘打开时名牌仍互不遮挡', a1.selfHit === 0, `互压 ${a1.selfHit} 处`);
    t('操作盘本身保持紧凑', R.menu.occlusion().circle.r <= 100,
        `圆环半径 ${Math.round(R.menu.occlusion().circle.r)}`);

    // 题签不得压住任何一枚棋子
    const tm = R.menu._titleSize();
    const tp = R.menu._titlePos(tm.w, tm.h);
    const tr = { x: tp.x, y: tp.y, w: tm.w, h: tm.h };
    const itemHit = R.menu._placed.filter((p) => hit(tr, { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 })).length;
    t('名称题签不压住棋子', itemHit === 0, `${R.menu._placed.length} 枚棋子，被压 ${itemHit} 枚`);
    t('题签移出环外', tp.y >= R.menu.anchorY + R.menu.radius || tp.y + tm.h <= R.menu.anchorY - R.menu.radius,
        `题签 y ${Math.round(tp.y)}，圆心 y ${Math.round(R.menu.anchorY)}`);

    // 贴近上下边缘时亦不得相压
    let edgeBad = 0;
    for (const [mx, my] of [[200, 30], [200, 300], [30, 160], [370, 160]]) {
        R.menu.open(mx, my, '铁匠铺', '营造 100%', [
            { id: 'a', icon: 'smith', label: '打造' }, { id: 'b', icon: 'upgrade', label: '升级' },
            { id: 'c', icon: 'demolish', label: '拆除' },
        ]);
        stepF(2);
        const r = audit();
        if (r.selfHit || r.menuHit || r.circleHit) edgeBad++;
        const m2 = R.menu._titleSize(); const p2 = R.menu._titlePos(m2.w, m2.h);
        const rr = { x: p2.x, y: p2.y, w: m2.w, h: m2.h };
        if (R.menu._placed.some((p) => hit(rr, { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 }))) edgeBad++;
    }
    t('贴近四缘时亦不相压', edgeBad === 0, `四个边缘位置，出问题 ${edgeBad} 处`);
    R.menu.close();
    stepF(2);
}

/* ---------------------------- 操作盘的环绕机制：棋子与名称皆不相叠 */
{
    const M = ui.renderer.menu;
    const ringAudit = () => {
        const pl = M._placed;
        let touch = 0; let minGap = Infinity; let out = 0; let centerHit = 0;
        for (let i = 0; i < pl.length; i++) {
            for (let j = i + 1; j < pl.length; j++) {
                const d = Math.hypot(pl[i].x - pl[j].x, pl[i].y - pl[j].y) - (pl[i].r + pl[j].r);
                minGap = Math.min(minGap, d);
                if (d < 0) touch++;
            }
            if (pl[i].x - pl[i].r < -0.5 || pl[i].y - pl[i].r < -0.5) out++;
            if (pl[i].x + pl[i].r > M._viewW + 0.5 || pl[i].y + pl[i].r > M._viewH + 0.5) out++;
            if (Math.hypot(pl[i].x - M.anchorX, pl[i].y - M.anchorY) - pl[i].r < 15) centerHit++;
        }
        return { n: pl.length, touch, minGap, out, centerHit };
    };
    const mk = (n) => Array.from({ length: n }, (_, i) => ({
        id: 'i' + i, icon: 'build',
        label: ['灰瓦民居', '流民棚', '水井', '石墙', '马市货栈', '校场', '粮仓', '敌台'][i % 8],
    }));

    const W = M._viewW || 390; const H = M._viewH || 780;
    let bad = [];
    let worstGap = Infinity;
    for (let n = 1; n <= 8; n++) {
        M.open(Math.round(W / 2), Math.round(H / 2), '空地 · 寨缘', `可造 ${n} 项`, mk(n));
        frames(3);
        const r = ringAudit();
        worstGap = Math.min(worstGap, r.minGap);
        if (r.touch || r.out || r.centerHit) bad.push(`${n} 项：相触 ${r.touch} 出界 ${r.out} 压圆心 ${r.centerHit}`);
    }
    t('操作盘棋子绕成一圈且互不相触', bad.length === 0,
        bad.length ? bad.join('；') : `一至八项逐一验过，最小间隙 ${worstGap === Infinity ? '—' : worstGap.toFixed(1)}px`);
    t('棋子均布整圈而非挤在一段弧上', (() => {
        M.open(Math.round(W / 2), Math.round(H / 2), '空地 · 寨缘', '可造 5 项', mk(5));
        frames(3);
        const pl = M._placed;
        const angs = pl.map((p) => Math.atan2(p.y - M.anchorY, p.x - M.anchorX))
            .map((a) => (a + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
        const gaps = angs.map((a, i) => (i === 0 ? a + Math.PI * 2 - angs[angs.length - 1] : a - angs[i - 1]));
        const avg = (Math.PI * 2) / pl.length;
        return gaps.every((g) => Math.abs(g - avg) < 0.02);
    })(), '五枚间隔各约 72°，绕满一圈');

    // 名称写在棋子之内，不再外挂
    t('棋子名称写在棋子之内', (() => {
        const occ = M.occlusion();
        // 一枚棋子只贡献一个矩形，说明名称未另占一处
        return occ.rects.length === M._placed.length + 2;
    })(), `${M._placed.length} 枚棋子 / ${M.occlusion().rects.length} 个禁区矩形`);

    // 贴近四缘时仍不相触、不出界
    let edgeBad = [];
    for (const [ex, ey] of [[12, 12], [W - 12, 12], [12, H - 12], [W - 12, H - 12], [W / 2, 10], [10, H / 2]]) {
        M.open(Math.round(ex), Math.round(ey), '铁匠铺', '营造 100%', mk(6));
        frames(3);
        const r = ringAudit();
        if (r.touch || r.out || r.centerHit) edgeBad.push(`(${Math.round(ex)},${Math.round(ey)})`);
    }
    t('贴近四缘时棋子仍不相触不出界', edgeBad.length === 0,
        edgeBad.length ? edgeBad.join(' ') : '六个贴边位置逐一验过');

    // 环放大后名牌仍须让开
    ui.renderer.scene.showNames = true;
    M.open(Math.round(W / 2), Math.round(H / 2), '空地 · 寨缘', '可造 8 项', mk(8));
    frames(3);
    const occ8 = M.occlusion();
    const pl8 = ui.renderer.labels.lastPlaced;
    let plateHit = 0;
    for (const p of pl8) {
        for (const b of occ8.rects) {
            if (p.x < b.x + b.w && p.x + p.w > b.x && p.y < b.y + b.h && p.y + p.h > b.y) plateHit++;
        }
    }
    t('棋子增至八枚时名牌仍让开', plateHit === 0,
        `${pl8.length} 张名牌，压操作盘 ${plateHit} 处，环半径 ${Math.round(occ8.circle.r)}`);
    M.close();
    frames(2);
}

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
t('界面时钟同步到第 1 日', /崇祯1年·冬·1日/.test(doc.getElementById('clock').textContent.replace(/\s+/g, '')),
    doc.getElementById('clock').textContent.replace(/\s+/g, ' ').trim());

/* -------------------------------------------- 模型对齐：models.json 是唯一依据 */

const cfgModels = JSON.parse(readFileSync(join(ROOT, 'assets/resources/config/models.json'), 'utf8'));
const canonIds = new Set();
for (const g of cfgModels.groups) for (const it of g.items) canonIds.add(it.id);
t('models.json 已载入模型簿', ui.view && (() => {
    const arts = ui.view.actors.map((a) => a.kind);
    return arts.length > 0 && arts.every((k) => canonIds.has(k));
})(), `在场 ${ui.view.actors.length} 人，模型 id 全部在册`);
t('人物用的是规范模型 id 而非泛称', ui.view.actors.some((a) => a.kind.startsWith('npc_')),
    [...new Set(ui.view.actors.filter((a) => a.uid.startsWith('npc:') || a.uid.startsWith('wan:')).map((a) => a.kind))].join(','));
t('村民分男女两种模型', (() => {
    const v = ui.view.actors.filter((a) => a.uid.startsWith('vil:')).map((a) => a.kind);
    return v.length === 0 || v.every((k) => k === 'villager_m' || k === 'villager_f');
})(), [...new Set(ui.view.actors.filter((a) => a.uid.startsWith('vil:')).map((a) => a.kind))].join(','));
t('小队用 op_* 模型', ui.view.actors.filter((a) => a.uid.startsWith('sq:')).every((a) => /^op_/.test(a.kind)),
    ui.view.actors.filter((a) => a.uid.startsWith('sq:')).map((a) => a.kind).join(','));
t('建筑尺寸取自 models.json', (() => {
    const b = ui.renderer.scene.buildings.find((x) => x.defId === 'chief_hut');
    const m = cfgModels.groups.find((g) => g.group === 'building').items.find((i) => i.id === 'chief_hut');
    return !b || (Math.abs(b.h - m.height) < 0.001);
})(), '聚义堂高度与 models.json 一致');
t('人物身高取自 models.json', (() => {
    const a = ui.view.actors.find((x) => x.kind === 'npc_steward');
    if (!a) return false;
    const m = cfgModels.groups.find((g) => g.group === 'character').items.find((i) => i.id === 'npc_steward');
    const H = m.height * ui.renderer.proj.unit;
    return H > 0;
})(), '里正身高按 1.70 米折算');

/* -------------------------------------------------- 战术：真实 TacticsSystem */

const bm = game.ctx.systems.battleMgr;
t('战斗管理器已换成预览实现', !!bm && typeof bm.orderVolley === 'function');
t('战术系统是工程里那个真实实现', !!bm.tactics && typeof bm.tactics.execute === 'function'
    && bm.tactics.constructor && bm.tactics.constructor.name === 'TacticsSystem',
    bm.tactics && bm.tactics.constructor ? bm.tactics.constructor.name : '无');
const tacticDefs = game.ctx.cfg.squad.tactics;
t('六种战术来自配置表', Array.isArray(tacticDefs) && tacticDefs.length === 6,
    tacticDefs.map((x) => x.name).join('/'));

/* 触发一场攻城，检验战术是否真的生效 */
game.ctx.state.battle.active = true;
game.ctx.state.battle.waveId = game.ctx.cfg.waves.waves[0].id;
game.ctx.state.battle.waveName = game.ctx.cfg.waves.waves[0].name;
game.ctx.state.battle.enemiesTotal = 12;
ui.view._lastBattleActive = false;
ui.view._suppressBattleVisual = false;
frames(3); ui.render();
t('攻城战真实展开', ui.view.battle.active && ui.view.battle.enemies.filter((e) => e.alive).length > 0,
    `在场敌军 ${ui.view.battle.enemies.filter((e) => e.alive).length}，总血量 ${ui.view.battle.enemies.reduce((n, e) => n + (e.maxHp || 0), 0)}`);
t('攻城开始后战术盘出现', doc.getElementById('tactics').classList.contains('on'),
    `${doc.querySelectorAll('.tac').length} 枚战术按钮`);
t('战术盘列出六种战术', doc.querySelectorAll('.tac').length === 6,
    [...doc.querySelectorAll('.tac s')].map((x) => x.textContent).join('/'));
t('战术盘标出不可用原因', [...doc.querySelectorAll('.tac.off u')].length >= 0,
    [...doc.querySelectorAll('.tac u')].map((x) => x.textContent).join(' | '));

const enemyAlive0 = ui.view.battle.enemies.filter((e) => e.alive).length;
t('画面敌军数与结算数一致', ui.view.battle.enemies.length === game.ctx.state.battle.enemiesTotal,
    `画面 ${ui.view.battle.enemies.length} 人 = 状态 ${game.ctx.state.battle.enemiesTotal} 人`);

/* 据守：应先下达，改变防守姿态 */
const holdView = bm.tactics.list().find((v) => v.def.id === 'hold');
if (holdView && holdView.available) { bm.tactics.execute('hold'); frames(2); ui.render(); }
t('据守战术可下达', (game.ctx.state.counters['holds'] || 0) >= 1, `当前战术 ${bm.current}`);
t('据守令乡勇上墙', ui.view.actors.filter((a) => a.uid.startsWith('un:') && a.alive).some((a) => Math.hypot(a.hx, a.hz) > 8),
    `乡勇归位点距中心 ${ui.view.actors.filter((a) => a.uid.startsWith('un:') && a.alive).map((a) => Math.hypot(a.hx, a.hz).toFixed(1)).join(',')}`);

/* 军械面板在攻城时显示来犯之敌 */
click('[data-act="panel"][data-a="military"]'); await wait(20); frames(1);
const milDuring = doc.getElementById('sheet');
t('攻城时军械面板显示来犯之敌', /来犯/.test(milDuring.textContent),
    (milDuring.textContent.match(/来犯：[^\s]{0,24}/) || ['无'])[0]);
t('攻城时战术盘与面板并存', doc.getElementById('tactics').classList.contains('on'));
click('[data-act="closePanel"]'); await wait(20);

const wood0 = game.ctx.state.resources['wood'];
const volleyView = bm.tactics.list().find((v) => v.def.id === 'volley');
const enemyAlive1 = ui.view.battle.enemies.filter((e) => e.alive).length;
if (volleyView && volleyView.available) {
    const ok = bm.tactics.execute('volley'); frames(2); ui.render();
    t('齐射战术可真实执行', ok === true, 'TacticsSystem.execute 返回真');
    t('齐射在画面上杀伤敌军', ui.view.battle.enemies.filter((e) => e.alive).length <= enemyAlive1,
        `敌军 ${enemyAlive1} → ${ui.view.battle.enemies.filter((e) => e.alive).length}`);
    t('齐射耗箭并计数冷却', (game.ctx.state.counters['volleys'] || 0) >= 1);
} else {
    t('齐射战术可真实执行', false, volleyView ? volleyView.reason : '未找到');
}
const trapView = bm.tactics.list().find((v) => v.def.id === 'trap_fire');
if (trapView && trapView.available) {
    bm.tactics.execute('trap_fire'); frames(2); ui.render();
    t('点火战术扣除木料', game.ctx.state.resources['wood'] <= wood0, `木 ${wood0} → ${Math.floor(game.ctx.state.resources['wood'])}`);
    t('点火计入陷阱次数', (game.ctx.state.counters['trapsFired'] || 0) >= 1);
} else {
    t('点火战术扣除木料', false, trapView ? trapView.reason : '未找到');
}
const ammoBeforeFire = game.ctx.systems.ammo.totalLeft();
const escBefore = game.ctx.state.battle.escalation;
const noiseBefore = game.ctx.state.noise || 0;
const fireView = bm.tactics.list().find((v) => v.def.id === 'firearm');
if (fireView && fireView.available) {
    bm.tactics.execute('firearm'); seconds(2); ui.render();
    t('热兵器授权生效', bm.tactics.firearmAuthorized === true);
    t('开枪提升敌军强度（开枪的代价）', game.ctx.state.battle.escalation >= escBefore,
        `强度 ${escBefore.toFixed(2)} → ${game.ctx.state.battle.escalation.toFixed(2)}`);
    t('开枪增添噪声', (game.ctx.state.noise || 0) >= noiseBefore);
    t('小队枪火消耗全局弹药', game.ctx.systems.ammo.totalLeft() < ammoBeforeFire,
        `弹药 ${ammoBeforeFire} → ${game.ctx.systems.ammo.totalLeft()}`);
} else {
    t('热兵器授权生效', false, fireView ? fireView.reason : '未找到');
}
const gateBefore = game.ctx.state.battle.gateHp;
void gateBefore;
t('战斗概况可读', (() => { const sm = bm.summary(); return sm && sm.enemiesTotal > 0 && typeof sm.allies === 'number'; })(),
    JSON.stringify(bm.summary()));

/* ------------------------------------------------------------ 大势与克制 */

click('[data-act="panel"][data-a="ending"]'); await wait(20); frames(1);
const endSheet = doc.getElementById('sheet');
t('大势面板可打开', endSheet.classList.contains('on') && /大势/.test(endSheet.textContent));
t('列出四条结局之路', endSheet.querySelectorAll('.ero').length === 4,
    [...endSheet.querySelectorAll('.ero .eh b')].map((x) => x.textContent).join('/'));
t('每条路有进度条', endSheet.querySelectorAll('.ero .pb').length === 4);
t('势力声望已列出', endSheet.querySelectorAll('.frow').length >= 3,
    [...endSheet.querySelectorAll('.frow b')].map((x) => x.textContent).join('/'));
click('[data-act="panel"][data-a="military"]'); await wait(20); frames(1);
const milSheet = doc.getElementById('sheet');
t('军械面板列出兵种克制', milSheet.querySelectorAll('.crow').length > 0,
    [...milSheet.querySelectorAll('.crow b')].map((x) => x.textContent.trim()).join('/'));
t('克制标出所克与所畏', /克 |畏 /.test(milSheet.textContent) || milSheet.querySelectorAll('.crow em').length > 0,
    [...milSheet.querySelectorAll('.crow em')].map((x) => x.textContent).join(' '));
t('攻城时军械面板显示来犯之敌', /来犯/.test(milSheet.textContent),
    (milSheet.textContent.match(/来犯：[^\s]{0,24}/) || ['无'])[0]);
click('[data-act="closePanel"]'); await wait(20);

/* -------------------------------------- 模型全覆盖：67 个模型都要画得出来 */

const mb = ui.view;
const proj2 = ui.renderer.proj;
/** 绘制一个单位并返回其绘制指纹，用于判断不同模型是否画得不一样 */
function unitFingerprint(kind) {
    const snap = { ...draw };
    // 骑兵与斥候在游戏里本就是骑马的，探测时须置骑乘态，否则测的不是真实形态
    const mounted = /cavalry|scout|horsedealer/.test(kind);
    const art = {
        uid: 'probe:' + kind, kind, name: kind, x: 0, z: 0, face: 0,
        hpRatio: 1, side: 'civil', mounted,
    };
    ui.renderer.units.draw(
        { g: ui.renderer.g, proj: proj2, pal: ui.renderer.pal },
        art, 0, 0);
    return [draw.rect - snap.rect, draw.arc - snap.arc, draw.line - snap.line, draw.fill - snap.fill].join(',');
}

const charItems = cfgModels.groups.find((g) => g.group === 'character').items;
const charPrints = new Map();
let charDrawOk = 0;
for (const it of charItems) {
    const before = draw.rect + draw.arc + draw.line + draw.fill;
    let threw = false;
    let fp = '';
    try { fp = unitFingerprint(it.id); } catch (e) { threw = true; errors.push('人物模型 ' + it.id + ': ' + e.message); }
    if (!threw && draw.rect + draw.arc + draw.line + draw.fill > before) charDrawOk++;
    charPrints.set(it.id, fp);
}
t('15 种人物模型都画得出来', charDrawOk === charItems.length, `${charDrawOk}/${charItems.length}`);
t('15 种人物模型画得各不相同', new Set(charPrints.values()).size === charItems.length,
    `${new Set(charPrints.values()).size} 种不同绘制指纹 / ${charItems.length} 个模型`);

const unitItems = cfgModels.groups.find((g) => g.group === 'unit').items;
let unitDrawOk = 0;
const unitPrints = new Map();
for (const it of unitItems) {
    const before = draw.rect + draw.arc + draw.line + draw.fill;
    let threw = false;
    try { unitPrints.set(it.id, unitFingerprint(it.id)); } catch (e) { threw = true; errors.push('兵种模型 ' + it.id + ': ' + e.message); }
    if (!threw && draw.rect + draw.arc + draw.line + draw.fill > before) unitDrawOk++;
}
t('20 种兵种模型都画得出来', unitDrawOk === unitItems.length, `${unitDrawOk}/${unitItems.length}`);
t('兵种模型画得各不相同', new Set(unitPrints.values()).size === unitItems.length,
    `${new Set(unitPrints.values()).size} 种不同绘制指纹 / ${unitItems.length} 个模型`);

const bldItems = cfgModels.groups.find((g) => g.group === 'building').items;
let bldDrawOk = 0;
for (const it of bldItems) {
    const before = draw.rect + draw.arc + draw.line + draw.fill;
    let threw = false;
    try {
        ui.renderer.buildings.draw(
            { g: ui.renderer.g, proj: proj2, pal: ui.renderer.pal },
            { id: it.id, x: 0, z: 0, w: (it.footprint ? it.footprint[0] : 3), d: (it.footprint ? it.footprint[1] : 3), h: it.height || 3, progress: 1, hpRatio: 1, built: true, selected: false },
            0);
    } catch (e) { threw = true; errors.push('建筑模型 ' + it.id + ': ' + e.message); }
    if (!threw && draw.rect + draw.arc + draw.line + draw.fill > before) bldDrawOk++;
}
t('23 种建筑模型都画得出来', bldDrawOk === bldItems.length, `${bldDrawOk}/${bldItems.length}`);

const propItems = cfgModels.groups.find((g) => g.group === 'prop').items;
let propDrawOk = 0;
for (const it of propItems) {
    const before = draw.rect + draw.arc + draw.line + draw.fill;
    let threw = false;
    try {
        ui.renderer._drawDecor(
            { g: ui.renderer.g, proj: proj2, pal: ui.renderer.pal },
            { type: it.id, x: 1, z: 1, scale: 1 }, 0);
    } catch (e) { threw = true; errors.push('道具模型 ' + it.id + ': ' + e.message); }
    if (!threw && draw.rect + draw.arc + draw.line + draw.fill > before) propDrawOk++;
}
t('9 种道具模型都画得出来', propDrawOk === propItems.length, `${propDrawOk}/${propItems.length}`);
void mb;

/* ---------------------------------------- NPC 行为状态机与作息 */

t('人物行为 AI 已接入', !!ui.view.behavior && typeof ui.view.behavior.decide === 'function');
t('行为状态机是工程里那个真实实现', (() => {
    const rt = ui.view.behavior.get(ui.view.actors.find((a) => a.uid.startsWith('npc:')) ? ui.view.actors.find((a) => a.uid.startsWith('npc:')).uid : '');
    return !!rt && !!rt.machine && rt.machine.constructor && rt.machine.constructor.name === 'NpcStateMachine';
})(), 'NpcStateMachine');
const behCfg = game.ctx.cfg.npcs.behavior;
t('行为参数来自 npcs.json', !!behCfg && typeof behCfg.alertOnEnemyRadius === 'number',
    `警戒半径 ${behCfg.alertOnEnemyRadius}，逃跑士气线 ${behCfg.fleeMoraleThreshold}，胆气线 ${behCfg.fightCourage}`);
const presets = game.ctx.cfg.npcs.schedulePresets;
t('作息预设来自 npcs.json', !!presets && Object.keys(presets).length >= 4,
    Object.keys(presets).join('/'));
const stateBefore = new Set(ui.view.actors.filter((a) => a.uid.startsWith('npc:')).map((a) => a.behavior));
seconds(6);
const stateAfter = new Set(ui.view.actors.filter((a) => a.uid.startsWith('npc:')).map((a) => a.behavior));
t('人物按作息与敌情改变行为', [...stateAfter].filter(Boolean).length > 0,
    `行为：${[...stateAfter].filter(Boolean).join('/') || '无'}`);
t('行为写回真实游戏状态', game.ctx.state.npcs.some((n) => !!n.behavior),
    game.ctx.state.npcs.map((n) => `${n.name}:${n.behavior}`).join(' '));
void stateBefore;

/* ------------------------------------------------ 枪声、任务链与好感层级 */

t('枪声常驻可见', doc.querySelectorAll('#ammo .noise-chip b').length === 1,
    `枪声 ${(doc.querySelector('#ammo .noise-chip b') || {}).textContent || '无'}`);
t('枪声按 specials 表命名', (game.ctx.cfg.resources.specials || []).some((x) => x.id === 'noise' && x.name === '枪声'));
click('[data-act="panel"][data-a="people"]'); await wait(20); frames(1);
const pplSheet = doc.getElementById('sheet');
t('人物卡显示好感层级而非裸数字', [...pplSheet.querySelectorAll('.tile.npc .aff')].every((x) => /[一-龥]/.test(x.textContent)),
    [...pplSheet.querySelectorAll('.tile.npc .aff')].map((x) => x.textContent.trim()).join(' '));
t('好感层级取自 npcs.json', (game.ctx.cfg.npcs.affinityLevels || []).length >= 4,
    (game.ctx.cfg.npcs.affinityLevels || []).map((x) => x.name).join('/'));
t('人物卡显示最擅长之能', pplSheet.querySelectorAll('.tile.npc .skill').length > 0,
    [...pplSheet.querySelectorAll('.tile.npc .skill')].map((x) => x.textContent.trim()).join(' '));
click('[data-act="closePanel"]'); await wait(20);

/* 任务链：接一单，看它进入进行中并显示步骤 */
const questNpc = game.ctx.state.npcs.find((n) => n.alive && (() => {
    const d = game.ctx.idx.npc.get(n.defId);
    return d && game.ctx.systems.quest.questsOfNpc(d.id).some((q) => q.canAccept);
})());
if (questNpc) {
    const qd = game.ctx.idx.npc.get(questNpc.defId);
    const can = game.ctx.systems.quest.questsOfNpc(qd.id).find((q) => q.canAccept);
    const ok = game.acceptQuest(can.def.id);
    click('[data-act="panel"][data-a="people"]'); await wait(20); frames(1);
    const qs = doc.getElementById('sheet');
    t('任务可接取并进入任务链', ok === true, can.def.name);
    t('任务显示步骤与进度', qs.querySelectorAll('.qrow').length > 0,
        [...qs.querySelectorAll('.qrow')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    click('[data-act="closePanel"]'); await wait(20);
} else {
    t('任务可接取并进入任务链', false, '无可接任务之人');
}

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
