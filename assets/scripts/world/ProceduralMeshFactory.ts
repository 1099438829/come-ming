/**
 * world/ProceduralMeshFactory.ts
 * ---------------------------------------------------------------------------
 * 明代北方边塞建筑与人物的程序化低模生成器。
 *
 * 形制依据：夯土寨墙（版筑收分 + 垛口）、硬山灰瓦民居（土墙 + 木构 + 悬山）、
 * 敌台哨楼（夯土台 + 木楼 + 攒尖）、土墼粮仓（高脚 + 圆囤 + 草顶）、校场（箭靶、
 * 旗杆、木架）。人物按写实真人比例（约 1.7m），绝无 Q 版夸张。
 *
 * 生成结果按材质合并为少量 Mesh，PBR 材质来自 MaterialLibrary，黄土色调。
 * ---------------------------------------------------------------------------
 */
import { Color, Node, Vec3, Mesh, MeshRenderer } from 'cc';
import { MeshBuilder } from './MeshBuilder';
import { MaterialLibrary, MatKey } from './MaterialLibrary';

/** 部件集合：按材质分桶，最终每个材质一个 MeshRenderer */
class PartSet {
    private _parts = new Map<string, MeshBuilder>();
    public get(key: MatKey | string): MeshBuilder {
        let b = this._parts.get(key);
        if (!b) { b = new MeshBuilder(); this._parts.set(key, b); }
        return b;
    }
    /** 组装为节点 */
    public build(name: string, scale = 1): Node {
        const root = new Node(name);
        root.layer = 1 << 30; // DEFAULT（3D 层）
        this._parts.forEach((builder, key) => {
            if (builder.isEmpty()) return;
            const mesh = builder.buildMesh(`${name}_${key}`);
            const child = new Node(key);
            child.layer = 1 << 30;
            child.parent = root;
            applyMesh(child, mesh, key);
        });
        root.setScale(scale, scale, scale);
        return root;
    }
}

/** 给节点挂 MeshRenderer 与材质（同一节点的同材质网格合并为一个 draw call） */
export function applyMesh(node: Node, mesh: Mesh, matKey: string, tint?: Color): MeshRenderer {
    let mr = node.getComponent(MeshRenderer);
    if (!mr) mr = node.addComponent(MeshRenderer);
    mr.mesh = mesh;
    mr.material = MaterialLibrary.get(matKey, tint);
    mr.receiveShadow = 1;
    mr.shadowCastingMode = 0;
    return mr;
}

/* -------------------------------------------------------------------------- */
/* 建筑                                                                        */
/* -------------------------------------------------------------------------- */

export class ProceduralMeshFactory {
    /**
     * 生成建筑节点。
     * @param modelId 建筑 model 字段（buildings.json / models.json）
     */
    public static buildBuilding(modelId: string): Node {
        const p = new PartSet();
        switch (modelId) {
            case 'chief_hut': return ProceduralMeshFactory._chiefHut(p);
            case 'house': return ProceduralMeshFactory._house(p, false);
            case 'clinic': return ProceduralMeshFactory._house(p, true);
            case 'hovels': return ProceduralMeshFactory._hovels(p);
            case 'refuge_camp': return ProceduralMeshFactory._refugeCamp(p);
            case 'palisade': return ProceduralMeshFactory._palisade(p);
            case 'earth_wall': return ProceduralMeshFactory._wall(p, false);
            case 'stone_fort': return ProceduralMeshFactory._wall(p, true);
            case 'gate': return ProceduralMeshFactory._gate(p);
            case 'watchtower': return ProceduralMeshFactory._watchtower(p);
            case 'farm': return ProceduralMeshFactory._farm(p);
            case 'well': return ProceduralMeshFactory._well(p);
            case 'granary': return ProceduralMeshFactory._granary(p);
            case 'smithy': return ProceduralMeshFactory._smithy(p);
            case 'workshop': return ProceduralMeshFactory._workshop(p);
            case 'drill_ground': return ProceduralMeshFactory._drillGround(p);
            case 'lumber_camp': return ProceduralMeshFactory._lumberCamp(p);
            case 'iron_mine': return ProceduralMeshFactory._ironMine(p);
            case 'kiln': return ProceduralMeshFactory._kiln(p);
            case 'market': return ProceduralMeshFactory._market(p);
            case 'ditch': return ProceduralMeshFactory._ditch(p);
            case 'cheval': return ProceduralMeshFactory._cheval(p);
            case 'trap_pit': return ProceduralMeshFactory._trapPit(p);
            default: return ProceduralMeshFactory._house(p, false);
        }
    }

    /** 聚义堂：夯土台基 + 木构堂身 + 硬山灰瓦 + 旗杆 */
    private static _chiefHut(p: PartSet): Node {
        const earth = p.get('loess');
        earth.addBox(0, 0.3, 0, 5.0, 0.6, 4.0, { taper: 0.94 });     // 台基
        earth.addBox(0, 1.5, 0, 4.4, 1.9, 3.2, { taper: 0.97 });     // 夯土墙身
        const timber = p.get('timber');
        for (let i = -1; i <= 1; i++) timber.addBox(i * 1.6, 1.6, 1.66, 0.24, 2.0, 0.24); // 前檐柱
        timber.addBox(0, 0.62, 1.9, 3.4, 0.14, 0.9);                 // 前廊踏板
        timber.addBox(0, 1.5, 1.62, 1.5, 1.5, 0.12);                 // 板门
        timber.addBox(-1.7, 1.6, 1.62, 0.9, 0.9, 0.1);               // 左窗
        timber.addBox(1.7, 1.6, 1.62, 0.9, 0.9, 0.1);                // 右窗
        const roof = p.get('tile');
        roof.addGableRoof(0, 2.5, 0, 4.6, 3.4, 1.15, 0.5);
        const dark = p.get('tileDark');
        dark.addBox(0, 2.42, 1.95, 4.9, 0.16, 0.24);                 // 檐口阴影
        // 台阶
        const stone = p.get('stone');
        stone.addBox(0, 0.16, 2.35, 2.2, 0.32, 0.7);
        // 旗杆
        timber.addCylinder(2.4, 2.2, 1.4, 0.09, 0.07, 4.4, 6);
        const banner = p.get('banner');
        banner.addBox(2.85, 3.6, 1.4, 0.9, 1.3, 0.05);
        return p.build('chief_hut');
    }

    /** 灰瓦民居 / 医馆 */
    private static _house(p: PartSet, isClinic: boolean): Node {
        const w = isClinic ? 3.0 : 3.4;
        const d = isClinic ? 2.8 : 3.0;
        const earth = p.get('loess');
        earth.addBox(0, 0.22, 0, w + 0.3, 0.44, d + 0.3);            // 基脚
        earth.addBox(0, 1.25, 0, w, 1.9, d, { taper: 0.96 });        // 夯土墙
        const timber = p.get('timber');
        timber.addBox(0, 1.1, d * 0.5 + 0.02, 0.95, 1.7, 0.1);       // 门
        timber.addBox(-w * 0.3, 1.45, d * 0.5 + 0.02, 0.8, 0.8, 0.08); // 窗
        timber.addBox(w * 0.3, 1.45, d * 0.5 + 0.02, 0.8, 0.8, 0.08);
        timber.addBox(-w * 0.5 - 0.02, 1.25, 0, 0.1, 1.9, 0.16);     // 角柱
        timber.addBox(w * 0.5 + 0.02, 1.25, 0, 0.1, 1.9, 0.16);
        const roof = p.get('tile');
        roof.addGableRoof(0, 2.2, 0, w + 0.2, d + 0.2, 0.95, 0.42);
        const dark = p.get('tileDark');
        dark.addBox(0, 2.12, d * 0.5 + 0.42, w + 1.0, 0.14, 0.2);
        const stone = p.get('stone');
        stone.addBox(0, 0.1, d * 0.5 + 0.35, 1.4, 0.2, 0.5);
        if (isClinic) {
            // 晒药架 + 布幡
            timber.addBox(w * 0.62, 1.1, d * 0.35, 0.12, 1.6, 0.12);
            timber.addBox(w * 0.62, 0.8, 0, 0.12, 1.0, 1.6);
            const cloth = p.get('cloth');
            cloth.addBox(w * 0.62, 1.35, 0.3, 0.06, 0.7, 1.2);
            const banner = p.get('clothBlue');
            banner.addBox(-w * 0.55, 1.9, d * 0.5 + 0.5, 0.1, 1.1, 0.5);
        } else {
            // 烟囱与柴堆
            const ash = p.get('loessDark');
            ash.addBox(-w * 0.34, 2.5, -d * 0.28, 0.42, 1.1, 0.42);
        }
        return p.build(isClinic ? 'clinic' : 'house');
    }

    /** 流民棚：低矮草棚 */
    private static _hovels(p: PartSet): Node {
        const earth = p.get('loessDark');
        const thatch = p.get('thatch');
        const timber = p.get('timber');
        for (let i = 0; i < 2; i++) {
            const x = i === 0 ? -0.75 : 0.75;
            earth.addBox(x, 0.55, 0, 1.3, 1.1, 2.0, { taper: 0.92 });
            thatch.addGableRoof(x, 1.1, 0, 1.5, 2.1, 0.6, 0.25);
            timber.addBox(x, 0.6, 1.02, 0.6, 0.9, 0.08);
        }
        return p.build('hovels');
    }

    /** 招流所：长棚 + 粥锅 + 桌 */
    private static _refugeCamp(p: PartSet): Node {
        const timber = p.get('timber');
        const thatch = p.get('thatch');
        const earth = p.get('loess');
        earth.addBox(0, 0.08, 0, 3.4, 0.16, 2.8);
        for (let i = -1; i <= 1; i++) {
            timber.addBox(i * 1.4, 1.1, -1.1, 0.16, 2.2, 0.16);
            timber.addBox(i * 1.4, 1.1, 1.1, 0.16, 2.2, 0.16);
        }
        thatch.addGableRoof(0, 2.2, 0, 3.2, 2.4, 0.7, 0.3);
        const iron = p.get('iron');
        iron.addCylinder(-1.1, 0.42, 0.4, 0.42, 0.5, 0.7, 8);         // 粥锅
        const ash = p.get('ash');
        ash.addCylinder(-1.1, 0.1, 0.4, 0.55, 0.6, 0.2, 8);
        timber.addBox(0.9, 0.75, 0.2, 1.3, 0.1, 0.7);                // 桌
        timber.addBox(0.4, 0.37, 0.2, 0.12, 0.75, 0.6);
        timber.addBox(1.4, 0.37, 0.2, 0.12, 0.75, 0.6);
        const cloth = p.get('clothBlue');
        cloth.addBox(1.9, 1.6, 1.2, 0.5, 1.2, 0.06);
        return p.build('refuge_camp');
    }

    /** 篱笆：削尖木桩 + 横木 */
    private static _palisade(p: PartSet): Node {
        const timber = p.get('timber');
        for (let i = -3; i <= 3; i++) {
            const x = i * 0.44;
            timber.addCylinder(x, 0.95, 0, 0.14, 0.02, 1.9, 5);
        }
        timber.addBox(0, 1.35, 0.1, 3.1, 0.14, 0.14);
        timber.addBox(0, 0.75, 0.1, 3.1, 0.14, 0.14);
        return p.build('palisade');
    }

    /**
     * 夯土墙 / 石堡墙段（每段 4m，沿 x 轴，含收分、夯层线、垛口）
     */
    private static _wall(p: PartSet, stone: boolean): Node {
        const h = stone ? 4.6 : 3.2;
        const thick = stone ? 1.5 : 1.1;
        const body = p.get(stone ? 'stone' : 'loess');
        body.addBox(0, h * 0.5, 0, 4.0, h, thick, { taper: stone ? 0.97 : 0.9 });
        const dark = p.get(stone ? 'ash' : 'loessDark');
        // 夯层 / 石缝
        for (let i = 1; i <= (stone ? 4 : 5); i++) {
            const y = (h / (stone ? 5 : 6)) * i;
            dark.addBox(0, y, thick * 0.5 + 0.01, 3.98, 0.05, 0.03);
        }
        // 垛口
        const merlon = stone ? 0.62 : 0.5;
        const gap = stone ? 0.5 : 0.55;
        const y0 = h + merlon * 0.5;
        const cap = p.get(stone ? 'stone' : 'loess');
        for (let i = 0; i < 4; i++) {
            const x = -1.75 + i * (merlon + gap);
            cap.addBox(x, y0, thick * 0.25, merlon, merlon, thick * 0.5, { taper: 0.92 });
        }
        // 墙顶路面
        cap.addBox(0, h + 0.06, 0, 4.0, 0.12, thick * 0.92);
        if (stone) {
            // 条石基脚
            dark.addBox(0, 0.22, 0, 4.06, 0.44, thick + 0.14);
        }
        return p.build(stone ? 'stone_wall' : 'earth_wall');
    }

    /** 寨门：门洞 + 门楼 + 门扇 */
    private static _gate(p: PartSet): Node {
        const earth = p.get('loess');
        const timber = p.get('timber');
        const tile = p.get('tile');
        earth.addBox(-1.6, 1.8, 0, 1.4, 3.6, 1.6, { taper: 0.93 });
        earth.addBox(1.6, 1.8, 0, 1.4, 3.6, 1.6, { taper: 0.93 });
        earth.addBox(0, 3.2, 0, 4.6, 0.9, 1.8, { taper: 0.96 });     // 门楣
        timber.addBox(0, 3.9, 0, 4.2, 0.16, 2.0);                    // 门楼楼板
        for (let i = -1; i <= 1; i++) timber.addBox(i * 1.7, 4.7, 0.85, 0.16, 1.6, 0.16);
        tile.addGableRoof(0, 5.4, 0, 4.2, 2.2, 0.85, 0.4);
        // 门扇（内开）
        timber.addBox(-0.75, 1.35, -0.35, 1.4, 2.7, 0.16, { rotY: -18 });
        timber.addBox(0.75, 1.35, -0.35, 1.4, 2.7, 0.16, { rotY: 18 });
        const iron = p.get('iron');
        iron.addBox(-0.75, 1.9, -0.26, 1.3, 0.1, 0.05);
        iron.addBox(0.75, 1.9, -0.26, 1.3, 0.1, 0.05);
        const banner = p.get('banner');
        timber.addCylinder(0, 6.3, 0, 0.08, 0.06, 1.8, 5);
        banner.addBox(0.55, 6.7, 0, 0.9, 1.1, 0.05);
        return p.build('gate');
    }

    /** 敌台哨楼：夯土台 + 木楼 + 攒尖 + 旗 */
    private static _watchtower(p: PartSet): Node {
        const earth = p.get('loess');
        earth.addBox(0, 1.3, 0, 3.0, 2.6, 3.0, { taper: 0.86 });    // 夯土台（收分明显）
        const timber = p.get('timber');
        timber.addBox(0, 2.75, 0, 3.3, 0.18, 3.3);                  // 楼板
        for (let i = 0; i < 4; i++) {
            const x = (i % 2 === 0 ? -1 : 1) * 1.25;
            const z = (i < 2 ? -1 : 1) * 1.25;
            timber.addBox(x, 4.1, z, 0.22, 2.6, 0.22);
        }
        // 栏杆
        timber.addBox(0, 3.35, 1.4, 3.0, 0.12, 0.12);
        timber.addBox(0, 3.35, -1.4, 3.0, 0.12, 0.12);
        timber.addBox(1.4, 3.35, 0, 0.12, 0.12, 3.0);
        timber.addBox(-1.4, 3.35, 0, 0.12, 0.12, 3.0);
        const tile = p.get('tile');
        tile.addPyramidRoof(0, 5.4, 0, 3.6, 1.15);
        const dark = p.get('tileDark');
        dark.addBox(0, 5.32, 0, 3.8, 0.14, 3.8);
        // 梯子
        for (let i = 0; i < 6; i++) timber.addBox(0.0, 0.5 + i * 0.42, 1.62, 0.6, 0.08, 0.08);
        timber.addBox(-0.3, 1.5, 1.62, 0.1, 3.0, 0.1);
        timber.addBox(0.3, 1.5, 1.62, 0.1, 3.0, 0.1);
        // 旗
        const banner = p.get('banner');
        timber.addCylinder(1.0, 6.6, 1.0, 0.07, 0.05, 1.6, 5);
        banner.addBox(1.45, 7.05, 1.0, 0.8, 1.0, 0.05);
        return p.build('watchtower');
    }

    /** 屯田：垄 + 庄稼 + 草人 */
    private static _farm(p: PartSet): Node {
        const field = p.get('field');
        field.addBox(0, 0.06, 0, 5.6, 0.12, 4.6);
        const crop = p.get('crop');
        for (let r = 0; r < 5; r++) {
            const z = -1.8 + r * 0.9;
            field.addBox(0, 0.14, z, 5.2, 0.14, 0.5);
            for (let c = 0; c < 9; c++) {
                const x = -2.3 + c * 0.58;
                crop.addBox(x, 0.42 + ((c + r) % 3) * 0.05, z, 0.16, 0.5, 0.16);
            }
        }
        const timber = p.get('timber');
        timber.addBox(2.6, 0.9, -2.0, 0.12, 1.7, 0.12);   // 草人
        const cloth = p.get('cloth');
        cloth.addBox(2.6, 1.25, -2.0, 0.8, 0.6, 0.1);
        const thatch = p.get('thatch');
        thatch.addCylinder(2.6, 1.85, -2.0, 0.3, 0.05, 0.35, 6);
        return p.build('farm');
    }

    /** 水井：石圈 + 井亭 + 辘轳 */
    private static _well(p: PartSet): Node {
        const stone = p.get('stone');
        stone.addCylinder(0, 0.42, 0, 0.95, 0.9, 0.84, 10);
        const ash = p.get('ash');
        ash.addCylinder(0, 0.45, 0, 0.68, 0.68, 0.78, 10);
        const water = p.get('water');
        water.addCylinder(0, 0.5, 0, 0.66, 0.66, 0.1, 10);
        const timber = p.get('timber');
        timber.addBox(-0.95, 1.25, 0, 0.16, 1.7, 0.16);
        timber.addBox(0.95, 1.25, 0, 0.16, 1.7, 0.16);
        timber.addBox(0, 1.95, 0, 2.1, 0.16, 0.16);
        timber.addCylinder(0, 1.75, 0, 0.2, 0.2, 0.5, 6, { rotZ: 90 });
        const tile = p.get('tile');
        tile.addPyramidRoof(0, 2.2, 0, 2.3, 0.6);
        return p.build('well');
    }

    /** 粮仓：高脚 + 圆囤 + 草顶 */
    private static _granary(p: PartSet): Node {
        const timber = p.get('timber');
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + 0.4;
            timber.addCylinder(Math.cos(a) * 1.2, 0.45, Math.sin(a) * 1.2, 0.16, 0.14, 0.9, 6);
        }
        timber.addBox(0, 0.92, 0, 3.0, 0.16, 3.0);
        const earth = p.get('loess');
        earth.addCylinder(0, 2.0, 0, 1.45, 1.35, 2.0, 12);           // 圆囤
        const dark = p.get('loessDark');
        for (let i = 0; i < 3; i++) dark.addCylinder(0, 1.35 + i * 0.55, 0, 1.47, 1.47, 0.07, 12);
        const thatch = p.get('thatch');
        thatch.addCylinder(0, 3.35, 0, 1.75, 0.2, 0.9, 12);          // 草顶
        timber.addBox(0, 1.0, 1.72, 0.7, 0.12, 0.1);                // 门板
        // 梯子
        for (let i = 0; i < 4; i++) timber.addBox(0, 0.3 + i * 0.24, 1.62 - i * 0.06, 0.5, 0.07, 0.07);
        return p.build('granary');
    }

    /** 铁匠铺：棚 + 炉 + 风箱 + 砧 + 烟囱 */
    private static _smithy(p: PartSet): Node {
        const timber = p.get('timber');
        const thatch = p.get('thatch');
        const loess = p.get('loess');
        loess.addBox(0, 0.1, 0, 3.4, 0.2, 3.0);
        timber.addBox(-1.5, 1.3, -1.3, 0.18, 2.6, 0.18);
        timber.addBox(1.5, 1.3, -1.3, 0.18, 2.6, 0.18);
        timber.addBox(-1.5, 1.3, 1.3, 0.18, 2.6, 0.18);
        timber.addBox(1.5, 1.3, 1.3, 0.18, 2.6, 0.18);
        thatch.addGableRoof(0, 2.6, 0, 3.2, 2.8, 0.8, 0.35);
        // 炉
        const ash = p.get('loessDark');
        ash.addBox(-0.9, 0.75, -0.9, 1.2, 1.3, 1.2, { taper: 0.85 });
        const fire = p.get('fire');
        fire.addBox(-0.9, 1.15, -0.45, 0.7, 0.35, 0.35);
        // 烟囱
        loess.addBox(-1.25, 2.9, -1.2, 0.5, 2.2, 0.5);
        // 风箱
        timber.addBox(-0.1, 0.6, -0.95, 0.9, 0.6, 0.55);
        const cloth = p.get('cloth');
        cloth.addBox(-0.1, 0.62, -0.66, 0.7, 0.42, 0.06);
        // 砧
        const iron = p.get('iron');
        timber.addCylinder(0.9, 0.35, 0.2, 0.35, 0.32, 0.7, 6);
        iron.addBox(0.9, 0.85, 0.2, 0.7, 0.3, 0.4);
        // 兵器架
        timber.addBox(1.5, 1.2, -0.6, 0.14, 2.2, 1.2);
        for (let i = 0; i < 3; i++) iron.addBox(1.42, 1.4, -1.0 + i * 0.4, 0.08, 1.6, 0.08);
        return p.build('smithy');
    }

    /** 军械作坊 */
    private static _workshop(p: PartSet): Node {
        const earth = p.get('loess');
        earth.addBox(0, 1.3, 0, 3.2, 2.6, 2.8, { taper: 0.96 });
        const timber = p.get('timber');
        timber.addBox(0, 1.1, 1.42, 1.1, 1.8, 0.12);
        const tile = p.get('tile');
        tile.addGableRoof(0, 2.6, 0, 3.4, 3.0, 0.9, 0.4);
        // 门外工作台 + 弩架
        timber.addBox(-1.6, 0.8, 1.2, 0.8, 0.1, 1.4);
        timber.addBox(-1.6, 0.4, 0.7, 0.1, 0.8, 0.1);
        timber.addBox(-1.6, 0.4, 1.7, 0.1, 0.8, 0.1);
        const iron = p.get('iron');
        iron.addBox(-1.6, 0.92, 1.2, 0.5, 0.14, 1.1);
        timber.addBox(1.5, 1.3, 1.5, 0.12, 2.2, 0.12);
        timber.addBox(1.5, 2.2, 1.5, 0.9, 0.1, 0.1);
        return p.build('workshop');
    }

    /** 校场：土场 + 箭靶 + 旗杆 + 木架 */
    private static _drillGround(p: PartSet): Node {
        const field = p.get('field');
        field.addBox(0, 0.05, 0, 6.6, 0.1, 5.4);
        const dark = p.get('loessDark');
        for (let i = -1; i <= 1; i++) {
            const x = i * 1.9;
            dark.addBox(x, 0.9, -2.1, 0.12, 1.8, 0.12);
            const straw = p.get('thatch');
            straw.addCylinder(x, 1.25, -2.0, 0.55, 0.55, 0.12, 10, { rotX: 90 });
            const paint = p.get('clothRed');
            paint.addCylinder(x, 1.25, -1.93, 0.24, 0.24, 0.04, 8, { rotX: 90 });
        }
        const timber = p.get('timber');
        timber.addBox(-2.8, 1.4, 2.2, 0.16, 2.8, 0.16);              // 旗杆
        const banner = p.get('banner');
        banner.addBox(-2.2, 2.35, 2.2, 1.0, 1.2, 0.05);
        // 石锁与木架
        const stone = p.get('stone');
        stone.addBox(2.6, 0.3, 1.8, 0.6, 0.6, 0.6);
        stone.addBox(1.8, 0.25, 2.2, 0.5, 0.5, 0.5);
        timber.addBox(2.6, 1.1, 0.2, 0.14, 2.2, 0.14);
        timber.addBox(2.6, 2.1, 0.2, 1.2, 0.12, 0.12);
        timber.addBox(3.2, 1.1, 0.2, 0.14, 2.2, 0.14);
        return p.build('drill_ground');
    }

    /** 木坊 */
    private static _lumberCamp(p: PartSet): Node {
        const timber = p.get('timber');
        const thatch = p.get('thatch');
        for (let i = 0; i < 5; i++) {
            timber.addCylinder(-1.2 + (i % 3) * 0.45, 0.35 + Math.floor(i / 3) * 0.4, 0.4, 0.22, 0.22, 2.2, 6, { rotX: 90 });
        }
        timber.addBox(1.0, 1.1, -0.6, 0.16, 2.2, 0.16);
        timber.addBox(2.2, 1.1, -0.6, 0.16, 2.2, 0.16);
        thatch.addGableRoof(1.6, 2.2, -0.6, 1.6, 2.2, 0.6, 0.25);
        timber.addBox(1.6, 0.75, 0.5, 1.4, 0.12, 0.8);
        const ash = p.get('ash');
        ash.addCylinder(-1.4, 0.25, -1.2, 0.4, 0.4, 0.5, 8);
        return p.build('lumber_camp');
    }

    /** 铁冶坊：土高炉 + 矿堆 */
    private static _ironMine(p: PartSet): Node {
        const loess = p.get('loessDark');
        loess.addCylinder(-0.8, 1.6, -0.4, 1.1, 0.75, 3.2, 10);      // 炉身
        const ash = p.get('ash');
        ash.addCylinder(-0.8, 3.4, -0.4, 0.5, 0.42, 0.8, 8);
        const fire = p.get('fire');
        fire.addBox(-0.8, 0.5, 0.55, 0.8, 0.5, 0.4);
        const stone = p.get('stone');
        for (let i = 0; i < 5; i++) stone.addBox(1.0 + (i % 2) * 0.6, 0.3 + Math.floor(i / 2) * 0.35, 0.4 + (i % 3) * 0.4, 0.7, 0.6, 0.6, { rotY: i * 37 });
        const timber = p.get('timber');
        timber.addBox(1.4, 1.2, -1.2, 0.16, 2.4, 0.16);
        timber.addBox(2.4, 1.2, -1.2, 0.16, 2.4, 0.16);
        const thatch = p.get('thatch');
        thatch.addGableRoof(1.9, 2.4, -1.2, 1.4, 1.6, 0.5, 0.2);
        return p.build('iron_mine');
    }

    /** 土炮窑：窑包 + 炮管 */
    private static _kiln(p: PartSet): Node {
        const loess = p.get('loessDark');
        loess.addCylinder(-0.5, 1.1, -0.5, 1.5, 0.7, 2.2, 10);
        const ash = p.get('ash');
        ash.addBox(-0.5, 0.5, 0.85, 0.9, 0.8, 0.5);
        const fire = p.get('fire');
        fire.addBox(-0.5, 0.55, 1.05, 0.6, 0.4, 0.2);
        const iron = p.get('iron');
        iron.addCylinder(1.3, 0.55, 0.3, 0.28, 0.24, 1.9, 8, { rotZ: 90 });
        const timber = p.get('timber');
        timber.addBox(1.3, 0.35, 0.3, 1.6, 0.35, 0.9);
        const dark = p.get('loessDark');
        dark.addCylinder(-0.5, 2.6, -0.5, 0.35, 0.3, 0.9, 8);
        return p.build('kiln');
    }

    /** 马市货栈 */
    private static _market(p: PartSet): Node {
        const timber = p.get('timber');
        const thatch = p.get('thatch');
        for (let i = 0; i < 4; i++) {
            const x = (i % 2 === 0 ? -1 : 1) * 1.6;
            const z = (i < 2 ? -1 : 1) * 1.2;
            timber.addBox(x, 1.25, z, 0.18, 2.5, 0.18);
        }
        thatch.addGableRoof(0, 2.5, 0, 3.4, 2.6, 0.75, 0.35);
        timber.addBox(-1.0, 0.8, 0.2, 1.6, 0.12, 0.8);
        timber.addBox(-1.6, 0.4, 0.2, 0.12, 0.8, 0.7);
        timber.addBox(-0.4, 0.4, 0.2, 0.12, 0.8, 0.7);
        const cloth = p.get('cloth');
        cloth.addBox(1.0, 0.5, 0.2, 1.0, 0.9, 1.2);               // 货包
        const thatch2 = p.get('thatch');
        thatch2.addCylinder(1.0, 1.15, 0.2, 0.45, 0.3, 0.5, 8);
        return p.build('market');
    }

    /** 壕沟 */
    private static _ditch(p: PartSet): Node {
        const dark = p.get('loessDark');
        dark.addBox(0, -0.18, 0, 3.2, 0.36, 1.3);
        const earth = p.get('loess');
        earth.addBox(0, 0.18, 0.85, 3.4, 0.36, 0.7);                // 掘出的土堆
        earth.addBox(0, 0.18, -0.85, 3.4, 0.36, 0.7);
        const timber = p.get('timber');
        for (let i = -1; i <= 1; i++) timber.addCylinder(i * 0.9, 0.15, 0, 0.07, 0.02, 0.5, 4); // 尖桩
        return p.build('ditch');
    }

    /** 拒马 */
    private static _cheval(p: PartSet): Node {
        const timber = p.get('timber');
        timber.addBox(0, 0.7, 0, 2.2, 0.14, 0.14);
        for (let i = -1; i <= 1; i++) {
            timber.addBox(i * 0.9, 0.7, 0, 0.12, 1.5, 0.12, { rotX: 38 });
            timber.addBox(i * 0.9, 0.7, 0, 0.12, 1.5, 0.12, { rotX: -38 });
        }
        const iron = p.get('iron');
        for (let i = -1; i <= 1; i++) iron.addBox(i * 0.9, 1.42, 0.32, 0.07, 0.16, 0.07);
        return p.build('cheval');
    }

    /** 陷坑 */
    private static _trapPit(p: PartSet): Node {
        const dark = p.get('ash');
        dark.addBox(0, -0.1, 0, 1.4, 0.2, 1.4);
        const timber = p.get('timber');
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            timber.addCylinder(Math.cos(a) * 0.4, 0.16, Math.sin(a) * 0.4, 0.06, 0.02, 0.42, 4);
        }
        const straw = p.get('thatch');
        straw.addBox(0, 0.06, 0, 1.5, 0.1, 1.5);
        return p.build('trap_pit');
    }

    /* ---------------------------------------------------------------- 道具 */

    public static buildProp(type: string): Node {
        const p = new PartSet();
        switch (type) {
            case 'flag': {
                const timber = p.get('timber');
                timber.addCylinder(0, 2.5, 0, 0.1, 0.07, 5.0, 6);
                timber.addBox(0.6, 4.6, 0, 1.2, 0.08, 0.08);
                const banner = p.get('banner');
                banner.addBox(0.7, 3.9, 0, 1.1, 1.4, 0.05);
                break;
            }
            case 'brazier': {
                const iron = p.get('iron');
                iron.addCylinder(0, 0.65, 0, 0.5, 0.62, 0.5, 8);
                const ash = p.get('ash');
                ash.addCylinder(0, 0.25, 0, 0.4, 0.3, 0.5, 6);
                const fire = p.get('fire');
                fire.addCylinder(0, 1.05, 0, 0.42, 0.12, 0.5, 6);
                break;
            }
            case 'cart': {
                const timber = p.get('timber');
                timber.addBox(0, 0.85, 0, 1.3, 0.16, 2.2);
                timber.addBox(-0.6, 1.25, 0, 0.1, 0.6, 2.2);
                timber.addBox(0.6, 1.25, 0, 0.1, 0.6, 2.2);
                timber.addBox(0, 1.25, -1.05, 1.3, 0.6, 0.1);
                timber.addBox(0, 0.75, 1.5, 0.1, 0.1, 1.2);
                timber.addBox(0.5, 0.75, 1.5, 0.1, 0.1, 1.2);
                const dark = p.get('loessDark');
                dark.addCylinder(-0.75, 0.55, 0, 0.55, 0.55, 0.16, 10, { rotZ: 90 });
                dark.addCylinder(0.75, 0.55, 0, 0.55, 0.55, 0.16, 10, { rotZ: 90 });
                break;
            }
            case 'woodpile': {
                const timber = p.get('timber');
                for (let i = 0; i < 6; i++) {
                    timber.addCylinder(-0.7 + (i % 3) * 0.5, 0.3 + Math.floor(i / 3) * 0.45, 0, 0.24, 0.24, 2.4, 6, { rotX: 90 });
                }
                break;
            }
            case 'rock': {
                const stone = p.get('stone');
                stone.addBox(0, 0.55, 0, 1.6, 1.1, 1.3, { rotY: 22, taper: 0.8 });
                stone.addBox(0.7, 0.35, 0.5, 0.8, 0.7, 0.7, { rotY: -35 });
                break;
            }
            case 'deadtree': {
                const timber = p.get('timber');
                timber.addCylinder(0, 1.6, 0, 0.28, 0.14, 3.2, 6);
                timber.addBox(0.7, 2.6, 0.1, 1.5, 0.16, 0.16, { rotZ: 24 });
                timber.addBox(-0.6, 3.0, -0.1, 1.3, 0.14, 0.14, { rotZ: -30 });
                timber.addBox(0.2, 3.5, 0.3, 0.9, 0.12, 0.12, { rotZ: 62, rotY: 20 });
                break;
            }
            case 'shrub': {
                const crop = p.get('crop');
                crop.addBox(0, 0.35, 0, 0.9, 0.7, 0.9, { rotY: 18 });
                crop.addBox(0.35, 0.25, 0.2, 0.6, 0.5, 0.6, { rotY: -24 });
                break;
            }
            case 'grave': {
                const loess = p.get('loess');
                loess.addBox(0, 0.35, 0, 2.0, 0.7, 1.3, { taper: 0.7 });
                const stone = p.get('stone');
                stone.addBox(0, 0.8, 0.72, 0.5, 1.1, 0.16, { rotX: -6 });
                break;
            }
            case 'boundary_stele': {
                const stone = p.get('stone');
                stone.addBox(0, 0.3, 0, 1.2, 0.6, 1.0);
                stone.addBox(0, 1.3, 0, 0.8, 1.6, 0.4, { taper: 0.94 });
                const dark = p.get('loessDark');
                dark.addBox(0, 1.5, 0.21, 0.5, 0.9, 0.02);
                break;
            }
            default: {
                const stone = p.get('stone');
                stone.addBox(0, 0.5, 0, 1, 1, 1);
                break;
            }
        }
        return p.build(`prop_${type}`);
    }

    /* ---------------------------------------------------------------- 人物 */

    /**
     * 写实真人比例人物（约 1.7~1.8m）。
     * @param kind villager / soldier / smith / healer / scholar / centurion / jin / op(特战)
     */
    public static buildCharacter(kind: string, tint?: Color): Node {
        const p = new PartSet();
        const isOp = kind.indexOf('op') === 0;
        const isJin = kind.indexOf('jin') >= 0 || kind.indexOf('enemy') === 0;
        const isFemale = kind === 'healer' || kind === 'medic' || kind === 'villager_f' || kind === 'op_medic';
        const h = isFemale ? 1.62 : 1.74;
        const legLen = h * 0.46;
        const torsoH = h * 0.3;
        const shoulderW = isFemale ? 0.36 : 0.44;

        // 服饰配色（明代北方：灰布、土布、靛蓝、赭红；特战：作训土黄/橄榄）
        let clothKey: MatKey = 'cloth';
        if (kind === 'scholar') clothKey = 'clothBlue';
        else if (kind === 'centurion' || kind === 'drill' || kind === 'unit_blade') clothKey = 'clothRed';
        else if (isJin) clothKey = 'ash';
        else if (isOp) clothKey = 'timberLight';
        else if (kind === 'smith') clothKey = 'ash';
        else if (kind === 'healer') clothKey = 'cloth';

        const cloth = p.get(clothKey);
        const skin = p.get('skin');
        const dark = p.get('ash');

        // 腿
        const legW = 0.16;
        cloth.addBox(-0.11, legLen * 0.5, 0, legW, legLen, legW * 1.05);
        cloth.addBox(0.11, legLen * 0.5, 0, legW, legLen, legW * 1.05);
        dark.addBox(-0.11, 0.05, 0.02, legW * 1.1, 0.1, 0.28);
        dark.addBox(0.11, 0.05, 0.02, legW * 1.1, 0.1, 0.28);
        // 躯干
        const torsoY = legLen + torsoH * 0.5;
        cloth.addBox(0, torsoY, 0, shoulderW, torsoH, 0.24, { taper: 1.06 });
        // 腰带
        dark.addBox(0, legLen + 0.06, 0, shoulderW * 1.02, 0.09, 0.26);
        // 明代长衣下摆
        if (!isOp) cloth.addBox(0, legLen - 0.16, 0, shoulderW * 1.05, 0.5, 0.27, { taper: 0.9 });
        // 战术背心 / 棉甲
        if (isOp || kind === 'centurion' || kind === 'unit_blade' || isJin) {
            const armor = p.get(isOp ? 'timber' : 'armor');
            armor.addBox(0, torsoY + 0.02, 0, shoulderW * 1.08, torsoH * 0.86, 0.29);
        }
        // 手臂
        const armY = torsoY + torsoH * 0.42;
        cloth.addBox(-shoulderW * 0.62, armY - 0.24, 0, 0.13, 0.62, 0.13);
        cloth.addBox(shoulderW * 0.62, armY - 0.24, 0, 0.13, 0.62, 0.13);
        skin.addBox(-shoulderW * 0.62, armY - 0.58, 0.02, 0.11, 0.14, 0.13);
        skin.addBox(shoulderW * 0.62, armY - 0.58, 0.02, 0.11, 0.14, 0.13);
        // 颈与头
        const headY = legLen + torsoH + 0.16;
        skin.addCylinder(0, headY - 0.13, 0, 0.07, 0.07, 0.1, 6);
        skin.addBox(0, headY + 0.02, 0, 0.19, 0.24, 0.2, { taper: 0.94 });
        // 发式：明代男子网巾/女子发髻；后金辫发
        if (isJin) {
            dark.addBox(0, headY + 0.1, -0.06, 0.2, 0.12, 0.16);
            dark.addCylinder(0, headY - 0.12, -0.14, 0.04, 0.03, 0.5, 4);   // 辫发
        } else if (isFemale) {
            dark.addBox(0, headY + 0.12, 0, 0.22, 0.12, 0.22);
            dark.addBox(0, headY + 0.19, -0.02, 0.12, 0.1, 0.12);          // 发髻
        } else if (isOp) {
            dark.addBox(0, headY + 0.1, 0, 0.22, 0.14, 0.23);               // 作训帽
        } else {
            dark.addBox(0, headY + 0.11, 0, 0.2, 0.1, 0.21);                // 网巾/六合帽
            if (kind === 'scholar' || kind === 'centurion') {
                dark.addBox(0, headY + 0.2, 0, 0.16, 0.12, 0.16);
                dark.addBox(0, headY + 0.28, -0.06, 0.3, 0.04, 0.06);       // 帽翅
            }
        }

        /* 手持器械 */
        const weapon = p.get(isOp ? 'ash' : 'timber');
        if (kind === 'unit_spear' || kind === 'enemy_infantry' || kind === 'drill' || kind === 'centurion') {
            weapon.addCylinder(shoulderW * 0.75, 0.95, 0.06, 0.035, 0.03, 2.3, 5);
            const iron = p.get('iron');
            iron.addCylinder(shoulderW * 0.75, 2.15, 0.06, 0.05, 0.01, 0.34, 4);
        } else if (kind === 'unit_archer' || kind === 'enemy_archer' || kind === 'unit_crossbow') {
            weapon.addBox(shoulderW * 0.66, armY - 0.4, 0.12, 0.06, 1.15, 0.06);
            if (kind === 'unit_crossbow') weapon.addBox(shoulderW * 0.66, armY - 0.5, 0.24, 0.5, 0.09, 0.14);
        } else if (kind === 'unit_blade' || kind === 'enemy_bandit' || kind === 'enemy_deserter' || kind === 'enemy_scout') {
            const iron = p.get('iron');
            iron.addBox(shoulderW * 0.72, armY - 0.5, 0.12, 0.07, 0.7, 0.03, { rotX: -12 });
            if (kind === 'unit_blade') {
                const armor = p.get('armor');
                armor.addBox(-shoulderW * 0.72, armY - 0.3, 0.2, 0.42, 0.72, 0.1);  // 藤牌
            }
        } else if (isOp) {
            // 现代枪械：长枪 + 弹匣 + 枪托
            const gun = p.get('ash');
            const gy = armY - 0.35;
            gun.addBox(shoulderW * 0.45, gy, 0.3, 0.09, 0.12, 0.72);
            gun.addBox(shoulderW * 0.45, gy - 0.14, 0.22, 0.07, 0.22, 0.1);
            gun.addCylinder(shoulderW * 0.45, gy + 0.02, 0.72, 0.028, 0.028, 0.3, 5, { rotX: 90 });
            gun.addBox(shoulderW * 0.45, gy, 0.0, 0.08, 0.1, 0.22);
        } else if (kind === 'smith') {
            const iron = p.get('iron');
            iron.addBox(shoulderW * 0.7, armY - 0.5, 0.1, 0.14, 0.34, 0.14);
            weapon.addBox(shoulderW * 0.7, armY - 0.72, 0.1, 0.05, 0.32, 0.05);
        } else if (kind === 'enemy_cavalry') {
            // 简易马：躯干 + 四足 + 颈
            const horse = p.get('timber');
            horse.addBox(0, 1.15, 0, 0.7, 0.6, 1.9);
            for (let i = 0; i < 4; i++) {
                const x = (i % 2 === 0 ? -0.26 : 0.26);
                const z = (i < 2 ? -0.7 : 0.7);
                horse.addBox(x, 0.42, z, 0.16, 0.84, 0.16);
            }
            horse.addBox(0, 1.75, 0.95, 0.42, 0.9, 0.4, { rotX: -22 });
            horse.addBox(0, 2.1, 1.25, 0.3, 0.34, 0.6);
            // 人上移
            return ProceduralMeshFactory._raise(p.build('char_' + kind), 0.75);
        } else if (kind === 'enemy_shield') {
            const armor = p.get('armor');
            armor.addBox(-0.5, 1.0, 0.4, 1.1, 1.6, 0.16);  // 盾车
        } else if (kind === 'unit_cannon') {
            const iron = p.get('iron');
            iron.addCylinder(0, 0.72, 0.9, 0.26, 0.22, 1.7, 8, { rotX: 90 });
            const timber2 = p.get('timber');
            timber2.addBox(0, 0.35, 0.9, 1.0, 0.3, 1.2);
        }

        const node = p.build('char_' + kind);
        if (tint) {
            // 队伍色标（敌军偏暗，我军偏暖）
        }
        return node;
    }

    private static _raise(node: Node, dy: number): Node {
        for (const c of node.children) {
            const p = c.position;
            c.setPosition(p.x, p.y + dy, p.z);
        }
        return node;
    }
}

/** 便捷：创建地面指示圈（选中、集结点） */
export function makeRingMarker(radius: number, color: Color): Node {
    const b = new MeshBuilder();
    const seg = 20;
    for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        const r0 = radius, r1 = radius - 0.16;
        b.addQuad(
            new Vec3(Math.cos(a0) * r1, 0.04, Math.sin(a0) * r1),
            new Vec3(Math.cos(a0) * r0, 0.04, Math.sin(a0) * r0),
            new Vec3(Math.cos(a1) * r0, 0.04, Math.sin(a1) * r0),
            new Vec3(Math.cos(a1) * r1, 0.04, Math.sin(a1) * r1),
        );
    }
    const node = new Node('ring');
    node.layer = 1 << 30;
    const mesh = b.buildMesh('ring');
    applyMesh(node, mesh, 'loessLight', color);
    return node;
}
