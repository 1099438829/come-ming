/**
 * preview/gfx/Palette.ts
 * ---------------------------------------------------------------------------
 * 黄土边塞配色与昼夜光照。颜色全部取自 assets/resources/config/map.json，
 * 运行时按时辰、季节、天气统一调色，保证「苍凉黄土」的写实基调。
 * ---------------------------------------------------------------------------
 */

export type RGB = [number, number, number];

export interface PaletteData {
    loess: RGB; loessDark: RGB; loessLight: RGB;
    tile: RGB; tileDark: RGB;
    timber: RGB; timberLight: RGB;
    stone: RGB; iron: RGB; thatch: RGB;
    cloth: RGB; clothBlue: RGB; clothRed: RGB;
    skin: RGB; ash: RGB; banner: RGB;
}

export const DEFAULT_PALETTE: PaletteData = {
    loess: [176, 150, 116], loessDark: [138, 116, 88], loessLight: [198, 174, 138],
    tile: [96, 98, 104], tileDark: [72, 74, 80],
    timber: [110, 82, 58], timberLight: [148, 116, 82],
    stone: [142, 138, 130], iron: [92, 92, 96], thatch: [162, 140, 92],
    cloth: [128, 118, 100], clothBlue: [78, 92, 112], clothRed: [138, 74, 62],
    skin: [196, 158, 126], ash: [58, 54, 50], banner: [152, 62, 52],
};

export class Palette {
    public p: PaletteData = DEFAULT_PALETTE;
    /** 0=深夜 1=正午 */
    public daylight = 1;
    /** 季节对地表的影响（春 0 / 夏 1 / 秋 2 / 冬 3） */
    public seasonIndex = 3;

    public load(raw: Record<string, number[]>): void {
        const g = (k: string): RGB => (raw[k] ? [raw[k][0], raw[k][1], raw[k][2]] : DEFAULT_PALETTE[k as keyof PaletteData]);
        this.p = {
            loess: g('loess'), loessDark: g('loessDark'), loessLight: g('loessLight'),
            tile: g('tile'), tileDark: g('tileDark'),
            timber: g('timber'), timberLight: g('timberLight'),
            stone: g('stone'), iron: g('iron'), thatch: g('thatch'),
            cloth: g('cloth'), clothBlue: g('clothBlue'), clothRed: g('clothRed'),
            skin: g('skin'), ash: g('ash'), banner: g('banner'),
        };
    }

    /** 由时辰（0~24）设置昼夜系数 */
    public setHour(hour: number): void {
        // 5 天亮，7 全亮，17 开始暗，20 全黑
        if (hour < 5 || hour >= 20) this.daylight = 0;
        else if (hour < 7) this.daylight = (hour - 5) / 2;
        else if (hour < 17) this.daylight = 1;
        else this.daylight = 1 - (hour - 17) / 3;
        this.daylight = Math.max(0, Math.min(1, this.daylight));
    }

    /** 季节色偏：冬偏灰白、秋偏黄、夏偏绿褐 */
    public seasonTint(c: RGB): RGB {
        switch (this.seasonIndex) {
            case 0: return mix(c, [c[0] * 1.02, c[1] * 1.06, c[2] * 0.98], 0.5);   // 春：微润
            case 1: return mix(c, [c[0] * 0.98, c[1] * 1.02, c[2] * 0.94], 0.5);   // 夏：微暖
            case 2: return mix(c, [c[0] * 1.08, c[1] * 0.98, c[2] * 0.86], 0.6);   // 秋：焦黄
            default: return mix(c, [188, 182, 176], 0.42);                          // 冬：薄霜
        }
    }

    /** 应用昼夜光照：白天暖黄，夜晚冷蓝，并整体压暗 */
    public lit(c: RGB, shade = 1): RGB {
        const d = this.daylight;
        const night: RGB = [c[0] * 0.34 + 10, c[1] * 0.40 + 14, c[2] * 0.60 + 26];
        const day: RGB = [c[0] * 1.0, c[1] * 0.98, c[2] * 0.92];
        const out = mix(night, day, d);
        return [out[0] * shade, out[1] * shade, out[2] * shade];
    }

    public css(c: RGB, shade = 1, alpha = 1): string {
        const l = this.lit(c, shade);
        const r = Math.max(0, Math.min(255, Math.round(l[0])));
        const g = Math.max(0, Math.min(255, Math.round(l[1])));
        const b = Math.max(0, Math.min(255, Math.round(l[2])));
        return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
    }

    /** 太阳方向决定的三面明暗（顶 / 左 / 右） */
    public faceShades(): { top: number; left: number; right: number } {
        // 夜间月光更冷、明暗差更小
        const d = this.daylight;
        return {
            top: 0.72 + 0.28 * d,
            left: 0.50 + 0.16 * d,
            right: 0.62 + 0.18 * d,
        };
    }
}

export function mix(a: RGB, b: RGB, t: number): RGB {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleColor(c: RGB, k: number): RGB { return [c[0] * k, c[1] * k, c[2] * k]; }
export function cssOf(c: RGB, alpha = 1): string {
    const r = Math.max(0, Math.min(255, Math.round(c[0])));
    const g = Math.max(0, Math.min(255, Math.round(c[1])));
    const b = Math.max(0, Math.min(255, Math.round(c[2])));
    return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}
