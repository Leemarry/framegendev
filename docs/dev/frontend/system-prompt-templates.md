# 系统助手提示词：可编辑 + 版本回滚

2026-10-30 建，2026-10-31 补完。用户在「技能包」页要求新增第三个 tab「系统助手提示词」：把散落在代码里的系统提示词集中到一个可编辑、可保存版本、可回滚的地方，默认值必须随时可切回。

## 为什么要做

系统提示词原先以字符串常量写在前端 4 处、Go 若干处，页面上看不到也改不了。用户明确要求：编辑要像文本编辑器那样**记得以前改过什么**，改坏了能回滚；版本不由「每次敲键」自动产生，而是**点一次保存才是一份**。

## 版本模型（精简 git）

- **保存即一份，保存即应用**：`POST /prompt-templates/:id/versions` 创建快照并立即生效。
- **同一时刻只有一条应用**：生效内容只存在 `instruction_templates.content` 一处，`applied_version_id` 只是指针，避免「应用版本」与「实际内容」两份事实。
- **回滚 = 应用旧版本**：`POST /prompt-templates/:id/versions/:versionId/apply`。
- **删除版本只删历史**：`DELETE /prompt-templates/:id/versions/:versionId` 删除记录并清空指针，当前内容保持不变，不静默回退。
- **官方默认永远可回**：`POST /prompt-templates/:id/reset` 回到内置默认，历史版本保留，用户可再切回自建版本。
- **每类最多建议 5 条**：`versionLimit = 5` 由服务端下发，超出只在前端提示「建议先删除不再需要的版本」，**不拦截保存**（用户明确说这是提醒不是死要求）。

## 数据与接口

| 层 | 位置 / 形状 |
|---|---|
| 表 | `instruction_template_versions`（`id`、`template_id`、`label`、`content`、`created_at`），`instruction_templates` 新增 `applied_version_id` |
| 仓储 | `repository/instruction_template_version_repo.go`（List 时间倒序、ListAll、Create、Delete）+ `instruction_template_repo.go` 的 `ClearAppliedVersionID` |
| 服务 | `service/prompttemplates`：`Save`（手改，脱离版本）、`SaveVersion`、`Versions`、`ApplyVersion`、`DeleteVersion`、`Reset`、`AssistantTemplates` |
| 路由 | `GET/POST /api/v1/prompt-templates/:id/versions`、`POST .../:versionId/apply`、`DELETE .../:versionId`；列表响应带 `versionLimit`，不按分类过滤（分类在前端筛） |
| 前端 | `settings/api/prompt-templates.ts`（类型 + 列表/保存/重置/版本四类调用）、`settings/components/debug/SystemPromptTemplatesPanel.tsx`（按 `category` 复用同一份选择、预览、版本列表、应用/删除/恢复默认/保存弹窗）、`PromptPacksPanel.tsx` 第三、四个 tab |

## 已接入的提示词

内置默认值仍在代码里，服务端「官方默认」与之一致；用户保存版本后由运行时统一取服务端内容。

| ID | 用途 | 默认值来源 | 运行时取值 |
|---|---|---|---|
| `PROMPT_OPTIMIZE` | 提示词优化助手（出图与通用） | `pkg/official/assets/instructions/PROMPT_OPTIMIZE.md` | Go `generation_runtime_prompt_optimize.go`；前端 `usePromptOptimize.ts` |
| `VIDEO_PROMPT_OPTIMIZE` | 视频提示词优化助手 | `pkg/official/assets/instructions/VIDEO_PROMPT_OPTIMIZE.md` | Go 同上（`kind=video` 且不是分镜段）；前端 `usePromptOptimize.ts` 的 `promptKind="video"` |
| `DIRECTOR_PLANNER` | 导演台分镜规划 | `pkg/official/assets/instructions/DIRECTOR_PLANNER.md` | Go `directorstage/service.go` |
| `TEXT_REWRITE` | 画布文本改写 | `pkg/official/assets/instructions/TEXT_REWRITE.md` | 前端 `WorkflowTextRewriteDialog.tsx` |
| `CAPTION_TRANSLATION` | 字幕翻译 | `pkg/official/assets/instructions/CAPTION_TRANSLATION.md` | 前端 `episode/lib/caption-translation.ts` |
| `NLE_EDIT_ASSISTANT` | 剪辑方案筛选 | `pkg/official/assets/instructions/NLE_EDIT_ASSISTANT.md` | 前端 `episode/lib/nle-edit-plan-assistant.ts` |
| `STORYBOARD_OPTIMIZE` | 分镜优化附加约束 | `pkg/official/assets/instructions/STORYBOARD_OPTIMIZE.md` | Go `generation_runtime_prompt_optimize.go` 的 `promptOptimizationParamsForMedia` |
| `STORYBOARD_CONTINUITY_FIX` | 分镜连续性修缮助手 | `pkg/official/assets/instructions/STORYBOARD_CONTINUITY_FIX.md` | 预留：后续分镜连续性修缮任务调用；当前无独立前端按钮 |
| `TEXT_UTILITY` | 文本执行器工具约束 | `pkg/official/assets/instructions/TEXT_UTILITY.md` | Go `textcompletion` 的 Codex 与 DSH 后端 |
| `AGENT_FINAL_MESSAGE` | 智能体收尾提示 | `pkg/official/assets/instructions/AGENT_FINAL_MESSAGE.md` | Go `acp/acp_runner_run.go` 的 `buildACPFinalMessagePrompt` |
| `AGENT_PERSONA` | 智能体身份短句 | `pkg/official/assets/instructions/AGENT_PERSONA.md` | Go `agent/guidelines.go` 的 `DefaultAgentPersona()`，供文档 MCP 的 `RolePersona` |
| `SESSION_TITLE` | 历史会话标题提示 | `pkg/official/assets/instructions/SESSION_TITLE.md` | Go `agent/agent_session_titles.go` 的 `AgentSessionTitlePrompt` |
| `SYSTEM_PROMPT_DOCTOR` | 系统提示词修缮助手 | `pkg/official/assets/instructions/SYSTEM_PROMPT_DOCTOR.md` | 预留：后续系统提示词修缮任务调用；当前无独立前端按钮 |
| `STYLE_REVERSE` | 风格反推助手（多图提取共同画风） | `pkg/official/assets/instructions/STYLE_REVERSE.md` | 前端 `domains/style-reverse/components/StyleReverseWorkspace.tsx`；入口是创作首页「工具」区的「风格反推」卡片，页面 `/style-reverse` |

资源根目录是 `packages/instructions/pkg/official/assets/instructions/`，`id` 由 frontmatter 的 `slug` 决定，文件名只是习惯保持一致。共 17 条指令资产，其中 3 条 `category: agent`（`AGENTS`/`TOOLS`/`DOCUMENT_RULES`），14 条 `category: assistant` 出现在本 tab。

- 这 14 条助理提示词都标 `category: assistant`、`editable: true`、`injectable: false`：可在「系统助手提示词」tab 编辑，但**不会**混进智能体的固定指令。
- 3 条 `category: agent` 的指令走同一个面板的另一个 tab「智能体指令」（见下文「智能体指令迁移」），其中 `DOCUMENT_RULES` 标 `editable: false`，只在列表里可见不可改。
- 分镜场景的优化提示词由 `PROMPT_OPTIMIZE` 与 `STORYBOARD_OPTIMIZE` 两段拼成：Go 侧去掉「Markdown、」再追加 `STORYBOARD_OPTIMIZE` 的内容，因此改哪一段都只影响对应部分。
- `TEXT_UTILITY` 同时服务 Codex 与 DeepSeek Harness 两个文本执行器；因为提示词优化、字幕翻译、文本改写都经这一层，改它要留意影响面。
- `AGENT_FINAL_MESSAGE` 只在智能体一轮结束却没发出可展示回复时才追加，不参与常规对话。
- `AGENT_PERSONA` 与 `SESSION_TITLE` 原本写死在 `AGENTS.md` 的「内部模板（代码读取）」小节，靠 `official.MustInstructionSection` 读取。现在迁成独立资产，该小节只留指向新 `slug` 的索引（注入前仍会被整段移除），因此这两条现在可编辑，且改它们不会波及智能体主提示词。
- 前端统一解析在 `domains/settings/lib/system-prompt-templates.ts`：`useSystemPromptText(id, fallback)` + `resolveSystemPromptText`，未加载或内容为空时回落到代码内默认值，保证未改动时行为不变。
- 后端统一解析在 `service/prompttemplates/active.go` 的 `ResolveContent(ctx, id, fallback)`，由 `prompt.SetPromptTemplateStore` 注入的那个 store 提供。

## 「用在哪里」说明（2026-10-31）

- 问题：面板里只有名字和内容，用户不知道这条提示词到底作用在哪个页面、点哪个按钮才会用到它。
- 做法：右侧详情在内容上方加一张 `SystemPromptUsageCard`，写清三件事——**入口**（哪一页）、**触发**（点哪个按钮 / 在哪个框里输入）、**改完**（能看出什么差别，放弹窗里）。后台自动生效的条目额外标「后台自动生效」徽章，避免用户白找入口。
- 想要画面时点「看示意图」→ 弹窗里给一张纯 CSS 画的界面示意图：灰色骨架代表那个页面，高亮描边 + 会呼吸的圆点标出这条提示词出现的位置，下方一行标注说明。**不跳转路由、不加载截图资源**，换主题也不会糊；`animate-ping` 带 `motion-reduce` 兜底。
- 文案与版式集中在 `settings/lib/system-prompt-usage.ts`：`summary` / `scene` / `trigger` / `effect` / `layout`（`composer`·`dialog`·`editor`·`chat`·`timeline`）/ `callout` / `automatic`。15 条官方提示词全部登记，未登记的 ID 回落到一段保守文案（`systemPromptUsageFor`），不会渲染空白。
- 单一事实源：`system-prompt-usage.test.ts` 用 `registeredSystemPromptUsageIds` 与官方资产清单逐条对齐，新增提示词忘了写说明会直接测试失败。

## 视频独立的优化提示词（2026-10-31）

视频生成不再复用通用的「提示词优化助手」，避免把出图的写法（多视图、白底、九宫格、静态排版）带进视频。

- **分流规则**：Go 在 `promptOptimizationParamsForMedia` 里按 `payload.Kind == "video"` 换用 `VIDEO_PROMPT_OPTIMIZE`；分镜段（`resourceType=storyboard` 或正文含分镜段）仍走 `PROMPT_OPTIMIZE` + `STORYBOARD_OPTIMIZE` 后缀，因为它要逐字保住段标题、时长和台词。前端 `usePromptOptimize` 加 `promptKind`，`MediaGenerationWorkspace` 传当前 `kind`。
- **内容与技能包对齐**：场景层次取自 `scene-image`（同一空间的陈设与光线锚点），镜头与禁用运镜取自 `storyboard-writer`（固定机位、轻微推近、不做环绕与手持跟拍），语言与数值口径取自 `image-prompt-standard`（具体名词优先于评价性形容词）。另参考 `docs/skill-research` 里的方法：站位写“位置＋依托物＋朝向＋姿态”并锁 180° 轴线、光位要连画面结果一起写、声音分层与留白、动作可生成性四类高风险写法。
- **分工（2026-10-31 定稿）**：规范前移到 Plus 技能包，这条提示词只做**镜头级润色与取舍**——顺句、补缺失的可观测细节、删空泛与重复表达、按同一套数字对齐口径；不换主体、不改剧情、不重新设计镜头。因此它不再承担「把出图味儿改掉」「把长台词压回来」这类纠偏：`drama-storyboard-shot` 的「交付口径」和 `drama-voice-director` 的台词长度在写作阶段就已经卡住。
- **两边口径是同一套数字**：时长整数档位（4／5／8／10／12 秒）、台词每秒 3 个字（字数 ≤ 时长×3）、单行字幕 8–11 字、9:16 竖屏。模板里只复述这组数字，不另立一套；`TestVideoOptimizationUsesVideoOnlyInstruction` 会断言它们出现在视频模板里。
- **同口径已前移到 Plus 技能包（现 1.10.6）**：`drama-storyboard-shot` 新增「交付口径」（动作可生成性四类改写、光位＋画面结果、环境声层次、台词语速），`drama-voice-director` 写明台词每秒 3 字上限与单行字幕 8–11 字。
- **硬要求**：
  - **结构字段不能丢**：原文是分镜段时，段标题、镜头编号、时长字段、台词原文与「字段：值」的行结构都要保留；可以润色文字，不能删掉、合并或改写形式，**时长数字原样保留**（后续生成按它取秒数）。这条与 `STORYBOARD_OPTIMIZE` 的目标一致，区别是这里改写的是整段提示词、不是逐字复写。
  - **密度：宁细不略**。不设固定字数，但原文短不等于输出短——原文只有一句时，按要素表把场景、光、机位、动作落点与声音补齐，写成一段能直接提交的完整描述；删的是重复句和空泛评价词，不是删要素。2026-10-31 曾把要素清单压短，模型输出随之变短，已恢复密度要求。
  - 八项覆盖（按顺序写成一段连续文字）：起点 / 场景与光 / 分镜 / 站位与位移 / 动作 / 声音 / 台词 / 负面约束。
  - **声音：情绪照原文保留，并写清它怎么发生。**不能成规则式替换——写“不写情绪标签、生气一律改成压着嗓子”，模型会把剧本里的“生气”抹掉。正确写法是保留情绪词，再补触发点、发声方式（气声、压着嗓子、句子变短、尾音上扬）、音量与气场；同一种情绪在不同场景可以压着嗓子，也可以抬高音量、安静到发冷，跟着人物关系走，不套固定配方。环境声压在人声之下，不写背景音乐。`TestVideoOptimizationUsesVideoOnlyInstruction` 断言模板含「情绪要保留」且不含「不写情绪标签」。
  - **站位连续性**：人物方位、朝向、与桌门窗的距离，画面左右保持一致、位移不瞬移；输入带上一镜描述时先对齐再写。
  - **只写生成得出来的动作**：精确拦截、不可见内部状态、否定式动作、三步以上双手编排要改写成常见动作组合，或拆镜、换成停留、交给声音。
  - 用可观测数值表达（时长秒、24/30fps、24–85mm 焦段、3200K/5600K 色温、光位角度、9:16、慢动作倍率），空泛评价词换成具体描述；不堆 8K／HDR10+／120fps；输出只有镜头正文，不带解释与 Markdown。
- **不含出图内容**：这条只服务视频，出图的多视图／白底／九宫格规则整段不进本模板，`TestVideoOptimizationUsesVideoOnlyInstruction` 会断言它不漏进这些词。
- **兜底一致性**：Go 的 `videoPromptOptimizationSystemInstructionText` 与官方资产逐字一致，`TestVideoOptimizationFallbackMatchesOfficialAsset` 守着这一点；前端只留一段精简兜底（模板未加载时使用），正式内容一律以服务端模板为准，避免手抄两份正文。

## 页面结构

- tab 条保持原有形态：「技能 / 提示词库 / 系统助手提示词 / 智能体指令」四个标签在顶部左侧一组，宽度随文字（`max-w-full`，自然宽度），**不做等宽铺满**——等宽会把几个入口拉得很远，读起来更费力。
- 技能与提示词库两个页签的分组筛选 chip（如「全部 / 出图规范 / 写作…」）统一放在内容区顶部一行，横向排列、`flex-wrap` 自动换行，不再压在左栏列表上方窄条里；两个提示词页签没有分组概念，不显示 chip。
- 提示词面板内容区：**左侧列表 + 右侧详情**（与「提示词库」一致，左栏同为 `15rem`），不再用下拉菜单选提示词。左列列出该类全部提示词并标「已覆盖 / 官方默认」；右列显示说明、当前生效内容、版本历史和应用/删除按钮，顶部右侧是「恢复默认」「保存为新版本」。

## 智能体指令迁移（2026-10-31）

- 原来「设置 → 智能体指令」是一个独立菜单项，进去只有 `AGENTS.md` 下拉框 + 「已覆盖」列表，交互与本页不一致。现在整套并进「技能包」：`SystemPromptTemplatesPanel` 接受 `category?: "agent" | "assistant"`，同一份列表/版本/回滚代码按分类过滤，`PromptPacksPanel` 的第四个 tab 传 `category="agent"`。
- 导航上「技能包」成为唯一入口：`pages/Debug.tsx` 的 `debugTabs` 只剩 `prompt-packs` 一项，`ProjectNavigatorPanels.tsx` 的「生成配置」组只剩「Codex 技能」，旧路由 `prompt-templates`/`instructions`/`prompts`/`skills`/`prompt-library` 由 `Settings.tsx` 的 `normalizeSettingsTab` 统一归一到 `prompt-packs`。
- 原来的 `InstructionTemplatesPanel.tsx` 与 `PromptTemplateEditorPanel.tsx`（含两个测试文件）已删除，避免两套编辑器并存。
- 分类过滤集中在 `settings/lib/system-prompt-templates.ts` 的 `filterPromptTemplatesByCategory`：按 `category` 过滤（缺省按 `agent` 处理，兼容旧数据），并排除 `editable === false` 的条目，因此 `DOCUMENT_RULES` 只读、不出现可保存入口。

## 验证

- Go：`prompttemplates` 版本流测试（保存即应用、回滚、删除保留内容、reset 保留历史、上限常量）；新增 `textcompletion`/`acp`/`agent` 的模板解析测试（覆盖时取覆盖内容、无 store 时回落内置）；`prompt`/`acp`/`textcompletion`/`generation`/`agent`/`directorstage`/`app`/`handlers`/`repository` 全绿（`go test ./internal/...` 无失败，`gofmt -l` 与 `go vet` 干净）；重新生成 swagger 后 `TestDevelopmentDocsRoutes` 通过。
- `packages/instructions`：`go test ./...` 全绿，含 14 条资产的 ID 顺序断言与 assistant/agent 分类断言。
- 前端：`SystemPromptTemplatesPanel.test.tsx`（assistant/agent 两个分类的列表过滤、切换提示词读取对应版本、保存应用、应用旧版本、删除需确认、恢复默认、5 条提醒不拦截）、`PromptPacksPanel.test.tsx`（四个 tab 顺序与切换）、`system-prompt-templates.test.ts`（回落规则）；settings 相关 42 个测试文件 / 272 项通过，`pnpm lint`/`pnpm build` 通过。
- 端到端：起临时服务后逐条 POST 新模板的 versions/apply/reset，内容读写与恢复默认均符合预期，列表返回 14 条指令（3 条 agent + 11 条 assistant）。
- 2026-10-31 收口：`pnpm exec vitest run` 全绿（423 文件 / 3082 用例）、`pnpm lint`、`pnpm format`、`pnpm build` 均通过；Go 侧 `gofmt -l`、`go vet`、`go build ./...`、`go test ./internal/...` 全绿。此前遗留的两项失败（`ProjectOverview.test.tsx` 批量出图载荷断言、`Settings.test.tsx` 的 `codex-access-section`）已分别按当前真实载荷补全断言、按「模型接入」页依赖当前 Agent 后端的行为补 fallback，均已修复。

## 后续候选（尚未接入）

- 目前前端与 Go 侧能找到的系统提示词已全部登记到本 tab（10 条 assistant + 3 条 agent 指令）。剩下的是编辑器类功能对齐：文档侧 Markdown 编辑器已有的版本功能，与本页命名/交互对齐，让用户只有一套心智。
- 新增系统提示词时按同一套路：`pkg/official/assets/instructions/<SLUG>.md` 加 frontmatter（`category: assistant`、`editable: true`、`injectable: false`）、调用方用 `prompttemplates.ResolveContent(id, fallback)`（前端用 `useSystemPromptText`）、更新 `official_test.go` 的 ID 清单与本文表格。

## 相关

- 优化提示词的额外文本框与拼接：[优化提示词·优化要求](../generation-prompt-optimize-instructions.md)
- 功能状态行：[差距表](../../parity/GAP.md) 的 settings 段

## 2026-10-31 追加：分镜段改走视频模板，前端不再持有视频模板副本

上文「已接入的提示词」表第 35、40、50、69 行的分流描述已被本轮取代，保留原文供追溯；以本节为准：

- `VIDEO_PROMPT_OPTIMIZE` 现在是**所有视频优化**的唯一基准，包括分镜段；分镜段再追加 `STORYBOARD_OPTIMIZE`。`PROMPT_OPTIMIZE` 只服务出图/通用优化，不再参与分镜视频。
- `STORYBOARD_OPTIMIZE` 的职责从「保留段标题/时长/台词」升级为「只改写 `动作` 字段，其余逐字保留」；服务端拿到模型输出后做确定性回填（`packages/mcp/pkg/documents/storyboard_optimize.go`），不再依赖模型自律。资产正文与 Go 兜底逐字一致，`TestStoryboardOptimizationFallbackMatchesOfficialAsset` 守护。
- 前端 `usePromptOptimize` 删除 `videoPromptOptimizeTemplateId` 的读取与视频兜底字符串；视频请求不再发 `system_instruction`。`promptKind="video"` 时只把 `targetKind: "video"` 传给服务端，由服务端取模板。这样技能包页改 `VIDEO_PROMPT_OPTIMIZE` 会对单条创作台、优化并生成、批量三条路径**同时**生效，不会出现前后端两份正文不一致。
- 面板 usage 文案同步修正：`STORYBOARD_OPTIMIZE` 的入口是「分镜视频生成（优化提示词 / 优化并生成）」，改完只影响 `动作`，不再写成「分镜出图」。
- 相关取舍、落库表与上一镜参考见 [优化提示词·2026-10-31 追加](../generation-prompt-optimize-instructions.md#2026-10-31-追加视频模板收口分镜只回填动作上一镜参考与原文优化结果落库)。

### 2026-10-31 修正：视频助手规则不动，只加下一镜上下文

上一条「分镜再追加 `STORYBOARD_OPTIMIZE`」和「只改写动作」作废，按用户要求收回：

- `VIDEO_PROMPT_OPTIMIZE` 保持原正文和原规则，分镜视频**不再追加** `STORYBOARD_OPTIMIZE`，服务端也**不再**做动作字段的确定性回填。分镜视频优化现在就是「视频助手规则 + 上一镜原文/已保存结果作为附加上下文」。
- `STORYBOARD_OPTIMIZE` 恢复为「保留段标题、镜头编号、时长、台词与字段结构」的附加约束，当前不参与视频请求；设置页 usage 已改成「当前视频优化未追加」，避免用户以为改它会生效。
- 失败任务 `generation-fc710c528e875d62` 的 `params_json` 证明旧链路用的是 `PROMPT_OPTIMIZE` 出图助手（含「数量与版面 / 身体视图不画头」），输出被压成连续自然语言，独立 `时长：4秒` 行消失才 400。改用 `VIDEO_PROMPT_OPTIMIZE` 后，结构规则由助手自己执行，不需要改规则或回填。
- 前端仍只发 `targetKind: "video"`，由服务端取模板；面板的「关联上一段剧情」开关、`documentContext` 和已保存结果读取保持不变。

## 2026-11-01 新增：分镜连续性修缮助手 `STORYBOARD_CONTINUITY_FIX`

用户要求在「系统助手提示词」里再加一条默认内置助手，专门修缮分镜稿的逻辑错位：左右手、人物站位、空间归属、道具持手与流转、跨镜状态断点、道具悬空、人数与过肩矛盾。与 `STORYBOARD_OPTIMIZE`（优化时保结构的附加约束）分工不同：本条是**修缮**，输入已经是成稿分镜，只修前后对不上的矛盾。

- **边界（用户明确要求，最高优先级）**：格式一律冻结——段标题、镜头编号、时长整数、画幅、机位/轴线/画内/画外字段行、台词原话、@ 引用、换行缩进与分隔线全部原样保留；不润色文风、不扩写画面、不新增人物/道具/场景/事件、不调整镜头顺序与剧情。
- **只允许改**：相邻镜头之间对不上的状态文字（持手、方位、空间位置、道具归属与落点），在原字段内做最小改动；需要靠新增动作、调换顺序或改变事件结果才能接上的，列入 `conflict` 报告，不擅自改剧情。
- **注册方式**：按本文「后续候选」的既定套路落地——新增 `pkg/official/assets/instructions/STORYBOARD_CONTINUITY_FIX.md`（`category: assistant`、`editable: true`、`injectable: false`、`order: 16`，与 `STORYBOARD_OPTIMIZE` 同组按 ID 排序）；同步更新 `packages/instructions/pkg/official/official_test.go` 的 ID 顺序清单与 assistant 清单、`services/server/internal/service/prompttemplates/versions_test.go` 的排序清单、`settings/lib/system-prompt-usage.ts` 的入口说明与 `system-prompt-usage.test.ts` 的官方清单。
- **运行时状态**：当前没有独立前端按钮或后端修缮入口调用它；与 `STORYBOARD_OPTIMIZE` 一样先在面板内作为可编辑默认模板存在，后续分镜连续性修缮任务接入时，由调用方经 `prompttemplates.ResolveContent("STORYBOARD_CONTINUITY_FIX", fallback)`（前端 `useSystemPromptText`）取正文。usage 文案已如实标注「当前无独立按钮」，不谎称已接入某条生成链路。

## 2026-11-01 新增：系统提示词修缮助手 `SYSTEM_PROMPT_DOCTOR`

用户要求在「系统助手提示词」里再加一条默认内置助手，专门修缮**系统提示词草稿本身**：用户写了一段提示词，但写得粗、有歧义、结构乱、漏要素或指令互相打架时，由它修缮成结构清晰、指令明确、可直接注入模型的版本。与 `STORYBOARD_CONTINUITY_FIX`（修分镜稿）平行，但修的对象从"分镜稿"换成"系统提示词正文"——是"修提示词的提示词"。

- **边界（用户明确要求，最高优先级）**：原意冻结——用户写过的每一条指令、角色设定、禁用要求、输出格式约定、写死的数字/字段名/JSON 结构/路径/模型名/色温/秒数/字数上限全部原样保留；不删、不合并、不弱化、不"顺手简化"。否定约束仍然是"禁止做 X"，不得改写成"要做 Y"或"保持简洁""避免冗余"类模糊说法；用户想强调的硬性语气（必须/一律/不得/严禁/逐字保留）保留，不软化成"建议/尽量/最好"。
- **只修五类问题**：歧义句（改成单义，补出省略的主语、条件、范围、例外）、结构混乱（按身份定位→任务目标→输入怎么读→输出长什么样→硬约束清单→例外与失败兜底重排，只动顺序不动内容）、缺要素（在该处插 `【待补：缺什么】` 占位，不替用户填业务默认值）、指令打架（原文两条都保留，列进「待确认冲突」请用户定夺，不擅自选边）、口语化含糊（"那个东西""差不多""看着办""搞得好看一点"改成可执行、可观测的指令句）。
- **不许做**：不新增用户没写过的规则/角色/正面要求/例子/彩蛋；不替用户补业务细节（题材、人物、风格、镜头数、时长、输出语言、文件命名一律留 `【待补】`，不默认填"合理值"）；不改写用户写死的具体内容；不润色成文学化或产品文案腔（系统提示词是给模型读的工作指令，要短句、要动宾结构、要可判定对错）；不加"您好""以下是修缮结果"这类寒暄。
- **注册方式**：按本文「后续候选」的既定套路落地——新增 `pkg/official/assets/instructions/SYSTEM_PROMPT_DOCTOR.md`（`category: assistant`、`editable: true`、`injectable: false`、`order: 21`，接在 `SESSION_TITLE=20` 之后排末尾）；同步更新 `packages/instructions/pkg/official/official_test.go` 的 ID 顺序清单与 assistant 清单、`services/server/internal/service/prompttemplates/versions_test.go` 的排序清单、`settings/lib/system-prompt-usage.ts` 的入口说明与 `system-prompt-usage.test.ts` 的官方清单。
- **运行时状态**：当前没有独立前端按钮或后端修缮入口调用它；与 `STORYBOARD_CONTINUITY_FIX`、`STORYBOARD_OPTIMIZE` 一样先在面板内作为可编辑默认模板存在，后续系统提示词修缮任务接入时，由调用方经 `prompttemplates.ResolveContent("SYSTEM_PROMPT_DOCTOR", fallback)`（前端 `useSystemPromptText`）取正文。usage 文案已如实标注「当前无独立按钮」，不谎称已接入某条生成链路。

