# 视频/音频淡入/淡出

日期：2026-10-28

## 目标

补齐剪映常用但官方 0.1.17 工作台没有显式入口的音频包络。检查器可给音频片段和视频原声设置淡入/淡出秒数，视频轨和音频轨片段顶部都提供可直接拖拽的淡入/淡出圆点；预览和 FFmpeg 成片共用同一参数。

## 数据

`TimelineClipEdit` 新增可选字段：

- `fadeIn?: number`
- `fadeOut?: number`

默认值为 0，旧 episode 缺字段时按无淡入淡出处理，不需要迁移。`validateClipEdit` 拒绝负数，以及 `fadeIn + fadeOut > 片段时长` 的输入；后端 `TimelineClipEditRecord` 透传 `fadeIn`/`fadeOut`，导出前按实际压缩后的片段时长再次校验。

## 预览

`nleFadeGain(volume, localTime, duration, fadeIn, fadeOut)` 返回线性包络：

- 淡入段：`localTime / fadeIn`
- 淡出段：`(duration - localTime) / fadeOut`
- 中间段为 1；最终乘以音量，并夹在 0 以上。

`useNLEMediaGain` 把包络应用到 Web Audio `GainNode` 或 `HTMLMediaElement.volume`；`EpisodeNLEAudio` 传入音频片段的 clip-local 时间，`EpisodeNLEPlayer` 用同一函数处理视频原声。片段 seek/播放时重新计算，不修改素材文件。

## 时间轴拖拽手柄

视频轨和音频轨（旁白/音乐）片段的左上、右上各有一个圆点手柄，分别对应 `fadeIn`、`fadeOut`。拖动时复用 `ClipDragState` 的 `fade-in`/`fade-out` 模式：

- 按 `deltaX / 轨道像素宽度 * episode.duration` 换算秒数，帧对齐后实时夹在 `[0, 片段时长 - 另一端淡入淡出]`；
- 片段内用 `.nle-fade-region` 显示半透明渐变区域，松手通过 `replaceNLEClip` 写回 `edit.fadeIn/fadeOut`，继续走 `validateClipEdit`；
- 视频轨的圆点距左右边缘各 10px，左右裁剪手柄占最边缘 0–10px；命中检测先看 `data-nle-fade` 再看 `data-nle-trim`，所以视频原声可直接拖圆点，不会抢裁剪手势。

## 成片导出

`services/server/internal/service/media/episode_render.go` 的 `afadeFilter(fadeIn, fadeOut, duration)` 生成：

- `afade=t=in:st=0:d=<fadeIn>`
- `afade=t=out:st=<duration - fadeOut>:d=<fadeOut>`

滤镜插在 `volume` 之后；外部音频在 `adelay` 之前应用，视频原声和独立音轨都覆盖。片段没有淡入淡出时不插入滤镜。

## 剪映草稿导出

服务端把 `fadeIn`/`fadeOut` 秒数换算成微秒写入 `Shot.FadeIn`/`Shot.FadeOut`；`packages/jianyingdraft` 在片段的 `common_keyframes` 中写 `KFTypeVolume`：

- 淡入从 `0` 到 `fadeIn` 时间点升到当前音量；
- 淡出从 `duration - fadeOut` 到片段结束降到 `0`；
- 没有淡入淡出时不生成音量关键帧，继续使用片段的 `volume` 字段；
- 视频原声和独立旁白/音乐轨走同一套 `Shot` 数据。

## 限制

- 只支持线性淡入/淡出，不支持曲线或关键帧；视频轨和音频轨都已支持时间轴拖拽手柄。
- 淡入/淡出基于片段在时间轴上的实际输出时长；视频变速后按压缩后的时长计算。
- 剪映草稿导出写的是线性音量关键帧，曲线类型仍为 `Line`，不支持贝塞尔曲线。

## 验证

- `nle-editing.test.ts`：18 条通过，含 `nleFadeGain` 起点 0、半程 0.5、中段 1、尾段 0.5，以及“淡入+淡出超过片段时长”拒绝。
- `EpisodeNLEWorkbench.test.tsx`：34 条通过，含选中音乐片段输入 2s/3s 淡入淡出、应用并保存后检查 `edit.fadeIn/fadeOut`，以及拖动音频片段淡入/淡出手柄后保存得到 `fadeIn=12`、`fadeOut=12`，拖动视频片段的圆点后保存得到 `fadeIn=3`、`fadeOut=3`。
- 后端 `go test ./internal/service/episodeexport ./internal/service/media ./internal/service/model` 通过；合成时间线真实渲染出 0.2s 淡入/淡出，FFmpeg 输出可被 ffprobe 读取。
- `packages/jianyingdraft` 新增音量淡入淡出关键帧与超长拒绝测试，`go test ./packages/jianyingdraft/pkg/jianyingdraft` 通过。
- episode 域全量：29 个文件 / 186 条测试通过。
- `pnpm lint`、`pnpm format`、`pnpm build` 通过。

## 文件

- `apps/workspace/src/domains/episode/lib/sample.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/components/useNLEMediaGain.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEAudio.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEInspector.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/episode-nle.css`
- `services/server/internal/service/model/workspace.go`
- `services/server/internal/service/episodeexport/export.go`
- `services/server/internal/service/media/episode_render.go`
- `packages/jianyingdraft/pkg/jianyingdraft/content.go`
- `packages/jianyingdraft/pkg/jianyingdraft/fade_test.go`
- `docs/parity/GAP.md`
