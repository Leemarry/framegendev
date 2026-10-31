# 字幕样式预设

日期：2026-10-28

## 目标

剪映的字幕样式模板能让用户快速套用一套字号、颜色、描边和背景。工作台此前只能逐项调字号/颜色/描边，新增四个常用预设，减少重复操作，同时保留检查器里的细调能力；另提供“应用样式到本轨”，把当前样式一次套到整条字幕轨。

## 预设

`apps/workspace/src/domains/episode/lib/caption-style-presets.ts` 是唯一数据源：

| id | 名称 | 效果 |
| --- | --- | --- |
| `clean-white` | 清爽白字 | 底部 42px 白字，2px 黑描边 |
| `yellow-emphasis` | 黄黑强调 | 底部 54px 黄字，6px 黑描边 |
| `black-box` | 黑底白字 | 底部 40px 白字，60% 黑色底板 |
| `top-note` | 顶部注释 | 顶部 32px 白字，30% 黑色底板 |

所有值都落在现有字幕校验范围内（字号 12–120、描边 2–10、颜色 `#rrggbb`、背景不透明度 0–100）。

## 交互与实现

- `EpisodeNLECaptionInspector` 在“字幕文字”下方显示“字幕预设”按钮组，按钮 `aria-label` 为 `应用字幕预设：<名称>`，`title` 显示说明。
- 点击预设只更新当前 `draft.captionStyle`，不直接保存；用户仍可继续修改字段，再点“应用字幕”走原有校验和 `onApply`。
- 检查器新增“应用样式到本轨”：把当前草稿样式（可先点预设）应用到当前字幕轨全部片段，逐条复制 `captionStyle`，保留每条字幕的文字和时间；由 `applyCaptionStyleToTrack` 纯函数写入，走统一 `change()` 撤销栈。
- 预设按钮本身只作用于当前选中的字幕片段；需要整轨统一时显式点“应用样式到本轨”，不会跨字幕轨。
- 预设按钮使用 `episode-nle.css` 的 `.nle-caption-presets` 样式，沿用主题 token。
- 预设值不写入新字段，仍落在 `TimelineCaptionStyle` 的现有可选字段中，旧时间线完全兼容。

## 限制

- 只包含四个常用基础样式，不包含花字、动画、贴纸、商用字体或逐字动画。
- 批量应用只作用于当前字幕轨，不跨字幕轨；不提供自定义预设保存/命名，用户调整后的样式随片段保存。
- 预设不改变字幕时间、内容或轨道。

## 验证

- `EpisodeNLECaptionInspector.test.tsx`：2 条通过；新增“黄黑强调”预设点击后，提交的 `captionStyle` 精确为 54px、`#ffd400`、6px 黑描边、底部、0 背景。
- `EpisodeNLEWorkbench.test.tsx`：31 条通过；语言标记用例同时选中字幕、点“清爽白字”预设、点“应用样式到本轨”，保存后该字幕轨全部片段的 `captionStyle` 都是 42px `#ffffff`。
- episode 域全量：28 个文件 / 175 条测试通过。
- 本轮修改文件通过 `pnpm lint` 和 `oxfmt --check`。
- 全量 `pnpm build`、`pnpm exec tsc -b`、`pnpm format`、`pnpm lint` 通过。

## 文件

- `apps/workspace/src/domains/episode/lib/caption-style-presets.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLECaptionInspector.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLECaptionInspector.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/episode-nle.css`
