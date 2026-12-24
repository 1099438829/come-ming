/**
 * preview/gfx/Units.ts
 * ---------------------------------------------------------------------------
 * 人物与部队的等距绘制（率土之滨式「棋子 + 旗帜 + 兵力」）。
 * 明军乡勇、特战小队、后金步骑、流寇、村民各有服饰与装备区别，写实比例。
 * ---------------------------------------------------------------------------
 */
import { Palette, RGB, mix } from './Palette';
import { DrawCtx, shadow, poly } from './IsoDraw';

export type UnitKind =
    | 'villager' | 'npc'
    | 'militia_spear' | 'militia_blade' | 'militia_archer' | 'militia_crossbow' | 'cannon_crew' | 'militia_raw'
    | 'op_leader' | 'op_sniper' | 'op_gunner' | 'op_medic' | 'op_breacher'
    | 'enemy_scout' | 'enemy_infantry' | 'enemy_cavalry' | 'enemy_archer' | 'enemy_shield' | 'enemy_chief'
    | 'enemy_bandit' | 'enemy_deserter' | 'enemy_mob'
    | 'refugee' | 'peddler' | 'deserter' | 'monk';

export interface UnitArt {
    uid: string;
    kind: UnitKind;
    name: string;
    x: number; z: number;
    /** 朝向（弧度） */
    face: number;
    hpRatio: number;
    /** 兵力（成群单位显示数字） */
    count?: number;
    side: 'ally' | 'enemy' | 'civil';
    selected?: boolean;
    /** 0~1 攻击动作 */
    attack?: number;
    /** 是否骑马 */
    mounted?: boolean;
    /** 头顶标记：任务、交谈 */
    mark?: 'quest' | 'talk' | 'alert' | null;
}

/** 各方服色（明代边塞写实：明军赤褐、后金蓝黑、流民灰褐、小队现代作训服） */
function clothOf(p: Palette, kind: UnitKind, side: string): { body: RGB; trim: RGB; skin: RGB } {
    const q = p.p;
    switch (kind) {
        case 'op_leader': case 'op_sniper': case 'op_gunner': case 'op_medic': case 'op_breacher':
            return { body: [72, 74, 62], trim: [46, 48, 40], skin: q.skin };            // 现代作训服
        case 'enemy_scout': case 'enemy_infantry': case 'enemy_cavalry':
        case 'enemy_archer': case 'enemy_shield': case 'enemy_chief':
            return { body: [58, 66, 84], trim: [40, 44, 58], skin: q.skin };            // 后金蓝黑
        case 'enemy_bandit': case 'enemy_deserter':
            return { body: [96, 78, 62], trim: [64, 52, 44], skin: q.skin };            // 流寇褐
        case 'enemy_mob':
            return { body: [128, 118, 104], trim: [92, 84, 74], skin: q.skin };         // 裹挟流民
        case 'refugee':
            return { body: [122, 112, 98], trim: [88, 80, 70], skin: q.skin };
        case 'peddler':
            return { body: [104, 108, 124], trim: [74, 78, 94], skin: q.skin };
        case 'deserter':
            return { body: [110, 92, 78], trim: [78, 64, 56], skin: q.skin };
        case 'monk':
            return { body: [150, 122, 88], trim: [116, 92, 66], skin: q.skin };
        case 'militia_spear': case 'militia_blade': case 'militia_raw':
            return { body: q.clothRed, trim: [104, 56, 46], skin: q.skin };              // 明军赤褐
        case 'militia_archer': case 'militia_crossbow':
            return { body: mix(q.clothRed, q.cloth, 0.35), trim: [96, 66, 54], skin: q.skin };
        case 'cannon_crew':
            return { body: mix(q.clothRed, q.iron, 0.3), trim: [82, 60, 52], skin: q.skin };
        case 'npc':
            return { body: q.clothBlue, trim: [56, 66, 82], skin: q.skin };
        default:
            return { body: side === 'enemy' ? [58, 66, 84] : q.cloth, trim: q.loessDark, skin: q.skin };
    }
}

export class UnitRenderer {
    public draw(d: DrawCtx, u: UnitArt, t: number, lod: number): void {
        const { g, proj, pal } = d;
        const c = proj.project(u.x, 0, u.z);
        const px = c[0];
        const py = c[1];
        const s = proj.unit;                        // 1 米的像素
        const H = 1.7 * s;                          // 人身高（像素）

        shadow(d, u.x, u.z, 0.42, 0.42, 0.34);

        // 选中环
        if (u.selected) {
            g.save();
            g.strokeStyle = u.side === 'enemy' ? 'rgba(220,110,90,0.95)' : 'rgba(240,206,128,0.95)';
            g.lineWidth = 2;
            g.beginPath();
            g.ellipse(px, py, s * 0.62, s * 0.62 * Math.sin(proj.cam.pitch), 0, 0, Math.PI * 2);
            g.stroke();
            g.restore();
        }

        const col = clothOf(pal, u.kind, u.side);
        const bob = Math.sin(t * 0.006 + u.x * 3 + u.z * 5) * 0.5;
        const atk = u.attack || 0;
        const lean = atk > 0 ? Math.sin(atk * Math.PI) * 2.5 : 0;

        if (u.mounted) this._horse(d, u);

        if (lod <= 1) {
            // 精细：头、躯干、四肢、兵器
            const bodyW = H * 0.34;
            const bodyH = H * 0.46;
            const legsH = H * 0.34;
            const headR = H * 0.15;
            const baseY = py + bob;

            // 腿
            g.strokeStyle = pal.css(col.trim, 0.92);
            g.lineWidth = Math.max(1.4, H * 0.09);
            g.beginPath();
            g.moveTo(px - bodyW * 0.28, baseY - legsH);
            g.lineTo(px - bodyW * 0.3, baseY);
            g.moveTo(px + bodyW * 0.28, baseY - legsH);
            g.lineTo(px + bodyW * 0.3, baseY);
            g.stroke();

            // 躯干
            g.fillStyle = pal.css(col.body, 1);
            g.fillRect(px - bodyW * 0.5 + lean * 0.3, baseY - legsH - bodyH, bodyW, bodyH);
            // 甲/束带
            g.fillStyle = pal.css(col.trim, 1);
            g.fillRect(px - bodyW * 0.5 + lean * 0.3, baseY - legsH - bodyH * 0.34, bodyW, bodyH * 0.2);

            // 头
            g.fillStyle = pal.css(col.skin, 1);
            g.beginPath();
            g.arc(px + lean * 0.4, baseY - legsH - bodyH - headR * 0.9, headR, 0, Math.PI * 2);
            g.fill();
            // 盔/发
            const helmet = this._helmetColor(u.kind);
            g.fillStyle = pal.css(helmet, 1);
            g.beginPath();
            g.arc(px + lean * 0.4, baseY - legsH - bodyH - headR * 1.15, headR * 1.06, Math.PI, Math.PI * 2);
            g.fill();

            // 兵器
            this._weapon(d, u, px, baseY - legsH - bodyH * 0.5, H, col);
        } else {
            // 远景：一个色块 + 头
            g.fillStyle = pal.css(col.body, 1);
            g.fillRect(px - H * 0.18, py - H * 0.86, H * 0.36, H * 0.6);
            g.fillStyle = pal.css(col.skin, 1);
            g.beginPath(); g.arc(px, py - H * 0.96, H * 0.13, 0, Math.PI * 2); g.fill();
        }

        // 血条
        if (u.hpRatio < 0.999 || u.side === 'enemy') {
            const w = Math.max(16, s * 1.5);
            const h = 3;
            const y = py - H * 1.28;
            g.fillStyle = 'rgba(12,8,6,0.8)';
            g.fillRect(px - w * 0.5 - 1, y - 1, w + 2, h + 2);
            g.fillStyle = u.side === 'enemy' ? '#c2503a' : (u.hpRatio > 0.4 ? '#8aa86c' : '#d9a441');
            g.fillRect(px - w * 0.5, y, w * Math.max(0, Math.min(1, u.hpRatio)), h);
        }

        // 兵力数字（成群部队）
        if (u.count !== undefined && u.count > 1) {
            const y = py - H * 1.5;
            g.font = `600 ${Math.max(10, Math.round(s * 0.62))}px system-ui, sans-serif`;
            g.textAlign = 'center';
            g.fillStyle = 'rgba(10,6,4,0.85)';
            g.fillText(String(u.count), px + 1, y + 1);
            g.fillStyle = u.side === 'enemy' ? '#f0a090' : '#f0dfae';
            g.fillText(String(u.count), px, y);
        }

        // 头顶标记
        if (u.mark) {
            const y = py - H * 1.78;
            const r = Math.max(4, s * 0.28);
            g.beginPath(); g.arc(px, y, r, 0, Math.PI * 2);
            g.fillStyle = u.mark === 'quest' ? '#e2be6c' : u.mark === 'alert' ? '#d9603f' : '#8fb0c8';
            g.fill();
            g.fillStyle = '#1a120c';
            g.font = `700 ${Math.round(r * 1.5)}px system-ui, sans-serif`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(u.mark === 'quest' ? '!' : u.mark === 'alert' ? '！' : '…', px, y + 0.5);
            g.textBaseline = 'alphabetic';
        }
    }

    private _helmetColor(kind: UnitKind): RGB {
        switch (kind) {
            case 'op_leader': case 'op_sniper': case 'op_gunner': case 'op_medic': case 'op_breacher':
                return [40, 42, 36];                                  // 现代头盔
            case 'enemy_cavalry': case 'enemy_infantry': case 'enemy_shield': case 'enemy_chief':
                return [78, 86, 104];                                 // 后金盔
            case 'militia_spear': case 'militia_blade': case 'cannon_crew':
                return [96, 84, 70];                                  // 明军笠形盔/红缨
            case 'monk': return [122, 100, 74];
            case 'refugee': case 'peddler': return [88, 76, 64];
            default: return [72, 62, 52];                             // 网巾/幞头
        }
    }

    private _weapon(d: DrawCtx, u: UnitArt, px: number, py: number, H: number, col: { body: RGB; trim: RGB }): void {
        const { g, pal, proj } = d;
        const lw = Math.max(1.2, H * 0.07);
        const atk = u.attack || 0;
        const swing = atk > 0 ? Math.sin(atk * Math.PI) * H * 0.5 : 0;
        switch (u.kind) {
            case 'militia_spear':
            case 'enemy_infantry': {
                g.strokeStyle = pal.css([128, 100, 70], 1);
                g.lineWidth = lw;
                g.beginPath(); g.moveTo(px + H * 0.2, py + H * 0.5); g.lineTo(px + H * 0.3 + swing, py - H * 0.9); g.stroke();
                g.strokeStyle = pal.css([160, 160, 166], 1);
                g.beginPath(); g.moveTo(px + H * 0.3 + swing, py - H * 0.9); g.lineTo(px + H * 0.32 + swing, py - H * 1.1); g.stroke();
                break;
            }
            case 'militia_blade': case 'enemy_bandit': case 'enemy_deserter': case 'deserter': {
                g.strokeStyle = pal.css([168, 168, 172], 1);
                g.lineWidth = lw * 1.2;
                g.beginPath(); g.moveTo(px + H * 0.24, py + H * 0.1);
                g.lineTo(px + H * 0.24 + swing + H * 0.3, py - H * 0.5 + swing * 0.3); g.stroke();
                break;
            }
            case 'militia_archer': case 'enemy_archer': {
                g.strokeStyle = pal.css([124, 96, 66], 1);
                g.lineWidth = lw;
                g.beginPath(); g.arc(px + H * 0.22, py - H * 0.1, H * 0.32, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
                break;
            }
            case 'militia_crossbow': {
                g.strokeStyle = pal.css([120, 92, 62], 1);
                g.lineWidth = lw * 1.2;
                g.beginPath(); g.moveTo(px - H * 0.1, py); g.lineTo(px + H * 0.4, py - H * 0.1); g.stroke();
                break;
            }
            case 'militia_raw': {
                g.strokeStyle = pal.css([118, 92, 64], 1);
                g.lineWidth = lw * 1.3;
                g.beginPath(); g.moveTo(px + H * 0.2, py + H * 0.3); g.lineTo(px + H * 0.3, py - H * 0.5); g.stroke();
                break;
            }
            case 'enemy_shield': {
                g.fillStyle = pal.css([86, 78, 66], 1);
                g.beginPath(); g.ellipse(px - H * 0.26, py, H * 0.24, H * 0.36, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = pal.css([150, 148, 150], 1); g.lineWidth = lw;
                g.beginPath(); g.moveTo(px + H * 0.22, py + H * 0.2); g.lineTo(px + H * 0.34, py - H * 0.7); g.stroke();
                break;
            }
            case 'enemy_chief': {
                // 头盔红缨 + 大刀
                g.strokeStyle = pal.css([180, 176, 176], 1); g.lineWidth = lw * 1.5;
                g.beginPath(); g.moveTo(px + H * 0.24, py); g.lineTo(px + H * 0.5 + swing, py - H * 0.7); g.stroke();
                break;
            }
            case 'op_leader': case 'op_sniper': case 'op_gunner': case 'op_breacher': {
                // 现代枪械
                g.strokeStyle = pal.css([38, 40, 36], 1);
                g.lineWidth = lw * 1.6;
                g.beginPath(); g.moveTo(px + H * 0.1, py - H * 0.1); g.lineTo(px + H * 0.62 + swing * 0.4, py - H * 0.22); g.stroke();
                break;
            }
            case 'op_medic': {
                g.fillStyle = pal.css([196, 190, 180], 1);
                g.fillRect(px - H * 0.34, py - H * 0.2, H * 0.2, H * 0.26);
                g.fillStyle = pal.css([150, 60, 50], 1);
                g.fillRect(px - H * 0.31, py - H * 0.15, H * 0.14, H * 0.06);
                break;
            }
            case 'cannon_crew': {
                g.strokeStyle = pal.css([70, 68, 66], 1); g.lineWidth = lw * 2.4;
                g.beginPath(); g.moveTo(px + H * 0.2, py + H * 0.1); g.lineTo(px + H * 0.66, py - H * 0.16); g.stroke();
                break;
            }
            default: break;
        }
        void col;
        void proj;
    }

    /** 骑兵的马 */
    private _horse(d: DrawCtx, u: UnitArt): void {
        const { g, proj, pal } = d;
        const c = proj.project(u.x, 0, u.z);
        const s = proj.unit;
        const w = s * 1.5;
        const h = s * 0.95;
        const bodyY = c[1] - h * 0.55;
        shadow(d, u.x, u.z, 0.8, 0.5, 0.3);
        // 四腿
        g.strokeStyle = pal.css([74, 58, 44], 0.94);
        g.lineWidth = Math.max(1.4, s * 0.14);
        g.beginPath();
        g.moveTo(c[0] - w * 0.26, bodyY); g.lineTo(c[0] - w * 0.3, c[1]);
        g.moveTo(c[0] - w * 0.1, bodyY); g.lineTo(c[0] - w * 0.12, c[1]);
        g.moveTo(c[0] + w * 0.14, bodyY); g.lineTo(c[0] + w * 0.16, c[1]);
        g.moveTo(c[0] + w * 0.3, bodyY); g.lineTo(c[0] + w * 0.34, c[1]);
        g.stroke();
        // 马身
        g.fillStyle = pal.css([86, 66, 50], 1);
        g.beginPath();
        g.ellipse(c[0], bodyY, w * 0.5, h * 0.42, 0, 0, Math.PI * 2);
        g.fill();
        // 马颈与头
        g.strokeStyle = pal.css([86, 66, 50], 1);
        g.lineWidth = Math.max(2, s * 0.3);
        g.beginPath();
        g.moveTo(c[0] + w * 0.42, bodyY - h * 0.1);
        g.lineTo(c[0] + w * 0.66, bodyY - h * 0.66);
        g.stroke();
        // 鬃毛
        g.strokeStyle = pal.css([46, 36, 28], 1);
        g.lineWidth = Math.max(1.4, s * 0.14);
        g.beginPath();
        g.moveTo(c[0] + w * 0.3, bodyY - h * 0.34);
        g.lineTo(c[0] + w * 0.58, bodyY - h * 0.7);
        g.stroke();
        poly(g, [[c[0] - w * 0.5, bodyY - h * 0.1], [c[0] - w * 0.72, bodyY + h * 0.16], [c[0] - w * 0.5, bodyY + h * 0.3]],
            pal.css([46, 36, 28], 1));
    }
}
