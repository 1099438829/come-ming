/**
 * core/SaveSystem.ts
 * ---------------------------------------------------------------------------
 * 本地存档系统。
 * - 使用 sys.localStorage（H5 与微信小游戏均可用）
 * - 保存全部进度：时间、资源、建筑、科技、人口、NPC 状态、弹药数、事件旗标
 * - 版本迁移、自动存档、三槽位、导出/导入字符串
 * ---------------------------------------------------------------------------
 */
import { sys } from 'cc';
import { GameContext } from './GameContext';
import { GameSettings, GameStateData, SaveSlotMeta } from './GameState';
import { createDefaultSettings } from './StateFactory';
import { Logger } from './Logger';

interface SaveEnvelope {
    v: number;
    savedAt: number;
    checksum: number;
    data: GameStateData;
}

export class SaveSystem {
    private _ctx = GameContext.I;
    private _key = 'chixieruming.save';
    private _settingsKey = 'chixieruming.settings';
    private _prefix = 'CMM1:';
    private _slots = 3;

    public init(): void {
        const save = this._ctx.cfg.balance.save;
        this._key = save.storageKey;
        this._settingsKey = save.settingsKey;
        this._prefix = save.exportPrefix;
        this._slots = save.slots;
    }

    /* ------------------------------------------------------------ 存档 */

    /** 保存到指定槽位 */
    public save(slot: number): boolean {
        const st = this._ctx.state;
        if (!st) return false;
        try {
            st.randCount = this._ctx.rng.count;
            const env: SaveEnvelope = {
                v: this._ctx.cfg.balance.save.version,
                savedAt: Date.now(),
                checksum: 0,
                data: st,
            };
            env.checksum = checksumOf(JSON.stringify(env.data));
            sys.localStorage.setItem(this._slotKey(slot), JSON.stringify(env));
            Logger.i('存档成功 slot', slot, 'day', st.time.day);
            return true;
        } catch (e) {
            Logger.e('存档失败', e);
            return false;
        }
    }

    /** 读取指定槽位（不存在返回 null） */
    public load(slot: number): GameStateData | null {
        try {
            const raw = sys.localStorage.getItem(this._slotKey(slot));
            if (!raw) return null;
            const env = JSON.parse(raw) as SaveEnvelope;
            if (!env || !env.data) return null;
            const sum = checksumOf(JSON.stringify(env.data));
            if (env.checksum && env.checksum !== sum) Logger.w('存档校验不一致，仍尝试读取');
            return this._migrate(env.data, env.v);
        } catch (e) {
            Logger.e('读档失败', e);
            return null;
        }
    }

    /** 槽位元信息列表 */
    public listSlots(): SaveSlotMeta[] {
        const out: SaveSlotMeta[] = [];
        for (let i = 0; i < this._slots; i++) {
            const raw = sys.localStorage.getItem(this._slotKey(i));
            if (!raw) { out.push(emptyMeta(i)); continue; }
            try {
                const env = JSON.parse(raw) as SaveEnvelope;
                const d = env.data;
                let ammoLeft = 0;
                for (const k in d.ammo) ammoLeft += d.ammo[k].left;
                const seasons = this._ctx.cfg.balance.time.seasons;
                out.push({
                    slot: i,
                    empty: false,
                    campName: d.campName,
                    day: d.time.day,
                    season: seasons[d.time.seasonIndex % seasons.length],
                    pop: d.population.total,
                    ammoLeft,
                    endingReached: d.endingReached || '',
                    savedAt: env.savedAt,
                    version: env.v,
                });
            } catch (e) {
                out.push(emptyMeta(i));
            }
        }
        return out;
    }

    public hasAnySave(): boolean {
        for (let i = 0; i < this._slots; i++) if (sys.localStorage.getItem(this._slotKey(i))) return true;
        return false;
    }

    public clear(slot: number): void {
        sys.localStorage.removeItem(this._slotKey(slot));
    }

    /** 自动存档：写入 0 号槽 */
    public autosave(): boolean {
        return this.save(0);
    }

    /* -------------------------------------------------------- 导出/导入 */

    /** 导出为可复制的字符串（跨设备迁移） */
    public exportString(slot: number): string {
        const raw = sys.localStorage.getItem(this._slotKey(slot));
        if (!raw) return '';
        return this._prefix + base64Encode(raw);
    }

    /** 导入字符串到指定槽位 */
    public importString(slot: number, text: string): boolean {
        try {
            const s = (text || '').trim();
            if (!s.startsWith(this._prefix)) return false;
            const raw = base64Decode(s.substring(this._prefix.length));
            const env = JSON.parse(raw) as SaveEnvelope;
            if (!env || !env.data || typeof env.data.time !== 'object') return false;
            sys.localStorage.setItem(this._slotKey(slot), JSON.stringify(env));
            return true;
        } catch (e) {
            Logger.e('导入存档失败', e);
            return false;
        }
    }

    /* ------------------------------------------------------------ 设置 */

    public loadSettings(): GameSettings {
        try {
            const raw = sys.localStorage.getItem(this._settingsKey);
            if (!raw) return createDefaultSettings(this._ctx.cfg);
            const s = JSON.parse(raw) as GameSettings;
            const def = createDefaultSettings(this._ctx.cfg);
            return { ...def, ...s };
        } catch (e) {
            return createDefaultSettings(this._ctx.cfg);
        }
    }

    public saveSettings(s: GameSettings): void {
        try {
            sys.localStorage.setItem(this._settingsKey, JSON.stringify(s));
        } catch (e) {
            Logger.e('设置保存失败', e);
        }
    }

    /* ------------------------------------------------------------ 迁移 */

    /** 版本迁移：缺字段用默认值补齐，保证旧存档可读 */
    private _migrate(d: GameStateData, fromVersion: number): GameStateData {
        const cur = this._ctx.cfg.balance.save.version;
        if (fromVersion === cur) return d;
        Logger.i('存档版本迁移', fromVersion, '→', cur);
        if (!d.modifiers) d.modifiers = {};
        if (!d.counters) d.counters = {};
        if (!d.endingScore) d.endingScore = {};
        if (!d.events) d.events = { lastDay: {}, firedOnce: [], pendingId: '', history: [] };
        if (!d.stats) {
            d.stats = {
                kills: 0, battlesWon: 0, battlesLost: 0, jinBattlesWon: 0, refugeesJoined: 0,
                daysSurvived: d.time ? d.time.day : 0, ammoUsed: 0, shotsFired: 0,
                buildingsBuilt: 0, techsResearched: 0, npcsDied: 0, popLost: 0, tradesDone: 0, gunshotAlerts: 0,
            };
        }
        if (d.noise === undefined) d.noise = 0;
        if (d.noisePeak === undefined) d.noisePeak = 0;
        return d;
    }

    private _slotKey(slot: number): string { return `${this._key}.slot${slot}`; }
}

function emptyMeta(slot: number): SaveSlotMeta {
    return { slot, empty: true, campName: '', day: 0, season: '', pop: 0, ammoLeft: 0, endingReached: '', savedAt: 0, version: 0 };
}

/** 简易校验和（FNV-1a），用于识别损坏存档 */
export function checksumOf(s: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

/* base64（不依赖浏览器 btoa，小游戏环境亦可运行） */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64Encode(input: string): string {
    const bytes = utf8Bytes(input);
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        out += B64[b0 >> 2];
        out += B64[((b0 & 3) << 4) | (b1 >> 4)];
        out += i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=';
        out += i + 2 < bytes.length ? B64[b2 & 63] : '=';
    }
    return out;
}
export function base64Decode(input: string): string {
    const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
    const bytes: number[] = [];
    for (let i = 0; i < clean.length; i += 4) {
        const c0 = B64.indexOf(clean[i]);
        const c1 = B64.indexOf(clean[i + 1]);
        const c2 = B64.indexOf(clean[i + 2]);
        const c3 = B64.indexOf(clean[i + 3]);
        bytes.push((c0 << 2) | (c1 >> 4));
        if (clean[i + 2] !== '=') bytes.push(((c1 & 15) << 4) | (c2 >> 2));
        if (clean[i + 3] !== '=') bytes.push(((c2 & 3) << 6) | c3);
    }
    return utf8String(bytes);
}
function utf8Bytes(s: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < s.length; i++) {
        let c = s.charCodeAt(i);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
        else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return out;
}
function utf8String(b: number[]): string {
    let out = '';
    for (let i = 0; i < b.length;) {
        const c = b[i++];
        if (c < 0x80) out += String.fromCharCode(c);
        else if (c < 0xE0) out += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
        else out += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    }
    return out;
}
