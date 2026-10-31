# 时间轴拖拽、裁剪与字幕/音频移动

日期：2026-10-28

## 范围

剪辑工作台的视频轨补齐剪映式基础手势，并让字幕/音频轨支持时间移动：

- 按住视频片段左右拖动，松开后按目标位置重排；整条视频轨重新排成连续时间轴。
- 拖动片段左侧或右侧的裁剪手柄，缩短片段并 ripple 后续片段；左裁会推进 `edit.sourceIn`，右裁只改 `end`。
- 字幕、旁白、音乐片段按住拖动，保持时长不变，在时间轴上移动起止位置；不重排、不 ripple 视频轨。
- 字幕片段可在字幕轨之间上下拖拽搬移；旁白/音乐片段可在音频轨之间上下拖拽搬移，保持时间、内容和音频数据。
- 视频/音频片段顶部左右圆点可直接拖拽调整淡入/淡出，片段内实时显示渐变区域；松手写回 `edit.fadeIn/fadeOut`。
- 拖动裁剪或字幕/音频时，开启“吸附”会把落点吸到播放头、片段边界、0 或总时长，并显示竖向参考线。
- 裁剪、重排、时间移动都走现有的 `replaceNLEClip` / `moveNLEClip` / `slideNLEClip`，因此自动保存、撤销/重做、手动保存和成片导出继续共用同一条编辑状态。

## 数据不变量

- 视频轨不允许中间空隙。`moveNLEClip` 只重排视频片段并重新计算每条片段的 `start/end`，总时长保持不变；字幕、旁白、音乐等轨道保留绝对时间，不跟随视频重排。
- 裁剪采用 ripple：右侧缩短 `delta` 后，后续视频片段整体左移 `delta`；左侧裁剪等价于缩短右边界并推进 `sourceIn`，后续片段仍左移 `delta`，播放内容从新的源入点开始。
- 所有落点按 `NLE_FPS=30` 取整；不足一帧的裁剪被拒绝。裁剪不写回素材真实时长，也不把成片压缩后的时长写回时间轴。
- 字幕/音频移动由 `slideNLEClip` 保持原时长，`start` 夹在 `[0, duration - clipDuration]`，不会把片段移出时间轴；跨同类轨道用 `moveNLEClipToTrack`，保持时间并保留音频/字幕数据，其他轨道和视频轨绝对时间不变。

## 交互实现

`EpisodeNLEWorkbench.tsx`：

- `ClipDragState` 记录 `mode`（`move` / `slide` / `trim-start` / `trim-end` / `fade-in` / `fade-out`）、指针 id、时间轴宽度、原始起止、原始/预览淡入淡出、目标索引和位移。
- `startClipDrag` 在非保存中且主键按下时启动；视频轨进入移动/裁剪模式，字幕/音频轨进入 `slide` 模式并 `setPointerCapture`。
- `moveClipDrag` 超过 4px 才进入拖动；移动模式用片段中心点与指针时间计算目标索引，裁剪模式按 `deltaX / 轨道宽度 × 时间轴时长` 计算预览边界，`slide` 模式按同一比例移动起止。
- 裁剪/平移预览在吸附开启时调用 `timelineSnapPoints` + `snapTimelineTime`，落在 0.15s 阈值内取最近边界；`snapGuide` 状态同时驱动 `.nle-snap-guide` 竖线。
- `finishClipDrag` 在移动模式调用 `moveNLEClip`，字幕/音频移动调用 `slideNLEClip`，裁剪模式调用 `replaceNLEClip`，淡入/淡出模式把预览值写回 `edit.fadeIn/fadeOut`。手势结束后设置短暂的点击抑制标记，避免拖拽后的 `click` 又把播放头跳回原位。
- 右裁预览直接改变片段宽度；左裁预览把左边界向右收，提交时按 ripple 规则把片段锚回原起点并推进 `sourceIn`。

`nle-editing.ts`：

- `moveNLEClip(episode, id, targetIndex)`：限定视频轨，移除片段后插入目标索引，再按原时长顺序重排 `start/end`；目标索引夹在 `[0, clips.length-1]`，不动其他轨道。
- `slideNLEClip(episode, id, start)`：限定非视频轨，保持 `duration` 不变移动 `start/end`，夹在时间轴范围内，不动其他轨道。
- 裁剪复用 `replaceNLEClip`，其 `delta = next.end - previous.end` 已负责后续视频片段的 ripple；左裁在调用方计算 `sourceIn`。

## 后续补齐

- 视频轨新增 ripple 删除（`removeNLEClip`）和创建副本（`duplicateNLEClip`）：删除后剩余片段从 0 重新连续排布；副本插在原片段后并 ripple 后续片段。
- 字幕/音频新增两侧原地裁剪（`trimNLEClip`）；字幕支持跨字幕轨搬移，音频片段支持旁白/音乐轨互搬（`moveNLEClipToTrack`），并支持多字幕轨；视频轨不跨轨。
- 音频/视频原声新增淡入淡出；视频轨和音频轨片段顶部圆点都可直接拖拽调整淡入/淡出；时间轴新增 1x–4x 缩放，缩放只改 UI 不写 episode。
- 检查器底部提供“恢复原始时长”，把裁剪/变速后的片段恢复为素材完整长度（见 [恢复片段原始时长](episode-restore-source-duration.md)）。

## 限制

- 视频轨支持拖动排序、两侧裁剪、ripple 删除和创建副本；字幕/音频轨支持按住拖动移动时间、两侧原地裁剪（不 ripple），字幕支持跨字幕轨搬移，音频片段支持旁白/音乐轨互搬，视频轨不跨轨。
- 不支持视频跨轨拖拽、自由留白、吸附参考线以外的多轨联动；视频轨始终连续，这是导出服务的要求。
- 拖拽重排按片段中心点判定，不显示插入指示线；长列表需要滚动时仍以当前可见轨道宽度计算。
- 吸附开关关闭时不显示参考线；参考线只吸附当前拖动边界，不做多轨同时吸附。
- 真实浏览器手测只覆盖基础鼠标拖动；触屏和键盘替代操作尚未单独验收。

## 验证

- `nle-editing.test.ts`：16 条通过，包含视频轨重排后无空隙、其他轨引用不变、原 episode 不被修改、字幕片段平移不改视频轨、字幕/音频原地裁剪、多字幕轨、跨字幕轨移动和音频跨音轨搬移。
- `EpisodeNLEWorkbench.test.tsx`：31 条通过，新增拖拽重排、字幕平移、重叠字幕 lane、批量导出入口、吸附参考线、右裁 ripple、左裁推进 `sourceIn`、视频 ripple 删除、创建副本、音频淡入淡出、淡入/淡出手柄、时间轴缩放、多字幕轨、跨字幕轨移动、音频跨音轨拖拽、跨轨拖拽和字幕轨语言标记等用例；保存回调用真实编辑后的 episode 校验边界。
- Edge headless 实际页面：项目 `project-7f55e414f7c0aa9f` / 文档 `doc-file-9a1c05f93d5fa4bd` 打开时间轴工作台，16 个视频片段均出现左右裁剪手柄；拖拽首段到第二段之后，DOM 顺序从 `段01, 段02, 段03...` 变为 `段02, 段03, 段01...`；右裁首段标题从 `15.00s` 变为 `6.37s`，后续片段起点随之前移。浏览器测试在打开工作台前拦截了 `PUT /workspace/episodes/*`，并回读服务端数据确认原项目仍是 `段01 0-15s`、`段02 15-30s`，没有写入测试改动。截图：`.cache/debug/nle-drag-before.png`、`.cache/debug/nle-drag-after.png`。
- episode 域全量：28 个文件 / 175 条测试通过；`pnpm lint`、`pnpm format`、`pnpm build`、`pnpm exec tsc -b` 通过。

## 相关文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.test.ts`
- `apps/workspace/src/domains/episode/components/episode-nle.css`

## 2026-10-28 追加：多视频轨与跨轨搬移

产品确认 GAP 184 只做跨视频轨搬移，不做叠加/PIP。实现把多条视频轨定义为**顺序泳道**：片段在全局时间轴上仍按绝对时间排列，播放和导出时合并所有视频轨后按 `start/end` 排序，不进行画面合成。

- `nle-editing.ts` 新增 `addVideoTrack`，在轨道列表末尾创建空视频轨；时间轴工具栏“新增视频轨”进入统一 `change()` 撤销栈。
- `moveNLEClipToTrack` 支持视频：目标必须是视频轨，片段保持原 `start/end/sourceIn/edit`，不回写时间；目标轨在该区间已有片段时抛出“目标视频轨在该时间段已有片段”，允许紧邻边界。
- 视频轨内重排仍走 `moveNLEClip`；跨轨拖动在 `finishClipDrag` 中识别目标轨并调用 `moveNLEClipToTrack`，成功后选中并定位播放头。
- `getEpisodeVideoClips` 成为前端合并视频片段的唯一选择器；播放器、预检、画布分镜泳道、素材统计和导出预检都改用它。`canvas-graph` 也改为合并所有视频轨，避免搬到第二轨的片段在分镜视图消失。
- 服务端成片导出和剪映草稿导出都合并所有视频轨后按时间排序；成片仍要求全局视频片段连续、无重叠，跨轨搬移后若留下中间空白会明确报错。

限制：第二条视频轨是顺序备用轨，不支持叠加、画中画、透明度合成或独立轨道同时播放；跨轨搬移不自动补空档，需要用户把片段放在目标轨的空闲区间。真实浏览器尚未复测多轨完整流程。
