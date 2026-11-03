# 优化提示词·优化要求（可选文本框）

## 2026-11-03 后续修正：保留主助手，增强专项补充

用户明确要求先与原助手对照、保留已有能力，镜头细化应放在优化面板的补充条目。本轮已撤回下节对 `VIDEO_PROMPT_OPTIMIZE` 的修改，恢复本轮开始前工作区的完整正文（不是 Git HEAD，未覆盖此前用户修改）。应用中生效的主助手与该基线一致，未更改其覆盖版本。

对比结果：焦段 24/35/50/85mm、3200K/5600K 色温、景别/机位、光影结果、受力、环境声原先均未删；上一版改写改变了台词润色授权、时长/字速规则并删除帧率举例，未经效果验证不能判定更优，故整份主助手恢复。新增的观看重点、按景别细化动作、风格与参考用途区分放进现有 `video-story-adaptive-shot`，不新增助手或输出字段。保留原来的电影感与环绕条目。

Plus 1.11.13 已通过运行中服务的 `/skills/import` 导入：更新 17 项、失败 0；导入前导出了原包，回读版本与分镜技能正文确认新规则和示例存在。格式契约、历史文档和素材未修改。主助手配置导入前后完全一致。补充条目独立更新，不把主助手当成第二套待切换助手。

以下上一阶段记录保留追溯，其中“统一视频助手”改写及其生效说明已由本节取代；Plus 内容细化与结构测试结论仍有效。尚无真实模型 A/B 或出片证据，不声称生成质量已被证明提升。

补充条目部署状态：源码已更新，尝试通过 `/packs/builtin/entries` 更新运行中的默认包返回 HTTP 403，未绕过只读保护、未新增重复条目。当前应用仍用原补充条目，需通过后续正常构建更新默认包；Plus 导入与主助手原版核验已成功，不受此限制影响。

## 2026-11-03：分镜首次成稿与统一视频助手的内容细化

Plus 1.11.13 在原字段中把动作过程与画面变化写具体，视频助手只补遗漏和消歧义，不把所有分镜再次扩长。改动是包内细腻度契约、分镜技能与同格式教学对照，以及通用 `VIDEO_PROMPT_OPTIMIZE` 和剧情适配专项；未修改格式契约、解析器、文档保存与任何持久化类型。

- Plus 取消固定动作重叠比例，统一“保留情绪并用可见表现承载”的口径；保留旧最小示例，加两条原格式细化对照。不是字数门禁，也不新增输出字段。
- 单一视频助手按项目风格处理真人、二维、三维；按真实输入区别身份参考、首尾帧和文生视频，不从“漫剧”名称猜画风。已有有效信息完整保留，原结构、未知字段、引用、数值与台词默认受保护；改词需要明确授权。
- 目标模型和当前包决定预算与参数规则，通用助手不再写死 Plus 的段长档位、字速和字幕长度。专项条目只表达剧情适配重点，不重复整套系统规则。
- 数据清单核对：持久化结构、解析失败路径、迁移、RawMessage、双状态同步、保存队列、运行时目录和异常处理八项均未触碰；未回写任何历史分镜或用户素材。

验证：Plus 全部 55 项测试、instructions 包 Go 测试、实际 1.11.13 ZIP 的 `TestImportBuiltPlusArchive` 通过；格式契约对本轮开始时的工作区快照逐字一致。新增回归用旧示例替换两条动作描述后运行连续性检查，并核对其余行完整不变。没有调用真实模型，这些结果不证明 LLM 总能守住结构或成片效果；本轮未新增确定性输出过滤器，避免重走历史“只替换动作”的限制。

生效方式：Plus 使用新 ZIP 导入；默认视频助手为 Go 嵌入资产，需要重新构建并启动后端或新版桌面应用。用户自定义助手覆盖不自动清除，应核对实际选中内容。研究来源见 `E:/AI/Skills/漫剧skill/研究结论-Plus分镜与视频提示词助手.md`；其中规则问题为改动前的分析，本节记录落地差异。

2026-10-30。批量生成设置弹窗的「优化提示词」区新增一个可选多行文本框，内容可为空。

## 语义

- 只作用于**优化这一步**：拼进优化模型请求，作为「额外要求」段，位于「优化 prompt：」（提示词库条目正文）与「用户的输入：」（被改写的该项 prompt）之间。
- 不改变「提示词」条目的必选要求：优化开启时仍必须选一条提示词库条目。
- 不进入最终生成提示词的结构：优化结果整体替换 prompt，补充提示词仍按原规则追加。

## 拼接结果

```
优化 prompt：
<提示词库条目正文>

额外要求：            ← 只有填了才出现
<优化要求>

用户的输入：
<该项 prompt>

请按“优化 prompt”的风格和质量要求改写“用户的输入”……
```

系统提示词同步加了一句：给出「额外要求」时必须一并满足，与「优化 prompt」冲突时以「额外要求」为准。

## 落点

| 层 | 位置 |
| --- | --- |
| 值 | `GenerationPromptOptimizationValue.instructions`（`generationSettingsValue.ts`），空串不落到值里 |
| 表单 | `GenerationSettingsForm` 优化提示词区 textarea，`controller.setPromptOptimizationInstructions` |
| 持久化 | `BatchGenerationStoredSettings.promptOptimizeInstructions`，「保存设置」与自动提交共用 |
| 请求 | `promptOptimization.instructions`（`api/types/generation.ts`、`dto.GenerationPromptOptimizationRequest`） |
| 服务端 | `NormalizeGenerationPromptOptimizationRequest` 去空格；`promptOptimizationUserPrompt` 拼接 |

`GenerationSettingsForm` 是共用组件，所以批量弹窗、文档生成、Agent 表单三处都会出现这个文本框；不需要各自新增开关。

## 未覆盖

- 生成预设（generation preset）payload 还没有这个字段：应用预设会保留当前文本框内容，而不是恢复预设里的值。需要时按「只增字段」补 `promptOptimization.instructions`。
- 单条创作台（`PromptOptimizeControl` 弹出面板）未加该输入，它仍只选提示词条目。

## 验证

- `go test ./internal/service/generation/`：新增 `generation_runtime_prompt_optimize_test.go` 覆盖有／无／空白三种拼接。
- `pnpm vitest run src/domains/generation`：`GenerationSettingsForm.test.tsx` 覆盖启用态可编辑、填写落到值、清空后字段消失。
- `pnpm lint` / `pnpm format` / `pnpm build` / `gofmt` 通过。

## 2026-10-30 追加：分镜段「优化并生成」被时长校验判「必须包含一个带时长的段标题」

现象：视频素材弹窗（`生成视频素材 · 镜01 4s｜檐雨·上弦`）点「优化并生成」立刻失败，历史里出现「生成失败 / 分镜必须包含一个带时长的段标题」卡片；同一分镜点普通「生成视频」不受影响。

### 根因（两条约定互相冲突，不是模型问题）

- 客户端约定：提示词只放 section 正文。`createSectionGenerationPrompt`（`section-generation-prompt.ts`）故意剥掉首行标题，理由是标题已经由弹窗标题和左侧资源栏展示。
- 服务端约定：分镜视频的 prompt 必须自带 `## 段/镜NN Ns｜…` 标题行（`packages/mcp/pkg/documents/storyboard_timing.go` 的 `storyboardSegmentHeader`），`validateGenerationStoryboardTiming` 要求标题数正好为 1。

普通提交之所以能过，是因为 `useGenerationSubmit` 在提示词未被编辑时把 `prompt` 置空，服务端在 `applyGenerationDocumentContext` 里用文档 section 原文回填（原文带标题）。而「优化并生成」在 `MediaGenerationWorkspace` 里无条件传 `prompt: ws.prompt` 作为 override，顶掉了这条回填，提交上去的是无标题正文，于是 `generation_runtime_prompt_optimize.go` 的 `validateGenerationStoryboardTiming` 在调用任何优化模型之前就返回 400。

### 修法（客户端止血 + 服务端收口）

| 层 | 改动 |
| --- | --- |
| 客户端 | `MediaGenerationWorkspace` 的 `handlePromptOptimizeAndSubmitSelect`：提示词与 `initialPrompt` 相同（未编辑）时不再传 `prompt` override，交给 `useGenerationSubmit` 的文档回填；编辑过才传。 |
| 服务端 | `dto.GenerationMessageRequest` 新增 `DocumentSectionHeading`（`json:"-"`，服务端填、客户端不可传）；`applyGenerationDocumentContext` 解析到 section 后写入该 section 的标题行原文；`storyboardSegmentTimingText` 在提示词自身没有段标题时把文档标题行补到校验文本前面。 |

要点：只有**标题**取自文档，`时长`、`镜头N（a–b秒）` 等其余字段仍读用户提交的正文，所以手改正文把 4 秒写成 6 秒照样被判「标题时长与正文时长不一致」；批次路径的 prompt 自带标题，`HasStoryboardSegment` 命中后不会重复补标题。

### 验证

- `go test ./services/server/internal/service/generation/`：新增 `TestApplyGenerationDocumentContextFillsSectionHeadingLine`；`generation_storyboard_timing_test.go` 补三例（文档标题补足、改过的正文仍被校验、自带标题不重复）。
- `pnpm -C apps/workspace exec vitest run src/domains/generation/components/MediaGenerationWorkspace.test.tsx`：两例断言改为「未编辑不带 override」，新增「编辑过仍带 override」。
- `gofmt` / `go vet` / `oxlint` / `oxfmt --check` / `tsc -b` 通过。
- 未调用任何优化或生成模型：失败发生在上游调用之前，本次修复同样不需要跑模型。

## 2026-10-31 追加：视频模板收口、分镜只回填动作、上一镜参考与原文/优化结果落库

这一轮把三个入口（单条创作台「优化提示词」、「优化并生成」、批量优化）统一到同一条服务端流水线，解决的不只是时长校验，还包括「优化结果把整段结构改掉」和「下一镜不知道上一镜优化成了什么」。

### 单一事实源

- **视频系统提示词只由服务端取**：`VIDEO_PROMPT_OPTIMIZE`（技能包·系统助手提示词，默认 `pkg/official/assets/instructions/VIDEO_PROMPT_OPTIMIZE.md`）。前端 `usePromptOptimize` 不再拉取视频模板，也不再发视频的 `system_instruction`；服务端在 `prepareTextPromptOptimization`（单条创作台）和 `promptOptimizationParamsForMedia`（优化并生成/批量）里统一注入。
- **分镜段在视频模板之后追加 `STORYBOARD_OPTIMIZE`**：它不再是出图模板的补丁，而是「只改写动作」的结构合约；正文见 `STORYBOARD_OPTIMIZE.md`，Go 兜底与官方资产逐字一致（`TestStoryboardOptimizationFallbackMatchesOfficialAsset`）。
- **客户端不再拼默认优化 prompt**：默认路径只发 `prompt: <当前正文>` 与 `promptOptimization: { referencePrompt, targetKind, referencePreviousShot, ... }`；服务端用 `promptOptimizationUserPrompt` 拼成「优化 prompt / 额外要求 / 上一段剧情参考 / 用户的输入」。只有画布文本改写（`WorkflowTextRewriteDialog`）仍由客户端自定义 `buildUserPrompt`，服务端不重复包装。

### 分镜回填（确定性合并，不信任模型保留结构）

- 优化模型只负责产出新的 `动作` 文本；服务端在文本任务完成时调用 `finalizeStoryboardOptimization`：
  - 全段输出 → 取 `动作` 行；
  - 纯散文 → 整段当作动作；
  - 没有动作 / 多条动作 / 只有字段 → **整段返回原文**，绝不删字段。
- `ReplaceStoryboardAction` 只替换唯一一行 `动作：…`，段标题、镜头行、`景别／视角／运镜／时长／台词／场景／空间锚点／在场角色／画外声音／空间起点／道具起点／衔接／空间终点／道具终点／画幅／光线／参考用途`、CRLF 和列表前缀全部逐字保留；数字、时间码、台词原话与画幅不可能被改。
- 因此最终提交的提示词只有一份，不会出现「原文 + 第二份优化段」导致 `时长` 重复或冲突。优化没有变化时前端提示「提示词没有变化」，不静默覆盖。

### 上一镜参考（默认开，面板可关）

- 上一镜 = 文档顺序中当前分镜段之前最近的一个分镜 H2；当前段 `衔接` 为 `起段` / `换场` / `时间跳跃` 时不带参考，`连续` / `切镜` / 缺省时带参考。
- 参考内容只读，由 `buildPreviousShotContext` 组成：上一镜标题、优化前原文、已保存的优化后提示词（没有则标「尚未保存优化结果」）；上限约 2000 字，避免无限膨胀。
- 服务端在拼接优化 prompt 时放在「用户的输入」之前，并明确「不得把上一镜的动作或台词写进本镜、不得改动本镜字段」；模型只用来对齐人物、道具、空间、光线和情绪。
- 面板新增「关联上一段剧情」复选框（默认勾选，仅视频分镜且已知段 ID 时显示）；切段时恢复默认勾选。关闭后请求仍可正常优化，只是不带上一镜。

### 原文与优化结果落库

- 新表 `generation_prompt_optimizations`（只增不改，无回填）：
  `id`（优化任务 ID）、`project_id`、`document_id`、`section_id`、`section_title`、`original_markdown`（AI 生成的完整 H2）、`optimized_markdown`（完整 H2）、`optimized_action`、`previous_section_id`、`origin`（`panel` / `optimize_and_generate` / `batch`）、`model`、`route_id`、`reference_id`、`reference_name`、`created_at`。
- 只在优化成功且 project/document/section 三者齐备时写入；`id` 冲突按「同一次任务只存一份」忽略。写库用 `context.WithoutCancel` + 5 秒超时，客户端断开不会丢这一对数据；写失败只记日志，不影响优化结果和生成。
- 下一镜读取时按 `created_at desc` 取该 section 最新一条；旧数据没有记录时回落到文档原文。`optimized_markdown` 总是带完整 H2，即使单条创作台编辑框里只有正文。

### 验证

- Go：`generation_storyboard_optimize_test.go` 覆盖按段取原文、上一镜已保存结果、关闭开关、换场跳过、首段跳过、只替换动作、字段缺失回退、落库内容；`generation_runtime_prompt_optimize_test.go` 覆盖带上一镜参考的拼接顺序；`generation_storyboard_timing_test.go` 覆盖视频模板 + 分镜附加约束；`generation_prompt_optimization_repo_test.go` 覆盖最新一条、同任务幂等、跨段/跨项目不命中。
- 前端：`usePromptOptimize.test.tsx` 覆盖默认路径只发原文与优化参数、视频不发系统提示词、视频不做流式预览、`documentContext` 与开关透传；`PromptOptimizeControl.test.tsx` 覆盖开关只在分镜视频出现、默认勾选与回调；`MediaGenerationWorkspace.test.tsx` 更新默认路径载荷断言，并保留「优化并生成」路径。
- 手工验收：重启后端 → 优化镜02 → 编辑框只换动作、所有字段与 `时长：4秒` 原样 → 生成不再报缺时长 → 优化镜03 的请求带上镜02 原文与优化结果 → 关开关/把镜03 改成换场后参考消失 → 查 `generation_prompt_optimizations` 有两条完整 H2。

## 2026-10-31 修正：助手规则不动，只追加「上一段剧情」上下文

上一节里「只改写动作」和「视频模板后追加 `STORYBOARD_OPTIMIZE`」的做法作废，按用户要求收回：

- **视频提示词优化助手（`VIDEO_PROMPT_OPTIMIZE`）的正文、规则不改**；分镜视频不再追加 `STORYBOARD_OPTIMIZE`，也不在服务端把结果强行合并成只替换 `动作` 一行。
- 优化触发时只多做一件事：把**上一镜原文 + 上一镜已保存的优化结果**作为附加上下文塞进 user prompt。上下文标题写明「这是上一个镜头的历史内容，先读懂人物、道具、空间、光线和情绪如何延续，再结合当前镜头的新素材优化」，不写死「只能改动作」「不得改字段」这类新规则。
- 助手返回什么就保存什么：`generation_prompt_optimizations` 同时存完整原文与完整优化结果，下一镜取该 section 最新一条；面板路径若输入是正文而助手返回完整 H2，只在展示时去掉首行标题，落库仍保存完整 H2。
- `STORYBOARD_OPTIMIZE.md` 恢复为「保留段标题、镜头编号、时长、台词与字段结构」的附加约束，但当前**不参与视频优化请求**，避免再次改助手的内置规则；它的设置页说明也改成「当前视频优化未追加」。

### 为什么上一版会 400

查失败任务 `generation-fc710c528e875d62` 的 `params_json` 可以确认：它带的是 `PROMPT_OPTIMIZE`（出图助手，含「数量与版面 / 身体视图不画头」），不是 `VIDEO_PROMPT_OPTIMIZE`；prompt 是客户端旧包装「优化 prompt：生成一段电影感视频镜头…」。出图助手按自己的规则把分镜段压成了一段连续自然语言，独立 `时长：4秒` 行自然消失，提交校验才报「分镜必须包含一个明确的时长字段」。所以根因不是「时长没选」，是**用错了助手**。现在视频优化统一取服务端 `VIDEO_PROMPT_OPTIMIZE`，它的「结构字段不能丢 / 时长字段 / 台词原文」规则原样生效，不再需要动作回填。

### 当前验证

- Go：`generation_storyboard_timing_test.go` 断言视频指令含 `结构字段不能丢`、`时长字段`，且不含出图硬约束与「只改写动作」；`generation_storyboard_optimize_test.go` 覆盖上一镜上下文拼接、开关/换场/首镜跳过、完整优化结果落库、空输出不落库；`generation_runtime_prompt_optimize_test.go` 覆盖上下文位置与标签。
- 前端：`usePromptOptimize.test.tsx`、`PromptOptimizeControl.test.tsx`、`MediaGenerationWorkspace.test.tsx` 保持通过；视频不做流式预览，只应用最终整段结果。
- 手工验收改为：优化镜02 → 助手按自己的规则输出完整分镜段，`时长：4秒` 仍在 → 优化镜03 的 user prompt 带镜02 原文与已保存结果 → 关开关/换场后参考消失 → `generation_prompt_optimizations` 存的是完整原文和完整优化段。

## 2026-10-31 追加：技能包可选，支持自定义参考与补充要求

优化弹层原来必须选一个技能包才能点「优化」。现在改成：

- **技能包可以不选**：再点一次已选中的技能包即取消；底部有「清除选择」。
- 选技能包时，输入框标题是「补充要求（可选）」，内容通过 `promptOptimization.instructions` 传给服务端，追加在「额外要求」段，技能包仍是风格基准。
- 不选技能包、只在输入框写内容时，这段文字变成 `referencePrompt`，名称 `自定义参考`，不传 `referenceId`，服务端直接把它当「优化 prompt」的风格参考。
- 两者都不提供时「优化 / 优化并生成」禁用；没有文本模型时仍走原来的「追加参考内容」降级路径。
- 入口代码：`PromptOptimizeControl` 负责选择/输入与合成 `PromptInsertItem`，`MediaGenerationWorkspace` 的两个 handler 负责把 `instructions` 带到单条优化或「优化并生成」；`usePromptOptimize` 只多传一个 `instructions` 字段，后端 DTO 早已有 `instructions`。
- 测试：`PromptOptimizeControl.test.tsx` 覆盖无选择自定义参考、选中+补充要求、再次点击取消；`usePromptOptimize.test.tsx` 覆盖 `instructions` 透传；`MediaGenerationWorkspace.test.tsx` 覆盖两条真实请求载荷。

## 2026-10-31 追加：视频分镜优化的格式保护

- 视频单条面板允许不选参考；视频助手默认正文直接取官方指令资产，专项提示词新增「剧情适配·镜头氛围与发声」。
- 上一镜的原文与已保存优化结果不再按 2000 字截断。连续性仍由模型判断，并不能由字段格式校验证明。
- 分镜视频文本结果在保存和应用之前核对原始行结构；只允许修改已有的动作、演法、情绪、描述字段，其他字段与非字段行必须保持原样。失败时返回错误，原文不变；批量分镜视频优化失败时，该项不继续生成。
- 此阶段尚未实现独立视频描述编辑区、编辑稿持久化与版本校验、结构化模型输出和批次上镜依赖调度；旧优化历史的保存失败仍只记录日志，不能视为完成双区方案。

## 2026-10-31 追加：恢复视频助手细则

此前压缩默认助手正文时误删了原有的镜头、光影、动作与声音细节。已按用户提供的原文恢复细则，包括情绪触发、发声与声场、环境声和动作声；仅调整与已确认的原台词、模板结构及连续性约束冲突的部分。已有自定义系统提示词版本保持原样；用户自定义版本仍优先于默认正文。

## 2026-10-31 追加：台词和声音允许优化

用户进一步明确允许根据视频生成需要调整台词语义、措辞、音色和发音特色，上节关于保留台词原话的限制不再适用。视频助手、剧情适配提示词及分镜字段校验已同步调整；模板字段与顺序、时长和既定空间设定仍受保护。视频单条与批量设置均可不选择提示词参考；上一镜快照读取或保存失败时，停止应用优化结果并返回错误。

## 2026-10-31 追加：输出额度与分镜结构

- DSH 同步的 lk888 `deepseek-v4.1-flash` 曾在默认 4096 输出 token 中耗尽额度；该模型配置改为 8192，不修改其他模型的配置，也不默认关闭推理。中转仍可能因额度或模型限制返回 `length`，半截内容不会覆盖用户提示词。
- 分镜视频优化统一要求模型按原文行号返回 JSON 字段修改与冲突信息；服务端只把允许修改的字段写回原文，校验字段名、时长、未知字段与原有格式。无效 JSON、额外内容或非法修改显式报错，不保存或覆盖原数据。
- 自定义 Chat 供应商的用量解析补充 `completion_tokens_details.reasoning_tokens`；截断后继续读取供应商的末尾用量，再将任务标为失败并保存已收到的用量和部分文本。供应商未返回用量时，无法推断实际 token 数。
- 独立视频描述编辑区、编辑稿持久化与批次上镜依赖调度仍未完成，本次结构化协议不会创建额外区块。

## 2026-10-31 追加：允许已有字段多行展开

原来的「模板行数必须相同」是错误理解，现已移除。模型按原始行号返回字段内容，服务端将其写回原字段；内容允许包含换行，并可细化已有光线、机位等字段。程序保留原字段、顺序、时长和未知字段，不接受在字段内容中伪造已有字段。镜头与光线是否违背既定事实仍需要模型结合上下文判断，结构校验本身不能证明语义连续。

## 2026-10-31 追加：当前对象的优化历史

- 复用已有 `generation_prompt_optimizations` 记录，按项目、文档、段落及媒体类型查询；没有文档对象的生成工作台按来源会话和媒体类型查询。新增字段仅用于关联新记录，旧分镜视频记录仍可读取。
- 当前对象的生成输入区提供历史入口，按时间查看优化结果并直接应用；当前输入有改动或原文已变化时先确认。应用只更新输入区，不更改文档、素材或历史记录。
- 新记录还保存提交优化时的实际输入，与优化结果成对展示；旧记录没有该字段时显示原文档快照，不推断手工修改过的输入。
- 角色、道具、场景等对象从此版本开始记录优化结果。先前若只存有文本生成日志而没有对象身份，不自动猜测关联。
- 上一镜当前仍取最近的分镜视频优化快照，尚未与用户选定的视频绑定。选中生成视频的 `sourceTaskId` 可追溯生成任务及实际提示词；外部导入视频或来源不可追溯时应回到分镜原文，不推断视频内容。上述绑定方案尚未实现。

### 入口与排查

- 项目总览的「图片和音频」→「角色」→目标角色卡片的「生成图片」→生成弹窗中提示词输入区底部的「历史」，打开该角色的提示词优化历史。此按钮不同于弹窗顶部用于查看生成素材的「生成历史」。打开角色册正文并不会直接打开这个历史弹窗。
- 项目总览的「道具」「场景」「分镜」使用相同路径进入各对象的图片生成面板；视频从项目总览「视频生成」中选择分镜文档，再点对应镜头的「生成视频」。这些入口共用 `MediaGenerationWorkspace` 和 `PromptOptimizationHistory`，历史按当前项目、文档、段落和媒体类型定位；普通生成工作台以生成会话和媒体类型定位。没有有效定位信息时历史按钮不显示。
- 历史弹窗显示「暂无优化记录」表示当前对象及媒体类型没有可关联的记录，并非不能打开。角色、道具、场景等旧的文本生成日志如果没有对象身份，无法自动归属；用户之后成功优化的记录才会按对象保存。读取错误会显示重试，不把错误当空历史。
- 当前实屏核验：在「慢了十年的表-重写版」选择角色「沈砚」可打开面板，历史为空；在第一集分镜的镜01视频面板可读到一条旧优化记录。查看历史不会调用模型，应用只替换当前输入框，已有修改时需要确认。此核验未提交生成或应用记录。

### 2026-10-31：资源列表与生成面板界面

资源列表调整了预览空态、卡片内容和图片/音频操作图标；生成面板区分生成结果和提示词区域。`DocumentSectionGenerator` 使用容器高度约束，长提示词在编辑区内滚动，底部历史和生成操作保持在弹窗内；不改变素材选择、历史或保存数据。真实项目以桌面深浅色及 390px 宽度检查过角色列表、生成面板和历史入口。
