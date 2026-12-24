/**
 * tools/dom-check.mjs
 * 在 jsdom 中真实执行 preview/dist/app.js，模拟用户点击，确认零运行时错误。
 * 用法：npm run preview:verify
 */
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'preview/index.html'), 'utf8');
const js = readFileSync(join(ROOT, 'preview/dist/app.js'), 'utf8');

const errors = [];
const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'http://localhost:5173/?seed=1628',
});
const { window } = dom;
window.addEventListener('error', (e) => errors.push('window.error: ' + e.message));
const origErr = console.error;
console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); origErr(...a); };
window.localStorage.clear();

try {
    window.eval(js);
} catch (e) {
    errors.push('eval: ' + (e && e.stack ? e.stack : String(e)));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(400);

const doc = window.document;
const $ = (id) => doc.getElementById(id);
const results = [];
const t = (name, ok, detail = '') => results.push({ name, ok, detail });

t('启动无异常', errors.length === 0, errors.slice(0, 2).join(' | '));
t('渲染出手机外壳', !!doc.querySelector('.phone'));
t('页面标题正确', doc.title.includes('持械入明'), doc.title);
t('弹药栏已渲染', !!$('ammo') && $('ammo').textContent.includes('全局弹药'), ($('ammo')?.textContent || '').replace(/\s+/g, ' ').slice(0, 60));
t('资源栏已渲染', !!$('res') && $('res').textContent.includes('粮'), ($('res')?.textContent || '').replace(/\s+/g, ' ').slice(0, 50));
t('纪事已渲染', !!$('feed') && $('feed').textContent.includes('崇祯'), ($('feed')?.textContent || '').replace(/\s+/g, ' ').slice(0, 60));
t('操作条已渲染', !!$('ctrl') && $('ctrl').textContent.includes('守到天明'));
t('页签已渲染', doc.querySelectorAll('.tabs button').length === 6, doc.querySelectorAll('.tabs button').length + ' 个');
t('面板有内容', !!$('panel') && $('panel').textContent.length > 20, ($('panel')?.textContent || '').replace(/\s+/g, ' ').slice(0, 50));

const click = (sel) => { const el = doc.querySelector(sel); if (el) el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); return !!el; };

t('结局层初始隐藏', !$('ending').classList.contains('on'));

/* 点遍所有页签 */
for (const label of ['科技', '军械', '人口', '小队', '日志', '营造']) {
    const btn = [...doc.querySelectorAll('.tabs button')].find((b) => b.textContent.trim() === label);
    if (btn) btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await wait(30);
    t(`页签「${label}」可切换`, ($('panel')?.textContent || '').length > 5,
        ($('panel')?.textContent || '').replace(/\s+/g, ' ').slice(0, 46));
}

/* 有待决事件时先决断（真实玩法：事件弹窗会暂停时间） */
const settle = async () => {
    for (let i = 0; i < 5; i++) {
        const modal = $('modal');
        if (modal && modal.classList.contains('on')) {
            const ch = modal.querySelector('[data-act="choose"]');
            if (ch) ch.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
            await wait(25);
        } else break;
    }
};

/* 推进时间 */
const clock0 = $('clock').textContent.replace(/\s+/g, ' ');
click('[data-act="morning"]');
await wait(60);
await settle();
const clock1 = $('clock').textContent.replace(/\s+/g, ' ');
t('「守到天明」推进了时间', clock0 !== clock1, `${clock0} → ${clock1}`);

const day0 = clock1;
for (let i = 0; i < 4; i++) { await settle(); click('[data-act="day"]'); await wait(50); await settle(); }
const clock2 = $('clock').textContent.replace(/\s+/g, ' ');
t('「+1 日」推进了日期', clock2 !== day0, `${day0} → ${clock2}`);

/* 连推 8 天，看事件弹窗与袭扰 */
let sawModal = false, sawAlert = false, sawToast = false;
for (let i = 0; i < 40; i++) {
    const modal = $('modal');
    if (modal && modal.classList.contains('on')) {
        sawModal = true;
        const ch = modal.querySelector('[data-act="choose"]');
        if (ch) ch.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        await wait(20);
    }
    const alert = $('alert');
    if (alert && alert.className.includes('on')) {
        sawAlert = true;
        const rb = alert.querySelector('[data-act="resolve"]');
        if (rb) { rb.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await wait(30); }
    }
    if (($('toasts')?.textContent || '').length > 0) sawToast = true;
    click('[data-act="day"]');
    await wait(25);
}
t('触发过随机事件弹窗', sawModal, ($('modal')?.textContent || '').replace(/\s+/g, ' ').slice(0, 40));
t('触发过袭扰/守城提示', sawAlert, ($('alert')?.textContent || '').replace(/\s+/g, ' ').slice(0, 40));
t('出现提示条', sawToast, ($('toasts')?.textContent || '').replace(/\s+/g, ' ').slice(0, 40));

/* 弹药硬规则在界面上可见 */
const ammoTxt = ($('ammo')?.textContent || '').replace(/\s+/g, ' ');
t('弹药计数常驻可见', /全局弹药/.test(ammoTxt) && /\/\s*\d+/.test(ammoTxt), ammoTxt.slice(0, 70));

/* 存档 / 读档 */
click('[data-act="save"]');
await wait(40);
t('存档写入 localStorage', window.localStorage.length > 0, `${window.localStorage.length} 项`);
click('[data-act="load"]');
await wait(40);
t('读档无异常', errors.length === 0, errors.slice(0, 2).join(' | '));

/* 重开 */
click('[data-act="new"]');
await wait(60);
t('重开回到第 1 日', /第 1 日/.test($('clock').textContent.replace(/\s+/g, ' ')), $('clock').textContent.replace(/\s+/g, ' '));

console.log('');
let fail = 0;
for (const r of results) { if (!r.ok) fail++; console.log(`  ${r.ok ? '✓' : '✕'} ${r.name}${r.detail ? '  —— ' + r.detail : ''}`); }
console.log(`\n  共 ${results.length} 项，失败 ${fail} 项\n`);
if (errors.length) { console.log('运行时错误：'); errors.slice(0, 8).forEach((e) => console.log('  ' + e.slice(0, 300))); }
process.exit(fail > 0 || errors.length > 0 ? 1 : 0);
