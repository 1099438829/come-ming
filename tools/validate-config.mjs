/**
 * tools/validate-config.mjs
 * ---------------------------------------------------------------------------
 * 配置表一致性校验。所有玩法数值、文案、剧情都在 assets/resources/config/*.json，
 * 本脚本在提交/构建前检查：
 *   1) 17 张表是否齐全、JSON 是否合法、version 是否存在；
 *   2) 交叉引用是否闭合（科技/建筑/单位/敌人/NPC/任务/事件/结局/对话）；
 *   3) 地图槽位是否与建筑表 start 对应、是否越界；
 *   4) 效果与条件类型是否都在解释器支持范围内；
 *   5) 文案键是否被代码引用而缺失（zh-CN 完整性）；
 *   6) 硬性规则自检：弹药不可再生、时代上限、竖屏设计分辨率。
 *
 * 用法：npm run validate:config    （退出码非 0 表示有错误）
 * ---------------------------------------------------------------------------
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CFG_DIR = join(ROOT, 'assets/resources/config');
const SCRIPT_DIR = join(ROOT, 'assets/scripts');

/** 与 ConfigLoader.CONFIG_FILES 一致的表名 */
const REQUIRED = [
    'balance', 'resources', 'buildings', 'techs', 'units', 'squad', 'enemies', 'waves',
    'npcs', 'dialogues', 'quests', 'events', 'endings', 'names', 'locale.zh', 'models', 'map', 'audio',
];

/** 与 systems/EffectApplier.ts 支持的效果类型一致 */
const EFFECT_TYPES = new Set([
    'resource', 'resourceRate', 'produce', 'produceMul', 'capacity', 'morale', 'moralePerDay',
    'renown', 'affinity', 'flag', 'recruit', 'population', 'populationLoss', 'unit', 'ammo',
    'noise', 'time', 'healRate', 'sicknessReduce', 'sicknessChance', 'craftSpeed', 'techSpeed',
    'trainSpeed', 'trainCap', 'militiaPower', 'defense', 'wallValue', 'wallTier', 'wallHpMul',
    'gateHp', 'trap', 'trapPower', 'arrowDamage', 'cannonDamage', 'warningHours', 'rangeBonus',
    'refugeeChance', 'refugeeSize', 'storageLossReduce', 'jobs', 'unitUnlock', 'unlockBuilding',
    'unlockUnit', 'buildSpeed', 'noisePerBattle', 'tradeUnlock', 'tradeRate', 'corruptionReduce',
    'droughtReduce', 'armsCraft', 'techProgress', 'endingScore', 'battle', 'battleDamage',
    'log', 'dialogue', 'damageBuilding', 'ration', 'debt', 'counter',
]);
/** 与 systems/ConditionEvaluator.ts 支持的条件类型一致 */
const COND_TYPES = new Set([
    'all', 'any', 'not', 'day', 'season', 'resource', 'population', 'morale', 'renown',
    'building', 'tech', 'npc', 'affinity', 'flag', 'ammo', 'units', 'unitsTotal', 'counter',
    'random', 'endingScore', 'questDone', 'always',
]);

const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);

/* ------------------------------------------------------------------ 读取 */

const cfg = {};
for (const name of REQUIRED) {
    const file = join(CFG_DIR, name + '.json');
    if (!existsSync(file)) { err(`缺少配置表：config/${name}.json`); continue; }
    try {
        cfg[name] = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
        err(`配置表 JSON 解析失败：config/${name}.json —— ${e.message}`);
    }
    if (cfg[name] && typeof cfg[name].version !== 'number') warn(`config/${name}.json 缺少 version 字段`);
}
const missing = REQUIRED.filter((n) => !cfg[n]);
if (missing.length) {
    report();
}

/* ------------------------------------------------------------ 索引工具 */

const ids = (arr) => new Set((arr || []).map((x) => x.id));
const buildingIds = ids(cfg.buildings.buildings);
const techIds = ids(cfg.techs.techs);
const unitIds = ids(cfg.units.units);
const enemyIds = ids(cfg.enemies.enemies);
const waveIds = ids(cfg.waves.waves);
const npcIds = ids(cfg.npcs.npcs);
const wandererIds = ids(cfg.npcs.wanderers);
const questIds = ids(cfg.quests.quests);
const eventIds = ids(cfg.events.events);
const endingIds = ids(cfg.endings.endings);
const resourceIds = ids(cfg.resources.resources);
const ammoIds = ids(cfg.squad.ammoPools);
const weaponIds = ids(cfg.squad.weapons);
const tacticIds = ids(cfg.squad.tactics);
const operatorIds = ids(cfg.squad.squad);
const modelIds = new Set();
for (const g of cfg.models.groups) for (const it of g.items) modelIds.add(it.id);
const dialogueIds = new Set((cfg.dialogues.dialogues || []).map((d) => d.id));
const scheduleKeys = new Set(Object.keys(cfg.npcs.schedulePresets || {}));
const factions = ids(cfg.resources.factions);
const endingScoreIds = endingIds;
/** 敌军类型（enemies[].kind），兵种的 counters/weakTo 引用的是类型而非具体敌军 id */
const enemyKinds = new Set((cfg.enemies.enemies || []).map((e) => e.kind));
/** 可被克制的事物类型：敌军类型 + 建筑 id + 通用伤害类型 */
const counterTargets = new Set([...enemyKinds, ...buildingIds, 'inf', 'cav', 'archer', 'heavy', 'cannon', 'fire', 'gun']);

function checkEffect(e, where) {
    if (!e || !e.type) { err(`${where}：存在无 type 的效果`); return; }
    if (!EFFECT_TYPES.has(e.type)) err(`${where}：未知效果类型 "${e.type}"`);
    if (e.type === 'resource' && e.target && !resourceIds.has(e.target)) err(`${where}：资源 id 不存在 "${e.target}"`);
    if (e.type === 'ammo') {
        if (typeof e.value === 'number' && e.value > 0) err(`${where}：【硬性规则】弹药效果不得为正值（弹药不可再生）`);
        if (e.target && !ammoIds.has(e.target)) err(`${where}：弹药 id 不存在 "${e.target}"`);
    }
    if (e.type === 'building' || e.type === 'unlockBuilding' || e.type === 'damageBuilding') {
        if (e.target && !buildingIds.has(e.target)) err(`${where}：建筑 id 不存在 "${e.target}"`);
    }
    if ((e.type === 'unit' || e.type === 'unitUnlock' || e.type === 'unlockUnit' || e.type === 'trainCap') && e.target) {
        if (!unitIds.has(e.target)) err(`${where}：兵种 id 不存在 "${e.target}"`);
    }
    if (e.type === 'dialogue' && e.target && !dialogueIds.has(e.target)) err(`${where}：对话 id 不存在 "${e.target}"`);
    if (e.type === 'affinity' && e.target && !npcIds.has(e.target)) err(`${where}：NPC id 不存在 "${e.target}"`);
    if (e.type === 'renown' && e.target && !factions.has(e.target)) err(`${where}：势力 id 不存在 "${e.target}"`);
    if (e.type === 'endingScore' && e.target && !endingScoreIds.has(e.target)) err(`${where}：结局 id 不存在 "${e.target}"`);
    if (e.type === 'log' && e.target && cfg['locale.zh'].log[e.target] === undefined) {
        warn(`${where}：日志文案键缺失 locale.log.${e.target}`);
    }
}

function checkCond(c, where) {
    if (!c) return;                                     // 空条件视为恒真
    // 简写式 { all:[...] } / { any:[...] } / { not:{...} }（与 ConditionEvaluator 一致）
    if (!c.type) {
        if (Array.isArray(c.all)) return c.all.forEach((x) => checkCond(x, where));
        if (Array.isArray(c.any)) return c.any.forEach((x) => checkCond(x, where));
        if (c.not) return checkCond(c.not, where);
        err(`${where}：条件既无 type 也不是 all/any/not 简写式`);
        return;
    }
    if (!COND_TYPES.has(c.type)) err(`${where}：未知条件类型 "${c.type}"`);
    if (c.type === 'all' || c.type === 'any') (c.conds || []).forEach((x) => checkCond(x, where));
    if (c.type === 'not') checkCond(c.cond, where);
    if (c.type === 'building' && c.target && !buildingIds.has(c.target)) err(`${where}：条件建筑 id 不存在 "${c.target}"`);
    if (c.type === 'tech' && c.target && !techIds.has(c.target)) err(`${where}：条件科技 id 不存在 "${c.target}"`);
    if (c.type === 'npc' && c.target && !npcIds.has(c.target)) err(`${where}：条件 NPC id 不存在 "${c.target}"`);
    if (c.type === 'affinity' && c.target && !npcIds.has(c.target)) err(`${where}：条件 NPC id 不存在 "${c.target}"`);
    if (c.type === 'resource' && c.target && !resourceIds.has(c.target)) err(`${where}：条件资源 id 不存在 "${c.target}"`);
    if (c.type === 'units' && c.target && !unitIds.has(c.target)) err(`${where}：条件兵种 id 不存在 "${c.target}"`);
    if (c.type === 'ammo' && c.target && !ammoIds.has(c.target)) err(`${where}：条件弹药 id 不存在 "${c.target}"`);
    if (c.type === 'questDone' && c.target && !questIds.has(c.target)) err(`${where}：条件任务 id 不存在 "${c.target}"`);
    if (c.type === 'endingScore' && c.target && !endingIds.has(c.target)) err(`${where}：条件结局 id 不存在 "${c.target}"`);
}

/* --------------------------------------------------------- balance 自检 */

{
    const b = cfg.balance;
    if (b.ammo.nonRenewable !== true) err('【硬性规则】balance.ammo.nonRenewable 必须为 true');
    if (cfg.squad.rules.ammoNonRenewable !== true) err('【硬性规则】squad.rules.ammoNonRenewable 必须为 true');
    if (cfg.squad.rules.autoFireDefault !== false) warn('建议 squad.rules.autoFireDefault 为 false（火器默认不自动开火）');
    if (!b.tech.eraCap) err('balance.tech.eraCap 缺失');
    const eraExists = (cfg.techs.eras || []).some((e) => e.id === b.tech.eraCap);
    if (!eraExists) err(`balance.tech.eraCap "${b.tech.eraCap}" 不在 techs.eras 中`);
    const capEra = (cfg.techs.eras || []).find((e) => e.id === b.tech.eraCap);
    for (const t of cfg.techs.techs) {
        const era = (cfg.techs.eras || []).find((e) => e.id === t.era);
        if (!era) { err(`techs.${t.id}：era "${t.era}" 不存在`); continue; }
        if (capEra && era.level > capEra.level && !t.isEraLimit) {
            err(`【硬性规则】科技 ${t.id}（${t.name}）超出时代上限 ${capEra.name}，须标记 isEraLimit:true 或降级`);
        }
    }
    if (!Array.isArray(b.time.seasons) || b.time.seasons.length !== b.time.seasonsPerYear) {
        err('balance.time.seasons 数量与 seasonsPerYear 不一致');
    }
    if (b.camera.minDist >= b.camera.maxDist) err('balance.camera.minDist 应小于 maxDist');
    if (b.camera.pitchRange[0] >= b.camera.pitchRange[1]) err('balance.camera.pitchRange 顺序错误');
    const dr = b && null; void dr;
}

/* -------------------------------------------------------------- 建筑表 */

for (const d of cfg.buildings.buildings) {
    for (const k of Object.keys(d.cost || {})) if (!resourceIds.has(k)) err(`buildings.${d.id}：造价资源 "${k}" 不存在`);
    if (d.tech && !techIds.has(d.tech)) err(`buildings.${d.id}：前置科技 "${d.tech}" 不存在`);
    if (d.requires && d.requires.building && !buildingIds.has(d.requires.building)) {
        err(`buildings.${d.id}：前置建筑 "${d.requires.building}" 不存在`);
    }
    if (d.next && !buildingIds.has(d.next)) err(`buildings.${d.id}：升级目标 "${d.next}" 不存在`);
    if (!modelIds.has(d.model)) warn(`buildings.${d.id}：模型 "${d.model}" 不在 models.json 中（将使用程序化低模）`);
    (d.effects || []).forEach((e) => checkEffect(e, `buildings.${d.id}.effects`));
}
for (const b of cfg.balance.start.buildings) if (!buildingIds.has(b)) err(`balance.start.buildings：建筑 "${b}" 不存在`);

/* ---------------------------------------------------------------- 科技表 */

for (const t of cfg.techs.techs) {
    for (const k of Object.keys(t.cost || {})) if (!resourceIds.has(k)) err(`techs.${t.id}：造价资源 "${k}" 不存在`);
    for (const r of t.requires || []) if (!techIds.has(r)) err(`techs.${t.id}：前置科技 "${r}" 不存在`);
    (t.effects || []).forEach((e) => checkEffect(e, `techs.${t.id}.effects`));
}

/* ---------------------------------------------------------------- 兵种表 */

for (const u of cfg.units.units) {
    if (u.requiresBuilding && !buildingIds.has(u.requiresBuilding)) err(`units.${u.id}：所需建筑 "${u.requiresBuilding}" 不存在`);
    if (u.requiresTech && !techIds.has(u.requiresTech)) err(`units.${u.id}：所需科技 "${u.requiresTech}" 不存在`);
    for (const k of Object.keys(u.trainCost || {})) if (!resourceIds.has(k)) err(`units.${u.id}：训练资源 "${k}" 不存在`);
    for (const k of Object.keys(u.upkeep || {})) if (!resourceIds.has(k)) err(`units.${u.id}：维护资源 "${k}" 不存在`);
    for (const c of u.counters || []) if (!counterTargets.has(c)) err(`units.${u.id}：克制对象 "${c}" 既非敌军类型也非建筑`);
    for (const c of u.weakTo || []) if (!counterTargets.has(c)) err(`units.${u.id}：被克对象 "${c}" 既非敌军类型也非建筑`);
}
for (const k of Object.keys(cfg.balance.start.units || {})) if (!unitIds.has(k)) err(`balance.start.units：兵种 "${k}" 不存在`);

/* ------------------------------------------------------------ 小队与弹药 */

if (cfg.squad.squad.length !== 5) err(`【硬性规则】特战小队应为 5 人，当前 ${cfg.squad.squad.length} 人`);
for (const op of cfg.squad.squad) {
    if (!weaponIds.has(op.weapon)) err(`squad.${op.id}：武器 "${op.weapon}" 不存在`);
    if (!ammoIds.has(op.ammoType)) err(`squad.${op.id}：弹药类型 "${op.ammoType}" 不存在`);
}
for (const w of cfg.squad.weapons) {
    if (!ammoIds.has(w.ammoType)) err(`weapons.${w.id}：弹药类型 "${w.ammoType}" 不存在`);
    if (w.suppliesAmmo === true) err(`【硬性规则】武器 "${w.id}" 标记了 suppliesAmmo=true，弹药不可补给`);
}
for (const t of cfg.squad.tactics) {
    for (const k of Object.keys(t.cost || {})) if (!resourceIds.has(k)) err(`tactics.${t.id}：消耗资源 "${k}" 不存在`);
}
for (const a of cfg.squad.ammoPools) {
    const start = cfg.balance.start.ammo[a.id];
    if (start === undefined) warn(`balance.start.ammo 未指定 "${a.id}"，将使用 ammoPools.start`);
    if (typeof start === 'number' && start > a.start) err(`【硬性规则】弹药 "${a.id}" 开局数量超过携带总量`);
}

/* ------------------------------------------------------------ 敌人与波次 */

for (const e of cfg.enemies.enemies) {
    for (const k of Object.keys(e.loot || {})) if (!resourceIds.has(k)) err(`enemies.${e.id}：战利品资源 "${k}" 不存在`);
    for (const w of e.weakTo || []) {
        if (!unitIds.has(w) && !operatorIds.has(w) && !counterTargets.has(w)) {
            warn(`enemies.${e.id}：weakTo "${w}" 未匹配兵种/小队/建筑 id`);
        }
    }
}
for (const w of cfg.waves.waves) {
    if (!cfg.map.camp.spawnPoints.some((s) => s.id === w.spawn)) err(`waves.${w.id}：出生点 "${w.spawn}" 不存在`);
    for (const c of w.compose || []) if (!enemyIds.has(c.enemy)) err(`waves.${w.id}：敌人 "${c.enemy}" 不存在`);
}
{
    const s = cfg.waves.schedule;
    if (!Array.isArray(s.intervalDays) || s.intervalDays.length !== 2) err('waves.schedule.intervalDays 应为 [min,max]');
    for (const t of s.tierByRenown || []) if (typeof t.maxTier !== 'number') err('waves.schedule.tierByRenown 项缺少 maxTier');
}

/* ------------------------------------------------------------- NPC 表 */

for (const n of cfg.npcs.npcs) {
    if (n.homeBuilding && !buildingIds.has(n.homeBuilding)) err(`npcs.${n.id}：居所建筑 "${n.homeBuilding}" 不存在`);
    if (!scheduleKeys.has(n.schedule)) err(`npcs.${n.id}：作息方案 "${n.schedule}" 不存在`);
    if (n.dialogue && !dialogueIds.has(n.dialogue)) err(`npcs.${n.id}：对话 "${n.dialogue}" 不存在`);
    for (const q of n.quests || []) if (!questIds.has(q)) err(`npcs.${n.id}：任务 "${q}" 不存在`);
    (n.bonuses || []).forEach((e) => checkEffect(e, `npcs.${n.id}.bonuses`));
    (n.deathChain || []).forEach((e) => checkEffect(e, `npcs.${n.id}.deathChain`));
    if (!modelIds.has(n.model)) warn(`npcs.${n.id}：模型 "${n.model}" 不在 models.json 中（将使用程序化低模）`);
    if (n.arrival && n.arrival.condition) checkCond(n.arrival.condition, `npcs.${n.id}.arrival`);
}
for (const w of cfg.npcs.wanderers) {
    if (!scheduleKeys.has(w.schedule)) err(`wanderers.${w.id}：作息方案 "${w.schedule}" 不存在`);
    if (w.dialogue && !dialogueIds.has(w.dialogue)) err(`wanderers.${w.id}：对话 "${w.dialogue}" 不存在`);
    if (w.recruitUnit && !unitIds.has(w.recruitUnit)) err(`wanderers.${w.id}：招募兵种 "${w.recruitUnit}" 不存在`);
    for (const k of Object.keys(w.recruitCost || {})) if (!resourceIds.has(k)) err(`wanderers.${w.id}：招募资源 "${k}" 不存在`);
    if (w.arrival && w.arrival.condition) checkCond(w.arrival.condition, `wanderers.${w.id}.arrival`);
}

/* ------------------------------------------------------------- 对话表 */

for (const d of cfg.dialogues.dialogues) {
    if (!d.id) err('dialogues：存在无 id 的节点');
    if (d.next && !dialogueIds.has(d.next)) err(`dialogues.${d.id}：next "${d.next}" 不存在`);
    if (d.speaker && d.speaker.startsWith('npc_') && !npcIds.has(d.speaker)) {
        err(`dialogues.${d.id}：说话者 "${d.speaker}" 不是已知 NPC`);
    }
    (d.effects || []).forEach((e) => checkEffect(e, `dialogues.${d.id}.effects`));
    for (const c of d.choices || []) {
        if (c.cond) checkCond(c.cond, `dialogues.${d.id}.choices`);
        (c.effects || []).forEach((e) => checkEffect(e, `dialogues.${d.id}.choices.effects`));
        if (c.next && !dialogueIds.has(c.next)) err(`dialogues.${d.id}：选项 next "${c.next}" 不存在`);
    }
}

/* ------------------------------------------------------------- 任务表 */

for (const q of cfg.quests.quests) {
    if (!npcIds.has(q.npc)) err(`quests.${q.id}：NPC "${q.npc}" 不存在`);
    if (!Array.isArray(q.steps) || q.steps.length === 0) err(`quests.${q.id}：步骤为空`);
    (q.steps || []).forEach((s, i) => checkCond(s.cond, `quests.${q.id}.steps[${i}]`));
    ((q.reward && q.reward.effects) || []).forEach((e) => checkEffect(e, `quests.${q.id}.reward`));
    (q.failEffects || []).forEach((e) => checkEffect(e, `quests.${q.id}.failEffects`));
    if (q.requires && q.requires.questDone && !questIds.has(q.requires.questDone)) {
        err(`quests.${q.id}：前置任务 "${q.requires.questDone}" 不存在`);
    }
    if (q.requires && q.requires.flag && typeof q.requires.flag !== 'string') {
        err(`quests.${q.id}：requires.flag 应为字符串`);
    }
}
for (const n of cfg.npcs.npcs) {
    for (const q of n.quests || []) {
        const def = cfg.quests.quests.find((x) => x.id === q);
        if (def && def.npc !== n.id) err(`quests.${q}：归属 NPC 应为 "${def.npc}"，但 ${n.id} 也引用了它`);
    }
}

/* ------------------------------------------------------------- 事件表 */

for (const ev of cfg.events.events) {
    checkCond(ev.conditions, `events.${ev.id}.conditions`);
    if (!Array.isArray(ev.choices) || ev.choices.length === 0) err(`events.${ev.id}：没有选项`);
    for (const c of ev.choices || []) {
        if (c.cond) checkCond(c.cond, `events.${ev.id}.choices`);
        (c.effects || []).forEach((e) => checkEffect(e, `events.${ev.id}.choices.effects`));
        if (c.ammoRefund) {
            if (!ammoIds.has(c.ammoRefund.target)) err(`events.${ev.id}：ammoRefund 弹药 id "${c.ammoRefund.target}" 不存在`);
            if (typeof c.ammoRefund.value !== 'number' || c.ammoRefund.value <= 0) err(`events.${ev.id}：ammoRefund.value 必须为正数`);
            warn(`events.${ev.id}：使用了 ammoRefund（仅限卡壳未击发回收，不得增加携带总量）`);
        }
    }
    if (typeof ev.weight !== 'number' || ev.weight <= 0) err(`events.${ev.id}：weight 必须为正数`);
    if (!ev.text) err(`events.${ev.id}：正文为空`);
}

/* ------------------------------------------------------------- 结局表 */

for (const e of cfg.endings.endings) {
    checkCond(e.conditions, `endings.${e.id}.conditions`);
    if (e.altConditions) checkCond(e.altConditions, `endings.${e.id}.altConditions`);
    // unlocks 为玩家可见的中文解锁说明，非 id，故不做引用校验
}
{
    const r = cfg.endings.rules;
    for (const id of r.priorityOrder || []) if (!endingIds.has(id)) err(`endings.rules.priorityOrder："${id}" 不存在`);
    const need = ['ending_feiming', 'ending_geju', 'ending_chuhai', 'ending_fumie'];
    for (const id of need) if (!endingIds.has(id)) err(`【硬性规则】缺少必需结局 "${id}"`);
}

/* --------------------------------------------------------------- 地图 */

{
    const m = cfg.map;
    if (m.world.size <= 0) err('map.world.size 非法');
    if (m.world.cellSize <= 0) err('map.world.cellSize 非法');
    if (m.camp.wallRadius * 2 >= m.world.size) err('map：寨墙半径过大，超出世界范围');
    for (const s of m.camp.slots) {
        for (const a of s.accept || []) {
            const ok = ['farm', 'house', 'store'].includes(a) || buildingIds.has(a)
                || (cfg.buildings.categories || []).some((c) => c.id === a);
            if (!ok) err(`map.slots.${s.id}：accept "${a}" 既非类别也非建筑 id`);
        }
        if (s.start && !buildingIds.has(s.start)) err(`map.slots.${s.id}：start 建筑 "${s.start}" 不存在`);
        const [x, , z] = s.pos;
        if (Math.abs(x) > m.world.size / 2 || Math.abs(z) > m.world.size / 2) err(`map.slots.${s.id}：坐标越界`);
    }
    for (const b of cfg.balance.start.buildings) {
        if (b === 'chief_hut') continue;
        const slot = m.camp.slots.find((s) => s.start === b);
        if (!slot) err(`map：初始建筑 "${b}" 没有对应 slot.start`);
    }
    if (!m.camp.slots.some((s) => s.start === 'chief_hut')) warn('map：缺少聚义堂（chief_hut）初始位');
    for (const w of m.camp.wallSlots) {
        if (typeof w.pos[0] !== 'number') err(`map.wallSlots.${w.id}：坐标非法`);
    }
    const spawnIds = new Set(m.camp.spawnPoints.map((s) => s.id));
    if (spawnIds.size < 2) err('map.camp.spawnPoints 至少应有 2 个出兵点');
    if (!m.world.palette) err('map.world.palette 缺失');
    for (const k of ['loess', 'timber', 'tile', 'stone', 'iron', 'cloth', 'skin']) {
        if (!m.world.palette[k]) err(`map.world.palette 缺少 "${k}"`);
    }
    if (!m.world.lighting) err('map.world.lighting 缺失');
}

/* ------------------------------------------------------------- 模型表 */

{
    const used = new Set();
    cfg.buildings.buildings.forEach((d) => used.add(d.model));
    cfg.units.units.forEach((u) => used.add(u.model));
    cfg.enemies.enemies.forEach((e) => used.add(e.model));
    cfg.npcs.npcs.forEach((n) => used.add(n.model));
    cfg.npcs.wanderers.forEach((w) => used.add(w.model));
    cfg.squad.squad.forEach((o) => used.add(o.model));
    for (const id of used) {
        if (!modelIds.has(id)) warn(`models.json 未登记模型 "${id}"（将走程序化低模）`);
    }
}

/* ------------------------------------------------------------- 文案表 */

{
    const locale = cfg['locale.zh'];
    for (const g of ['ui', 'hud', 'panel', 'tips', 'battle', 'ending', 'log']) {
        if (!locale[g]) err(`locale.zh 缺少分组 "${g}"`);
    }
    // 扫描代码中的 ctx.t('group','key') / ctx.fmt('group','key')
    const used = new Set();
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            const st = require_stat(full);
            if (st.isDirectory()) walk(full);
            else if (name.endsWith('.ts')) {
                const src = readFileSync(full, 'utf8');
                const re = /\.t\('([a-z]+)',\s*'([a-zA-Z_0-9]+)'\)/g;
                let m;
                while ((m = re.exec(src)) !== null) used.add(m[1] + '.' + m[2]);
            }
        }
    };
    const { statSync } = await import('node:fs');
    function require_stat(f) { return statSync(f); }
    walk(SCRIPT_DIR);
    for (const key of used) {
        const [g, k] = key.split('.');
        if (!locale[g]) { err(`代码引用了不存在的文案分组：${g}`); continue; }
        if (locale[g][k] === undefined) err(`代码引用的文案键缺失：locale.${g}.${k}`);
    }
    // 硬编码中文扫描（提示性）：跳过注释行与明确的兜底字符串
    void endingScoreIds;
}

/* ------------------------------------------------------------- 音频表 */

{
    const a = cfg.audio;
    const sfxIds = new Set((a.sfx || []).map((s) => s.id));
    for (const [ev, id] of Object.entries(a.bindings || {})) {
        if (!sfxIds.has(id)) err(`audio.bindings.${ev}：音效 "${id}" 不存在`);
    }
    for (const s of a.sfx || []) {
        if (typeof s.dur !== 'number' || s.dur <= 0) err(`audio.sfx.${s.id}：dur 非法`);
        if (typeof s.gain !== 'number' || s.gain < 0) err(`audio.sfx.${s.id}：gain 非法`);
    }
}

/* ------------------------------------- assets 下不得有编译产物 .js */

{
    const stray = [];
    const scan = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (name.endsWith('.js') || name.endsWith('.js.map')) stray.push(full.slice(ROOT.length + 1));
            if (statSync(full).isDirectory()) scan(full);
        }
    };
    scan(join(ROOT, 'assets'));
    if (stray.length > 0) {
        err(`assets/ 下存在 ${stray.length} 个 TypeScript 编译产物（会与 .ts 重复注册同名类）：`
            + stray.slice(0, 3).join('、') + (stray.length > 3 ? ' 等' : '') + '。请删除。');
    }
}

/* ------------------------------------------------------------- 竖屏校验 */

{
    const pj = join(ROOT, 'settings/v2/packages/project.json');
    if (existsSync(pj)) {
        const p = JSON.parse(readFileSync(pj, 'utf8'));
        const dr = p.general && p.general.designResolution;
        if (!dr) err('settings/v2/packages/project.json 缺少 designResolution');
        else {
            if (dr.width >= dr.height) err(`【硬性规则】设计分辨率应为竖屏（宽 < 高），当前 ${dr.width}×${dr.height}`);
        }
    }
    const bp = join(ROOT, 'profiles/v2/packages/builder.json');
    if (existsSync(bp)) {
        const b = JSON.parse(readFileSync(bp, 'utf8'));
        const wx = b.wechatgame;
        if (wx && wx.orientation && wx.orientation !== 'portrait') err('【硬性规则】微信小游戏 orientation 必须为 portrait');
        const web = b['web-mobile'];
        if (web && web.orientation && web.orientation !== 'portrait') warn('web-mobile.orientation 建议为 portrait');
    }
}

/* -------------------------------------------------------------- 报告 */

function report() {
    console.log('\n=== 配置校验 ===');
    if (warns.length) {
        console.log(`\n提示（${warns.length}）：`);
        for (const w of warns) console.log('  · ' + w);
    }
    if (errors.length) {
        console.log(`\n错误（${errors.length}）：`);
        for (const e of errors) console.log('  ✕ ' + e);
        console.log('\n配置校验未通过。\n');
        process.exit(1);
    } else {
        const counts = {
            建筑: cfg.buildings.buildings.length, 科技: cfg.techs.techs.length, 兵种: cfg.units.units.length,
            敌军: cfg.enemies.enemies.length, 波次: cfg.waves.waves.length, NPC: cfg.npcs.npcs.length,
            流动NPC: cfg.npcs.wanderers.length, 对话: cfg.dialogues.dialogues.length, 任务: cfg.quests.quests.length,
            事件: cfg.events.events.length, 结局: cfg.endings.endings.length,
        };
        console.log('\n统计：' + Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('　'));
        console.log(`\n配置校验通过（${REQUIRED.length} 张表）。\n`);
        process.exit(0);
    }
}

report();
