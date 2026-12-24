/**
 * audio/AudioSynth.ts
 * ---------------------------------------------------------------------------
 * 程序化音频合成器。工程不携带任何音频文件（控制小游戏包体），
 * 所有音效与配乐都由 WebAudio（浏览器）或微信 WebAudioContext 实时合成；
 * 不支持的平台上自动静默降级，绝不影响游戏逻辑。
 * 合成参数全部来自 config/audio.json。
 * ---------------------------------------------------------------------------
 */
import { AudioConfig, MusicDef, SfxDef } from '../data/ConfigTypes';
import { Logger } from '../core/Logger';

/* 最小化的 WebAudio 结构类型：引擎 d.ts 不保证包含 DOM AudioContext */
interface ParamLike {
    value: number;
    setValueAtTime(v: number, t: number): void;
    linearRampToValueAtTime(v: number, t: number): void;
    exponentialRampToValueAtTime(v: number, t: number): void;
}
interface GainNodeLike { gain: ParamLike; connect(n: unknown): void; disconnect(): void }
interface OscNodeLike {
    type: string;
    frequency: ParamLike;
    connect(n: unknown): void;
    start(t: number): void;
    stop(t?: number): void;
}
interface BufferSourceLike { buffer: unknown; connect(n: unknown): void; start(t: number): void; stop(t?: number): void }
interface FilterNodeLike { type: string; frequency: { value: number }; connect(n: unknown): void }
interface AudioCtxLike {
    currentTime: number;
    sampleRate: number;
    destination: unknown;
    state: string;
    resume?(): void;
    createGain(): GainNodeLike;
    createOscillator(): OscNodeLike;
    createBufferSource(): BufferSourceLike;
    createBuffer(ch: number, len: number, rate: number): { getChannelData(i: number): Float32Array };
    createBiquadFilter?(): FilterNodeLike;
}

export class AudioSynth {
    private _ac: AudioCtxLike | null = null;
    private _master: GainNodeLike | null = null;
    private _noiseBuf: unknown = null;
    private _available = false;
    private _voices = 0;
    private _maxVoices = 8;

    public init(cfg: AudioConfig): boolean {
        this._maxVoices = Math.max(2, cfg.maxVoices || 8);
        const g = globalThis as unknown as {
            AudioContext?: new () => AudioCtxLike;
            webkitAudioContext?: new () => AudioCtxLike;
            wx?: { createWebAudioContext?: () => AudioCtxLike };
        };
        try {
            let ac: AudioCtxLike | null = null;
            if (typeof g.AudioContext === 'function') ac = new g.AudioContext();
            else if (typeof g.webkitAudioContext === 'function') ac = new g.webkitAudioContext();
            else if (g.wx && typeof g.wx.createWebAudioContext === 'function') ac = g.wx.createWebAudioContext();
            if (!ac) { Logger.i('当前平台无 WebAudio，音效静默降级'); return false; }
            this._ac = ac;
            this._master = ac.createGain();
            this._master.gain.value = cfg.masterGain;
            this._master.connect(ac.destination);
            this._noiseBuf = this._makeNoise(1.0);
            this._available = true;
            return true;
        } catch (e) {
            Logger.w('音频初始化失败，静默降级', e);
            this._available = false;
            return false;
        }
    }

    public get available(): boolean { return this._available; }

    public setMasterGain(v: number): void {
        if (this._master) this._master.gain.value = Math.max(0, Math.min(1, v));
    }

    public resume(): void {
        if (this._ac && this._ac.state === 'suspended' && this._ac.resume) this._ac.resume();
    }

    private _makeNoise(seconds: number): unknown {
        const ac = this._ac;
        if (!ac) return null;
        const len = Math.floor(ac.sampleRate * seconds);
        const buf = ac.createBuffer(1, len, ac.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        return buf;
    }

    /** 播放一个音效（按配置表合成） */
    public play(def: SfxDef, volume: number): void {
        if (!this._available || !this._ac || !this._master) return;
        if (this._voices >= this._maxVoices) return;
        const ac = this._ac;
        const t = ac.currentTime;
        const dur = Math.max(0.03, def.dur);
        const gain = ac.createGain();
        const peak = Math.max(0.001, def.gain * volume);
        const atk = def.attack !== undefined ? def.attack : 0.005;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peak, t + atk);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        let out: unknown = gain;
        if (def.lowpass && ac.createBiquadFilter) {
            const f = ac.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = def.lowpass;
            f.connect(gain);
            out = f;
        }
        gain.connect(this._master);

        const isNoise = def.wave === 'noise';
        const noiseMix = def.noiseMix || 0;

        if (!isNoise) {
            const osc = ac.createOscillator();
            osc.type = def.wave;
            osc.frequency.setValueAtTime(def.freq, t);
            if (def.freqEnd !== undefined) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, def.freqEnd), t + dur);
            }
            osc.connect(out);
            osc.start(t);
            osc.stop(t + dur + 0.02);
        }
        if (isNoise || noiseMix > 0) {
            const src = ac.createBufferSource();
            src.buffer = this._noiseBuf;
            const ng = ac.createGain();
            ng.gain.value = isNoise ? 1 : noiseMix;
            ng.connect(out);
            src.connect(ng);
            src.start(t);
            src.stop(t + dur + 0.02);
        }

        this._voices++;
        setTimeout(() => { this._voices = Math.max(0, this._voices - 1); }, (dur + 0.05) * 1000);
    }

    /** 单个音符（配乐用） */
    public note(freq: number, dur: number, wave: string, gainValue: number, volume: number): void {
        if (!this._available || !this._ac || !this._master) return;
        const ac = this._ac;
        const t = ac.currentTime;
        const g = ac.createGain();
        const peak = Math.max(0.0005, gainValue * volume);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + dur * 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        g.connect(this._master);
        const osc = ac.createOscillator();
        osc.type = wave;
        osc.frequency.value = freq;
        osc.connect(g);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    }

    /** 持续低音（配乐底色） */
    public drone(freq: number, gainValue: number, volume: number): { stop(): void } | null {
        if (!this._available || !this._ac || !this._master) return null;
        const ac = this._ac;
        const g = ac.createGain();
        g.gain.value = Math.max(0.0005, gainValue * volume);
        g.connect(this._master);
        const osc = ac.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(g);
        osc.start(ac.currentTime);
        return { stop: () => { try { osc.stop(); g.disconnect(); } catch (e) { void e; } } };
    }

    public musicStepInterval(def: MusicDef): number {
        return 60 / Math.max(20, def.tempo);
    }
}
