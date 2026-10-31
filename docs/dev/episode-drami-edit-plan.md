# Drami 本地剪辑方案

日期：2026-10-28

## 定位

官方 0.1.17 的 Drami 工作台是静态提案演示：`generatePlan`、逐项预览/应用和撤销都在前端完成，没有真实 agent 调用。本工作台先按同样交互补本地规则版，2026-10-28 续作再叠加单轮文本模型的筛选/排序；真实 agent 仍是后续缺口。

## 方案生成

`apps/workspace/src/domains/episode/lib/nle-edit-plan.ts` 的 `suggestNLEEditPlan(episode, prompt, options)` 根据本地关键字和当前时间线生成稳定 id 的提案，覆盖所有字幕轨；`options.maxShotSeconds` 控制长镜头节奏（默认 4 秒，范围 1–10 秒）。prompt 会收集所有命中的意图而不是只取第一个，例如“统一字幕样式并删除空字幕”会同时生成两个提案：

- `统一字幕样式`：把字号、颜色、描边等样式统一到当前字幕样式；
- `删除空字幕`：移除内容为空的字幕片段；
- `压缩字幕停顿`：缩短相邻字幕之间的空隙；
- `统一音频淡入淡出`：给旁白/音乐轨片段统一设置 0.12 秒淡入淡出，短片段按半时长封顶，减少首尾爆音；
- `旁白自动闪避`：把与旁白时间重叠、当前音量高于 35% 的音乐片段降到 35%，不抬高已经更低的音量，不改时间线；
- `压缩长镜头`：按 Drami 面板选择的 2/3/4/5 秒节奏（默认 4 秒）把超过阈值的视频镜头右裁到阈值，保留镜头起点，并让同视频轨后续片段前移；只改时间线，不新增字段。

只生成提案，不直接改 episode；同一输入得到稳定 id，便于 UI 逐项应用和取消。

## 自然语言方案（模型筛选/排序）

2026-10-28 续作在本地规则之上补了单轮文本模型能力，边界仍是“模型只做方案筛选和排序”，不生成新方案、不改时间线参数。

- `lib/nle-edit-plan-assistant.ts` 是纯函数入口：
  - `buildNLEEditPlanPrompt`：把用户指令、时间线摘要（时长、视频/字幕/旁白/音乐数量）和本地候选（id、标签、描述、时间范围）拼成提示词；候选 id 是唯一白名单。
  - `parseNLEEditPlanResponse`：严格解析 `{summary, proposals:[{id, reason}]}`，拒绝非法 JSON、缺失整体说明、空列表、未知 id 和重复 id；说明与理由做长度截断。
  - `applyNLEEditPlanModelSelection`：按模型顺序映射回本地提案，只附加 `reason`，不构造候选之外的动作。
- 工作台生成流程：先同步显示本地规则方案；有非空指令时再请求 `/generation/text/complete`。成功后显示“模型筛选”、整体说明和逐项理由；请求失败、超时、非法 JSON 或未知 id 时保留本地方案，并提示“模型未返回可用方案，已保留本地规则方案”。
- 模型请求使用 `AbortController`；重新生成、组件卸载或用户已修改时间线时丢弃过期结果，不覆盖当前编辑。模型结果只存在组件内存，不写入 episode，也不新增持久化字段。
- 文本补全传输层统一到 `api/text-completion.ts`，字幕翻译复用同一个非持久化入口。

## 工作台交互

- “Drami 剪辑助手”面板显示已读取分镜数、输入框、镜头节奏选择和“生成剪辑方案”；
- 提案卡支持“预览”“应用”“全部应用”；
- 已应用项显示“取消应用”，通过应用前快照恢复；
- 所有应用/取消应用走工作台统一 `change()`，进入撤销/重做栈。
- 音频提案复用片段的 `edit.fadeIn/fadeOut` 和 `edit.volume`，不新增持久化字段；与检查器、时间轴淡入淡出手柄、音量字段和 FFmpeg 导出共用同一套数据。
- “旁白自动闪避”只按时间重叠做静态音量降低，不做逐段跟随旁白的动态包络。
- “压缩长镜头”使用所选固定阈值和右裁，不理解画面内容，也不会自动保留动作/对白重点；应用前应预览。

## 限制

- 当前覆盖字幕方案、音频淡入淡出、旁白自动闪避和按所选节奏压缩长镜头，没有镜头选择和画面节奏的真实 AI 规划；
- 模型看到的只有时间线统计和本地候选描述，不读取视频画面或声音内容，不能生成候选之外的新方案；
- 仍是单轮文本补全，不是 agent 会话；模型不可用时回退本地规则版；
- 取消应用依赖内存快照；应用之后如果又有其它编辑，会拒绝回滚并提示使用全局撤销，避免覆盖后续修改；
- 官方 0.1.17 自身也只是静态提案演示，真实 agent 需要单独接会话。

## 验证

- `nle-edit-plan.test.ts`：10 条通过，覆盖本地方案生成、音频淡入淡出、旁白闪避、长镜头默认/2 秒阈值、稳定 id 和应用结果。
- `nle-edit-plan-assistant.test.ts`：6 条通过，覆盖提示词候选白名单、严格 JSON、未知/重复 id、说明截断和模型顺序映射。
- `EpisodeNLEWorkbench.test.tsx`：36 条通过，新增“模型筛选并排序本地提案”和“模型不可用时保留本地方案”两例。
- episode 域全量：30 个文件 / 194 条测试通过。
- `pnpm lint`、`pnpm format`、`pnpm build` 通过。
- 剪映 Go 测试通过（本次未改 Go 代码）。

## 文件

- `apps/workspace/src/domains/episode/lib/nle-edit-plan.ts`
- `apps/workspace/src/domains/episode/lib/nle-edit-plan.test.ts`
- `apps/workspace/src/domains/episode/lib/nle-edit-plan-assistant.ts`
- `apps/workspace/src/domains/episode/lib/nle-edit-plan-assistant.test.ts`
- `apps/workspace/src/domains/episode/lib/model-json.ts`
- `apps/workspace/src/domains/episode/api/text-completion.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `docs/parity/GAP.md`
