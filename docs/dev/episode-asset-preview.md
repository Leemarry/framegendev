# 工作台素材全屏预览

日期：2026-10-28

## 目标

剪辑工作台的素材区此前只能在中间的内嵌预览框里看图片、视频或音频，挑素材时看不清楚。新增工作台内全屏预览，支持按当前筛选列表切换素材，并提供空格/Esc 关闭，避免为了看大图切到全局素材库。

## 交互

- 选中素材后，预览标题栏显示“全屏预览”按钮；只有图片、视频、音频显示该入口，文本/模型等无媒体素材不显示。
- 全屏层覆盖工作台，顶部显示文件名、当前序号 `N / M`、上一个/下一个按钮和关闭按钮。
- 左右方向键按**当前素材区的筛选结果**循环切换；只有一个素材时按钮禁用。
- 空格或 Esc 关闭全屏层；按 Esc 时通过外层工作台 Dialog 的 `onEscapeKeyDown` 拦截，关闭的是全屏层而不是整个剪辑工作台。
- 图片/视频使用 `object-fit: contain` 完整显示，音频显示原生播放器；媒体渲染抽成同文件内的 `AssetMediaPreview`，内嵌预览和全屏预览共用。
- 图片/视频全屏预览提供 `− / 百分比 / +` 缩放（50%–300%，步进 25%）、“适应窗口”和“原始尺寸”切换；音频不显示缩放控件。
- 工具栏提供“下载当前素材”，使用素材 `url` 和 `filename` 直接下载，避免为下载再切到全局素材库。
- `EpisodeNLEWorkbench.tsx`：`assetPreviewZoom` 保存 0.5–3 倍率，`assetPreviewFit` 保存 `fit` / `actual`；打开预览和切换素材时重置为 100% 适应窗口；`.nle-asset-preview-media` 用 `transform: scale()` 缩放，原始尺寸模式取消图片/视频的 `max-width/max-height`。
- `episode-nle.css`：全屏舞台允许滚动，工具栏换行，缩放按钮组和下载链接沿用 `nle-command`。
- 下载使用 `<a download>`，不经过后端，不修改素材文件。

## 限制

- 只覆盖工作台素材区，不是全局素材库详情面板的独立整屏预览。
- 缩放使用 CSS transform，暂不支持拖拽平移或双指手势；原始尺寸下需要滚动查看超出舞台的部分。
- 下载直接使用素材 `url`，跨域或需要鉴权的 URL 由浏览器按原链接处理。
- 切换分类、搜索或筛选后，全屏列表以下一次渲染的 `matchingAssets` 为准；当前素材若不在新列表里，序号显示为空，关闭预览即可重新选择。

## 验证

- `EpisodeNLEWorkbench.test.tsx` 的 `switches asset view, filters assets and previews them full screen` 用例：两个音频素材，打开 `1 / 2`，按 `ArrowRight` 变 `2 / 2` 并显示第二个文件名，空格关闭；再次打开按 Escape 关闭且“剪辑工作台”仍存在；另用图片素材验证 100% → 125%、原始尺寸/适应窗口切换和下载链接。
- episode 域全量：29 个文件 / 186 条测试通过。
- 本轮修改文件通过 `pnpm lint`、`pnpm format`、`pnpm exec tsc -b` 和 `pnpm build`。

## 文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/episode-nle.css`
