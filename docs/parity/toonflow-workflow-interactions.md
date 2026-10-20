# Toonflow 画布交互设计

参考 `http://localhost:3001/#/workspace`，2026-10-18 已有浏览器截图与录制。实现采用 React + ReactFlow，参考行为与布局，不复制 Vue 源码。模块完成状态只维护在 [GAP.md](GAP.md)。

## 参考界面

![右键操作菜单](../../.cache/parity/workflow-stage1/reference-actions.png)

右键空白处：上传 → 添加节点 → 撤销 / 重做 → 粘贴。菜单在鼠标位置打开并限制在画布边界内。左下角固定工具栏；节点标题位于卡片上方，侧边圆形端口连接。

![节点类型与连线](../../.cache/parity/workflow-stage1/toonflow-node-menu.png)

节点类型依次为文本、图片、视频、音频、音频生成、3D 导演台、图片生成、视频生成。截图中的文本卡约 220px 宽，生成卡约 360px 宽。使用细边框、圆角、浅色网格和图标；React 版本用现有主题 tokens 与 Lucide 图标表达，支持亮暗主题。

已有录制目录：`C:/Users/Amireux/.config/browser-harness/agent-workspace/recordings/toonflow-reference-20261018`。执行状态、生成候选未取得完整实测证据，不由截图推断成功行为。

## 交互流程

分镜 → 视频生成 → 工作流开关 → 新建空白工作流 / 选择模板 → 画布编辑 → 自动保存。切换分镜时按 project/document/block 隔离，切换工作流时保留原画布数据。

空白处双击 → 类型菜单 → 在点击位置创建节点。右键 → 添加节点进入相同菜单。节点拖拽改变坐标；框选后复制包含内部连线，粘贴生成独立 ID。文本粘贴创建文本节点，媒体拖入或粘贴通过项目素材上传 API 入库后创建节点。

输出端口拖向输入端口 → 校验数据类型和占用 → 建立连线。点击已有连线 → 显示“断开连线” → 确认操作才移除。删除节点同时移除相邻连线，撤销同时恢复两者。

选中节点 → 上方出现浮动工具栏，生成节点下方显示引用缩略图、提示词和模型参数；删除引用会断开对应连线。双击标题编辑名称；文本通过现有 Markdown 编辑器编辑，文本和媒体支持弹窗全屏预览、下载。修改后 500ms 防抖保存，失败保留本地修改并显示重试。

图片工具：标记、裁剪和宫格切分在浏览器处理，结果上传项目素材库并创建新图片节点；视频截取当前帧创建图片节点，原始素材保留。音频节点的“剪辑音频”打开 React 剪辑面板：在选中片段内移动游标分割，删除片段后粘合保留原始缺口；支持会话内撤销重做，试听导出的真实剪辑音频，保存为 WAV 上传素材库并创建新节点。使用浏览器解码，输入限制 128 MB，导出限制 256 MB；不支持的编码显示错误。2026-10-19 再次实读 `packages/nodes/audioNode/src/components/audioPlayer.vue` 和 `audioClipEditor.vue` 后，补入跨声道真实峰值波形、按片段时长排列的轨道、刻度与播放游标；点击片段按位置定位，左右方向键微调 0.1 秒，Delete 删除聚焦片段，试听播放与游标双向联动。剪辑仍输出 WAV；变速已接下述 AAC 输出；本批尚未浏览器视觉验收。未实现的 AI 图片处理及视频加工不使用假成功按钮。

2026-10-19 补齐音视频加工，复用项目现有 FFmpeg。服务端 `POST /projects/:projectId/media-assets/:assetId/process` 只接受 `action`（`speed`/`trim`/`extractAudio`/`mute`）与 `speed`/`start`/`end` 数值，命令与路径全部由服务端拼装：变速按 Toonflow `audioProcessing.ts` 的方式把 `atempo` 拆成 0.5–2 倍的逐级链（0.1 倍即 `0.5,0.5,0.5,0.8`），因此 0.1–4 倍内音高不变；截取按帧精度重编码且只补齐奇数边长，不动画幅；音轨沿用 AAC 192k + faststart。产物探测到对应流和有效时长后才登记为 toolbox 新素材，原素材保留，单个结果上限 200 MB、输出时长上限 2 小时、处理超时 10 分钟。画布音频节点显示「保持音高变速」（0.1–4 倍，结果按 `标签 · 1.50×` 命名），视频节点显示「截取片段 / 提取音轨 / 分离音视频」，分离会依次产出音轨与静音视频两个节点；未在素材库中的云端输出会先入库再处理。真实 API 往返已确认四种速率下的音高与时长、截取/提取/静音的流结构及拒绝路径，见 [GAP.md](GAP.md)；尚未做浏览器视觉验收。

从输出或输入端口拖到空白处 → 显示兼容节点菜单 → 选类型后创建并自动连接。生成节点的新引用端口接受多份类型匹配的输入，旧画布保留已有端口。多选右键可创建副本、横排/竖排/网格排列、成组和删除；Ctrl/⌘ + G 成组，Shift + Ctrl/⌘ + G 解组。分组可拖动、调整大小和改名，复制整组会重新分配父子 ID。Ctrl/⌘ + F 搜索定位节点。

缩放百分比可点击输入 20–800% 或选预设；滚轮经过百分比可缩放。小地图位于左下工具栏上方。整理画布按实测尺寸和分组边界安排依赖列，支持撤销整理。

全屏按钮展开生成弹窗至窗口大小。Esc 优先关闭上层素材对话框或画布菜单，然后退出全屏；全屏退出不清空画布。

单节点生成：选择模型 → 收集连线中的文本与媒体输出 → 校验模型配置及必填参数 → 调用现有生成 API → 轮询异步任务 → 保存候选及当前输出。点击候选切换节点输出，下游引用使用所选输出。任务 ID 随画布保存；提交响应前关闭时，重开通过节点专用会话和提交时间恢复任务。读取状态失败会显示重试提示，不伪造完成。此集成未进行真实供应商生成实测；画布逐步运行已改为服务端持久化运行：`POST /flow-runs` 由服务端按 DAG 生成步骤计划（只排图片/视频/音频生成节点，循环依赖或失效连线直接 400），状态落 `workflow_runs`/`workflow_stage_runs`，重启后仍可查询；画布只对服务端标记 running 的步骤发一次供应商请求，拿到真实候选后回报候选数，用户「使用所选并继续/完成」提交 `slotIndex`，「重新生成」走 reroll（attempt+1、候选清零），「停止后续步骤」把排队步骤置 skipped；节点没有候选时回报 failed 并中止，绝不伪造成功。`GET /flow-runs?workflowId` 提供运行记录数据，运行记录列表 UI 与分镜候选归属同步后续开发。文本节点模型提示词与输出正文独立，生成时流式展示正文并暂停编辑。

## React 组件

| 组件 | 职责 |
| --- | --- |
| `VideoGenerationDialog` | 分镜上下文、工作流开关 |
| `GenerationModalShell` | 弹窗、全屏、共享素材栏、Esc 层级 |
| `WorkflowManager` / `WorkflowTabs` / `WorkflowCreateDialog` | 工作流创建、模板、切换、重命名、删除 |
| `WorkflowCanvasEditor` | ReactFlow 画布、菜单、工具栏、自动保存、会话撤销重做 |
| `WorkflowNodeView` | 节点卡、类型端口、文本与媒体预览 |
| `WorkflowNodeSettings` | 模型目录及其参数编辑 |
| WorkflowRunControls | 服务端持久化运行的逐步执行：轮询运行状态、为 running 步骤提交生成、回报候选数、确认所选（slotIndex）、重新生成与停止后续步骤 |
| `WorkflowGroupView` | 分组名称、边框及尺寸调整 |
| `WorkflowAudioEditor` | 音频片段分割/删除/粘合、试听和 WAV 导出 |
| `WorkflowMediaTools` | 图片标记、裁剪、宫格切分及素材上传 |
| `WorkflowVideoTrack` | 10 帧胶片缩略图、拖拽边界、舍弃遮罩和播放游标 |
| `WorkflowAVTools` | 保持音高变速、截取片段、提取音轨、分离音视频（服务端 FFmpeg） |
| `MaterialLibraryImportDialog` | 复用项目素材选择与上传 |

撤销重做当前保存操作名称和前后图数据，仅当前画布会话有效，最多 100 条；它不等同于跨会话持久化操作日志。3D 导演台仅保留入口并标识待接入。

2026-10-19 本批通过 lint/format/build 和 14 项针对性测试；真实本地 API 往返保存验证分组尺寸、父子关系、候选、当前输出和视口完整保留。项目运行于 5173/8080，已恢复读取 Toonflow 源码。用户指定的内置浏览器插件因 node:process 导入被禁止而初始化失败，因此没有新增浏览器截图或实屏验收结论。此前截图仅作为界面参考。

视频截取轨道继续参考 `videoActions.vue`：独立隐藏 video 解码 10 帧，不改变预览播放器时间；拖动左右边界约束最短 0.01 秒，方向键微调 0.01 秒，Shift 加速至 1 秒，Home/End 跳到允许边界。缩略图因编码或跨域读取失败时显示提示，时间选择和加工仍可使用。2026-10-19 修复工作区临时目录父路径缺失，实际 HTTP 上传/截取/提取音轨/静音/保调变速入库验证通过。连线传值继续对照 Toonflow 节点端口：图片/视频/音频素材节点增加输入端口，旧数据自动补齐；中继节点断开时不再使用旧的本地输出，重新沿连线读取上游候选及 assetId。生成→图片→图片→下游生成、候选切换、断线和保存重开已有专项测试，并在浏览器中实际打开画布确认端口显示。前端 5174 代理新后端 18088；无新增浏览器视觉验收。


## 2026-10-19：连线显示与导演台 React 切片

修正前述“导演台仅入口”的旧结论：`WorkflowDirector3D.tsx` 现提供独立 Three.js 编辑器，参考 `director3dNode/readme.md` 与 `src/{index.vue,scene.ts,motion.ts,sceneAnimation.ts,renderMedia.ts}` 手动实现。官方实际只有文本/图片/视频输入端口；PNG/MP4 导出后上传素材库并创建媒体节点，旧分析中的 camera/motion 输出不适用于当前源码。

场景支持九类物体、16 关节人偶、隐藏部位、相机、光照、比例、镜头关键帧、线性/平滑/切镜、方案复制/删除及 JSON 校验导入导出。数据在工作流 config.params.director 保存；模型生成复用现有文本接口，校验和试渲染成功后追加方案，失败保留原方案。尚未对齐官方 readDocument/editDocument 私有工具循环、独立场景文件存储、首次操作引导和鼠标锁定取景，不能视为完整导演台复刻。

连线不可见的根因是全局媒体 reset 的 svg max-width:100% 把 ReactFlow 零宽边容器中的 SVG 压成 0 宽；`workflow-canvas.css` 局部解除限制并设 2px 主题线条。已在独立 headless Edge 实测已有连线、鼠标拖线、松手菜单和待连接虚线。图片导出实际入库，0.5 秒人偶动画导出 MP4 后浏览器解码为 1280×720、0.533 秒。短动画显式 requestFrame 后再停止编码；可见画布清理不能 forceContextLoss，否则 StrictMode 再挂载会失败。测试数据放独立 Director isolated QA 工作流。

本轮继续补齐：局部重绘会保存原图、蒙版和红色引导图，生成完成后只合成蒙版区域并把真实 PNG 入库；打光、多角度、球形/柱形全景都创建真实图片生成节点，不能在未生成时伪造结果。全景取景器支持 1/4/12 张导出并创建图片节点。音频剪辑支持 WAV 或 AAC(M4A)，AAC 和 0.1–4 倍变速经现有 FFmpeg 处理后再入库。导演台选中后续关键帧编辑姿势、相机和 FOV 会回写当前帧，右键拖动平移不会误录，缺失人偶关节在采样时恢复默认姿势。

## 2026-10-19：视频节点属性与首尾帧（源码对照 Toonflow `videoGenerationNode`）

来源：`E:\Amireux\Music\AI漫剧\toonflowLocal\packages\nodes\videoGenerationNode`（`src/index.vue`、`src/components/generationSettings.vue`、`videoPlayer.vue`）。

**节点构成**：视频生成节点 = 生成参数（对应 Toonflow `generationSettings.vue`）+ 引用栏 + 提示词。属性面板由真实模型目录驱动，不是硬编码列表。

| 属性 | 实现 | 说明 |
| --- | --- | --- |
| 生成模式 | `videoMode` 参数 + 下拉 | 文生视频 / 单图参考 / 首尾帧必填 / 尾帧可选 / 首帧可选 / 混合参考 |
| 时长、分辨率 | 路由声明能力 | 换模型后选项重算；本项目读 `GenerationRoute.params` |
| 比例 | 按钮组 + 比例形状预览 | 来自 `aspectRatio`（Volcengine 用 `ratio`）的参数选项 |
| 生成音频 | 布尔开关 | 仅当路由声明 `generateAudio` 时出现 |
| 首帧 / 尾帧 | **由引用图片顺序推导，不单独上传** | 见下 |

**首尾帧机制**（`apps/workspace/src/domains/generation/lib/workflow-video-frames.ts`）：Toonflow 没有独立的首尾帧输入框，连线到节点的图片按顺序映射。`startFrameOptional` 只有一张图时该图作尾帧，两张时按序作首尾；其他帧模式第 0 张是首帧、第 1 张是尾帧。模式随引用数量自动切换（0 图文生视频、1 图单图参考、2 图首尾帧），切换结果写回 `videoMode`，避免界面显示与实际请求不一致。生成请求里引用 URL 按首帧→尾帧→其余排序（Volcengine 每张图都标 `reference_image`，顺序是唯一信号）。

**截帧**：视频节点工具栏提供「截取首帧 / 截取尾帧 / 截取当前帧」，均生成新的图片节点。首尾帧在独立 `<video>` 元素中解码，不改变可见播放器进度；尾帧定位到 `duration - 0.001`，因为 seek 到精确时长可能落在最后一帧之后。

**放大取任意帧**：放大预览（`WorkflowVideoFramePicker`）带进度条、逐帧步进（按 1/30 秒栅格）、首帧/尾帧跳转和秒数直达，可把当前帧导出为新的图片节点。放大按钮此前只在节点有输出时可用，这是合理逻辑（没有视频无法取帧），不是缺陷。

**节点能力约定**（用户 2026-10-19 明确要求，已同步写入 `AGENTS.md`）：所有节点共用同一组件 `WorkflowNodeView`，功能由输出类型决定，能力表在 `lib/workflow-node-capabilities.ts`。新增特殊节点只加一行配置，不加渲染分支。

## 2026-10-19：节点架构设计（能力表 + 插件化，参考 toonflowLocal）

来源：`E:\Amireux\Music\AI漫剧\toonflowLocal` 的 `packages/nodeScaffold`、`packages/nodeShared`、`packages/nodes/*`、`apps/web/src/pages/workspace/panels/canvas/{index.vue,loadNodeComponent.ts,components/nodeMenu.vue}`。用户 2026-10-19 明确要求：节点本质是配置信息，需要唯一事实源 `node-capabilities.ts`，工具/能力/附加信息之间可复用；认可 toonflowLocal「节点 = 独立可执行包」的方向，后期要能导入自定义插件。

### toonflowLocal 的实际做法

| 层 | 位置 | 机制 |
| --- | --- | --- |
| 共享壳 | `nodeScaffold/src/nodeSkeleton.vue` | 779 行通用外壳：按 `handles` 算高度、端口、全屏/下载/复制/重命名/`saveAsset` 素材库、`canConnect` 连线过滤 |
| 运行时 | `nodeScaffold/src/useNode.ts` | `NodeOptions = { label, icon, handles, outputs }`；一次返回 `nodeProps`、`files`、`ai`、`ffmpeg`、`nodeEvent`、`nodeTools` |
| 专属功能 | 各节点 `src/index.vue` | 用 `defineOptions({ icon, handles })` 声明身份，功能挂具名插槽 `#topActions` / `#topRightActions` / `#bottom` |
| 示例 | `nodes/videoNode/src/index.vue` | `#topActions` 放提取音轨/分离音视频/截取片段/替换视频；`#topRightActions` 放截取当前帧/首帧/尾帧 |
| AI 工具 | `nodeScaffold/src/nodeTools.ts` | 节点用 `nodeTools.register({ name, description, parameters, execute })` 注册成可被 AI 调用的工具，如 `setVideo` |
| 构建 | `nodeScaffold/index.ts` | `createNodeConfig` 打 UMD，`vue/vue-flow/element-plus/three` external 到 `window.toonflowNodeHost`，元数据写进产物注释头 `/*! toonflowNode:{...} */` |
| 宿主 | `canvas/index.vue` | 从 `/api/nodes/get` 取清单，动态加载 `.umd.js`，注册为 `remote-<name>`，**宿主不认识任何具体节点类型** |

结论：toonflowLocal 让宿主对节点类型零感知，新增节点不改宿主代码。这是我们要借鉴的核心形状。

### 我们的设计：两个独立维度

**维度一 · 能力声明**（回答「这个节点有哪些按钮、面板、设置」）
**维度二 · 插件加载**（回答「节点代码从哪来、怎么装」）

必须先做维度一。反过来先做 UMD 加载、能力仍是硬编码分支，则无意义。

### 能力层：`lib/workflow-node-capabilities.ts`（唯一事实源）

现有文件已按输出类型查表，需补齐三点：工具目前是纯字符串无实现；`assetNodes` 白名单仍是硬编码；缺少「工具可被多节点共用」的抽象。

```ts
export interface NodeTool {
  id: string;                       // "captureFirstFrame"
  label: string;                    // "截取首帧"
  icon: ComponentType;
  group: "source" | "edit" | "transform" | "ai";  // 工具栏分段
  appliesTo: NodeOutputKind[];      // 适用范围声明，替代视图内判断
  run: (ctx: NodeToolContext) => void;
}

export interface NodeCapability {
  type: string;
  label: string;
  noun: string;                     // "视频" → 生成按钮文案
  icon: ComponentType;
  category: "material" | "generation" | "special";
  handles: (node: WorkflowNode) => NodeHandle[];
  settingsKind?: NodeOutputKind;    // 喂模型目录
  panels: readonly NodePanelId[];
  tools: readonly NodeToolId[];
  common?: Partial<CommonNodeActions>;  // 覆盖默认通用动作
  framePicker?: boolean;
}
```

复用性来源：`captureFirstFrame` 只实现一次，`videoNode` 与 `videoGenerationNode` 在各自 `tools` 中引用同一 id；`saveToLibrary` 等放在 `defaultCommon`，所有节点自动继承。新增特殊节点 = 能力表加一行，必要时补充一两个新工具。

### 插件层：三步走

1. **内置节点也走注册表**（现在）：`registerNode(def)` / `getNode(type)`，内置节点启动时注册。行为不变，但接入点先建立。
2. **声明式自定义节点**（中期）：自定义节点只声明 JSON（`displayName`、`handles`、`tools`、`panels`），宿主用现有工具拼装，不执行第三方代码，零安全风险。
3. **可执行插件包**（远期）：用 ESM + importmap + 共享 React 单例，**不采用 toonflowLocal 的 UMD 方案**——其依赖 `window.toonflowNodeHost` 全局注入 Vue/VueFlow/ElementPlus/Three，React 生态这样做代价更高。

### 模块边界

```
apps/workspace/src/domains/generation/
├── lib/
│   ├── workflow-node-capabilities.ts   ← 唯一事实源（扩展）
│   ├── workflow-node-registry.ts       ← 新增：注册表 + getNode
│   ├── workflow-node-tools.ts          ← 新增：工具实现表（id → 组件/动作）
│   └── workflow-video-frames.ts        ← 已有
└── components/canvas/
    ├── WorkflowNodeView.tsx            ← 退化为纯渲染：按 cap 遍历
    └── NodeShell.tsx                   ← 新增：通用壳
```

### 迁移顺序与风险

| 步骤 | 内容 | 风险 |
| --- | --- | --- |
| 1 | 扩展能力表 + 注册表；`NodeToolbar` 菜单、`getDefaultHandles`、类型白名单改查表 | 低，行为不变 |
| 2 | 抽 `NodeShell`，`WorkflowNodeView` 只留主体内容 | 中，主链路 |
| 3 | 工具全部表驱动，删除所有 `node.type ===` 分支 | 中 |
| 4 | 声明式自定义节点 | 低（纯新增） |
| 5 | ESM 插件 | 高，长期 |

> **修正（2026-10-19 复查）**：本节写的是改造**前**的设计与待清理清单，其中的位置已在本轮全部清理完毕，不要按上面的行号去找。实施结果见下节「节点架构改造落地」与「逻辑层也改由能力表派生」。原文列出的 `WorkflowNodeView.tsx:193-194,612,762,773`、`WorkflowNodeSettings.tsx:15-24,37-44`、`WorkflowCanvasEditor.tsx:892-894,1771-1778` 均已无 `node.type ===` 分支；`workflow-schema-v4.ts` 的 `getDefaultHandles` 已改为查表一行；`NodeConfigPanel.tsx` 因全仓无引用被整体删除。`NodeToolbar.tsx` 已按 `listNodeCapabilities` 遍历生成菜单。


## 2026-10-19：节点架构改造落地（步骤 1+3 完成）

上节设计已实施。改造后画布内不再有按节点类型的渲染分支，唯一事实源是 `lib/workflow-node-capabilities.ts`。

**完成的改动**

| 文件 | 改动 |
| --- | --- |
| `lib/workflow-node-capabilities.ts` | 从 120 行扩到约 420 行，成为唯一事实源：`nodeTools` 工具注册表（13 个工具，含 `label`/`group`/`appliesTo`）、`nodeCapabilities` 节点表（8 个可创建节点 + 4 个遗留节点，每行含 `label`/`noun`/`icon`/`category`/`handles`/`settingsKind`/`panelOwnedParams`/`tools`/`framePicker`/`expandedPanel`/`wide`/`textual`/`dropMedia`）、`nodeCategoryOrder`、`creatableNodeTypes`、`listNodeCapabilities`、`getNodeCapability`（未知类型返回兜底）、`nodeMediaKindOf`、`resolveNodeCapabilities`（按输出种类过滤并按分组排序工具）。 |
| `lib/workflow-schema-v4.ts` | `getDefaultHandles` 的 100 行 `switch` 改为查能力表，公开签名不变，全部既有调用点与测试不受影响。 |
| `components/canvas/WorkflowNodeView.tsx` | 删除 `nodeLabels`/`nodeIcons` 两张硬编码表与 `isText`/`isMedia`/`isGenerator` 三个类型判断；宽度、替换文案、上传按钮、导演台入口、视频设置面板、生成面板展开条件、生成按钮 aria 全部改由能力表驱动。 |
| `components/canvas/NodeToolbar.tsx` | 删除手抄的 10 项节点清单，改为按 `nodeCategoryOrder` 遍历 `listNodeCapabilities`。 |
| `components/canvas/WorkflowNodeSettings.tsx` | 删除 `panelOwnedParams` 白名单与类型到 kind 的三重三元，改读 `settingsKind`/`panelOwnedParams`。 |
| `components/canvas/WorkflowCanvasEditor.tsx` | 删除第四份手抄类型数组（`const types = [...]`）与 `nodeLabels` 引用，改用 `creatableNodeTypes`/`getNodeCapability`；`pickMedia` 的素材种类改由 `nodeMediaKindOf` 推导。 |
| `components/canvas/NodeConfigPanel.tsx` | **删除**。全仓无任何引用，是死代码；其 `imageInpaint`/`videoTrim` 等 case 对应当前画布已不再创建的类型。 |
| `lib/workflow-node-capabilities.test.ts` | 重写为 14 个测试，覆盖：类型自洽、八个节点齐全、未知类型兜底、工具按输出种类过滤、素材节点可替换而生成节点不可、无输出时不显示媒体工具、任何工具都不会超出其声明种类。 |

**关键设计取舍**

- `nodeTools` 的 `appliesTo` 让工具与节点解耦：`captureFirst` 只写一次，`videoNode` 与 `videoGeneration` 都引用它，出现与否取决于**当前输出种类**而非节点类型。
- 图标用字符串标识存在能力表，`lib` 层不引入 `lucide-react`；映射在 `WorkflowNodeView` 内一处完成。
- 遗留节点（`imageInpaint`/`videoTrim`/`videoExtractFrame`/`videoExtractAudio`）保留端口定义以便读取历史数据，但标 `legacy: true`，不出现在工具栏与画布菜单。
- `canvasGroup` 判断保留：它是画布分组容器，不是内容节点，不属于本节约束范围。

**质量结果**：`pnpm lint` 0 error、`pnpm format` 通过、`tsc -b` 通过、`pnpm build` 成功；生成域 491 个测试全过；全量 1890 个测试中 1872 通过，18 个失败集中在资产库/Agent/侧边栏，经 `git stash` 对比确认改造前即存在，与本轮无关。

**仍未做**：`NodeShell` 抽取（步骤 2）与插件注册表（步骤 4）。当前 `WorkflowNodeView` 仍是唯一渲染器且已无类型分支，壳的物理拆分属于可选的进一步整理。

## 2026-10-19：逻辑层也改由能力表派生（提交 9695213）

上一轮只清了视图层。复查发现逻辑层还有 5 处按节点类型判断，本质上都是能力表已有事实的手抄副本，同样收敛掉。

| 位置 | 原实现 | 现实现 |
| --- | --- | --- |
| `workflow-node-generation.ts` `workflowNodeRequest` | 四层三元把类型映射到生成种类 | 读 `settingsKind` |
| `workflow-node-generation.ts` 结果收敛 | `node.type === "textNode"` | 读 `textual` |
| `workflow-run-plan.ts` `isWorkflowGenerator` | 三个生成类型数组 + `textNode` 特判 | 读 `settingsKind`；文本种类仍需先选模型 |
| `workflow-node-output.ts` `isMediaRelay` | `["imageNode","videoNode","audioNode"]` | 读 `dropMedia` |
| `workflow-node-output.ts` `withMediaInputs` | `!isMediaRelay && type !== "director3D"` | 「只接收引用、无生成参数」的节点（素材节点 + 导演台） |
| `node-connection.ts` 音频引用约束 | `targetNode.type === "audioGeneration"` + 写死 `["IMAGE","AUDIO"]` | 新声明 `singleReferenceOf: ["IMAGE","AUDIO"]` |

**补齐的缺口**：`textNode` 原先没有 `settingsKind`，若直接切换到 `settingsKind` 会让文本生成失去模型目录。既然 `workflowNodeRequest` 本来就按 `textNode → "text"` 处理，说明文本节点确实有生成种类，因此补上 `settingsKind: "text"`，行为与改造前一致。

**新增声明**：`NodeCapability.singleReferenceOf`——「这些类型的引用最多只能连一条」。原来写在连线校验里的 `audioGeneration` 特判，以及提示文案里写死的「图片或音频」，都由这一行派生。

**验证**：`tsc -b` 通过、`pnpm lint` 0 error、`pnpm format` 通过、`pnpm build` 成功；全量 1895 个测试中 1877 通过，新增 5 个能力测试全过，仍失败的 18 个与上一轮同源。剩余 `.type ===` 匹配经逐条核对，均为端口类型、事件类型、参数类型或分组容器，不是节点类型分支。

## 2026-10-19：左键平移与节点浮动工具栏补全

用户反馈两个问题：分镜工作流的画布「鼠标拖拽移不动」，以及「每个节点上面悬浮的功能要补加完整」。参考仍是 `toonflowLocal` 的 `canvas/index.vue`、`nodeScaffold/src/nodeSkeleton.vue` 与 `packages/nodes/*`。

### 一、左键拖拽平移

根因是画布配置：`panOnDrag={[1, 2]}` 只把平移留给中键和右键，左键又被 `selectionOnDrag` 占去做框选，所以按住左键拖是框选框，画布不动。

读 `@xyflow/react@12.11.0` 与 `@xyflow/system@0.0.77` 的实际实现确认字段语义：`FlowRenderer` 里 `selectionOnDrag && panOnDrag !== true` 才让「拖拽即框选」生效，`createFilter` 里 `panOnDrag === true` 时左键（`button 0`）与中键走 d3-zoom 平移，而 `userSelectionActive` 会挡住平移。因此两者不能同时成立，必须选一个占左键。

改为 `panOnDrag`（`true`）+ `selectionKeyCode="Shift"` + `selectionMode={SelectionMode.Partial}`，去掉 `selectionOnDrag`：

| 操作 | 修改前 | 修改后 |
| --- | --- | --- |
| 左键拖空白处 | 框选 | 平移画布 |
| Shift + 左键拖 | — | 框选（Partial，部分覆盖即选中，同官方） |
| 中键拖 | 平移 | 平移 |
| 右键 | 菜单 | 菜单（不再兼做平移） |
| 滚轮 / Ctrl+滚轮 | 平移 / 缩放 | 不变 |

新增回归测试 `WorkflowCanvasEditor.test.tsx › pans the canvas with the left mouse button and box-selects with Shift`，断言传给 `ReactFlow` 的 `panOnDrag === true`、`selectionKeyCode === "Shift"`、`selectionOnDrag` 为空，防止又被改回只能用中键。

### 二、节点浮动工具栏

官方 `nodeSkeleton.vue` 的 `topSlot` 由 `topVisible` + `slotsVisible` 控制，各节点传 `:topVisible="node.selected"`；标题栏的刷新/移除（`.titleBar .nodeActions`）在 `:hover` 时显示。我们此前只有选中才出工具栏，且工具被 `appliesTo` 过滤掉——**没有输出的节点工具栏几乎是空的**，这正是「功能不全」的来源。

1. **悬停即显示**：工具栏判定改为 `hovered || (selected && 单选)`。悬停监听挂在 `.react-flow__node` 外层容器上而不是组件根节点，因为 `NodeToolbar` 通过 portal 挂在节点容器里、是根节点的**兄弟**元素；挂在根节点上会让鼠标一移向工具栏就触发 `mouseleave` 导致工具栏闪退。
2. **能力表补全**（唯一事实源仍是 `lib/workflow-node-capabilities.ts`）：
   - 工具的出现只由节点的 `tools` 决定，`appliesTo` 只决定**可用**。空节点也列出完整功能清单，按钮置灰，和官方一致。
   - `imageTools` 这个「一个 id 展开成一排按钮」的临时做法删除，拆成 `inpaint` / `lighting` / `angle` / `panoramaImage` / `grid` / `mark` / `crop` 七个工具，`WorkflowImageTool` 的枚举不再是第二份事实源。
   - 补上此前**从未被打开**的本地图片处理（宫格切分 / 标记 / 裁剪）：`WorkflowMediaTools` 早已实现，但 `mediaTool` 状态没有任何地方赋值，属于死连线；现在由 `grid` / `mark` / `crop` 三个工具触发。
   - 生成节点补「替换」：官方 `imageGenerationNode` / `videoGenerationNode` / `audioGenerationNode` 都有 `替换图片/视频/音频`，我们只在素材节点上有。
3. **工具栏分组**：工具定义里有两个正交字段——`side`（分隔线左右，对应官方 `topActions` / `topRightActions`）和 `group`（`inline` 平铺 / `menu` 收进下拉）。声明顺序就是显示顺序，`resolveNodeCapabilities` 不再排序。

   这里有过一次返工：最初把图片节点的六项编辑动作收进「图片工具 ▾」，结果工具栏按钮变少，用户直接反馈「功能不全」。逐条读官方 `#topActions` 后确认**官方把图片动作全部平铺**，只有视频节点的截帧是下拉，于是改回平铺，只保留截帧下拉。

| 节点 | 分隔线左侧 | 分隔线右侧 |
| --- | --- | --- |
| textNode | 编辑文本 | — |
| imageNode | 全景取景、全景图、局部重绘、打光、多角度、宫格切分、裁剪、替换图片 | 标记 |
| imageGeneration | 同 imageNode，多一个历史记录 | 标记 |
| videoNode | 提取音轨、分离音视频、截取片段、替换视频 | 截帧 ▾ |
| videoGeneration | 同 videoNode，多一个历史记录 | 截帧 ▾ |
| audioNode / audioGeneration | 剪辑音频、保持音高变速、替换音频 | — |
| director3D | 打开导演台 | — |

   分隔线右侧在节点工具之后依次是通用图标：复制节点、创建副本、下载、全屏预览。官方 `nodeSkeleton.vue` 的结构正是 `[添加到素材库 + topActions] | [topRightActions + 下载 + 全屏]`。

   还有一个纯样式坑：工具栏原先带 `max-w-[90vw] overflow-x-auto`，而节点只有 220–360px 宽，右侧的标记/下载/全屏被挤进滚动区，**看起来就是这几个功能没了**。改为 `w-max max-w-none` 后整条按内容宽度展开。

### 三、历史记录（官方最后一个工具栏动作）

官方的 `nodeShared/components/mediaHistory.vue` 是「按钮 + 弹窗」：左侧按文件名列出该节点产出的媒体、右侧预览、底部「设为当前结果」。它只挂在 `imageGenerationNode` 和 `videoGenerationNode` 的 `topActions` 上，素材节点没有——所以能力表里也只在两个生成节点的 `tools` 中声明 `history`（`group: "source"`、`appliesTo: []`，官方该按钮只在生成中禁用）。

官方读的是磁盘上的 `assets/<节点ID>` 目录；我们没有这个目录，对应物是节点自己的 `data.candidates`（每次生成的候选都落在这里），所以 `canvas/WorkflowNodeHistory.tsx` 直接以它为数据源，不另建第二份清单。选中项写回 `selectedCandidate` + `outputs` + `config.params.assetId`——这段逻辑原本内联在卡片缩略图的 `onClick` 里，现在抽成 `selectCandidate(index)`，缩略图和弹窗共用一处。

### 踩到的两个坑

1. **`NodeToolbar` 不在节点容器里**。`@xyflow/react` 的 `NodeToolbarPortal` 把工具栏 portal 到 `state.domNode.querySelector('.react-flow__renderer')`，和 `.react-flow__node` 是兄弟关系。把悬停判定挂在节点根节点上，鼠标一移向工具栏就会 `pointerleave` 导致工具栏闪没。改为挂在 `.react-flow__node` 上判进入、220ms 延迟判离开，并在工具栏自身的 `pointerEnter` 取消计时。
2. **下拉菜单打开后触发器会被 `aria-hidden`**。Radix 的 `DropdownMenu` 默认 modal，展开时给同层其它节点加 `aria-hidden`，因此打开菜单后 `getByRole("button"/"图片工具")` 查不到触发器（用 `querySelector` 才看得到）。测试要断言菜单项而不是触发器，同时这也说明「菜单开着时工具栏必须钉住」——否则触发器卸载会连带关掉菜单，所以 `showToolbar` 里带上了 `menuOpen`。

### 四、标记改为节点内联画笔

官方 `imageNode` 的「标记」不是弹窗：`startEditor('mark')` 让 `imageEditor.vue` 在图片上盖一层画布，并把画笔工具条 **teleport 到节点浮动条的 `#top` 槽，直接顶替普通工具栏**。保存时把底图与画布合成 PNG，新建一个「… - 标记」图片节点并复制连线。

我们原来的实现是弹窗（`WorkflowMediaTools` 的 `mark` 模式），只有画笔 + 粗细 + 撤销 + 清空。现在按官方改成内联，`canvas/WorkflowImageMark.tsx` 提供三样东西：

| 单元 | 作用 |
| --- | --- |
| `useImageMark()` | 状态机：工具、颜色、粗细、图元列表、撤销/恢复栈、文本草稿、保存 |
| `ImageMarkCanvas` | 盖在节点图片上的画布（`absolute inset-0`），含文本输入框 |
| `ImageMarkToolbar` | 标记态顶替悬浮条内容的画笔工具条 |

工具集对齐官方：画笔、矩形、圆形、文本、橡皮擦、画笔颜色、粗细/字号滑块、撤销、恢复、清空、保存。橡皮擦用 `destination-out` 擦掉已画笔迹。`WorkflowMediaTools` 里的 `mark` 模式整体删除（`MediaTool` 收敛为 `grid | crop`），保证标记只有一处实现。

### 验证与未做

`pnpm lint` 0 warning、`pnpm format` 通过、`tsc -b` 通过、`pnpm build` 成功；生成域 73 个测试文件 525 项全过。

`WorkflowNodeView.test.tsx` 19 项：其中 8 项按节点类型逐条断言工具栏按钮顺序与官方 `topActions` 一致；另有两项防止本轮两个问题复发——「标记/复制节点/下载/全屏在分隔线右侧」，以及「标记态悬浮条换成画笔工具条」。`workflow-node-capabilities.test.ts` 21 项含「历史记录只在生成节点上」。

本轮**未做浏览器实屏复验**：结论来自 Vue 源码对照加 jsdom 测试。真机确认时优先看三件事——左键拖空白处是否平移、悬浮条右侧的标记/下载/全屏是否完整可见、标记能否在图上画并保存出「… - 标记」新节点。

## 2026-10-19：画布快捷键清单与「画布操作」面板同源

用户给的画布快捷键文案（双击空白处添加节点、Tab 中间新建、右键菜单、左键平移 + Shift 框选、滚轮平移 / Ctrl+⌘ 滚轮缩放、悬停浮动工具栏、Ctrl+⌘ = - 0、拖动端口连接、点击连线断开、Alt 拖动复制、Alt+Ctrl 连副本连线、C/V/D、G / Alt+G / Shift+G、F、Z / Shift+Z / Ctrl+Y、Delete / Backspace）此前只以 11 段散文写在画布帮助面板里，而且**其中三条其实按不出来**：`onKeyDown` 在 `if (!(event.ctrlKey || event.metaKey)) return;` 之后才判断 `key === "g"`，所以 `Alt + G`、`Shift + G` 不带 Ctrl 时永远走不到；`Shift + Z` 同理；`Delete` 删连线也没接（ReactFlow 的 `deleteKeyCode` 默认只有 `Backspace`）。

### 一、键位文案收敛到一处

新增 `apps/workspace/src/domains/generation/lib/workflow-canvas-shortcuts.ts`，结构对齐官方 `apps/web/src/lib/canvasShortcuts.ts`：`canvasShortcutGroups`（创建节点 / 视图 / 节点与连线 / 编辑四组）+ `canvasShortcutText()` 单行格式化。两处渲染都从它派生，不再各写一份：

| 位置 | 用法 |
| --- | --- |
| 画布「画布操作」帮助面板（`?` 按钮） | 分组列表，每行「操作名 + 键位」，`max-h-[70%]` 内滚动 |
| 设置 → 快捷键 | `画布 · 创建节点` 等四个分组，复用面板既有的键帽组件 |

散文改成表格是刻意的：11 段话里有的一条讲两个操作（「悬停节点显示浮动工具栏；单击选中后展开提示词与参数面板」），拆成行之后才能逐条核对「文案里写的键位是否真能按出来」。官方 `canvasShortcuts.vue` 也是逐行列出（成组 / 合并分组 / 解组 / 新建节点 / 节点复制 / 创建副本 / 放大 / 缩小 / 适应画布 / 鼠标滚轮 / 键盘与鼠标 / 移动 / 抓手 / 整理画布 / 撤销 / 重做 / 画布节点搜索 / 删除 / 复制 / 粘贴）。

### 二、补齐按不出来的快捷键

`WorkflowCanvasEditor.onKeyDown` 重写成「按操作的修饰键分别判断」，不再先要求 Ctrl/⌘：

| 操作 | 键位 | 修改前 | 修改后 |
| --- | --- | --- | --- |
| 打组 | Ctrl/⌘ + G | 可 | 可 |
| 合并分组 | Alt + G | **无反应**（被 Ctrl 门槛挡住） | 可，仍要求选中 ≥2 个分组，否则 toast 提示 |
| 解组 | Shift + G（含 Ctrl+Shift+G、Alt+Shift+G） | **无反应** | 可，选中分组才生效 |
| 重做 | Shift + Z、Ctrl + Y、Ctrl+Shift+Z | Shift+Z **无反应** | 全部可 |
| 删除连线 | Delete / Backspace | 只有 Backspace 生效（xyflow 默认值） | `deleteKeyCode={["Backspace","Delete"]}` |

修饰键组合的优先级按官方默认绑定定：**带 Shift 一律解组，Alt 才合并**（官方 ungroup 同时绑 `Ctrl+Shift+KeyG` 与 `Alt+Shift+KeyG`，merge 是 `Ctrl+Alt+KeyG`）。同时给 `zoomActivationKeyCode` 显式设成 `["Control","Meta"]`，让 Ctrl+滚轮与 ⌘+滚轮在两端都能缩放，而不是吃 xyflow 按平台二选一的默认值。

顺手清掉两处同类冗余：成组 / 解组 / 合并 / 整理画布里的 `new Map(nodes.map((node) => [node.id, node.measured ?? {}]))` 抽成 `measuredSizes()`；「焦点在输入框里就不要抢键」的判断在 `onPointerDownCapture` / `onPaste` / `onKeyDown` 各写了一遍，抽成 `isEditableTarget()`。空选中时不再记一条什么都没改的历史（`groupSelection` / `ungroupSelection` / `mergeSelectionGroups` 都先判有没有选中）。

### 三、测试

- 新增 `workflow-canvas-shortcuts.test.ts`（3 项）：能力清单逐条存在且不重名、每行都有键位、`canvasShortcutText` 的「或」分隔格式。
- `WorkflowCanvasEditor.test.tsx` 加 4 项：`deleteKeyCode` 同时含 Delete、Ctrl/⌘ + G 成组 → Alt + G 合并 → Shift + G 解组、Ctrl+Z 撤销后 Shift+Z 重做回到原位、帮助面板逐条列出键位。
- `ShortcutKeysPanel.test.tsx` 加 1 项：设置页出现 `画布 · 创建节点` 分组。
- 生成域 + 设置域 102 个测试文件 692 项全过；`tsc -b`、`oxlint`、`oxfmt --check` 通过。

### 四、未做

- 官方设置页允许**改键**（按键录制 / 手动填写、冲突检测、恢复默认），我们仍是只读目录。要做得先有本地设置存储，属独立一块。
- 官方另有 `moveTool: KeyV` / `handTool: KeyH` / `pan: Space` / `arrange: Alt+Shift+KeyF` 四个工具类快捷键，本项目没有移动/抓手工具模式，整理画布仍是工具栏按钮，暂未接线，清单里也没列。



## 2026-10-20：工具模式、选区悬浮条与图标对齐

官方 `panels/canvas/index.vue` 的 React Flow 配置是四行：

```
:panOnDrag="handMode || isMobile ? true : [1]"
:selectionKeyCode="!handMode && !isMobile"
:selectionMode="SelectionMode.Partial"
:zoomActivationKeyCode="zoomKeyPressed ? true : null"
```

`handMode = selectedTool === 'hand' || panKeyPressed`，`selectedTool` 由 `V`（moveTool）/`H`（handTool）切换，`panKeyPressed` 是按住 Space。意思是：**移动工具下左键永远是框选，中键才平移；只有抓手工具或按住 Space 才整块挪画布**。我们之前把左键留给平移、框选退到 Shift，正好相反，所以「用鼠标全选再合组」这条链路走不通。

### 一、接线

| 项目 | 我们的实现 |
| --- | --- |
| `panOnDrag` | `handMode ? true : [1]`（`WorkflowCanvasEditor`） |
| `selectionOnDrag` | `!handMode`，配合 `panOnDrag=[1]` 让左键拉框选 |
| `selectionKeyCode` | 移动模式 `undefined`（不需要修饰键），抓手模式 `null`（禁用） |
| 工具快捷键 | `V` / `H` 已有，`Space` 按住临时抓手已有（keyup 与 blur 都会退出） |
| 整理画布 | `Alt + Shift + F` 已有 `arrangeCanvas`，本轮确认清单与实现一致 |

顺手修掉框选时浏览器原生划词：画布容器加 `select-none`，输入框用 `[&_input]:select-text [&_textarea]:select-text` 放行，拖动框选不再把节点文字选成蓝底。

### 二、选区悬浮条

官方 `components/selectionToolbar.vue` 是选中后贴在选区上沿居中的卡片：

`[水平排列][垂直排列][宫格排列] │ [创建副本][打组][解组]`

- 定位：`left = x + (bounds.x + bounds.width / 2) * zoom`、`top = y + bounds.y * zoom - 12`，再按画布尺寸夹取，`transform: translate(-50%, -100%)`。
- 显隐：没有选中不出现；`userSelectionActive`（正在拉框）时不出现。
- 排列按钮要求选中根节点 > 1 且尺寸已测量，否则置灰；「解组」只在选区含分组时可用。

我们新增 `components/canvas/CanvasSelectionToolbar.tsx`，回调直接复用编辑器里已有的 `arrangeSelection` / `duplicateNode` / `groupSelection` / `ungroupSelection`，和右键菜单是同一批函数，不另写一套。锚点由选中节点的外接矩形换算，`nodes[].measured` 为 0 时排列按钮置灰。

### 三、图标统一到一处

之前三份图标表：`WorkflowNodeView` 里的 `nodeIconComponents` / `toolIconComponents`、`NodeToolbar.tsx` 的 `nodeIconByName`。本轮合并为 `components/canvas/canvasIcons.ts`，按官方每个节点 `defineOptions({ icon })` 的口径映射：

| 节点 | 官方 Tabler | 我们 Lucide |
| --- | --- | --- |
| 文本 | `IconFileText` | `FileText` |
| 图片 | `IconPhoto` | `Image` |
| 视频 | `IconVideo` | `Video` |
| 音频 | `IconMusic` | `Music` |
| 图片生成 | `IconPhotoAi` | `ImagePlus` |
| 视频生成 | `IconCameraAi` | `Clapperboard` |
| 音频生成 | `IconMusicBolt` | `AudioWaveform` |
| 3D 导演台 | `IconCube3dSphere` | `Boxes` |

为此把能力表的 `NodeIconName` 拆成 `image` / `imageGeneration` 等九个值 —— 素材节点和生成节点本来就不是一个图标，之前共用一个值是错的。

画布「添加节点」菜单每行现在用自己的节点图标；`MenuButton` 增加 `icon` 参数，按官方 `nodeMenu.vue` 配：成组 `Boxes`、合并 `Merge`、解组 `Ungroup`、复制 `Copy`、创建副本 `CopyPlus`、水平 `Columns3`、垂直 `Rows3`、宫格 `LayoutGrid`、删除 `Trash2`、上传 `Upload`、撤销 `Undo2`、重做 `Redo2`、粘贴 `Clipboard`、返回 `ChevronLeft`。左下工具条换成官方对应物：素材库 `Folders`、整理画布 `Network`（官方 `IconSitemap`）、地图 `Map`、连线 `Route`（官方 `IconArrowGuide`）。

悬浮条本身也对齐：左侧动作「图标 + 文字」，分隔线右侧「标记 / 下载 / 全屏 / 复制节点」全部纯图标，用 `aria-label` 命名（`截取视频帧`、`下载`、`全屏`、`复制节点`）；「创建副本」从悬浮条移除，只留在右键菜单。

### 四、⌘ 符号

用户看不懂 `⌘`。主修饰键只显示当前平台的那一个，来自 `src/lib/platform.ts` 的 `primaryModifier`：Windows / Linux 是 `Ctrl`，macOS 是 `⌘`。`workflow-canvas-shortcuts.ts` 的每一行不再并列两种写法，`canvasShortcutLegend` 也只解释当前平台那一个；设置页「快捷键」的「工作区」分组、项目导航的搜索角标同样走 `primaryModifier`。

### 五、节点悬浮反馈

节点卡片原来只有选中态（`border-primary` + 淡环）。现在复用已有的 `hovered` 状态：悬浮但未选中时 `border-primary/50 ring-1 ring-primary/10 shadow-md`，加 `transition-[border-color,box-shadow]`，鼠标扫过就能看出指到了哪个节点。

### 六、标记保存连线

`insertAssets` 增加第三个参数 `{ nodeId, connectFrom, label, action }`：`connectFrom` 会在新建节点后用 `connectionToNewNode` 从源端口拉一条连线，`label` 决定节点名，`action` 是撤销记录里显示的名字。标记保存因此变成官方行为：新建「<节点名> - 标记」图片节点、接回源节点，并用 `workflowSpinoffPosition` 落在源节点右下方（和「创建副本」同一套偏移）。

### 七、验证

`tsc -b`、`oxlint`、`oxfmt --check` 全过；画布 60 项测试全过。`WorkflowNodeView.test.tsx` 的排序断言改为同时读 `aria-label`（纯图标按钮没有文字），并把 `截帧` 统一成官方的 `截取视频帧`、`全屏预览` 改成 `全屏`；`WorkflowCanvasEditor.test.tsx` 里「左键平移 + Shift 框选」那条按官方语义重写为「移动工具左键框选、中键平移，切抓手才平移」。

**未做**：官方设置页的改键；真实浏览器实屏复核（本轮结论来自 Vue 源码对照与 jsdom 测试）。

### 八、框选时不该出现的面板（2026-10-20 补）

用户实测：在移动工具下用鼠标拉框选，**文本节点下面那块「提示词与参数」面板会被拽出来**。

原因不是框选本身，而是 React Flow 的框选语义：拖动过程中每碰到一个节点就立刻把它置 `selected`，而我们的面板显示条件是 `selected && capability.expandedPanel`，于是拉框经过 `textNode` 时它的面板就跟着弹，一路扫过去满屏面板。

官方的做法是：框选进行中（`userSelectionActive`）不渲染逐节点 UI，只有框选结束后才把选择结果交给选区悬浮条。我们照这个改：

```tsx
const selecting = useStore((state) => state.userSelectionActive ?? false);
...
{selected && !multiSelected && !selecting && capability.expandedPanel && (
  <div data-node-panel ...>
```

两处顺带说明：

- `!multiSelected`：多选时逐节点面板会让整屏都是输入框，官方多选时也只给选区悬浮条；单选才显示面板。
- `data-node-panel`：给测试一个稳定选择器，避免用文案 `querySelector`。

回归测试 `hides the expanded panel while a box selection is in progress` 覆盖两段：`userSelectionActive = true` 时 `[data-node-panel]` 不存在；置回 `false` 后同一节点渲染出面板。测试的 `useStore` mock 也改成可变 `storeState`，能切换「正在框选 / 框选结束」两种状态，而不是永远返回同一个 stub。

画布测试 61 项全过，`tsc -b` / `oxlint` / `oxfmt --check` 通过。

### 九、裁剪没有输出图片（2026-10-20 补）

用户实测：图片节点「裁剪」拉完框点保存，素材库多了一张图，但那图是空白的。

根因在 `WorkflowMediaTools.save()` 的绘制分支：

```tsx
const ctx = result.getContext("2d")!;
if (mode === "grid") ctx.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height);
```

只有宫格切分往新画布上画了图，裁剪模式虽然创建了 `result` 画布并算出区域，却什么都没画，`toBlob` 导出的是一张全透明 PNG —— 上传、建节点、提示「已生成 1 张图片」全都正常，所以看起来像「裁剪没有输出」，实际是输出了一张空图。

改法是把绘制从分支里提出来，两种模式共用同一段 `drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)` —— 宫格和裁剪本来就是同一件事：把源图的一块搬到新画布。

坐标空间是对的，不用额外换算：`canvas.width = image.naturalWidth`，而指针坐标在 `point()` 里已经按 `canvas.width / rect.width` 映射到画布像素，所以 `crop.start/end` 就是自然像素坐标，可以直接当源矩形用。

### 十、截帧图标改用画框语义

官方视频节点的「截帧」下拉图标是 Tabler `IconPhotoScan`（照片 + 取景角标）。我们之前把三个 `capture*` 工具的 `icon` 都写成 `"scan"`，映射到 Lucide 的 `Scan`（四个角标，看着像扫码），用户反馈「截帧图标没有换」。

改法是在能力表里把三个 `capture*` 的图标标识改成新的 `"photoScan"`，`canvasIcons.ts` 里映射到 Lucide `Frame`（画框），并给 `ToolIconName` 补上这个值、删掉不再被引用的 `"scan"`。视图里的兜底也一起改了：`toolIconComponents[editTools[0]?.icon ?? "photoScan"]`。图标标识只有能力表一处声明，映射只有 `canvasIcons.ts` 一处，改的是一个值而不是三处判断。

### 十一、选区悬浮条只在多选时出现

用户反馈「点击节点也会出现打组条」。原因是显示条件写成了「只要有选中节点」。官方 `selectionToolbar.vue` 的条件是：

```
visible = selected.length > 0 && (nodesSelectionActive || hasGroup)
```

`nodesSelectionActive` 指的是**框选出来的多选**，单选一个节点不算。所以改成：

```tsx
const showSelectionToolbar = selectedNodes.length > 1 || selectedHasGroup;
```

单选节点时既没有悬浮条也没有面板互相抢位置，框选到多个才出现 `[水平排列][垂直排列][宫格排列] │ [创建副本][打组][解组]`。

### 十二、一次事故与恢复（记录在案）

收尾时我用 PowerShell 的 `Get-Content -Raw` 读 `workflow-node-capabilities.ts` 做正则替换写回，中文全部变成乱码：这台机器的 `Get-Content` 按 ANSI（GBK）解码 UTF-8 文件，`Set-Content -Encoding UTF8` 再写回，双重编码不可逆。发现后我先试过反向还原（读成 UTF-8 → 编码回 GBK → 按 UTF-8 解），BOM 与不可映射字节导致只能恢复一部分，放弃。

更糟的是我随后 `git checkout --` 该文件，把并发写入者尚未提交的扩展版（`mark`/`crop`/`grid`/`history`/`inpaint`/`lighting`/`angle`/`panoramaImage` 等 8 个工具、`side`/`group`/`icon`/`expandedPanel` 等字段）一起覆盖掉了。

恢复办法：用之前的乱码副本当**结构蓝本**（代码部分全是 ASCII，未受损），逐段读出每个工具的 `id`/`icon`/`group`/`side`/`appliesTo` 与每个节点的 `tools` 顺序、`handles`、`common`，重写整份文件，中文标签与注释按语义重写。重建后 `npx vitest run src/domains/generation` 527 项全过，`tsc -b`、`oxlint`、`oxfmt --check` 通过，说明结构未被改变。

教训（已据此调整做法）：

1. **不要用 PowerShell 惯用命令改源码里的中文**，尤其 `Get-Content -Raw` 读 + `Set-Content` 写的组合；要么用 `edit`/`write` 工具，要么显式指定 `-Encoding utf8` 读写。
2. **不要对可能有未提交改动的文件用 `git checkout --`**。先用 `git diff --stat`、`git stash` 或复制到 `.cache` 备份再动手。

## 2026-10-20：素材库两种视图、文件夹落点与多段截取

这一批是用户连着提的三件事：素材库选择器要「扁平 / 文件夹」两态、文件夹模式下上传要落到所选文件夹、视频「截取片段」一次要能截多段。

### 一、素材库选择器的两种视图

原来只有一个网格，所有素材平铺。现在工具栏多一个两态切换（`role="group"` + `aria-pressed`），和素材库页面同名同图标：

| 视图 | 表现 |
| --- | --- |
| 扁平 `LayoutGrid` | 所有素材一个网格，和以前完全一致（默认） |
| 文件夹 `FolderTree` | 左侧多一列文件夹：「全部素材」「未归档」+ 各级文件夹，右侧仍是扁平网格 |

几条实现约束：

- 文件夹树来自 `getLibraryFolders(projectId)`，只在**打开且切到文件夹视图**时才请求（SWR key 为 `null` 时不发请求），不增加扁平视图的开销。
- `projectId` 优先用显式传入的 prop，没传时从素材自带的 `projectId` 推断，这样四个调用点不用各改一遍。
- 「全部素材」是查看口径、不是容器，用 `null` 表示；「未归档」是 `folderId` 为空，用空字符串表示，两者区分开才不会互相吞掉。
- 每行右侧的数字是**当前搜索/类型过滤之后**的数量，和右侧网格一致。
- 切视图不丢已选、不重置搜索；回到扁平视图会清掉文件夹筛选。

### 二、上传落到所选文件夹

`onUploadAsset` 的签名从 `(file)` 扩成 `(file, folderId?)`，四个调用点把 `folderId` 透传给 `uploadMediaAsset(file, projectId, folderId)`（这个接口本来就支持第三位）。选择器只在「文件夹视图 + 选中真实文件夹」时传值：

- 「全部素材」→ 不传（观察口径，无容器语义）
- 「未归档」→ 不传（没有文件夹就是未归档）
- 具体文件夹 → 传该 id

上传返回的素材自带 `folderId`，所以选完文件夹立刻能在这个文件夹里看到它，而不是永远掉进未归档。

### 三、截取片段：展示不全、多了滑块、支持多段

**展示不全的根因在弹窗外壳**，不在裁剪面板：`GenerationModalShell` 的 `section` 是固定高度 + `overflow-hidden`，内容区只是 `overflow-auto` 而没有撑成「可滚动剩余高度」，内容超长就被直接裁掉（全屏也一样，因为高度是变量控制的固定值）。改法是把内容区改成 `flex h-full min-h-0 flex-col`，中间 `min-h-0 flex-1 overflow-y-auto`，底部操作条 `shrink-0`——取消/执行固定在底部，中间自己滚。

**滑块**：官方 `videoActions.vue` 只有「开始时间 / 结束时间」两个数字输入，没有每条边界一条 `range`。我们多出来的两条滑块已删除，数字输入改成一行紧凑布局（标签 + 输入 + 秒），旁边显示当前片段时长。

**多段截取**：后端 `ProcessRequest` 只有单组 `start/end`，一次调用只出一段。所以没有改后端，而是把前端改成片段列表：

- 状态从 `start/end` 变成 `segments: {id, start, end}[]` + `activeIndex`，时间轴和输入框都绑定**当前片段**，点「片段 N」切换当前片段。
- 「添加片段」新增一段（默认整段，用户再拖边界），「删除片段」至少保留一段。
- 执行时对每段调一次 `process`，每段产出独立素材，最后由 `onAssets` 一次性建多个新节点；进度显示「正在截取第 2 / 3 段…」，任一段失败会保留已成功的段落并在错误里报数量。
- 命名按官方改成「起始–结束 秒」：`开场 · 0.00–2.50 秒`。否则三段都叫「… · 截取片段」无法区分。

如果要的是「多段合成一个视频」，那是 ffmpeg `concat` 的活，需要在后端加 `segments` 字段并在服务里拼一次；当前实现是**一段一个节点**，这里明确区分，不做假合并。

### 四、项目素材库页面：同一套两态

素材库页面的「浏览范围」其实早就存在（`browseScope: directory | all`），但被塞在「筛选」弹窗的下拉里，等于没有。现在：

- 在工具栏「新建文件夹」右侧把它做成显眼的「扁平 / 文件夹」两态切换，图标与选择器一致（`LayoutGrid` / `FolderTree`）。
- 删掉筛选弹窗里重复的「浏览范围」下拉——一个设置只留一个入口。
- 测试跟着改：原来靠「浏览范围」combobox 切换的用例，改成点工具栏的「扁平」按钮，并断言「文件夹」按钮 `aria-pressed=true`。

### 五、验证

`tsc -b`、`oxlint`、`oxfmt --check` 全过；画布与截取相关 64 项、素材库页面 35 项、生成弹窗与工作区 97 项、素材库选择器新增 5 项全过。

## 2026-10-20 补记：多段截取的胶片带与片段切换

上一节把「截取多段」做出来了，但只解决了「能截」，没解决「看得见」。用户提的是一个很实际的问题：三条片段如果只有上面一条整段胶片，用户根本记不住「片段 2」到底是哪几秒。

### 一、抽帧逻辑抽成一份

原来 seek 循环焊在 `WorkflowVideoTrack` 里，只有一个使用方。片段行也要胶片，若再写一份就是复制逻辑，因此抽到 `lib/video-filmstrip.ts`：

- `filmstripTimes(start, end, count)`：纯函数，按区间均匀取每格中点，且最后一个点不越过终点（避免 seek 到片尾静帧）。可测，已有 5 项用例。
- `captureFilmstrip(src, opts, onFrame, onError)`：用独立离屏 `<video>` 解码，返回取消函数；带 20 秒超时降级。

时间轴（整段 10 帧 160×90）和每行胶片（本段 4 帧 96×54）都调这一份实现。

### 二、每段右侧一条自己的胶片

`WorkflowVideoSegmentStrip`：给定 `src + start + end`，只渲染这一段区间的缩略图，宽度固定 112×36，放在片段行右侧、删除按钮左边：

```
[片段 1] 开始 [1.20] 秒  结束 [4.50] 秒  时长 3.30 秒   [▣▣▣▣]  [×]
[片段 2] 开始 [8.00] 秒  结束 [9.20] 秒  时长 1.20 秒   [▣▣▣▣]  [×]
```

两个关键取舍：

- **不落盘**。缩略图是 `canvas.toDataURL` 的 base64，只进 `useState`，不上传、不写 localStorage/IndexedDB、不进节点数据。按 160×90 @0.65 估算约 2–4KB/帧，整段 10 帧约 20–40KB，单行 4 帧约 4–6KB，纯内存且随卸载回收。代价是每次打开重新抽帧，换来零存储增长和不会留下过期缩略图。
- **防抖 260ms**。拖边界时 `start/end` 连续变化，若不防抖会每动一下开一个解码器。停手后才抽，且区间变化立刻 `dispose()` 暂停并卸掉 `src`。

### 三、新片段默认不重复

原来「添加片段」默认也是整段覆盖，三条胶片长得一模一样，等于没解决用户的问题。改成 `nextSegmentRange(segments, duration)`：

- 接在**最靠后**的片段之后，留 `min(0.5, duration/20)` 的缝；
- 若已经排到片尾，退到最后四分之一（至少 0.2 秒），用户再拖。

有 5 项用例覆盖（首段整片、接续、乱序取最远、片尾回退、时长为 0）。

### 四、点行即切换并跳转预览

点「片段 N」或该行任意位置，会把该段设为当前片段并把视频预览跳到它的起点——否则用户切到第 2 段还要自己找它在第几秒。行高亮 `border-primary`，上方时间轴编辑的始终是当前片段，列表上方有文字说明这一点。

### 五、验证

`tsc -b` 0、`oxlint` 0、`oxfmt --check` 通过。新增 `WorkflowAVTools.test.tsx` 4 项（无 `input[type=range]`、首段整片且删除禁用、添加后两行各有自己的胶片、点行切换 `aria-pressed`）+ 区间取样 5 项 + 片段命名与默认区间 10 项，相关 12 项与画布 66 项全过。

## 2026-10-20：与 toonflowLocal 的画布差异、连线逻辑问题与节点底部提示词面板

用户问的是三件事：和 `E:/Amireux/Music/AI漫剧/toonflowLocal` 的画布还差什么、连线/流程逻辑有没有问题、以及**文本节点下面用于模型输入的那块 UI（图片生成、视频生成同样）是不是丢了**。结论：确实丢了，我们从改能力表那轮起只留了一个裸 `Textarea` + 原生 `select` + 一个「生成」按钮，官方那套 `promptCard` 的引用条 / 富文本提示词 / 分组模型选择 / 规格控件 / 圆形发送按钮全没了。这一节先记差异与逻辑问题，再记补回来的实现。

### 一、端口对照（`packages/nodes/*/src/index.vue` 的 `defineOptions.handles` vs `lib/workflow-node-capabilities.ts`）

| 节点 | 官方 target | 官方 source | 我们 target | 结论 |
|---|---|---|---|---|
| 文本 | `VIDEO, IMAGE, STRING` | `text: STRING` | `TEXT, STRING, IMAGE, VIDEO` | 等价（多收 `TEXT`，`TEXT↔STRING` 本来兼容） |
| 图片素材 | `IMAGE`（label「来源图片」，未限条数） | `image: IMAGE` | `IMAGE`（非 multiple） | 官方可连多条，我们只能一条 |
| 视频素材 | **没有 target** | `video: VIDEO` | `VIDEO`（非 multiple） | 官方不允许连入；这是我们有意保留的超集 |
| 音频素材 | **没有 target** | `audio: AUDIO` | `AUDIO`（非 multiple） | 同上 |
| 图片生成 | `IMAGE, STRING` | `image: IMAGE` | `IMAGE, TEXT` | 等价 |
| 视频生成 | `IMAGE, VIDEO, AUDIO, STRING` | `video: VIDEO` | `IMAGE, VIDEO, AUDIO, TEXT` | 等价 |
| 音频生成 | `IMAGE, AUDIO, STRING`（label「图片或音频限1个，文本不限」） | `audio: AUDIO` | 相同，另加 `singleReferenceOf` 强制 | 官方只在 label 里约定上限，我们在 `validateConnection` 真拦了 |
| 3D 导演台 | `STRING, IMAGE, VIDEO` | 无 source | 相同 | 一致 |

### 二、连线/流程逻辑的四个已知问题

1. **素材节点的单入边是刻意的**。`lib/workflow-node-output.ts` 的 `resolveWorkflowOutput` 对「能落素材」的中转节点只看 `edges.find(edge => edge.target === node.id)`，也就是**第一条**入边。所以素材节点把 `in` 端口设成非 multiple 是自洽的；反过来，如果为了对齐官方而放开多条，就得先决定"以哪条为准"，否则表现为静默按第一条。
2. **`singleReferenceOf` 的判定绑在 `multiple` 上**。`node-connection.ts` 里只有在目标端口 `multiple: true` 时才会检查"音频生成只能引用一份图片或音频"。现在的音频生成端口确实是 multiple，所以规则生效；但改端口配置会静默让这条规则失效，属于隐式耦合。
3. **边上的数据类型来自端口声明，不是真实输出**。`inferEdgeDataType` 取源端口的第一个声明类型，而 `singleReferenceOf` 又用 `edge.dataType` 判定，两边都以端口声明为准而不是节点实际输出，节点输出类型和端口不一致时（例如文本节点实际输出 `STRING`、端口写 `TEXT`）判断依据会偏。
4. **无效连线是静默的**。`onConnect` 校验失败直接 `return`，拖动过程中也没有 valid/invalid 端口变色——官方 `nodeSkeleton.vue` 有 `data-connection-status="valid|invalid"` + `el-color-primary`/`dashed`/`danger` 三态。用户"连不上却不知道为什么"就是这个原因。

第 1、2、3 条不动结构改不干净，先记录；第 4 条本次只补了面板侧的可读反馈（面板顶部写清"还没有可用的 X 模型"、失败原因），端口高亮留作后续。

### 三、这次补回来的提示词面板

新增 `components/canvas/WorkflowNodePromptPanel.tsx`，文本 / 图片生成 / 视频生成 / 音频生成四个节点共用，按 `capability.settingsKind` 取差异，视图里没有 `node.type ===` 分支：

- **外壳复用** `GenerationComposerPanel`（生成弹窗那份），不再为画布手写第二套表单；
- **引用条**：缩略图 + 序号 + 删除，序号与视频首尾帧顺序一致，取代原来那条一行几个小方块的临时实现；
- **提示词**：复用 `PromptEditor`（富文本、可粘贴 Markdown），右上角「展开」进入与官方 `promptInput` 相同的大编辑器对话框；
- **模型**：新增 `components/GenerationModelSelect.tsx`，按供应方分组、可搜索、带模型/供应方品牌图标；`WorkflowNodeSettings` 也改用它，原来的原生 `select` 删除，全仓不再有第二份模型选择；
- **规格**：图片用 `ImageGenerationSpecControl`（比例 + 分辨率，受路由 `paramCombos` 约束），视频用既有的 `WorkflowVideoSettings`（生成模式 / 秒数 / 分辨率 / 比例 / 音频），其余参数收进「参数」下拉，避免官方那种把十几个参数平铺到节点下方；
- **提交**：`GenerationComposerPanel` 的提交按钮，文案取自 `lib/generation-kind-copy.ts`（生成图片/生成视频/生成语音/生成文本），生成中显示 spinner 并禁用，失败时把 `node.data.error` 显示在面板里。

状态全部真实：没有可用模型时按钮禁用并给出「设置 → 生成模型」的路径；未接真实模型时不伪造成功。

### 四、与官方仍存在的差异

- 官方提示词里可以 `@` 出行内引用 chip（`x-sender` 的 `Custom` 节点，点击可预览图片），我们的引用只能靠连线产生，提示词里没有行内引用。
- 官方发送按钮是纯图标的圆形按钮，我们跟随本仓 `GenerationComposerPanel` 的「图标 + 文案」胶囊形态。
- 官方生成中按钮转 loading 后不能停（Toonflow 也没有取消接口），我们同样只禁用不提供停止。
- 官方图片节点会按图片原始宽高 `resizeImage` 自适应卡片尺寸，我们的节点尺寸固定，这是另一件事，未在本轮处理。

### 五、验证

`pnpm --filter react-spa-template build`（`tsc -b` + vite）通过、`oxlint src/domains/generation` 0 warning/0 error、`oxfmt --check` 全仓通过。新增 `WorkflowNodePromptPanel.test.tsx` 7 项：模型选择器与提交文案、图片规格控件出现条件、视频设置顶替图片规格、提示词+模型双条件才可提交、提交回调、引用条序号与按边删除、失败原因原样显示。`src/domains/generation` 全量 78 个测试文件 563 项通过。

## 2026-10-20 补记：时长 / 分辨率 / 画幅 / 比例改成下拉

上一节交付的面板，四项生成参数还是「图片用 `ImageGenerationSpecControl` 的弹层、视频用 `WorkflowVideoSettings` 的弹层」两套入口，而且都只在**选中模型**后才有内容：没选模型时图片节点那块直接不渲染，视频节点只剩一个空标题的按钮。用户看到的结论就是「时长、分辨率、画幅、比例没了」。

改法是把四项统一成**一个下拉**（官方 `generationSettings.vue` 就是这个形态：底部按钮显示当前值，点开才是完整设置），图片与视频共用同一份实现。

### 一、一项事实源

`lib/workflow-generation-options.ts` 的 `resolveGenerationOptionFields({kind, route, values})` 现在唯一决定这四项：

| 字段 | 取值来源 | 模型未声明时 |
|---|---|---|
| 比例 | 路由 `aspectRatio` / `ratio` 的候选 | 退回官方通用比例 `16:9 / 9:16 / 1:1 / 4:3 / 3:4`，且**始终可点**（比例是界面级候选，支持范围由供应商校验） |
| 分辨率 / 画幅 | 图片 `resolution` / `resolutionType` / `imageSize`；视频 `resolution` | 图片退回官方缺省 `2K`；视频没有候选，置灰并提示「该模型未声明分辨率」 |
| 时长 | 视频 `duration` 的候选 | 置灰并提示「该模型未声明时长」 |

没选模型时三项一起置灰、提示「选择模型后可设置」——和官方 `:disabled="!selectedModel"` 一致，但**控件本身始终渲染**，不会再出现「整块消失」。

`generationOptionParamNames` 同时导出，面板用它把这几项从「参数」下拉里排除，避免同一个参数出现两个入口。

### 二、下拉形态

`components/canvas/WorkflowGenerationSettings.tsx` 负责触发器和弹层，`WorkflowGenerationOptionFields.tsx` 只负责画分区：

```
[生成设置 ▸ 16:9 · 1080p · 5秒]        ← 底部工具条上的触发器
        ↓ 点开
生成模式  [首尾帧必填 ▾]                ← 视频才有
时长     [5 ▾]
分辨率   [1080p ▾]
比例     [▥16:9][▯9:16][□1:1][▭4:3][▯3:4]   ← 5 列图形按钮，官方同款
生成音频 [ ]
```

摘要顺序照官方写成「比例 · 分辨率 · 秒数」，纯数字时长补「秒」。`WorkflowVideoSettings` 收窄为「生成模式 + 生成音频 + 帧映射提示」，四项参数不再由它渲染；原来的 `ImageGenerationSpecControl` 也从画布面板撤掉（生成弹窗里保留，那里需要 `paramCombos` 组合约束）。

### 三、验证

`tsc -b` 0、`oxlint` 0、`oxfmt --check` 0、`vite build` 通过。新增 `WorkflowGenerationOptionFields.test.tsx` 8 项（三个字段的读取、图片叫「画幅」且缺省 2K、通用比例不受模型影响、未选模型全员置灰、路由默认值回填、渲染与回写、图片没有时长），改写 `WorkflowVideoSettings.test.tsx` 为 10 项（模式列表/未选模型不显示模式、模式回写、音频开关、无声明时不显示音频、以及原有的自动切换与三条提示），面板测试补「触发器摘要」「图片下拉含画幅+比例」「视频下拉含时长+分辨率+模式+比例」「未选模型仍可见」。画布 83 项、`src/domains/generation` 79 个文件 571 项全过。

## 2026-10-21：视频候选过渡与历史记录布局修正

同日用户反馈后的交互调整：候选加载改为静默保留旧帧，移除加载文案、旋转图标和中央播放按钮，避免它们在每次换源时反复出现。播放/暂停只由底部控制条承载，节点内悬停/聚焦可见，历史预览常驻；失败时仍有错误提示及重试。

修正前一版“旧画面顶着”的实现：它仍立即修改当前 `<video src>`，随后新建旧源播放器重新解码，因而不能保住正在显示的帧。`CanvasVideoPlayer` 现按 URL 保持视频元素身份，等待候选保持透明，原元素暂停在原时间；`loadeddata/canplay` 确认已解码后在下一动画帧交接，200ms 淡入后再移除旧元素。切换期间截帧 ref 置空、防止把旧候选当新结果；过期回调被拒绝，可快速返回仍保留的候选。失败保留旧画面并明确提示及重试，不自动播放新候选。

尺寸规则修正本页此前“按显示 src 绑定尺寸”的说明：换源后不再因地址不匹配退回默认尺寸，保持已显示媒体尺寸，等新视频帧就绪再更新；节点宽度与媒体区高度以 200ms 过渡，减少动态效果偏好下取消动画。仍保留按媒体实际比例包裹，未恢复固定 240px 的空白预览框。

历史弹窗继续复用 `GenerationModalShell`；原 `max-w-3xl` 限制的是内层 section，外层对话框仍为 7xl，导致偏左。现用 `contentLayerClassName` 控制外层最大 960px，固定可用高度；左侧 232px 独立滚动列表，右侧主预览、固定高度且可滚动的提示词/模型/引用详情，底部确认栏固定。窄屏改为上方横向候选列表。节点与历史共用播放器；视频/音频引用使用类型图标，不再给视频 URL 渲染 `<img>`；预览就绪后才允许设为最终结果，单纯浏览不会改节点。

验证：lint/format/build 与 6 个文件 63 项测试通过；覆盖 StrictMode、旧 DOM 与播放时间保留、元数据不足以切帧、快速切换过期回调、淡入途中返回、失败重试和历史确认。隔离真实 `WorkflowCanvasEditor`（5196 / Edge headless 19385）延迟真实视频请求：旧元素身份、2 秒播放位置、430×313.25 节点尺寸保持不变；放行后竖屏加载及快速切回成功。24 条历史记录在 1360×900 下对话框居中且为 960×700，390×700 下无横向溢出，底部操作区可见；浅色/深色、横屏/竖屏已检查，无运行异常。截图与脚本：`.cache/video-history-20261021/`，未修改用户项目或调用供应商。

## 2026-10-21：媒体节点按实际比例包裹

依据用户本日提供的四张参考调整视觉比例。根因是节点按类型固定宽度、媒体另外限高，容器与媒体各自决定尺寸。`lib/workflow-media-layout.ts` 统一把实际图片/视频尺寸等比放入 420×360 的媒体边界；极端长宽比和小素材保留至少 160×80 操作区，内容用 contain 完整显示。`WorkflowNodeView` 读取图片 naturalWidth/naturalHeight 与播放器回报的视频 metadata，以实际显示地址绑定尺寸，避免切候选沿用另一张媒体的比例；节点只有 4px 内边距和 1px 边框，标题外置并标注源尺寸。

图片、视频、生成结果继续共用同一个节点视图，没有新增按节点类型的分支。空节点和音频/文本沿用能力表默认宽度；工具栏定位使用当前宽度，ReactFlow 测量变化后更新连线与布局。播放器 compact 模式填满适配后的区域，宽卡片全屏按钮纳入同一行网格。

验证：lint、format、build 通过，布局/节点/画布编辑相关 56 项测试通过。隔离 Vite 5196 + Edge headless 19385 挂载真实 `WorkflowCanvasEditor`，以参考截图裁出的测试图片和本地制作的两秒视频检查浅色/深色、16:9、约 3:4、1:1、9:16；横图媒体区 420×236.25，竖屏视频 202.5×360，均不裁切。生成节点横图→竖图→横图切换成功，连线端点随高度更新；无浏览器运行异常。证据位于 `.cache/media-layout-20261021/`。这是隔离组件画布验收，没有调用生成供应商，也没有改写用户项目数据。

## 2026-10-20：提取音轨与分离音视频的弹窗及执行修复

参考 `toonflowLocal/packages/nodes/videoNode/src/components/videoActions.vue` 的 `open/process` 与模板：提取和分离点开即执行，520px 弹窗位于 15vh，高度随内容变化；处理中隐藏关闭按钮、阻止遮罩/Escape 关闭，显示进度、取消及加载按钮。成功生成独立节点并保留源视频；分离结果按静音视频、音轨排序。当前共用 `WorkflowAVTools` 直接组合现有 Radix 基础组件，标题读取节点能力表，避免固定高度的生成窗口引入空白及全屏按钮。

根因是自动执行 effect 与卸载清理不兼容：StrictMode 重放 effect 时取消第一次请求，而 `started` 阻止第二次执行。严格模式测试复现请求已 aborted、分离只执行第一步以及真实错误被“处理已取消”覆盖。改为可清理的延迟启动，只对提取/分离自动执行；变速等待选好倍率再提交。请求期间防重入、成功后检查取消状态，卸载不回写节点；用户取消关闭弹窗，真实失败保留错误及重试入口。服务端处理接口不变。

实屏还发现加工结果套用了复制节点的 32px 偏移，叠盖源视频。布局层新增 `workflowOutputPositions`，使用测量尺寸和分组绝对坐标，把加工结果放到源节点右侧 80px、纵向间隔 320px，并避开已有节点；`insertAssets` 用 `outputOf` 引用源节点，仍一次插入同批结果。

验证：前端 lint/format/build 通过；5 个相关前端测试文件共 59 项通过，包含 StrictMode、失败重试、取消、卸载、变速确认与分组内结果避让；现有 Go media 处理专项测试通过。隔离服务端 18127 / 前端 5187 用真实 4 秒视频完成浏览器请求与画布节点插入，ffprobe 确认 AAC 音轨 4.017 秒、静音视频仅视频流 4 秒。证据：`.cache/av-parity-20261020/` 下 `extract-1.png`、`separate-2.png`、`canvas-result.png`、`browser-results.json`；请求截图暂停网络仅用于截取处理中状态，随后放行真实接口，不替换响应。此前“无浏览器视觉验收”的记录是当时状态，以本次此两项工具的实测为准。
