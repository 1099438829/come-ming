/**
 * world/DayNightSky.ts
 * ---------------------------------------------------------------------------
 * 昼夜与季节光照。黄土色调的日光、暮色、夜色，配合雾色与环境光变化。
 * 成本低：仅调光与雾，不使用昂贵的实时多光源阴影级联。
 * ---------------------------------------------------------------------------
 */
import { Color, DirectionalLight, Vec4, director } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';

export class DayNightSky {
    private _ctx = GameContext.I;
    private _sun: DirectionalLight | null = null;
    private _sunBaseIllum = 52000;
    private _tmpColor = new Color();

    public init(sun: DirectionalLight): void {
        this._sun = sun;
        const l = this._ctx.cfg.map.world.lighting;
        this._sunBaseIllum = l.sunIlluminance;
        const bus = this._ctx.bus;
        bus.on(GameEvents.HOUR_TICK, this.refresh, this);
        bus.on(GameEvents.SEASON_CHANGED, this.refresh, this);
        bus.on(GameEvents.DAY_BEGIN, this.refresh, this);
        this.refresh();
    }

    /** 依据当前时辰刷新光照 */
    public refresh(): void {
        const ctx = this._ctx;
        if (!ctx.state) return;
        const l = ctx.cfg.map.world.lighting;
        const hour = ctx.state.time.hour;
        const hoursPerDay = ctx.cfg.balance.time.hoursPerDay;

        // 昼夜相位：0 清晨 → 0.5 正午 → 1 夜
        const phase = hour / hoursPerDay;
        const dayness = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (phase - 0.12) / 0.62))));
        const t = smooth(dayness);

        const season = ctx.systems.time.seasonName;
        const seasonTint = seasonColorShift(season);

        if (this._sun && this._sun.isValid) {
            const day = l.sunColor;
            const night = l.nightSunColor;
            this._tmpColor.set(
                Math.round(lerp(night[0], day[0], t) * seasonTint[0]),
                Math.round(lerp(night[1], day[1], t) * seasonTint[1]),
                Math.round(lerp(night[2], day[2], t) * seasonTint[2]),
                255,
            );
            this._sun.color = this._tmpColor;
            this._sun.illuminance = lerp(l.nightIlluminance, this._sunBaseIllum, t);
            // 太阳角度随时辰缓慢移动（斜俯视角下能感到光影变化）
            const node = this._sun.node;
            const base = l.sunEuler;
            node.setRotationFromEuler(
                lerp(-18, base[0], t),
                base[1] + lerp(24, -18, phase),
                base[2],
            );
        }

        // 雾色与环境光
        const scene = director.getScene();
        if (scene) {
            const g = scene.globals;
            const fog = g.fog;
            fog.enabled = true;
            fog.fogColor = new Color(
                Math.round(lerp(l.nightSunColor[0] * 0.5, l.fogColor[0], t)),
                Math.round(lerp(l.nightSunColor[1] * 0.5, l.fogColor[1], t)),
                Math.round(lerp(l.nightSunColor[2] * 0.6, l.fogColor[2], t)),
                255,
            );
            fog.fogDensity = l.fogDensity * lerp(1.5, 1, t);
            fog.fogStart = 40;
            fog.fogEnd = 190;
            const amb = g.ambient;
            amb.skyColor = new Vec4(
                lerp((l.nightSunColor[0] / 255) * 0.5, l.ambientSky[0] / 255, t),
                lerp((l.nightSunColor[1] / 255) * 0.5, l.ambientSky[1] / 255, t),
                lerp((l.nightSunColor[2] / 255) * 0.6, l.ambientSky[2] / 255, t),
                1,
            );
            amb.groundAlbedo = new Vec4(
                l.ambientGround[0] / 255,
                l.ambientGround[1] / 255,
                l.ambientGround[2] / 255,
                1,
            );
            amb.skyIllum = lerp(9000, 20000, t);
        }
    }

    /** 画质档位切换时调整阴影 */
    public applyQuality(shadow: boolean): void {
        if (!this._sun || !this._sun.isValid) return;
        this._sun.shadowEnabled = shadow;
        this._sun.shadowSaturation = 0.75;
        this._sun.shadowDistance = 60;
    }
}

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function smooth(x: number): number { return x * x * (3 - 2 * x); }
function seasonColorShift(season: string): [number, number, number] {
    switch (season) {
        case '春': return [1.0, 1.02, 0.98];
        case '夏': return [1.03, 1.02, 0.95];
        case '秋': return [1.06, 0.98, 0.9];
        case '冬': return [0.95, 0.97, 1.05];
        default: return [1, 1, 1];
    }
}
