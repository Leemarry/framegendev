# 字幕新增样式继承与轨默认样式

日期：2026-10-28

## 范围

多语言/字幕轨通常有统一字号、颜色、描边和背景。此前在工作台点“添加字幕”或导入 SRT 后，新片段没有样式，用户需要逐条重新套预设。本功能让字幕轨可以保存一个可选的默认样式，新增字幕优先使用该默认样式；没有默认样式时，再继承同轨最近一条带样式字幕。

## 行为

1. 字幕区选中字幕轨后显示“轨样式”选择器，可从预设中选择，也可选“无默认”清除。空字幕轨同样可以设置，不必先创建一条字幕。
2. 新增字幕时，`addNLEClip` 优先复制目标轨的 `captionStyle`；目标轨没有默认样式时，才从后往前找同轨最近一条带样式字幕并复制。
3. 导入 SRT 到已有默认样式的字幕轨时，每条新导入 cue 自动套用该默认样式；导入到没有默认样式的空白轨时不添加样式。
4. “应用样式到本轨”会同时更新本轨全部已有字幕和轨道默认样式；“应用到同语言字幕轨”会更新所有匹配语言轨的已有字幕及轨道默认样式。
5. 显式给新片段传入 `captionStyle` 时不会被自动覆盖；跨轨移动保留片段自己的样式，复制字幕轨保留源轨默认样式和每条字幕样式。
6. 选择“轨样式”预设会同时写入本轨全部已有字幕，并作为后续新增/导入字幕的默认；选择“无默认”只清除轨道默认，不改写已有字幕。

## 数据

- `TimelineTrack` 新增可选字段 `captionStyle?: TimelineCaptionStyle`，属于追加式持久化字段；没有该字段的旧草稿按原样读取。
- 后端 `TimelineTrackRecord` 同步增加 `CaptionStyle *TimelineCaptionStyleRecord`，保存/读取草稿时保留该字段，不改变既有轨、片段和时长结构。
- 字幕样式仍以每条 `TimelineClip.captionStyle` 作为实际渲染来源；轨道样式字段同时作为新增字幕的初始值；选择轨样式预设时还会写入本轨每条片段的 `captionStyle`，FFmpeg 导出不需要单独解析轨道字段。

## 限制

- 无默认样式时，新增字幕仍会沿用同轨最近一条已存在字幕的样式；如果希望完全不继承，需要先清空该轨已有字幕的样式或删除这些字幕。
- 默认样式不包含花字、动画或商用字体；只覆盖现有字号、颜色、字体、描边、背景和位置字段。
- 自定义样式在默认样式选择器中显示为“自定义样式”，不能从该下拉框逐项微调；需要回到片段字幕检查器调整后再“应用样式到本轨”。
- 选择“轨样式”预设会批量改写本轨已有字幕，单条自定义样式会被覆盖；可用顶部撤销回退。

## 验证

- `nle-editing.test.ts`：18 条通过；覆盖轨道默认样式、空轨新增继承、默认样式清除、整轨样式写入和同语言批量写入。
- `EpisodeNLEWorkbench.test.tsx`：34 条通过；新增字幕轨后设置“清爽白字”轨样式，再添加字幕并保存，断言轨道和片段都带 `fontSize: 42`。
- episode 域全量：29 个文件 / 186 条测试通过。
- `pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过；Go 模型改动通过 gofmt、目标测试和 `go build ./...`。

## 相关文件

- `apps/workspace/src/domains/episode/lib/sample.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `services/server/internal/service/model/workspace.go`
- `docs/dev/episode-caption-language-style.md`
- `docs/dev/episode-srt-captions.md`
- `docs/parity/GAP.md`
