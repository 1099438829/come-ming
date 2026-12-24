/**
 * ui/ToastLayer.ts
 * ---------------------------------------------------------------------------
 * 提示层：顶部飘字、系统提示、警示条。竖屏下固定在屏幕上部与中部。
 * ---------------------------------------------------------------------------
 */
import { Node, Color, Label, tween, Vec3, UIOpacity } from 'cc';
import { UITheme } from './UITheme';
import { box, panel, label, Layers_UI_2D } from './UIFactory';

interface ToastItem { node: Node; life: number; }

export class ToastLayer {
    public node: Node;
    private _items: ToastItem[] = [];
    private _warnNode: Node | null = null;
    private _warnLabel = '';
    private _warnTime = 0;
    private _width: number;
    private _height: number;

    constructor(parent: Node, width: number, height: number) {
        this._width = width;
        this._height = height;
        this.node = box('ToastLayer', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
    }

    /** 飘字提示 */
    public push(text: string, kind = 'info'): void {
        if (!text) return;
        if (this._items.length > 4) {
            const old = this._items.shift();
            if (old && old.node.isValid) old.node.destroy();
        }
        const color = kindColor(kind);
        const w = Math.min(this._width - 60, Math.max(220, text.length * UITheme.fontSmall * 0.72 + 48));
        const n = panel('toast', w, 62, new Color(20, 17, 14, 224), UITheme.radius, color);
        n.layer = Layers_UI_2D();
        n.parent = this.node;
        const l = label(n, text, UITheme.fontSmall, color, { w: w - 24, align: 'center' });
        l.node.setPosition(0, 0, 0);
        n.setPosition(0, this._height / 2 - 240 - this._items.length * 70, 0);

        const op = n.addComponent(UIOpacity);
        op.opacity = 0;
        tween(op).to(0.16, { opacity: 255 }).start();
        tween(n).by(0.25, { position: new Vec3(0, 8, 0) }).start();
        this._items.push({ node: n, life: 2.6 });
    }

    /** 持续警示条（敌军来袭等） */
    public setWarning(text: string): void {
        this._warnLabel = text;
        this._warnTime = 0.4;
        if (!text) {
            if (this._warnNode && this._warnNode.isValid) this._warnNode.destroy();
            this._warnNode = null;
            return;
        }
        if (!this._warnNode || !this._warnNode.isValid) {
            const w = this._width - 40;
            const n = panel('warnBar', w, 66, new Color(96, 30, 26, 236), UITheme.radius, UITheme.danger);
            n.layer = Layers_UI_2D();
            n.parent = this.node;
            n.setPosition(0, this._height / 2 - 176, 0);
            const l = label(n, text, UITheme.fontBody, new Color(246, 214, 196, 255), { w: w - 24, align: 'center' });
            l.node.name = 'text';
            l.node.setPosition(0, 0, 0);
            this._warnNode = n;
        } else {
            const t = this._warnNode.getChildByName('text');
            if (t) {
                const lab = t.getComponent(Label);
                if (lab) lab.string = text;
            }
        }
    }

    public update(dt: number): void {
        for (let i = this._items.length - 1; i >= 0; i--) {
            const it = this._items[i];
            it.life -= dt;
            if (it.life <= 0) {
                if (it.node.isValid) {
                    const op = it.node.getComponent(UIOpacity);
                    if (op) tween(op).to(0.3, { opacity: 0 }).call(() => { if (it.node.isValid) it.node.destroy(); }).start();
                    else it.node.destroy();
                }
                this._items.splice(i, 1);
            } else if (it.life < 0.4 && it.node.isValid) {
                const op = it.node.getComponent(UIOpacity);
                if (op) op.opacity = Math.max(0, (it.life / 0.4) * 255);
            }
        }
        if (this._warnNode && this._warnNode.isValid) {
            this._warnTime -= dt;
            if (this._warnTime <= 0) {
                this._warnTime = 0.6;
                const op = this._warnNode.getComponent(UIOpacity) || this._warnNode.addComponent(UIOpacity);
                op.opacity = op.opacity > 200 ? 170 : 255;
            }
            if (!this._warnLabel) { this._warnNode.destroy(); this._warnNode = null; }
        }
    }

    public clear(): void {
        for (const it of this._items) if (it.node.isValid) it.node.destroy();
        this._items.length = 0;
        this.setWarning('');
    }
}

function kindColor(kind: string): Color {
    switch (kind) {
        case 'danger': return new Color(226, 122, 106, 255);
        case 'warn': return new Color(226, 186, 116, 255);
        case 'good': return new Color(158, 196, 142, 255);
        case 'story': return new Color(206, 186, 154, 255);
        case 'ammo': return UITheme.ammo;
        default: return UITheme.ink;
    }
}
