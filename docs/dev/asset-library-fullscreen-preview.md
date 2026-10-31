# 素材库整屏预览

日期：2026-10-28

## 目标

全局素材库此前只有右侧详情面板预览，官方 0.1.17 的预览器是独立整屏弹窗。新增“全屏预览”复用现有 `AssetPreviewMedia`、左右切换和图片缩放状态，不复制素材或另建预览组件。

## 交互

- 详情面板顶部工具栏新增“全屏预览”；点击后在 `AssetLibraryButton` 内打开嵌套 `DialogPrimitive` 整屏层，外层素材库 Dialog 保持打开。
- 整屏层标题为当前素材文件名，工具栏提供上一个/下一个、图片“原始尺寸/适应窗口”、在文件夹中显示（Electron 本地路径可用时）和关闭。
- 左右方向键切换素材，沿用详情面板的 `onPrevious` / `onNext` 和当前筛选列表边界；空格关闭；Escape 由内层 Dialog 拦截并关闭整屏层，不关闭外层素材库。
- 切换素材时图片缩放自动复位，整屏层保持打开；素材变为空时关闭整屏层。
- 整屏层使用 `AssetPreviewMedia` 统一渲染图片、视频、音频和文本；不写素材数据，不新增持久化字段。

## 限制

- 全屏层不重复下载、重命名、收藏等详情面板动作；这些操作仍从右侧详情面板执行。
- 图片只支持原始尺寸/适应窗口切换，没有自由缩放或拖拽平移。

## 失败态

- 图片加载失败沿用「无法预览此素材」和文件可能被移动/删除说明。
- 视频、音频通过播放器 `onPlaybackError` 接住错误，分别显示「无法播放此视频」「无法播放此音频」、具体错误原因和「重试」；重试会重新挂载播放器。
- 失败态与内嵌预览、全屏预览共用 `AssetPreviewMedia`，不按弹窗层级复制两套逻辑。

## 验证

- `AssetLibraryButton.test.tsx` 的 `moves the previewed asset with arrow keys` 用例扩展：打开 `first.png` 全屏层，按 `ArrowRight` 切换到 `second.png`，空格关闭；再次打开按 Escape 关闭且外层“全局素材库”仍存在。
- `AssetLibraryButton.test.tsx`：31 条通过；新增图片预览失败用例，验证“无法预览此素材”与文件移动/删除说明。
- 全量前端质量门以最终 `pnpm lint`、`pnpm format`、`pnpm build` 为准。

## 文件

- `apps/workspace/src/domains/workspace/components/AssetLibraryButton.tsx`
- `apps/workspace/src/domains/workspace/components/AssetLibraryButton.test.tsx`
