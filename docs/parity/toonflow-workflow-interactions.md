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

