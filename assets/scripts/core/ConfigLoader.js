/**
 * core/ConfigLoader.ts
 * ---------------------------------------------------------------------------
 * 配置表加载器：把 assets/resources/config 下的 JSON 一次性读入内存并建立索引。
 * 全部配置外置，代码不硬编码任何数值/文案/剧情。
 * ---------------------------------------------------------------------------
 */
import { JsonAsset, resources } from 'cc';
import { Logger } from './Logger';
/** 配置表文件名 → GameConfigs 字段 */
const CONFIG_FILES = [
    { file: 'balance', key: 'balance' },
    { file: 'resources', key: 'resources' },
    { file: 'buildings', key: 'buildings' },
    { file: 'techs', key: 'techs' },
    { file: 'units', key: 'units' },
    { file: 'squad', key: 'squad' },
    { file: 'enemies', key: 'enemies' },
    { file: 'waves', key: 'waves' },
    { file: 'npcs', key: 'npcs' },
    { file: 'dialogues', key: 'dialogues' },
    { file: 'quests', key: 'quests' },
    { file: 'events', key: 'events' },
    { file: 'endings', key: 'endings' },
    { file: 'names', key: 'names' },
    { file: 'locale.zh', key: 'locale' },
    { file: 'models', key: 'models' },
    { file: 'map', key: 'map' },
    { file: 'audio', key: 'audio' },
];
export class ConfigLoader {
    constructor() {
        this.configs = null;
        this.index = null;
        this._loaded = false;
    }
    get loaded() { return this._loaded; }
    /**
     * 并行加载全部配置表。
     * @param onProgress 0~1 进度回调（用于加载界面）
     */
    load(onProgress) {
        return new Promise((resolve, reject) => {
            const total = CONFIG_FILES.length;
            let done = 0;
            const bag = {};
            let failed = false;
            CONFIG_FILES.forEach((item) => {
                resources.load(`config/${item.file}`, JsonAsset, (err, asset) => {
                    if (failed)
                        return;
                    if (err || !asset) {
                        failed = true;
                        Logger.e('配置表加载失败：', item.file, err);
                        reject(new Error(`配置表加载失败: ${item.file}`));
                        return;
                    }
                    bag[item.key] = asset.json;
                    done++;
                    if (onProgress)
                        onProgress(done / total);
                    if (done === total) {
                        this.configs = bag;
                        this.index = buildIndex(this.configs);
                        this._loaded = true;
                        Logger.i('配置表加载完成，共', total, '张');
                        resolve(this.configs);
                    }
                });
            });
        });
    }
    /** 取 UI 文案（key 不存在时返回 key 本身，便于定位缺失） */
    text(group, key) {
        var _a;
        const locale = (_a = this.configs) === null || _a === void 0 ? void 0 : _a.locale;
        if (!locale)
            return key;
        const dict = locale[group];
        const s = dict ? dict[key] : undefined;
        return s === undefined ? key : s;
    }
    /** 带占位符替换的文案：{name} → 值 */
    format(group, key, args) {
        let s = this.text(group, key);
        if (args) {
            for (const k in args)
                s = s.split(`{${k}}`).join(String(args[k]));
        }
        return s;
    }
}
function toMap(arr) {
    const m = new Map();
    for (const it of arr)
        m.set(it.id, it);
    return m;
}
function buildIndex(c) {
    const model = new Map();
    for (const g of c.models.groups)
        for (const it of g.items)
            model.set(it.id, it);
    return {
        building: toMap(c.buildings.buildings),
        tech: toMap(c.techs.techs),
        unit: toMap(c.units.units),
        enemy: toMap(c.enemies.enemies),
        wave: toMap(c.waves.waves),
        npc: toMap(c.npcs.npcs),
        wanderer: toMap(c.npcs.wanderers),
        dialogue: toMap(c.dialogues.dialogues),
        quest: toMap(c.quests.quests),
        event: toMap(c.events.events),
        ending: toMap(c.endings.endings),
        resource: toMap(c.resources.resources),
        weapon: toMap(c.squad.weapons),
        operator: toMap(c.squad.squad),
        ammoPool: toMap(c.squad.ammoPools),
        tactic: toMap(c.squad.tactics),
        model,
    };
}
