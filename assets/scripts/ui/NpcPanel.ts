/**
 * ui/NpcPanel.ts
 * ---------------------------------------------------------------------------
 * 人物面板：寨中 NPC 一览、好感度、行为状态、任务入口与死亡记录。
 * 铁匠/医婆/里正/教头/农户 与 秀才/百户/马商/后金头领 都在这里管理。
 * ---------------------------------------------------------------------------
 */
import { UITransform } from 'cc';
import { UIPanel } from './UIPanel';
import { UITheme } from './UITheme';
import { panel, label, button, scrollArea, ScrollArea, progressBar } from './UIFactory';
import { NpcViewInfo } from '../npc/NpcSystem';

export class NpcPanel extends UIPanel {
    private _scroll!: ScrollArea;
    private _selectedUid = '';

    constructor(w: number, h: number) {
        super('npc', '人物 · 寨中诸人', w, h);
    }

    protected build(): void {
        const w = this.width - 24;
        this._scroll = scrollArea(this.body, w, this.height - 30, 10);
        const ctr = this._scroll.node.getComponent(UITransform) as UITransform;
        ctr.setAnchorPoint(0.5, 1);
        this._scroll.node.setPosition(0, 0, 0);
    }

    public refresh(): void {
        const ctx = this.ctx;
        if (!ctx.state) return;
        this._scroll.clear();
        const w = this.width - 60;

        const views = ctx.systems.npc.allViews();
        const alive = views.filter((v) => v.alive && v.present);
        const dead = views.filter((v) => !v.alive);

        label(this._scroll.content, `${ctx.t('panel', 'npc_alive')}（${alive.length}）`,
            UITheme.fontSmall, UITheme.accent, { w: w - 20, align: 'left' });

        if (alive.length === 0) {
            label(this._scroll.content, ctx.t('panel', 'npc_none'), UITheme.fontTiny, UITheme.inkDim,
                { w: w - 20, align: 'left' });
        }
        for (const v of alive) this._addNpcCard(v, w);

        if (dead.length > 0) {
            label(this._scroll.content, `${ctx.t('panel', 'npc_dead')}（${dead.length}）`,
                UITheme.fontSmall, UITheme.danger, { w: w - 20, align: 'left' });
            for (const v of dead) {
                const st = ctx.systems.npc.stateOf(v.uid);
                label(this._scroll.content,
                    `${v.name}（${v.role}）　第 ${st ? st.deathDay : '?'} 日 · ${st ? st.deathReason : ''}`,
                    UITheme.fontTiny, UITheme.inkDim, { w: w - 20, align: 'left' });
            }
        }

        const pending = ctx.cfg.npcs.npcs.filter((d) => !ctx.state.npcs.some((n) => n.defId === d.id));
        if (pending.length > 0) {
            label(this._scroll.content, ctx.t('panel', 'npc_pending'), UITheme.fontSmall, UITheme.loessDim,
                { w: w - 20, align: 'left' });
            for (const d of pending) {
                label(this._scroll.content, `？ ${d.role}　${d.desc}`, UITheme.fontTiny, UITheme.inkDim,
                    { w: w - 20, align: 'left' });
            }
        }
    }

    private _addNpcCard(v: NpcViewInfo, w: number): void {
        const ctx = this.ctx;
        const selected = this._selectedUid === v.uid;
        const cardH = 172;
        const card = panel('npcCard', w, cardH, selected ? UITheme.panelLight : UITheme.panelDark, UITheme.radius,
            v.hostile ? UITheme.danger : (selected ? UITheme.accent : UITheme.borderDim));
        card.parent = this._scroll.content;

        label(card, `${v.name}　${v.role}`, UITheme.fontHead, v.hostile ? UITheme.danger : UITheme.ink,
            { align: 'left', w: w - 230 }).node.setPosition(-(w - 230) / 2 + 6, cardH / 2 - 26, 0);

        label(card, `${v.job}　${v.behaviorName}${v.hasQuest ? '　！有任务' : ''}`,
            UITheme.fontTiny, v.hasQuest ? UITheme.warn : UITheme.loessDim,
            { align: 'left', w: w - 230 }).node.setPosition(-(w - 230) / 2 + 6, cardH / 2 - 56, 0);

        label(card, v.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 230, h: 52 })
            .node.setPosition(-(w - 230) / 2 + 6, cardH / 2 - 94, 0);

        label(card, `${ctx.t('panel', 'affinity')} ${v.affinity}（${v.affinityName}）`,
            UITheme.fontSmall, v.affinity >= 30 ? UITheme.good : (v.affinity < 0 ? UITheme.danger : UITheme.loess),
            { align: 'left', w: w - 230 }).node.setPosition(-(w - 230) / 2 + 6, -cardH / 2 + 28, 0);

        const bar = progressBar(card, w - 260, 10, v.affinity >= 0 ? UITheme.good : UITheme.danger);
        bar.node.setPosition(-(w - 230) / 2 + 6 + (w - 260) / 2, -cardH / 2 + 10, 0);
        bar.setRatio((v.affinity + 100) / 200);

        button(card, 196, 62, ctx.t('ui', 'btn_talk'), () => this._talk(v.uid),
            { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(w / 2 - 110, 26, 0);

        if (v.isWanderer) {
            const wdef = ctx.idx.wanderer.get(v.defId);
            if (wdef && wdef.recruitable) {
                button(card, 196, 56, ctx.t('ui', 'btn_recruit'), () => {
                    ctx.systems.npc.recruitWanderer(v.uid);
                    this.refresh();
                }, { fontSize: UITheme.fontTiny }).setPosition(w / 2 - 110, -34, 0);
            } else {
                button(card, 196, 56, ctx.t('ui', 'btn_expel'), () => {
                    ctx.systems.npc.expelWanderer(v.uid);
                    this.refresh();
                }, { fontSize: UITheme.fontTiny }).setPosition(w / 2 - 110, -34, 0);
            }
        } else {
            button(card, 196, 56, ctx.t('ui', 'btn_quests'), () => this._showQuests(v),
                { fontSize: UITheme.fontTiny }).setPosition(w / 2 - 110, -34, 0);
        }
    }

    private _talk(uid: string): void {
        const ctx = this.ctx;
        this._selectedUid = uid;
        this.hide();
        const ok = ctx.systems.npc.talkTo(uid);
        if (!ok) ctx.toast('此人暂无话可说。', 'info');
    }

    private _showQuests(v: NpcViewInfo): void {
        const ctx = this.ctx;
        this._selectedUid = v.uid;
        this._scroll.clear();
        const w = this.width - 60;
        label(this._scroll.content, `${v.name} · ${ctx.t('panel', 'quests')}`, UITheme.fontHead, UITheme.accent,
            { w: w - 20, align: 'left' });

        const quests = ctx.systems.quest.questsOfNpc(v.defId);
        if (quests.length === 0) {
            label(this._scroll.content, ctx.t('panel', 'quest_none'), UITheme.fontTiny, UITheme.inkDim,
                { w: w - 20, align: 'left' });
        }
        for (const q of quests) {
            const card = panel('qcard', w, 154, UITheme.panelDark, UITheme.radius,
                q.status === 'done' ? UITheme.good : (q.status === 'active' ? UITheme.accent : UITheme.borderDim));
            card.parent = this._scroll.content;
            label(card, q.def.name, UITheme.fontHead,
                q.status === 'done' ? UITheme.good : UITheme.ink,
                { align: 'left', w: w - 200 }).node.setPosition(-(w - 200) / 2 + 6, 42, 0);
            label(card, q.def.desc, UITheme.fontTiny, UITheme.inkDim, { align: 'left', w: w - 200, h: 52 })
                .node.setPosition(-(w - 200) / 2 + 6, 6, 0);
            const stText = q.status === 'done' ? ctx.t('panel', 'quest_done')
                : (q.status === 'active' ? q.progressText : (q.canAccept ? ctx.t('panel', 'quest_can') : q.reason));
            label(card, stText, UITheme.fontSmall, q.canAccept ? UITheme.warn : UITheme.loess,
                { align: 'left', w: w - 200 }).node.setPosition(-(w - 200) / 2 + 6, -42, 0);

            if (q.status === 'locked' && q.canAccept) {
                button(card, 176, 66, ctx.t('ui', 'btn_accept_quest'), () => {
                    ctx.systems.quest.accept(q.def.id);
                    ctx.systems.audio.playSfx('confirm');
                    this._showQuests(v);
                }, { fontSize: UITheme.fontSmall, color: UITheme.accentDim }).setPosition(w / 2 - 100, 0, 0);
            }
        }

        button(this._scroll.content, w - 20, 72, ctx.t('ui', 'btn_back'), () => this.refresh(),
            { fontSize: UITheme.fontSmall });
    }
}
