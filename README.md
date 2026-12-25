# 持械入明

竖屏 3D 边塞生存 SLG。崇祯元年冬，五人现代特战小队携少量枪械穿越至北边一座破败卫所。
收流民 → 屯田囤粮 → 修寨筑堡 → 训练乡勇 → 改良本土军械 → 事件抉择 → 守城战斗。

- 引擎：Cocos Creator **3.8.8**，TypeScript
- 平台：H5（`web-mobile`）/ 微信小游戏（`wechatgame`），竖屏 750×1334
- 美术：3D 写实比例、明代北方边塞建筑形制、PBR 低模、苍凉黄土色调
- 运行依赖：**零美术资源**——模型在运行时程序化生成，UI 全部由 Graphics + Label 绘制，包体极小

---

## 一、快速开始

```bash
npm install            # 安装类型定义、tsc、esbuild、jsdom（仅开发期，不参与构建）
npm run gen:project    # 生成确定性 .meta 与 assets/scenes/Main.scene
npm run check          # 类型检查 + 配置表校验 + 逻辑冒烟测试
npm run preview        # 浏览器里直接玩逻辑预览（见下）
```

然后用 Cocos Creator 3.8.8 打开本目录，打开场景 `assets/scenes/Main.scene`，点击预览。

> 场景缺失也可直接运行：`boot/AutoBoot.ts` 是 importAsPlugin 插件脚本，
> 检测到场景里没有 `GameBootstrap` 时会在运行时自动搭建相机、世界根与画布。

---

## 一点五、浏览器图形化预览（无需安装 Cocos Creator）

```bash
npm run preview        # 构建并在 http://localhost:5173 起服务
npm run preview:test   # 无界面冒烟测试：在 Node 中跑真实系统，27 项断言
npm run preview:gfx    # 图形层校验：jsdom 中真实绘制并模拟操作，83 项断言
```

预览是一个**完整的图形化游戏**，按《率土之滨》的做法实现——**地图即界面**，而不是地图当背景、
玩法靠文字列表。

### 地图就是操作界面

| 手势 | 结果 |
|---|---|
| 点建筑 | 就地弹出**环形操作盘**，图标即动作：聚义堂→内政，铁匠铺→军械，校场→编练，医馆→医治，马市→交易，粮仓→配给，哨楼→远望，寨门→守门，招流所→收流民 |
| 点空地 | 直接弹出**营造轮盘**，列出该地块此刻真能造的东西与造价，点图标即开工——不必先进入营造模式 |
| 点人物 | 交谈 / 接任务 / 查看好感 |
| 点小队或乡勇 | 行军 / 驻守 / 开火；选「行军」后再点地图任意处即定落点，部队**真的走过去**，地面拉出虚线与落旗 |
| 点敌军 | 查看敌情 / 小队齐射 / 守城结算 |
| 拖动 · 双指缩放 · Shift 拖动旋转 · 双击复位 | 三级视野：寨内 / 寨周 / 十里；点右上小地图直接移视角 |

### 画面内容

- **地形**　黄土高原高度场：寨内平整、寨外山峁、北面沟壑、西河滩、东山坡、南面官道；按坡度明暗着色，随四季换色
- **城池**　夯土寨墙（版筑层理 + 垛口，随科技升级为石堡）、寨门与门楼、四座敌台哨楼；23 种建筑各有独立等距模型
- **浮标牌**　每栋建筑头上挂名称、等级、营造进度条与耐久条；营造模式下空地浮出「可造」地契牌
- **人物**　明军赤褐、小队作训服、后金蓝黑、流民灰褐、货郎、僧；步骑区分且骑兵有马；兵器按兵种区分
- **战斗**　敌军自出兵点列队杀来，红色虚线行军箭头，墙上齐射箭矢、小队枪口焰与硝烟、伤亡飙血、寨门掉血
- **战争迷雾**　寨内常亮，寨外随哨楼与巡逻逐步揭开，可开关
- **昼夜**　按时辰调色，夜间冷蓝压暗、寨门双篝火投光、各家炊烟

### 界面

左上寨名年号时辰，顶部六项资源与人口士气声望乡勇视野，右上**常驻全局弹药计数**，
右下**圆形指令图标盘**（营造/科技/军械/人口/小队/日志）为矢量图标而非文字页签，
底部时间推进，右侧视角按钮。面板一律以**图标网格**呈现；**科技画成真正的树**——分层、连线、
已得/可研/锁定三色，时代上限一目了然。

`preview/gfx/` 分层：`ModelBook`（模型簿，读 models.json，规范 id 与占地身高 LOD）·
`NpcBehavior`（人物行为 AI，复用工程里的 NpcStateMachine）· `Icons`（矢量图标库，画布与 DOM 共用字形）· `Projection`（斜俯视投影与拾取）·
`Palette`（黄土配色与昼夜光照）· `IsoDraw`（等距绘制基元）· `Terrain`（地形高度场与田垄）·
`Buildings`（23 种建筑等距模型）· `Units`（人物、骑兵、兵器）· `Effects`（炊烟、火光、箭矢、枪焰、飘字、行军线）·
`Fog`（战争迷雾）· `MiniMap`（小地图）· `MapMenu`（环形操作盘）· `MapLabels`（浮标牌与行军落旗）·
`WorldRenderer`（绘制顺序、拾取、相机手势、帧循环）· `GameView`（把真实 `GameContext` 装配为场景，
并生成操作盘内容、执行行军与营造命令）。

### 界面不占地：物资收成图标，属性收成面板

竖屏本就窄，顶栏先前摊了四层：寨名牌、一整块弹药盒、六个「名称+数字+增减」的资源条、
一行「人口 / 士气 / 声望 / 乡勇 / 视野」的文字状态条。现改为：

- **顶栏只剩两排**。第一排是寨名牌与两枚小签（弹药、枪声），第二排是一排九枚图标，
  每枚 30×31 像素，只画图标与数字。原先单独成行的状态条整个撤掉。
- **图标是各画各的**，不是拿一个通用符号顶数：粮食是一穗垂粒的谷子，水源是一滴水，
  木料是两根码起、端面有年轮的原木，铁矿是两块摞着的锭，草药是一束扎起的药草，
  人口是一个人，乡勇是枪与盔，士气是哭笑之面，声望是星。增减以右上角升/降小三角与颜色表示。
  这九种字形由 `Icons.ts` 同一份图元同时供画布与 DOM 使用。
- **属性做成面板**。点寨名牌、任一物资图标或指令盘的「属性」，即开「寨中属性」：
  钱粮物资（名称、现有/上限、每时辰增减与余量条）、人丁与武备（人口/乡勇/在途流民/
  士气/口粮配给）、火器（各枪种余量、全局弹药、枪声及其引敌说明）、名望与形势
  （声望与名分、时辰季节、视野、敌情）。再点同一入口即收起。
- 顶栏可见文字由原先的一大片压到 41 字，且其中 28 个是必须显示的数字——
  物资名、属性名与说明词一个都不留在顶栏，校验脚本对此有专门断言。

### 名牌与操作盘互不相压

地图上每栋建筑头顶悬着「名称 + 等级 + 耐久 / 营造进度」的浮标牌，点建筑或空地则就地弹出
环形操作盘。二者原先各画各的，于是「灰瓦民居」「水坊」「马市货栈」这些牌压在操作盘的圆环上，
名牌彼此也互相叠。现改为三方互让：

- **名牌之间做真正的避让**。落牌前先量出牌面尺寸，再依次试八个落点（原位 / 上移 / 再上移 /
  下移 / 左右错开及其上移版），取第一个与已落名牌不相撞的；实在无处可落则宁可不画。
  选中的、敌军的、建筑的牌优先落位，可造空地等次要牌让路。
- **操作盘打开时，名牌让开**。操作盘给出自己的圆形范围与每枚棋子连同其名称标签的矩形，
  名牌落位时绕开这些区域，并整体压暗至 45%，视线自然收拢到操作盘上。
- **名称题签移到环外**。环内净空只有 36px，「空地 · 寨缘」这样的六字题签排出来有 96px 宽，
  放在圆心必然压住两侧棋子。故圆心只留一枚「收起」小钮，题签改置于环外下沿
  （贴到底边则改到上沿）。
- 贴近屏幕四缘时同样逐一验算。

### 操作盘的环绕机制

先前棋子并非绕成一圈，而是挤在一段不足整圈的弧上：五枚只占 142°，
相邻圆心仅差 38px，而每枚直径 52px，于是棋子彼此相叠；名称又外挂于棋子之下，
跟着一起叠。现改为真正的环绕：

- **均布一整圈**。首枚在正上，其余各隔 2π/n 顺时针排开，三项是三项的排法，
  八项是八项的排法，不再挤作一堆。
- **半径按数量自动算够**。相邻圆心弦长 2R·sin(π/n) 须不小于 2·棋子半径 + 间隙，
  由此反解出半径；故一至八项皆留得出空隙，实测最小间隙 7px。
- **名称收进棋子之内**，图标居上、名称居下，名长则先缩字后截断，总以不出棋子为要。
  名称既在棋子内，便不存在相邻名称相叠这回事。
- **贴边时整环平移**。不可按「锚点距边缘多远」去压小圆环——那样环会被压扁、
  棋子重新相触；亦不可逐枚夹取——那会把边上的棋子推进来与邻枚相叠。
  现改为保持环的自然大小，贴边时把整环平移进来，环内秩序不乱。
- 只有画布本身太小才缩小棋子，与锚点位置无关。

顺带修好一处旧病：`MapLabels` 这套带等级、耐久条与图标的名牌系统早已写好，却**从未被调用过**，
画面上一直是渲染器里就地画一行裸字的简陋实现，且毫无避让。现已接上，并改为逐帧取最新数据，
使等级、耐久与营造进度的变化即时反映到牌面。

### 与工程对齐：模型、战术、行为 AI 都是同一套

图形预览不是另写一套，而是直接吃工程里的同一份定义：

| 来源 | 预览如何用 |
|---|---|
| `config/models.json` | `gfx/ModelBook.ts` 载入全部 67 个模型（建筑 23 / 人物 15 / 兵种 20 / 道具 9）。画面上的 id、占地、身高、`lodDistances`、`cullDistance` 一律以此为准，与工程侧 `ModelFactory` 生成的模型同尺寸；旧名（`militia_*`、`villager`、`npc`）统一归一到规范 id |
| `config/npcs.json` 的 `model` 字段 | 人物模型直接取用：铁牛是 `npc_smith`、额尔赫是 `npc_jinchief`，十五种各有服色、首服与随身器物，不再是一个通用「NPC」 |
| `battle/TacticsSystem.ts` | **直接复用**（该文件零 `cc` 依赖）。守城时的据守 / 齐射 / 点火 / 出寨逆袭 / 热兵器射击 / 退守内寨，其冷却、箭矢与木料消耗、枪声噪声、修饰系数全部来自 `config/squad.json` 的 `tactics` 表，与 Creator 里 `BattleHUD` 同一套规则；`preview/battle-adapter.ts` 只把 3D 战斗执行换成图形演出与真实数值结算 |
| `npc/NpcStateMachine.ts` | **直接复用**。地图上人物的空闲 / 劳作 / 巡逻 / 警戒 / 逃跑 / 战斗六态，判据取自 `config/npcs.json` 的 `schedulePresets` 与 `behavior`（警戒半径、逃跑士气线、胆气线、劳作与巡逻半径），状态并写回 `state.npcs[].behavior`，任务与事件所见一致 |

守城不再是「一键自动结算」：画面上的每一名敌军都有取自 `enemies.json` 的真实血量，
弓弩、齐射、壕沟火、逆袭、排枪按绝对血量结算伤害并按护甲减免，先伤逼近寨门者；
寨门与内寨耐久真实下降，敌军尽殁则胜、内寨破则败。开枪的代价也照硬规则来——
每一发都从全局弹药里扣掉，枪声会提升袭扰强度并引来更多敌军，`specials` 表里的「枪声」
常驻显示在弹药盒下方。

### 此前够不着、现已接进图形玩法的逻辑

- **战术系统**六种，带冷却、箭矢与木料消耗，攻城时以战术盘呈现
- **多结局**：新增「大势」面板，列出扶明 / 割据 / 出海 / 覆灭四条路的进度与尚缺条件，数据来自 `ending.evaluateAll()` 与 `progressOf()`
- **四方归属**：明廷 / 后金 / 流民 / 商帮的好感与名分（`renown.faction` / `factionText` / `levelDesc`）
- **兵种克制**：军械面板显示各兵种所克与所畏（取自 `units.json` 的 `counters` / `weakTo`），攻城时并列出当面敌军的兵种构成
- **任务链**：接取后显示当前步骤与步骤进度，可复命者另行标出
- **好感层级**：以 `npcs.json` 的 `affinityLevels`（敌视 / 冷淡 / 寻常 / 亲近 / 生死相托）呈现，不再是一个裸数字
- **人物能力与死亡连锁**：各人最擅长之能取自 `stats`，亡故者显示死因与连锁项数

因为 `systems/` 与 `data/` 零引擎依赖，预览中跑的时间推进、资源结算、流民收留、营造队列、科技研制、
乡勇编练、弹药扣减、事件抽取与分支、任务进度、袭扰调度与守城结算、四结局判定，全部是游戏本体逻辑；
环形操作盘上每一项能不能点、为何点不了，都来自 `building.optionsForSlot()`、`tech.listAll()`、
`ammo.totalLeft()`、`wave.compose` 等真实接口，不写死在界面里。

预览**不含** Cocos 侧实现：3D 场景、自建导航面、NPC 状态机与 `battle/` 即时战斗仍需在
Creator 3.8.8 中打开工程预览。预览中的守城以 `BattleSystem.autoResolve()` 结算数值，表现层单独演出。
`preview/` 仅供开发期验证，不参与小游戏构建。

## 二、目录结构（场景 / 脚本 / 配置 / 资源）

```
assets/
├── scenes/
│   └── Main.scene                 # 主场景（gen:project 生成，勿手改）
│       ├ MainCamera(Camera)       # 竖屏斜俯视，运行时挂 CameraRig + SelectionController
│       ├ Canvas(UITransform+Canvas+Widget)
│       │   └ UICamera(Camera)     # UI_2D 层专用相机
│       ├ World                    # 3D 世界容器，运行时由 WorldManager 填充
│       └ GameRoot(GameBootstrap)  # 唯一入口，持有 worldRoot / mainCamera / uiCanvas 引用
│
├── scripts/
│   ├── core/                      # 基础设施
│   │   ├── GameBootstrap.ts       # ★ 总引导：装配系统 → 建世界 → 起 UI → 每帧驱动
│   │   ├── GameContext.ts         # 显式服务容器（配置/状态/系统/总线/RNG/文案）
│   │   ├── EventBus.ts GameEvents.ts   # 全局事件总线与事件名常量
│   │   ├── GameState.ts StateFactory.ts# 存档数据结构与新局工厂
│   │   ├── ConfigLoader.ts        # 加载 18 张外置 JSON 并建立索引
│   │   ├── SaveSystem.ts          # localStorage 多槽位存档 / 自动存档 / 设置
│   │   ├── Random.ts ObjectPool.ts Logger.ts Platform.ts PerfManager.ts
│   │
│   ├── data/
│   │   └── ConfigTypes.ts         # ★ 全部配置表的 TS 类型（改表先改这里）
│   │
│   ├── systems/                   # 玩法系统（无引擎依赖的纯逻辑）
│   │   ├── TimeSystem.ts          # 时辰/日/季节/年号，时间倍速
│   │   ├── ResourceSystem.ts      # 粮食·水源·木料·铁矿·草药·人口·士气
│   │   ├── PopulationSystem.ts    # 流民收留、丁壮、逃亡、口粮配给
│   │   ├── BuildingSystem.ts      # 篱笆→夯土墙→石堡 建筑链与营造队列
│   │   ├── TechSystem.ts          # 防御/农事/军械/民政四支科技树（上限＝明代手工业）
│   │   ├── MilitarySystem.ts      # 乡勇编练、战力、箭矢与土炮
│   │   ├── AmmoSystem.ts          # ★ 全局弹药计数（不可再生，只在此处扣减）
│   │   ├── RenownSystem.ts        # 声望与明/金/流民/商旅四方势力
│   │   ├── ModifierSystem.ts      # 修饰器：建筑/科技/NPC 加成统一生效点
│   │   ├── ConditionEvaluator.ts  # ★ 统一条件解释器（all/any/not + 十余种原子条件）
│   │   ├── EffectApplier.ts       # ★ 统一效果解释器（硬规则：拒绝任何正向弹药补给）
│   │   ├── EventSystem.ts         # 随机事件抽取、冷却、权重、分支
│   │   ├── QuestSystem.ts         # 任务链、进度、失败、奖励
│   │   ├── EndingSystem.ts        # 扶明 / 割据 / 出海 / 覆灭 四结局判定
│   │   └── BattleSystem.ts        # 袭扰调度、波次、寨门与内寨耐久
│   │
│   ├── nav/                       # 自建导航（Creator 3.8.8 无内置 NavMesh API）
│   │   ├── GridBuilder.ts NavMeshBuilder.ts   # 栅格 → 凸多边形导航面
│   │   ├── PathFinder.ts          # A* + 漏斗算法
│   │   ├── NavMeshAgent.ts NavMeshObstacle.ts # 代理与动态障碍（建筑落成即重新烘焙）
│   │   └── NavMeshService.ts      # 烘焙调度、分块重建
│   │
│   ├── world/                     # 3D 表现层
│   │   ├── WorldManager.ts        # ★ 建世界：地形/寨墙/建筑/光照/选择/画质
│   │   ├── TerrainBuilder.ts      # 黄土沟壑地形 + 地面射线
│   │   ├── CampLayout.ts          # 由 map.json 推导槽位、墙段、出生点、集结位
│   │   ├── ModelFactory.ts        # 优先加载 resources/models/<id> 预制，缺失则程序化低模
│   │   ├── ProceduralMeshFactory.ts MaterialLibrary.ts   # 程序化网格与 PBR 材质（黄土色调）
│   │   ├── CameraRig.ts           # 单指拖动旋转、双指缩放、双击复位
│   │   ├── ChunkLoader.ts         # 分批加载与视距剔除（包体与性能控制）
│   │   ├── DayNightSky.ts         # 昼夜与四季光照、雾色
│   │   └── SelectionController.ts # 点击拾取建筑 / NPC / 地面
│   │
│   ├── npc/                       # NPC 系统
│   │   ├── NpcSystem.ts NpcFactory.ts NpcAgent.ts
│   │   ├── NpcStateMachine.ts NpcStates.ts   # 空闲/工作/巡逻/警戒/逃跑/战斗/休息/远行
│   │   ├── NpcSchedule.ts         # 按作息表在导航面上移动
│   │   ├── DialogueRunner.ts      # 对话树推进
│   │   └── WanderSpawner.ts       # 流民、货郎、溃卒、僧侣等流动 NPC
│   │
│   ├── battle/                    # 即时战斗
│   │   ├── BattleManager.ts       # ★ 战斗总控：布阵、指挥、结算
│   │   ├── UnitAgent.ts UnitFactory.ts        # 乡勇 / 敌军 / 小队单位
│   │   ├── CombatResolver.ts ProjectileSystem.ts   # 伤害结算与箭矢弹道
│   │   ├── TrapSystem.ts          # 壕沟、拒马、陷坑
│   │   ├── FirearmSystem.ts       # ★ 火器：唯一消耗弹药处，枪声吸引敌军
│   │   └── TacticsSystem.ts       # 坚守/齐射/火障/逆袭/开火/退守
│   │
│   ├── ui/                        # 全部界面（Graphics + Label 绘制，无图片资源）
│   │   ├── UIRoot.ts UITheme.ts UIFactory.ts UIPanel.ts ToastLayer.ts
│   │   ├── HUDPanel.ts BattleHUD.ts MainMenuPanel.ts LoadingPanel.ts
│   │   ├── BuildPanel.ts TechPanel.ts PopulationPanel.ts MilitaryPanel.ts
│   │   ├── NpcPanel.ts SquadPanel.ts LogPanel.ts SettingsPanel.ts SavePanel.ts
│   │   └── EventDialog.ts DialogueDialog.ts EndingPanel.ts GameOverPanel.ts ConfirmDialog.ts
│   │
│   ├── audio/
│   │   ├── AudioSynth.ts          # WebAudio 合成（无音频文件依赖）
│   │   └── AudioManager.ts        # 事件→音效绑定，昼夜/战斗/结局音乐
│   │
│   └── boot/
│       └── AutoBoot.ts            # importAsPlugin 兜底引导
│
└── resources/
    ├── config/                    # ★ 全部玩法数据，外置 JSON，改表即改玩法
    │   ├── balance.json           # 时间/开局/消耗/士气/人口/营造/科技/弹药/战斗/存档/结局/性能
    │   ├── resources.json         # 7 种资源与 4 方势力
    │   ├── buildings.json         # 23 种建筑（墙链 palisade→earth_wall→stone_fort）
    │   ├── techs.json             # 16 项科技，eraCap = ming_handicraft（明代手工业）
    │   ├── units.json             # 长枪/刀牌/弓/弩/土炮/新募乡勇
    │   ├── squad.json             # 5 名队员、枪械、弹药池（84/36/20）、6 种战术
    │   ├── enemies.json waves.json# 后金与流寇 9 类敌军、9 种袭扰波次
    │   ├── npcs.json              # 9 名固定 NPC + 5 类流动 NPC + 6 套作息
    │   ├── dialogues.json         # 55 个对话节点
    │   ├── quests.json            # 14 条任务链
    │   ├── events.json            # 33 个随机事件（含分支与后果）
    │   ├── endings.json           # 四结局条件、优先级、评分
    │   ├── names.json             # 姓名库
    │   ├── locale.zh.json         # 全部界面文案（代码中不硬编码中文）
    │   ├── models.json            # 模型登记：有预制用预制，无则程序化低模
    │   ├── map.json               # 世界尺度、20 个建筑槽位、8 段墙位、4 个出兵点、光照配色
    │   └── audio.json             # 33 个合成音效 + 5 段音乐 + 事件绑定
    │
    ├── models/                    # 可选：放入与 models.json 同名的 .prefab 即自动替换程序化模型
    └── textures/                  # 可选：黄土/灰瓦/夯土贴图（已按平台配置压缩）
```

---

## 三、硬性规则（已在代码与配置校验中强制）

| 规则 | 实现位置 |
|---|---|
| 崇祯初年北方边塞、卫所破败、后金袭扰、流民四起 | `map.json` 地形与配色、`waves.json`、`events.json` |
| 五人现代特战小队 | `squad.json` `squad.length === 5`（校验器强制） |
| 弹药总量固定、不可再生、打完永久作废 | `AmmoSystem` 唯一扣减点；`EffectApplier` 拒绝任何正向 ammo 效果；校验器检查 `nonRenewable === true` 且无正值补给 |
| 枪是底牌不是手段 | 枪声 `addNoise` → 吸引敌军并提高袭扰强度；火器默认不自动开火，需玩家授权 |
| 科技上限 ≤ 明代手工业 | `balance.tech.eraCap = ming_handicraft`，越级科技必须标记 `isEraLimit`（校验器强制） |
| 弓弩陷阱优先、热武器有代价 | `TacticsSystem` 中 `firearm` 战术消耗弹药 + 噪声 + 士气代价 |
| 竖屏斜俯视、触控、轻微旋转缩放 | `CameraRig`、`designResolution 750×1334`、微信 `orientation: portrait`（校验器强制） |
| 存档含全部进度/资源/NPC 状态/弹药数 | `SaveSystem` + `GameStateData` |

---

## 四、校验体系

| 命令 | 作用 |
|---|---|
| `npm run check:types` | `tsc` 对 `assets/scripts` 全量类型检查（`@cocos/creator-types@3.8.8`） |
| `npm run validate:config` | 18 张表的交叉引用、地图越界、效果与条件类型、文案键完整性、硬性规则自检 |
| `npm run preview:test` | Node 中启动真实系统模拟一局，27 项断言：营造/研制/编练耗时、弹药单调不增、拒绝正向补给、事件与袭扰触发、四结局可求值、存档往返 |
| `npm run preview:gfx` | jsdom 中执行图形化预览并模拟真实点击与画布轻点，166 项断言：地形/建筑/人物/迷雾/小地图真的画出来、投影可逆、点建筑弹环形操作盘且菜单项来自真实系统、点空地弹营造轮盘并能真的开工、点地图下达行军后部队真的走过去、科技画成真正的树、敌军来袭与守城演出、顶栏不出现任何物资与属性名称、九枚物资图标各有其形、点寨名牌与物资图标皆能打开「寨中属性」面板、**名牌之间互不遮挡、操作盘打开时名牌让开其圆环与棋子、名称题签不压棋子且移出环外**、四种视口、存读档还原资源与弹药、重开回到第 1 日、全程无非法画布参数 |

`npm run check` 串起前三项，任一失败即退出码非零。

---

## 五、扩展方式

- **改数值**：直接改 `assets/resources/config/*.json`，无需动代码。
- **加事件**：在 `events.json` 追加一项，用 `conditions` / `choices[].effects` 表达逻辑；
  条件与效果类型见 `systems/ConditionEvaluator.ts` 与 `systems/EffectApplier.ts`，
  两者都支持 `all` / `any` / `not` 组合，条件可写简写式 `{ "all": [...] }`。
- **加 NPC**：`npcs.json` 定义属性、作息、任务、死亡连锁；模型缺省时用程序化低模。
- **加模型**：把 `.prefab` 放进 `assets/resources/models/` 并在 `models.json` 登记同名 id，
  `ModelFactory` 会优先使用它，找不到就退回程序化低模。
- **换语言**：复制 `locale.zh.json` 为 `locale.<lang>.json`，代码只引用 key。

改完执行 `npm run check`，配置表的交叉引用、文案完整性、硬性规则会被一并校验。

---

## 六、性能与包体

- 三档画质（`balance.performance.qualityLevels`）：像素比、视距、阴影、同屏代理数、LOD 偏置、粒子比例
- `PerfManager` 采样平均帧率自动升降档；`Platform.applyRenderScale` 限制物理像素画布尺寸
- `ChunkLoader` 分块加载与视距剔除；建筑落成后仅重建局部导航面
- 纹理压缩配置见 `settings/v2/packages/builder.json` 的 `textureCompressConfig`
  （微信 `etc_rgb` / `etc_rgba`，H5 `webp`），模型低模化、无骨骼动画与蒙皮贴图
- 工程不含任何图片 / 模型 / 音频文件，源码即全部资源

---

## 七、操作

| 操作 | 效果 |
|---|---|
| 单指拖动 | 旋转视角（可在设置中关闭） |
| 双指捏合 | 缩放 |
| 双击 | 复位视角 |
| 点按建筑 / NPC / 地面 | 选择 |
| 空格 | 暂停 / 继续（桌面） |
| 1 / 2 / 3 | 时间倍速 ×1 / ×2 / ×4（桌面） |

底部八格：营造 · 科技 · 人口 · 军械 · 人物 · 小队 · 日志 · 存档。
顶栏常驻**全局弹药计数**，弹药一栏永不隐藏。
