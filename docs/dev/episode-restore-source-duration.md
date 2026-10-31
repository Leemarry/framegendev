# 恢复片段原始时长

日期：2026-10-28

## 背景

用户场景：一个 10s 视频在时间轴上被拖边裁成几秒，或者调整过速度后，想快速回到素材完整长度。此前只能手动把时长、素材起点和速度逐项改回，或依赖顶部撤销；保存后继续编辑就无法用撤销可靠恢复。

## 交互

- 选中视频/音频片段后，检查器底部显示“恢复原始时长”按钮。
- 按钮直接执行一次编辑，不需要再点“应用参数”：
  - `sourceIn = 0`
  - `speed = 1`
  - `end = 片段当前 start + 素材原始时长`
- 片段在时间轴上的 `start` 保持不变；视频轨后续片段按 `replaceNLEClip` 的既有规则 ripple 顺延。
- 其他编辑字段（音量、淡入淡出、画面位置/缩放/旋转/不透明度）保留，不重置。
- 恢复动作进入撤销栈，可继续用顶部撤销或 `Ctrl/Cmd+Z` 回退。

## 数据来源

- 视频优先使用 `MediaAsset.durationSeconds`（素材库元数据）。
- 音频同时支持 `audioDurations` 的浏览器原生 metadata 兜底。
- 素材原始时长未知时按钮禁用，`title` 提示“素材原始时长未知，无法恢复”，不猜测时长。

## 纯函数

`nle-editing.ts` 新增 `restoreNLEClipSource(episode, id, sourceDuration)`：

- 校验素材时长必须为有限正数；
- 保留片段原 `start` 和其他 `edit` 字段；
- 只重置 `sourceIn=0`、`speed=1`、`end=start+sourceDuration`；
- 复用 `replaceNLEClip` 做帧对齐、视频轨 ripple 和 `duration` 重算。

示例：10s 素材被裁成 `start=0,end=4`、`sourceIn=2`、`speed=2` 后恢复，得到 `start=0,end=10`，下一条片段从 10s 开始。

## 限制

- “恢复”指整段素材，不区分片段是否由分割产生；对分割片段也会恢复为完整素材，而不是只恢复分割段。
- 需要素材原始时长元数据；无元数据时不会用当前裁剪长度冒充原始长度。
- 不提供反向/倒放，也不改变素材文件本身。

## 验证

- `nle-editing.test.ts`：16 条通过；新增恢复函数用例，验证 `sourceIn/speed` 重置、其他 edit 字段保留和后续视频片段 ripple。
- `EpisodeNLEWorkbench.test.tsx`：31 条通过；新增 10s 素材裁成 4s、2 倍速后点击“恢复原始时长”并保存的集成用例。
- episode 域全量：28 个文件 / 175 条测试通过。
- `pnpm lint`、`pnpm format`、`pnpm build`、`pnpm exec tsc -b` 通过。

## 文件

- `apps/workspace/src/domains/episode/lib/nle-editing.ts`
- `apps/workspace/src/domains/episode/lib/nle-editing.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
