# 成片导出与自动保存

日期：2026-10-28

## 目标

让剪辑工作台不依赖剪映/CapCut：用户把分镜拖上时间轴、改完参数后，直接在工作台导出 MP4；编辑过程自动保存，避免关窗或切软件丢稿。

## 成片导出

### 数据流

1. 工作台点击“导出成片”，`EpisodeNLEVideoExportDialog` 选择 1080P/720P。
2. 前端 `exportWorkspaceEpisodeVideo()` 把**当前工作台里的完整 `Episode` JSON** POST 到
   `POST /api/v1/projects/{projectId}/workspace/episodes/{documentId}/export.mp4`。
   - 请求体带当前时间线，因此未保存的修改也进入成片。
   - 导出只读，不写回 episode 状态，不改时间轴数据。
3. 服务端 `service/episodeexport` 校验视频轨：
   - 拒绝中间空白、片段重叠、单条以上视频轨；
   - 末尾尚未生成的分镜跳过，并返回 `X-Export-Skipped-Clips`；
   - 单段素材真实时长小于 15 秒槽位时，按真实可用时长压缩输出，不补黑屏/冻帧；字幕和音轨按同一映射压缩。
4. `service/media.EpisodeTimelineRenderer` 逐段规范化，再拼接、混音、烧字幕，输出 H.264/AAC MP4。
5. handler 以 `video/mp4` 返回临时文件，浏览器按 `Content-Disposition` 下载；临时目录在响应结束后清理。

### 渲染细节

- 画布：16:9 → 1920×1080 / 1280×720；9:16 → 1080×1920 / 720×1280；1:1 → 1080×1080 / 720×720。
- 每段：源入点 `sourceIn`、变速 `speed`、音量 `volume`、淡入/淡出 `fadeIn/fadeOut`、位置 `x/y`、缩放 `scale`、旋转 `rotation`、不透明度 `opacity` 全部进入 FFmpeg 滤镜。
- 无音轨素材自动补静音，保证 concat 后音画轨一致。
- 字幕：按输出时间映射，使用系统 CJK 字体 `drawtext` 烧录；找不到字体时回退 `Sans`。
- 字幕样式：可选 `captionStyle.fontSize` 按 1080 基准随输出高度缩放，`captionStyle.color` 经六位十六进制校验后传给 `drawtext fontcolor`，`captionStyle.position` 映射为顶部/居中/底部 `y` 表达式，`captionStyle.fontFamily` 映射本机字体文件，`captionStyle.strokeWidth`/`strokeColor` 映射 `borderw`/`bordercolor`，`captionStyle.backgroundColor`/`backgroundOpacity` 映射 `box`/`boxcolor`；非法颜色回退默认，未知位置回退底部，缺失字体回退系统默认 CJK 字体，未设置样式沿用旧版默认字号/白色/底部/2px 黑色描边/无背景。
- 外部音轨：voiceover/music 按 `start` 延迟，和原声混音后限幅。
- 分辨率通过请求 `resolution: "1080p" | "720p"` 选择；默认 1080p。

### 接口与前端

- 路由：`services/server/internal/http/routes/routes.go` 的 `POST /workspace/episodes/:documentId/export.mp4`。
- 前端 API：`exportWorkspaceEpisodeVideo()`，走新增的 `httpClient.postBlob()`（响应类型 `blob`、超时关闭、支持 `AbortSignal`）。
- 取消：对话框“取消导出”中止 fetch；服务端请求 context 取消，FFmpeg 进程随之结束。
- 失败：后端按 `ErrInvalidTimeline` / `ErrNoVideoClips`（400）、`ErrMediaUnavailable`（404）、其他（500）返回 JSON；blob 错误响应会被解析成可读消息。
- 成功后对话框自动下载，并显示时长、文件名、跳过片段数；支持“再次下载”。

### 当前限制

- 只支持单条视频轨；多视频轨会明确报错，不会静默丢轨。
- 暂无转场、关键帧、蒙版、画中画和逐段导出进度；渲染是同步请求，长片会占用请求时间。
- 末尾未生成的分镜只跳过并提示，不会伪造媒体。
- 画幅和分辨率由工作台/对话框决定；导出的成片不会回写 15 秒槽位数据。

## 批量分镜导出入口

工作台工具栏新增“导出全部分镜”按钮（仅父级传入 `onExportAllStoryboards` 时显示）：

- 复用 `EpisodeTimelineView` 已有的 `handleExportAllStoryboards`：选择目录后逐条保存已生成分镜视频，提示 `已保存 N 个视频 / 跳过 N 个未生成分镜 / N 个保存失败`。
- 按钮在存在未保存修改、保存中、正在导出或没有 `ready + videoUrl` 的视频片段时禁用；标题会提示“请先保存草稿”或“暂无可导出的分镜视频”。
- 批量导出使用父级已保存的 episode，不读取工作台未保存草稿；这避免目录写到一半时用户继续改时间线造成导出内容不一致。
- 导出过程中两个入口都显示 `导出中 n/total`，每完成一项（成功或失败）更新一次，全部结束恢复原按钮；进度只表示已处理项数，不代表字节百分比。
- 原有 `EpisodeTimelineView` 工具栏按钮保留，两个入口共用同一个 handler，不复制保存逻辑。
- 另增“打包分镜 ZIP”入口：`lib/zip.ts` 的 `zipStore` 生成 store-only ZIP（视频本身已压缩，不再 deflate，避免额外 CPU/内存），逐条 `fetch(videoUrl)` 后下载单个 `.zip`；支持 UTF-8 文件名、重名自动加序号，不引入第三方 ZIP 依赖。
- ZIP 入口与文件夹导出共用 `isExportingAllStoryboards` 和 `n/total` 进度；跳过未生成分镜、逐条记录 fetch 失败，成功后提示“全部分镜已打包/部分分镜已打包”。

## 自动保存

`EpisodeNLEWorkbench` 在手动“保存草稿”之外增加自动保存：

- 编辑后防抖 **1200ms** 调用 `onSave(episode)`。
- 保存成功时只把**实际提交的那份 episode** 设为已保存快照；保存期间用户继续编辑，后续修改仍显示“未保存”，不会被误标已保存。
- `savingRef` 防止手动保存和自动保存并发。
- 自动保存失败后 `autoSaveFailedRef` 阻止无限重试；保留编辑内容并显示“自动保存失败”，用户点“保存草稿”可手动恢复重试。
- 关闭工作台时若仍有未保存修改，继续显示“放弃未保存的剪辑？”确认，不静默丢弃。

## 验证

- Go：`go test ./internal/service/media ./internal/service/episodeexport ./internal/http/handlers`。
  - 真实 FFmpeg 合成两段视频 + 中文字幕，输出可被 ffprobe 读取。
  - 时间线槽位 15s、素材 10.08s/11.104s 时，成片按 21.184s 输出，字幕从 15s 映射到 10.08s。
  - 中间空白、无视频轨、媒体缺失、handler 400/404/500 均有测试。
- 前端：`EpisodeNLEWorkbench.test.tsx` 覆盖自动保存成功、失败后不自动重试、手动恢复、批量导出进度 `n/total`，以及“导出全部分镜”和“打包分镜 ZIP”入口委托回调；`EpisodeNLEVideoExportDialog.test.tsx` 覆盖 720P 选择、下载、取消中止、错误展示；`lib/zip.test.ts` 覆盖 UTF-8 文件名、store 数据、中央目录、重名去重和空包拒绝。
- ZIP 实际校验：用 `zipStore` 生成含 `a.txt`/`b.mp4` 的文件，系统 `tar -tf` 能列出两项，`tar -xOf` 解出的 `hello` 和 `01 02 03` 字节一致。
- 真实接口：项目 `project-7f55e414f7c0aa9f` 的第 1 集分镜导出单段 4.096s；用同一素材构造两段时间线导出 8.192s，ffprobe 显示 H.264 + AAC，抽帧确认两段画面连续。
- 浏览器：Edge 1440×960 打开工作台 → 导出成片 → 720P → 成功显示 `第1集 分镜-成片.mp4 · 4.10 秒`。

## 文件

- `services/server/internal/service/media/episode_render.go`
- `services/server/internal/service/episodeexport/export.go`
- `services/server/internal/http/handlers/episode_export.go`
- `services/server/internal/http/routes/routes.go`
- `services/server/internal/app/{api,app,wire}.go`
- `apps/workspace/src/shared/lib/http.ts`
- `apps/workspace/src/domains/workspace/api/workspace.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEVideoExportDialog.tsx`
- `apps/workspace/src/domains/episode/lib/zip.ts`
- `apps/workspace/src/domains/episode/lib/zip.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`

## 2026-10-28 追加：多视频轨合并导出

`episodeexport` 不再拒绝多条视频轨。新增 `episodeVideoClips` 合并所有 `type === "video"` 轨道的片段，按 `start`、`end` 稳定排序后作为唯一导出序列；`RenderEpisode` 的间隙/重叠校验、`hasReadyVideoClipAfter` 跳过逻辑和输出分段都使用这份合并序列。这样跨轨搬移后的片段即使位于第二条视频轨也能进入 MP4，但全局时间轴仍必须连续：跨轨后留下中间空白会返回 `ErrInvalidTimeline`，两条轨在同一时间重叠也会被拒绝。

剪映草稿导出同步改为合并所有视频轨并排序，`shotsForClips` 继续按 `clip.Start` 写绝对 `TargetStart`，因此多轨片段在同一草稿时间轴上顺序落位。测试：`TestRenderEpisodeMergesMultipleVideoTracks`、`TestExportableVideoClipsMergesMultipleVideoTracks`。
