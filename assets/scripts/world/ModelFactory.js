var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
/**
 * world/ModelFactory.ts
 * ---------------------------------------------------------------------------
 * 模型工厂：优先加载已生成的 3D 模型资源（resources/models/**），
 * 缺失时自动回落到程序化低模，保证工程在任何情况下都可直接运行。
 *
 * 模型接入方式（无需改代码）：
 *   1) 按 config/models.json 的 path 放入 Prefab（推荐，可含 LODGroup / 动画）；
 *   2) 或放入同名 Mesh 资源；
 *   3) 放入后重启即自动替换程序化模型。
 * ---------------------------------------------------------------------------
 */
import { _decorator, Component, Node, Prefab, instantiate, resources, Mesh } from 'cc';
import { GameContext } from '../core/GameContext';
import { ProceduralMeshFactory } from './ProceduralMeshFactory';
import { applyMesh } from './ProceduralMeshFactory';
import { LodController } from './LodController';
import { Logger } from '../core/Logger';
export class ModelFactory {
    /** 预读 models.json 清单 */
    static init() {
        const cfg = GameContext.I.cfg.models;
        ModelFactory._root = cfg.root;
        ModelFactory._meta.clear();
        for (const g of cfg.groups) {
            for (const it of g.items) {
                ModelFactory._meta.set(it.id, {
                    id: it.id, path: it.path, scale: it.scale || 1,
                    yOffset: it.yOffset || 0, height: it.height || 1,
                });
            }
        }
        ModelFactory._ready = true;
    }
    static metaOf(id) { return ModelFactory._meta.get(id); }
    /**
     * 创建模型节点（同步返回；若资源异步加载完成后会自动替换外观）。
     * @param id models.json 中的 id
     * @param kind 模型类别，决定程序化回落方式
     */
    static create(id, kind) {
        if (!ModelFactory._ready)
            ModelFactory.init();
        const meta = ModelFactory._meta.get(id);
        // 1) 已加载的模型模板
        const cached = ModelFactory._cache.get(id);
        if (cached) {
            const n = instantiate(cached);
            n.name = id;
            ModelFactory._applyMeta(n, meta);
            return n;
        }
        // 2) 程序化回落
        const node = ModelFactory._createProcedural(id, kind);
        ModelFactory._applyMeta(node, meta);
        // 3) 异步尝试加载真实模型，成功后替换
        if (meta && !ModelFactory._missing.has(id) && !ModelFactory._loading.has(id)) {
            ModelFactory._tryLoad(id, meta, kind);
        }
        return node;
    }
    static _createProcedural(id, kind) {
        switch (kind) {
            case 'building': return ProceduralMeshFactory.buildBuilding(id);
            case 'prop': return ProceduralMeshFactory.buildProp(id);
            case 'character':
            case 'unit':
            default: return ProceduralMeshFactory.buildCharacter(id);
        }
    }
    static _applyMeta(node, meta) {
        if (!meta)
            return;
        const s = meta.scale || 1;
        node.setScale(node.scale.x * s, node.scale.y * s, node.scale.z * s);
        const p = node.position;
        node.setPosition(p.x, p.y + (meta.yOffset || 0), p.z);
        // 挂 LOD 控制器（距离远了隐藏细节/整体）
        let lod = node.getComponent(LodController);
        if (!lod)
            lod = node.addComponent(LodController);
        lod.objectHeight = meta.height || 1.7;
    }
    /** 尝试加载真实模型（Prefab 优先，其次 Mesh） */
    static _tryLoad(id, meta, kind) {
        ModelFactory._loading.add(id);
        const path = meta.path;
        resources.load(path, Prefab, (err, prefab) => {
            ModelFactory._loading.delete(id);
            if (!err && prefab) {
                const inst = instantiate(prefab);
                ModelFactory._cache.set(id, inst);
                Logger.i('已载入模型资源：', path);
                ModelFactory._swapInstances(id, kind);
                return;
            }
            // 回落尝试 Mesh
            resources.load(path, Mesh, (err2, mesh) => {
                if (!err2 && mesh) {
                    const n = new Node(id);
                    n.layer = 1 << 30;
                    applyMesh(n, mesh, 'loess');
                    ModelFactory._cache.set(id, n);
                    Logger.i('已载入网格资源：', path);
                    ModelFactory._swapInstances(id, kind);
                }
                else {
                    ModelFactory._missing.add(id);
                    Logger.d('未找到模型资源，使用程序化低模：', path);
                }
            });
        });
    }
    /**
     * 资源加载完成后，把场景中已存在的程序化实例替换为真实模型。
     * 通过节点名匹配（程序化实例根节点 name === id）。
     */
    static _swapInstances(id, kind) {
        const ctx = GameContext.I;
        const world = ctx.systems && ctx.systems.world ? ctx.systems.world : null;
        if (!world || !world.worldRoot)
            return;
        const template = ModelFactory._cache.get(id);
        if (!template)
            return;
        const stack = [world.worldRoot];
        let swapped = 0;
        while (stack.length > 0) {
            const n = stack.pop();
            if (n.name === id && n.getComponent(ModelSwapTag) === null) {
                const inst = instantiate(template);
                inst.name = id;
                inst.layer = n.layer;
                inst.setPosition(n.position);
                inst.setRotation(n.rotation);
                inst.setScale(n.scale);
                inst.parent = n.parent;
                inst.addComponent(ModelSwapTag);
                n.destroy();
                swapped++;
                continue;
            }
            for (const c of n.children)
                stack.push(c);
        }
        if (swapped > 0)
            Logger.i('模型替换完成：', id, swapped, '处');
        void kind;
    }
    /** 清空缓存（切换场景时） */
    static clearCache() {
        ModelFactory._cache.forEach((n) => n.destroy());
        ModelFactory._cache.clear();
        ModelFactory._loading.clear();
        ModelFactory._missing.clear();
        ModelFactory._ready = false;
    }
    /** 统计：已用真实模型 / 程序化回落 */
    static stats() {
        return { real: ModelFactory._cache.size, fallback: ModelFactory._missing.size };
    }
}
ModelFactory._cache = new Map(); // 已加载的 Prefab 实例模板
ModelFactory._loading = new Set();
ModelFactory._missing = new Set(); // 已知缺失，避免反复请求
ModelFactory._meta = new Map();
ModelFactory._root = 'models/';
ModelFactory._ready = false;
const { ccclass } = _decorator;
/** 标记：该节点已由真实模型替换，避免重复替换 */
let ModelSwapTag = class ModelSwapTag extends Component {
};
ModelSwapTag = __decorate([
    ccclass('ModelSwapTag')
], ModelSwapTag);
export { ModelSwapTag };
/** 便捷：创建一个空的世界节点 */
export function newWorldNode(name, pos) {
    const n = new Node(name);
    n.layer = 1 << 30;
    if (pos)
        n.setPosition(pos);
    return n;
}
