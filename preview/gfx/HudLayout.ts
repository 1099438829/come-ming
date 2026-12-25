/**
 * preview/gfx/HudLayout.ts
 * ---------------------------------------------------------------------------
 * 界面控件的排布求解。
 *
 * 原先各按钮组各自 position:absolute，靠手调 top/left/bottom/right 摆放，
 * 一换视口宽度便互相压：390×780 的竖屏上，指令盘压住时间条、提示条压住战术盘、
 * 名牌压住物资条，实测七处重叠。
 *
 * 这里改为由一段纯函数统一求解：把可见的控件按其所在带（顶带 / 右侧带 / 底带）
 * 与期望尺寸排进视口，同一带内按行依次码放，放不下就另起一行，
 * 仍放不下则按「可省」者逆序收起。因此重叠在结构上不会发生，且可被校验脚本
 * 用同一段代码验证。不依赖 DOM，可在 jsdom 与浏览器中得到同样结果。
 * ---------------------------------------------------------------------------
 */

export type HudRegion = 'top' | 'right' | 'bottom';
export type HudAlign = 'left' | 'center' | 'right';

export interface HudItem {
    /** 与 DOM 元素对应的标识 */
    id: string;
    region: HudRegion;
    align: HudAlign;
    /** 期望尺寸（像素）。width 传 -1 表示「占满可用宽度」 */
    w: number;
    h: number;
    /** 必须显示者不会被挤掉；可省者在放不下时先收起 */
    required: boolean;
    /** 与同行相邻元素的间距，缺省取带内默认 */
    gap?: number;
}

export interface HudRect {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface HudReserved {
    /** 顶部被占用的高度（如刘海） */
    top: number;
    /** 底部被面板占用的高度——面板打开时，底带整体抬到面板之上 */
    bottom: number;
}

export interface HudResult {
    /** 实际摆放好的矩形，键为 item.id */
    rects: { [id: string]: HudRect };
    /** 实际显示的顺序 */
    shown: string[];
    /** 因放不下而被收起的 */
    dropped: string[];
    /** 两两相交者，恒应为空；供校验断言 */
    overlaps: string[];
    /** 顶带底边与底带顶边之间的可用纵向区间，供右侧带居中使用 */
    midTop: number;
    midBottom: number;
}

const intersects = (a: HudRect, b: HudRect): boolean => {
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return ox > 0.01 && oy > 0.01;
};

/** 一个装元素的「行」。left/right/center 各记已占区间，避免同行内左右相撞。 */
interface Row {
    left: number;      // 已占用的左端（绝对 x）
    right: number;     // 已占用的右端（绝对 x，从右往左算）
    centerUsed: boolean;
    /** 居中项占据的地界 [centerL, centerR]，左右向均不得侵入 */
    centerL: number;
    centerR: number;
    h: number;
    items: HudItem[];
}

/**
 * 把一组控件排进一行。放得下则并入该行，放不下返回 false 由调用方另起一行。
 * 同行内：left 自左向右堆，right 自右向左堆，center 独占中段且不得与两者相交。
 */
/** 空行 */
const newRow = (x0: number, x1: number): Row =>
    ({ left: x0, right: x1, centerUsed: false, centerL: x1, centerR: x0, h: 0, items: [] });

function placeInRow(row: Row, it: HudItem, x0: number, x1: number, gap: number): boolean {
    const w = it.w < 0 ? (x1 - x0) : Math.min(it.w, x1 - x0);
    if (w <= 0) return false;
    const hasLeft = row.items.some((i) => i.align === 'left');
    const hasRight = row.items.some((i) => i.align === 'right');
    if (it.align === 'left') {
        const nx = hasLeft ? row.left + gap : x0;
        // 左向不得越出右边界，也不得侵入右向或居中项的地界
        let limit = hasRight ? row.right - gap : x1;
        if (row.centerUsed) limit = Math.min(limit, row.centerL - gap);
        if (nx + w > limit) return false;
        row.left = nx + w;
        row.items.push({ ...it, w });
        row.h = Math.max(row.h, it.h);
        return true;
    }
    if (it.align === 'right') {
        const nx = hasRight ? row.right - gap : x1;
        // 右向同理，不得侵入左向或居中项的地界
        let limit = hasLeft ? row.left + gap : x0;
        if (row.centerUsed) limit = Math.max(limit, row.centerR + gap);
        if (nx - w < limit) return false;
        row.right = nx - w;
        row.items.push({ ...it, w });
        row.h = Math.max(row.h, it.h);
        return true;
    }
    // center：必须同时不与 left 与 right 相交
    const cx = (x0 + x1) / 2;
    const lx = cx - w / 2;
    const rx = cx + w / 2;
    const leftEdge = hasLeft ? row.left + gap : x0;
    const rightEdge = hasRight ? row.right - gap : x1;
    if (row.centerUsed || lx < leftEdge || rx > rightEdge) return false;
    row.centerUsed = true;
    row.centerL = lx;
    row.centerR = rx;
    row.items.push({ ...it, w });
    row.h = Math.max(row.h, it.h);
    return true;
}

function rectOf(it: HudItem, row: Row, y: number, x0: number, x1: number, gap: number): HudRect {
    if (it.align === 'left') {
        let x = x0;
        for (const i of row.items) {
            if (i.align !== 'left') continue;
            if (i.id === it.id) break;
            x += Math.min(i.w, x1 - x0) + gap;
        }
        return { id: it.id, x, y, w: it.w, h: it.h };
    }
    if (it.align === 'right') {
        let x = x1;
        for (const i of row.items) {
            if (i.align !== 'right') continue;
            x -= Math.min(i.w, x1 - x0);
            if (i.id === it.id) break;
            x -= gap;
        }
        return { id: it.id, x, y, w: it.w, h: it.h };
    }
    const cx = (x0 + x1) / 2;
    return { id: it.id, x: cx - it.w / 2, y, w: it.w, h: it.h };
}

/**
 * 求解界面控件排布。
 *
 * @param vw 视口宽
 * @param vh 视口高
 * @param items 当前可见的控件及其期望尺寸
 * @param reserved 顶底被占用的高度（如底部面板）
 * @param pad 视口边距
 */
export function solveHud(
    vw: number, vh: number, items: HudItem[],
    reserved: HudReserved = { top: 0, bottom: 0 }, pad = 8,
): HudResult {
    const x0 = pad;
    const x1 = Math.max(pad, vw - pad);
    const yTop = reserved.top + pad;
    const yBot = vh - reserved.bottom - pad;
    const rects: { [id: string]: HudRect } = {};
    const dropped: string[] = [];
    const gap = 4;
    const rowGap = 5;

    /* 一、顶带：自上而下码行 */
    const topItems = items.filter((i) => i.region === 'top');
    const topRows: Row[] = [];
    for (const it of topItems) {
        let placed = false;
        for (const r of topRows) { if (placeInRow(r, it, x0, x1, gap)) { placed = true; break; } }
        if (!placed) {
            const r: Row = newRow(x0, x1);
            if (placeInRow(r, it, x0, x1, gap)) topRows.push(r);
            else dropped.push(it.id);
        }
    }

    /* 二、底带：自下而上码行 */
    const botItems = items.filter((i) => i.region === 'bottom');
    const botRows: Row[] = [];
    for (const it of botItems) {
        let placed = false;
        for (const r of botRows) { if (placeInRow(r, it, x0, x1, gap)) { placed = true; break; } }
        if (!placed) {
            const r: Row = newRow(x0, x1);
            if (placeInRow(r, it, x0, x1, gap)) botRows.push(r);
            else dropped.push(it.id);
        }
    }

    /* 三、右侧带：纵向一列，居中于顶底带之间 */
    const rightItems = items.filter((i) => i.region === 'right');

    const heightOf = (rows: Row[]): number =>
        rows.reduce((s, r) => s + r.h, 0) + Math.max(0, rows.length - 1) * rowGap;

    // 顶底带与右侧带是否装得下；装不下就按「可省」者逆序收起
    let liveTop = topRows;
    let liveBot = botRows;
    let liveRight = rightItems.slice();
    const findItem = (id: string): HudItem | undefined => items.find((i) => i.id === id);

    // 高度预算：右侧带若竖向放不下可退化为横排，故只按「竖排高度」与「一格高度」之小者计入，
    // 免得在真正排布之前就把按钮误丢掉
    const rightCost = (): number => {
        if (!liveRight.length) return 0;
        const vertical = liveRight.reduce((s, i) => s + i.h, 0) + Math.max(0, liveRight.length - 1) * gap;
        const cell = Math.max(...liveRight.map((i) => i.w), 24);
        return Math.min(vertical, cell + rowGap);
    };
    const totalHeight = (): number =>
        heightOf(liveTop) + heightOf(liveBot) + rowGap * 2 + rightCost();

    while (totalHeight() > Math.max(0, yBot - yTop)) {
        // 从底带往上找最后一个可省者，其次顶带，其次右侧带
        let victim: string | null = null;
        for (let k = liveBot.length - 1; k >= 0 && !victim; k--) {
            for (let m = liveBot[k].items.length - 1; m >= 0; m--) {
                const it = findItem(liveBot[k].items[m].id);
                if (it && !it.required) { victim = it.id; break; }
            }
        }
        if (!victim) {
            for (let k = liveTop.length - 1; k >= 0 && !victim; k--) {
                for (let m = liveTop[k].items.length - 1; m >= 0; m--) {
                    const it = findItem(liveTop[k].items[m].id);
                    if (it && !it.required) { victim = it.id; break; }
                }
            }
        }
        if (!victim) {
            for (let k = liveRight.length - 1; k >= 0 && !victim; k--) {
                if (!liveRight[k].required) victim = liveRight[k].id;
            }
        }
        // 全是必需项仍放不下时，先收右侧带，再收底带，最后顶带：
        // 按钮藏起来总好过两个压在一起点不着
        if (!victim && liveRight.length) victim = liveRight[liveRight.length - 1].id;
        if (!victim) {
            for (let k = liveBot.length - 1; k >= 0 && !victim; k--) {
                if (liveBot[k].items.length) victim = liveBot[k].items[liveBot[k].items.length - 1].id;
            }
        }
        if (!victim) {
            for (let k = liveTop.length - 1; k >= 0 && !victim; k--) {
                if (liveTop[k].items.length) victim = liveTop[k].items[liveTop[k].items.length - 1].id;
            }
        }
        if (!victim) break;
        dropped.push(victim);
        liveTop = liveTop.map((r) => ({ ...r, items: r.items.filter((i) => i.id !== victim) })).filter((r) => r.items.length);
        liveBot = liveBot.map((r) => ({ ...r, items: r.items.filter((i) => i.id !== victim) })).filter((r) => r.items.length);
        liveRight = liveRight.filter((i) => i.id !== victim);
    }

    /* 四、落定坐标 */
    let y = yTop;
    for (const r of liveTop) {
        for (const it of r.items) {
            rects[it.id] = rectOf(it, r, y, x0, x1, gap);        // 顶带：行内顶对齐
        }
        y += r.h + rowGap;
    }
    const midTop = y;

    let yb = yBot;
    for (const r of liveBot) {
        yb -= r.h;
        for (const it of r.items) {
            // 底带：行内底对齐，矮的按钮贴底，与高的指令盘齐平
            rects[it.id] = rectOf(it, r, yb + (r.h - it.h), x0, x1, gap);
        }
        yb -= rowGap;
    }
    const midBottom = yb + rowGap;

    // 右侧带先试着竖排在 [midTop, midBottom] 之间。
    // 竖排放不下时（如面板打开、纵向被压扁），不丢弃按钮，改为横排到顶带末尾一行，
    // 每个按钮按一格宽计入，从而仍可点到。
    const midRoom = Math.max(0, midBottom - midTop);
    const needVertical = liveRight.reduce((s, i) => s + i.h, 0) + Math.max(0, liveRight.length - 1) * gap;
    if (liveRight.length && needVertical <= midRoom) {
        let yr = Math.max(midTop, (midTop + midBottom - needVertical) / 2);
        for (const it of liveRight) {
            rects[it.id] = { id: it.id, x: x1 - it.w, y: yr, w: it.w, h: it.h };
            yr += it.h + gap;
        }
    } else if (liveRight.length) {
        // 横排退化：并成一格宽的若干枚，自右向左码在顶带之下的一行里
        const cell = Math.max(24, Math.max(...liveRight.map((i) => i.w)));
        const cellH = Math.max(...liveRight.map((i) => i.h / Math.max(1, Math.round(i.h / cell))) || [cell]);
        let xr = x1;
        let ry = midTop;
        let placed = 0;
        for (const it of liveRight) {
            if (xr - cell < x0) { break; }
            xr -= cell;
            const h = Math.min(cell, Math.max(24, cellH));
            if (ry + h > midBottom + 0.5) { break; }
            rects[it.id] = { id: it.id, x: xr, y: ry, w: cell, h };
            xr -= gap;
            placed++;
        }
        for (let k = placed; k < liveRight.length; k++) dropped.push(liveRight[k].id);
    }

    /* 五、自检：两两不得相交 */
    const list = Object.keys(rects).map((k) => rects[k]);
    const overlaps: string[] = [];
    for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
            if (intersects(list[i], list[j])) overlaps.push(`${list[i].id} × ${list[j].id}`);
        }
    }
    // 越界也算重叠的一种：任何矩形都不得越出视口
    for (const r of list) {
        if (r.x < -0.5 || r.y < -0.5 || r.x + r.w > vw + 0.5 || r.y + r.h > vh + 0.5) {
            overlaps.push(`${r.id} 越出视口`);
        }
    }

    return {
        rects,
        shown: Object.keys(rects),
        dropped,
        overlaps,
        midTop,
        midBottom,
    };
}

/** 按内容量估一个按钮组的尺寸。声明式给出，浏览器里再用实测值取大者。 */
export function estimate(cols: number, rows: number, cellW: number, cellH: number, gapPx = 5): { w: number; h: number } {
    return {
        w: cols * cellW + Math.max(0, cols - 1) * gapPx,
        h: rows * cellH + Math.max(0, rows - 1) * gapPx,
    };
}
