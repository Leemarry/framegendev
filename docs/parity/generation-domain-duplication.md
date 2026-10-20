# 生成域重复与收敛记录

记录日期：2026-10-19
范围：`apps/workspace/src/domains/generation/`（以及被它牵连的 `domains/workspace/`）
性质：设计分析 + 收敛进度。**功能进度不看这里，只看 [GAP.md](GAP.md)。**

---

## 一、为什么记这一份

生成域有 127 个源文件、约 39600 行，是仓库里最大的一块。排查发现同一份「图片 / 视频 / 音频 / 文本」词汇在至少五个地方各写过一遍，已经造成用户可见的不一致：

- 同一个提交按钮，独立生成页叫「生成图像」，嵌入式面板叫「生成图片」；
- 同一个音频按钮，一处叫「生成音频」，一处叫「生成语音」；
- `MediaGenerationHistory` 把 image 叫「图片」，`generationFormatters` 把同一个 image 叫「图像」。

这不是审美问题，而是**同一事实存在多个副本必然漂移**的实证。按 `AGENTS.md` 的「唯一事实源」条款，这类副本遇到就该收敛。

---

## 二、已完成（提交 `fd91238`）

两个共享模块已落地：

| 文件 | 作用 |
| --- | --- |
| `lib/generation-kind-copy.ts` | 生成种类词汇表。`generationKindCopy: Record<GenerationKind, GenerationKindCopy>`，字段为 `kindLabel` / `assetLabel` / `submitLabel` / `referenceLabel` / `referenceDialogTitle` / `referenceLimitUnit` / `sizeLabel` / `emptyResultText`；配 `generationKindCopyOf(kind)` 带兜底 |
| `lib/generation-surface-helpers.ts` | 两个生成界面共用的运行时小工具：`openDocumentationUrl`、`voicePreviewPlaybackBlockedMessage`、`errorMessage`、`isPlaybackBlockedError` |

`generationFormatters.ts` 的 `kindLabel` / `mediaKindLabel` 已改为委托上表；`GenerationWorkspace` 与 `MediaGenerationWorkspace` 已改用共享 helper，各自删掉一份逐字节相同的副本。

**要说清的一点**：`fd91238` 的说明写的是「kind labels come from one table」，但实际只接通了 `generationFormatters` 一个消费者。词汇表本身没有被两个界面引用，见下节。

---

## 三、尚未收敛（截至本文写作时的真实状态）

| # | 位置 | 现状 | 目标 |
| --- | --- | --- | --- |
| A1 | `components/MediaGenerationWorkspace.tsx:109` | **另有一份私有 `generationKindCopy`**，字段为 `generatedLabel` / `submitLabel` / `promptPlaceholder` / `emptyResultText` / `mediaLabel`，与 `lib` 里导出的同名常量**重名但结构不同** | 删除私有表，改引 `lib/generation-kind-copy.ts`；`mediaLabel` → `assetLabel`、`generatedLabel` → 复用 `kindLabel`；`promptPlaceholder` 保留在组件内（见第四节） |
| A2 | `components/GenerationWorkspace.tsx:152-158` | `submitLabel` 仍是四层三元（生成图像 / 生成文本 / 生成音频 / 生成视频） | 改读 `generationKindCopyOf(kind).submitLabel` |
| A3 | `components/GenerationWorkspace.tsx:251-252` | `referenceDialogTitle` / `referenceButtonLabel` 仍是 `kind === "video"` 三元 | 改读表中 `referenceDialogTitle` / `referenceLabel` |
| A4 | `components/MediaGenerationHistory.tsx:770` | `historyAssetMediaLabel` 内联三元（图片 / 音频 / 视频 / 文本） | 改读 `.assetLabel` |
| A5 | `hooks/useGenerationTaskActions.ts:408` | `generationKindLabel` 内联三元 | 改读 `.assetLabel` |
| A6 | `domains/workspace/components/AssetLibraryButton.tsx:2611` | 自己的 `kindLabel`（图片 / 视频 / 音频 / 文本 + `file` 兜底） | 委托共享表；`file` 兜底保留在调用侧 |

A1 是当前最该处理的一条：**两个同名常量并存会让后来者引错**，比原来「四个内联三元」更难排查。

---

## 四、`kindLabel` 与 `assetLabel` 是两个字段，不是笔误

收敛时最容易做错的一步是把两个词强行统一。它们描述的不是同一个东西：

- `kindLabel` 描述**生成种类这个概念**，出现在「{kindLabel}生成供应商」「当前没有可用的视频模型」这类句子里，中文习惯用「图像」；
- `assetLabel` 描述**具体的一个素材实体**，出现在列表徽标、文件名、删除提示里，中文习惯用「图片」。

所以 `image` 同时有「图像」和「图片」是合理的。**不允许的是第三种**——例如同一个按钮在不同界面叫「生成图像」和「生成图片」，那属于纯漂移，必须收敛。

`promptPlaceholder` 刻意没有收进词汇表：紧凑面板写「描述想生成的图像内容、风格、主体和光线」，完整面板写「描述要生成的图片素材」，详略是各自排版需要，由调用方传 prop。

---

## 五、`GenerationWorkspace` 与 `MediaGenerationWorkspace` 不合并

两者行数 688 / 2164，都基于 `useGenerationWorkspace`，都渲染提示词、参考素材、模型选择。曾怀疑是同一职责的两份实现，核对后结论是**不合并**：

| 维度 | `GenerationWorkspace` | `MediaGenerationWorkspace` |
| --- | --- | --- |
| 形态 | 整页 | 可嵌入面板（有 `className`） |
| 调用方 | `Studio`、`GenerationHistory`、`GlobalToolboxDrawer` | 视频/图像/音频生成对话框、`DocumentSectionGenerator`、`EpisodeVideoGenerationDialog` |
| 关键差异 | 会话切换、`GenerationChatPanel`、品牌标识、模型路由选择器、图像规格控件 | `renderPromptEditor` / `promptExtras` / `referenceBadges` 等插槽、`documentContext`、`taskType`、素材选择持久化回调 |
| 入参 | 19 个 | 约 44 个 |

职责不同：一个是「生成工作台页面」，一个是「可嵌到任何地方的生成面板」。强行合并会得到一个 2800 行、条件分支比现在还多的组件，属于用结构掩盖差异。

**正确做法是共享而不是合并**：共享 hook（已有）、共享词汇表（部分完成）、共享 helper（已完成）。这条结论同样适用于 `canvas` 目录——节点外壳共享、节点内容各异，见 [画布节点架构交接](../../dev/handoff-canvas-node-refactor.md)。

---

## 六、同类的更大范围问题：`errorMessage` 有 20 份定义

排查 A1 时顺带发现，`errorMessage` 在整个前端有 **20 处定义**，签名分三种（有 fallback / 无 fallback / 返回带前缀字符串）。本次只收了生成域那两个逐字节相同的副本，其余仍在原处：

`documents/stores/folder-actions.ts:485`、`generation/components/canvas/WorkflowManager.tsx:305`、`settings/components/*`（7 处）、`workspace/components/AssetLibraryButton.tsx:2645`、`pages/PromptPackEditor.tsx:820` 等。

**建议**：不要在本轮顺手全改。签名不一致意味着每处调用语义可能不同，属于独立评估项，应按「改动收口」原则单开一次。真要收敛时先确认 `(err)` 与 `(err, fallback)` 两种签名的调用方是否真的需要不同行为。

---

## 七、注释缺口（用户明确要求：设计要写注释告诉后续开发）

实测注释行占比：

| 文件 | 行数 | 注释行 | 占比 |
| --- | --- | --- | --- |
| `components/MediaGenerationHistory.tsx` | 1418 | **0** | **0%** |
| `components/MediaGenerationWorkspace.tsx` | 2164 | 8 | 0.4% |
| `domains/workspace/components/AssetLibraryButton.tsx` | 2645 | 9 | 0.3% |
| `pages/ProjectOverview.tsx` | 1987 | 3 | 0.2% |
| **对照** `lib/workflow-node-capabilities.ts` | 443 | 丰富 | ✅ 可作模板 |

`MediaGenerationHistory.tsx` 一个 1418 行的文件、内部 25 个组件（`HistoryImageGrid`、`HistoryGenerationItem`、`HistoryAssetStrip`、`HistoryAssetThumb` 等），**零注释**。后续维护只能靠读实现反推意图。

补注释的规格参照 `lib/workflow-node-capabilities.ts`：写**边界与取舍**，不写「这行在干什么」。具体四类：

1. **文件头**：这个文件是什么、边界在哪、什么不该加进来；
2. **数据表前**：为什么这样组织、加一行意味着什么；
3. **复杂函数前**：为什么这么写（而非怎么做），例如首尾帧为什么不由用户单独上传；
4. **已知陷阱**：例如 A1 那种同名常量并存的风险。

---

## 八、执行顺序（按风险从低到高）

| 顺序 | 动作 | 风险 | 说明 |
| --- | --- | --- | --- |
| 1 | 收敛 A1（删私有表、改引共享表） | 中 | 字段名要映射，需同步改 5 个读取点 |
| 2 | 收敛 A2 / A3（`GenerationWorkspace` 词汇） | 低 | 只换取值来源 |
| 3 | 收敛 A4 / A5 | 低 | 行为等价 |
| 4 | 收敛 A6（`AssetLibraryButton`，保留 `file` 兜底） | 低 | 注意该文件常被并行修改 |
| 5 | 补第七节的注释 | 零 | 只加注释，不动逻辑 |
| 6 | `errorMessage` 全量收敛 | 中 | 单开一次，先核对签名语义 |

每步之后跑 `pnpm lint`、`pnpm format`、`pnpm build` 与相关测试；措辞若有变化，需同步更新断言了这些文案的测试（`useGenerationMessages.test.ts`、`DocumentSectionGenerator.test.tsx`、`AudioGenerationDialog.test.tsx` 等）。

---

## 九、给并行开发者的提醒

本轮排查期间，画布改造（`399853e`、`9695213`）与本文件第二节的模块抽取（`fd91238`）由另一代理并行完成，出现过两件事，值得记下来：

1. 本文档上一版曾列出「待清理的硬编码行号」，在并行提交后全部失效（`NodeConfigPanel.tsx` 甚至被整体删除）。**引用行号时同时写符号名**，不要只写行号。
2. `fd91238` 声称「词汇来自一张表」，但只接通了一个消费者，导致现在**同名两张表并存**。**提交说明要写实际接通了几个调用点**，不要把「建好了表」写成「已统一」。
