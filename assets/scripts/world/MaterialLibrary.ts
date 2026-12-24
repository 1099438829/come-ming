/**
 * world/MaterialLibrary.ts
 * ---------------------------------------------------------------------------
 * PBR 材质库 + 运行时程序化贴图。
 * 美术基调：苍凉黄土、低饱和、高粗糙度（写实，非卡通）。
 * 不依赖外部贴图资源：颗粒感由代码生成 64×64 噪声图，包体几乎为零。
 * ---------------------------------------------------------------------------
 */
import { Color, Material, Texture2D, ImageAsset, gfx, Vec4 } from 'cc';

/** 材质键（对应 map.json 的 palette 与建筑部件） */
export type MatKey =
    | 'loess' | 'loessDark' | 'loessLight' | 'tile' | 'tileDark' | 'timber' | 'timberLight'
    | 'stone' | 'iron' | 'thatch' | 'cloth' | 'clothBlue' | 'clothRed' | 'skin' | 'ash'
    | 'banner' | 'field' | 'crop' | 'water' | 'fire' | 'skinDark' | 'armor';

interface MatEntry { color: Color; roughness: number; metallic: number; texScale: number }

/** 材质定义表（颜色来自 map.json 的 palette，此处补充 PBR 参数） */
const MAT_DEF: { [k: string]: { roughness: number; metallic: number; texScale: number } } = {
    loess: { roughness: 1.0, metallic: 0.0, texScale: 0.6 },
    loessDark: { roughness: 1.0, metallic: 0.0, texScale: 0.6 },
    loessLight: { roughness: 1.0, metallic: 0.0, texScale: 0.6 },
    tile: { roughness: 0.82, metallic: 0.02, texScale: 1.4 },
    tileDark: { roughness: 0.85, metallic: 0.02, texScale: 1.4 },
    timber: { roughness: 0.9, metallic: 0.0, texScale: 1.2 },
    timberLight: { roughness: 0.9, metallic: 0.0, texScale: 1.2 },
    stone: { roughness: 0.95, metallic: 0.0, texScale: 0.9 },
    iron: { roughness: 0.55, metallic: 0.85, texScale: 1.0 },
    thatch: { roughness: 1.0, metallic: 0.0, texScale: 2.0 },
    cloth: { roughness: 1.0, metallic: 0.0, texScale: 1.0 },
    clothBlue: { roughness: 1.0, metallic: 0.0, texScale: 1.0 },
    clothRed: { roughness: 1.0, metallic: 0.0, texScale: 1.0 },
    skin: { roughness: 0.85, metallic: 0.0, texScale: 0.5 },
    skinDark: { roughness: 0.85, metallic: 0.0, texScale: 0.5 },
    ash: { roughness: 1.0, metallic: 0.0, texScale: 1.0 },
    banner: { roughness: 0.95, metallic: 0.0, texScale: 1.0 },
    field: { roughness: 1.0, metallic: 0.0, texScale: 1.6 },
    crop: { roughness: 1.0, metallic: 0.0, texScale: 2.0 },
    water: { roughness: 0.25, metallic: 0.1, texScale: 1.0 },
    fire: { roughness: 1.0, metallic: 0.0, texScale: 1.0 },
    armor: { roughness: 0.7, metallic: 0.35, texScale: 1.2 },
};

export class MaterialLibrary {
    private static _mats = new Map<string, Material>();
    private static _palette: { [key: string]: [number, number, number] } = {};
    private static _grainTex: Texture2D | null = null;
    private static _initialized = false;

    /** 以 map.json 的调色板初始化 */
    public static init(palette: { [key: string]: [number, number, number] }): void {
        if (MaterialLibrary._initialized) return;
        MaterialLibrary._palette = palette;
        MaterialLibrary._grainTex = MaterialLibrary._makeNoiseTexture(64, 64, 0.86);
        MaterialLibrary._initialized = true;
    }

    /** 取材质（带缓存） */
    public static get(key: MatKey | string, tint?: Color): Material {
        const cacheKey = tint ? `${key}_${tint.r}_${tint.g}_${tint.b}` : key;
        const hit = MaterialLibrary._mats.get(cacheKey);
        if (hit) return hit;

        const pal = MaterialLibrary._palette[key] || [160, 140, 112];
        const def = MAT_DEF[key] || { roughness: 0.95, metallic: 0, texScale: 1 };
        const col = tint ? tint.clone() : new Color(pal[0], pal[1], pal[2], 255);

        const m = new Material();
        m.name = `mat_${cacheKey}`;
        m.initialize({ effectName: 'builtin-standard' });
        m.setProperty('albedo', col);
        m.setProperty('roughness', def.roughness);
        m.setProperty('metallic', def.metallic);
        m.setProperty('mainTexture', MaterialLibrary._grainTex);
        m.setProperty('tilingOffset', new Vec4(def.texScale, def.texScale, 0, 0));
        if (key === 'fire') {
            m.setProperty('emissive', new Color(255, 160, 60, 255));
        }
        if (key === 'water') {
            m.setProperty('albedo', new Color(96, 116, 120, 210));
        }
        MaterialLibrary._mats.set(cacheKey, m);
        return m;
    }

    /** 纯色材质（选中高亮、虚影等） */
    public static solid(color: Color, unlit = false): Material {
        const key = `solid_${color.r}_${color.g}_${color.b}_${color.a}_${unlit ? 1 : 0}`;
        const hit = MaterialLibrary._mats.get(key);
        if (hit) return hit;
        const m = new Material();
        m.name = key;
        m.initialize({ effectName: unlit ? 'builtin-unlit' : 'builtin-standard' });
        m.setProperty('albedo', color);
        m.setProperty('roughness', 1);
        m.setProperty('metallic', 0);
        MaterialLibrary._mats.set(key, m);
        return m;
    }

    /** 透明度可调的材质（建造虚影、血条等） */
    public static transparent(color: Color): Material {
        const key = `trans_${color.r}_${color.g}_${color.b}_${color.a}`;
        const hit = MaterialLibrary._mats.get(key);
        if (hit) return hit;
        const m = new Material();
        m.name = key;
        m.initialize({
            effectName: 'builtin-standard',
            states: {
                blendState: { targets: [{ blend: true, blendSrc: gfx.BlendFactor.SRC_ALPHA, blendDst: gfx.BlendFactor.ONE_MINUS_SRC_ALPHA }] },
                depthStencilState: { depthWrite: false },
            },
        });
        m.setProperty('albedo', color);
        m.setProperty('roughness', 1);
        m.setProperty('metallic', 0);
        MaterialLibrary._mats.set(key, m);
        return m;
    }

    public static release(): void {
        MaterialLibrary._mats.forEach((m) => m.destroy());
        MaterialLibrary._mats.clear();
        if (MaterialLibrary._grainTex) { MaterialLibrary._grainTex.destroy(); MaterialLibrary._grainTex = null; }
        MaterialLibrary._initialized = false;
    }

    /**
     * 生成灰度颗粒噪声贴图（黄土质感）。
     * 纯代码生成，零包体。
     */
    private static _makeNoiseTexture(w: number, h: number, contrast: number): Texture2D {
        const data = new Uint8Array(w * h * 4);
        let seed = 1337;
        const rnd = (): number => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            return seed / 0x7fffffff;
        };
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                // 两层噪声：细颗粒 + 大斑块
                const fine = rnd();
                const coarse = Math.sin(x * 0.28) * Math.cos(y * 0.31) * 0.5 + 0.5;
                const v = Math.max(0, Math.min(1, fine * 0.55 + coarse * 0.45));
                const c = Math.round(255 * (1 - contrast * 0.5 + v * contrast * 0.5));
                data[i] = c; data[i + 1] = c; data[i + 2] = c; data[i + 3] = 255;
            }
        }
        const img = new ImageAsset({
            _data: data, width: w, height: h,
            format: 35 /* PixelFormat.RGBA8888 */, _compressed: false,
        } as unknown as ConstructorParameters<typeof ImageAsset>[0]);
        const tex = new Texture2D('grain');
        tex.image = img;
        tex.setFilters(2 /* TextureFilter.LINEAR */, 2);
        tex.setWrapMode(0 /* WrapMode.REPEAT */, 0);
        tex.setMipFilter(2);
        return tex;
    }

    /** rgb 三元组 → Color */
    public static colorOf(rgb: [number, number, number], a = 255): Color {
        return new Color(rgb[0], rgb[1], rgb[2], a);
    }
}
