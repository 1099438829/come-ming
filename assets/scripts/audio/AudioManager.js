/**
 * audio/AudioManager.ts
 * ---------------------------------------------------------------------------
 * 音频管理器：事件驱动的音效与程序化配乐。
 *  - 绑定表在 config/audio.json 的 bindings（事件名 → 音效 id）；
 *  - 音量来自 GameSettings（音乐/音效独立）；
 *  - 平台不支持 WebAudio 时全部静默降级。
 * ---------------------------------------------------------------------------
 */
import { game } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { AudioSynth } from './AudioSynth';
import { Logger } from '../core/Logger';
export class AudioManager {
    constructor() {
        this._ctx = GameContext.I;
        this._synth = new AudioSynth();
        this._sfx = new Map();
        this._music = new Map();
        this._bindings = {};
        this._currentMusic = null;
        this._musicName = '';
        this._stepTimer = 0;
        this._step = 0;
        this._drone = null;
        this._enabled = true;
        this._unlocked = false;
    }
    init() {
        const ctx = this._ctx;
        const cfg = ctx.cfg.audio;
        this._enabled = !!cfg.enabled;
        if (!this._enabled)
            return;
        for (const s of cfg.sfx)
            this._sfx.set(s.id, s);
        for (const m of cfg.music)
            this._music.set(m.id, m);
        this._bindings = cfg.bindings || {};
        this._synth.init(cfg);
        this._bindEvents();
        // 首次交互解锁音频（浏览器/小游戏策略要求）
        this._ctx.bus.on('input_any', this._unlock, this);
        Logger.i('音频系统就绪：', this._synth.available ? 'WebAudio 可用' : '静默降级');
    }
    get available() { return this._enabled && this._synth.available; }
    /** 玩家首次点击时调用 */
    unlock() { this._unlock(); }
    _unlock() {
        if (this._unlocked)
            return;
        this._unlocked = true;
        this._synth.resume();
        // 解锁后按当前场景补播音乐
        if (this._musicName)
            this.playMusic(this._musicName);
    }
    /* ------------------------------------------------------------ 音量 */
    get musicVolume() { return this._ctx.settings ? this._ctx.settings.musicVolume : 0.6; }
    get sfxVolume() { return this._ctx.settings ? this._ctx.settings.sfxVolume : 0.8; }
    setMusicVolume(v) {
        this._ctx.settings.musicVolume = clamp01(v);
        this._ctx.systems.save.saveSettings(this._ctx.settings);
        this._refreshDrone();
    }
    setSfxVolume(v) {
        this._ctx.settings.sfxVolume = clamp01(v);
        this._ctx.systems.save.saveSettings(this._ctx.settings);
    }
    setMasterGain(v) { this._synth.setMasterGain(v); }
    /* ------------------------------------------------------------ 音效 */
    playSfx(id, volumeScale = 1) {
        if (!this.available)
            return;
        const def = this._sfx.get(id);
        if (!def)
            return;
        this._synth.play(def, this.sfxVolume * volumeScale);
    }
    /** 按武器 id 播放枪声 */
    playWeaponShot(weaponId) {
        switch (weaponId) {
            case 'w_sniper':
                this.playSfx('shot_rifle');
                break;
            case 'w_pistol':
                this.playSfx('shot_pistol');
                break;
            case 'w_shotgun':
                this.playSfx('shot_shotgun');
                break;
            default:
                this.playSfx('shot_rifle');
                break;
        }
    }
    /* ------------------------------------------------------------ 配乐 */
    playMusic(id) {
        if (!this._enabled)
            return;
        const def = this._music.get(id);
        if (!def)
            return;
        if (this._musicName === id && this._currentMusic)
            return;
        this._stopDrone();
        this._currentMusic = def;
        this._musicName = id;
        this._stepTimer = 0;
        this._step = 0;
        if (!this.available)
            return;
        this._drone = this._synth.drone(def.droneFreq, def.droneGain, this.musicVolume);
    }
    stopMusic() {
        this._stopDrone();
        this._currentMusic = null;
        this._musicName = '';
    }
    _stopDrone() {
        if (this._drone) {
            this._drone.stop();
            this._drone = null;
        }
    }
    _refreshDrone() {
        if (!this._currentMusic)
            return;
        this._stopDrone();
        if (this.available) {
            this._drone = this._synth.drone(this._currentMusic.droneFreq, this._currentMusic.droneGain, this.musicVolume);
        }
    }
    get musicName() { return this._musicName; }
    /* ------------------------------------------------------------ 更新 */
    update(dt) {
        if (!this.available || !this._currentMusic)
            return;
        const def = this._currentMusic;
        this._stepTimer -= dt;
        if (this._stepTimer > 0)
            return;
        this._stepTimer = this._synth.musicStepInterval(def) * (this._step % 2 === 0 ? 1 : 1.5);
        // 五声音阶倾向的随机旋律（苍凉边塞感）
        const scale = def.scale;
        const idx = (this._step * 3 + (this._step % 5)) % scale.length;
        const freq = scale[idx];
        const dur = this._synth.musicStepInterval(def) * 1.8;
        const vol = this.musicVolume;
        if (vol <= 0.001)
            return;
        if (this._step % 4 !== 3) {
            this._synth.note(freq, dur, def.wave, def.gain, vol);
        }
        this._step = (this._step + 1) % 64;
    }
    /* ------------------------------------------------------------ 事件 */
    _bindEvents() {
        const bus = this._ctx.bus;
        const b = this._bindings;
        const bind = (event) => {
            const sfxId = b[event];
            if (!sfxId)
                return;
            bus.on(event, (...args) => { this._onBound(event, sfxId, args); }, this);
        };
        bind(GameEvents.BUILD_FINISHED);
        bind(GameEvents.BUILD_STARTED);
        bind(GameEvents.TECH_FINISHED);
        bind(GameEvents.REFUGEES_ARRIVED);
        bind(GameEvents.EVENT_TRIGGERED);
        bind(GameEvents.DIALOGUE_START);
        bind(GameEvents.QUEST_COMPLETED);
        bind(GameEvents.NPC_DIED);
        bind(GameEvents.NPC_ARRIVED);
        bind(GameEvents.BATTLE_WARNING);
        bind(GameEvents.BATTLE_START);
        bind(GameEvents.BATTLE_END);
        bind(GameEvents.GATE_DESTROYED);
        bind(GameEvents.AMMO_EMPTY);
        bind(GameEvents.STARVING);
        bind(GameEvents.ENDING_REACHED);
        bind(GameEvents.UNIT_TRAINED);
        bus.on(GameEvents.FIRED_SHOT, this._onShot, this);
        bus.on(GameEvents.HOUR_TICK, this._onHourTick, this);
    }
    _onBound(event, sfxId, args) {
        if (!this.available)
            return;
        if (event === GameEvents.BATTLE_END) {
            const result = args[0];
            this.playSfx(result === 'victory' ? 'victory' : 'defeat');
            return;
        }
        if (event === GameEvents.BUILD_FINISHED || event === GameEvents.TECH_FINISHED
            || event === GameEvents.QUEST_COMPLETED || event === GameEvents.ENDING_REACHED) {
            this.playSfx(sfxId);
            return;
        }
        this.playSfx(sfxId, 0.9);
    }
    _onShot(weaponId) {
        this.playWeaponShot(String(weaponId));
    }
    /** 昼夜切换配乐 */
    _onHourTick() {
        if (!this._ctx.state)
            return;
        if (this._ctx.state.battle.active) {
            this.playMusic('battle');
            return;
        }
        const night = this._ctx.systems.time.isNight;
        const want = night ? 'night' : 'day';
        if (this._musicName !== want && this._musicName !== 'title' && this._musicName !== 'ending') {
            this.playMusic(want);
        }
    }
    /* ------------------------------------------------------------ 生命周期 */
    pause() { this._stopDrone(); }
    resume() { this._refreshDrone(); }
    dispose() {
        this.stopMusic();
        this._sfx.clear();
        this._music.clear();
        void game;
    }
}
function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
