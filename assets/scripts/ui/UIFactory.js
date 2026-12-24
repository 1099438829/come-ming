/**
 * ui/UIFactory.ts
 * ---------------------------------------------------------------------------
 * 程序化 UI 工厂。工程不携带任何图片/Sprite 资源（控制小游戏包体），
 * 所有控件由 Graphics 绘制 + Label 文字构成，零资源依赖、可直接运行。
 * ---------------------------------------------------------------------------
 */
import { Node, UITransform, Label, Color, Graphics, Button, Widget, Layout, Mask, UIOpacity, tween, Vec3, } from 'cc';
import { UITheme } from './UITheme';
/** UI_2D 层（避免导入差异，直接用位值） */
export function Layers_UI_2D() { return 1 << 25; }
/* --------------------------------------------------------------- 基础 */
/** 空容器 */
export function box(name, w, h) {
    const n = new Node(name);
    n.layer = Layers_UI_2D();
    const tr = n.addComponent(UITransform);
    tr.setContentSize(w, h);
    return n;
}
/** 画一个填充矩形背景 */
export function panel(name, w, h, color, radius = 0, borderColor) {
    const n = box(name, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = color;
    if (radius > 0)
        g.roundRect(-w / 2, -h / 2, w, h, radius);
    else
        g.rect(-w / 2, -h / 2, w, h);
    g.fill();
    if (borderColor) {
        g.strokeColor = borderColor;
        g.lineWidth = 2;
        if (radius > 0)
            g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, radius);
        else
            g.rect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
        g.stroke();
    }
    return n;
}
/** 文字 */
export function label(parent, text, size, color, opts) {
    const o = opts || {};
    const n = box('label', o.w || 0, o.h || 0);
    n.parent = parent;
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = o.lineHeight || Math.round(size * 1.35);
    l.color = color;
    l.isBold = !!o.bold;
    l.horizontalAlign = o.align === 'left' ? Label.HorizontalAlign.LEFT
        : (o.align === 'right' ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER);
    l.verticalAlign = Label.VerticalAlign.CENTER;
    const tr = n.getComponent(UITransform);
    if (o.w) {
        l.overflow = Label.Overflow.RESIZE_HEIGHT;
        tr.setContentSize(o.w, o.h || Math.round(size * 1.5));
        tr.setAnchorPoint(o.align === 'left' ? 0 : (o.align === 'right' ? 1 : 0.5), 0.5);
    }
    else {
        l.overflow = Label.Overflow.NONE;
        tr.setAnchorPoint(o.align === 'left' ? 0 : (o.align === 'right' ? 1 : 0.5), 0.5);
        tr.setContentSize(0, l.lineHeight);
    }
    return l;
}
/** 按钮（含按下缩放反馈） */
export function button(parent, w, h, text, onClick, opts) {
    const o = opts || {};
    const color = o.disabled ? new Color(48, 42, 36, 255) : (o.color || UITheme.panelLight);
    const n = panel('btn', w, h, color, o.radius === undefined ? UITheme.radius : o.radius, o.disabled ? UITheme.borderDim : UITheme.border);
    n.parent = parent;
    if (o.id)
        n.name = o.id;
    const l = label(n, text, o.fontSize || UITheme.fontBody, o.disabled ? new Color(120, 110, 96, 255) : (o.textColor || UITheme.ink), { w: w - 20, align: 'center' });
    l.node.setPosition(0, 0, 0);
    if (!o.disabled) {
        const b = n.addComponent(Button);
        b.transition = Button.Transition.SCALE;
        b.zoomScale = 0.95;
        b.duration = 0.08;
        n.on(Button.EventType.CLICK, () => onClick());
    }
    return n;
}
/** 细分割线 */
export function divider(parent, w, color) {
    const n = panel('divider', w, 2, color || UITheme.borderDim);
    n.parent = parent;
    return n;
}
/** 竖直布局容器 */
export function column(parent, w, spacing, pad = 0) {
    const n = box('col', w, 0);
    n.parent = parent;
    const l = n.addComponent(Layout);
    l.type = Layout.Type.VERTICAL;
    l.resizeMode = Layout.ResizeMode.CONTAINER;
    l.spacingY = spacing;
    l.paddingTop = pad;
    l.paddingBottom = pad;
    l.paddingLeft = pad;
    l.paddingRight = pad;
    return n;
}
/** 水平布局容器 */
export function row(parent, spacing, pad = 0) {
    const n = box('row', 0, 0);
    n.parent = parent;
    const l = n.addComponent(Layout);
    l.type = Layout.Type.HORIZONTAL;
    l.resizeMode = Layout.ResizeMode.CONTAINER;
    l.spacingX = spacing;
    l.paddingTop = pad;
    l.paddingBottom = pad;
    l.paddingLeft = pad;
    l.paddingRight = pad;
    return n;
}
export function progressBar(parent, w, h, color, bgColor) {
    const root = box('bar', w, h);
    root.parent = parent;
    const bg = root.addComponent(Graphics);
    bg.fillColor = bgColor || new Color(30, 26, 22, 255);
    bg.rect(-w / 2, -h / 2, w, h);
    bg.fill();
    const fgNode = new Node('fg');
    fgNode.layer = Layers_UI_2D();
    fgNode.parent = root;
    const ftr = fgNode.addComponent(UITransform);
    ftr.setContentSize(w, h);
    const fg = fgNode.addComponent(Graphics);
    let curColor = color;
    let curRatio = 0;
    const draw = (r) => {
        curRatio = Math.max(0, Math.min(1, r));
        fg.clear();
        fg.fillColor = curColor;
        fg.rect(-w / 2, -h / 2, w * curRatio, h);
        fg.fill();
    };
    draw(0);
    return {
        node: root,
        setRatio: (r) => draw(r),
        setColor: (c) => { curColor = c; draw(curRatio); },
    };
}
export function scrollArea(parent, w, h, spacing) {
    const view = box('scroll', w, h);
    view.parent = parent;
    const viewNode = box('view', w, h);
    viewNode.parent = view;
    const mask = viewNode.addComponent(Mask);
    mask.type = Mask.Type.GRAPHICS_RECT;
    const content = box('content', w, 0);
    content.parent = viewNode;
    const l = content.addComponent(Layout);
    l.type = Layout.Type.VERTICAL;
    l.resizeMode = Layout.ResizeMode.CONTAINER;
    l.spacingY = spacing;
    l.paddingTop = 4;
    l.paddingBottom = 4;
    l.paddingLeft = 4;
    l.paddingRight = 4;
    const tr = content.getComponent(UITransform);
    tr.setAnchorPoint(0.5, 1);
    content.setPosition(0, h / 2, 0);
    return {
        node: view,
        content,
        clear: () => { content.destroyAllChildren(); },
        scrollToTop: () => { content.setPosition(0, h / 2, 0); },
    };
}
/* ------------------------------------------------------------- 定位 */
/** 顶部对齐 */
export function anchorTop(n, parentH, y = 0) {
    const tr = n.getComponent(UITransform);
    tr.setAnchorPoint(0.5, 1);
    n.setPosition(0, parentH / 2 - y, 0);
    return n;
}
/** 底部对齐 */
export function anchorBottom(n, parentH, y = 0) {
    const tr = n.getComponent(UITransform);
    tr.setAnchorPoint(0.5, 0);
    n.setPosition(0, -parentH / 2 + y, 0);
    return n;
}
/** 四边贴齐父节点 */
export function fillParent(n) {
    const w = n.addComponent(Widget);
    w.isAlignTop = true;
    w.isAlignBottom = true;
    w.isAlignLeft = true;
    w.isAlignRight = true;
    w.top = 0;
    w.bottom = 0;
    w.left = 0;
    w.right = 0;
    w.alignMode = Widget.AlignMode.ALWAYS;
    return n;
}
/* ------------------------------------------------------------- 动效 */
/** 淡入上移 */
export function fadeInUp(n, dy = 24, dur = 0.2) {
    const op = n.getComponent(UIOpacity) || n.addComponent(UIOpacity);
    op.opacity = 0;
    const p = n.position.clone();
    n.setPosition(p.x, p.y - dy, p.z);
    tween(op).to(dur, { opacity: 255 }).start();
    tween(n).to(dur, { position: new Vec3(p.x, p.y, p.z) }, { easing: 'quadOut' }).start();
}
/** 淡出并销毁 */
export function fadeOutDestroy(n, dur = 0.18, onDone) {
    const op = n.getComponent(UIOpacity) || n.addComponent(UIOpacity);
    tween(op).to(dur, { opacity: 0 }).call(() => {
        if (n.isValid)
            n.destroy();
        if (onDone)
            onDone();
    }).start();
}
/** 弹窗缩放出现 */
export function popIn(n) {
    n.setScale(0.92, 0.92, 1);
    const op = n.getComponent(UIOpacity) || n.addComponent(UIOpacity);
    op.opacity = 0;
    tween(op).to(0.14, { opacity: 255 }).start();
    tween(n).to(0.18, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
}
/* ------------------------------------------------------------- 文本 */
/** 资源花费文本：粮 120 木 40 */
export function costText(cost, nameOf) {
    if (!cost)
        return '';
    const parts = [];
    for (const k in cost)
        parts.push(`${nameOf(k)} ${cost[k]}`);
    return parts.join('  ');
}
/** 小时 → 可读时长 */
export function durationText(hours, hoursPerDay) {
    if (hours >= hoursPerDay)
        return `${(hours / hoursPerDay).toFixed(1)} 天`;
    return `${Math.max(1, Math.round(hours))} 时辰`;
}
