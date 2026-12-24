/**
 * ui/EventDialog.ts
 * ---------------------------------------------------------------------------
 * 事件分支弹窗：随机剧情抉择。选择影响资源、声望、好感与结局走向。
 * 事件内容全部来自 config/events.json（含运行时动态生成的流民事件）。
 * ---------------------------------------------------------------------------
 */
import { Color, UITransform } from 'cc';
import { GameContext } from '../core/GameContext';
import { UITheme } from './UITheme';
import { box, panel, label, button, Layers_UI_2D, popIn } from './UIFactory';
export class EventDialog {
    constructor(parent, width, height) {
        this.ctx = GameContext.I;
        this._visible = false;
        this._eventId = '';
        this._w = width;
        this._h = height;
        this.node = box('EventDialog', width, height);
        this.node.layer = Layers_UI_2D();
        this.node.parent = parent;
        this.node.active = false;
        this._build();
    }
    _build() {
        const w = this._w - 60;
        const h = Math.round(this._h * 0.62);
        const mask = panel('mask', this._w, this._h, new Color(6, 5, 4, 205));
        mask.layer = Layers_UI_2D();
        mask.parent = this.node;
        const bg = panel('bg', w, h, UITheme.panel, UITheme.radius, UITheme.accent);
        bg.layer = Layers_UI_2D();
        bg.parent = this.node;
        bg.setPosition(0, 40, 0);
        this._titleLabel = label(bg, '', UITheme.fontTitle, UITheme.accent, { align: 'center', w: w - 60 });
        this._titleLabel.node.setPosition(0, h / 2 - 56, 0);
        this._commentLabel = label(bg, '', UITheme.fontTiny, UITheme.loessDim, { align: 'center', w: w - 60 });
        this._commentLabel.node.setPosition(0, h / 2 - 106, 0);
        this._textLabel = label(bg, '', UITheme.fontBody, UITheme.ink, { align: 'left', w: w - 70, h: Math.round(h * 0.34) });
        this._textLabel.node.setPosition(0, h / 2 - 112 - h * 0.18, 0);
        this._choiceBox = box('choices', w - 50, Math.round(h * 0.4));
        this._choiceBox.layer = Layers_UI_2D();
        this._choiceBox.parent = bg;
        const ctr = this._choiceBox.getComponent(UITransform);
        ctr.setAnchorPoint(0.5, 1);
        this._choiceBox.setPosition(0, -h / 2 + h * 0.44, 0);
    }
    showEvent(def) {
        this._eventId = def.id;
        this._visible = true;
        this.node.active = true;
        this._titleLabel.string = def.title;
        this._commentLabel.string = def.comment || this._categoryName(def.category);
        this._textLabel.string = def.text;
        const ctx = this.ctx;
        this._choiceBox.destroyAllChildren();
        const choices = ctx.systems.event.availableChoices();
        const w = this._w - 110;
        choices.forEach((c, i) => {
            const text = c.enabled ? c.choice.text : `${c.choice.text}\n（${c.hint}）`;
            const b = button(this._choiceBox, w, 92, text, () => this._choose(i), {
                fontSize: UITheme.fontSmall,
                disabled: !c.enabled,
                color: c.enabled ? UITheme.panelLight : new Color(40, 35, 30, 255),
            });
            const btr = b.getComponent(UITransform);
            btr.setAnchorPoint(0.5, 1);
            b.setPosition(0, -i * 104, 0);
        });
        popIn(this.node);
        ctx.systems.audio.playSfx('event');
        ctx.systems.time.setPaused(true);
    }
    _categoryName(cat) {
        switch (cat) {
            case 'refugee': return '流民';
            case 'jin': return '后金';
            case 'ming': return '明廷';
            case 'trade': return '商旅';
            case 'nature': return '天时';
            case 'camp': return '寨中';
            default: return '边塞杂事';
        }
    }
    _choose(index) {
        const ctx = this.ctx;
        const ev = ctx.systems.event.current;
        if (!ev) {
            this.hide();
            return;
        }
        const choice = ev.choices[index];
        ctx.systems.event.choose(index);
        ctx.systems.audio.playSfx('confirm');
        if (choice && choice.result)
            ctx.toast(choice.result, 'story');
        if (!ctx.systems.event.hasPending)
            this.hide();
        else if (ctx.systems.event.current)
            this.showEvent(ctx.systems.event.current);
    }
    hide() {
        if (!this._visible)
            return;
        this._visible = false;
        this.node.active = false;
        this.ctx.systems.time.setPaused(false);
        this._eventId = '';
    }
    get visible() { return this._visible; }
    get eventId() { return this._eventId; }
}
