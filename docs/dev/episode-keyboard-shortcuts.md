# 剪辑工作台键盘快捷键

日期：2026-10-28

## 目标

剪映桌面端大量使用键盘操作。工作台此前只能点按钮完成删除、副本和撤销，新增一组不改变现有编辑规则、只复用现有 action 的快捷键，减少鼠标往返；同时把 Space 播放/暂停和方向键逐帧接到播放器句柄。

## 快捷键

| 按键 | 行为 |
| --- | --- |
| `Delete` / `Backspace` | 删除当前选中片段；视频片段走 ripple delete，后续片段前移 |
| `Ctrl+D` / `Cmd+D` | 创建当前片段副本，视频副本插在原片段后并 ripple |
| `Ctrl+Z` / `Cmd+Z` | 撤销 |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | 重做 |
| `Ctrl+Y` | Windows 重做 |
| `Space` | 在当前播放位置播放/暂停；播放器自身聚焦时仍由播放器处理 |
| `←` / `→` | 上一帧/下一帧，30fps 对齐 |

## 实现

- `EpisodeNLEWorkbench` 用 `window` 级 `keydown` 监听，快捷键复用已有 `removeNLEClip`、`duplicateNLEClip` 和内部 `undo`/`redo`，不复制编辑算法。
- 输入框、文本域、下拉框、`contenteditable` 内不拦截按键，避免影响字幕文字和参数输入。
- 保存中、导出弹窗、截帧弹窗、放弃修改弹窗打开时不响应快捷键。
- `Ctrl+D`/`Delete` 没有选中片段时不执行编辑，但仍按情况阻止浏览器默认行为。
- `Space`/方向键通过 `EpisodeNLEPlayerHandle` 调用播放器内部的 `togglePlayback`/`stepFrames`，不复制 `playing` 或时间状态；播放器已有焦点时工作台全局监听跳过 `.nle-player`，避免双重触发。
- 工具栏和播放器按钮补 `aria-keyshortcuts`，时间轴提示文案列出快捷键，便于发现。
- 创建副本/删除按钮的点击逻辑收敛到与键盘共用的函数，避免按钮和快捷键行为分叉。

## 限制

- 播放器自身聚焦时由播放器处理 Space/方向键，工作台全局监听会跳过播放器区域，避免双重触发。
- 快捷键固定，不支持自定义键位。
- 输入框聚焦时故意不触发全局快捷键。

## 验证

- `EpisodeNLEWorkbench.test.tsx`：31 条通过；键盘用例覆盖“创建副本 → 删除 → 撤销 → 重做”，以及全局 `Space` 播放/暂停和 `→` 逐帧。
- episode 域全量：28 个文件 / 175 条测试通过。
- 本轮修改文件通过 `pnpm lint` 和 `oxfmt --check`。
- 全量 `pnpm build`、`pnpm exec tsc -b`、`pnpm format`、`pnpm lint` 通过。

## 文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.tsx`
