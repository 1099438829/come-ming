/**
 * tools/gen-project.mjs
 * ---------------------------------------------------------------------------
 * 1. 为 assets/ 下所有资源生成确定性 .meta（uuid 由路径推导，重新生成不会漂移）
 * 2. 生成 assets/scenes/Main.scene（竖屏 3D 场景：主相机 + Canvas/UI相机 + GameRoot）
 * 3. 写入 settings/v2/packages/scene.json 的当前场景
 *
 * 用法：npm run gen:project   （或 node tools/gen-project.mjs）
 * ---------------------------------------------------------------------------
 */
import { readdirSync, statSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uuidFromPath, compressUuid, objectIdFromPath } from './lib/uuid.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const BOOT_SCRIPT = 'assets/scripts/core/GameBootstrap.ts';
const SCENE_PATH = 'assets/scenes/Main.scene';

/* -------------------------------------------------------------------------- */
/* 1. .meta 生成                                                              */
/* -------------------------------------------------------------------------- */

/** 各类型资源的 .meta 模板（字段与 Cocos Creator 3.8.x 导入器一致）。 */
function metaFor(relPath, isDir) {
    const uuid = uuidFromPath(relPath);
    if (isDir) {
        return {
            ver: '1.2.0', importer: 'directory', imported: true, uuid, files: [], subMetas: {},
            userData: { compressionType: {}, isRemoteBundle: {} },
        };
    }
    if (relPath.endsWith('.ts')) {
        const moduleId = 'project:///' + relPath.replace(/\.ts$/, '.js');
        const isPlugin = relPath.endsWith('boot/AutoBoot.ts');
        return {
            ver: '4.0.24', importer: 'typescript', imported: true, uuid, files: [], subMetas: {},
            userData: isPlugin
                ? { importAsPlugin: true, loadPluginInWeb: true, loadPluginInNative: true, loadPluginInEditor: false, moduleId, importerSettings: 4, simulateGlobals: [] }
                : { importAsPlugin: false, moduleId, importerSettings: 4, simulateGlobals: [] },
        };
    }
    if (relPath.endsWith('.json')) {
        return { ver: '2.0.1', importer: 'json', imported: true, uuid, files: ['.json'], subMetas: {}, userData: {} };
    }
    if (relPath.endsWith('.scene')) {
        return { ver: '1.1.50', importer: 'scene', imported: true, uuid, files: ['.json'], subMetas: {}, userData: {} };
    }
    if (relPath.endsWith('.md')) {
        return null; // 说明文档不生成 meta（放 resources 外时不导入；此处统一跳过）
    }
    return { ver: '1.0.0', importer: '*undefined', imported: true, uuid, files: [], subMetas: {}, userData: {} };
}

function walk(dir, out = []) {
    for (const name of readdirSync(dir).sort()) {
        const full = join(dir, name);
        const st = statSync(full);
        if (name.startsWith('.')) continue;
        out.push({ full, isDir: st.isDirectory() });
        if (st.isDirectory()) walk(full, out);
    }
    return out;
}

let metaCount = 0;
for (const item of walk(ASSETS)) {
    const relPath = relative(ROOT, item.full).replace(/\\/g, '/');
    if (relPath.endsWith('.meta')) continue;
    const meta = metaFor(relPath, item.isDir);
    if (!meta) continue;
    const metaFile = item.full + '.meta';
    const text = JSON.stringify(meta, null, 2) + '\n';
    if (!existsSync(metaFile) || readFileSync(metaFile, 'utf8') !== text) {
        writeFileSync(metaFile, text);
        metaCount++;
    }
}

/* -------------------------------------------------------------------------- */
/* 2. Main.scene 生成                                                         */
/* -------------------------------------------------------------------------- */

const sceneUuid = uuidFromPath(SCENE_PATH);
const bootUuid = uuidFromPath(BOOT_SCRIPT);
const bootType = compressUuid(bootUuid, false);   // 场景内自定义组件的 __type__

const oid = (suffix) => objectIdFromPath(SCENE_PATH, suffix);
const vec3 = (x, y, z) => ({ __type__: 'cc.Vec3', x, y, z });
const vec4 = (x, y, z, w) => ({ __type__: 'cc.Vec4', x, y, z, w });
const quat = (x, y, z, w) => ({ __type__: 'cc.Quat', x, y, z, w });
const color = (r, g, b, a) => ({ __type__: 'cc.Color', r, g, b, a });
const id = (n) => ({ __id__: n });

/**
 * 场景对象数组布局（顺序即 __id__ 下标，改动需同步）：
 *  0 SceneAsset / 1 Scene / 2 MainCamera节点 / 3 Camera组件 / 4 Canvas节点
 *  5 UITransform / 6 Canvas组件 / 7 Widget / 8 UICamera节点 / 9 Camera组件
 * 10 World节点 / 11 GameRoot节点 / 12 GameBootstrap组件 / 13 PrefabInfo
 * 14 SceneGlobals / 15 AmbientInfo / 16 ShadowsInfo / 17 SkyboxInfo / 18 FogInfo
 * 19 OctreeInfo / 20 SkinInfo / 21 LightProbeInfo / 22 PostSettingsInfo
 */
const scene = [
    { __type__: 'cc.SceneAsset', _name: 'Main', _objFlags: 0, __editorExtras__: {}, _native: '', scene: id(1) },
    {
        __type__: 'cc.Scene', _name: 'Main', _objFlags: 0, __editorExtras__: {}, _parent: null,
        _children: [id(2), id(10), id(11)], _active: true, _components: [], _prefab: id(13),
        _lpos: vec3(0, 0, 0), _lrot: quat(0, 0, 0, 1), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 1073741824, _euler: vec3(0, 0, 0), autoReleaseAssets: false, _globals: id(14), _id: sceneUuid,
    },
    /* ---- 3D 主相机：竖屏斜俯视角 ---- */
    {
        __type__: 'cc.Node', _name: 'MainCamera', _objFlags: 512, __editorExtras__: {}, _parent: id(1),
        _children: [], _active: true, _components: [id(3)], _prefab: null,
        _lpos: vec3(0, 26, 22), _lrot: quat(-0.42261, 0, 0, 0.90631), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 1073741824, _euler: vec3(-50, 0, 0), _id: oid('MainCamera'),
    },
    {
        __type__: 'cc.Camera', _name: '', _objFlags: 0, __editorExtras__: {}, node: id(2), _enabled: true, __prefab: null,
        _projection: 0, _priority: 0, _fov: 45, _fovAxis: 0, _orthoHeight: 10, _near: 0.5, _far: 260,
        _color: color(96, 82, 66, 255), _depth: 1, _stencil: 0, _clearFlags: 7,
        _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 },
        _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 1073741824,
        _targetTexture: null, _cameraType: -1, _trackingType: 0, _id: oid('MainCameraComp'),
    },
    /* ---- UI 画布（竖屏 750x1334） ---- */
    {
        __type__: 'cc.Node', _name: 'Canvas', _objFlags: 512, __editorExtras__: {}, _parent: id(1),
        _children: [id(8)], _active: true, _components: [id(5), id(6), id(7)], _prefab: null,
        _lpos: vec3(375, 667, 0), _lrot: quat(0, 0, 0, 1), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 33554432, _euler: vec3(0, 0, 0), _id: oid('Canvas'),
    },
    {
        __type__: 'cc.UITransform', _name: 'Canvas<UITransform>', _objFlags: 0, __editorExtras__: {}, node: id(4),
        _enabled: true, __prefab: null, _contentSize: { __type__: 'cc.Size', width: 750, height: 1334 },
        _anchorPoint: { __type__: 'cc.Vec2', x: 0.5, y: 0.5 }, _id: oid('CanvasUITransform'),
    },
    {
        __type__: 'cc.Canvas', _name: 'Canvas<Canvas>', _objFlags: 0, __editorExtras__: {}, node: id(4),
        _enabled: true, __prefab: null, _cameraComponent: id(9), _alignCanvasWithScreen: true, _id: oid('CanvasComp'),
    },
    {
        __type__: 'cc.Widget', _name: '', _objFlags: 0, __editorExtras__: {}, node: id(4), _enabled: true, __prefab: null,
        _alignFlags: 45, _target: null, _left: 0, _right: 0, _top: 0, _bottom: 0, _horizontalCenter: 0,
        _verticalCenter: 0, _isAbsLeft: true, _isAbsRight: true, _isAbsTop: true, _isAbsBottom: true,
        _isAbsHorizontalCenter: true, _isAbsVerticalCenter: true, _originalWidth: 0, _originalHeight: 1334,
        _alignMode: 2, _lockFlags: 45, _id: oid('CanvasWidget'),
    },
    {
        __type__: 'cc.Node', _name: 'UICamera', _objFlags: 512, __editorExtras__: {}, _parent: id(4),
        _children: [], _active: true, _components: [id(9)], _prefab: null,
        _lpos: vec3(0, 0, 1000), _lrot: quat(0, 0, 0, 1), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 33554432, _euler: vec3(0, 0, 0), _id: oid('UICamera'),
    },
    {
        __type__: 'cc.Camera', _name: '', _objFlags: 0, __editorExtras__: {}, node: id(8), _enabled: true, __prefab: null,
        _projection: 0, _priority: 1073741824, _fov: 45, _fovAxis: 0, _orthoHeight: 667, _near: 1, _far: 2000,
        _color: color(0, 0, 0, 0), _depth: 1, _stencil: 0, _clearFlags: 7,
        _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 },
        _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 33554432,
        _targetTexture: null, _cameraType: -1, _trackingType: 0, _id: oid('UICameraComp'),
    },
    /* ---- 3D 世界容器（运行时由 WorldManager 填充） ---- */
    {
        __type__: 'cc.Node', _name: 'World', _objFlags: 512, __editorExtras__: {}, _parent: id(1),
        _children: [], _active: true, _components: [], _prefab: null,
        _lpos: vec3(0, 0, 0), _lrot: quat(0, 0, 0, 1), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 1073741824, _euler: vec3(0, 0, 0), _id: oid('World'),
    },
    /* ---- 游戏入口 ---- */
    {
        __type__: 'cc.Node', _name: 'GameRoot', _objFlags: 512, __editorExtras__: {}, _parent: id(1),
        _children: [], _active: true, _components: [id(12)], _prefab: null,
        _lpos: vec3(0, 0, 0), _lrot: quat(0, 0, 0, 1), _lscale: vec3(1, 1, 1), _mobility: 0,
        _layer: 1073741824, _euler: vec3(0, 0, 0), _id: oid('GameRoot'),
    },
    {
        __type__: bootType, _name: '', _objFlags: 0, __editorExtras__: {}, node: id(11), _enabled: true, __prefab: null,
        worldRoot: id(10), mainCamera: id(3), uiCanvas: id(4), _id: oid('GameBootstrapComp'),
    },
    { __type__: 'cc.PrefabInfo', root: null, asset: null, fileId: sceneUuid, instance: null, targetOverrides: null },
    {
        __type__: 'cc.SceneGlobals', ambient: id(15), shadows: id(16), _skybox: id(17), fog: id(18),
        octree: id(19), skin: id(20), lightProbeInfo: id(21), postSettings: id(22),
        bakedWithStationaryMainLight: false, bakedWithHighpLightmap: false,
    },
    {
        __type__: 'cc.AmbientInfo',
        _skyColorHDR: vec4(0.36, 0.4, 0.46, 1), _skyColor: vec4(0.36, 0.4, 0.46, 1), _skyIllumHDR: 18000, _skyIllum: 18000,
        _groundAlbedoHDR: vec4(0.42, 0.36, 0.28, 1), _groundAlbedo: vec4(0.42, 0.36, 0.28, 1),
        _skyColorLDR: vec4(0.36, 0.4, 0.46, 1), _skyIllumLDR: 0.8, _groundAlbedoLDR: vec4(0.42, 0.36, 0.28, 1),
    },
    {
        __type__: 'cc.ShadowsInfo', _enabled: true, _type: 0, _normal: vec3(0, 1, 0), _distance: 60, _planeBias: 1,
        _shadowColor: color(20, 16, 12, 128), _maxReceived: 4, _size: { __type__: 'cc.Vec2', x: 1024, y: 1024 },
    },
    {
        __type__: 'cc.SkyboxInfo', _envLightingType: 0, _envmapHDR: null, _envmap: null, _envmapLDR: null,
        _diffuseMapHDR: null, _diffuseMapLDR: null, _enabled: false, _useHDR: false, _editableMaterial: null,
        _reflectionHDR: null, _reflectionLDR: null, _rotationAngle: 0,
    },
    {
        __type__: 'cc.FogInfo', _type: 2, _fogColor: color(178, 158, 128, 255), _enabled: true, _fogDensity: 0.012,
        _fogStart: 40, _fogEnd: 190, _fogAtten: 4, _fogTop: 40, _fogRange: 1.4, _accurate: false,
    },
    {
        __type__: 'cc.OctreeInfo', _enabled: false, _minPos: vec3(-512, -512, -512), _maxPos: vec3(512, 512, 512), _depth: 8,
    },
    { __type__: 'cc.SkinInfo', _enabled: false, _blurRadius: 0.01, _sssIntensity: 3 },
    {
        __type__: 'cc.LightProbeInfo', _giScale: 1, _giSamples: 1024, _bounces: 2, _reduceRinging: 0, _showProbe: false,
        _showWireframe: false, _showConvex: false, _data: null, _lightProbeSphereVolume: 1,
    },
    { __type__: 'cc.PostSettingsInfo', _toneMappingType: 0 },
];

writeFileSync(join(ROOT, SCENE_PATH), JSON.stringify(scene, null, 2) + '\n');

/* -------------------------------------------------------------------------- */
/* 3. 场景设置：当前打开场景                                                    */
/* -------------------------------------------------------------------------- */
const sceneSettingPath = join(ROOT, 'settings/v2/packages/scene.json');
writeFileSync(sceneSettingPath, JSON.stringify({ __version__: '1.0.3', 'current-scene': sceneUuid }, null, 2) + '\n');

console.log('[gen-project] meta 更新:', metaCount, '个');
console.log('[gen-project] 场景:', SCENE_PATH, 'uuid =', sceneUuid);
console.log('[gen-project] GameBootstrap 组件 __type__ =', bootType, '(脚本 uuid ' + bootUuid + ')');
