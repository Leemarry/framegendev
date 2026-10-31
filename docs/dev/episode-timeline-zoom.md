# 时间轴缩放

日期：2026-10-28

## 目标

长视频在检查器、播放器和时间轴同屏时容易被压缩到很小。时间轴新增 1x–4x 缩放，让用户在不改变时间数据的前提下放大轨道查看细节。

## 交互

- NLE 时间轴顶部缩放工具栏：`−` / 滑杆 / `+` / 百分比；
- 独立 `EpisodeTimelineView` 的片段条顶部提供“片段条缩放”下拉：`适应 / 50% / 100% / 150%`，复用自己的 `zoom` store，只改变片段卡宽度，不改变片段时间；
- 支持 `Ctrl/Cmd + 滚轮` 缩放；触控板捏合在浏览器里通常产生带 `ctrlKey` 的 wheel 事件，同样生效；
- 滚轮缩放以指针所在时间位置为锚点：放大/缩小时保持指针下的片段不横向跳动，滚动位置由 `timelineScrollForPointer` 重算并夹在可滚动范围内；
- 工具栏的 `−/+` 按钮和滑杆以时间轴视口中心为锚点，保留中心时间位置；
- 倍率范围 1–4，步进 0.25（按钮/滑杆）或 0.1（滚轮），滚动时阻止浏览器页面缩放；
- 倍率保存在浏览器 `localStorage` 的 `nle-timeline-zoom.v1`，重新打开工作台恢复上次倍率；清除站点数据后恢复 1x；
- 点击、拖动播放头、拖拽片段、吸附线都按放大后的实际像素宽度换算；
- 缩放只改 UI 偏好，不写 episode，不触发自动保存。

## 实现

`EpisodeNLEWorkbench.tsx`：

- `timelineZoom` 状态（初始值从 `localStorage` 读取，默认 1）；
- `timelineRef` + `ResizeObserver` 测量容器实际宽度；
- `timelineTrackWidth = max(600, measuredWidth - 110) * zoom`；
- 通过 CSS 变量 `--nle-track-width` 传给 `.nle-track`，网格第一列固定 110px，第二列使用该宽度；
- 时间标尺、片段、播放头、吸附线、拖拽命中都用同一个 `timelineTrackWidth`，避免视觉与点击错位；
- `applyTimelineWheel` 统一处理带 `ctrlKey/metaKey` 的滚轮：原生 `wheel` 监听使用 `{ passive: false }` 阻止浏览器页面缩放，React `onWheel` 作为兜底，避免测试环境或事件委托差异导致失效；每次按 0.1 倍率步进并夹在 1–4；
- `applyTimelineZoom` 统一处理按钮、滑杆和滚轮：滚轮传入指针 `clientX`，按钮/滑杆不传指针时按视口中心换算；三者都通过 `timelineScrollForPointer` 重算 `scrollLeft`；
- 滚轮事件读取 `clientX` 和容器 `getBoundingClientRect()`，用“旧倍率下指针在轨道内的比例 × 新轨道宽度 − 指针偏移 + 110px 标签列”计算新的 `scrollLeft`，保证指针下的时间点尽量不动；
- `useEffect` 在倍率变化时写入 `localStorage`，写入失败（隐私模式等）静默降级，不影响编辑。

`episode-nle.css` 的 `.nle-timeline-toolbar` 使用 sticky，缩放时工具栏保持可见。

## 限制

- 倍率只保存在本机浏览器，不随项目/账号同步；
- 独立的 `EpisodeTimelineView` 片段条已有 `fit/50/100/150` 缩放选择，但 NLE 时间轴的 1x–4x 仍是独立 UI 状态；
- 缩放不改变片段时间、轨道顺序或导出结果。

## 验证

- `EpisodeNLEWorkbench.test.tsx`：34 条通过；按钮 + 滑杆缩放用例验证 1x → 1.25x → 3x → 2.75x 和百分比显示；`Ctrl+滚轮` 用例验证指针锚定后的 `scrollLeft`、从 2.75x 到 2.85x 再回到 2.75x，以及重新打开后从 `localStorage` 恢复 2.75x。
- `EpisodeTimelineEditor.test.tsx`：12 条通过；“片段条缩放”下拉验证切换到 `150` 时回调收到 `150`。
- episode 域全量：29 个文件 / 186 条测试通过。
- `pnpm lint`、`pnpm format`、`pnpm build` 通过。

## 文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeClipStrip.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeTimelineEditor.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeTimelineEditor.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeTimelineView.tsx`
- `apps/workspace/src/domains/episode/components/episode-nle.css`
- `docs/parity/GAP.md`
