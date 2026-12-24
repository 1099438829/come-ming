/**
 * boot/AutoBoot.ts
 * ---------------------------------------------------------------------------
 * 兜底引导：若主场景未挂载 GameBootstrap（例如用空场景直接预览），
 * 本组件会在运行时自动搭建相机、世界根、画布与 GameBootstrap，保证「开箱即跑」。
 *
 * 正常路径（推荐）：assets/scenes/Main.scene 已由 tools/gen-project.mjs 生成，
 * 其中 GameRoot 已挂 GameBootstrap 并持有 worldRoot/mainCamera/uiCanvas 引用，
 * 此时本组件检测到已有 GameBootstrap 便直接退出。
 * ---------------------------------------------------------------------------
 */
import {
    _decorator, Camera, Canvas, Color, Component, DirectionalLight, Node, Vec3,
    view, ResolutionPolicy, Layers, UITransform, Widget,
} from 'cc';
import { GameBootstrap } from '../core/GameBootstrap';
import { UITheme } from '../ui/UITheme';
import { Logger } from '../core/Logger';

const { ccclass } = _decorator;

@ccclass('AutoBoot')
export class AutoBoot extends Component {
    private _done = false;

    onLoad(): void {
        const existing = this.node.getComponent(GameBootstrap);
        if (existing) { this._done = true; return; }
        this._buildScene();
        this._done = true;
    }

    private _buildScene(): void {
        Logger.i('未检测到 GameBootstrap，自动搭建运行所需场景结构');
        const scene = this.node;

        const world = new Node('World');
        world.layer = Layers.Enum.DEFAULT;
        world.parent = scene;

        const camNode = new Node('MainCamera');
        camNode.layer = Layers.Enum.DEFAULT;
        camNode.parent = scene;
        const cam = camNode.addComponent(Camera);
        cam.projection = Camera.ProjectionType.PERSPECTIVE;
        cam.fov = 45;
        cam.near = 0.5;
        cam.far = 200;
        cam.clearColor = new Color(58, 50, 42, 255);
        cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        cam.visibility = Layers.Enum.DEFAULT;
        camNode.setPosition(new Vec3(0, 22, 20));
        camNode.lookAt(new Vec3(0, 0, 0));

        const lightNode = new Node('PreviewLight');
        lightNode.layer = Layers.Enum.DEFAULT;
        lightNode.parent = scene;
        lightNode.setRotationFromEuler(-48, 32, 0);
        const dl = lightNode.addComponent(DirectionalLight);
        dl.illuminance = 42000;
        dl.color = new Color(255, 236, 206, 255);

        view.setDesignResolutionSize(UITheme.designW, UITheme.designH, ResolutionPolicy.FIXED_WIDTH);
        const canvasNode = new Node('Canvas');
        canvasNode.layer = Layers.Enum.UI_2D;
        canvasNode.parent = scene;
        const tr = canvasNode.addComponent(UITransform);
        tr.setContentSize(UITheme.designW, UITheme.designH);
        const canvas = canvasNode.addComponent(Canvas);
        const widget = canvasNode.addComponent(Widget);
        widget.isAlignTop = true; widget.isAlignBottom = true;
        widget.isAlignLeft = true; widget.isAlignRight = true;
        widget.alignMode = Widget.AlignMode.ALWAYS;

        const uiCamNode = new Node('UICamera');
        uiCamNode.layer = Layers.Enum.UI_2D;
        uiCamNode.parent = scene;
        const uiCam = uiCamNode.addComponent(Camera);
        uiCam.projection = Camera.ProjectionType.ORTHO;
        uiCam.orthoHeight = UITheme.designH * 0.5;
        uiCam.near = 1;
        uiCam.far = 2000;
        uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        uiCam.visibility = Layers.Enum.UI_2D;
        uiCam.priority = 1;
        canvas.cameraComponent = uiCam;

        const root = new Node('GameRoot');
        root.layer = Layers.Enum.DEFAULT;
        root.parent = scene;
        const boot = root.addComponent(GameBootstrap);
        boot.worldRoot = world;
        boot.mainCamera = cam;
        boot.uiCanvas = canvasNode;
    }

    public get done(): boolean { return this._done; }
}
