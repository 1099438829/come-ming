/**
 * preview/gfx/Units.ts
 * ---------------------------------------------------------------------------
 * 人物与部队的等距绘制（率土之滨式「棋子 + 旗帜 + 兵力」）。
 *
 * 关键对齐：kind 一律使用 config/models.json 的**规范模型 id**——
 *   人物 npc_smith / npc_healer / npc_steward / npc_drill / npc_farmer / npc_scholar /
 *         npc_centurion / npc_horsedealer / npc_jinchief / npc_refugee / npc_peddler /
 *         npc_deserter / npc_monk / villager_m / villager_f   共 15 种，各有其形
 *   兵种 unit_spear / unit_blade / unit_archer / unit_crossbow / unit_cannon / unit_raw /
 *         op_leader…op_breacher / enemy_scout…enemy_mob      共 20 种
 * 旧名（militia_*、villager、npc 等）经 ModelBook.canon() 归一，不再出现两套名字。
 * 身高取自 models.json，与工程侧 ModelFactory 生成的模型同高。
 * ---------------------------------------------------------------------------
 */
import { Palette, RGB, mix } from './Palette';
import { DrawCtx, shadow } from './IsoDraw';
import { modelBook } from './ModelBook';

/** 规范模型 id（= models.json 的 items[].id）；保留旧名以便兼容既有调用 */
export type UnitKind = string;

export interface UnitArt {
    uid: string;
    /** models.json 的模型 id；旧名亦可，绘制前会归一 */
    kind: UnitKind;
    name: string;
    x: number; z: number;
    face: number;
    hpRatio: number;
    count?: number;
    side: 'ally' | 'enemy' | 'civil';
    selected?: boolean;
    attack?: number;
    mounted?: boolean;
    mark?: 'quest' | 'talk' | 'alert' | null;
    /** 行为状态，用于姿态：劳作、巡逻、警戒、逃跑、战斗 */
    behavior?: string;
}

/** 各方服色（明代北方边塞写实：明军赤褐、后金蓝黑、流民灰褐、小队现代作训服） */
function clothOf(p: Palette, id: string, side: string): { body: RGB; trim: RGB; skin: RGB; hat: RGB } {
    const q = p.p;
    const mk = (body: RGB, trim: RGB, hat?: RGB): { body: RGB; trim: RGB; skin: RGB; hat: RGB } =>
        ({ body, trim, skin: q.skin, hat: hat || trim });

    /* —— 特战小队：现代作训服 —— */
    if (id.startsWith('op_')) return mk([72, 74, 62], [46, 48, 40], [40, 42, 36]);

    /* —— 后金：蓝黑 —— */
    if (id === 'npc_jinchief') return mk([54, 62, 82], [34, 40, 56], [120, 96, 70]);        // 裘帽
    if (id.startsWith('enemy_scout') || id === 'enemy_infantry' || id === 'enemy_cavalry'
        || id === 'enemy_archer' || id === 'enemy_shield' || id === 'enemy_chief')
        return mk([58, 66, 84], [40, 44, 58], [46, 52, 66]);
    if (id === 'enemy_bandit' || id === 'enemy_deserter') return mk([96, 78, 62], [64, 52, 44], [72, 58, 46]);
    if (id === 'enemy_mob') return mk([128, 118, 104], [92, 84, 74], [104, 96, 86]);

    /* —— 明军乡勇：赤褐 —— */
    if (id === 'unit_spear' || id === 'unit_blade' || id === 'unit_raw')
        return mk(q.clothRed, [104, 56, 46], [86, 62, 48]);
    if (id === 'unit_archer' || id === 'unit_crossbow')
        return mk(mix(q.clothRed, q.cloth, 0.35), [96, 66, 54], [80, 60, 48]);
    if (id === 'unit_cannon') return mk(mix(q.clothRed, q.iron, 0.3), [82, 60, 52], [70, 66, 62]);

    /* —— 十五种人物，各有服色与首服 —— */
    switch (id) {
        case 'npc_smith': return mk([86, 74, 66], [58, 50, 44], [72, 62, 54]);              // 铁匠：皮围裙、短打
        case 'npc_healer': return mk([122, 116, 98], [88, 84, 72], [156, 150, 136]);        // 医婆：素布衣、帕头
        case 'npc_steward': return mk([96, 100, 112], [66, 70, 84], [40, 44, 52]);          // 里正：青衫、方巾
        case 'npc_drill': return mk([124, 74, 60], [88, 50, 42], [58, 46, 40]);             // 教头：扎巾、短打束袖
        case 'npc_farmer': return mk([124, 112, 92], [92, 82, 68], [164, 144, 100]);        // 农户：斗笠
        case 'npc_scholar': return mk([110, 122, 132], [78, 88, 98], [42, 46, 54]);         // 秀才：襕衫、方巾
        case 'npc_centurion': return mk([138, 78, 62], [96, 56, 46], [64, 62, 60]);         // 卫所百户：甲胄、兜鍪
        case 'npc_horsedealer': return mk([116, 96, 74], [82, 68, 54], [98, 84, 66]);       // 马商：皮袄、毡帽
        case 'npc_refugee': return mk([122, 112, 98], [88, 80, 70], [104, 96, 84]);         // 流民：灰褐
        case 'npc_peddler': return mk([104, 108, 124], [74, 78, 94], [92, 96, 110]);        // 货郎：短褐
        case 'npc_deserter': return mk([110, 92, 78], [78, 64, 56], [90, 76, 64]);          // 溃卒：破甲
        case 'npc_monk': return mk([150, 122, 88], [116, 92, 66], [142, 118, 86]);          // 游方僧：衲衣、光头
        case 'villager_f': return mk([126, 116, 104], [94, 86, 76], [70, 62, 56]);          // 村妇：荆钗布裙
        case 'villager_m': return mk([120, 108, 92], [88, 78, 66], [96, 86, 72]);           // 村夫：短褐
        default: break;
    }
    return side === 'enemy' ? mk([58, 66, 84], [40, 44, 58]) : mk(q.cloth, q.loessDark, q.loessDark);
}

/** 人物随身器物：让每个行当一眼可辨 */
function propOf(id: string): string {
    switch (id) {
        case 'npc_smith': return 'hammer';         // 铁锤
        case 'npc_healer': return 'staff_herb';    // 药杖与药囊
        case 'npc_steward': return 'ledger';       // 簿册
        case 'npc_drill': return 'cudgel';         // 教棍
        case 'npc_farmer': return 'hoe';           // 锄
        case 'npc_scholar': return 'book';         // 书卷
        case 'npc_centurion': return 'sword';      // 腰刀
        case 'npc_horsedealer': return 'rope';     // 马缰
        case 'npc_jinchief': return 'banner';      // 背旗
        case 'npc_refugee': return 'bundle';       // 包袱
        case 'npc_peddler': return 'loads';        // 货担
        case 'npc_deserter': return 'broken_spear';// 断枪
        case 'npc_monk': return 'staff';           // 锡杖
        case 'villager_m': return 'basket';        // 篓
        case 'villager_f': return 'basket';
        default: return '';
    }
}

export class UnitRenderer {
    public draw(d: DrawCtx, u: UnitArt, t: number, lod: number): void {
        const { g, proj, pal } = d;
        // 归一到 models.json 的规范 id，并按其身高绘制
        const id = modelBook.canon(u.kind);
        if (modelBook.culled(proj, u.x, u.z)) return;

        const c = proj.project(u.x, 0, u.z);
        const px = c[0];
        const py = c[1];
        const s = proj.unit;                                   // 1 米的像素
        const H = modelBook.heightOf(id, 1.7) * s;             // 人身高（像素），取自 models.json
        const detail = modelBook.lodOf(proj, u.x, u.z, id);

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

        const col = clothOf(pal, id, u.side);
        const bob = Math.sin(t * 0.006 + u.x * 3 + u.z * 5) * 0.5;
        const atk = u.attack || 0;
        const lean = atk > 0 ? Math.sin(atk * Math.PI) * 2.5 : 0;

        if (u.mounted) this._horse(d, u);

        if (lod <= 1 && detail >= 0) {
            const bodyW = H * 0.34;
            const bodyH = H * 0.46;
            const legsH = H * 0.34;
            const headR = H * 0.15;
            const baseY = py + bob;
            const robe = isRobed(id);                 // 长衫者（里正、秀才、僧、百户、头领、医婆）不露腿

            // 腿
            if (!robe) {
                g.strokeStyle = pal.css(col.trim, 0.92);
                g.lineWidth = Math.max(1.4, H * 0.09);
                g.beginPath();
                g.moveTo(px - bodyW * 0.28, baseY - legsH);
                g.lineTo(px - bodyW * 0.3, baseY);
                g.moveTo(px + bodyW * 0.28, baseY - legsH);
                g.lineTo(px + bodyW * 0.3, baseY);
                g.stroke();
            }

            // 躯干（长衫者裙摆及地）
            g.fillStyle = pal.css(col.body, 1);
            const torsoH = robe ? bodyH + legsH * 0.8 : bodyH;
            g.fillRect(px - bodyW * 0.5 + lean * 0.3, baseY - legsH - bodyH, bodyW, torsoH);
            // 束带
            g.fillStyle = pal.css(col.trim, 1);
            g.fillRect(px - bodyW * 0.5 + lean * 0.3, baseY - legsH - bodyH * 0.34, bodyW, bodyH * 0.2);
            // 甲片：百户与披甲兵种
            if (isArmoured(id)) {
                g.fillStyle = pal.css(mix(col.trim, pal.p.iron, 0.5), 1);
                for (let i = 0; i < 3; i++) {
                    g.fillRect(px - bodyW * 0.5 + lean * 0.3, baseY - legsH - bodyH + i * bodyH * 0.26, bodyW, bodyH * 0.16);
                }
            }
            // 铁匠皮围裙
            if (id === 'npc_smith') {
                g.fillStyle = pal.css([104, 82, 62], 1);
                g.fillRect(px - bodyW * 0.42 + lean * 0.3, baseY - legsH - bodyH * 0.62, bodyW * 0.84, bodyH * 0.86);
            }

            // 头
            g.fillStyle = pal.css(col.skin, 1);
            g.beginPath();
            g.arc(px + lean * 0.4, baseY - legsH - bodyH - headR * 0.9, headR, 0, Math.PI * 2);
            g.fill();

            // 首服：按行当各异
            this._headwear(g, d, id, px + lean * 0.4, baseY - legsH - bodyH - headR * 0.9, headR, col);

            // 兵器或器物：骑马者另有马上兵器
            if (u.mounted) this._mountedWeapon(g, d, id, px, baseY - legsH - bodyH * 0.5, H);
            else this._weapon(d, id, px, baseY - legsH - bodyH * 0.5, H, col);
            const prop = propOf(id);
            if (prop) this._prop(g, d, prop, px, baseY - legsH - bodyH * 0.4, H, col);
        } else {
            // 远景：色块 + 头，仍保留服色区分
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

        // 头顶标记：任务、交谈、警戒；劳作中显示动作小点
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
        } else if (u.behavior === 'work' && lod <= 1) {
            // 劳作中：手边一点起落
            const y = py - H * 0.9 + Math.sin(t * 0.012 + u.x) * s * 0.1;
            g.fillStyle = 'rgba(230,206,160,0.75)';
            g.beginPath(); g.arc(px + H * 0.3, y, Math.max(1.2, s * 0.1), 0, Math.PI * 2); g.fill();
        }
    }

    /** 首服：明代北方边塞各行当不同，远看也能分辨 */
    private _headwear(
        g: CanvasRenderingContext2D, d: DrawCtx, id: string,
        hx: number, hy: number, r: number,
        col: { body: RGB; trim: RGB; skin: RGB; hat: RGB },
    ): void {
        const pal = d.pal;
        g.fillStyle = pal.css(col.hat, 1);
        if (id === 'npc_monk') {
            // 僧：光头，仅一圈戒疤色
            g.fillStyle = pal.css(mix(col.skin, [120, 100, 88], 0.35), 1);
            g.beginPath(); g.arc(hx, hy, r, Math.PI, Math.PI * 2); g.fill();
            return;
        }
        if (id === 'npc_farmer') {
            // 斗笠：宽檐三角
            g.beginPath();
            g.moveTo(hx - r * 2.1, hy - r * 0.1);
            g.lineTo(hx, hy - r * 1.5);
            g.lineTo(hx + r * 2.1, hy - r * 0.1);
            g.closePath(); g.fill();
            return;
        }
        if (id === 'npc_jinchief') {
            // 后金裘帽：帽体 + 向上翻的檐
            g.beginPath(); g.arc(hx, hy - r * 0.1, r * 1.35, Math.PI, Math.PI * 2); g.fill();
            g.fillStyle = pal.css([150, 132, 106], 1);
            g.fillRect(hx - r * 1.5, hy - r * 0.35, r * 3, r * 0.5);
            return;
        }
        if (id === 'npc_steward' || id === 'npc_scholar') {
            // 方巾：高而方的帽
            g.fillRect(hx - r * 1.15, hy - r * 1.5, r * 2.3, r * 1.3);
            g.fillStyle = pal.css([30, 32, 38], 1);
            g.fillRect(hx - r * 1.3, hy - r * 0.3, r * 2.6, r * 0.35);
            return;
        }
        if (id === 'npc_healer' || id === 'villager_f') {
            // 帕头 / 发髻
            g.beginPath(); g.arc(hx, hy - r * 0.2, r * 1.15, Math.PI, Math.PI * 2); g.fill();
            g.fillStyle = pal.css([36, 32, 30], 1);
            g.beginPath(); g.arc(hx + r * 0.9, hy - r * 1.1, r * 0.42, 0, Math.PI * 2); g.fill();
            return;
        }
        if (isArmoured(id)) {
            // 兜鍪：圆盔带顶
            g.beginPath(); g.arc(hx, hy - r * 0.15, r * 1.12, Math.PI, Math.PI * 2); g.fill();
            g.fillStyle = pal.css([150, 140, 126], 1);
            g.fillRect(hx - r * 0.16, hy - r * 1.7, r * 0.32, r * 0.7);
            return;
        }
        if (id.startsWith('op_')) {
            // 现代头盔：护耳
            g.beginPath(); g.arc(hx, hy - r * 0.1, r * 1.14, Math.PI, Math.PI * 2); g.fill();
            g.fillRect(hx - r * 1.2, hy - r * 0.4, r * 0.34, r * 0.8);
            g.fillRect(hx + r * 0.86, hy - r * 0.4, r * 0.34, r * 0.8);
            return;
        }
        // 其余：巾帻
        g.beginPath(); g.arc(hx, hy - r * 0.15, r * 1.06, Math.PI, Math.PI * 2); g.fill();
    }

    /** 随身器物 */
    private _prop(
        g: CanvasRenderingContext2D, d: DrawCtx, prop: string,
        px: number, py: number, H: number,
        col: { body: RGB; trim: RGB; skin: RGB; hat: RGB },
    ): void {
        const pal = d.pal;
        const x = px + H * 0.3;
        const iron = pal.p.iron;
        const timber = pal.p.timber;
        g.lineCap = 'round';
        switch (prop) {
            case 'hammer':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1.2, H * 0.06);
                g.beginPath(); g.moveTo(x, py + H * 0.2); g.lineTo(x + H * 0.1, py - H * 0.22); g.stroke();
                g.fillStyle = pal.css(iron, 1);
                g.fillRect(x + H * 0.02, py - H * 0.3, H * 0.22, H * 0.12);
                break;
            case 'staff_herb':
            case 'staff':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1.1, H * 0.05);
                g.beginPath(); g.moveTo(x, py + H * 0.28); g.lineTo(x + H * 0.05, py - H * 0.5); g.stroke();
                if (prop === 'staff_herb') {
                    g.fillStyle = pal.css([110, 130, 90], 1);
                    g.beginPath(); g.arc(x - H * 0.02, py + H * 0.1, H * 0.13, 0, Math.PI * 2); g.fill();
                } else {
                    g.fillStyle = pal.css(iron, 1);
                    g.beginPath(); g.arc(x + H * 0.05, py - H * 0.52, H * 0.07, 0, Math.PI * 2); g.fill();
                }
                break;
            case 'ledger':
                // 里正：簿册 + 腰下钥匙串
                g.fillStyle = pal.css([186, 172, 142], 1);
                g.fillRect(x - H * 0.04, py - H * 0.12, H * 0.24, H * 0.2);
                g.strokeStyle = pal.css([92, 78, 62], 1); g.lineWidth = 1;
                g.strokeRect(x - H * 0.04, py - H * 0.12, H * 0.24, H * 0.2);
                g.strokeStyle = pal.css([168, 148, 96], 1); g.lineWidth = Math.max(1, H * 0.035);
                g.beginPath();
                g.moveTo(px - H * 0.24, py + H * 0.06); g.lineTo(px - H * 0.24, py + H * 0.26);
                g.stroke();
                g.fillStyle = pal.css([168, 148, 96], 1);
                g.beginPath(); g.arc(px - H * 0.24, py + H * 0.3, H * 0.05, 0, Math.PI * 2); g.fill();
                g.beginPath(); g.arc(px - H * 0.16, py + H * 0.24, H * 0.04, 0, Math.PI * 2); g.fill();
                break;
            case 'book':
                // 秀才：书卷 + 背书箱
                g.fillStyle = pal.css([186, 172, 142], 1);
                g.fillRect(x - H * 0.04, py - H * 0.12, H * 0.24, H * 0.2);
                g.strokeStyle = pal.css([92, 78, 62], 1); g.lineWidth = 1;
                g.strokeRect(x - H * 0.04, py - H * 0.12, H * 0.24, H * 0.2);
                g.fillStyle = pal.css([104, 88, 70], 1);                  // 书箱
                g.fillRect(px - H * 0.46, py - H * 0.34, H * 0.26, H * 0.4);
                g.strokeStyle = pal.css([70, 58, 46], 1); g.lineWidth = 1;
                g.strokeRect(px - H * 0.46, py - H * 0.34, H * 0.26, H * 0.4);
                g.strokeStyle = pal.css([186, 172, 142], 1); g.lineWidth = Math.max(1, H * 0.03);
                g.beginPath();
                g.moveTo(px - H * 0.42, py - H * 0.26); g.lineTo(px - H * 0.24, py - H * 0.26);
                g.moveTo(px - H * 0.42, py - H * 0.14); g.lineTo(px - H * 0.24, py - H * 0.14);
                g.stroke();
                break;
            case 'cudgel':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1.3, H * 0.07);
                g.beginPath(); g.moveTo(x, py + H * 0.16); g.lineTo(x + H * 0.16, py - H * 0.34); g.stroke();
                break;
            case 'hoe':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1.1, H * 0.05);
                g.beginPath(); g.moveTo(x, py + H * 0.26); g.lineTo(x + H * 0.06, py - H * 0.3); g.stroke();
                g.fillStyle = pal.css(iron, 1);
                g.fillRect(x + H * 0.02, py - H * 0.38, H * 0.22, H * 0.1);
                break;
            case 'sword':
                g.strokeStyle = pal.css(iron, 1); g.lineWidth = Math.max(1.2, H * 0.06);
                g.beginPath(); g.moveTo(x, py + H * 0.1); g.lineTo(x + H * 0.18, py - H * 0.36); g.stroke();
                break;
            case 'rope':
                g.strokeStyle = pal.css([150, 130, 100], 1); g.lineWidth = Math.max(1, H * 0.045);
                g.beginPath();
                g.moveTo(x, py + H * 0.1);
                g.quadraticCurveTo(x + H * 0.2, py + H * 0.26, x + H * 0.34, py + H * 0.06);
                g.stroke();
                break;
            case 'banner':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1, H * 0.05);
                g.beginPath(); g.moveTo(px - H * 0.22, py + H * 0.3); g.lineTo(px - H * 0.22, py - H * 0.6); g.stroke();
                g.fillStyle = pal.css([70, 84, 108], 1);
                g.beginPath();
                g.moveTo(px - H * 0.22, py - H * 0.6);
                g.lineTo(px - H * 0.52, py - H * 0.5);
                g.lineTo(px - H * 0.22, py - H * 0.32);
                g.closePath(); g.fill();
                break;
            case 'bundle':
                g.fillStyle = pal.css([150, 132, 104], 1);
                g.beginPath(); g.arc(x, py + H * 0.06, H * 0.16, 0, Math.PI * 2); g.fill();
                break;
            case 'loads':
                g.strokeStyle = pal.css(timber, 1); g.lineWidth = Math.max(1.1, H * 0.05);
                g.beginPath(); g.moveTo(px - H * 0.42, py - H * 0.1); g.lineTo(px + H * 0.42, py - H * 0.1); g.stroke();
                g.fillStyle = pal.css([132, 112, 88], 1);
                g.fillRect(px - H * 0.56, py - H * 0.1, H * 0.28, H * 0.24);
                g.fillRect(px + H * 0.28, py - H * 0.1, H * 0.28, H * 0.24);
                break;
            case 'broken_spear':
                g.strokeStyle = pal.css(timber, 0.9); g.lineWidth = Math.max(1.1, H * 0.05);
                g.beginPath(); g.moveTo(x, py + H * 0.2); g.lineTo(x + H * 0.14, py - H * 0.12); g.stroke();
                break;
            case 'basket':
                g.fillStyle = pal.css([154, 128, 92], 1);
                g.beginPath();
                g.ellipse(x + H * 0.06, py + H * 0.12, H * 0.17, H * 0.13, 0, 0, Math.PI * 2);
                g.fill();
                break;
            default: break;
        }
        g.lineCap = 'butt';
        void col;
    }

    private _weapon(
        d: DrawCtx, id: string, px: number, py: number, H: number,
        col: { body: RGB; trim: RGB; skin: RGB; hat: RGB },
    ): void {
        const { g, pal } = d;
        g.lineCap = 'round';
        switch (id) {
            /* 明军长枪乡勇：长枪 + 背后小旗杆，腰束布带 */
            case 'unit_spear': {
                g.strokeStyle = pal.css(pal.p.timberLight, 1);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.6); g.lineTo(px + H * 0.3, py - H * 0.7); g.stroke();
                g.fillStyle = pal.css(pal.p.iron, 1);
                g.beginPath();
                g.moveTo(px + H * 0.3, py - H * 0.85);
                g.lineTo(px + H * 0.38, py - H * 0.66);
                g.lineTo(px + H * 0.22, py - H * 0.66);
                g.closePath(); g.fill();
                // 背旗：明军认旗
                g.strokeStyle = pal.css(pal.p.timber, 1);
                g.lineWidth = Math.max(1, H * 0.04);
                g.beginPath(); g.moveTo(px - H * 0.26, py + H * 0.2); g.lineTo(px - H * 0.26, py - H * 0.62); g.stroke();
                g.fillStyle = pal.css(pal.p.banner, 1);
                g.fillRect(px - H * 0.26, py - H * 0.62, H * 0.3, H * 0.26);
                break;
            }
            /* 后金步甲：长枪 + 披肩 + 盔缨，形制与明军不同 */
            case 'enemy_infantry': {
                g.strokeStyle = pal.css(pal.p.timber, 1);
                g.lineWidth = Math.max(1.3, H * 0.055);
                g.beginPath(); g.moveTo(px + H * 0.32, py + H * 0.6); g.lineTo(px + H * 0.32, py - H * 0.72); g.stroke();
                g.fillStyle = pal.css(pal.p.iron, 1);
                g.beginPath();
                g.moveTo(px + H * 0.32, py - H * 0.88);
                g.lineTo(px + H * 0.42, py - H * 0.68);
                g.lineTo(px + H * 0.22, py - H * 0.68);
                g.closePath(); g.fill();
                // 披肩
                g.fillStyle = pal.css([46, 52, 68], 1);
                g.beginPath();
                g.moveTo(px - H * 0.34, py - H * 0.26);
                g.lineTo(px + H * 0.34, py - H * 0.26);
                g.lineTo(px + H * 0.26, py - H * 0.02);
                g.lineTo(px - H * 0.26, py - H * 0.02);
                g.closePath(); g.fill();
                // 盔缨
                g.fillStyle = pal.css([150, 62, 50], 1);
                g.fillRect(px - H * 0.04, py - H * 0.66, H * 0.08, H * 0.2);
                break;
            }
            /* 刀盾乡勇：腰刀 + 小圆盾 */
            case 'unit_blade': {
                g.strokeStyle = pal.css(pal.p.iron, 1);
                g.lineWidth = Math.max(1.6, H * 0.09);
                g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.1); g.lineTo(px + H * 0.46, py - H * 0.4); g.stroke();
                g.fillStyle = pal.css([150, 132, 100], 1);
                g.beginPath(); g.ellipse(px - H * 0.3, py + H * 0.04, H * 0.2, H * 0.28, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = pal.css(pal.p.iron, 1); g.lineWidth = Math.max(1, H * 0.04);
                g.beginPath(); g.ellipse(px - H * 0.3, py + H * 0.04, H * 0.2, H * 0.28, 0, 0, Math.PI * 2); g.stroke();
                break;
            }
            /* 马匪：短刀 + 头巾，衣不整 */
            case 'enemy_bandit': {
                g.strokeStyle = pal.css(pal.p.iron, 1);
                g.lineWidth = Math.max(1.4, H * 0.08);
                g.beginPath(); g.moveTo(px + H * 0.28, py + H * 0.06); g.lineTo(px + H * 0.42, py - H * 0.26); g.stroke();
                g.fillStyle = pal.css([132, 74, 58], 1);                  // 头巾
                g.fillRect(px - H * 0.2, py - H * 0.72, H * 0.4, H * 0.1);
                g.fillRect(px - H * 0.2, py - H * 0.68, H * 0.12, H * 0.26);
                break;
            }
            /* 溃卒乱兵：断枪 + 破甲 */
            case 'enemy_deserter': {
                g.strokeStyle = pal.css(pal.p.timber, 0.9);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.3); g.lineTo(px + H * 0.4, py - H * 0.16); g.stroke();
                g.fillStyle = pal.css([86, 76, 66], 1);                   // 残甲片
                g.fillRect(px - H * 0.18, py - H * 0.34, H * 0.36, H * 0.14);
                g.fillRect(px - H * 0.14, py - H * 0.1, H * 0.28, H * 0.1);
                break;
            }
            /* 流民乱众：木棒，无甲无盔 */
            case 'enemy_mob': {
                g.strokeStyle = pal.css([132, 108, 78], 1);
                g.lineWidth = Math.max(1.5, H * 0.08);
                g.beginPath(); g.moveTo(px + H * 0.26, py + H * 0.16); g.lineTo(px + H * 0.4, py - H * 0.34); g.stroke();
                g.fillStyle = pal.css([110, 100, 88], 1);
                g.fillRect(px - H * 0.16, py - H * 0.68, H * 0.32, H * 0.08);   // 破布裹头
                break;
            }
            /* 明军弓手：长弓 + 背箭箙 */
            case 'unit_archer': {
                g.strokeStyle = pal.css(pal.p.timber, 1);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.beginPath();
                g.arc(px + H * 0.22, py - H * 0.1, H * 0.32, -Math.PI * 0.5, Math.PI * 0.5);
                g.stroke();
                g.strokeStyle = pal.css([190, 178, 152], 0.9);
                g.lineWidth = 1;
                g.beginPath();
                g.moveTo(px + H * 0.22, py - H * 0.42);
                g.lineTo(px + H * 0.22, py + H * 0.22);
                g.stroke();
                // 箭箙在背
                g.fillStyle = pal.css([104, 82, 60], 1);
                g.fillRect(px - H * 0.34, py - H * 0.46, H * 0.16, H * 0.44);
                g.strokeStyle = pal.css([190, 178, 152], 1); g.lineWidth = Math.max(1, H * 0.03);
                g.beginPath();
                g.moveTo(px - H * 0.3, py - H * 0.46); g.lineTo(px - H * 0.28, py - H * 0.62);
                g.moveTo(px - H * 0.24, py - H * 0.46); g.lineTo(px - H * 0.2, py - H * 0.62);
                g.stroke();
                break;
            }
            /* 后金弓箭手：短梢弓 + 皮帽 */
            case 'enemy_archer': {
                g.strokeStyle = pal.css([120, 96, 70], 1);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.beginPath();
                g.arc(px + H * 0.24, py - H * 0.14, H * 0.24, -Math.PI * 0.55, Math.PI * 0.55);
                g.stroke();
                g.strokeStyle = pal.css([176, 164, 140], 0.9); g.lineWidth = 1;
                g.beginPath();
                g.moveTo(px + H * 0.24, py - H * 0.38);
                g.lineTo(px + H * 0.24, py + H * 0.1);
                g.stroke();
                g.fillStyle = pal.css([150, 132, 106], 1);               // 皮帽
                g.beginPath();
                g.moveTo(px - H * 0.22, py - H * 0.66);
                g.lineTo(px, py - H * 0.86);
                g.lineTo(px + H * 0.22, py - H * 0.66);
                g.closePath(); g.fill();
                break;
            }
            case 'unit_crossbow': {
                g.strokeStyle = pal.css(pal.p.timber, 1);
                g.lineWidth = Math.max(1.4, H * 0.06);
                g.beginPath(); g.moveTo(px + H * 0.06, py - H * 0.06); g.lineTo(px + H * 0.5, py - H * 0.06); g.stroke();
                g.beginPath(); g.moveTo(px + H * 0.42, py - H * 0.26); g.lineTo(px + H * 0.42, py + H * 0.14); g.stroke();
                break;
            }
            case 'unit_raw': {
                g.fillStyle = pal.css([168, 148, 116], 1);         // 藤牌
                g.beginPath(); g.ellipse(px - H * 0.26, py, H * 0.24, H * 0.36, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = pal.css(pal.p.timber, 1);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.4); g.lineTo(px + H * 0.34, py - H * 0.4); g.stroke();
                break;
            }
            case 'enemy_shield': {
                g.fillStyle = pal.css([96, 84, 70], 1);
                g.fillRect(px - H * 0.44, py - H * 0.42, H * 0.3, H * 0.84);
                g.strokeStyle = pal.css(pal.p.iron, 1);
                g.lineWidth = Math.max(1.2, H * 0.05);
                g.strokeRect(px - H * 0.44, py - H * 0.42, H * 0.3, H * 0.84);
                break;
            }
            case 'enemy_chief': {
                g.strokeStyle = pal.css(pal.p.iron, 1);
                g.lineWidth = Math.max(2, H * 0.11);
                g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.2); g.lineTo(px + H * 0.42, py - H * 0.6); g.stroke();
                g.fillStyle = pal.css([150, 62, 50], 1);                      // 盔缨
                g.fillRect(px - H * 0.06, py - H * 0.86, H * 0.12, H * 0.22);
                g.fillStyle = pal.css([40, 46, 62], 1);                      // 披风
                g.beginPath();
                g.moveTo(px - H * 0.3, py - H * 0.34);
                g.lineTo(px - H * 0.48, py + H * 0.28);
                g.lineTo(px - H * 0.18, py + H * 0.3);
                g.closePath(); g.fill();
                break;
            }
            /* 陈峥：短步枪 + 图囊 + 电台天线 */
            case 'op_leader': {
                g.fillStyle = pal.css([42, 44, 40], 1);
                g.fillRect(px + H * 0.2, py - H * 0.12, H * 0.5, H * 0.1);
                g.fillRect(px + H * 0.62, py - H * 0.16, H * 0.14, H * 0.18);
                g.fillStyle = pal.css([92, 96, 78], 1);                   // 图囊
                g.fillRect(px - H * 0.34, py - H * 0.22, H * 0.22, H * 0.24);
                g.strokeStyle = pal.css([34, 36, 32], 1);                // 电台天线
                g.lineWidth = Math.max(1, H * 0.03);
                g.beginPath(); g.moveTo(px - H * 0.24, py - H * 0.22); g.lineTo(px - H * 0.24, py - H * 0.78); g.stroke();
                break;
            }
            /* 陆见微：长枪管瞄准镜 + 两脚架 + 背囊 */
            case 'op_sniper': {
                g.fillStyle = pal.css([38, 40, 36], 1);
                g.fillRect(px + H * 0.14, py - H * 0.16, H * 0.74, H * 0.09);   // 长枪管
                g.fillRect(px + H * 0.3, py - H * 0.3, H * 0.26, H * 0.1);      // 瞄准镜
                g.fillRect(px - H * 0.1, py - H * 0.12, H * 0.24, H * 0.16);    // 枪托
                g.strokeStyle = pal.css([38, 40, 36], 1);                     // 两脚架
                g.lineWidth = Math.max(1, H * 0.035);
                g.beginPath();
                g.moveTo(px + H * 0.56, py - H * 0.1); g.lineTo(px + H * 0.48, py + H * 0.24);
                g.moveTo(px + H * 0.56, py - H * 0.1); g.lineTo(px + H * 0.66, py + H * 0.24);
                g.stroke();
                g.fillStyle = pal.css([74, 78, 66], 1);                       // 背囊
                g.fillRect(px - H * 0.42, py - H * 0.36, H * 0.24, H * 0.44);
                break;
            }
            /* 铁头：机枪，弹链垂下 */
            case 'op_gunner': {
                g.fillStyle = pal.css([46, 46, 44], 1);
                g.fillRect(px + H * 0.12, py - H * 0.18, H * 0.66, H * 0.13);
                g.fillStyle = pal.css([150, 130, 84], 1);                       // 弹链
                for (let i = 0; i < 4; i++) g.fillRect(px + H * 0.24 + i * H * 0.07, py - H * 0.04 + i * H * 0.05, H * 0.05, H * 0.12);
                break;
            }
            /* 赵凿：霰弹枪 + 破门锤 */
            case 'op_breacher': {
                g.fillStyle = pal.css([44, 44, 40], 1);
                g.fillRect(px + H * 0.18, py - H * 0.14, H * 0.44, H * 0.13);
                g.strokeStyle = pal.css([96, 92, 86], 1);                     // 破门锤
                g.lineWidth = Math.max(1.4, H * 0.07);
                g.beginPath(); g.moveTo(px - H * 0.3, py + H * 0.2); g.lineTo(px - H * 0.3, py - H * 0.3); g.stroke();
                g.fillStyle = pal.css([80, 78, 74], 1);
                g.fillRect(px - H * 0.42, py - H * 0.4, H * 0.24, H * 0.14);
                g.fillStyle = pal.css([56, 58, 54], 1);                       // 臂盾
                g.fillRect(px - H * 0.5, py - H * 0.12, H * 0.14, H * 0.4);
                g.strokeStyle = pal.css([120, 122, 116], 1); g.lineWidth = Math.max(1, H * 0.03);
                g.strokeRect(px - H * 0.5, py - H * 0.12, H * 0.14, H * 0.4);
                break;
            }
            case 'op_medic': {
                g.fillStyle = pal.css([190, 178, 152], 1);
                g.fillRect(px + H * 0.2, py - H * 0.2, H * 0.24, H * 0.3);
                g.fillStyle = pal.css([150, 60, 50], 1);
                g.fillRect(px + H * 0.26, py - H * 0.14, H * 0.12, H * 0.18);
                break;
            }
            case 'unit_cannon': {
                g.fillStyle = pal.css([72, 66, 62], 1);            // 土炮
                g.fillRect(px + H * 0.1, py - H * 0.1, H * 0.7, H * 0.22);
                g.fillStyle = pal.css(pal.p.timber, 1);
                g.fillRect(px + H * 0.16, py + H * 0.12, H * 0.16, H * 0.22);
                g.fillRect(px + H * 0.6, py + H * 0.12, H * 0.16, H * 0.22);
                break;
            }
            default: break;
        }
        g.lineCap = 'butt';
        void col;
    }

    /** 马上兵种的兵器：斥候执短弓，马甲执长枪，头领执大刀 */
    private _mountedWeapon(
        g: CanvasRenderingContext2D, d: DrawCtx, id: string,
        px: number, py: number, H: number,
    ): void {
        const pal = d.pal;
        g.lineCap = 'round';
        if (id === 'enemy_scout') {
            g.strokeStyle = pal.css([124, 100, 72], 1);
            g.lineWidth = Math.max(1.2, H * 0.05);
            g.beginPath(); g.arc(px + H * 0.26, py - H * 0.2, H * 0.22, -Math.PI * 0.55, Math.PI * 0.55); g.stroke();
            g.strokeStyle = pal.css([178, 166, 142], 0.9); g.lineWidth = 1;
            g.beginPath(); g.moveTo(px + H * 0.26, py - H * 0.42); g.lineTo(px + H * 0.26, py + H * 0.02); g.stroke();
        } else if (id === 'enemy_cavalry') {
            g.strokeStyle = pal.css(pal.p.timber, 1);
            g.lineWidth = Math.max(1.3, H * 0.055);
            g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.4); g.lineTo(px + H * 0.44, py - H * 0.8); g.stroke();
            g.fillStyle = pal.css(pal.p.iron, 1);
            g.beginPath();
            g.moveTo(px + H * 0.46, py - H * 0.94);
            g.lineTo(px + H * 0.56, py - H * 0.74);
            g.lineTo(px + H * 0.36, py - H * 0.72);
            g.closePath(); g.fill();
            g.fillStyle = pal.css([48, 54, 70], 1);                     // 披背
            g.fillRect(px - H * 0.34, py - H * 0.42, H * 0.24, H * 0.5);
        } else {
            g.strokeStyle = pal.css(pal.p.iron, 1);
            g.lineWidth = Math.max(2, H * 0.1);
            g.beginPath(); g.moveTo(px + H * 0.3, py + H * 0.1); g.lineTo(px + H * 0.5, py - H * 0.6); g.stroke();
        }
        g.lineCap = 'butt';
    }

    private _horse(d: DrawCtx, u: UnitArt): void {
        const { g, proj, pal } = d;
        const c = proj.project(u.x, 0, u.z);
        const s = proj.unit;
        const H = s * 1.1;
        g.save();
        g.translate(c[0], c[1]);
        const body = pal.css(u.side === 'enemy' ? [64, 58, 54] : [104, 86, 68], 1);
        g.fillStyle = body;
        g.beginPath(); g.ellipse(0, -H * 0.7, H * 0.62, H * 0.34, 0, 0, Math.PI * 2); g.fill();
        g.fillRect(H * 0.34, -H * 1.16, H * 0.26, H * 0.5);       // 颈
        g.beginPath(); g.ellipse(H * 0.6, -H * 1.2, H * 0.24, H * 0.16, 0, 0, Math.PI * 2); g.fill();  // 头
        g.strokeStyle = body;
        g.lineWidth = Math.max(1.2, H * 0.1);
        g.beginPath();
        g.moveTo(-H * 0.4, -H * 0.5); g.lineTo(-H * 0.44, 0);
        g.moveTo(H * 0.3, -H * 0.5); g.lineTo(H * 0.34, 0);
        g.stroke();
        g.restore();
    }
}

/** 着长衫的行当：里正、秀才、僧、百户、后金头领、医婆、村妇——裙摆及地，不露腿 */
function isRobed(id: string): boolean {
    return id === 'npc_steward' || id === 'npc_scholar' || id === 'npc_monk'
        || id === 'npc_centurion' || id === 'npc_jinchief' || id === 'npc_healer'
        || id === 'villager_f' || id === 'npc_refugee' || id === 'npc_peddler';
}

/** 披甲者 */
function isArmoured(id: string): boolean {
    return id === 'npc_centurion' || id === 'enemy_infantry' || id === 'enemy_shield'
        || id === 'enemy_chief' || id === 'enemy_cavalry' || id === 'npc_deserter'
        || id === 'enemy_deserter' || id === 'unit_spear' || id === 'unit_blade';
}
