# 剪映字幕样式导出

日期：2026-10-28

## 范围

工作台字幕的 `TimelineCaptionStyle` 已经用于浏览器预览和 FFmpeg 成片；本轮把它继续写入剪映草稿的 text material，避免导出后所有字幕都变成固定白色 8.0 字号。

仍复用既有可选字段，不新增持久化结构：

- 字号：`fontSize`
- 颜色：`color`
- 位置：`position`（`top` / `center` / `bottom`）
- 描边：`strokeWidth` / `strokeColor`
- 背景：`backgroundColor` / `backgroundOpacity`

## 草稿映射

`packages/jianyingdraft/pkg/jianyingdraft`：

| 工作台字段 | 草稿字段 | 规则 |
| --- | --- | --- |
| `fontSize` | `font_size`、content `styles[].size` | 以 38px 对应 8.0 的比例线性换算，限制在 2–24；默认 38 时仍是 8.0 |
| `color` | `text_color`、content fill RGB | `#RRGGBB` 转 0–1 RGB；非法值回退白色 |
| `position` | 字幕 segment 的 `clip.transform.y` | 顶部 `.8`、居中 `0`、底部 `-.8`；默认底部 |
| `strokeWidth` | `border_width`、content strokes width | `strokeWidth × .04`，限制不超过 .4；默认 2 对应 .08 |
| `strokeColor` | `border_color`、content strokes RGB | 非法值回退黑色 |
| `backgroundColor` | `background_color` | 非法值回退黑色 |
| `backgroundOpacity` | `background_alpha` | 0–100 转 0–1；默认透明 |

字体族暂不写入 `font_path`：前端预设是 `microsoft-yahei` 等逻辑 id，直接拼本机字体路径在不同机器上不可移植，先使用剪映默认字体。

## 兼容与边界

- `Caption.Style` 是可选指针；旧调用方和没有 `captionStyle` 的旧 episode 走默认白字、8.0 字号、黑描边 `.08`、底部 `-.8`，与改动前外观一致。
- 服务端 `export_audio.go` 只在 `clip.CaptionStyle != nil` 时构造样式，旧数据不写额外字段。
- 只覆盖字幕文字样式；花字、动画、商用字体、逐字样式和字体路径未做。
- 字号换算是按 1080p 的近似比例，不是剪映内部真实排版值；不同画幅/剪映版本可能有差异。
- schema 以现有 `content_audio.go` 已写入的 `font_size` / `text_color` / `border_*` / `background_alpha` 为基础，新增 `background_color` 和 content style 的 size/颜色；上线前必须用剪映桌面实际打开草稿复验。

## 验证

- `packages/jianyingdraft`：`go test ./...` 通过；`audio_test.go` 覆盖默认白字、显式字号/颜色/顶部位置/描边/背景透明度，以及非法颜色回退。
- `services/server`：`go test ./internal/service/jianyingdraft` 通过；`export_audio_test.go` 用带 `captionStyle` 的 episode JSON 断言草稿 text material 的字号、颜色和背景透明度。
- 未在剪映桌面做实际打开验证，因此 GAP 状态保持 🟡。

## 相关文件

- `packages/jianyingdraft/pkg/jianyingdraft/types.go`
- `packages/jianyingdraft/pkg/jianyingdraft/content_audio.go`
- `packages/jianyingdraft/pkg/jianyingdraft/audio_test.go`
- `services/server/internal/service/jianyingdraft/export_audio.go`
- `services/server/internal/service/jianyingdraft/export_audio_test.go`
- `services/server/internal/service/model/workspace.go`
- `docs/parity/GAP.md`
