# ADR-0008: 优化提示词保持单选，硬约束走「追加」通道

## 2026-11-01：追加自由文本与优化选择分离

本节修正下方「跳过优化但保留所选提示词」：用户关闭优化后，优化区的参考提示词仅保留选择，不参与生成；自由输入移至追加区，无论追加条目或优化是否启用，都在生成前原样追加。旧版已保存的优化要求保持原用途并可查看、清除，不自动转换为追加正文。单张生成、批量设置和 Agent 确认共享追加内容的组装；单张「只优化」保留独立追加项，之后普通生成时再追加，避免再次优化时将追加项当成主体改写。选择器支持多选，两处使用共同的问号说明。

## 2026-11-01：跳过优化但保留所选提示词

用户关闭「优化并生成时使用」时，所选提示词不再交给文本模型，而是与其他追加提示词一起原样提交给生成模型；优化要求只在开启优化时使用。批量设置通过可选标记记住这个选择，旧设置缺少标记时保留原行为；智能体确认表单使用相同请求组装。优化模型的两级选择器保持固定高度，两栏独立滚动，避免切换供应商时浮层高度变化。

## Status

Accepted（2026-11-01）。P0 已落地；反推风格、提示词库并流为待办。

## 一句话结论

**优化提示词只选一条，作为大模型的改写基线；不能被改写的硬约束（角色设定合成板、多视图、纯白底、无文字等）统一走「追加」，由服务端在优化完成后原样拼接，模型看不到、也改不动。**

产品总目标：**把提示词操作做简洁**——用户只需要决定两件事，「用什么风格改写」和「还要硬性补什么」，而不是在一堆互斥选项里做取舍。

## Context

### 起因：两个弹窗的能力差

旧版批量生成弹窗（图一）的提示词区可以同时给出三类信息：

1. 角色（角色本体）
2. 角色的「和声版 / 合成版」（出图形态，例如角色设定合成板：左侧胸像 + 右侧三视图）
3. 风格（2D 动漫 / 3DCG / 国风…）

新版（图二）把这块收敛成「优化提示词」单选。结果是：**用户选了 2D 动漫风格，就没法再选角色合成板**。出图时模型只拿到风格，没有拿到「单头、身体视图不画头、纯白底、无文字」这些版式约束，于是画出来的东西不符合合成板规格。

这是用户最初报告的痛点，也是本次改动的直接触发点。

### 为什么会出现这个断层

优化链路原本只有一个字符串槽位：

- 前端 `GenerationPromptOptimizationValue`：`referenceId / referenceName / referencePrompt` 三个字段描述「一条参考」。
- 后端 `GenerationPromptOptimizationRequest`：同样只有单条 `ReferenceID / ReferenceName / ReferencePrompt`。
- 优化器 `promptOptimizationUserPrompt` 只组装三段：「优化 prompt（基准）」「额外要求」「用户的输入」。

也就是说，**「风格」和「版式」在数据模型里抢同一个位置**。谁被选中，另一个就消失。

### 第二个隐藏问题：补充提示词其实被改写了

原实现里，`CreatePromptOptimizedGenerationMessage` 会先把 `PromptSupplements` 合并进 `payload.Prompt`，再把整段作为「用户的输入」交给优化器。界面写的是「生成时追加」，实际效果是「生成前重写」。

对风格类文本这是好事（模型能理解上下文），但对合成板这种由否定句和版式句组成的硬约束是灾难：`身体视图不画头`、`无文字`、`纯白底` 一旦被润色，约束就掉了。**这是「出图不按合成版」的另一半原因。**

### 用户明确否决的两个方案

方案 A：**把优化参考改成多选**。

否决理由（用户原话）：

> 「你就别加什么多选了，还是单选……我担心使用多线的话，倒是内容很多了。」

实际风险也不只是内容多：多条风格同时进入「优化 prompt」，模型只能二选一或强行混合，结果比单选更不可控；而版式文本混在风格文本里，更容易在改写时被顺掉。

方案 B：**给「版式」单开一个槽位，绕过优化、服务端原样前置**。

否决理由（用户原话）：

> 「但凡是做优化，那它就应该是被合成为优化内容里面去。不要因为单独为了这个角色合成版做个特例。」

这是关键的产品判断：**不允许为某一个具体条目（合成板）在代码里开分支**。一旦有了「合成板特例」，后面就会有「九宫格特例」「三视图特例」，提示词链路会重新碎片化。方案 B 虽然技术上能保住约束，但它把「版式」变成了一个特殊概念，违背简洁化目标。

## Decision

采用**双通道模型**，两者职责不重叠：

| 通道 | 选择方式 | 是否经过大模型 | 语义 |
| --- | --- | --- | --- |
| 优化提示词 | 单选 | 是，作为改写基线 | 「按这个画风/镜头语言重写我的描述」 |
| 追加提示词 | 多选 | **否**，优化完成后原样拼接 | 「这些是硬约束，一个字都别改」 |

判定标准不是条目类型，而是**这条文本能不能被改写**：

- 能被改写的（画风、质感、光线、镜头语言）→ 优化提示词。
- 不能被改写的（视图数量、版面切分、纯白底、无文字、不画头）→ 追加提示词。

代码里**不存在** `if (category === "layout")` 这类分支，也不存在「合成板专用通道」。任何条目都可以当优化基线，也都可以当追加项，由用户决定。

### 拼装顺序

```
[优化后的主体描写]  ← 大模型改写产出
        +
[追加提示词 1..n]   ← 原样拼接，不经过模型
```

追加放在后面有两个原因：

1. 否定约束（「无文字」「不画头」）越靠后，对图像模型的约束越强。
2. 主体描写在前，版式规格在后，符合「先画什么、再规定怎么排」的生成直觉。

### 与「补充提示词」的关系

`PromptSupplements` 这个字段名和协议保留（批量、MCP、旧客户端都在用），但**语义被纠正为「优化后追加」**：

- 界面文案从「补充提示词」改为「追加提示词」，并加说明「不参与优化，优化完成后原样拼上」。
- 服务端在优化完成之后统一调用 `ApplyGenerationPromptSupplements`，不再提前并入改写输入。
- 单条生成也支持带追加：`GenerationSubmitOverrides.promptSupplements` 让「优化并生成」这条路径把追加项直接交给服务端，而不是前端拼好再提交。

## 改动清单与目的

### 后端

| 文件 | 改动 | 目的 |
| --- | --- | --- |
| `services/server/internal/http/dto/generation.go` | `GenerationPromptOptimizationRequest` 保持单条 reference；补注释说明版式类内容走 `PromptSupplements` | 在契约层固化「优化只有一条基线」，防止以后又加回 `References` 或 `LayoutPrompt` |
| `.../generation/generation_runtime_prompt_optimize.go` | 删除「把 `PromptSupplements` 并进 `payload.Prompt` 再改写」的逻辑；补注释 | 让「生成时追加」名实相符，硬约束不再被润色 |
| `.../generation/generation_runtime.go:212` | 优化之后统一 `ApplyGenerationPromptSupplements` | 单条与批量走同一条追加路径，结果一致 |
| `.../generation/generation_prompt_supplements.go` | 追加函数保持幂等（已包含则不重复拼） | 防止「优化」按钮本地拼一次、提交又拼一次导致重复 |
| `.../generation/generation_prompt_supplements_test.go` | 断言：追加内容不出现在优化器请求里，只出现在最终出图 prompt 里 | 锁死「追加不参与改写」这条不变量 |

### 前端

| 文件 | 改动 | 目的 |
| --- | --- | --- |
| `apps/workspace/src/domains/generation/components/generationSettingsValue.ts` | `GenerationPromptOptimizationValue` 保持单 reference | 设置值模型与后端契约一致 |
| `.../hooks/useGenerationSubmit.ts` | `GenerationSubmitOverrides` 增 `promptSupplements`，两条媒体请求路径都带 | 单条「优化并生成」也能追加，不必前端预拼 |
| `.../components/PromptOptimizeControl.tsx` | 优化弹窗新增「追加」下拉（原生 select），选中项作为第三个参数传出 | 单条路径的追加入口，默认「不追加」 |
| `.../components/BatchGenerationSettingsDialog.tsx` | 「补充提示词」改名「追加提示词」+ 说明行 | 批量路径的追加入口，文案与语义对齐 |
| `.../stores/batch-generation-settings.ts` | 保持 `promptOptimizeItemId` 单值 | 持久化结构不引入数组，避免旧设置迁移成本 |
| `packages/instructions/pkg/pack/builtin/assets/pack.json` | 保留 `layout`（版式）分类；7 个出图形态类提示词归入该组 | **只作为选择器里的分组标签**，让用户容易找到；代码不按分类分支 |

## Consequences

### Positive

- 没有特例分支。代码里不判断「这是不是合成板」，后续新增任何形态包都不需要改逻辑。
- 追加内容 100% 保真。合成板的「不画头 / 无文字 / 纯白底」不会被模型改写掉。
- 用户心智简单：一个「按什么风格改写」，一个「还要硬性补什么」。
- 单条与批量语义一致，减少「批量对、单条不对」这类难查的差异。
- 追加放在提示词末尾，否定约束的权重反而更高。

### Negative

- 追加内容不参与语义融合。如果追加文本与主体描写互相矛盾（例如主体写「全身站姿」、追加写「只画胸像」），模型会收到冲突信号，需要用户自己保证一致。
- 优化器看不到追加内容，无法主动为版式做构图适配（例如不会自动把人物姿势改成适合三视图的站姿）。
- 「优化」按钮在本地拼追加、提交时服务端再拼一次，存在两条拼装实现，需要靠幂等函数保证不重复。

### Neutral

- `layout` 分类保留但不再驱动逻辑。它现在只是选择器分组，未来可以安全删除而不影响生成。
- `ReferencePreviousShot`、`Executor` 等既有能力不受影响。

## 2026-11-01 追加：风格反推落地（P1 完成）

原计划写在下面「待办」里的 P1 已经做完，实际形态和最初的设想有两处不同，按实际记录：

**1. 输出结构改成扁平五项，不再拆 medium / genre / render / palette / lighting / lens。**

最初想按维度拆字段，让「风格」可以被结构化复用。落地时改成 `{name, stylePrompt, tags, negative, confidence}`：

- 能直接塞进「优化提示词」自定义参考的，只有一段自然语言串（`stylePrompt` + `negative` 拼成一段）。拆成 6 个维度后前线还要再拼回去，等于多一层中转。
- 拆分维度会让模型把注意力花在「字段填哪个」上，反而更容易漏掉「不要描述图里画了什么」这条硬约束；扁平结构配一条明确的禁止清单，实测更稳。
- `tags` 保留下来给检索用，`negative` 保留下来是因为否定约束在这条链路里权重最高（与「追加提示词」同理）。

**2. 没有另做 `style-reverse` 技能包条目。**

用户的要求是「默认技能包**或**系统提示词模板 + 提示词」，二选一即可。已经有可编辑、可版本回滚的 `STYLE_REVERSE` 模板，再往内置包里抄一份同样内容，只会多出一份会漂移的副本——这正是 `VIDEO_PROMPT_OPTIMIZE` 之前踩过的坑（前后端两份正文不一致）。所以只保留模板一处事实源。

**落点：**

| 层 | 位置 |
|---|---|
| 系统模板 | `packages/instructions/pkg/official/assets/instructions/STYLE_REVERSE.md`（`category: assistant`、`editable: true`、`injectable: false`） |
| 路由 | `apps/workspace/src/router/routes.tsx` 的 `/style-reverse`；`sidebar-navigation.ts` 把它归到 `studio-types`（创作首页那一屏），不单独占一屏 |
| 入口 | 创作首页「工具」区的「风格反推」卡片 → 独立页。设置里的「试试反推」按钮已移除（那只是过渡期的测试入口） |
| 页面 | `apps/workspace/src/pages/StyleReverse.tsx` → `domains/style-reverse/components/StyleReverseWorkspace.tsx` |
| 解析 | `domains/style-reverse/lib/style-reverse.ts`（宽容解析：代码围栏、前后解释、纯文本兜底都能收） |
| 接口 | `domains/style-reverse/api/style-reverse.ts`（走通用 `/generation/text/complete`，不建任务、不写生成历史） |
| 复用 | 「存为风格条目」= `createPromptPreset` + `category: style`，之后在「优化提示词」里直接可选 |

**顺带补的一个坑：** 文本补全原来把 `referenceUrls` 原样发给模型，而本机素材是 `/api/v1/media-assets/<id>/file` 这种相对地址，外部模型根本读不到。现在 `generation_text_completion.go` 里的 `resolveTextCompletionReferences` 会先用 `libraryAssetIDFromGenerationAssetURL` 认出本地素材，再转成压缩后的 data URI（与出图参考同一条压缩策略），远程地址和 data URI 则原样透传。

## 2026-11-01 再追加：入口挂到创作首页 + 模型可选

用户问了两个必须回答清楚的问题：这功能挂哪儿、用的是本地模型还是中转/三方模型。两个答案都改变了实现。

**1. 入口：创作首页「工具」卡 → 独立页。**

- 之前的「设置 → 系统助手提示词 → 试试反推」只是过渡期的测试入口，用户明确说以后要摘掉。正式入口换成 `StudioHome` 里独立的一块「工具」区，一张卡跳 `/style-reverse`。
- 不放生成弹窗旁边：反推是独立功能，出现在生成弹窗附近只会让人以为它属于生成流程。
- `sidebar-navigation.ts` 里给 `/style-reverse` 单独一行，归到 `studio-types`；原来没登记，会落到 `projects` 兜底、侧边栏状态是错的。
- 摘除成本：删 `domains/style-reverse/`、`router/routes.tsx` 一行、`Studio.tsx` 一张卡、`sidebar-navigation.ts` 一行。`StyleReverseDialog` 已随这次删掉——弹窗没有入口后就是死代码。

**2. 模型：反推一定走中转/三方路由，本地执行器读不了图。**

`CompleteText` 有一条硬分流：`len(ReferenceURLs) == 0` 才允许走本地执行器（`codex` / `dsh` / `codebuddy`），带图一律落到 `completeTextWithRoute`。本地执行器只接纯文本、没有 image part 通道，项目里也没有 ollama / llama.cpp 这类本地推理后端。所以反推吃的是用户在设置里配的文本路由 key（mediago 官方中转 → OpenRouter → DMX → 其它已配置文本路由）。

这条链路原来有两个问题，一起修了：

- **选错路由只会得到一句含糊的「文本模型调用失败」。** 现在 `ModelRoute` 多了一个 `VisionCapable`（`json: visionCapable`），由 `catalog_index.go` 在构建路由索引时按族打标（只收 GPT / Gemini 两个文本族，MiniMax / DeepSeek 不标）。它和 `SupportsReferenceURLs` **刻意分开**：后者是「出图/出视频能不能带参考素材」，牵动工作台的上传器；混用会改坏生成页的参考图 UI。
- **带图请求不再乱挑路由。** `resolveTextRouteForRequest(routeID, requireVision)` 在需要读图时只在 `VisionCapable` 且已配置的路由里挑；一条都没有就返回 `ErrTextRouteCannotReadImages`，handler 转成 400 并明确说「换一条支持视觉输入的文本路由」，不再伪装成调用失败。
- **反推页加了「读图模型」下拉**（默认选中第一条可用的视觉路由），只列 `kind == text && visionCapable && configured` 的路由。这同时回答了「现在到底在用哪个模型」——之前是完全隐式的。

**已知限制：** 自定义 provider（`custom-*`）的文本模型不会被标 `VisionCapable`，所以接自建的 OpenAI 兼容视觉模型时，反推下拉里看不到它，只能用内置路由。

## 待办（未完成，按优先级）

1. ~~P1 风格反推~~ —— 已完成，见上一节。
2. **P2 提示词库并流**
   - 提示词库目前是浏览器 localStorage（内置样例 + 远程源 + 自建），插入时只是一段纯文本，没有分类、进不了设置槽位。
   - 建议加动作「存为技能包条目」（`createPromptPreset` + 选分类），让它变成可复用资产，而不是一次性文本。
3. **已知限制**
   - 只选追加、不选优化基线时，「优化」仍不可用（服务端要求至少一段 reference）。合理做法是这种情况直接「你的输入 + 追加」出图、跳过 LLM，但这属于新能力，未实现。
   - 风格反推依赖带视觉的文本路由；当前不显式挑模型，由服务端按默认文本路由解析。若默认路由不支持读图，会报「文本模型调用失败」，此时需要用户先在设置里切换文本路由——这条降级提示还可以更明确。
   - 「存为风格条目」在同一个风格名重复保存时会退化成时间戳 id（`style-reverse-<slug>-<ts>`），不覆盖旧条目，但风格库会出现姓名重复的多条。

## 追溯：本次涉及的文件

后端：

- `services/server/internal/http/dto/generation.go`
- `services/server/internal/service/generation/generation_runtime_prompt_optimize.go`
- `services/server/internal/service/generation/generation_runtime.go`
- `services/server/internal/service/generation/generation_prompt_supplements.go`
- `services/server/internal/service/generation/generation_prompt_supplements_test.go`

前端：

- `apps/workspace/src/domains/generation/components/generationSettingsValue.ts`
- `apps/workspace/src/domains/generation/hooks/useGenerationSubmit.ts`
- `apps/workspace/src/domains/generation/hooks/useGenerationSettingsForm.ts`
- `apps/workspace/src/domains/generation/components/PromptOptimizeControl.tsx`
- `apps/workspace/src/domains/generation/components/PromptOptimizePicker.tsx`
- `apps/workspace/src/domains/generation/components/GenerationSettingsForm.tsx`
- `apps/workspace/src/domains/generation/components/BatchGenerationSettingsDialog.tsx`
- `apps/workspace/src/domains/generation/components/MediaGenerationWorkspace.tsx`
- `apps/workspace/src/domains/generation/stores/batch-generation-settings.ts`
- `apps/workspace/src/api/types/generation.ts`

数据：

- `packages/instructions/pkg/pack/builtin/assets/pack.json`
- `packages/instructions/pkg/pack/builtin/assets/prompts/*.md`

风格反推（2026-11-01 追加）：

- `packages/instructions/pkg/official/assets/instructions/STYLE_REVERSE.md`
- `packages/instructions/pkg/official/official_test.go`
- `packages/core/pkg/generation/catalog_types.go`（`ModelRoute.VisionCapable`）
- `packages/core/pkg/generation/catalog_index.go` / `catalog_builders.go`（按族打标）
- `services/server/internal/http/dto/generation_text.go`
- `services/server/internal/http/handlers/generation_text.go`
- `services/server/internal/service/generation/generation_text_completion.go`
- `apps/workspace/src/pages/StyleReverse.tsx`
- `apps/workspace/src/pages/Studio.tsx`（首页「工具」区的入口卡）
- `apps/workspace/src/router/routes.tsx`
- `apps/workspace/src/domains/workspace/lib/sidebar-navigation.ts`（`/style-reverse` → `studio-types`）
- `apps/workspace/src/domains/style-reverse/**`
- `apps/workspace/src/domains/settings/lib/system-prompt-templates.ts`
- `apps/workspace/src/domains/settings/lib/system-prompt-usage.ts`
- `docs/dev/frontend/system-prompt-templates.md`

## 给未来的自己：三条不要做

1. **不要再把优化参考改成多选。** 用户已明确否决，且多段风格进入同一次改写会互相稀释。
2. **不要再为「角色设定合成板」加专用字段或专用分支。** 它是追加通道的一个使用者，不是特例。
3. **不要再把 `PromptSupplements` 提前并进改写输入。** 那会让「追加」退化成「补充」，硬约束一定会掉。
4. **不要把风格反推塞回生成弹窗。** 用户明确要求它是独立功能；混进去会让「优化提示词」这一个单选槽同时承担「选风格」和「反推风格」两种语义。

## 2026-11-01 三追加：创作首页当时其实进不去

用户实测反馈「侧边栏里搜不到创作、也找不到工具区」。查下来这不是描述不清，是**产品真空**：

- `StudioHome`（`/toolbox`）只由两条路径渲染：`RootShell` 在 `workMode === "studio"` 时把 `/` 指向它，或直接访问 `/toolbox`。
- 而 agent 模式的侧栏（`ProjectsSidebarPanel`）底部只有 Drami / 项目管理 / 素材库 / 生成历史，**没有任何一项通向 `/toolbox`**。
- 全仓唯一在应用内跳到 `/toolbox` 的地方，是生成历史页的空状态按钮「打开工具箱」（`pages/GenerationHistory.tsx:190`）——也就是没有任何记录时才会出现。
- 结论：`/toolbox` 是一个事实上的孤儿页。写入库的 `/style-reverse` 只能靠手输 URL 到达，等于没入口。

修法（最小改动，不新增屏幕）：在 `ProjectsSidebarPanel` 底部导航加 **「创作」**（`Sparkles` 图标），`onOpenToolbox` 由 `ProjectNavigator` 提供 `setWorkMode("studio") + navigate("/toolbox")`；`/style-reverse` 也算作「创作」的激活态。这样 项目管理 → 侧栏「创作」→ 工具箱首页 → 工具区 → 风格反推，两步可达，且卸载时仍然只是删卡片 / 路由 / 目录。

**教训**：把入口挂到某个页面上之前，先确认那个页面自己有入口。`/toolbox` 的孤儿状态是从「生成类型卡」时代就存在的，只是没人从 agent 模式走过来过。

补充文件：

- `apps/workspace/src/domains/workspace/components/ProjectNavigatorProjectPanels.tsx`（「创作」导航按钮 + `onOpenToolbox`）
- `apps/workspace/src/domains/workspace/components/ProjectNavigator.tsx`（接线）
- `apps/workspace/src/domains/workspace/components/ProjectNavigatorProjectPanels.test.tsx`

## 2026-11-01 四追加：反推从「单图」改成「多图求交集」

用户的真实用法不是一张图，而是**同一批作品的一到几张图**——他想知道「这几张图的共同定调是什么」，而不是「第一张图长什么样」。原来的 `STYLE_REVERSE` 只写「用户给你一张参考图」，多传图时会退化成逐张夸奖，最后拼成一段谁都不像的描述。

改法：

- 提示词加**第二步「逐图取证据，再求交集」**：每张图分别看媒介 / 渲染上色 / 色彩光线 / 镜头质感，然后两图以上都成立的才进 `stylePrompt`；只出现在单图的不写；互相冲突的**两边都不写**，只下调 `confidence`。
- `negative` 的语义收紧为「整组都不具备的特征」，不再拿来装图与图之间的冲突项——冲突项写进 negative 会让下游生成刻意回避一个它本来就没被要求的东西。
- 服务端/前端只改载体：`reverseStyleFromImage` 的入参从 `imageUrl` 改成 `imageUrls: string[]`，多图时用户提示词显式写「这 N 张图是同一批参考，提取共同画风（不要逐张描述）」。
- 页面从单图预览改成 1-4 张缩略图网格（可单张移除、「再加一张」、拖拽多选），超过 4 张截断并提示。多图时面板上直接说明「单图独有的特征不会写进结果」，避免用户误以为漏读。

保持不变的部分：输出仍是扁平五项 `{name, stylePrompt, tags, negative, confidence}`，不拆维度；反推仍然是独立功能、独立路由，不混进生成弹窗。

**没有做成内置技能包**：用户给了「技能包**或**提示词」两个选项。系统提示词模板已经可编辑、可存版本、可回滚，再抄一份 `prompts/style-reverse.md` 只会两处正文漂移（`VIDEO_PROMPT_OPTIMIZE` 已经踩过一次）。技能包写法写在交付说明里，需要时再落盘。
