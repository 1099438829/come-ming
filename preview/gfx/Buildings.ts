/**
 * preview/gfx/Buildings.ts
 * ---------------------------------------------------------------------------
 * 明代北方边塞建筑的等距程序化绘制。
 * 每种建筑按 buildings.json 的 model id 分派，形制参照：
 *   夯土寨墙（版筑收分、垛口）、敌台哨楼（木构、瞭望顶）、粮仓（圆囤）、
 *   灰瓦民居（硬山顶、土坯墙）、聚义堂（硬山加前廊）、校场（旗杆、箭靶）、
 *   水井（井台辘轳）、篱笆、壕沟、拒马、陷坑。
 * ---------------------------------------------------------------------------
 */
import { Palette, RGB, mix } from './Palette';
import { DrawCtx, box, gableRoof, hipRoof, cylinder, shadow, groundRect, groundOutline, line, poly } from './IsoDraw';

export interface BuildingArt {
    id: string;
    x: number; z: number;
    w: number; d: number; h: number;
    /** 0~1，营造中 */
    progress: number;
    hpRatio: number;
    built: boolean;
    selected?: boolean;
}

export class BuildingRenderer {
    /** 单栋建筑绘制（返回是否画了炊烟等动效由外部处理） */
    public draw(d: DrawCtx, b: BuildingArt, t: number): void {
        const pal = d.pal;
        const p = pal.p;
        const prog = b.built ? 1 : Math.max(0.08, b.progress);

        // 地基与阴影
        shadow(d, b.x, b.z, Math.max(b.w, b.d) * 0.62, Math.max(b.w, b.d) * 0.62, 0.32);

        if (!b.built) {
            // 营造中：地基 + 脚手架 + 半透明轮廓
            groundRect(d, b.x, b.z, b.w, b.d, mix(p.loess, p.loessDark, 0.5), 1);
            groundOutline(d, b.x, b.z, b.w, b.d, 'rgba(210,170,96,0.85)', 1.4);
            this._scaffold(d, b, prog);
            const baseH = b.h * prog;
            if (baseH > 0.15) box(d, b.x, b.z, b.w * 0.86, b.d * 0.86, baseH, mix(p.loess, p.ash, 0.25), 0);
            this._progressBar(d, b, prog);
            return;
        }

        switch (b.id) {
            case 'chief_hut': this._chiefHut(d, b); break;
            case 'house': this._house(d, b); break;
            case 'hovels': this._hovels(d, b); break;
            case 'refuge_camp': this._refugeCamp(d, b); break;
            case 'clinic': this._clinic(d, b); break;
            case 'smithy': this._smithy(d, b, t); break;
            case 'workshop': this._workshop(d, b); break;
            case 'granary': this._granary(d, b); break;
            case 'well': this._well(d, b); break;
            case 'farm': break; // 农田由 Terrain.drawField 绘制
            case 'drill_ground': this._drillGround(d, b, t); break;
            case 'lumber_camp': this._lumberCamp(d, b); break;
            case 'iron_mine': this._ironMine(d, b); break;
            case 'kiln': this._kiln(d, b, t); break;
            case 'market': this._market(d, b, t); break;
            case 'gate': this._gate(d, b); break;
            case 'watchtower': this._watchtower(d, b); break;
            case 'palisade': this._palisade(d, b); break;
            case 'earth_wall': this._earthWall(d, b); break;
            case 'stone_fort': this._stoneFort(d, b); break;
            case 'ditch': this._ditch(d, b); break;
            case 'cheval': this._cheval(d, b); break;
            case 'trap_pit': this._trapPit(d, b); break;
            default: this._house(d, b); break;
        }

        // 受损：裂缝与焦黑
        if (b.hpRatio < 0.75) this._damage(d, b);
        if (b.selected) groundOutline(d, b.x, b.z, b.w + 0.5, b.d + 0.5, 'rgba(240,206,128,0.95)', 2);
    }

    /* ------------------------------------------------------------ 单体建筑 */

    /** 聚义堂：高台基、土坯墙、硬山顶、前廊立柱、门前双旗 */
    private _chiefHut(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w + 0.8, b.d + 0.8, mix(p.loess, p.stone, 0.3), 1);
        box(d, b.x, b.z, b.w * 0.96, b.d * 0.96, 0.4, mix(p.loess, p.stone, 0.35), 0);            // 台基
        const wallH = b.h * 0.62;
        box(d, b.x, b.z, b.w * 0.84, b.d * 0.84, wallH, p.loess, 0.4);                            // 夯土墙
        // 门窗
        const dz = b.d * 0.43;
        box(d, b.x, b.z + dz, b.w * 0.2, 0.12, wallH * 0.72, p.timber, 0.4);
        box(d, b.x - b.w * 0.28, b.z + dz, b.w * 0.12, 0.1, wallH * 0.4, mix(p.ash, p.timber, 0.3), 0.4 + wallH * 0.3);
        box(d, b.x + b.w * 0.28, b.z + dz, b.w * 0.12, 0.1, wallH * 0.4, mix(p.ash, p.timber, 0.3), 0.4 + wallH * 0.3);
        // 前廊柱
        for (const sx of [-0.34, 0.34]) {
            box(d, b.x + b.w * sx, b.z + b.d * 0.56, 0.22, 0.22, wallH * 0.92, p.timber, 0);
        }
        box(d, b.x, b.z + b.d * 0.52, b.w * 0.8, b.d * 0.18, 0.16, p.timberLight, 0.4 + wallH * 0.9);
        // 屋顶
        gableRoof(d, b.x, b.z, b.w * 0.92, b.d * 0.92, 0.4 + wallH, b.h * 0.42, p.tile);
        // 门前双旗
        this._flag(d, b.x - b.w * 0.46, b.z + b.d * 0.62, 3.4, p.banner, 0);
        this._flag(d, b.x + b.w * 0.46, b.z + b.d * 0.62, 3.4, p.banner, 0);
    }

    /** 灰瓦民居：土坯墙 + 硬山灰瓦顶 + 小窗 */
    private _house(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const wallH = b.h * 0.66;
        box(d, b.x, b.z, b.w * 0.9, b.d * 0.9, wallH, mix(p.loess, p.loessLight, 0.3), 0);
        box(d, b.x + b.w * 0.18, b.z + b.d * 0.46, b.w * 0.16, 0.1, wallH * 0.66, p.timber, 0);        // 门
        box(d, b.x - b.w * 0.22, b.z + b.d * 0.46, b.w * 0.16, 0.08, wallH * 0.34, mix(p.ash, p.timber, 0.2), wallH * 0.42);
        gableRoof(d, b.x, b.z, b.w * 0.98, b.d * 0.98, wallH, b.h * 0.4, p.tile);
        // 院墙一角
        box(d, b.x - b.w * 0.5, b.z, 0.16, b.d * 0.9, wallH * 0.5, p.loessDark, 0);
    }

    /** 流民棚：低矮草棚，歪斜 */
    private _hovels(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const n = 2;
        for (let i = 0; i < n; i++) {
            const ox = (i - 0.5) * b.w * 0.5;
            const wallH = b.h * 0.5;
            box(d, b.x + ox, b.z, b.w * 0.42, b.d * 0.8, wallH, mix(p.loess, p.thatch, 0.35), 0);
            gableRoof(d, b.x + ox, b.z, b.w * 0.46, b.d * 0.86, wallH, b.h * 0.32, p.thatch);
        }
    }

    /** 招流所：大棚 + 围栏 */
    private _refugeCamp(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.loess, p.thatch, 0.2), 1);
        const wallH = b.h * 0.56;
        box(d, b.x, b.z, b.w * 0.7, b.d * 0.7, wallH, mix(p.loess, p.thatch, 0.3), 0);
        gableRoof(d, b.x, b.z, b.w * 0.86, b.d * 0.86, wallH, b.h * 0.4, p.thatch);
        for (let i = -1; i <= 1; i++) {
            box(d, b.x + i * b.w * 0.4, b.z + b.d * 0.5, 0.14, 0.14, 1.0, p.timber, 0);
        }
    }

    /** 医馆：民居加晾药架与布幡 */
    private _clinic(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        this._house(d, b);
        // 布幡
        const px = b.x + b.w * 0.54;
        const pz = b.z + b.d * 0.42;
        box(d, px, pz, 0.12, 0.12, b.h * 1.05, p.timber, 0);
        const a = d.proj.project(px, b.h * 1.02, pz);
        const bb = d.proj.project(px + 0.7, b.h * 1.02, pz);
        const c = d.proj.project(px + 0.7, b.h * 0.5, pz);
        const e = d.proj.project(px, b.h * 0.5, pz);
        poly(d.g, [[a[0], a[1]], [bb[0], bb[1]], [c[0], c[1]], [e[0], e[1]]], d.pal.css(p.clothBlue, 1));
    }

    /** 铁匠铺：棚 + 炉火（火光在 Effects 中补） */
    private _smithy(d: DrawCtx, b: BuildingArt, t: number): void {
        const p = d.pal.p;
        const wallH = b.h * 0.5;
        box(d, b.x - b.w * 0.12, b.z, b.w * 0.62, b.d * 0.86, wallH, mix(p.loess, p.ash, 0.3), 0);
        gableRoof(d, b.x - b.w * 0.12, b.z, b.w * 0.74, b.d * 0.96, wallH, b.h * 0.32, mix(p.tile, p.ash, 0.3));
        // 炉膛
        const fx = b.x + b.w * 0.32;
        const fz = b.z + b.d * 0.12;
        box(d, fx, fz, b.w * 0.3, b.d * 0.34, b.h * 0.42, mix(p.stone, p.ash, 0.4), 0);
        const glow = 0.65 + 0.35 * Math.sin(t * 0.006);
        const gp = d.proj.project(fx, b.h * 0.42, fz);
        const u = d.proj.unit;
        const grd = d.g.createRadialGradient(gp[0], gp[1], 0, gp[0], gp[1], u * 1.1);
        grd.addColorStop(0, `rgba(255,168,72,${0.5 * glow})`);
        grd.addColorStop(1, 'rgba(255,120,40,0)');
        d.g.fillStyle = grd;
        d.g.beginPath(); d.g.arc(gp[0], gp[1], u * 1.1, 0, Math.PI * 2); d.g.fill();
        // 风箱
        box(d, fx - b.w * 0.3, fz + b.d * 0.26, b.w * 0.2, b.d * 0.3, b.h * 0.26, p.timber, 0);
    }

    /** 军械作坊：作坊 + 架上兵器 */
    private _workshop(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const wallH = b.h * 0.56;
        box(d, b.x, b.z, b.w * 0.86, b.d * 0.86, wallH, mix(p.loess, p.stone, 0.25), 0);
        gableRoof(d, b.x, b.z, b.w * 0.96, b.d * 0.96, wallH, b.h * 0.38, p.tile);
        // 兵器架
        const rz = b.z + b.d * 0.52;
        box(d, b.x, rz, b.w * 0.6, 0.16, b.h * 0.5, p.timber, 0);
        for (let i = -2; i <= 2; i++) {
            line(d, b.x + i * b.w * 0.13, 0.1, rz, b.x + i * b.w * 0.13, b.h * 0.72, rz, d.pal.css(p.iron, 1), Math.max(1, d.proj.unit * 0.06));
        }
    }

    /** 粮仓：圆囤（夯土台 + 圆身 + 锥形草顶） */
    private _granary(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.loess, p.stone, 0.2), 1);
        const r = Math.min(b.w, b.d) * 0.36;
        cylinder(d, b.x - b.w * 0.18, b.z, r, b.h * 0.66, mix(p.loess, p.loessLight, 0.35), 0, p.loessLight);
        this._coneRoof(d, b.x - b.w * 0.18, b.z, r * 1.12, b.h * 0.66, b.h * 0.34, p.thatch);
        cylinder(d, b.x + b.w * 0.24, b.z - b.d * 0.1, r * 0.72, b.h * 0.5, mix(p.loess, p.loessLight, 0.3), 0, p.loessLight);
        this._coneRoof(d, b.x + b.w * 0.24, b.z - b.d * 0.1, r * 0.82, b.h * 0.5, b.h * 0.28, p.thatch);
        // 防鼠台
        cylinder(d, b.x - b.w * 0.18, b.z, r * 1.05, 0.24, mix(p.stone, p.loess, 0.4), 0);
    }

    private _coneRoof(d: DrawCtx, x: number, z: number, r: number, y0: number, rise: number, color: RGB): void {
        const { g, proj, pal } = d;
        const apex = proj.project(x, y0 + rise, z);
        const seg = 12;
        for (let i = 0; i < seg; i++) {
            const a0 = (i / seg) * Math.PI * 2;
            const a1 = ((i + 1) / seg) * Math.PI * 2;
            const nx = Math.cos((a0 + a1) * 0.5);
            const nz = Math.sin((a0 + a1) * 0.5);
            const yaw = proj.cam.yaw;
            if (nx * Math.sin(yaw) + nz * Math.cos(yaw) < -0.1) continue;
            const p0 = proj.project(x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r);
            const p1 = proj.project(x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r);
            const lit = 0.5 + 0.36 * Math.max(0, nx * 0.7 + nz * -0.7);
            poly(g, [[p0[0], p0[1]], [p1[0], p1[1]], [apex[0], apex[1]]], pal.css(color, lit));
        }
    }

    /** 水井：石井台、辘轳 */
    private _well(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const r = Math.min(b.w, b.d) * 0.34;
        cylinder(d, b.x, b.z, r, b.h * 0.62, mix(p.stone, p.loess, 0.35), 0, mix(p.ash, [30, 34, 40], 0.5));
        // 辘轳架
        box(d, b.x - r * 1.2, b.z, 0.16, 0.16, b.h * 1.1, p.timber, 0);
        box(d, b.x + r * 1.2, b.z, 0.16, 0.16, b.h * 1.1, p.timber, 0);
        line(d, b.x - r * 1.2, b.h * 1.05, b.z, b.x + r * 1.2, b.h * 1.05, b.z, d.pal.css(p.timberLight, 1), Math.max(1.4, d.proj.unit * 0.14));
        // 井绳与桶
        line(d, b.x, b.h * 1.02, b.z, b.x, b.h * 0.5, b.z, d.pal.css(p.thatch, 1), Math.max(1, d.proj.unit * 0.05));
        box(d, b.x, b.z, r * 0.6, r * 0.6, 0.34, p.timberLight, b.h * 0.3);
    }

    /** 校场：平整场地 + 旗杆 + 箭靶 + 兵器架 */
    private _drillGround(d: DrawCtx, b: BuildingArt, t: number): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.loess, p.loessLight, 0.25), 1);
        groundOutline(d, b.x, b.z, b.w * 0.94, b.d * 0.94, d.pal.css(p.loessDark, 1), 1.2);
        // 中军旗
        this._flag(d, b.x, b.z - b.d * 0.34, 4.6, p.banner, t);
        // 箭靶三个
        for (let i = -1; i <= 1; i++) {
            const tx = b.x + i * b.w * 0.26;
            const tz = b.z - b.d * 0.36;
            box(d, tx, tz, 0.14, 0.14, 1.3, p.timber, 0);
            const c = d.proj.project(tx, 1.3, tz);
            const u = d.proj.unit;
            d.g.fillStyle = d.pal.css(p.thatch, 1);
            d.g.beginPath(); d.g.arc(c[0], c[1], u * 0.34, 0, Math.PI * 2); d.g.fill();
            d.g.fillStyle = d.pal.css(p.clothRed, 1);
            d.g.beginPath(); d.g.arc(c[0], c[1], u * 0.16, 0, Math.PI * 2); d.g.fill();
        }
        // 兵器架
        box(d, b.x - b.w * 0.42, b.z + b.d * 0.3, 0.16, b.d * 0.36, 1.1, p.timber, 0);
        box(d, b.x + b.w * 0.42, b.z + b.d * 0.3, 0.16, b.d * 0.36, 1.1, p.timber, 0);
    }

    /** 木坊：原木堆 + 棚 */
    private _lumberCamp(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const wallH = b.h * 0.5;
        box(d, b.x - b.w * 0.2, b.z - b.d * 0.16, b.w * 0.5, b.d * 0.5, wallH, mix(p.loess, p.timber, 0.3), 0);
        gableRoof(d, b.x - b.w * 0.2, b.z - b.d * 0.16, b.w * 0.58, b.d * 0.58, wallH, b.h * 0.3, p.thatch);
        for (let i = 0; i < 3; i++) {
            cylinder(d, b.x + b.w * 0.26, b.z - b.d * 0.1 + i * 0.5, 0.26, b.w * 0.5, p.timber, 0, p.timberLight);
        }
        // 锯木架
        box(d, b.x + b.w * 0.1, b.z + b.d * 0.3, b.w * 0.4, 0.2, 0.7, p.timberLight, 0);
    }

    /** 铁冶坊：矿坑 + 炉 */
    private _ironMine(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x + b.w * 0.2, b.z + b.d * 0.16, b.w * 0.5, b.d * 0.6, mix(p.ash, p.loessDark, 0.5), 1);
        groundOutline(d, b.x + b.w * 0.2, b.z + b.d * 0.16, b.w * 0.5, b.d * 0.6, d.pal.css(p.loessDark, 1), 1);
        // 坑口支架
        box(d, b.x + b.w * 0.06, b.z + b.d * 0.16, 0.16, 0.16, 1.5, p.timber, 0);
        box(d, b.x + b.w * 0.36, b.z + b.d * 0.16, 0.16, 0.16, 1.5, p.timber, 0);
        box(d, b.x + b.w * 0.21, b.z + b.d * 0.16, b.w * 0.42, 0.16, 0.18, p.timberLight, 1.4);
        // 冶炉
        cylinder(d, b.x - b.w * 0.22, b.z - b.d * 0.1, Math.min(b.w, b.d) * 0.2, b.h * 0.8, mix(p.stone, p.ash, 0.35), 0, p.ash);
        this._coneRoof(d, b.x - b.w * 0.22, b.z - b.d * 0.1, Math.min(b.w, b.d) * 0.22, b.h * 0.8, b.h * 0.2, p.ash);
    }

    /** 土炮窑：馒头窑 */
    private _kiln(d: DrawCtx, b: BuildingArt, t: number): void {
        const p = d.pal.p;
        const r = Math.min(b.w, b.d) * 0.34;
        cylinder(d, b.x, b.z, r, b.h * 0.5, mix(p.loess, p.stone, 0.4), 0, mix(p.stone, p.ash, 0.3));
        this._coneRoof(d, b.x, b.z, r * 1.06, b.h * 0.5, b.h * 0.42, mix(p.stone, p.ash, 0.25));
        // 窑口火光
        const fp = d.proj.project(b.x, b.h * 0.2, b.z + r);
        const u = d.proj.unit;
        const glow = 0.6 + 0.4 * Math.sin(t * 0.004 + 1.3);
        const grd = d.g.createRadialGradient(fp[0], fp[1], 0, fp[0], fp[1], u * 0.9);
        grd.addColorStop(0, `rgba(255,150,60,${0.55 * glow})`);
        grd.addColorStop(1, 'rgba(255,110,30,0)');
        d.g.fillStyle = grd;
        d.g.beginPath(); d.g.arc(fp[0], fp[1], u * 0.9, 0, Math.PI * 2); d.g.fill();
        // 炮管成品
        for (let i = 0; i < 2; i++) {
            line(d, b.x + b.w * 0.42, 0.3, b.z - b.d * 0.2 + i * 0.6, b.x + b.w * 0.42, 1.6, b.z - b.d * 0.2 + i * 0.6,
                d.pal.css(p.iron, 1), Math.max(2, u * 0.2));
        }
    }

    /** 马市货栈：棚 + 货堆 + 拴马桩 */
    private _market(d: DrawCtx, b: BuildingArt, t: number): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.loess, p.loessLight, 0.2), 1);
        const wallH = b.h * 0.46;
        box(d, b.x - b.w * 0.1, b.z - b.d * 0.16, b.w * 0.6, b.d * 0.5, wallH, mix(p.loess, p.cloth, 0.2), 0);
        gableRoof(d, b.x - b.w * 0.1, b.z - b.d * 0.16, b.w * 0.7, b.d * 0.6, wallH, b.h * 0.3, p.clothBlue);
        // 货架
        box(d, b.x + b.w * 0.3, b.z + b.d * 0.2, b.w * 0.3, b.d * 0.4, 0.8, p.timber, 0);
        for (let i = 0; i < 3; i++) {
            box(d, b.x + b.w * 0.3 - 0.4 + i * 0.4, b.z + b.d * 0.2, 0.32, 0.4, 0.42, i === 1 ? p.clothRed : p.thatch, 0.8);
        }
        // 拴马桩
        box(d, b.x - b.w * 0.4, b.z + b.d * 0.36, 0.16, 0.16, 1.0, p.timber, 0);
        void t;
    }

    /** 寨门：门洞 + 门楼 + 旗 */
    private _gate(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const hw = b.w * 0.5;
        const pierW = b.w * 0.26;
        // 两侧门墩
        box(d, b.x - hw + pierW * 0.5, b.z, pierW, b.d, b.h * 0.72, mix(p.loess, p.stone, 0.3), 0);
        box(d, b.x + hw - pierW * 0.5, b.z, pierW, b.d, b.h * 0.72, mix(p.loess, p.stone, 0.3), 0);
        // 门楣
        box(d, b.x, b.z, b.w * 0.5, b.d * 0.9, b.h * 0.2, p.timber, b.h * 0.7);
        // 门楼
        box(d, b.x, b.z, b.w * 0.72, b.d * 1.05, b.h * 0.3, p.loess, b.h * 0.9);
        hipRoof(d, b.x, b.z, b.w * 0.9, b.d * 1.3, b.h * 1.2, b.h * 0.34, p.tile);
        // 门扇（半开）
        box(d, b.x - b.w * 0.2, b.z + b.d * 0.28, b.w * 0.2, 0.14, b.h * 0.66, mix(p.timber, p.ash, 0.2), 0);
        box(d, b.x + b.w * 0.2, b.z + b.d * 0.28, b.w * 0.2, 0.14, b.h * 0.66, mix(p.timber, p.ash, 0.2), 0);
        // 门额
        const c = d.proj.project(b.x, b.h * 0.82, b.z + b.d * 0.5);
        d.g.fillStyle = d.pal.css(p.banner, 1);
        const u = d.proj.unit;
        d.g.fillRect(c[0] - u * 0.5, c[1] - u * 0.18, u * 1.0, u * 0.36);
    }

    /** 敌台哨楼：夯土台 + 木构楼 + 瞭望顶 + 旗 */
    private _watchtower(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const baseH = b.h * 0.52;
        box(d, b.x, b.z, b.w * 0.9, b.d * 0.9, baseH, mix(p.loess, p.stone, 0.25), 0);
        // 收分
        box(d, b.x, b.z, b.w * 0.78, b.d * 0.78, b.h * 0.16, mix(p.loess, p.stone, 0.2), baseH);
        // 木构楼身
        const upY = baseH + b.h * 0.16;
        const upH = b.h * 0.26;
        for (const sx of [-0.34, 0.34]) {
            for (const sz of [-0.34, 0.34]) {
                box(d, b.x + b.w * sx, b.z + b.d * sz, 0.16, 0.16, upH, p.timber, upY);
            }
        }
        box(d, b.x, b.z, b.w * 0.8, b.d * 0.8, 0.14, p.timberLight, upY + upH * 0.5);
        // 围栏
        box(d, b.x, b.z - b.d * 0.36, b.w * 0.78, 0.1, upH * 0.4, p.timber, upY + upH * 0.6);
        box(d, b.x, b.z + b.d * 0.36, b.w * 0.78, 0.1, upH * 0.4, p.timber, upY + upH * 0.6);
        // 瞭望顶
        hipRoof(d, b.x, b.z, b.w * 1.0, b.d * 1.0, upY + upH, b.h * 0.24, p.tileDark);
        this._flag(d, b.x, b.z, b.h * 1.42, p.banner, 0);
    }

    /** 篱笆：木桩 + 横木 */
    private _palisade(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const n = Math.max(4, Math.round(b.w / 0.55));
        const along = b.w >= b.d;
        for (let i = 0; i < n; i++) {
            const t = n === 1 ? 0 : i / (n - 1);
            const px = along ? b.x - b.w * 0.5 + t * b.w : b.x;
            const pz = along ? b.z : b.z - b.d * 0.5 + t * b.d;
            const hh = b.h * (0.82 + 0.18 * ((i * 37) % 5) / 5);
            box(d, px, pz, 0.24, 0.24, hh, i % 2 ? p.timber : p.timberLight, 0);
        }
        box(d, b.x, b.z, along ? b.w : 0.2, along ? 0.2 : b.d, 0.16, p.timberLight, b.h * 0.6);
    }

    /** 夯土墙：版筑层理 + 垛口 */
    private _earthWall(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const along = b.w >= b.d;
        const len = along ? b.w : b.d;
        const thick = along ? b.d : b.w;
        // 墙身（收分：下宽上窄两层）
        box(d, b.x, b.z, b.w, b.d, b.h * 0.6, p.loessDark, 0);
        box(d, b.x, b.z, along ? b.w : b.w * 0.78, along ? b.d * 0.78 : b.d, b.h * 0.4, p.loess, b.h * 0.6);
        // 版筑层理
        const layers = 4;
        for (let i = 1; i < layers; i++) {
            const y = (b.h * 0.6) * (i / layers);
            line(d,
                along ? b.x - len * 0.5 : b.x + thick * 0.5, y, along ? b.z + thick * 0.5 : b.z - len * 0.5,
                along ? b.x + len * 0.5 : b.x + thick * 0.5, y, along ? b.z + thick * 0.5 : b.z + len * 0.5,
                d.pal.css(p.loessDark, 0.86), 1);
        }
        // 垛口
        const n = Math.max(3, Math.round(len / 1.5));
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const px = along ? b.x - len * 0.5 + t * len : b.x;
            const pz = along ? b.z : b.z - len * 0.5 + t * len;
            box(d, px, pz, along ? len / n * 0.5 : thick * 0.9, along ? thick * 0.9 : len / n * 0.5,
                b.h * 0.16, p.loess, b.h);
        }
    }

    /** 石堡：石砌墙 + 垛口 + 角台 */
    private _stoneFort(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const along = b.w >= b.d;
        const len = along ? b.w : b.d;
        box(d, b.x, b.z, b.w, b.d, b.h * 0.86, p.stone, 0);
        // 石缝
        const rows = 3;
        for (let i = 1; i < rows; i++) {
            const y = b.h * 0.86 * (i / rows);
            line(d,
                along ? b.x - len * 0.5 : b.x + (along ? b.d : b.w) * 0.5, y, along ? b.z + (along ? b.d : b.w) * 0.5 : b.z - len * 0.5,
                along ? b.x + len * 0.5 : b.x + (along ? b.d : b.w) * 0.5, y, along ? b.z + (along ? b.d : b.w) * 0.5 : b.z + len * 0.5,
                d.pal.css(mix(p.stone, p.ash, 0.4), 0.9), 1.2);
        }
        const n = Math.max(3, Math.round(len / 1.4));
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const px = along ? b.x - len * 0.5 + t * len : b.x;
            const pz = along ? b.z : b.z - len * 0.5 + t * len;
            box(d, px, pz, along ? len / n * 0.5 : (along ? b.d : b.w) * 0.86, along ? (along ? b.d : b.w) * 0.86 : len / n * 0.5,
                b.h * 0.14, mix(p.stone, p.ash, 0.15), b.h * 0.86);
        }
    }

    /** 壕沟：下切的沟 */
    private _ditch(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.ash, p.loessDark, 0.4), 1);
        groundOutline(d, b.x, b.z, b.w, b.d, d.pal.css(p.loessLight, 0.9), 1.4);
        groundRect(d, b.x, b.z, b.w * 0.7, b.d * 0.6, mix(p.ash, [24, 20, 16], 0.5), 1);
    }

    /** 拒马：交叉木架 */
    private _cheval(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        const along = b.w >= b.d;
        const len = along ? b.w : b.d;
        const n = Math.max(2, Math.round(len / 0.8));
        for (let i = 0; i < n; i++) {
            const tt = (i + 0.5) / n;
            const px = along ? b.x - len * 0.5 + tt * len : b.x;
            const pz = along ? b.z : b.z - len * 0.5 + tt * len;
            const dx = along ? 0 : 0.5;
            const dz = along ? 0.5 : 0;
            line(d, px - dx, 0, pz - dz, px + dx, b.h, pz + dz, d.pal.css(p.timber, 1), Math.max(1.4, d.proj.unit * 0.12));
            line(d, px + dx, 0, pz + dz, px - dx, b.h, pz - dz, d.pal.css(p.timberLight, 1), Math.max(1.4, d.proj.unit * 0.12));
        }
        line(d,
            along ? b.x - len * 0.5 : b.x, b.h * 0.8, along ? b.z : b.z - len * 0.5,
            along ? b.x + len * 0.5 : b.x, b.h * 0.8, along ? b.z : b.z + len * 0.5,
            d.pal.css(p.timberLight, 1), Math.max(1.4, d.proj.unit * 0.12));
    }

    /** 陷坑：覆着浮土的坑 */
    private _trapPit(d: DrawCtx, b: BuildingArt): void {
        const p = d.pal.p;
        groundRect(d, b.x, b.z, b.w, b.d, mix(p.loessDark, p.ash, 0.5), 1);
        groundOutline(d, b.x, b.z, b.w, b.d, d.pal.css(p.loess, 0.8), 1);
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            line(d, b.x + Math.cos(a) * b.w * 0.4, 0.05, b.z + Math.sin(a) * b.d * 0.4,
                b.x, b.h + 0.3, b.z, d.pal.css(p.timber, 1), Math.max(1, d.proj.unit * 0.06));
        }
    }

    /* ------------------------------------------------------------- 辅助 */

    private _flag(d: DrawCtx, x: number, z: number, h: number, color: RGB, t: number): void {
        const p = d.pal.p;
        box(d, x, z, 0.14, 0.14, h, p.timber, 0);
        const wave = Math.sin(t * 0.004 + x) * 0.16;
        const a = d.proj.project(x, h, z);
        const bb = d.proj.project(x + 1.15, h - 0.06 + wave, z);
        const c = d.proj.project(x + 1.15, h - 0.78 + wave, z);
        const e = d.proj.project(x, h - 0.72, z);
        poly(d.g, [[a[0], a[1]], [bb[0], bb[1]], [c[0], c[1]], [e[0], e[1]]], d.pal.css(color, 1));
    }

    private _scaffold(d: DrawCtx, b: BuildingArt, prog: number): void {
        const p = d.pal.p;
        const h = b.h * 0.9;
        const n = 3;
        for (let i = 0; i < n; i++) {
            const tt = i / (n - 1) - 0.5;
            box(d, b.x + b.w * 0.52, b.z + tt * b.d * 0.9, 0.12, 0.12, h, p.timberLight, 0);
            box(d, b.x - b.w * 0.52, b.z + tt * b.d * 0.9, 0.12, 0.12, h, p.timberLight, 0);
        }
        box(d, b.x, b.z - b.d * 0.5, b.w, 0.1, 0.1, p.timberLight, h * 0.5);
        box(d, b.x, b.z + b.d * 0.5, b.w, 0.1, 0.1, p.timberLight, h * 0.5);
        void prog;
    }

    private _progressBar(d: DrawCtx, b: BuildingArt, prog: number): void {
        const c = d.proj.project(b.x, b.h + 1.1, b.z);
        const u = d.proj.unit;
        const w = Math.max(28, u * 2.2);
        const h = 5;
        d.g.fillStyle = 'rgba(16,10,6,0.85)';
        d.g.fillRect(c[0] - w * 0.5 - 1, c[1] - 1, w + 2, h + 2);
        d.g.fillStyle = '#6a5334';
        d.g.fillRect(c[0] - w * 0.5, c[1], w, h);
        d.g.fillStyle = '#e2be6c';
        d.g.fillRect(c[0] - w * 0.5, c[1], w * Math.max(0, Math.min(1, prog)), h);
    }

    private _damage(d: DrawCtx, b: BuildingArt): void {
        const c = d.proj.project(b.x, b.h * 0.5, b.z);
        const u = d.proj.unit;
        const k = 1 - b.hpRatio;
        d.g.save();
        d.g.strokeStyle = `rgba(28,20,14,${0.35 + k * 0.5})`;
        d.g.lineWidth = Math.max(1, u * 0.07);
        d.g.beginPath();
        d.g.moveTo(c[0] - u * 0.5, c[1] - u * 0.5);
        d.g.lineTo(c[0] + u * 0.1, c[1] + u * 0.1);
        d.g.lineTo(c[0] - u * 0.2, c[1] + u * 0.6);
        d.g.stroke();
        // 焦烟
        if (b.hpRatio < 0.4) {
            const grd = d.g.createRadialGradient(c[0], c[1] - u, 0, c[0], c[1] - u, u * 1.6);
            grd.addColorStop(0, `rgba(40,34,30,${0.4 * k})`);
            grd.addColorStop(1, 'rgba(40,34,30,0)');
            d.g.fillStyle = grd;
            d.g.beginPath(); d.g.arc(c[0], c[1] - u, u * 1.6, 0, Math.PI * 2); d.g.fill();
        }
        d.g.restore();
    }

    /** 可建地块的虚影（营造模式下） */
    public drawGhost(d: DrawCtx, x: number, z: number, w: number, dep: number, ok: boolean, hover: boolean): void {
        const col = ok ? (hover ? 'rgba(240,206,128,0.95)' : 'rgba(200,161,101,0.6)') : 'rgba(150,80,60,0.5)';
        groundOutline(d, x, z, w, dep, col, hover ? 2.2 : 1.2);
        if (hover) groundRect(d, x, z, w, dep, [230, 190, 120], 0.18);
    }
}

export { Palette };
