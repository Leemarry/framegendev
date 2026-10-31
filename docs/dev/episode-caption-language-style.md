# 字幕按语言批量样式

日期：2026-10-28

## 范围

多语言字幕轨已经有 `language` 标记和整轨复制/自动翻译。本功能补充“按语言批量套用字幕样式”：在字幕检查器里把当前字幕样式应用到所有同 `language` 的字幕轨，避免中英双语/多语言版本逐轨重复调字号、颜色、描边和位置。

只使用现有的 `TimelineClip.captionStyle` 字段，不新增持久化结构；文字和时间不变，样式写入后进入工作台统一撤销栈并触发自动保存。

## 行为

1. 选中任意字幕片段，在检查器调整样式或点字幕预设。
2. 点击“应用样式到同语言字幕轨”。
3. `applyCaptionStyleToLanguage(episode, language, style)` 遍历所有 `type === "caption"` 且 `language` 完全匹配的字幕轨，把样式复制到这些轨的每条字幕，并同步写入这些轨的 `captionStyle` 默认样式。
4. 当前轨没有 `language` 时按钮禁用，并提示先设置字幕轨语言；不会把无语言字幕误套到所有语言。
5. 其他语言轨保持原样；同一轨内文本、时间、状态、语言标记不变。

## 限制

- 支持轨道默认样式：字幕区“默认样式”可为空轨预设，新增/导入字幕自动继承；按语言批量应用也会同步匹配轨的默认样式。
- 轨道默认样式已支持：空轨可先预设；默认样式只影响后续新增字幕，不会自动改写已有片段，需批量应用。
- 语言比较使用精确匹配（不区分大小写暂未做）；建议保持现有语言选项的固定文案。
- 样式仍只有现有字段：字号、颜色、字体、描边、背景、位置；没有花字/动画/商用字体。
- 只处理字幕轨；视频轨、音频轨的样式不受影响。

## 验证

- `nle-editing.test.ts`：18 条通过；新增用例覆盖两条同语言字幕轨、一个不同语言字幕轨，断言英文轨全部变样式、中文轨保持原样式、匹配轨默认样式同步，以及空语言被拒绝。
- `EpisodeNLEWorkbench.test.tsx`：34 条通过；原有语言/样式用例扩展检查“应用样式到同语言字幕轨”按钮可用并走通保存路径。
- episode 域全量：29 个文件 / 186 条测试通过。
- `pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过。

## 相关文件

- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLECaptionInspector.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `docs/parity/GAP.md`
