/**
 * core/ConfigLoader.ts
 * ---------------------------------------------------------------------------
 * 配置表加载器：把 assets/resources/config 下的 JSON 一次性读入内存并建立索引。
 * 全部配置外置，代码不硬编码任何数值/文案/剧情。
 * ---------------------------------------------------------------------------
 */
import { JsonAsset, resources } from 'cc';
import { GameConfigs, LocaleConfig } from '../data/ConfigTypes';
import { Logger } from './Logger';

/** 配置表文件名 → GameConfigs 字段 */
const CONFIG_FILES: { file: string; key: keyof GameConfigs }[] = [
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

/** 配置索引：把数组表转成 Map，供运行期 O(1) 查询 */
export interface ConfigIndex {
    building: Map<string, GameConfigs['buildings']['buildings'][number]>;
    tech: Map<string, GameConfigs['techs']['techs'][number]>;
    unit: Map<string, GameConfigs['units']['units'][number]>;
    enemy: Map<string, GameConfigs['enemies']['enemies'][number]>;
    wave: Map<string, GameConfigs['waves']['waves'][number]>;
    npc: Map<string, GameConfigs['npcs']['npcs'][number]>;
    wanderer: Map<string, GameConfigs['npcs']['wanderers'][number]>;
    dialogue: Map<string, GameConfigs['dialogues']['dialogues'][number]>;
    quest: Map<string, GameConfigs['quests']['quests'][number]>;
    event: Map<string, GameConfigs['events']['events'][number]>;
    ending: Map<string, GameConfigs['endings']['endings'][number]>;
    resource: Map<string, GameConfigs['resources']['resources'][number]>;
    weapon: Map<string, GameConfigs['squad']['weapons'][number]>;
    operator: Map<string, GameConfigs['squad']['squad'][number]>;
    ammoPool: Map<string, GameConfigs['squad']['ammoPools'][number]>;
    tactic: Map<string, GameConfigs['squad']['tactics'][number]>;
    model: Map<string, GameConfigs['models']['groups'][number]['items'][number]>;
}

export class ConfigLoader {
    public configs: GameConfigs | null = null;
    public index: ConfigIndex | null = null;
    private _loaded = false;

    public get loaded(): boolean { return this._loaded; }

    /**
     * 并行加载全部配置表。
     * @param onProgress 0~1 进度回调（用于加载界面）
     */
    public load(onProgress?: (p: number) => void): Promise<GameConfigs> {
        return new Promise((resolve, reject) => {
            const total = CONFIG_FILES.length;
            let done = 0;
            const bag: Partial<GameConfigs> = {};
            let failed = false;

            CONFIG_FILES.forEach((item) => {
                resources.load(`config/${item.file}`, JsonAsset, (err, asset) => {
                    if (failed) return;
                    if (err || !asset) {
                        failed = true;
                        Logger.e('配置表加载失败：', item.file, err);
                        reject(new Error(`配置表加载失败: ${item.file}`));
                        return;
                    }
                    bag[item.key] = asset.json as never;
                    done++;
                    if (onProgress) onProgress(done / total);
                    if (done === total) {
                        this.configs = bag as GameConfigs;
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
    public text(group: keyof Omit<LocaleConfig, 'version'>, key: string): string {
        const locale = this.configs?.locale;
        if (!locale) return key;
        const dict = locale[group] as { [k: string]: string } | undefined;
        const s = dict ? dict[key] : undefined;
        return s === undefined ? key : s;
    }

    /** 带占位符替换的文案：{name} → 值 */
    public format(group: keyof Omit<LocaleConfig, 'version'>, key: string, args?: { [k: string]: string | number }): string {
        let s = this.text(group, key);
        if (args) {
            for (const k in args) s = s.split(`{${k}}`).join(String(args[k]));
        }
        return s;
    }
}

function toMap<T extends { id: string }>(arr: T[]): Map<string, T> {
    const m = new Map<string, T>();
    for (const it of arr) m.set(it.id, it);
    return m;
}

function buildIndex(c: GameConfigs): ConfigIndex {
    const model = new Map<string, GameConfigs['models']['groups'][number]['items'][number]>();
    for (const g of c.models.groups) for (const it of g.items) model.set(it.id, it);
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
