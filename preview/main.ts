/**
 * preview/main.ts
 * ---------------------------------------------------------------------------
 * 图形化预览入口：静态引入 18 张配置表 → 启动真实系统 → 挂载全屏地图界面。
 * ---------------------------------------------------------------------------
 */
import balance from '../assets/resources/config/balance.json';
import resourcesCfg from '../assets/resources/config/resources.json';
import buildings from '../assets/resources/config/buildings.json';
import techs from '../assets/resources/config/techs.json';
import units from '../assets/resources/config/units.json';
import squad from '../assets/resources/config/squad.json';
import enemies from '../assets/resources/config/enemies.json';
import waves from '../assets/resources/config/waves.json';
import npcs from '../assets/resources/config/npcs.json';
import dialogues from '../assets/resources/config/dialogues.json';
import quests from '../assets/resources/config/quests.json';
import events from '../assets/resources/config/events.json';
import endings from '../assets/resources/config/endings.json';
import names from '../assets/resources/config/names.json';
import locale from '../assets/resources/config/locale.zh.json';
import models from '../assets/resources/config/models.json';
import map from '../assets/resources/config/map.json';
import audio from '../assets/resources/config/audio.json';

import { PreviewGame } from './engine';
import { PreviewUI } from './ui';

const CONFIGS: { [k: string]: unknown } = {
    balance, resources: resourcesCfg, buildings, techs, units, squad, enemies, waves,
    npcs, dialogues, quests, events, endings, names, 'locale.zh': locale, models, map, audio,
};

async function main(): Promise<void> {
    const root = document.getElementById('app');
    if (!root) return;
    root.innerHTML = '<div class="boot">正在进入崇祯元年……</div>';
    const seedParam = new URLSearchParams(location.search).get('seed');
    const seed = seedParam ? parseInt(seedParam, 10) : 1628;
    const game = new PreviewGame();
    try {
        await game.boot(CONFIGS, seed);
        const ui = new PreviewUI(root, game);
        ui.mount();
        (window as unknown as { __game: PreviewGame }).__game = game;
        (window as unknown as { __ui: PreviewUI }).__ui = ui;
        // HUD 低频刷新（地图自身走 requestAnimationFrame）
        window.setInterval(() => ui.tick(), 220);
    } catch (e) {
        root.innerHTML = `<pre class="err">启动失败：\n${String((e as Error).stack || e)}</pre>`;
        throw e;
    }
}

main();
