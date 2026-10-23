# 3D 导演台功能对照验收清单

判定对象：AiInfiniteCanvas 导演台（`E:\Amireux\Music\AiInfiniteCanvas\infinite-canvas\web\public\director`）
判定标准：本表每一行都必须在我们自己的 React 模块里有等价行为，并留下实测证据。
计划与阶段划分见 [PLAN.md](./PLAN.md)。

状态取值：`待开发` / `进行中` / `已验收`。只有实测通过才可写 `已验收`，并附证据路径。

## A. 角色系统

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| A1 | 8 种素体 | 男性/女性/宽厚/健壮/纤细/少年/儿童/二头身，参数化比例 | `spec/body-types.ts` 8 套精确参数 + `rig/mannequin.ts` 参数化装配；`body-types.test.ts`、`mannequin.test.ts`、`DirectorCharacterPanel.test.tsx` | 已验收（单测） |
| A2 | 20 组整身姿势 | 站立…看手机，含精确关节角度 | `spec/poses.ts` 20 组 + 角色面板姿势按钮；`poses.test.ts`、`DirectorCharacterPanel.test.tsx` | 已验收（单测） |
| A3 | 逐关节调节 | 11 组 25 通道滑杆（身体/躯干/头/左右肩肘髋膝） | `spec/poses.ts` 分组表 + 角色面板按组渲染滑杆；`setCharacterChannel`/`setCharacterControls` 有测试 | 已验收（单测） |
| A4 | 关节角度上限 | 二头身 58°、儿童 72°、其余 90° | `spec/body-types.ts` `jointAngleLimit()`，写入前夹紧；`body-types.test.ts` | 已验收（单测） |
| A5 | 角色配色 | 8 色轮转，取第一个未用色 | `spec/body-types.ts` `nextCharacterColor()`，面板 8 色按钮；`body-types.test.ts`、`DirectorCharacterPanel.test.tsx` | 已验收（单测） |
| A6 | 角色标签与选中态 | 名称标签 + 轮廓高亮 | 名称牌为 CanvasTexture Sprite，随 `scene.showLabels` 开关（`scene-builder.ts` `syncLabel`）；选中描边用 `THREE.BoxHelper` 且取主题强调色（`DirectorStageViewport`）；`scene-builder.test.ts` 4 条标签用例 | 已验收（单测） |

## B. 场景

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| B1 | 场景对象树 | 按 角色/物体/机位 分组，可见性与锁定 | `ui/DirectorScenePanel.tsx`：每行选中/可见/锁定/删除；`DirectorScenePanel.test.tsx` | 已验收（单测） |
| B2 | 变换控制 | 移动/旋转/缩放三模式，网格吸附步长 1 米 | 变换面板按 X/Y/Z 滑杆分别调位置/旋转/缩放（滑杆式，未做 gizmo），`网格吸附` 开关 + `snapVector` 贴 1 米；`project-operations`/`scene-builder` 测试 | 已验收（单测；滑杆替代 gizmo） |
| B3 | 地面 | 高度 −5…5、透明度 0…1、阴影承接 | 场景面板地面高度/不透明度/显示地面；`scene-builder.test.ts` 覆盖位置与透明度 | 已验收（单测） |
| B4 | 天空与环境 | 背景色 + 天空 + 环境光 | `scene.background` 取 `backgroundColor`，另有 AmbientLight + HemisphereLight；无独立天空渐变/太阳 | 部分（背景色+环境光；天空渐变未做） |
| B5 | 全景球 | 导入 2:1 等距柱状图，半径 10…300，水平旋转 ±180° | 球体 + 半径/偏航滑杆齐；`setPanoramaTexture` 可贴图，但面板暂无图片导入入口 | 部分（参数齐；导入入口未接） |
| B6 | 6 种几何体 | 立方体/球体/圆柱体/环状体/圆锥/棱锥 | `spec/scene.ts` `geometryKinds` + 场景面板一排按钮 → `addGeometry`；`geometryKinds` 有测试 | 已验收（单测） |
| B7 | 视图画幅框 | 自动 + 7 种比例覆盖层 | 工具栏画幅按钮 + `DirectorStageFramingOverlay` 按 `aspectPresets` 画框；`spec/scene.ts` `aspectPresets` 测试 | 已验收（单测） |
| B8 | 九宫格辅助线 | 可开关 | 工具栏「构图线」开关 → 覆盖层九宫格；`DirectorStageToolbar.test.tsx` | 已验收（单测） |

## C. 群众阵列

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| C1 | 行列阵列 | 行/列各 1…12，默认 3×3 | `model/crowd.ts` + `addCrowd`/`resizeCrowd`；`crowd-operations.test.ts`、`crowd.test.ts`、`DirectorCrowdPanel.test.tsx` | 已验收（单测） |
| C2 | 间距与体型 | 间距 0.1…10，可选素体，整体作为一组移动 | 同上：`normalizeCrowdSize` 用 `sceneLimits` 夹紧，`resizeCrowd` 同步素体与成员；组移动留给 S6 组轨道 | 已验收（单测；组轨道待 S6） |

## D. 机位与截图

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 多机位管理 | 增删改、重命名、切换当前机位 | `ui/DirectorCameraPanel.tsx` + `addCamera`/`removeCamera`/`setActiveCamera`/`updateCamera`；`camera-operations.test.ts`、`DirectorCameraPanel.test.tsx` | 已验收（单测） |
| D2 | 机位朝向 | 手动旋转 或 注视某个对象 | `targetMode` 手动/对准对象、注视对象下拉、注视点 XYZ 滑杆；`camera.targetMode` 切换在数据层有测试 | 已验收（单测） |
| D3 | 视野角度 | FOV 10…120，步长 0.1 | `sceneLimits.cameraFov` + 机位面板视野滑杆，写入夹紧、渲染再兜底 | 已验收（单测） |
| D4 | 导演/机位视角切换 | 视口跟随机位取景 | 工具栏「导演视角/机位视角」，机位视图下关掉轨道控制器避免误改取景；`DirectorStageToolbar.test.tsx` | 已验收（单测） |
| D5 | 当前机位截图 | 单张当前取景 | `capturePreset("current")` + 工具栏「截图」；`capture.test.ts`、工具栏按钮回调测试 | 已验收（单测） |
| D6 | 四方位截图 | 水平 90° 间隔 4 张 | `captureAzimuths("four")` + 工具栏「四方位截图」；`capture.test.ts`（10） | 已验收（单测） |
| D7 | 十二方位截图 | 水平 30° 间隔 12 张 | `captureAzimuths("twelve")`；同上 | 已验收（单测） |
| D8 | 截图查看器 | 缩略图列表、大图查看、清空 | `ui/DirectorCaptureViewer.tsx`（缩略图网格、关闭、保存为图片节点）；`DirectorCaptureViewer.test.tsx` | 已验收（单测） |

## E. 模型与素材

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| E1 | 本地模型导入 | 仅 .fbx/.obj，导入后落本地库 | `model/asset-store.ts`（IndexedDB）+ `stage/model-loader.ts`（FBX/OBJ 解析、归一化到 1.8m 贴地）；`asset-store.test.ts`、`model-loader.test.ts`（垃圾文件抛错不静默） | 已验收（单测） |
| E2 | 模型库 | 列出已导入模型，点击放入场景 | `ui/DirectorModelPanel.tsx` + `addModelAsset`/`addModelProp`/`removeAsset`；`asset-operations.test.ts`、`DirectorModelPanel.test.tsx` | 已验收（单测） |
| E3 | 模型缺失继承 | 换设备/清缓存后标记缺失，重新导入后继承原布置 | 二进制读不到时 `onModelError` → 面板标「模型文件缺失」，对象与布置保留在数据里；重新导入后按 assetId 复用原布置 | 部分（单测覆盖提示；跨设备继承待端到端验证） |

## F. 时间轴

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| F1 | 多轨关键帧 | 位置/旋转/缩放/姿势/FOV 各一条轨 | `state/timeline-operations.ts`（`upsertKeyframe`/`removeKeyframe`/`moveKeyframe`/`keyframeValueFor`/`animatedProperties`）+ `ui/DirectorTimeline.tsx`；`timeline-operations.test.ts`（19）、`DirectorTimeline.test.tsx`（11） | 已验收（单测） |
| F2 | 帧率吸附与预览 | 关键帧 30fps 吸附，预览最高 60fps | 写入前一律 `snapTimeToFrame`（`clampTimelineTime`）；回放由 `rAF` 推进播放头、`stage.applyAnimation` 只覆盖显示不写回数据（`scene-builder.test.ts` 5 条采样用例） | 已验收（单测：吸附与采样；预览帧率由 rAF 决定） |
| F3 | 播放控制 | 播放/暂停/循环、空格快捷键、滚轮平移、Ctrl+滚轮缩放 | `DirectorTimeline`：播放/暂停/循环、播放头拖动、点关键帧跳转；外壳 keydown 空格播放暂停（输入框内不触发）；轨道区滚轮平移、Ctrl/Cmd+滚轮以播放头为锚点缩放（`zoomTimelineView`/`panTimelineView`/`timeToPercent`，6 条用例） | 已验收（单测） |
| F4 | 轨迹可视化 | 选中对象显示运动轨迹 | `scene-builder.ts` `setTrajectory` + 视口按 1/15s 采样位置轨道画线；`scene-builder.test.ts`（3 条轨迹用例） | 已验收（单测） |
| F5 | 撤销 | 关键帧与场景操作可撤销 | `state/history.ts`（快照栈，上限 200 步，同引用不入栈）+ 外壳所有编辑走 `commit`；Ctrl/Cmd+Z 撤销、加 Shift 重做、时间轴「撤销/重做」按钮；`history.test.ts`（9）、`DirectorTimeline.test.tsx`（3 条撤销用例） | 已验收（单测） |

## G. 导出

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| G1 | 截图入库 | 截图直接作为素材插入画布，建立连线 | `components/canvas/WorkflowDirectorStage.tsx`：截图/视频 → `uploadMediaAsset` → `insertAssets`，画布按 `workflowSpinoffPosition` 生成节点 | 已实现（待浏览器实测） |
| G2 | 视频导出 | MP4 1280×720@30fps 6Mbps，H.264 | `stage/video-export.ts`（MediaRecorder + `canvas.captureStream`，固定 1280×720、6 Mbps、100 MB 上限）；`video-export.test.ts`（7） | 已验收（单测覆盖参数/进度/文件名；录制需浏览器实测） |

## H. 宿主与数据

| # | 功能 | 官方行为（证据） | 我们现状 | 状态 |
| --- | --- | --- | --- | --- |
| H1 | 点节点内容即全屏 | 用户决定 #3 | `WorkflowNodeView` 内容区 `role="button"` + `opensDirector`（查能力表）+ `GenerationModalShell` 新增 `initialFullscreen`；工具栏「打开导演台」按钮保留 | 已实现 |
| H2 | 主题跟随亮暗 | 用户决定 #2：仅 chrome | director-stage UI 全部用 token 类（`bg-card`/`text-foreground`/`border-border`/`bg-primary`…），无硬编码色；3D 里的天空/地面/配色属于用户场景数据 | 已验收（静态检查） |
| H3 | 数据只增不改 | 新键 `params.directorStage`，旧 `params.director` 不动 | 新宿主只读写 `config.params.directorStage`，写回时展开原 config；旧键全仓已无读写点，不会被丢弃；解析失败时保留原始 JSON 不覆盖 | 已验收（单测 + 引用清零） |
| H4 | 删除节点行为 | 删节点只删连线，不删素材 | 沿用画布既有 `remove`，未改素材库 | 沿用（未回归） |

## 实测证据登记

| 阶段 | 证据 | 说明 |
| --- | --- | --- |
| S0 | `director-stage/spec/*.ts` | 比例/姿势/几何/画幅/上下限/连拍/视频参数，数值逐个对照上游产物 |
| S0 | `docs/dev/director-stage/PLAN.md` | 方案、阶段、数据契约 |
| S1 | `spec/body-types.test.ts`、`spec/poses.test.ts`、`rig/mannequin.test.ts`、`ui/DirectorCharacterPanel.test.tsx` | 8 素体 / 20 姿势 / 关节通道与限位 / 配色轮转 / 面板交互 |
| S2 | `stage/scene-builder.test.ts`、`ui/DirectorScenePanel.test.tsx`、`ui/DirectorTransformPanel.test.tsx`、`ui/DirectorStageToolbar.test.tsx`、`spec/scene.test.ts` | 对象树、地面/网格/背景、几何体、画幅覆盖层、构图线、名称牌、变换与吸附 |
| S3 | `model/crowd.test.ts`、`state/crowd-operations.test.ts`、`ui/DirectorCrowdPanel.test.tsx` | 行列/间距/素体、增删改与成员同步、越界夹紧 |
| S4 | `spec/capture.test.ts`、`state/camera-operations.test.ts`、`ui/DirectorCameraPanel.test.tsx`、`ui/DirectorCaptureViewer.test.tsx` | 机位 CRUD/注视/视野、连拍方位数学、查看器 |
| S5 | `model/asset-store.test.ts`、`stage/model-loader.test.ts`、`state/asset-operations.test.ts`、`ui/DirectorModelPanel.test.tsx` | IndexedDB 素材库、FBX/OBJ 归一化、垃圾文件抛错、摆放/删除连带 |
| S6 | `state/timeline-operations.test.ts`、`state/history.test.ts`、`ui/DirectorTimeline.test.tsx`、`stage/scene-builder.test.ts`（回放/轨迹） | 关键帧 CRUD 与 30fps 吸附、插值采样、视野缩放平移、撤销重做、轨迹、回放只覆盖显示 |
| S7 | `stage/video-export.test.ts` | 编码串选择、帧数、进度上限 99、文件名；录制本体需浏览器实测 |
| S8 | `lib/director-stage-config.test.ts` | 只增不改：新键写入时旧 `params.director`、提示词、模型、outputs 全部保留 |
| S9 | 全仓 `grep`：`WorkflowDirector3D`/`workflow-director` 引用为 0；`tsc`/`oxlint`/`vitest`/`vite build` 通过 | 旧引擎五个文件已删除，旧数据键无读写点 |

> 截图证据（`.cache/parity/director-stage/`）尚未采集：本会话没有可用的浏览器自动化工具，需人工按 PLAN.md §9 跑一遍后补。上表证据均为单测路径。

## 缺陷修复记录

### 2026-10-23 打开导演台显示「导演台数据为空」

现象：画布上点开 3D 导演台，看到的是错误页而不是工作台，且弹窗不是全屏。

根因两条，都在我这边：

1. `resolveDirectorStageState` 把 `params.directorStage === undefined` 当成解析失败。`parseDirectorStage(undefined)` 返回「导演台数据为空」，于是新建节点、以及只在旧键 `params.director` 里有数据的节点，全部走进错误分支。而错误分支当时只给了 `h-[70vh]` 且没传 `initialFullscreen`，所以同时表现为「没全屏」。
2. `parseDirectorStage` 里 `objects.length === 0 && cameras.length === 0` 直接判为坏数据。用户把对象全删掉再保存，这个场景以后每次打开都报错。

修法：

- 新增 `resolveDirectorStageState(raw, legacyRaw)` 三态判定：没数据 → 空白场景；有数据能读 → 用它；有数据读不出来 → 报错并保留原文。错误页与工作台都走 `initialFullscreen`。
- `parseDirectorStage` 的校验改成「连 objects/cameras/timeline/scene 任何一个字段都没有」才算外来数据，空场景合法。
- 新增 `model/legacy-import.ts`：把老引擎 `params.director`（`{objects, camera, settings, plans}`）只读转换成新文档——角色/几何体/颜色/变换（弧度→度）/机位/网格开关都还原，`ring`→`torus`、`capsule`→`cylinder`、`plane`→`box`。老键原样保留，界面顶部一行提示说明「已还原静态场景，分镜与灯光未迁移」。

测试：`legacy-import.test.ts`（9）、`director-stage-config.test.ts`（+5 三态）、`WorkflowDirectorStage.test.tsx`（9，含「点开即全屏」断言：出现「退出全屏」按钮）、`document.test.ts` 空场景契约改为合法。

### 2026-10-23 画布侧删掉连线后，全景图仍贴在场景里

现象：把图片节点连到导演台、在场景面板里「使用」这张全景图，之后回画布把连线删掉，导演台里那张全景图还在，点了也找不到来源。

根因：来源失效只在导演台内点「断开连线」时才处理（那条路走 `onRemovePanorama` → 画布删边 + `setPanorama(null)`）。画布侧删边、或上游把连线换成别的图，导演台完全不知道，`project.panorama` 里留着一个再也对不上的 `edgeId`。

修法：判定收到 `lib/director-panorama.ts` 的 `panoramaSourceMissing(panorama, panoramas)`——只对 `kind === "workflow"` 生效，找不到同 `edgeId` 的入边就是失效；本机导入的全景图不受影响。`DirectorStageShell` 用一个 `useEffect` 在失效时 `onChange(setPanorama(project, null))`，清掉后下一轮判定即为 false，不会反复写。判定与清理分居两层，视图层仍然不写业务规则。

顺带两处收尾：

- 模型导入的失败文案补上 `.glb`（`只支持 .glb / .fbx / .obj 模型文件`），此前漏了已经支持的格式。
- 外壳根节点补 `relative`：截图查看器与模型库弹层都是 `absolute inset-0`，根节点不定位时它们会去覆盖更外层的弹窗容器。

数据安全细节：`panoramas` 不再默认成 `[]`。调用方没传代表「这个宿主不接工作流」，此时不能把用户已经选好的全景图判定成来源失效清掉；只有真的给了候选列表才做失效判断。

测试：`lib/director-panorama.test.ts` 新增「全景图来源失效」4 条（连线还在 / 连线被删 / 连线换边 / 本机导入与空值）。

### 2026-10-23 批量改名事故与恢复（工具用法教训）

经过：想批量改四个文件里的一行 import，写成 `foreach ($pair in $edits[$k]) { $c.Replace($pair[0], $pair[1]) }`。PowerShell 把单元素数组摊平后 `$pair` 是**字符串**，于是 `$pair[0]`/`$pair[1]` 取到的是首字符和次字符——实际执行成了「整个文件把 `i` 换成 `m`」（三个文件）和「把 `}` 换成空格」（一个测试文件）。原本要做的字面量替换一条都没生效。

恢复：三个坏文件按仓库词表反推（对每个含 `m` 的词枚举 `m→i` 变体，取词表里出现最多的那个；`rounded-md`、`unit="m"` 这类合法写法人工保留），再逐个核对文件局部标识符；被空格化的测试文件直接重写。核验手段：`tsc` 抓语法与类型、`grep` 残留坏词、最后逐文件通读。

教训：

- 批量文本替换一律走 `edit` 工具或脚本文件，不在 PowerShell 里手搓 `foreach` + `.Replace`。
- `foreach` 的迭代变量不要再拿下标去取「第几个参数」：先确认它是数组还是字符串。
- 改完立刻跑 `tsc`，别攒到最后——这次正是下一步就跑了类型检查才发现整个文件被打坏。

验证：全仓 348 文件 / 2528 测试通过，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.34s。

### 2026-10-23 出边自动连线收口到 lib 并补测

问题：目标 ②「截图/视频建成节点并自动连线到下游」的实现整段内联在 `WorkflowCanvasEditor.insertAssets` 里（约 30 行：挑输出端口、旧节点补端口、连边），既在视图层写业务，也没有任何单测——这条能力一直是「跑通但没证据」。

修法：抽成 `lib/workflow-canvas-editing.ts` 的纯函数 `connectInsertedNode(graph, { fromNodeId, handleId, target })`，按素材类型在能力表里挑来源端口（导演台声明了 `capture` 与 `video`，只能靠 `dataType` 区分）；来源节点没存这个端口就按能力表补一条（只增不改）；连不上时原样返回。视图侧只剩一行调用，`handleSupportsType` / `getNodeCapability` 也从视图的 import 里撤掉。

测试：`workflow-canvas-editing.test.ts` 新增 4 条——截图接 `capture`、视频接 `video`、旧节点补端口后仍能连且不改写入参、来源不存在时返回原图不抛错。

验证：全仓 348 文件 / 2532 测试通过，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.32s。
### 2026-10-23 角色模型改为上游 UE4 人偶 GLB（原来是自己拼的胶囊人偶）

问题：用户反复指出「角色模型明显不对」。上游渲染的是**真实网格模型**，我们渲染的是程序化胶囊拼装，观感差一截。

根因（有证据，不是猜）：上游包 `index-C2rINwrZ.js` 里角色组件走 `Qk("/director/", "models/ue-mannequin-retopology.glb")` 加载 GLTF 网格，再按 Biped 骨骼（`Bip001 Pelvis_03` 等）套姿势与体型缩放；胶囊路径（`procedural-${bodyType}`）在上游只是备选。我们只实现了胶囊路径，而且五官是估的（`faceOffsetZ` 算出来没用上、鼻子 `*0.4`、嘴 `*0.5`），肩宽与髋距还只用了半宽。

改法（数据与渲染分层，两条路径共用一套契约）：
- `public/director/models/ue-mannequin-retopology.glb`（732.9KB，Sketchfab Standard，作者 William Luque）+ 同名 `.license.txt` 一起入库。
- 新增 `spec/rig-bones.ts` 作为骨骼契约唯一事实源：19 个骨骼名、基线骨骼缩放（只有 Spine1 是 `[1,1.02,1.02]`）、8 种体型的覆盖表、整体缩放（青少年 .88 / 儿童 .72 / 二头身 .56）、身高表（女性与纤细 1.98 / 宽厚与肌肉 2.08 / 青少年 1.78 / 儿童 1.46 / 二头身 1.18 / 默认 2.04）、默认手臂微曲（上臂 ±25°、前臂 25°）、标签间距 .18、角度上限（二头身 58 / 儿童 72 / 其余 90）、控制表→骨骼旋转与位移的映射（升米→英寸 `1/.0254` 落在骨盆 Z 轴）。
- 新增 `stage/ue-mannequin.ts`：单例加载 GLB、`SkeletonUtils.clone` 多开、材质各自克隆（胸口 logo 材质跳过换色）、`snapshotRig` 记静止姿势、`applyRigPose` 每次先复位再叠（否则多帧叠加会漂）、`alignToGround` 迭代贴地。装配三件事都写成对任意 `Object3D` 生效的纯函数并导出，测试不必真加载 700KB 模型。
- `rig/mannequin.ts` 重写成与上游同几何的**胶囊后备**：补上腹/胸接缝环、口鼻与眼睛嘴、拇指与手指、脚趾帽，肩髋改用全宽，`faceOffsetZ` 真正参与计算。
- `stage/scene-builder.ts`：角色先挂胶囊（立即可见），模型到手后原地替换成 GLB；`CharacterRenderer` 接口统一两条路径。
- 修掉一个存量 bug：`view.root.clear()` 会把名字牌一起摘掉，但 `view.label` 仍指着它，之后 `syncLabel` 认为已经存在而不再添加 —— 角色一旦重建，名字牌就永久消失。改为 `clearContent()` 只清内容、保留标签。

顺带两处显示优化：
- `heightOf()` 加进 `CharacterRenderer`（可选），名字牌按角色实际头高定位。原来固定 2.05 米，二头身（1.18 米）与儿童（1.46 米）的名字牌会飘在半空。
- 删掉重复的整体缩放：`alignToGround` 返回的已是含缩放的世界坐标顶高，之前又乘了一遍 `bodyRigScale`。

测试：`spec/rig-bones.test.ts`（16，骨骼表/体型覆盖/角度上限/单位换算/-0 归一）、`stage/ue-mannequin.test.ts`（9，快照、默认手臂微曲、重复套姿势不累积、升降换算、二头身头部 ×4、角度夹紧、未知骨骼不炸、贴地、无 origin 时安静降级为 null）；`rig/mannequin.test.ts` 网格数 33→42，`rig/skeleton.test.ts` 锚点断言改为上游公式。

验证：`oxfmt` 已格式化；`oxlint src/domains/generation` 0 warning 0 error；`tsc -b` 干净；`vitest run src/domains/generation` 125 文件 / 1001 测试通过；`vite build` 2.61s，`dist/director/models/` 里模型与许可文件都在。

### 2026-10-23 右侧属性面板改成上游结构（去掉全局页签，面板跟选中对象走）

问题：用户指出「页面导演台 UI 不对」。外壳虽然已经按上游做过顶栏与浮动工具条，但右侧仍是**自己加的一排全局页签**（场景/角色/模型/机位）。

上游事实（`docs/dev/director-stage/UPSTREAM-UI.md`）：没有全局页签。右侧是 `section.panel-card.right-inspector`，面板**跟着选中对象切换**，每个面板自带标题 `h2.right-inspector-title`，需要的页签由面板自己维护（角色是属性/姿势，摄像机是截图/列表）。

改法：
- 删掉 `panelTabs` 与 `tab` 状态，改为从 `selected` 派生的只读值；`panelMeta` 一处给标题与无障碍名（场景/角色/模型/摄像机右侧属性面板）。
- 面板结构改为「标题头 + 内容区」，与上游同构；面板内部页签保持由各面板组件自己维护。
- 新增角色、新增群众后自动选中新对象 —— 否则面板切不过去，刚加的东西没有可编辑入口（群众编排在角色面板里，选中一个成员把它带出来）。
- 左右侧栏改成上游的**悬浮圆角卡片**（18px 圆角 + 阴影 + 半透明 + 模糊），原来是贴边平铺的列。
- 顶栏动作按钮对齐上游 `.top-bar-action-button`：36×36、圆角 10px。

验证：同上一节门禁（125 文件 / 1001 测试、oxlint 0/0、`tsc -b` 干净、`vite build` 通过）。

遗留（下一轮继续对）：时间轴目前跟侧栏折叠联动（上游是独立开关）；截图查看器只有缩略图与保存为节点，缺大图/缩放/下载/删除/清空；模型导入格式我们比上游更宽（FBX + OBJ + GLB），保留即可。

### 2026-10-23 导演台 UI 按上游 CSS 逐条重做（不再用 Tailwind 模拟）

问题：用户指出「页面 UI 不对，跟那个项目的导演台 UI 不一样」。上一轮只是把全局页签去掉，其余仍是 Tailwind 工具类拼出来的近似值。

做法：把上游 `index-BNxBGVsU.css` 里导演台相关规则（293 条）抽出来当对照基准，新增 `ui/director-stage.css`，尺寸/圆角/字号照抄实测值，颜色全部映射到本项目设计令牌。组件改用与上游同名的类（`ds-` 前缀），不再散着写间距。

关键实测值（上游 → 我们之前 → 现在）：
- 左右侧栏：**贴边不透明列 + 24% 描边、无圆角** → 我们上一轮做成了圆角 18px 悬浮卡片（做错了）→ 已改回贴边列。
- 右侧面板：`padding:20px`、`border-radius:0`、无阴影、内容宽 260px、`margin-top:25px` → 圆角卡片 + 14px 标题 → 已改。
- 面板页签：整宽 `height:40px`、`calc(100%+40px)` 通栏、激活态 28×3 居中下划线、12px/600 → 各自写的 `border-b-2` → 已改，角色面板与机位面板共用 `.ds-inspector-tabs`。
- 顶栏：`min-height:70px` 三列 `220/1fr/300`、`padding:0 20px`、**四边 1px 描边**、视图切换 212×44 且按钮 100×36（未激活文字 `text/30`）→ 底部单边描边、紧凑分段 → 已改。
- 视口工具条：底部居中胶囊（`bottom:40px`、`blur(32px)`）、**36×36 圆形图标按钮 + 悬停浮出中文标签** → 常驻文字小胶囊 → 已改成图标按钮 + `.ds-toolbar-label` 浮出标签。
- 时间轴：`z-40`、顶部描边 + 上投影 + `blur(24px)`、拖高手柄压在顶边之上 4px/9px 命中区、工具条 38px → 手柄是 6px 实心条 → 已改。
- 面板内控件：`min-height:45px; padding:10px 12px; radius:12px`（数字框 40px）；滑杆轨道 6px、滑块 14px 主色；`label { display:grid; gap:8px }` → 各自 `text-xs` + 原生控件 → 已改，用「面板内统一元素样式」一次覆盖所有面板。

顺带修掉一处 JSX 编辑失误（`DirectorCameraPanel` 多了一个 `</button>`），`tsc` 立刻抓到。

验证：`oxlint src/domains/generation` 0 warning 0 error；`tsc -b` 干净；`vitest run src/domains/generation` 125 文件 / 1001 测试通过；`vite build` 2.37s，样式打进 `dist/assets/index-*.css`（295KB / gzip 47.5KB）。

测试改动：工具条「添加道具 ▾」的按钮名改为「添加道具」（图标按钮不再带常驻箭头文案），`DirectorStageToolbar.test.tsx` 同步。

### 2026-10-23 差异清单 + 文案对齐 + 三处结构补齐

起因：用户指出「UI 与功能还是有一定差异」，要求先分析缺什么再补。

分析手段：把上游导演台整包 `index-C2rINwrZ.js` 的中文文案全量抽出（去重 304 条），逐条查
`director-stage/**` 有无对应实现 → 已覆盖 194、疑似缺 110；对疑似缺的再回上游读 DOM 结构，
区分「真缺控件」与「只是文案/aria 写法不同」。清单见
[UPSTREAM-UI.md](UPSTREAM-UI.md) 的「差异清单」一节。

关键结论：110 条里真缺结构的只有 3 项，其余是文案差异或本来就已实现（此前把「截图查看器缺
缩放/下载/删除」「全景球半径/水平旋转缺失」都判错了——这两处早已实现，已在文档里更正）。

本轮改动：

1. **文案/aria 对齐上游**
   - 变换滑杆按对象类型加前缀：`DirectorTransformPanel` 用 `kindLabel` 映射（character→角色、
     prop→模型、camera→机位），得到「角色位置 X」「模型位置 X」「机位位置 X」「角色统一缩放」等。
   - 工具条：构图线 → **九宫格辅助线**；导出按钮 → **导出视频到画布** / **正在导出… N%**。
   - 颜色面板：道具颜色 → **模型颜色** / 模型颜色 HEX。
   - 群众面板：行数/列数 → **群众行数 / 群众列数**。
   - 机位面板：视野 → **视野角度 (FOV)**。
   - 时间轴：总时长 → **时间轴时长**；播放头 aria → **时间轴播放头**。

2. **视口画幅遮罩**（真缺）
   `DirectorStageFramingOverlay` 改成上游三层结构：遮罩 + 画幅框 + 辅助线。
   上游用 `mask-composite:exclude` + `backdrop-filter:blur(22px)` 挖洞，需要 JS 量出画幅
   left/top；我们改用 `box-shadow: 0 0 0 100vmax` 压暗框外——几何跟框走、零测量，**没有 blur**。
   画幅框同时对齐上游：22px 圆角、`color-mix(--ds-text 20%)` 描边、inset 高光，替掉原来的
   `border-primary/40` 直角。新增 `--ds-backdrop: var(--background)`（上游写死 `#0a0c1238`）。
   > **2026-10-23 更正**：上面「没有 blur」这条取舍**已作废**。后续按上游做法补齐了遮罩挖洞 +
   > `backdrop-filter: blur(22px)`：组件实测画幅框相对视口的偏移写入 `.ds-aspect-veil` 的
   > padding，用 `mask-clip: content-box, border-box` + `mask-composite: exclude`
   > （`-webkit-` 版为 `mask-clip` + `-webkit-mask-composite: xor`）挖空。`@supports` 不满足时
   > 退回 `box-shadow` 方案；`getBoundingClientRect` 量不到尺寸时不挂 veil，同样退回。
   > 原文保留，仅作判断过程的记录。

3. **时间轴列头**：加 `h3.ds-timeline-heading`「场景轨道」（上游 `.timeline-list-heading`：
   11px/600、`letter-spacing:.04em`、30% 底描边）。

4. **模型库分类页签**：弹层顶部加 `role=tablist[aria-label="模型分类"]` + 「我的模型」页签，
   样式照上游 `.model-library-tabs`（40px、24% 底描边）与 `.model-library-tab`（12/600，
   激活态 `::after` 28×3 主色下划线）。

测试改动：`DirectorTransformPanel.test.tsx`（角色位置 X / 角色旋转 Y / 角色缩放 X）、
`DirectorCharacterPanel.test.tsx`（角色统一缩放）、`DirectorCrowdPanel.test.tsx`（群众行数）、
`DirectorCameraPanel.test.tsx`（视野角度 (FOV)）、`DirectorTimeline.test.tsx`
（时间轴播放头 / 时间轴时长）、`DirectorStageToolbar.test.tsx`（九宫格辅助线）。

验证：`oxlint src/domains/generation` 0 warning 0 error；`tsc -b` 干净；
`vitest run src/domains/generation/director-stage` 35 文件 / 351 测试通过；`vite build` 2.27s
（CSS 295.19KB / gzip 47.49KB）。

踩坑：用 PowerShell `Get-Content -Raw` + `.Replace()` + `Set-Content -Encoding utf8` 改
`DirectorTransformPanel.tsx`，PowerShell 按 GBK 解码 UTF-8，替换没命中还把内容写坏成乱码
（`重置变换` → `閲嶇疆鍙樻崲`）。靠 `read` 发现、用 `write` 整文件重写修好，再用 `node -e` 断言
无乱码。**结论：改 UTF-8 源码只用 `edit`/`write`，不要用 PowerShell 字符串替换。**

同轮后半段又补三项（差异清单 D 节的一部分）：

5. **群众成员预览**（真缺）：上游对象树里群众只占一行，成员收在
   `<ul aria-label="<名> 成员预览">`（`.object-crowd-preview-list`）里展开。我们在
   `DirectorObjectTree` 里按 `crowdId` 归堆：队首那一行保留完整操作（可见/锁定/删除），
   其余成员进 `.ds-object-crowd-preview` 预览列表，点成员可以直接选中。
   搜索时不做归堆——用户是在找具体成员，平铺更好点。新增 1 条测试。

6. **时间轴与侧栏解耦**：上游 `.timeline-panel` 是常驻面板，不受侧栏折叠影响。之前
   `hidden={collapsed}` 把两者绑在一起，现在根节点恒带 `is-timeline-open`，`collapsed`
   只管侧栏。顺带把拖拽手柄的 aria 改成上游写法「调整时间轴高度」（`title` 仍是
   「拖动调整时间轴高度」）。

7. 全量复跑：`oxlint` 0 warning 0 error、`tsc -b` 干净、`vitest run src/domains/generation`
   125 文件 / **1002** 测试通过、`vite build` 2.22s。

再下一批（把差异清单 D 节剩下的文案项收口）：

8. **注视目标收成一个下拉**（可见结构差异）：上游是 `<select>` label「注视目标」/ aria
   「注视目标模式」，选项「手动坐标」+ 每个对象；我们原来是「手动注视 / 对准对象」两个按钮
   加一个二级「注视对象」下拉。现在合并成一个下拉，选对象时一次写入 `targetMode:"object"` +
   `targetObjectId`，选「手动坐标」回到 `targetMode:"manual"`；只有手动模式才显示三轴注视点滑杆。
9. **机位变换 aria** 对齐上游写法：`${camera.id} 机位位置 X` / `机位旋转 Y`（原来只写「位置 X」）。
10. **关键帧 aria** 改成上游的「X 秒关键帧」（原来叫「跳到 <属性> X 秒」）。
11. **独立滑杆补「滑杆」后缀**：场景缩放滑杆、地面高度滑杆、地面透明度滑杆、全景球水平旋转滑杆、
    全景球半径滑杆、统一缩放滑杆（角色/模型）、机位 FOV 滑杆。三轴滑杆仍不加后缀，与上游一致——
    上游只给独立滑杆加。

验证：导演台 35 文件 / 352 测试通过；全量生成域 125 文件 / **1002** 测试通过，`oxlint 0/0`，
`tsc -b` 干净，`vite build` 2.26s。

仍欠（需先定方向再做，不猜）：上游模型库列表是
`div.model-library-grid[role="list"][aria-label="模型列表"]`，6 列 66px 卡片网格 + 空态
（`role="status"` +「暂无任何模型」+「本地导入」）。我们弹层里嵌的是 `DirectorModelPanel`
（两段 `ul` 列表）。改成卡片网格需要缩略图来源，先确认素材库模型有没有可用的预览图再动。

## 2026-10-23 整屏修正：去掉套在导演台外面的那层弹窗外壳

这一批是「UI 还是不对」的真正原因，之前几轮都在面板内部抠文案，漏看了**渲染入口**。

排查路径：`WorkflowNodeView` → `WorkflowDirectorStage` → `GenerationModalShell` →
`DirectorStageShell`。问题出在 `GenerationModalShell`：它给所有生成类弹窗统一加了一层标题栏。

用户实际看到的层次是：

```
弹窗标题栏「3D 导演台」 + [全屏] + [×]      ← 上游没有这一层
└─ 导演台自己的 70px 顶栏「3D导演台」…      ← 上游最上层就是它
   包在 rounded-lg + border + shadow-2xl 卡片里，卡片坐在 bg-foreground/30 遮罩上
```

也就是**两个标题、两个关闭按钮、圆角卡片、半透明遮罩**，且高度是 `h-[92vh]` 而不是真正铺满。
这与用户最初的要求「点击就直接全屏了」直接冲突。

改法（三处，收口在一处）：

1. `GenerationModalShell` 新增 `bare?: boolean`：整屏铺满（`100vw` / `100dvh`）、去掉标题栏、
   去掉圆角边框阴影、遮罩改不透明白底；`title` 仍必填，裸模式下只作为 `sr-only` 读屏标题
   （Radix Dialog 需要 Title）。**其他弹窗（音频编辑器、图片/媒体工具、节点历史、全景、
   批量设置）不传 `bare`，行为完全不变。**
2. `DirectorStageShell` 新增可选 `onExit`：退出入口放进导演台顶栏右侧操作区
   （36×36 图标按钮，aria「退出导演台」），因为弹窗那层的关闭按钮已经不存在了。
3. `WorkflowDirectorStage` 改用 `bare`，删掉 `contentClassName="h-[92vh]"` 与 `headerActions`
   里的「关闭」按钮，把 `onExit` 接到 `onClose`；上传/导出进行中不显示退出按钮
   （原来「关闭」是 `disabled={busy}`，语义保留）。顺带删掉因此变成未使用的 `Button` 导入。

错误页分支（数据解析失败）**保持原样**：那是错误对话框，仍需要标题栏和关闭入口。

测试：`WorkflowDirectorStage.test.tsx` 的假外壳改成把 `onExit` 接出来；两条断言随之更新——
「点开就是整屏工作台，不再套一层弹窗标题栏」（断言 `全屏`/`退出全屏`/`关闭弹窗` 三个按钮都不存在）
与「顶栏的退出按钮回传 onClose」。

验证：`oxlint` 0 warning 0 error（generation + documents 两个域）、`tsc -b` 干净、
`WorkflowDirectorStage.test.tsx` 9 项通过、全量生成域 125 文件 / **1002** 测试通过、
`vite build` 2.30s。

