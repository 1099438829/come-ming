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
import { MusicDef, SfxDef } from '../data/ConfigTypes';
import { AudioSynth } from './AudioSynth';
import { Logger } from '../core/Logger';

export class AudioManager {
    private _ctx = GameContext.I;
    private _synth = new AudioSynth();
    private _sfx = new Map<string, SfxDef>();
    private _music = new Map<string, MusicDef>();
    private _bindings: { [event: string]: string } = {};
    private _currentMusic: MusicDef | null = null;
    private _musicName = '';
    private _stepTimer = 0;
    private _step = 0;
    private _drone: { stop(): void } | null = null;
    private _enabled = true;
    private _unlocked = false;

    public init(): void {
        const ctx = this._ctx;
        const cfg = ctx.cfg.audio;
        this._enabled = !!cfg.enabled;
        if (!this._enabled) return;

        for (const s of cfg.sfx) this._sfx.set(s.id, s);
        for (const m of cfg.music) this._music.set(m.id, m);
        this._bindings = cfg.bindings || {};

        this._synth.init(cfg);
        this._bindEvents();

        // 首次交互解锁音频（浏览器/小游戏策略要求）
        this._ctx.bus.on('input_any', this._unlock, this);
        Logger.i('音频系统就绪：', this._synth.available ? 'WebAudio 可用' : '静默降级');
    }

    public get available(): boolean { return this._enabled && this._synth.available; }

    /** 玩家首次点击时调用 */
    public unlock(): void { this._unlock(); }

    private _unlock(): void {
        if (this._unlocked) return;
        this._unlocked = true;
        this._synth.resume();
        // 解锁后按当前场景补播音乐
        if (this._musicName) this.playMusic(this._musicName);
    }

    /* ------------------------------------------------------------ 音量 */

    public get musicVolume(): number { return this._ctx.settings ? this._ctx.settings.musicVolume : 0.6; }
    public get sfxVolume(): number { return this._ctx.settings ? this._ctx.settings.sfxVolume : 0.8; }

    public setMusicVolume(v: number): void {
        this._ctx.settings.musicVolume = clamp01(v);
        this._ctx.systems.save.saveSettings(this._ctx.settings);
        this._refreshDrone();
    }

    public setSfxVolume(v: number): void {
        this._ctx.settings.sfxVolume = clamp01(v);
        this._ctx.systems.save.saveSettings(this._ctx.settings);
    }

    public setMasterGain(v: number): void { this._synth.setMasterGain(v); }

    /* ------------------------------------------------------------ 音效 */

    public playSfx(id: string, volumeScale = 1): void {
        if (!this.available) return;
        const def = this._sfx.get(id);
        if (!def) return;
        this._synth.play(def, this.sfxVolume * volumeScale);
    }

    /** 按武器 id 播放枪声 */
    public playWeaponShot(weaponId: string): void {
        switch (weaponId) {
            case 'w_sniper': this.playSfx('shot_rifle'); break;
            case 'w_pistol': this.playSfx('shot_pistol'); break;
            case 'w_shotgun': this.playSfx('shot_shotgun'); break;
            default: this.playSfx('shot_rifle'); break;
        }
    }

    /* ------------------------------------------------------------ 配乐 */

    public playMusic(id: string): void {
        if (!this._enabled) return;
        const def = this._music.get(id);
        if (!def) return;
        if (this._musicName === id && this._currentMusic) return;
        this._stopDrone();
        this._currentMusic = def;
        this._musicName = id;
        this._stepTimer = 0;
        this._step = 0;
        if (!this.available) return;
        this._drone = this._synth.drone(def.droneFreq, def.droneGain, this.musicVolume);
    }

    public stopMusic(): void {
        this._stopDrone();
        this._currentMusic = null;
        this._musicName = '';
    }

    private _stopDrone(): void {
        if (this._drone) { this._drone.stop(); this._drone = null; }
    }

    private _refreshDrone(): void {
        if (!this._currentMusic) return;
        this._stopDrone();
        if (this.available) {
            this._drone = this._synth.drone(this._currentMusic.droneFreq, this._currentMusic.droneGain, this.musicVolume);
        }
    }

    public get musicName(): string { return this._musicName; }

    /* ------------------------------------------------------------ 更新 */

    public update(dt: number): void {
        if (!this.available || !this._currentMusic) return;
        const def = this._currentMusic;
        this._stepTimer -= dt;
        if (this._stepTimer > 0) return;
        this._stepTimer = this._synth.musicStepInterval(def) * (this._step % 2 === 0 ? 1 : 1.5);
        // 五声音阶倾向的随机旋律（苍凉边塞感）
        const scale = def.scale;
        const idx = (this._step * 3 + (this._step % 5)) % scale.length;
        const freq = scale[idx];
        const dur = this._synth.musicStepInterval(def) * 1.8;
        const vol = this.musicVolume;
        if (vol <= 0.001) return;
        if (this._step % 4 !== 3) {
            this._synth.note(freq, dur, def.wave, def.gain, vol);
        }
        this._step = (this._step + 1) % 64;
    }

    /* ------------------------------------------------------------ 事件 */

    private _bindEvents(): void {
        const bus = this._ctx.bus;
        const b = this._bindings;
        const bind = (event: string): void => {
            const sfxId = b[event];
            if (!sfxId) return;
            bus.on(event, (...args: unknown[]) => { this._onBound(event, sfxId, args); }, this);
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

    private _onBound(event: string, sfxId: string, args: unknown[]): void {
        if (!this.available) return;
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

    private _onShot(weaponId: string): void {
        this.playWeaponShot(String(weaponId));
    }

    /** 昼夜切换配乐 */
    private _onHourTick(): void {
        if (!this._ctx.state) return;
        if (this._ctx.state.battle.active) { this.playMusic('battle'); return; }
        const night = this._ctx.systems.time.isNight;
        const want = night ? 'night' : 'day';
        if (this._musicName !== want && this._musicName !== 'title' && this._musicName !== 'ending') {
            this.playMusic(want);
        }
    }

    /* ------------------------------------------------------------ 生命周期 */

    public pause(): void { this._stopDrone(); }
    public resume(): void { this._refreshDrone(); }

    public dispose(): void {
        this.stopMusic();
        this._sfx.clear();
        this._music.clear();
        void game;
    }
}

function clamp01(v: number): number { return v < 0 ? 0 : (v > 1 ? 1 : v); }
