# 剪辑工作台功能与需求交接

日期：2026-10-28

## 交接边界

这份文档面向下一个接手剪辑工作台的人或会话，整理当前能力、未完成需求、代码入口、验证方式和约束。

功能状态只以 [差距表](../parity/GAP.md) 的 `episode` 段为准；本文是交接索引，不另建状态台账。若本文与 GAP 冲突，以 GAP 为准。

当前重点代码：

- 前端：`apps/workspace/src/domains/episode`
- 后端剪辑导出：`services/server/internal/service/episodeexport`、`service/media`、`service/model`
- 剪映草稿：`services/server/internal/service/jianyingdraft`、`packages/jianyingdraft`
- 官方参考：`.cache/ref/web/assets/episode-*.js`、`i18n-*.js`，以及 `docs/parity/GAP.md` 的 `episode` 段

## 当前已具备的能力

| 模块 | 交接要点 | 细节 |
|---|---|---|
| 工作台布局 | 素材区、预览、时间轴、检查器四区；撤销/重做、分割、吸附、逐帧、快捷键 | GAP 178–183 |
| 时间轴编辑 | 视频片段拖动排序、两侧 ripple 裁剪、删除、创建副本；字幕/音频平移、原地裁剪、跨字幕轨/旁白音乐轨搬移；吸附参考线 | GAP 184，视频轨仍不跨轨 |
| 片段参数 | `TimelineClip.edit` 统一保存位置、缩放、旋转、透明度、音量、淡入淡出、亮度/对比度/饱和度 | GAP 185、201 |
| 音频包络 | 检查器和时间轴圆点均可设置淡入/淡出；预览用 Web Audio；FFmpeg 用 `afade`；剪映草稿写 `KFTypeVolume` | GAP 185 |
| 时间轴缩放 | NLE 1x–4x 滑杆/按钮/滚轮，指针锚定并持久化；片段条另有 `fit/50/100/150` 缩放 | GAP 186 |
| 素材区 | 网格/列表、类型/来源/评分/收藏/文件夹/项目筛选、全屏预览、图片/视频缩放 | GAP 188–189 |
| 方案生成 | Drami 本地规则：统一字幕样式、删除空字幕、压缩字幕停顿、统一音频淡入淡出、旁白自动闪避、按 2/3/4/5 秒压缩长镜头 | GAP 190 |
| 成片导出 | 按当前时间线渲染 H.264/AAC MP4；分镜批量导出、ZIP 打包 | GAP 192 |
| 剪映草稿 | 前置校验、同名覆盖、视频/音频/字幕轨、片段变换、颜色关键帧、音量淡入淡出关键帧、字幕颜色/位置/字号/描边/背景（字体未映射） | GAP 193、202 |
| 预览与播放 | 预览失败重试、连续预览、截帧、播放头联动 | GAP 194–195、198 |
| 字幕 | SRT 导入/导出、多字幕轨、语言标记、整轨复制、字幕翻译、样式预设、轨默认样式、按语言批量套用、跨轨移动、时间轴 lane 分道、同位置预览纵向堆叠 | GAP 196–197 |
| 保存 | 手动保存 + 1.2 秒防抖自动保存；失败后保留编辑并停止自动重试 | GAP 199 |
| 分镜同步 | 5 轨同步面板、分组计数、折叠/展开 | GAP 200 |

## 未完成需求与优先级

### P1：Drami 从本地规则升级为可解释的自然语言方案

对应 GAP 190、191。

现状：

- 工作台已有 Drami 输入框、分镜数量、生成、逐项预览/应用/取消应用/全部应用。
- `lib/nle-edit-plan.ts` 是本地关键字规则，支持多意图和 2/3/4/5 秒镜头节奏。
- 不调用 agent，不做真实镜头选择或画面节奏分析。

目标：

- 自然语言指令能生成可解释的剪辑方案，例如“把这段剪得更紧张，保留观众反应”。
- 方案仍落到现有可撤销的 `NLEEditProposal`，不能绕过 `change()` 撤销栈。
- 模型不可用或返回非法 JSON 时回退本地规则，不能阻塞工作台。
- 不在前端持久化模型临时状态；方案应用后仍按现有快照规则取消应用。

建议实现顺序：

1. 明确“模型只做方案排序/参数建议”还是“模型生成完整方案”，两者不要混在一个分支。
2. 若接 `/generation/text/complete`，把请求、严格 JSON 解析、ID 白名单校验放到 `lib/` 纯函数并补测试。
3. 生成时先保留本地方案，模型返回后只重排/筛选允许的提案；失败保留本地方案。
4. 为“长镜头选择”补真实镜头候选数据前，不要假装已经做了画面理解。

验收：

- 有模型：自然语言能选中正确的现有提案，非法/超时回退本地。
- 无模型：原有“生成剪辑方案”测试和交互不回退。
- 应用、取消应用、全部应用仍进入撤销栈；保存后重新打开方案不丢失用户编辑。

### P1：视频轨跨轨拖动/多视频轨

对应 GAP 184 的“视频轨不跨轨”。

现状：

- 字幕/音频已支持 `moveNLEClipToTrack`，视频轨只有单轨排序和 ripple。
- 渲染、预览、导出和 `moveNLEClip` 的很多假设都基于单视频轨。

目标：

- 至少明确“是否需要多视频轨叠加/PIP”；如果只是把片段搬到另一条视频轨，不应先造完整合成器。
- 数据层保持 `Episode.tracks` 现有结构，新增轨道必须走现有 `TimelineTrack`，不能改旧字段含义。
- 播放器、时间轴命中检测、导出顺序需共用同一轨道排序来源。

验收：

- 两条视频轨时片段可跨轨搬移，时间、源入点、`edit` 参数不丢。
- 单轨旧 episode 打开和导出结果不变。
- 预览层级与 FFmpeg 输出顺序一致；不能只改 UI 不改导出。

### P2：字幕同位置预览叠加

对应 GAP 197。

现状：

- 时间轴已用 `captionLaneMap` 分 lane；预览按每条字幕的 `position` 分到顶/中/底容器。
- 同一位置的多条字幕仍同时渲染，会叠在一起。

目标：

- 明确产品行为：同位置重叠时是堆叠、只显示当前轨，还是按轨道顺序错开。
- 若做错开，偏移量必须由布局函数统一计算，不能在多个组件里各写一套。
- 不改变 `captionStyle.position` 的语义，不把预览偏移写回 episode。

验收：

- 双语/多轨字幕在同一时间点可读，不互相遮挡到不可辨认。
- 单轨、同位置单条字幕的现有快照不变。
- 时间轴 lane 与预览布局使用同一组测试样本。

### P2：跨项目素材文件夹失败项

对应 GAP 188。

现状：

- 打开工作台并行加载全局素材、项目名和各项目文件夹；成功请求的文件夹会合并到 `allFolders`。
- 失败请求只显示“部分文件夹未加载（N）”，失败项目的具体文件夹选项暂缺。

目标：

- 失败项目的“项目筛选”仍可用；文件夹筛选不伪造不存在的选项。
- 失败数量、失败项目名和可重试入口应能让用户判断范围。
- 不因为单个项目失败阻断其他项目素材。

验收：

- 一个项目 folder 请求失败、另一个成功时，成功项目的文件夹仍可筛选。
- 失败提示不丢；重试成功后选项补齐。
- 空文件夹、已删除文件夹、历史 `folderId` 的兼容行为保持。

### P2：颜色调节扩展

对应 GAP 201。

现状：

- 已有亮度/对比度/饱和度，范围 0.1–2.0，默认 1.0。
- CSS 预览、FFmpeg `eq`、剪映 `common_keyframes` 三处已打通。

目标（按实际需求取舍，不要一次全做）：

- 色温、高光、阴影、曲线、HSL、LUT 任一项都要同时定义前端字段、预览、FFmpeg 和剪映映射；没有四端闭环的项不要只加 UI。

验收：

- 旧 episode 没有新字段时按中性值读取。
- 预览和成片至少做一组可对比样本；剪映映射标明无法表达的部分。

### P3：剪映字幕样式导出（建议增强，尚未单独列入 GAP）

现状：

- 工作台字幕样式已用于预览和 FFmpeg 成片。
- 剪映草稿里的字幕文本目前是固定白色基础样式，未把 `TimelineCaptionStyle` 的颜色、位置、描边、背景写入草稿。

目标：

- 优先做颜色和位置这两项低风险映射，再评估字号/描边/背景。
- 保持 `Caption` 的旧调用方兼容；新增样式字段必须是可选的。
- 写测试断言草稿 `texts`/`styles` 和字幕片段 transform，不能只测 JSON 能生成。

注意：

- 剪映文字样式 schema 需要以实际草稿为准，不能只凭 pyJianYingDraft 推断；上线前用剪映桌面打开验证。
- 不能为了提高导出还原度破坏纯文本字幕的默认白色外观。

> 2026-10-28 续作：已把颜色、位置、字号、描边、背景写入 `packages/jianyingdraft` 的 text material；字体族仍未映射，需剪映桌面复验。状态见 GAP 202，细节见 [剪映字幕样式导出](episode-jianying-caption-style.md)。

### P3：已记录的边界，不阻塞主链路

- NLE 1x–4x 与独立片段条缩放是两套尺度；按钮/滑杆按视口中心锚定，滚轮按指针锚定。
- 连续预览在槽位时长大于成片真实时长时会跳到下一片段起点；成片真实时长尚未回写时间轴。
- 视频轨跨轨、真实镜头选择、字幕同位置堆叠是当前主要可见缺口。
- 剪映颜色/音量关键帧使用线性 `Line`，不支持曲线；颜色在剪映是 -1..1 偏移，应用值 0.1–2.0。
- 自动保存失败后不会自动重试，手动保存可恢复；不要把失败状态静默清掉。

## 代码入口

### 前端

- `components/EpisodeNLEWorkbench.tsx`：工作台编排、时间轴交互、Drami 面板、保存/导出入口。
- `components/EpisodeNLEPlayer.tsx`、`EpisodeNLEAudio.tsx`、`useNLEMediaGain.ts`：预览、连续播放、音频增益和淡入淡出。
- `components/EpisodeNLEInspector.tsx`、`EpisodeNLECaptionInspector.tsx`：片段参数、字幕样式/语言/翻译。
- `components/EpisodeTimelineView.tsx`、`EpisodeTimelineEditor.tsx`、`EpisodeClipStrip.tsx`、`episode-nle.css`：时间轴布局、缩放、拖拽、lane 和样式。
- `lib/nle-editing.ts`：纯时间线操作，帧对齐、ripple、分割、移动、裁剪、淡入淡出计算。
- `lib/nle-edit-plan.ts`：Drami 本地方案和提案应用。
- `lib/caption-layout.ts`、`caption-style-presets.ts`、`caption-translation.ts`、`srt-captions.ts`：字幕布局、样式、翻译、SRT。
- `lib/jianying-preflight.ts`、`zip.ts`、`sample.ts`：剪映预检、ZIP、时间线类型和样例。
- `api/`：工作台 episode 保存、导出等请求封装（当前工作区有未跟踪新增文件，交接时先确认）。

### 后端与剪映包

- `services/server/internal/service/episodeexport`：时间线导出模型/持久化边界。
- `services/server/internal/service/media/episode_render.go`：FFmpeg 渲染，包含 `afade`、`eq` 等。
- `services/server/internal/service/model/workspace.go`：`TimelineClipRecord`、`TimelineClipEditRecord`、`TimelineCaptionStyleRecord`。
- `services/server/internal/service/jianyingdraft/export.go`、`export_audio.go`：工作台模型到草稿 `Shot` 的映射。
- `packages/jianyingdraft/pkg/jianyingdraft/types.go`：`Shot`、`Caption`、`ColorAdjust`。
- `packages/jianyingdraft/pkg/jianyingdraft/content.go`：`common_keyframes` 的颜色和音量关键帧。
- `packages/jianyingdraft/pkg/jianyingdraft/content_audio.go`：音频/字幕轨和文字素材。
- `packages/jianyingdraft/pkg/jianyingdraft/color_test.go`、`fade_test.go`：关键帧回归。

## 不能破坏的约束

1. `TimelineClip.edit` 是片段位置/音频/颜色参数的唯一来源；不要把同一参数复制到新的顶层字段。
2. 用户数据结构只增不改：新增字段用 `xxx?:`，保留旧 episode 可读；禁止字段改名、改类型、静默重置。
3. 时间线操作分两类：视频轨 ripple；字幕/音频轨绝对时间平移/原地裁剪。不要混用。
4. 30fps 帧对齐；所有拖拽、裁剪、分割、缩放换算共用同一时间/像素换算来源。
5. 撤销栈统一走 `change()`；Drami 应用/取消应用不能绕开。
6. 自动保存只记录实际提交的快照；失败不能清掉用户编辑或无限重试。
7. 字幕样式优先级：片段样式 > 轨默认样式 > 最近字幕/内置默认；改动前先读 `caption-style-inheritance.md`。
8. 剪映草稿的 ID、时间单位、颜色偏移和关键帧 schema 不能凭感觉改；以已有测试和实际剪映草稿为准。
9. 不删除/合并已有文档；GAP 只在一处更新功能状态。

## 验证命令

前端（在 `apps/workspace`）：

```text
pnpm exec vitest run src/domains/episode
pnpm lint
pnpm format
pnpm build
```

当前最近一次验证：

- episode 域：29 个文件 / 186 条测试通过；其中 `EpisodeNLEWorkbench.test.tsx` 34 条。
- `pnpm lint`、`pnpm format`、`pnpm build` 最近一轮通过；交接后应重新跑一次。

剪映导出（仓库根目录）：

```text
go test ./packages/jianyingdraft/pkg/jianyingdraft ./services/server/internal/service/jianyingdraft
```

最近一次通过。Go 模块构建分别在 `services/server` 和 `packages/jianyingdraft` 目录执行 `go build ./...`；不要在仓库根目录直接跑整个 go.work。

## 交接时先检查

```text
git status --short
```

当前工作区有未提交修改和未跟踪文件（包括剪辑工作台、剪映导出、开发文档和测试）。交接时保留这些改动，不要用 `git reset --hard`、`git checkout --` 或目录替换把用户/上一轮工作覆盖掉。先看 `git diff` 和 `git status`，再决定提交或继续切片。

本地运行约定：后端 `8090`，前端 `5273`；访问 `http://localhost:5273`。不要使用 `8080`/`5173`。

## 建议接手顺序

1. 先跑 episode 全量测试和剪映 Go 测试，确认基线。
2. 选一个 P1 切片，只改一个行为，先补测试再改 UI/导出。
3. 若做 Drami，先做“本地方案 + 模型只排序/筛选”，不要直接上完整 agent 会话。
4. 若做多视频轨，先确认产品是否需要叠加/PIP；否则不要先改数据模型。
5. 完成后更新对应 `docs/dev/episode-*.md`，只把功能状态变化写进 `GAP.md` 的对应行。

## 可直接交给下一个会话的提示词

```text
继续完成剪辑工作台复刻，先读 docs/parity/GAP.md 的 episode 段和
docs/dev/handoff-editing-workbench.md。当前优先事项是 GAP 190/191 的 Drami
自然语言方案，其次是 GAP 184 的视频跨轨/GAP 197 的字幕同位置预览。
遵守 TimelineClip.edit 唯一事实源、持久化只增不改、30fps 帧对齐和撤销栈约束。
每次只做一个切片，先补测试，再跑 episode 全量、剪映 Go 测试和 pnpm gates。
不要 reset 当前工作区已有未提交改动。
```

## 2026-10-28 续作进展

- GAP 190/191 已补“模型只筛选/排序本地候选”的单轮文本方案：`lib/nle-edit-plan-assistant.ts` 负责提示词、严格 JSON 解析、id 白名单和顺序映射；`api/text-completion.ts` 统一 `/generation/text/complete` 入口；模型失败/超时/非法响应保留本地方案。仍未接 agent 会话、真实镜头选择或画面理解，GAP 191 更新为 🟡。
- 新增 `nle-edit-plan-assistant.test.ts` 6 条、Workbench 2 条回归；episode 域基线更新为 30 个文件 / 194 条测试通过，`pnpm lint`、`pnpm format`、`pnpm build` 和剪映 Go 测试通过。
- 其余优先级（GAP 184 视频跨轨/多视频轨、GAP 197 字幕同位置预览、GAP 188、GAP 201、剪映字幕样式导出）未动。
- 续作第二轮补 GAP 188 跨项目文件夹失败项：`lib/asset-folder-load.ts` 保留失败项目名，工作台显示“部分文件夹未加载（N）：项目名”并可从 SWR 重试；失败项目的文件夹选项在重试成功前仍不显示，其它项目不受影响。新增 `asset-folder-load.test.ts` 2 条，episode 域基线 31 个文件 / 197 条测试。
- 同轮补 GAP 197 预览堆叠：同一 `position` 的多条字幕在播放器内用 flex column + 4px gap 显式纵向堆叠，时间轴 lane 不变、偏移不写回；`EpisodeNLEPlayer.test.tsx` 增至 7 条。GAP 197 仍保留 🟡（未做浏览器像素核对/自定义错开）。
- 同轮补剪映字幕样式导出：`Caption.Style` 可选，颜色/位置/字号/描边/背景写入草稿，默认外观不变；Go 包和 server 映射测试通过。字体族/花字/动画未做，GAP 202 保持 🟡，待剪映桌面复验。
- 2026-10-28 产品确认：GAP 184 只做跨视频轨搬移，不做叠加/PIP；GAP 201 先做色温。两者尚未实现，GAP 行已记录决策。
- 2026-10-28 第三轮已实现上述两项：
  - GAP 184：`addVideoTrack` + 视频跨轨 `moveNLEClipToTrack`；时间轴工具栏可新增空视频轨，拖拽视频片段到另一条视频轨保持绝对时间，目标区间占用时明确报错；播放器、预检、画布分镜、成片 MP4 和剪映草稿统一合并所有视频轨排序。新增 `nle-editing.test.ts` 视频多轨/占用测试、`EpisodeNLEWorkbench.test.tsx` 新增按钮与跨轨拖拽测试、`EpisodeNLEPlayer.test.tsx` 第二视频轨播放测试、`canvas-graph.test.ts` 多轨泳道测试，以及服务端合并导出测试。仍待真实浏览器完整流程复测。
  - GAP 201：新增 `TimelineClipEdit.temperature`（0.5–1.5，默认 1.0），检查器“色温（冷↔暖）”、预览冷暖遮罩、FFmpeg `colorbalance`、剪映 `KFTypeTemperature` 四端闭环；旧数据按 1.0 读取。GAP 201 改为 🟡，待剪映桌面复验。
  - episode 域当前 31 个文件 / 204 条测试通过；相关 Go 包与剪映库测试通过。全量 `go test ./...` 仍有 `internal/service/generation` 的 4 条既有文档段落测试失败（与本次 episode 改动无关），需在后续基线中单独处理。
