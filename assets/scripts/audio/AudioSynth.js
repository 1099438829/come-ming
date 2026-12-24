import { Logger } from '../core/Logger';
export class AudioSynth {
    constructor() {
        this._ac = null;
        this._master = null;
        this._noiseBuf = null;
        this._available = false;
        this._voices = 0;
        this._maxVoices = 8;
    }
    init(cfg) {
        this._maxVoices = Math.max(2, cfg.maxVoices || 8);
        const g = globalThis;
        try {
            let ac = null;
            if (typeof g.AudioContext === 'function')
                ac = new g.AudioContext();
            else if (typeof g.webkitAudioContext === 'function')
                ac = new g.webkitAudioContext();
            else if (g.wx && typeof g.wx.createWebAudioContext === 'function')
                ac = g.wx.createWebAudioContext();
            if (!ac) {
                Logger.i('当前平台无 WebAudio，音效静默降级');
                return false;
            }
            this._ac = ac;
            this._master = ac.createGain();
            this._master.gain.value = cfg.masterGain;
            this._master.connect(ac.destination);
            this._noiseBuf = this._makeNoise(1.0);
            this._available = true;
            return true;
        }
        catch (e) {
            Logger.w('音频初始化失败，静默降级', e);
            this._available = false;
            return false;
        }
    }
    get available() { return this._available; }
    setMasterGain(v) {
        if (this._master)
            this._master.gain.value = Math.max(0, Math.min(1, v));
    }
    resume() {
        if (this._ac && this._ac.state === 'suspended' && this._ac.resume)
            this._ac.resume();
    }
    _makeNoise(seconds) {
        const ac = this._ac;
        if (!ac)
            return null;
        const len = Math.floor(ac.sampleRate * seconds);
        const buf = ac.createBuffer(1, len, ac.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
            data[i] = Math.random() * 2 - 1;
        return buf;
    }
    /** 播放一个音效（按配置表合成） */
    play(def, volume) {
        if (!this._available || !this._ac || !this._master)
            return;
        if (this._voices >= this._maxVoices)
            return;
        const ac = this._ac;
        const t = ac.currentTime;
        const dur = Math.max(0.03, def.dur);
        const gain = ac.createGain();
        const peak = Math.max(0.001, def.gain * volume);
        const atk = def.attack !== undefined ? def.attack : 0.005;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peak, t + atk);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        let out = gain;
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
    note(freq, dur, wave, gainValue, volume) {
        if (!this._available || !this._ac || !this._master)
            return;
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
    drone(freq, gainValue, volume) {
        if (!this._available || !this._ac || !this._master)
            return null;
        const ac = this._ac;
        const g = ac.createGain();
        g.gain.value = Math.max(0.0005, gainValue * volume);
        g.connect(this._master);
        const osc = ac.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(g);
        osc.start(ac.currentTime);
        return { stop: () => { try {
                osc.stop();
                g.disconnect();
            }
            catch (e) {
                void e;
            } } };
    }
    musicStepInterval(def) {
        return 60 / Math.max(20, def.tempo);
    }
}
