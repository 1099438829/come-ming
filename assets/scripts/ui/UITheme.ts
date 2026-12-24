/**
 * ui/UITheme.ts
 * ---------------------------------------------------------------------------
 * 界面主题：苍凉黄土 + 明代边塞的配色与字号。
 * 竖屏 750×1334 设计分辨率（H5 / 微信小游戏优先）。
 * 所有尺寸集中在此，面板不再散落魔法数。
 * ---------------------------------------------------------------------------
 */
import { Color } from 'cc';

export const UITheme = {
    /* 设计分辨率 */
    designW: 750,
    designH: 1334,

    /* 主色：黄土、夯土、灰瓦、铁、血 */
    bg: new Color(28, 24, 21, 235),
    bgSolid: new Color(24, 20, 18, 255),
    panel: new Color(38, 32, 27, 248),
    panelLight: new Color(52, 44, 37, 255),
    panelDark: new Color(22, 19, 17, 255),
    border: new Color(126, 106, 78, 255),
    borderDim: new Color(78, 66, 50, 255),

    loess: new Color(176, 148, 106, 255),
    loessDim: new Color(122, 104, 78, 255),
    ink: new Color(232, 220, 198, 255),
    inkDim: new Color(168, 154, 132, 255),
    inkDark: new Color(46, 39, 32, 255),

    accent: new Color(198, 160, 96, 255),       // 土金
    accentDim: new Color(122, 100, 64, 255),
    good: new Color(122, 156, 106, 255),
    warn: new Color(198, 152, 82, 255),
    danger: new Color(166, 66, 56, 255),
    blood: new Color(128, 44, 38, 255),
    ammo: new Color(206, 92, 62, 255),          // 弹药专用警示色
    water: new Color(96, 130, 140, 255),
    iron: new Color(120, 122, 124, 255),
    morale: new Color(170, 140, 96, 255),

    /* 字号 */
    fontTitle: 40,
    fontHead: 32,
    fontBody: 26,
    fontSmall: 22,
    fontTiny: 19,

    /* 尺寸 */
    pad: 16,
    padSmall: 10,
    radius: 8,
    btnH: 76,
    btnHSmall: 58,
    topBarH: 168,
    bottomBarH: 116,
    rowH: 92,

    /* 层级 */
    zHUD: 10,
    zPanel: 50,
    zDialog: 80,
    zToast: 95,
    zLoading: 99,
};

/** 依据数值取色（低 → 红，高 → 绿） */
export function ratioColor(ratio: number): Color {
    if (ratio <= 0.15) return UITheme.danger;
    if (ratio <= 0.35) return UITheme.warn;
    return UITheme.good;
}

/** 文字色：可交互 / 不可用 */
export function enabledColor(ok: boolean): Color {
    return ok ? UITheme.ink : new Color(120, 110, 96, 255);
}
