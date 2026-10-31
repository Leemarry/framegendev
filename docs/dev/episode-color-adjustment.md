# 片段颜色调整

日期：2026-10-28

## 功能

剪映的“调节”面板常用来快速修正素材亮度、对比度和饱和度。本工作台在视频片段检查器的“画面”面板新增三个数值：

- 亮度：0.1–2.0，默认 1.0；
- 对比度：0.1–2.0，默认 1.0；
- 饱和度：0.1–2.0，默认 1.0。

修改后点击“应用参数”，进入统一撤销/重做栈；预览和 FFmpeg 成片导出使用同一组参数。

> 2026-10-28 追加：色温（冷↔暖）已加入，详见文末「2026-10-28 追加：色温」一节。

## 数据兼容

`TimelineClipEdit` 新增可选 `brightness`、`contrast`、`saturation`。没有这些字段的旧片段在读取时按中性值 1.0 处理，不会因缺字段变黑。服务端 `TimelineClipEditRecord` 用 `json:"...,omitempty"` 保留新字段；`episodeexport.normalizedEdit` 把零值（旧数据/未设置）归一到 1.0，再校验 0.1–2.0 范围。未改名、未复用旧字段，也未重置任何已有 edit。

## 预览与导出

- 前端 `EpisodeNLEPlayer` 对视频视觉层使用 CSS：
  `filter: brightness(b) contrast(c) saturate(s)`；
- FFmpeg 在视频滤镜链的旋转之后、alpha 混合之前插入：
  `eq=brightness=(b-1):contrast=c:saturation=s`；
  三个值都为 1.0 时不追加 `eq`，避免无意义滤镜；
- 与位置、缩放、旋转、不透明度、速度、音量和淡入淡出共用同一个 `TimelineClipEdit`。

## 限制

- 仅覆盖视频轨画面；字幕颜色仍走 `TimelineCaptionStyle`；
- 只有基础亮度/对比度/饱和度，不含色温、高光、阴影、曲线、HSL 或 LUT；
- 剪映草稿导出通过 `common_keyframes` 写入亮度/对比度/饱和度关键帧（首尾同值，相对中性值 -1..1），成片 MP4 导出同时写入 `eq`；
- CSS `filter`、FFmpeg `eq` 与剪映调节的视觉结果可能有轻微差异，最终以成片导出为准。

## 验证

- `nle-editing.test.ts`：18 条通过，覆盖旧数据中性值和非法范围拒绝；
- `EpisodeNLEPlayer.test.tsx`：6 条通过，预览视觉层 filter 断言；
- `EpisodeNLEWorkbench.test.tsx`：34 条通过，检查器应用颜色参数、撤销/重做和保存；
- episode 域全量：29 个文件 / 186 条测试通过；
- `go test ./internal/service/model ./internal/service/media ./internal/service/episodeexport ./internal/service/jianyingdraft` 通过；
- `packages/jianyingdraft` 新增颜色关键帧与越界拒绝测试，`go test ./packages/jianyingdraft/pkg/jianyingdraft` 通过；
- `go build ./...`、`pnpm lint`、`pnpm format`、`pnpm build` 通过。

## 文件

- `apps/workspace/src/domains/episode/lib/sample.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEInspector.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.test.tsx`
- `apps/workspace/src/domains/episode/lib/nle-editing.test.ts`
- `services/server/internal/service/model/workspace.go`
- `services/server/internal/service/model/workspace_test.go`
- `services/server/internal/service/episodeexport/export.go`
- `services/server/internal/service/media/episode_render.go`
- `services/server/internal/service/media/episode_render_test.go`
- `packages/jianyingdraft/pkg/jianyingdraft/content.go`
- `packages/jianyingdraft/pkg/jianyingdraft/color_test.go`
- `docs/parity/GAP.md`

## 2026-10-28 追加：色温（冷↔暖）

产品确认 GAP 201 先做色温。色温使用与亮度等一致的可选字段 `TimelineClipEdit.temperature`：0.5–1.5，默认 1.0；小于 1 偏冷，大于 1 偏暖。检查器“画面”面板新增“色温（冷↔暖）”，继续走“应用参数”和统一撤销栈。

四端链路：

- 前端预览：`EpisodeNLEPlayer` 在视觉层上叠加 `.nle-color-temperature`，暖色使用 `--warning-foreground`、冷色使用 `--info-foreground`，`mix-blend-mode: soft-light`，强度随偏离 1.0 的幅度变化；不写回 episode。
- FFmpeg：`EpisodeRenderClip.Temperature` 归一零值为 1.0，范围 0.5–1.5；非中性时在 `eq` 后追加 `colorbalance=rs=0.5*(t-1):bs=-0.5*(t-1)`。
- 剪映草稿：`ColorAdjust.Temperature` 写入 `KFTypeTemperature` 关键帧，服务端把 `edit.temperature` 转成相对中性值的 -0.5..0.5 偏移。
- 旧数据：字段可选，服务端 `json:"temperature,omitempty"`，缺失/零值按 1.0 处理，不改写已有 edit。

限制：色温是冷暖色偏近似，不做白平衡采样；CSS 遮罩、FFmpeg `colorbalance` 与剪映调节的视觉结果可能有轻微差异，剪映桌面尚未复验。相关测试见 `nle-editing.test.ts`、`EpisodeNLEPlayer.test.tsx`、`media/episode_render_test.go`、`episodeexport/export_test.go`、`jianyingdraft` 的 `color_test.go` 与服务端导出测试。
