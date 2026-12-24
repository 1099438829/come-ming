/**
 * preview/smoke.ts
 * ---------------------------------------------------------------------------
 * 无界面冒烟测试：在 Node 里启动**真实的游戏系统**并模拟一局，
 * 验证核心循环确实跑得通，并检查硬性规则。
 *
 * 用法：npm run preview:test
 * ---------------------------------------------------------------------------
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PreviewGame } from './engine';

const ROOT = join(process.cwd(), 'assets', 'resources', 'config');
const FILES = ['balance', 'resources', 'buildings', 'techs', 'units', 'squad', 'enemies', 'waves',
    'npcs', 'dialogues', 'quests', 'events', 'endings', 'names', 'locale.zh', 'models', 'map', 'audio'];

function loadConfigs(): { [k: string]: unknown } {
    const out: { [k: string]: unknown } = {};
    for (const f of FILES) out[f] = JSON.parse(readFileSync(join(ROOT, f + '.json'), 'utf8'));
    return out;
}

interface Check { name: string; ok: boolean; detail: string }
const checks: Check[] = [];
const check = (name: string, ok: boolean, detail = ''): void => { checks.push({ name, ok, detail }); };

async function run(): Promise<void> {
    const g = new PreviewGame();
    await g.boot(loadConfigs(), 1628);
    const c = g.ctx;
    const s = c.systems;

    /** 推进若干小时：遇到待决事件就地选第一项，遇到攻城就地结算，保证时间真的在走 */
    const tick = (n: number): number => {
        let moved = 0;
        for (let i = 0; i < n; i++) {
            if (c.state.endingReached) break;
            if (g.pendingEvent) g.chooseEvent(0);
            if (c.state.battle.active) g.resolveBattle();
            if (!g.stepHour()) break;
            moved++;
        }
        return moved;
    };

    /* ---- 开局断言 ---- */
    const ammo0 = s.ammo.totalLeft();
    const carried0 = s.ammo.totalCarried();
    check('弹药开局余量等于携带总量', ammo0 === carried0, `${ammo0}/${carried0}`);
    check('特战小队为五人', c.state.squad.length === 5, `${c.state.squad.length} 人`);
    check('开局有功能 NPC', c.state.npcs.length >= 4, `${c.state.npcs.length} 人`);
    check('开局有初始建筑', c.state.buildings.length >= 2, `${c.state.buildings.length} 座`);
    check('时辰与日正常', c.state.time.day === 1 && c.state.time.hour >= 0, `第${c.state.time.day}日 ${c.state.time.hour}时`);

    /* ---- 核心循环：收流民 → 屯田 → 修寨 → 练乡勇 → 改良军械 ---- */
    const pop0 = c.state.population.total;
    s.population.addRefugees(6, 'test');
    check('收流民增加人口', c.state.population.total > pop0, `${pop0} → ${c.state.population.total}`);

    const grain0 = s.resource.get('grain');
    tick(24);
    const grain1 = s.resource.get('grain');
    check('屯田产粮（一日后粮价变动）', Number.isFinite(grain1) && grain1 !== grain0, `${grain0.toFixed(1)} → ${grain1.toFixed(1)}`);

    const opts = s.building.allOptions().filter((o) => o.canBuild);
    check('存在可建建筑', opts.length > 0, opts.slice(0, 3).map((o) => o.def.name).join('、'));
    let built = false;
    if (opts.length > 0) {
        const target = opts[0];
        const needSec = s.building.buildSeconds(target.def);
        const secPerHour = c.cfg.balance.time.secondsPerHour;
        const ok = s.building.startBuild(target.slotId, target.def.id);
        check('可以开始营造', ok, `${target.def.name} @ ${target.slotId}`);
        const q = c.state.buildQueue[0];
        check('营造任务入队且总量为秒', !!q && q.total > 0,
            q ? `total=${q.total} 秒，secondsPerHour=${secPerHour}，预计 ${Math.ceil(q.total / secPerHour)} 游戏小时` : '队列为空');
        let hours = 0;
        while (c.state.buildQueue.length > 0 && hours < 400) { hours += tick(1) > 0 ? 1 : 0; if (c.state.buildQueue.length > 0 && g.pendingEvent) g.chooseEvent(0); if (hours >= 400) break; }
        built = c.state.buildings.some((b) => b.defId === target.def.id && b.built);
        check('营造队列完工', built, `耗时 ${hours} 游戏小时，建筑数 ${c.state.buildings.length}，buildSeconds=${needSec}`);
    }

    const allTechs = s.tech.listAll();
    const techs = allTechs.filter((t) => t.available);
    check('存在可研制科技', techs.length > 0,
        techs.length > 0 ? techs.slice(0, 3).map((t) => t.def.name).join('、')
            : `全部 ${allTechs.length} 项不可研制，原因示例：` + allTechs.slice(0, 3).map((t) => `${t.def.name}:${t.reason}`).join(' / '));
    if (techs.length > 0) {
        const started = s.tech.start(techs[0].def.id);
        check('可以开始研制', started, techs[0].def.name);
        let h = 0;
        while (c.state.research && h < 400) { h += tick(1); if (h === 0 && !c.state.research) break; }
        check('科技研制完成', c.state.techs.indexOf(techs[0].def.id) >= 0,
            `${techs[0].def.name}，耗时 ${h} 小时，已得 ${c.state.techs.length} 项`);
    }

    const trained = s.military.trainOptions().filter((o) => o.can);
    if (trained.length > 0) {
        const t0 = trained[0];
        const before = s.military.totalUnits;
        const ableBefore = s.population.ableFree;
        const startedOk = s.military.train(t0.def.id, 1);
        const qLen = c.state.trainQueue.length;
        let h = 0;
        while (c.state.trainQueue.length > 0 && h < 200) { const m = tick(1); h += m; if (m === 0) break; }
        check('乡勇编练完成', s.military.totalUnits > before,
            `${t0.def.name}：train()=${startedOk}，入队 ${qLen}，需 ${t0.hours} 小时，实耗 ${h} 小时，` +
            `兵员 ${before} → ${s.military.totalUnits}，余丁壮 ${ableBefore} → ${s.population.ableFree}`);
    } else {
        const why = s.military.trainOptions().map((o) => `${o.def.name}:${o.reason}`).join(' / ');
        check('存在可编练兵种', false, why || 'trainOptions 为空');
    }

    /* ---- 硬性规则：弹药不可再生 ---- */
    const before = s.ammo.totalLeft();
    const rifle = c.cfg.squad.weapons[0].id;
    const fired = s.ammo.fire(rifle, '陈峥');
    const after1 = s.ammo.totalLeft();
    check('开枪扣减弹药', !fired || after1 < before, `fired=${fired}　${before} → ${after1}`);
    check('开枪后余量不增', after1 <= before, `${after1} ≤ ${before}`);

    // 直接尝试正向补给：必须被拒
    const poolId = c.cfg.squad.ammoPools[0].id;
    const granted = s.ammo.consume(poolId, -5, 'test-exploit');
    check('【硬规则】拒绝任何正向弹药补给', s.ammo.totalLeft() <= after1, `consume 返回 ${granted}，余弹 ${s.ammo.totalLeft()}`);

    // 模拟长期使用，余量单调不增
    let mono = true;
    let prev = s.ammo.totalLeft();
    for (let i = 0; i < 10; i++) {
        for (const w of c.cfg.squad.weapons) s.ammo.fire(w.id, '小队');
        const now = s.ammo.totalLeft();
        if (now > prev) mono = false;
        prev = now;
    }
    check('【硬规则】弹药余量单调不增', mono, `最终余弹 ${prev}`);

    /* ---- 长跑：事件、袭扰、结局 ---- */
    let sawEvent = false;
    let sawBattle = false;
    let sawRaid = false;
    let guard = 0;
    const dayLimit = 40;
    while (c.state.time.day <= dayLimit && !c.state.endingReached && guard++ < 4000) {
        if (g.pendingEvent) { sawEvent = true; g.chooseEvent(0); }
        if (c.state.battle.active) { sawBattle = true; g.resolveBattle(); }
        if (c.state.battle.warningHoursLeft > 0) sawRaid = true;
        // 每两天尝试做一件建设性动作，模拟真实游玩
        if (c.state.time.hour === c.cfg.balance.time.dayStartHour) {
            const o = s.building.allOptions().filter((x) => x.canBuild);
            if (o.length > 0 && c.state.buildQueue.length === 0) s.building.startBuild(o[0].slotId, o[0].def.id);
            const t = s.tech.listAll().filter((x) => x.can);
            if (t.length > 0 && !c.state.research) s.tech.start(t[0].def.id);
            const u = s.military.trainOptions().filter((x) => x.can);
            if (u.length > 0) s.military.train(u[0].def.id, 1);
            if (c.state.resources['grain'] > 60) s.population.addRefugees(4, 'test');
        }
        tick(1);
        if (!Number.isFinite(s.resource.get('grain'))) break;
    }
    check('长跑中触发过随机事件', sawEvent, `事件历史 ${c.state.events.history.length} 条`);
    check('长跑中出现过袭扰预警', sawRaid, `下次袭扰第 ${c.state.battle.nextRaidDay} 日`);
    check('长跑中发生过守城战斗', sawBattle || c.state.stats.battlesWon + c.state.stats.battlesLost > 0,
        `胜 ${c.state.stats.battlesWon} / 负 ${c.state.stats.battlesLost}`);
    check('资源始终为有限数', Number.isFinite(s.resource.get('grain')) && Number.isFinite(s.resource.get('wood')),
        `粮 ${Math.floor(s.resource.get('grain'))} 木 ${Math.floor(s.resource.get('wood'))}`);

    /* ---- 结局判定 ---- */
    c.state.time.day = c.cfg.endings.rules.earliestDay + 1;
    const evals = s.ending.evaluateAll();
    check('四结局均可求值', evals.length === 4, evals.map((e) => `${e.def.name}:${e.ok ? '可' : '否'}`).join('　'));

    /* ---- 存档 ---- */
    const saved = g.saveToLocal();
    check('存档可写入', saved);
    const ammoBeforeSave = s.ammo.totalLeft();
    const loaded = g.loadFromLocal();
    check('读档还原弹药数', !!loaded && s.ammo.totalLeft() === ammoBeforeSave, `${s.ammo.totalLeft()} / ${ammoBeforeSave}`);
    check('读档还原 NPC 状态', !!loaded && Array.isArray(c.state.npcs) && c.state.npcs.length > 0, `${c.state.npcs.length} 人`);

    /* ---- 报告 ---- */
    console.log('\n═══ 持械入明 · 逻辑冒烟测试 ═══\n');
    const st = c.state;
    console.log(`  第 ${st.time.day} 日 · ${s.time.seasonName} · 崇祯${s.time.reignYear}年`);
    console.log(`  人口 ${st.population.total}（丁壮 ${st.population.able}）　士气 ${Math.round(st.morale)}　声望 ${Math.round(st.renown)}`);
    console.log(`  粮 ${Math.floor(s.resource.get('grain'))}　水 ${Math.floor(s.resource.get('water'))}　木 ${Math.floor(s.resource.get('wood'))}　铁 ${Math.floor(s.resource.get('iron'))}　药 ${Math.floor(s.resource.get('herb'))}`);
    console.log(`  建筑 ${st.buildings.length} 座　科技 ${st.techs.length} 项　乡勇 ${s.military.totalUnits} 人　NPC ${st.npcs.length} 人`);
    console.log(`  ★ 弹药 ${s.ammo.totalLeft()}/${s.ammo.totalCarried()}　已用 ${st.stats.ammoUsed}　开枪 ${st.stats.shotsFired}　枪声示警 ${st.stats.gunshotAlerts}`);
    console.log(`  守城 胜 ${st.stats.battlesWon} / 负 ${st.stats.battlesLost}　歼敌 ${st.stats.kills}　收流民 ${st.stats.refugeesJoined}　亡故 NPC ${st.stats.npcsDied}`);
    console.log(`  结局进度：${evals.map((e) => `${e.def.name} ${e.score}/${e.def.scoreThreshold}`).join('　')}`);
    if (st.endingReached) console.log(`  已达结局：${st.endingReached}`);
    console.log('');

    let fail = 0;
    for (const k of checks) {
        if (!k.ok) fail++;
        console.log(`  ${k.ok ? '✓' : '✕'} ${k.name}${k.detail ? '  —— ' + k.detail : ''}`);
    }
    console.log(`\n  共 ${checks.length} 项，失败 ${fail} 项\n`);
    if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error('冒烟测试异常：', e); process.exit(1); });
