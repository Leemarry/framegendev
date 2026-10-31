# 导演台 AI 场景助手与场景计划 API

2026-10-29 更新：第 1 节所述生成后直接应用的流程和第 10 节末尾的 AI 限制已被第 11 节取代。

状态：已实现（2026-10-28）。目标是把分镜内容直接变成可继续编辑的导演台基础场景，用户不需要先手工摆人物、道具和机位；同时把同一条能力以结构化计划接口对外提供。

## 1. 用户体验

### 节点下方的快捷输入

导演台节点下方的输入框会自动关联当前视频片段/分镜 `MarkdownSectionContext`，并显示「已关联分镜 · 段02 10.5s | 嫦娥与首付」标记。只要分镜有正文，输入框不填字也可以提交，默认请求是：

> 按当前分镜搭建基础场景，并给一个可继续编辑的主机位。

提交后打开导演台，首句自动送入同一个 AI 会话，开始生成。

### 导演台内聊天

导演台顶栏「AI 场景」打开 `DirectorAssistantPanel`。快捷输入和台内聊天共用 `useDirectorSceneAssistant`，不是两套规则或两套模型调用：

1. 读取当前分镜的标题、正文和用户补充要求。
2. 调服务端生成经过校验的场景计划。
3. 前端把计划应用到 `DirectorProject`，再走现有 `commit` 写入历史、节点配置和持久化。
4. 失败时保留输入并显示可读原因，不伪造成功。

聊天面板在导演台打开期间保持挂载，关掉再打开不会清空对话；退出导演台后会话结束，不写入用户数据。

### 导出

底部工具条的胶片按钮和时间轴里的「导出视频到画布」走同一条 `recordStageVideo` 链路，把当前选中机位和当前时间轴长度录成 1280×720 MP4，上传到项目素材库并回到画布。名称牌、网格、机位代理和轨迹属于编辑辅助，录制与截图时不会进入画面；视口仍按场景设置显示。

## 2. 分镜上下文链路

```
VideoGenerationDialog
  → WorkflowManager（已有 section: MarkdownSectionContext）
  → WorkflowCanvasEditor（storyboardSection）
  → NodeConfigContext（storyboardSection）
  → WorkflowNodeView（底部输入框 + 分镜 chip）
  → WorkflowDirectorStage（storyboard）
  → DirectorStageShell（storyboard）
  → useDirectorSceneAssistant（请求 storyboard）
```

`MarkdownSectionContext` 里的 `headingText`、`markdown`、`plainText` 会随请求发送。节点仍以 `config.params.directorStage` 为唯一场景文档，旧的 `params.director` 原样保留。

## 3. 公开 API

```http
POST /api/v1/projects/{projectId}/director-stage/plan
Content-Type: application/json
```

请求：

```json
{
  "prompt": "把机位改成近景，并补一张餐桌",
  "storyboard": {
    "headingText": "段02 10.5s | 嫦娥与首付",
    "markdown": "## 段02\n\n中景，嫦娥把茶杯推到桌子中央。",
    "plainText": "段02 10.5s | 嫦娥与首付\n中景，嫦娥把茶杯推到桌子中央。"
  },
  "existingScene": "时长：10.5s\n角色：嫦娥 [female/stand] (0,0,0)",
  "executor": "auto",
  "routeId": "可选：文本模型路由",
  "model": "可选：模型名"
}
```

说明：

- `prompt` 和分镜正文至少有一个；都为空返回 400。
- `existingScene` 是紧凑文字摘要，不是完整项目 JSON；服务端不接收素材 URL、本地路径或密钥。
- `executor` 可为 `auto`、`route`、`codex`；不传时按 `auto` 处理。
- 请求体字段名固定，服务端 `DisallowUnknownFields`，未知字段会返回 400。

响应：

```json
{
  "summary": "已生成 1 个角色、1 个道具和 1 个机位。",
  "plan": {
    "durationSeconds": 10.5,
    "scene": {
      "backgroundColor": "#101014",
      "groundOpacity": 0.4,
      "showGround": true,
      "showGrid": true
    },
    "characters": [
      {
        "name": "嫦娥",
        "bodyType": "female",
        "color": "#E0524D",
        "position": [0, 0, 0],
        "rotation": [0, 0, 0],
        "scale": 1,
        "pose": "stand"
      }
    ],
    "props": [
      {
        "name": "餐桌",
        "geometry": "box",
        "color": "#D7E7FF",
        "position": [0, 0.4, 0],
        "rotation": [0, 0, 0],
        "scale": [2, 0.8, 1]
      }
    ],
    "cameras": [
      {
        "name": "主机位",
        "position": [0, 1.55, 5.4],
        "target": [0, 1.05, 0],
        "fov": 45,
        "active": true
      }
    ]
  }
}
```

计划是 **upsert**：只描述新增或按名称更新的对象，没有删除字段。`characters`、`props`、`cameras` 至少要有内容，否则 502。

### 允许值

| 类型 | 值 |
| --- | --- |
| 体型 | `mannequin`、`female`、`broad`、`muscular`、`slim`、`teen`、`child`、`chibi` |
| 姿势 | `stand`、`t-pose`、`walk`、`walk-opposite`、`run`、`sit`、`crouch`、`kneel-one`、`kneel-two`、`hands-on-hips`、`lean`、`bow`、`think`、`fight`、`kick`、`throw`、`push`、`wave`、`reach`、`cross-arms`、`phone` |
| 几何体 | `box`、`sphere`、`cylinder`、`torus`、`cone`、`pyramid` |
| 坐标 | Y 轴向上，米；角色脚底 y=0；rotation [0,0,0] 面向 +Z |
| 角色 scale | 0.2–3 |
| 道具 scale | 每轴 0.1–5 |
| 机位 FOV | 10–120；特写/近景建议 28–38，中景 40–52，全景/远景 55–70 |
| 时长 | 1–600 秒 |

服务端会做别名归一、去重、数量上限和数值夹紧：角色最多 24、道具最多 60、机位最多 12。

## 4. 数据安全与兼容

- **服务端不改用户数据**：接口只返回计划，不写 workflow、文档或素材。
- **没有删除指令**：计划不包含 delete；前端也不会因为“这次没提到”而删除已有对象。
- **只替换 pristine 默认舞台**：只有用户从未改过的默认角色/机位会被计划替换；用户改过任意场景设置就按增量更新。
- **缺省字段不覆盖已有值**：模型没给 position/rotation/scale/bodyType/pose/geometry/fov/target 时，服务端返回缺省；前端更新已有对象时只改明确给出的字段。
- **新对象补默认值**：新角色默认体型/站姿，新道具默认 box，新机位默认 FOV/目标点，由前端现有操作函数生成。
- **保留未知字段**：写回只通过 `mergeDirectorStageConfig` 合并 `params.directorStage`，不重建整个节点配置；旧 `params.director` 保持不动。
- **撤销可回退**：AI 应用计划走 `commit`，进入导演台现有 undo/redo 栈。

## 5. 失败行为

| 状态 | 用户看到 |
| --- | --- |
| 没有文本模型/Codex | 503，提示先配置文本模型或登录 Codex |
| 模型超时 | 504，提示稍后重试 |
| 模型返回非 JSON 或空计划 | 502，提示没有返回可用场景计划 |
| 提供方/传输失败 | 502，提示检查模型配置 |
| 分镜/输入为空或过长 | 400，提示提供有效分镜或场景描述 |

聊天面板会保留失败原因，并把用户输入放回输入框；不会显示假的“已生成”。

## 6. 验证

- 服务端：`internal/service/directorstage` 表驱动测试覆盖提示词、JSON 提取、字段缺省、别名、夹紧、空计划、错误映射；handler 测试覆盖 200/400/502/503/504 和未知字段。
- 前端：`assistant-scene.test.ts` 覆盖 pristine 替换、已有对象保留、按名称 upsert、缺省字段默认值、时长保护、摘要不带 URL；`DirectorAssistantPanel.test.tsx` 覆盖关联分镜、空输入直出、首句只送一次、失败不伪造成功。
- 相关画布测试：`WorkflowDirectorStage.test.tsx`、`WorkflowManager.test.tsx`、`WorkflowNodeView.test.tsx` 保持通过。
- 类型检查：`pnpm exec tsc -p tsconfig.app.json --noEmit` 通过；`pnpm build`（`tsc -b` + `vite build`）通过。
- 本功能文件 `oxlint`/`oxfmt` 通过；全局 `oxfmt --check` 也已通过（同时修掉 `EpisodeNLEWorkbench.tsx` 中 `ClipDragState` 缺失的 `originalSourceDuration` 字段）。

## 7. 对外暴露判断

可以作为对外能力暴露，但当前接口是项目级 API，默认没有单独的鉴权、租户校验、配额和请求体大小中间件。对外部署前至少需要：

1. 校验调用方身份和 projectId 归属；
2. 按租户限流并记录模型消耗；
3. 限制请求体大小和 storyboard 长度（服务端已有 rune 上限，但没有 HTTP 层 body 上限）；
4. 明确模型数据使用边界。

当前形态适合本地/受信环境，以及由服务端后台代为调用的集成；不适合直接公开到公网匿名调用。

## 8. 边界

- 当前是**文本分镜理解**，没有接入图像/视频视觉模型。`ContentSourceRef` 只有 package/release 引用，不能把分镜视频帧直接送给文本模型；这是“分析视频”需求的真实限制。
- 导演台没有灯光 rig 和材质编辑，AI 只能用背景色、地面、机位、构图和角色/道具表达氛围。
- 分镜上下文来自当前 `MarkdownSectionContext`，不是整篇文档；切换分镜时会随节点上下文切换。
- 会话状态只在当前导演台打开期间保留，不写入项目数据。

## 9. 输入框 Skill 选择（2026-10-28）

**问题**：此前只有 Drami 项目面板的输入框能通过 `/` 选择「分镜与空间连续性」；导演台 AI 场景助手输入框没有技能入口，用户无法确认当前请求到底用了哪条技能。

**实现**：
- 技能条默认显示「分镜与空间连续性」`/drama-storyboard-shot`，可点 `X` 移除；即使 `/skills` 接口未返回，也保留这个默认项。
- 输入 `/` 或中文全角 `／` 弹出与 AgentComposer 同一份 `AgentSkillSlashMenu`；支持输入查询过滤、方向键选择、Enter 选中、Esc 关闭。查询 `/分镜` 时默认技能排在第一位。
- 选中后写回技能条，不把技能名当普通文本塞进输入框；发送时由 `useDirectorSceneAssistant` 在请求 prompt 末尾追加 `【使用技能】/drama-storyboard-shot`，服务端无需新增接口字段。
- 用户消息显示所选技能，便于回看；默认技能不会改变现有分镜/场景数据的 upsert 语义。

**文件**：
- `apps/workspace/src/domains/generation/director-stage/ui/DirectorAssistantPanel.tsx`
- `apps/workspace/src/domains/generation/director-stage/ui/director-stage.css`
- `apps/workspace/src/domains/generation/director-stage/ui/useDirectorSceneAssistant.ts`
- `DirectorStageShell.tsx` 的 `onApply` 透传技能名。

**验证**：`DirectorAssistantPanel.test.tsx` 5 条通过；`tsc -b`、`oxlint` 通过；浏览器实屏确认默认技能条、`/分镜` 过滤和点击选中（`.cache/director-skill-selected.png`）。

## 10. 动作与运镜（2026-10-28）

**已支持**：时间轴轨道可对角色写 `pose`、`position`、`rotation`，对当前机位写 `position`、`fov`；`scene-builder` 在采样时应用机位位置、朝向和视野，`timeline-operations.keyframeValueFor` 也能从项目读取机位关键帧值。导出链路原先克隆了一台独立机位，却只渲染这台未随采样更新的克隆，导致角色在动、镜头不动；现在每帧把 `stage.camera` 的 position/quaternion/fov 抄到导出机位后再渲染。

**段02 验证**：在 `wf-30d20b1db4eff962` 上给宋明珠、吴桂兰、周正华写入起势/动作/收势关键帧，并给主机位写入推近与 FOV 收缩；导出 1280×720@30fps，源文件 10.266s，按 315 帧归一为 **10.500s**。`freezedetect` 未发现超过 1 秒的静止段，帧差和抽帧确认三人姿势变化、镜头持续推近。成片见 `deliverables/director-stage-02-action-10.5s.mp4`，抽帧见 `deliverables/director-stage-02-action-poster.png`。

**限制**：这一段是给现有分镜补齐的动作关键帧数据，证明轨道、采样和导出链路可用；AI 场景计划 schema 目前仍只输出角色初始姿势和机位，不自动输出动作节拍/运镜关键帧。要让 AI 对话直接生成这种动作，还需要在计划契约中增加动作字段并在 `applyDirectorScenePlan` 里转成轨道；本次没有把手工数据伪装成 AI 自动生成。

## 11. AI 动作计划与预览（2026-10-29）

场景计划的角色和机位可选 `keyframes`，每帧包含 `time`（秒），以及角色的 `position`、`rotation`、`pose` 或机位的 `position`、`rotation`、`fov`。服务端限制数量和时间范围并沿用姿势、坐标与 FOV 校验；旧计划没有此字段仍可使用。已有场景以名称定位对象，计划不发送素材路径。

生成结果停留在会话草稿，可编辑 JSON、在临时项目中按当前机位播放或拖动预览；应用时才基于最新项目生成轨道，进入撤销栈并立即触发画布保存。草稿仅在当前会话中存在。轨道同一时间已有的帧优先保留，时长只会延长以容纳新帧，不裁掉已有动画；其他对象、轨道和节点配置继续保留。机位位置和旋转使用时间轴已有的机位对象轨道，FOV 使用机位轨道，视口同时支持这两种目标 ID。

继续聊天时，当前已编辑草稿作为上下文发送，要求模型返回完整修订版；生成期间锁定草稿操作，失败保留原稿，成功后可恢复上一版。草稿和请求合计超过接口输入上限时明确报错，不截断用户内容。

草稿中的角色和机位关键帧提供表单，可调整已生成的时间、位置、旋转、姿势和 FOV；表单与完整 JSON 编辑器共用同一份草稿，未出现的字段可通过完整编辑器调整。

已有场景摘要包含对象位置、旋转、缩放、显示及锁定状态，机位位置和注视目标，以及已有轨道的关键帧时间；摘要超出预算时标注省略，避免让模型假设剩余对象不存在。计划或场景中出现无法按名称唯一定位的对象时，预览和应用明确报错并保留草稿，需先改名。

这是基于姿势预设的 3D 预演和线性关键帧插值，动作质量依赖模型输出和人工调整，不等同于真人动画或自动生成摄影成片；播放器和现有导出链路使用同一时间轴。

数据检查：不更改已有持久化字段类型，不重置或迁移工作流，不改服务端 RawMessage 和素材路径；画布更新同时写 React Flow 状态及图快照，应用计划立即排队保存，失败沿用画布保存错误状态；未识别轨道字段保留，同帧冲突不覆盖。旧计划不带关键帧仍可读取。

含未知字段的默认外观场景不会被判为 pristine；延长时长保留空轨道和未知时间轴字段。编辑草稿时的无效关键帧向量、姿势或 FOV 会明确报错，不能直接应用。

实际模型接口只读示例：要求角色从原点向右走 2 米并推近镜头，返回角色 5 帧（位置从 `[0,0,0]` 到 `[2,0,0]`，包含 stand/walk 姿势）和机位从 `[0,1.55,5]` 到 `[0,1.55,3.5]` 的位置帧；未写入任何用户项目。此例连续 walk 帧姿势相同，因此新增 `walk-opposite` 姿势，并要求规划器交替输出两侧步态。

更新后的提示词经非持久化文本接口实测：同一示例返回 7 个角色位置帧，姿势依次为 stand、walk、walk-opposite、walk、walk-opposite、walk、stand；机位位置从 `[0,1.55,5]` 推到 `[0,1.55,3.8]`。因接口对系统指令长度有限制，测试将部分规则放入用户提示，不等同于更新后的场景计划 API 端到端验证；未写入用户项目。

`DirectorStageShell.assistant.test.tsx` 在替换 WebGL 和模型请求的隔离环境中验证聊天生成、临时预览、播放、拖动时间及确认应用：确认前不调用项目写回，确认后提交轨道并要求立即保存。

使用新版 handler 和规划服务的隔离 HTTP 测试接入实际文本模型，得到 7 个角色关键帧和 2 个机位关键帧，验证角色与机位位置均变化且包含两侧交替步态。现有文本接口的长度限制仍要求拆分系统提示，因此这不是运行中 8090 场景计划接口的原样验证；未写入项目。

WSL/Linux 使用校验过的 Go 1.26.6 与 GCC 运行 `go test -race`：导演台服务及 HTTP handler 通过；服务端全量不通过，复测定位为 `internal/app` 的 `TestAgentMessageUsesFixedPromptWithoutSpawnRules` 和 `internal/service/acp` 的 `TestBuildACPPromptUsesFileNativeProjectGuidance`。Windows 的 `task test` 仍因未启用 CGO、缺少 GCC 无法完成。

2026-10-30 隔离浏览器实测：使用测试场景和模拟计划，WebGL 起始帧与 1 秒帧画面不同，收起助手后角色与播放控件可见；预览前后写回次数为 0，应用后为 1，无页面错误。修正了预览控件被侧栏遮挡、助手遮住画面及视角状态不一致；截图位于 `.cache/director-preview-browser/preview.png`。此验证未连接真实用户画布或真实模型。

2026-10-30 运行中 8090 服务已在新版规划代码之后启动，直接调用场景计划 API 的无用户数据示例返回 6 个角色帧：位置由 `[0,0,0]` 到 `[2,0,0]`，姿势依次为 stand、walk、walk-opposite、walk、walk-opposite、stand；机位从 `[0,1.55,5]` 推近到 `[0,1.55,3.5]`。接口只返回计划，未写入项目；浏览器验证仍使用模拟计划。

随后将真实 8090 场景计划接口接到隔离浏览器测试场景：模型返回 7 个角色帧（含左右交替步态）和 2 个机位帧，WebGL 预览随时间变化；预览前后写回次数为 0，应用至内存副本后为 1，无页面错误。截图见 `.cache/director-preview-browser/real-e2e.png`；没有连接或修改真实用户画布。

