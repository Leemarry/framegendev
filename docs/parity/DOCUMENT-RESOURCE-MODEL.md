# 文档资源模型与批量出图 — 完整会话记录

> 记录时间：2026-10-20
> 项目：`E:/AI/framegendev`（官方 MediaGo Drama 0.1.17 复刻）
> 本文性质：**会话实录 + 模型分析**。不是开发日志，不是进度表。
> 功能进度只看 [差距表](GAP.md)；画布节点数据模型看 [工作流数据模型](WORKFLOW-DATA-MODEL.md)；本文只记录「文档资源模型」这条线。

---

## 阅读说明

### 记录格式

每个问题一节，固定四段：

1. **你的原话** —— 逐字保留，不改写
2. **我的思考过程** —— 我这轮实际检索了什么（grep 关键词、读了哪些文件、多少行）、查到了什么、怎么从证据推到结论
3. **我猜测你的顾虑** —— 这是推断，不是你说的；会写清推断依据，也会写清"我可能猜错"的地方
4. **我的回复** —— 当时给你的完整回复，不是摘要

### 证据分层

按项目 GAP.md 的约定，本文所有结论标注证据强度：

| 标记 | 含义 |
| --- | --- |
| 【结构】 | 源码里有对应实现，带 `文件:行号` |
| 【可见】 | 界面/文案/类型定义层面能看到 |
| 【推断】 | 由以上推出来，但没有运行验证 |
| 【待确认】 | 我没核实完，明确标出来 |

### 一条自我约束

凡是我没核实的，一律写【待确认】，不写成结论。这份文档要能被后来人直接当依据用，写错比写少更糟。

---

## 目录

- [问题一：复用性 / 是否要出图 / 批量现状](#问题一)
- [问题二：批量入口放哪里](#问题二)
- [问题三：GPT 先做一部分，你怎么接](#问题三)
- [问题四：参照那个设计稿做](#问题四)
- [问题五：先分析设计稿可执行性](#问题五)
- [问题六：核心不是 UI，H2 = 一个资源合不合理](#问题六)
- [问题七：一个文件当一个道具吗，丹药很多怎么办](#问题七)
- [问题八：那剧本 / 角色 / 场景 / 分镜呢](#问题八)
- [问题九：把规范写成可导入的 skill](#问题九)
- [附录 A：代码事实索引](#附录A)
- [附录 B：你已做的决策](#附录B)
- [附录 C：待确认事项](#附录C)
- [附录 D：收敛建议与实施顺序](#附录D)
- [附录 E：变更记录](#附录E)

---

<a id="问题一"></a>
# 问题一：复用性 / 是否要出图 / 批量现状

## 1.1 你的原话

> 道具  场景  角色  等  他们代码复用性高不高  其次 我需要在 道具  场景  角色 是不是需要生成图片 我打算补加 道具  场景  角色 批量生产图片

一句话里其实有三个问题：

1. 道具 / 场景 / 角色 的代码复用性高不高
2. 这三类是不是需要生成图片（还是只是文本）
3. 打算补加这三类的批量生产图片

## 1.2 这一轮的上下文

这是整段对话的起点。我手上没有任何前置信息，所以第一件事不是回答问题，而是**先把「这三类在代码里到底是什么」查清楚**。如果我直接答"复用性高"，那是空话；必须先找到它们各自的实现点，才能判断是复用还是复制。

## 1.3 我的思考过程

### 第一步：先确认这三类在代码里的存在形态

我用了三组检索：

```
grep "角色|场景|道具|character|scene|prop"  apps/          （523 处匹配，截断到 250）
grep "canGenerateReferenceImage|参考图|reference-image"  apps/workspace/src
glob "**/*.md"（看 docs 分工）
```

为什么用中英双关键词：这个项目 UI 文案是中文、代码标识是英文，只搜一种会漏。比如「角色」在界面上出现，但类型里是 `character`。

**这一步的结论**：这三类不是三套实现，而是**同一个抽象的三个取值**。证据：

- `apps/workspace/src/domains/documents/lib/categories.ts:26-38` —— 一张描述符数组，五类并列：

```ts
export const documentCategoryDescriptors: readonly DocumentCategoryDescriptor[] = [
  { key: "screenplay", label: "剧本", icon: ScrollText, colorVar: "--doc-category-screenplay" },
  { key: "character", label: "角色", icon: UserRound, colorVar: "--doc-category-character" },
  { key: "scene", label: "场景", icon: Clapperboard, colorVar: "--doc-category-scene" },
  { key: "prop", label: "道具", icon: Package, colorVar: "--doc-category-prop" },
  { key: "storyboard", label: "分镜", icon: Film, colorVar: "--doc-category-storyboard" },
  { key: referenceDocumentCategory, label: "资料", icon: FileInput, colorVar: "--doc-category-reference" },
] as const;
```

- `services/server/internal/service/document/document_resources.go:123-130` —— 服务端用同一段代码处理四类：

```go
func isWorkspaceDocumentResourceCategory(category string) bool {
    switch category {
    case "character", "scene", "prop", "storyboard":
        return true
    default:
        return false
    }
}
```

注意这里没有为 character / scene / prop 各写一个分支，而是"这三类 + storyboard 一起过"。所以**解析层是没有复制的**。

### 第二步：那"复用性差"的地方在哪

我没停在"看起来是共用的"。继续搜类型定义，发现同一个「角色/场景/道具/分镜」四元组被重复声明了十几次：

```
grep "\"prop\"|\"storyboard\""  apps/workspace/src      （50 处）
grep "taskTypeForCategory|selectedGenerationResourceDescriptorMap|resourceType:"  （99 处）
```

逐个看下来，手抄的位置是：

| 文件:行号 | 内容 |
| --- | --- |
| `documents/stores/types.ts:45-46` | `DocumentCategory` 联合类型 |
| `documents/lib/categories.ts:26-38` | label / icon / colorVar |
| `generation/lib/selected-resources.ts:10-16` | 又一份 label / icon |
| `workspace/lib/workbench-route.ts:5,11` | `AgentResourceType` + 守卫函数 |
| `api/types/generation.ts:494` | `SelectedGenerationResourceType` |
| `workspace/lib/library-route-state.ts:78-86` | 素材库筛选值 Set |
| `documents/lib/mention-generation-references.ts:40-45` | Set |
| `documents/lib/mention-suggestion.ts:1042-1043` | Set |
| `episode/lib/canvas-graph.ts:121-129` | `referenceKinds` Set |
| `episode/lib/canvas-graph.ts:465-479` | 标签映射表 |
| `generation/lib/prompt-categories.ts:6-18` | `GenerationTaskType` |
| 服务端 `document_resources.go:123-130` | 类别白名单 |
| 服务端 `generation_runtime_tasks.go:619`、`generation_helpers.go:660` | 资源类型解析 |

而且**已经出现文案漂移**：`canvas-graph.ts:468` 写的是

```ts
character: "人物",
```

而其他所有界面都是「角色」。这就是抄副本的典型后果——不是某一次写错，而是第 N 份副本没人同步。

### 第三步：判断"是不是需要出图"

这个问题不能靠主观，我去看这三类的产出物流向哪。查到三处：

1. `WritingEditor.tsx:183-192` —— 正文里可以对一个段落触发图片生成：
```ts
const openSectionGeneration = useCallback(
  (section: MarkdownSectionContext) => {
    openGenerationDialog({ kind: "image", projectId: projectId || undefined, section });
  }, [openGenerationDialog, projectId]);
```

2. `episode/lib/canvas-generation.ts:16-32` —— 画布上每个参考图节点，会去文档里取出对应段落，还原成生成上下文（`createReferenceImageGenerationSection`）。

3. `document_resources.go:101-117` —— 资源记录里带 `CanGenerate: strings.TrimSpace(prompt) != ""`。

所以链路是：**段落正文 = 提示词 → 生成图 → 成为该段落的参考图 → 被分镜/视频当参考素材用**。这三类必然要出图，否则链路断了。

### 第四步：判断"批量是否已经有了"

这一步是我当时最想确认的，因为如果已经有，我要说的是"怎么复用"，而不是"怎么做"。

搜 `批量`：

```
grep "批量"  apps/workspace/src   （33 处）
```

命中 `pages/ProjectOverview.tsx` 里的：

```ts
const openImageGenerationBatch = useCallback((resources: WorkspaceDocumentResource[]) => {
  if (resources.length === 0) return;
  setBatchGenerationDialog({ kind: "image", resources });
}, []);
```

以及 `:733-741`：

```tsx
<BatchSelectionToolbar
  allSelected={allSelectableResourcesSelected}
  generateLabel="批量生成图片"
  selectedCount={selectedResources.length}
  totalCount={selectableResources.length}
  ...
/>
```

再顺着看提交逻辑 `:403-487 confirmBatchGeneration`，它调 `sendGenerationBatch(...)` → `POST /generation/batches`。

**结论：批量出图已经能跑了。** 但有个要紧细节：这些实现全是 `ProjectOverview.tsx` 的**文件内私有成员**，没有导出。谁要用第二次，只能复制。

### 第五步：判断结果怎么回到段落上

我担心的是"批量生成完了，图怎么知道属于哪个段落"。查回写：

`services/server/internal/service/generation/generation_tasks_service.go:1003-1026`

```go
// 统一「最新一次生成的第一张即已选」：每次生成完成先清掉该 section+kind 的旧选中
// （复用手动选中路径的替换逻辑，含把旧任务的 asset.Selected 回置），再选本次第一张。
clearModel := domain.ProjectSelectedAssetModel{
    ProjectID:        GenerationProjectIDForRequest(task.ProjectID, ""),
    ResourceType:     generationTaskResourceType(*task),
    ResourceID:       domain.StringPtr(strings.TrimSpace(task.SectionID)),
    SourceDocumentID: domain.StringPtr(strings.TrimSpace(task.DocumentID)),
}
if err := service.clearProjectSelectedAssetRowsForResourceKindLocked(clearModel, task.Kind); err != nil { ... }
task.Assets[assetIndex].Selected = true
```

所以批量生成完成后，**每段的第一张会自动成为该段落的"已选图"**，单张和批量共用这一条路。

### 我考虑过但否掉的答法

- ❌ "复用性很高，可以直接加" —— 忽略了对复制清单的风险，加批量会变成第 11 份副本
- ❌ "需要重构成统一类型再动手" —— 过度，用户要的是补功能，不是重构；而且一次改动只解决一个问题
- ✅ 分层回答：类型/流程层高，清单层差；批量已存在但私有；先抽私有实现再加新入口

## 1.4 我猜测你的顾虑

| 我猜你在担心 | 我的推断依据 | 我可能猜错的地方 |
| --- | --- | --- |
| 怕同一套功能为三类各写一遍，以后改一处漏两处 | 项目 AGENTS.md 明写「不打补丁」「同类问题第二次出现时停下」；且此前真实发生过候选资产丢失事故 | 你可能只是想知道"能不能直接抄现成的"，不关心重构 |
| 不确定这三类在链路里是"要出图的资产"还是"只提供文本" | 这三类文档在界面上只有文本，没看到产物区 | 你可能早就清楚要出图，问只是为了确认优先级 |
| 想加批量但不想先做大重构 | 你的措辞是"补加"，不是"重构" | 你可能其实愿意顺带重构，只要交代清楚 |

## 1.5 我的回复（完整）

> 我把角色/场景/道具相关代码全查了一遍。先给结论，再给方案。
>
> ## 1. 复用性：类型层和流程层高，清单层不高
>
> **做得对的部分（复用足够）**
>
> | 环节 | 唯一实现 |
> |---|---|
> | 文档→资源的解析 | 服务端 `document_resources.go` 一份，四类共用一条解析流程（`isWorkspaceDocumentResourceCategory` 只判分类，逻辑共享）|
> | 资源数据模型 | `WorkspaceDocumentResource`（`workspace/api/workspace.ts:101`）一套 |
> | 卡片 UI | `DocumentResourceCard` / `DocumentResourcesDialog`，按 `resourceType` 过滤，不为类别写分支 |
> | 生成与批量 | `BatchGenerationSettingsDialog` + `POST /generation/batches`（上限 50 项，并发 3）|
> | 结果回写 | `applyDefaultSelectedAssetLocked`（`generation_tasks_service.go:1003`）：生成完第一张自动成为该 section 的已选图，单张和批量共用 |
>
> 所以「加道具批量出图」不需要新写一套生成逻辑——这是好消息。
>
> **问题在清单层：同一份「角色/场景/道具」被抄了约 10 处**
>
> （列出 §1.3 第二步那 10 条，带行号）
>
> **已经出现不一致**：画布上 `character` 标签是「人物」，其余界面全是「角色」（`canvas-graph.ts:468`）。按 AGENTS.md 的「唯一事实源」，这是下次改动前该顺手收敛的地雷，但不值得为它停下来做全量重构。
>
> ## 2. 是不是要生成图片：要，而且已经有一处批量
>
> 角色/场景/道具的 section 正文就是提示词，官方链路是 **section → 参考图 → 分镜/视频的参考素材**，所以这三类都需要出图。现状：
>
> - 单张入口有三个：项目概览「角色·图片」弹窗卡片、正文 @提及悬浮框「生成参考图」、画布 `reference-image` 节点
> - **批量已存在**：项目概览的资源弹窗已支持多选 + 「批量生成图片」（`ProjectOverview.tsx:374/735`），走批量接口，有完整测试
>
> GAP.md:220 那条「文档资源批量生成 ❌」，指的是**文档工作区内资源预览栏**那一处（`StoryboardTimelinePanel` / `ProjectAssetPreviewPane`），不是项目概览。所以「补加批量」要补到哪一处，需要你定。
>
> ## 3. 建议的做法（不新增分支）
>
> 1. 先把 `ProjectOverview.tsx` 里那三段抽到 `domains/generation/lib/`：`overviewBatchGenerationItems`、`generationBatchRequestForSection`、`batchMentionReferenceInputs`（约 100 行，现在只服务概览）
> 2. 目标入口只做两件事：取 `GET /projects/{id}/workspace/resources` 拿资源、调抽出来的函数组包、`sendGenerationBatch`
> 3. 三类资源用 `type` 字段过滤，不写 `category === ...` 分支
> 4. 顺手把 `canvas-graph.ts` 那套自建标签表并进 `categories.ts`，消除「人物/角色」漂移
>
> 不动持久化结构，不碰 `WorkflowNode.data`，风险低。

## 1.6 这一轮之后我问你的问题

我问了两个选择题：

1. 「批量生产图片」补在哪个入口？
   - 文档工作区资源预览栏（推荐）
   - 项目概览资源弹窗增强
   - 素材库批量操作面板
   - 时间线/分镜右侧资源栏
2. 是否先做清单收敛（唯一事实源）再动批量？

你的回答见 [问题二](#问题二)。

---

<a id="问题二"></a>
# 问题二：批量入口放哪里

## 2.1 你的原话

> 文档工作区资源预览栏（推荐）

## 2.2 这一轮的上下文

这只是个选择题的答复，但它直接改变了后续所有分析的对象。如果选"项目概览增强"，那我后面讨论的都是 `ProjectOverview.tsx`；选"文档工作区资源预览栏"，讨论对象就变成了 `WritingWorkspace` / `StoryboardTimelinePanel` 那条线——完全不同的一套文件。

## 2.3 我的思考过程

拿到答案后我做的第一件事是**去看那块面板到底长什么样、能放多少东西**。因为"资源预览栏"这个名字听起来像是已经有一列资源卡片、只差一个批量按钮。查完发现不是。

三处证据：

**① 入口按钮只在分镜文档出现** —— `DocumentHeaderActions.tsx:63-76`：

```tsx
{activeDocument.category === "storyboard" &&
 params.get("projectId") === projectId &&
 params.get("documentId") === activeDocument.id ? (
   <button
     type="button"
     className="project-header-icon"
     aria-label={resourcesOpen ? "关闭资源栏" : "打开资源栏"}
     ...
   >
     <PanelRight />
   </button>
 ) : null}
```

**② 面板开关同样限定分镜** —— `WritingWorkspace.tsx:38`：

```ts
const resourcesOpen = storyboard && !timeline && params.get("resourcePanel") === "open";
```

**③ 面板内容根本不是资源列表** —— `StoryboardTimelinePanel.tsx`（252 行），整个文件只做一件事：拉 `getWorkspaceResolvedEpisode`，然后按分镜组列出「画面 / 旁白 / 字幕」的文字摘要：

```tsx
<aside aria-label="分镜资源栏" ...>
  <h2>分镜资源</h2>
  ...
  {previewTrackTypes.map((type) => (
    <TrackSummary key={type} clip={clipsByTrack[type]} type={type} />
  ))}
</aside>
```

没有任何图片卡片、没有生成按钮、没有多选、没有勾选。

**所以结论是反直觉的**：这个入口不是"缺一个批量按钮"，而是**整块资源列表都不存在**。用户选的那个位置，恰好是 GAP.md 里标 L/❌ 的那个位置。

我去对了 GAP：

- `GAP.md:158`：资源预览栏 —— 缺批次操作按钮组、空态文案、拖拽调宽 —— S 🟡
- `GAP.md:220`：文档资源批量生成 —— 现状"无" —— L ❌

两条都是 ❌/🟡，说明官方这个面板我们确实没做。

## 2.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 批量应该发生在"真正写文字的地方"，不是绕到项目概览再点一次 | 官方原型把「全选 + 批量生成」放在编辑器工具栏正上方，不在弹窗 | 你可能只是觉得"预览栏"这个词最接近设计稿 |
| 项目概览那条路已经有了，再做一遍是重复劳动 | 我上一轮已经告诉你概览有批量 | 你可能更在意"用户从哪进得来"而不是"少写代码" |

## 2.5 我的回复（完整）

> 明白了。入口定为**文档工作区资源预览栏**，且你已安排 GPT 先做一部分。我先核实那块面板的实际结构和边界，好给出不冲突的分工。
>
> （核实后）
>
> 我已核实完了。这块比「加个批量按钮」大一些，先说清现状，因为分工要基于这个事实来定。
>
> ## 关键现状：文档工作区的资源栏还不是资源列表
>
> - `DocumentHeaderActions.tsx:63` —— 「资源栏」按钮只在 **分镜文档** 显示；角色/场景/道具文档没有入口
> - `WritingWorkspace.tsx:38` —— `resourcesOpen` 同样限定 `storyboard`
> - `StoryboardTimelinePanel.tsx` —— 面板内容是 episode 分镜组的**文字摘要**（画面/旁白/字幕），没有图片卡片、没有生成按钮、没有多选
>
> 也就是说：官方 `resourcePreview` 那种「文档里的角色/场景/道具图卡片 + 批量操作」，我们现在**整块都还没有**，GAP.md:158/220 记的 ❌ 就是这个。批量按钮只是最后一块。
>
> ## 复用性：能复用，但目标被锁在 ProjectOverview 内部
>
> 需要的东西其实都写好了，只是全是 `ProjectOverview.tsx` 的文件内私有成员，没有导出：
>
> | 要复用的 | 现在位置 | 状态 |
> |---|---|---|
> | `DocumentResourceCard` | `ProjectOverview.tsx:776` | 私有 |
> | `BatchSelectionToolbar` | 同文件 | 私有 |
> | `DocumentResourcesDialog`（弹窗壳+多选+状态） | `ProjectOverview.tsx:604` | 私有 |
> | `overviewBatchGenerationItems` | `ProjectOverview.tsx:1824` | 私有 |
> | `generationBatchRequestForSection` | `ProjectOverview.tsx:1867` | 私有 |
> | `batchMentionReferenceInputs` / `generationBatchNotificationTarget` | `ProjectOverview.tsx:1923/1968` | 私有 |
>
> 所以正确顺序是 **先抽出来 → 再让新面板复用**，否则就是把这一套复制第 2 份。
>
> ## 分工建议（GPT 先做搬运，我做新面板）
>
> **GPT 负责（纯搬运，行为零变化，风险最低）**
>
> 1. 新建 `domains/generation/lib/section-batch-requests.ts`，把 `overviewBatchGenerationItems`（改名为 `sectionBatchGenerationItems`）、`generationBatchRequestForSection`、`batchGenerationReferences`、`batchMentionReferenceInputs`、`generationBatchNotificationTarget`、`isFailedGenerationBatchStatus` 原样搬过去并导出
> 2. 新建 `domains/documents/components/DocumentResourceCards.tsx`，搬 `DocumentResourceCard` + `BatchSelectionToolbar` 并导出
> 3. 新建 `domains/documents/components/DocumentResourcesDialog.tsx`，搬 `DocumentResourcesDialog` 并导出
> 4. `ProjectOverview.tsx` 改成 import 这几个，删掉本地副本
> 5. 验收：`pnpm lint && pnpm format && pnpm build`，且 `ProjectOverview.test.tsx` 全绿、diff 里没有逻辑改动
>
> **我负责（GPT 完成后接手）**
>
> 6. `domains/documents/hooks/useDocumentResources.ts`：按 `projectId` 拉 `GET /projects/{id}/workspace/resources`，按 `documentId` 过滤，返回 `resources/isLoading/error/mutate`
> 7. 新建 `DocumentResourcePreviewPanel.tsx`：资源卡片列表 → 多选 → `sectionBatchGenerationItems` → `sendGenerationBatch` → `markGenerating/markFailed` → 5s 轮询刷新，结果按服务端 `applyDefaultSelectedAssetLocked` 自动回选
> 8. 放宽入口：`DocumentHeaderActions.tsx:63` 和 `WritingWorkspace.tsx:38` 去掉 storyboard 限定；分镜文档保留现有「分镜资源」摘要，跟通用资源列表并列
> 9. 补 `DocumentResourcePreviewPanel.test.tsx`（多选、空态、批量提交、失败态），回填 GAP.md:158/220
>
> 这样两边不会碰同一个文件，GPT 的全部改动都在「搬家」，我这边全部是新增文件 + 两处一行条件放宽。

## 2.6 这一轮的遗留

第 2 问的另一个选择题（是否先收敛清单）你没有直接答，而是在问题三里用"让 GPT 先做一部分"回应了。所以"先收敛还是先加批量"这件事一直悬着，到问题六才被彻底改变——因为你把话题从 UI 拉到了数据模型。

---

<a id="问题三"></a>
# 问题三：GPT 先做一部分，你怎么接

## 3.1 你的原话

> 在你前面 我会让gtp 先做一部分 你在弄

## 3.2 这一轮的上下文

我在上一轮刚给了"GPT 搬家 / 我做新面板"的分工。你的回答等于说：顺序按这个走，但 GPT 具体做什么，你另有安排。

## 3.3 我的思考过程

这句话里最关键的信息不是"GPT 先做"，而是**"在你前面"**——意味着 GPT 的产出会成为我的输入，我不能假设自己从零开始。

由此我推出两个必须马上解决的风险：

**风险一：两边各写一份状态。** 编辑器侧要记"哪些段落被勾选了"，结果面板侧要读这份勾选结果。如果两边各自 useState，必然对不上。

**风险二：两边改同一个文件。** 这是更硬的问题。我当时列出的文件清单：

- 编辑器侧必然要动：`MarkdownHybridEditor.tsx`、`WritingEditor.tsx`
- 结果面板侧必然要动：`WritingWorkspace.tsx`（挂载点）

如果 GPT 做了整块编辑器闭环，他很可能顺手把挂载也做了，那我再接就会撞车。

所以我要在"先说清楚"和"不要越权安排别人"之间找平衡。我的做法是：给出**接口约定**（一个共享 store），并明确我只动哪些文件。

**为什么想到 store 而不是 props 上提**：查了项目的状态约定，`docs/dev/frontend/state-management.md` 存在，且 `stores/` 目录下大量 zustand slice（`media-generation.ts`、`batch-generation-settings.ts`）。勾选状态是"跨组件、跨面板、按文档隔离"的典型场景，props 上提要穿过 `WritingWorkspace → WritingEditor → MarkdownHybridEditor` 三层，而且结果面板不在同一条 props 链上，所以 store 是合项目约定且成本最低的选择。

## 3.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 两边并行但别互相踩文件 | 你专门交代"在你前面"，说明在意顺序 | 你可能只是告知进度，没想接口问题 |
| 不要因为等 GPT 就停下 | 你用了"你在弄"，语气是让我接上 | —— |
| 担心我推倒 GPT 的成果重写 | 我上一轮强调了"不复制第 2 份" | —— |

## 3.5 我的回复（完整）

> 明白了：入口定为**文档工作区资源预览栏**，且你已安排 GPT 先做一部分。我先确认那块面板的实际结构和边界，好给出不冲突的分工。
>
> （接着给出上节 2.5 的完整分工）
>
> 但这里有个必须留意的点：**"勾选状态"是两边共享的数据**。编辑器侧写入、结果面板侧读取，如果两边各写一份 state，就会变成两个真相，最后一定对不上。
>
> 所以建议顺序调整一下：
>
> 1. 我先落一个共享 store（`domains/documents/stores/section-batch.ts`，约 40 行：`documentId` / `checkedBlockIds` / `generatingBlockIds`），不改任何现有文件
> 2. GPT 做编辑器侧，直接 import 这个 store
> 3. 我做结果侧，也 import 这个 store
>
> 这样接口只有一处定义，两边都不会重复实现。

## 3.6 这一轮的遗留

我把"要不要我先落 store"做成了选择题问你。你的回答在问题五出现了，而且是**否决**——你要我先分析设计稿。

---

<a id="问题四"></a>
# 问题四：参照那个设计稿做

## 4.1 你的原话

> 做一个批量生产图片的 就是在道具和角色 添加一个批量生产图片的  如代码E:\Amireux\Downloads\Image Generation UI Design

## 4.2 这一轮的上下文

这是对话的转折点。在此之前我以为目标是"在文档工作区加一个资源列表 + 批量按钮"；你给了设计稿路径之后，我才知道有具体形态要求，而且范围明确是**道具和角色**。

## 4.3 我的思考过程

### 第一步：先看这个目录是什么

```
Get-ChildItem -Recurse -File "E:\Amireux\Downloads\Image Generation UI Design"
```

结果：只有 `src/App.tsx`（22434 字节）、`src/index.css`（19465 字节）、`public/coin-pouch.png`，外加 Figma Make 的脚手架文件（`.figma/make/*`）。**单文件原型，不是可运行的产品代码**，只有 UI 结构和交互，没有后端、没有真实数据。

这个判断很重要：参考稿只能提供**交互形态**，不能提供实现，所有数据接线都得我们自己来。

### 第二步：通读 App.tsx（479 行）

读出来的结构：

| 区域 | 组件 | 关键行为 |
| --- | --- | --- |
| 左侧 | `Sidebar` + `navGroups`（`:70-75`） | 剧本/角色/场景/道具 四组，条目如「主角 · 林默」「金币钱袋」 |
| 中间 | `Editor` → `MarkdownBlock`（`:137-175`） | 每个 H2 是一个 block，带勾选框 |
| 段落勾选 | `paragraph-check`（`:166-168`） | title 在「加入批量生成 / 取消批量生成」之间切 |
| 段落菜单 | `BlockMenu`（`:120-135`） | 「基于当前段落生成图片 / 使用标题与正文作为提示词」 |
| 工具栏 | `document-batch-actions`（`:221-228`） | 「全选」+「批量生成 {N}」，禁用条件 `!checked.length \|\| generating.length > 0` |
| 右侧 | `AssetPanel`（`:323-371`） | 标题「段落图片 / 生成结果 N」，空态「还没有可生成的资源」 |
| 结果卡 | `ResultCard`（`:249-321`） | 版本 N/M、缩略版本切换、设为主图、重新生成 |
| 重新生成 | `:293-317` | 关联段落 pill + 补充修改要求 + 保持当前构图/保留历史版本 |
| 连线 | `ConnectorOverlay`（`:382-436`） | 段落锚点 ↔ 结果卡片画贝塞尔曲线 |

### 第三步：从原型里抠出一个关键事实

看顶栏文案：

```tsx
<div><strong>摆烂修仙记</strong><span className="slash">/</span><span>道具设定</span></div>
```

再看正文，是三个并列的 H2：

```tsx
<MarkdownBlock id={0} title="金币钱袋" ...>栗褐色软皮钱袋...</MarkdownBlock>
<MarkdownBlock id={1} title="金币钱袋｜收紧袋口" ...>袋口略微敞开...</MarkdownBlock>
<MarkdownBlock id={2} title="测灵珠" ...>完好状态的莹白透明水晶球...</MarkdownBlock>
```

而左侧栏把「金币钱袋」「测灵珠」列成了导航条目。

**这说明：一个「道具设定」文档里装着多个道具，侧栏条目是从 H2 派生的视图，不是三个文件。** 这个事实后来直接回答了你的问题七。

### 第四步：对着我们的代码，逐个判可行性

我把原型每个元素往现有代码上对，同时判"能不能照做"：

| 原型元素 | 我们的落点 | 判定 |
| --- | --- | --- |
| H2 段落 = 资源 | 服务端已按 H2 解析 | ✅ |
| 段落勾选框 | 无 | ⚠️ 这里有坑，见下 |
| 段落菜单生成 | `openSectionGeneration` 已有同款行为 | 🟡 行为复用、UI 新做 |
| 全选 + 批量 N | `BatchSelectionToolbar` 私有 | 🟡 先搬家 |
| 结果面板 + 版本 | `getGenerationTasks` 可拉全量后按 sectionId 分组 | ✅ 纯前端 |
| 设为主图 | `PUT /generation/selected-assets` 已有 | ✅ 但语义冲突 |
| 保持当前构图 | 依赖 `supportsReferenceUrls` | 🟡 非全路由支持 |

### 第五步：找出那个"坑"

原型把勾选框直接渲染在段落标题前。如果我们照做，最省事的实现是把勾选状态写进 markdown（比如 `- [ ]` 或 HTML 标记）。我去验证这么做会怎样：

**① 前端会整篇存回服务端** —— `WritingEditor.tsx:301`：

```tsx
onChange={(content) => updateDocumentContent(activeDocument.id, content)}
```

编辑器序列化什么，就存什么。

**② 服务端会把标记当提示词** —— `document_resources.go:224-237`：

```go
func workspaceDocumentResourcePrompt(markdown string, fallbackTitle string) string {
    promptLines := []string{}
    for _, line := range strings.Split(stripWorkspaceDocumentResourceSectionIDCommentLines(markdown), "\n") {
        if _, _, ok := workspaceMarkdownImageFromLine(strings.TrimSpace(line)); ok {
            continue      // 只跳过图片行
        }
        promptLines = append(promptLines, line)
    }
    ...
}
```

只跳过图片行和 `<!-- section-id -->`，**勾选标记会被原样拼进 prompt 发给模型**，也会进 `plainText`/摘要/`assetTitle`。

这就踩了 AGENTS.md「用户数据第一」里最硬的一条：代码可以改，用户的正文不能被我塞东西进去。

**③ 所以正确解只有一个**：用 ProseMirror 的 widget decoration 挂纯视图控件，勾选集合存外部 store。项目里已经有同类实现可参考——`tiptap/section-images.ts`（段落图片占位处理）、`tiptap/storage.ts`（`InlineDecorationRange`），说明这条技术路线在本仓库是走通过的，不是新引入。

### 第六步：找原型没覆盖、但我们必须处理的

逐个对照服务端能力，发现原型缺 5 件事：

1. **逐项失败**：`generation_batch.go:82-101` 会把批次聚合出 `partial`，每项带 `Error`，但原型只有「已完成」一种状态
2. **50 项上限**：`maxGenerationBatchItems = 50`，原型没有分批/截断概念
3. **批次级进度**：原型只有卡片级 `generating`，真实进度要靠轮询 `GET /generation/batches/:batchId/tasks`
4. **未保存/冲突时禁止批量**：`WritingWorkspace.tsx:36`、`StoryboardTimelinePanel.tsx:71` 都有 `unsafeDraft` 约定，新面板必须遵守
5. **两种空态**：无 H2 vs 有 H2 但正文空（`CanGenerate=false`），原型只有一种

### 我考虑过但否掉的答法

- ❌ "照设计稿做，可以做" —— 没指出勾选框会污染用户数据这个硬伤
- ❌ "设计稿不可行，要改" —— 过度否定，70% 是能直接做的
- ✅ 分三档：直接可做 / 需改造 / 不可照做，并给出每档的证据

## 4.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 怕我自由发挥，做出来和预期不一样 | 你直接给了具体目录路径，这在前面几轮没有过 | —— |
| 怕我照抄原型导致做出跑不起来的 UI | 原型是纯前端 mock，没有后端；而我们有真实批量接口 | 你可能认为原型已经验证过交互，照做风险低 |
| 关注范围只在道具和角色 | 你明确说"就是在道具和角色" | 你可能只是举例，场景/分镜同理 |

## 4.5 我的回复（完整）

> 我先读一下这个设计（免得我后面接的活儿和它撞车）。
>
> （读完）
>
> 这个设计比我之前的判断更具体，我需要修正一下方案。先确认服务端能不能支撑它要的「版本切换、设为主图」。
>
> （核实后，给出完整的可执行性分析——即问题五的回复，因为你在下一轮要求我专门分析）
>
> **结论：可执行，但不能照抄。** 大约 70% 能直接接到现有代码上，3 处必须偏离设计稿，5 件事设计稿没有但我们必须有。规模 M–L，最大风险在「段落级勾选框」。
>
> （逐块可行性表略，见问题五）

## 4.6 这一轮的遗留

你把我的方案讨论直接打断了，见问题五。

---

<a id="问题五"></a>
# 问题五：先分析设计稿可执行性

## 5.1 你的原话

> 你先分析这个设计稿的可执行性呀

以及同一轮的选择题答复：

> 批量直接用记忆设置，不弹窗（推荐）

补充说明：

> 先分析设计稿 我后面会让你继续工作 你在弄

## 5.2 这一轮的上下文

这一轮我原本在推"先落一个共享 store 再让 GPT 开工"。你直接否掉，要求先分析设计稿。这是整段对话里第一次明确的流程干预。

## 5.3 我的思考过程

### 先读懂你这句话在纠正什么

"可执行性"三个字很具体：不是"好不好看"，也不是"要不要做"，而是**这个设计在我们的代码里能不能落地、哪里会卡**。所以我这轮不能再谈分工顺序，必须只谈技术可行性。

我同时注意到你选了"批量直接用记忆设置，不弹窗"——这说明你已经默认这件事会做，只是想知道障碍在哪。

### 补充核实：版本和主图，服务端支撑得住吗

因为设计稿有「版本 N / M」和「设为主图」，这是原型里最"重"的两个功能，我优先验证它们。

**① 历史任务能不能按段落拿到** —— 查 `ListGenerationTasks`（`generation_runtime_tasks.go:300-382`）：

支持的过滤条件是 `batchId / kind / conversationId / projectId / scopeId`，**不支持 sectionId / documentId**。

那怎么按段落聚合？看前端调用方式：`ProjectOverview.tsx:197-199`

```ts
const { data: imageTaskData } = useSWR(
  projectId ? generationTasksQueryKey(null, "image", projectGenerationScopeId, projectId) : null,
  () => getGenerationTasks(null, "image", projectGenerationScopeId, projectId),
```

是**拉整个项目的 image 任务**，前端再过滤。而 `getGenerationTasks`（`api/generation.ts:260-284`）不传 limit：

```ts
const response = await httpClient.get<GenerationTasksResponse>(path, {
  params: {
    ...(kind ? { kind } : {}),
    ...(normalizedProjectId ? { projectId: normalizedProjectId } : {}),
  },
});
```

服务端 `generation_tasks_service.go:1162-1164` 直接透传：

```go
func generationTaskListOptions(limit int, offset int) repository.GenerationTaskListOptions {
    return repository.GenerationTaskListOptions{Limit: limit, Offset: offset}
}
```

→ **无 limit = 全量**。所以版本不会因为分页被截断。代价是 payload 随历史增长。

**② 任务记录里有段落和资产吗** —— 查类型 `api/types/generation.ts`：`documentId`、`sectionId`、`assets: GenerationAsset[]`（含 `selected?`、`assetIndex?`）都在。

**③ 能不能切主图** —— `PUT /generation/selected-assets`（`UpdateSelectedGenerationAsset`，服务端 `generation_tasks_service.go:1778-1875` 一带）支持按 `taskId` + `assetIndex` 设置选中。

→ 结论：**版本聚合和主图切换都是纯前端能做的事，不需要新接口。** 这给了"可执行"的底气。

### 找到了"不可照抄"的三处

**第一处（最硬的）：勾选状态不能进文档**

这个在问题四已经查清（`updateDocumentContent` + `workspaceDocumentResourcePrompt` 不过滤标记），这里不再展开，但它是整份分析里风险最高的点。

我额外确认了技术可行性：`tiptap/section-images.ts:1-2`

```ts
const sectionImagePlaceholderAltPrefix = "mediago-drama-section-image-pending:";
const legacySectionImagePlaceholderAltPrefix = "media-cli-section-image-pending:";
```

说明项目已经用"约定前缀 + 过滤"处理过类似的"编辑器里的辅助标记"问题，而且 `document_resources.go:275-288 workspaceMarkdownImageFromLine` 会识别这个前缀并跳过。**这条路是走通过的**，不是新发明。

**第二处：「批量不弹窗」有首次运行的坑**

查 `useBatchGenerationSettingsPreferenceStore` 的读取方式（`useGenerationSettingsForm.ts:102-105`）：

```ts
const storedSettings = useBatchGenerationSettingsPreferenceStore(
```

而 store 定义 `batch-generation-settings.ts:48-52` 的初始值是 `readLegacyBatchGenerationSettings()`，首次安装是空。

→ 空设置直接静默提交，就没有 `route.id` / `model` / `params`，批量会**整批失败**。这不是设计问题，是数据初值问题。

我给的方案是"有记忆就直跑，无记忆回退弹一次"——注意这不违背你的"不弹窗"决定，因为它是空值分支，不是常态。

**第三处：主图会被自动覆盖**

`applyDefaultSelectedAssetLocked`（`generation_tasks_service.go:1003`）每次生成完成都清旧选中。所以设计稿的「设为主图」如果是长期语义，就会失效。

我特意查了这套逻辑为什么这么写，注释说得很清楚：

```go
// 统一「最新一次生成的第一张即已选」：每次生成完成先清掉该 section+kind 的旧选中
// （复用手动选中路径的替换逻辑，含把旧任务的 asset.Selected 回置），再选本次第一张。
```

这是**刻意设计**，不是 bug。所以不能随手改，要么接受"每次生成重置主图"，要么加显式开关。

### 补齐原型缺的 5 件事

（见 4.3 第六步，此处我按"必须补"整理成清单并给了依据）

### 我的风险排序依据

- 高：段落勾选 UI —— 因为要在 ProseMirror 文档位置上挂 React 控件，且不能污染序列化
- 中：版本/主图 —— 逻辑不复杂，但语义（覆盖）需要产品决策
- 低：工具栏、面板、批量提交、连线 —— 都是常规 React + 已有接口

## 5.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 已经安排 GPT 动手了，怕我这边给的方向和 GPT 做的冲突 | "我后面会让你继续工作"说明你在排队，不是暂停 | —— |
| 想先知道会不会白做 | 你说"可执行性"，关注的是"能不能落地" | 你可能还想听"值不值得做" |
| 不想我拿方案讨论拖着不干活 | 你连说两次"先分析" | —— |

## 5.5 我的回复（完整）

> # 设计稿可行性分析
>
> **结论：可执行，但不能照抄。** 大约 70% 能直接接到现有代码上，3 处必须偏离设计稿，5 件事设计稿没有但我们必须处理。规模 M–L，最大风险在「段落级勾选框」。
>
> ## 一、逐块可行性
>
> | 设计稿元素 | 我们的落点 | 判定 |
> |---|---|---|
> | 左侧 剧本/角色/场景/道具 树 | `ProjectNavigator` + `categories.ts` 已有 | ✅ 直接可用 |
> | H2 段落 = 一个资源 | 服务端 `document_resources.go` 已按 `headingLevel=2` 解析，`blockId` 唯一 | ✅ 天然对齐 |
> | 段落 checkbox「加入批量生成」 | 无，需在 TipTap 里做 | ⚠️ **最高风险，见下** |
> | 段落菜单「基于当前段落生成图片」 | `WritingEditor.tsx:183 openSectionGeneration` 已有同款行为 | 🟡 行为复用，菜单 UI 新做 |
> | 工具栏「全选 + 批量生成 N」 | `BatchSelectionToolbar` + `generationBatchRequestForSection`（现为 `ProjectOverview.tsx` 私有，需先抽出） | 🟡 复用，先搬家 |
> | 右侧结果面板 | 需新建 | 🟡 可做 |
> | `版本 N / M` | `getGenerationTasks` 全量拉项目内 image 任务，按 `task.sectionId` 分组、`task.assets` 即版本；无需新接口 | ✅ 纯前端 |
> | `设为主图` | `PUT /generation/selected-assets` 已存在 | ✅ 可做，但有语义冲突 |
> | `重新生成` + 补充要求 | `promptSupplements` 已有 | ✅ |
> | `保持当前构图` | 图生图，依赖路由 `supportsReferenceUrls` | 🟡 非全路由支持，需降级 |
> | 段落 ↔ 卡片连线 | 复用 `WritingEditor` 里 `buildCommentMarkers` 的测量套路 | 🟡 纯装饰，建议后置 |
>
> ## 二、必须偏离设计稿的 3 处
>
> ### 1. 勾选状态绝不能写进文档（硬约束）
>
> 设计稿把 checkbox 放在段落标题前，如果照字面实现——无论是插入 `- [ ]` 任务列表，还是插入 HTML 标记——都会出问题：
>
> - `updateDocumentContent` 会把编辑器序列化后整篇存到服务端，等于往用户正文里塞了内容
> - `document_resources.go:224 workspaceDocumentResourcePrompt` 只过滤图片行和 `<!-- section-id -->`，**不过滤勾选标记**，于是 `- [ ]` 会被当成提示词一起发给模型
> - `plainText`（摘要、卡片文案、`assetTitle`）同样被污染
>
> 正确做法：用 ProseMirror 的 **widget decoration** 挂纯视图控件，勾选集合存在编辑器外的 store 里。这样文档内容零变化，服务端解析零影响。项目里已有可参考的实现：`tiptap/section-images.ts` 的占位图处理、`tiptap/storage.ts` 的 `InlineDecorationRange`。
>
> 这块是整份设计里技术难度最高、也最容易被做错的地方。
>
> ### 2. 「批量不弹窗」需要首次运行兜底
>
> 你选了「直接用记忆设置」。但 `useBatchGenerationSettingsPreferenceStore` 首次安装是空的，此时静默提交会**没有模型路由**，批量直接全失败。
>
> 建议：有记忆就直跑，无记忆时回退弹一次设置窗（一次性，之后不再打扰）。这不是推翻决定，是补一个空值分支。
>
> ### 3. 「主图」和现有自动选中逻辑冲突
>
> `generation_tasks_service.go:1003 applyDefaultSelectedAssetLocked` 的行为是：**每次生成成功都清掉该段落旧的主图，把本次第一张设为主图**。
>
> 设计稿的「设为主图」暗示用户手动决定且长期有效。两者对不上：
>
> - 历史版本不会丢（task assets 保留），所以「保留历史版本」天然成立
> - 但用户手选的主图，下次重新生成就被顶掉
>
> 两条路：第一版把「主图」降级为「本次选用图」并在面板提示；或请求里加 `autoSelect: false`——这是**唯一需要动服务端**的点，会牵出请求字段、迁移和测试。
>
> ## 三、设计稿没有、我们必须补的 5 件事
>
> 1. **逐项失败**：服务端批量返回 `partial` + 每项 `error`（`generation_batch.go:76-101`），设计稿只有「已完成」一种状态。面板必须有失败卡片 + 重试。
> 2. **50 项上限**：`maxGenerationBatchItems = 50`。勾选超过 50 要分批或截断并提示。
> 3. **批次级进度**：设计稿只有 `generating` 标记。真实进度要靠轮询 `GET /generation/batches/{id}/tasks`（现有 `refetchInterval` 套路可复用）。
> 4. **未保存/冲突时禁止批量**：`WritingWorkspace.tsx:36` 和 `StoryboardTimelinePanel.tsx:71` 都有 `unsafeDraft` 约定，新面板必须遵守，否则会拿旧正文出图。
> 5. **空态要分两种**：文档没有 H2（`还没有可生成的资源`）vs 有 H2 但正文为空（`canGenerate=false`，服务端已给这个字段）。
>
> ## 四、规模与风险
>
> | 块 | 规模 | 风险 |
> |---|---|---|
> | 段落勾选 UI（TipTap widget decoration） | M–L | **高** |
> | 段落菜单「基于当前段落生成图片」 | S | 低 |
> | 工具栏 全选 + 批量生成 | S | 低 |
> | 右侧结果面板 + 版本/主图 | M | 中（自动覆盖语义） |
> | 逐项失败 / 上限 / 进度 | M | 低 |
> | 连线装饰 | S | 低（可后置） |
> | 测试 | M | — |
>
> **另外必须先做一步**：把 `ProjectOverview.tsx` 里 6 个私有函数和两个组件抽到 `domains/generation/lib/` 与 `domains/documents/components/`。不抽就直接是第 2 份复制，违反 AGENTS.md 的唯一事实源。
>
> ## 五、建议的 MVP 切法
>
> **第一版只做闭环最小集**：勾选 → 工具栏批量（记忆设置 + 首次兜底）→ 右侧结果面板（版本切换、设主图、逐项失败、进度轮询）。
>
> **明确推迟**：段落↔卡片连线、「保持当前构图」（图生图能力差异）、长期主图语义（要不要动后端）。
>
> 这样第一版不触碰服务端、不触碰持久化结构，风险压在前端可控范围内。

## 5.6 这一轮的遗留

这轮结束时我还在"UI 层面"回答。你紧接着把话题整个拉到了数据模型——见问题六。**这是整段对话里最重要的一次校正。**

---

<a id="问题六"></a>
# 问题六：核心不是 UI，H2 = 一个资源合不合理

## 6.1 你的原话

> 我的意思 核心的功能 不是UI    工H2 段落 = 一个资源  合不合理   现在就是在 H2 段落 加一个 段落 checkbox「加入批量生成  落菜单「基于当前段落生成图片」  工具栏「全选 + 批量生成 N」右侧结果面板   段落 ↔ 卡片连线  就是后期自动化 ai生成角色或者道具 我需要流水话批量进行执行或者如现在 对某一个环节做批量 现在就是其中一个环节在做批量

## 6.2 这一轮的上下文

我刚交了一份很长的 UI 可行性分析。你的回应等于说：**那些界面元素（勾选框、菜单、工具栏、结果面板、连线）都是表象，我要问的是底下那个抽象成不成立。**

这一轮的关键词是"流水线"——你要的不是"多选然后批量点一下"，而是"后期 AI 自动生成角色/道具，整条线要能批量跑起来；现在只是先把其中一环做掉"。

## 6.3 我的思考过程

### 先承认我前几轮答偏了

前五轮我一直在回答"怎么做这个 UI"。你问的是"这个数据模型能不能承载流水线"。这两件事的判断依据完全不同：
- UI 好不好做 → 看组件和接口
- 模型撑不撑得住 → 看身份、层级、状态、可枚举性

所以我必须换一套判断标准：不看组件，看**身份稳定性、层级表达能力、环节可枚举性、批次可追踪性**。

### 第一步：查「H2 = 资源」到底是怎么实现的

`services/server/internal/service/document/document_resources.go:13`

```go
const documentResourceDefaultHeadingLevel = 2
```

`apps/workspace/src/domains/documents/lib/sections.ts:23`

```ts
export const documentSectionHeadingLevel = 2;
```

**两个仓库各硬编码一次**，是同一份事实的两份副本。

再看层级过滤（`document_resources.go:214-222`）：

```go
func levelDocumentResourceSections(sections []documentResourceHeadingSection, level int) []documentResourceHeadingSection {
    filtered := []documentResourceHeadingSection{}
    for _, section := range sections {
        if section.headingLevel == level {
            filtered = append(filtered, section)
        }
    }
    return filtered
}
```

**关键发现：只匹配严格相等的层级，不匹配的段落直接丢弃，不报错。** 这意味着 AI 如果用了 H3 排角色，我们会得到**空资源列表而不是报错**。

### 第二步：查身份从哪来（这是流水线的命门）

`services/server/internal/service/document/section_anchor.go:203-211`

```go
func createWorkspaceSectionBlockID(documentID string, headingLevel int, headingOccurrence int, headingText string) string {
    raw := strings.Join([]string{
        documentID,
        strconv.Itoa(headingLevel),
        strconv.Itoa(headingOccurrence),
        normalizeWorkspaceHeadingText(headingText),
    }, "|")
    return "section-" + workspaceJSHashBase36(raw)
}
```

身份 = `hash(文档ID | 层级 | 同级出现次数 | 标题文本)`。

→ **没有锚点时，改标题 / 调整段落顺序 = 身份变了。** 而身份一变，之前绑在这个 sectionId 上的已选图、历史版本、画布引用全部指向旧 ID，等于集体断链。

然后我查了有没有兜底，找到了 `sections.go:155-205`：

```go
func ensureWorkspaceSectionAnchors(documents []mediamcp.WorkspaceDocument, now string) ([]mediamcp.WorkspaceDocument, bool) {
    used := collectWorkspaceSectionIDs(documents)
    next := append([]mediamcp.WorkspaceDocument(nil), documents...)
    changed := false
    for index := range next {
        content, documentChanged := ensureDocumentSectionAnchors(next[index].Content, used)
        if !documentChanged { continue }
        next[index].Content = content
        next[index].Comments = NormalizeCommentRecordsForDocument(next[index].ID, content, next[index].Comments)
        next[index].UpdatedAt = now
        next[index].Version = NormalizedDocumentVersion(next[index].Version) + 1
        next[index].IsDirty = true
        changed = true
    }
    return next, changed
}
```

以及 `:191-196`：

```go
if documentSectionHeadingPattern.MatchString(line) && documentSectionIDBeforeHeadingLine(lines, index) == "" {
    sectionID := newDocumentSectionID(used)
    used[sectionID] = true
    nextLines = append(nextLines, documentSectionIDCommentLine(sectionID))
    changed = true
}
```

**这是好消息**：锚点会自动补齐，而且是**任意层级都补**（`documentSectionHeadingPattern` 不限 H2）。补上之后改标题、重排都不影响身份。

但要诚实记录副作用：补锚点会改正文、`UpdatedAt`、`Version + 1`、`IsDirty = true`。属于"只增不删"的加注释，但确实是写用户文档。

### 第三步：查有没有"运行（run）"这一层

设计稿和你的描述都暗示"一批"是个整体。我去看服务端有没有这个对象。

`services/server/internal/domain/generation_models.go:12-14`

```go
BatchID         string    `gorm:"column:batch_id;not null;default:'';index:generation_tasks_batch_idx,priority:1"`
BatchItemID     string    `gorm:"column:batch_item_id;not null;default:''"`
BatchIndex      int       `gorm:"column:batch_index;not null;default:0;index:generation_tasks_batch_idx,priority:2"`
```

→ 批次元数据**挂在任务行上**，没有独立的 batch / run 实体表。

再看查询能力：`GET /generation/batches/:batchId/tasks` 能按批查子任务状态。所以"一批"是存在的，但它只是任务的标签，不是可扩展的聚合对象。缺：
- 没有"这次角色批量生产"这个实体（不能挂备注、发起人、环节名）
- 没有 section 维度的环节状态（含"未开始"这种还没生成的状态）
- 没有只重跑失败的机制（`generation_batch.go` 是一次性 fan-out）

### 第四步：判断"一个 H2 = 一个资产"够不够

这一步是靠设计稿自己暴露出来的。原型里：

```tsx
<MarkdownBlock id={0} title="金币钱袋" ...>
<MarkdownBlock id={1} title="金币钱袋｜收紧袋口" ...>
```

**同一个钱袋的两个状态，被写成了两个同级 H2。** 这在 UI 上能跑，但数据上"它们属于同一个实体"这个关系消失了，只能靠标题里的 `｜` 去猜。

而角色比道具更需要这个关系：一个角色要三视图、表情组、服装变体。用"再开一个 H2"表达，就会出现 50 个角色的册里混着 200 个"XX｜侧面"的条目，无法回答"这个角色一共有几张图"。

由此我确认：**「一个 H2 = 一张主图 + N 个版本」这个隐含假设，是流水线的天花板。** 版本（同提示词的不同采样，可互换）和多视图（不同提示词的不同资产，不可互换）是两种东西。

### 我的判断依据

| 命题 | 判断 | 依据 |
| --- | --- | --- |
| H2 作为实体边界 | ✅ 对 | 与人写作习惯同构；锚点机制让身份可稳定；解析层已四类共用 |
| 一个 H2 = 一张主图 | ❌ 不够 | 角色需要多视图；原型已用"N 个同级 H2"绕过，代价是实体关系丢失 |
| 层级硬编码 | ❌ 风险 | 两处常量；不匹配时静默返回空 |
| 有 run 层 | ❌ 缺 | 批次只是任务标签，无聚合对象、无环节状态、无重跑 |

## 6.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 怕现在这套 UI 做完，等你上 AI 流水线时全要推翻 | "后期自动化""流水线批量执行"——你说的是未来时，不是现在 | 你可能只是想确认"现在做不会白做"，不一定要求我现在改模型 |
| 怕我一直在 UI 层面打转，没回答真正的问题 | 你专门用"我的意思 核心的功能 不是UI"开头 | —— |
| 不知道"现在做其中一环"这个切法对不对 | 你自己说了"现在就是其中一个环节在做批量"，语气像是在寻求确认 | 你可能已经决定了，只是要个论证 |

## 6.5 我的回复（完整）

> 你这个点问得比 UI 重要得多。我先核对「H2 = 资源」这个约定在服务端是怎么实现的、身份从哪来。
>
> （核实后）
>
> # 「H2 = 一个资源」这个抽象，合不合理
>
> **结论：抽象方向对，但原型隐含了另一个假设——「一个 H2 = 一张主图 + N 个版本」，这个对道具够用、对角色不够。**
>
> 两件事要分开看：**实体边界**（对）和 **资产结构**（不对）。
>
> ## 一、为什么「H2 = 一个资源」是对的（四条证据）
>
> 1. **它和人的写作习惯同构**。角色/场景/道具设定天然按「一个人物一个段落」写，H2 是 Markdown 里唯一稳定且有语义的实体边界。
> 2. **身份已经能稳定下来**——这点比我预期的好。`sections.go:155-205 ensureWorkspaceSectionAnchors` 会在文档加载/保存时，给**每一个缺锚点的标题**自动写入 `<!-- section-id: section_xxx -->`，并且任意层级都补。有锚点之后：改标题 → 身份不变；段落重排 → 身份不变。这是「用户数据第一」里最关键的一条，已经提前做对了。
> 3. **整条链路已经打通并共用一份实现**：解析（`document_resources.go` 一个函数覆盖四类）→ 生成 → 选用（`project_selected_assets` 按 `sectionId` + `resourceType` 绑定）→ @提及引用 → 分镜/视频 → 画布节点。
> 4. **空正文有天然护栏**：`CanGenerate: strings.TrimSpace(prompt) != ""`，不会对空段落发起生成。
>
> **所以不必推翻它。** 换一套实体模型（比如 YAML 里的实体表）成本远大于收益。
>
> ## 二、真正的三个缺口（按严重度）
>
> ### 缺口 1：「一个 H2 = 一个资产」这个结构撑不住角色
>
> 角色流水线要的不是一张正面图，而是**一组结构化资产**：正面/侧面/背面、表情组、服装变体、多角度。
>
> 现在的模型里，一个 section 只能表达「一个提示词 → 一张主图 + N 个版本（同提示词的变体）」。两者的区别是：
> - **版本** = 同一提示词的不同采样 → 可以互换（谁是主图都行）
> - **多视图** = 不同提示词的不同资产 → 不可互换，每个都有独立身份
>
> 设计稿已经遇到了这个问题，它的解法是**再开一个同级 H2**——`金币钱袋` 和 `金币钱袋｜收紧袋口` 并列。这在 UI 上跑得通，但在数据上丢了一件事：**这两个段落之间「属于同一实体」的关系不存在了**。
>
> 两条路，我倾向前者：
> - **A（推荐，小）**：H2 = 实体，H3 = 该实体的视图/变体。资源定义从「headingLevel === 2」改成「按类别声明层级 + 变体层级」。改动集中在资源定义一处，不动已有数据（已有文档全是 H2，等价于「只有实体没有变体」，向下兼容）。
> - **B（大）**：给资源加显式的实体归属字段（注释或 frontmatter 里写 `entity: 金币钱袋`）。表达力更强，但要改文档格式、迁移、解析、UI，且会污染正文。
>
> ### 缺口 2：层级是常量，不是声明
>
> 现在是"人写文档遵守纪律"所以没事。**但你的目标是 AI 自动写文档** —— AI 不会自动遵守"H2 才是实体"这个约定。一旦 agent 用 H3 排布角色，`levelDocumentResourceSections` 会**静默返回空数组**，表现为「文档里明明写了角色，资源栏却是空的」，而且不报错。这类静默为空最难排查。
>
> ### 缺口 3：没有「运行（run）」这一层
>
> 你说"现在就是其中一个环节在做批量"。这层的语义其实已经定义清楚了：**环节 = (文档类别, 层级, 提示词来源)**。但它是隐式的，藏在代码里的流程上，没有声明出来。
>
> 服务端其实已经有半步流水线的基础设施：`generation_tasks` 上有 `batch_id` / `batch_item_id` / `batch_index`，`GET /generation/batches/{id}/tasks` 能查整批状态。但缺三样：
> 1. **run 聚合对象**：现在 batch 只是一堆平铺任务，没有「这次角色批量生产」这个上层实体，所以不能跨环节串联。
> 2. **section 维度的环节状态**：哪个角色卡在"待出图"、哪个"已定稿"，现在只能从 task 反推，且没有"未开始"状态。
> 3. **重跑/续跑**：提交是一次性 fan-out，某项失败后要重跑只能重新勾选全部。
>
> ## 三、所以「现在这个环节做批量」这个切法对不对
>
> **对的，而且应该现在做。** 理由：出图是整条流水线里最贵、最慢、最需要批量的环节；它不依赖 run 层就能独立工作；它产生的数据正是下一环节的输入。
>
> **但有一个前提**：资源定义要现在声明化，否则你做第二个环节时会复制第一份。
>
> ## 四、我的建议：现在改什么、别改什么
>
> **现在就该动（成本小，收益大）**
> 1. **资源定义集中声明**：把两处常量收敛成一张表——前端放 `categories.ts` 的描述符，服务端对应一张 map。现在四类都是 2，行为零变化。
> 2. **层级不匹配时报错，不静默返回空**。
> 3. **明确「实体 = H2，变体 = H3」这个约定**，写进文档占住语义。
>
> **现在别动（成本大，等真有需求）**
> - 完整的 run 层与跨环节编排
> - 显式实体归属字段（方案 B）
> - 主图的长期语义（要不要给服务端加 `autoSelect` 开关）
>
> ## 五、一个待你确认的事实
>
> 我确认了锚点会被自动补齐，但**还没确认 `store.load()` 是否在解析资源之前一定先补锚点**。如果补锚点发生在资源已生成、选中图已落库之后，那会出现「id 漂移 → 已选图变成孤儿」。这不是 bug，是顺序问题，但它直接决定你的批量出图结果会不会在某个版本升级后突然全部失联。
>
> 要不要我先把这个核实掉，再往下推进批量实现？

## 6.6 这一轮的遗留

我在结尾抛了一个确认请求（要不要先核实锚点顺序）。你的回应是问题七——又一个模型层问题，说明这类讨论比接线更有价值。

---

<a id="问题七"></a>
# 问题七：一个文件当一个道具吗，丹药很多怎么办

## 7.1 你的原话

> 「实体 = H2，变体 = H3」 那我要不要把创建的一个文件当作一个道具或者一个角色  就是不是已经有创建角色 或者道具 创建了要不要把这个文件就是一个一个道具或者一个角色  你是怎么看  我担心的是道具很多  比如丹药  不同丹药就很多 那么要创建很多文件了

## 7.2 这一轮的上下文

我上一轮提了「实体 = H2，变体 = H3」。你顺着这个往下问：那文件（文档）在哪个位置？是不是一个文件就是一个道具/角色？并且点出了真实顾虑——**道具数量可能很多，文件会爆炸**。

## 7.3 我的思考过程

### 第一步：先把"文件能不能装多个实体"用代码证据定死

这个问题不能靠推理，要看实现。我先去找测试，因为测试里的数据样例最真实。

`services/server/internal/service/document/document_resources_test.go:23-93`

```go
document, _, err := store.CreateWorkspaceDocument(projectID, CreateWorkspaceDocumentRequest{
    ID:    "characters",
    Title: "角色设定",
    Content: strings.Join([]string{
        "# 角色设定",
        "",
        "<!-- section-id: section_lintong -->",
        "## 林书彤",
        "",
        "冷静的调查记者。",
        "",
        "![主角 底层青年 / 低阶散修](</api/v1/media-assets/character-a/content>)",
        "",
        "## 陈远",
        "",
        "从旧城区来的青年。",
    }, "\n"),
    Category: "character",
})
...
if len(response.Resources) != 2 {
    t.Fatalf("resources = %#v, want 2 records", response.Resources)
}
```

**一个** `character` 文档 `"角色设定"`，里面两个 H2，返回 **2 个资源**：

- `character:characters:section_lintong` —— 有 `section-id` 注释，身份稳定
- 陈远 —— 没有注释，用 `createWorkspaceSectionBlockId("characters", 2, 1, "陈远")` 派生

→ **"一个文件装多个实体"不但可以，而且已经是测试覆盖的既有行为。**

### 第二步：看设计稿怎么处理的

回到 `App.tsx`，顶栏：

```tsx
<div><strong>摆烂修仙记</strong><span className="slash">/</span><span>道具设定</span></div>
```

正文三个并列 H2：`金币钱袋`、`金币钱袋｜收紧袋口`、`测灵珠`。

左侧栏 `navGroups`（`:70-75`）却把它们列成条目：

```tsx
{ label: "道具", icon: "box", color: "pink", items: ["翠绿救命丹药", "金币钱袋", "测灵珠"] },
```

→ **侧栏条目是派生视图，不是文件。** 原型也没走"一实体一文件"。

这一步让我很有把握：代码和设计稿指向同一个答案。

### 第三步：算"一实体一文件"的代价

我按你说的场景算：50 个丹药。

如果一实体一文件：
- 50 个文档 → 侧栏 50 个条目
- 50 次创建操作
- 每个文档都有独立的 `version` / `UpdatedAt` / `comments` / 保存队列 / 编辑态
- 批量出图要跨 50 个文件聚合资源（现在是 `ListWorkspaceDocumentResources` 一次拿全项目，文件一多解析量线性涨）
- `@提及` 候选里 50 条同名同类的条目，选择体验崩掉
- 现有代码假设多处理：`collectWorkspaceDocumentResourceSections` 是按文档内多段落写的，`ensureDocumentSectionAnchors` 是逐行给每个标题补锚点

**所以"一实体一文件"不是更简单，是更贵。**

### 第四步：找一个"数字依据"来定分册粒度

我不想给"看着办"的建议。刚好查过服务端批量上限：

`services/server/internal/service/generation/generation_batch.go:11-14`

```go
const (
    maxGenerationBatchItems          = 50
    generationBatchSubmitConcurrency = 3
)
```

→ 一批最多 50 项。所以**一册 ≤ 50 个实体**时，正好一批跑完，不需要分批逻辑。这给了一个不是拍脑袋的册容量建议。

### 第五步：把四层结构说清楚

到这里我可以把层级敲定了：

| 层级 | 含义 | 例子 |
| --- | --- | --- |
| 项目 | 整部剧 | 摆烂修仙记 |
| 文档 | 一册设定集（容器） | 道具设定、第 1 集角色 |
| H2 | 一个实体 | 青璃、翠绿救命丹药 |
| H3 | 该实体的变体/视图 | 青璃三视图、丹药正常/破碎 |

并且明确"什么时候该拆文件"：按集/幕/章拆（叙事单位），按体量拆（超 50），**不按实体拆**。

### 第六步：连接到流水线

既然"一册 = 一个容器"，那流水线里"一次批量生产"的天然单位就是**一册**：

```
选定一册 → 解析 N 个 H2 → 勾选/全选 → 一个 run 提交 N 个任务 → 逐项状态 → 失败重跑
```

这正好回应你说的"现在就是其中一个环节做批量"——环节的输入单位就是一册。

### 我考虑过但否掉的答法

- ❌ "随你，两种都行" —— 没有决断，而且两种代价差得很远
- ❌ "建议一实体一文件，更清晰" —— 直接踩用户的顾虑，且与现有测试/解析假设冲突
- ✅ 用代码事实+设计稿事实双证据定死，再算代价，再给可执行的粒度数字

## 7.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 文件爆炸导致侧栏和创建流程失控 | 直接举例"不同丹药就很多" | 你可能还担心"一个文件里东西太多不好找"（那是导航问题，不是文件粒度问题） |
| 不确定"新建角色/道具"这个入口是不是就等于"新建一个实体" | 你说"不是已经有创建角色或者道具" | 你可能在问"新建文档对话框该不该改"，那是另一个话题 |
| 怕定了文件粒度以后不好改 | 你在追问模型细节，说明在考虑长期 | —— |

## 7.5 我的回复（完整）

> **直接回答：不要把「一个文件」当成「一个道具」**
>
> **文件（文档）= 一册设定集，实体 = H2 段落。** 这已经是现在的实现，也是设计稿真实的做法。你担心的「丹药很多」，恰恰是靠这个结构解决的，而不是制造新的问题。
>
> ## 一、代码和设计稿都已经这么做了
>
> **代码事实**：`document_resources_test.go:23-93` 这个测试里，**一个** `character` 文档 `"角色设定"` 里放了两个 H2（林书彤、陈远），服务端返回 **2 个资源**：
>
> ```
> character:characters:section_lintong   ← 有 section-id 注释，身份稳定
> section-xxx（陈远，哈希派生）           ← 没注释，靠标题派生
> ```
>
> **设计稿事实**：它顶栏写的是「摆烂修仙记 / 道具设定」，正文里 `金币钱袋`、`金币钱袋｜收紧袋口`、`测灵珠` 是**三个并列 H2，在同一个文档里**。左侧栏那三个条目是**从 H2 派生出来的列表**，不是三个文件。
>
> 所以你这个问题，官方原型自己已经答了：**册 + 段落，而不是一实体一文件。**
>
> ## 二、你担心的「文件爆炸」正好被这个结构化解
>
> | 方案 | 50 个丹药的代价 |
> |---|---|
> | 一实体一文件 | 50 个文档：侧栏 50 个条目、50 次创建、50 条版本/更新时间/批注记录、批量出图要跨 50 个文件聚合、@提及下拉被淹 |
> | **一册多段落（推荐）** | 1 个「丹药设定」文档，50 个 H2 = 50 个资源，勾选即批量 |
>
> 而且现有代码到处都假设「一个文档多段落」：`storyboardDocumentResourceSections`、`collectWorkspaceDocumentResourceSections`、`mention-suggestion` 的候选构建、`ensureDocumentSectionAnchors` 的锚点补齐。改成「一实体一文件」等于推翻这套。
>
> **还有一个硬数字**：服务端批量上限 `maxGenerationBatchItems = 50`（`generation_batch.go:12`）。所以一册放 ≤ 50 个实体，正好一批跑完；超过就按「第 1 集 / 第 2 集」拆册——**拆册的依据是叙事单位，不是实体数量**。
>
> ## 三、那「H2 = 实体，H3 = 变体」怎么落到文件上
>
> 四层，各司其职：
>
> | 层级 | 含义 | 例子 |
> |---|---|---|
> | 项目 | 整部剧 | 摆烂修仙记 |
> | **文档** | **一册设定集（容器）** | 道具设定、第 1 集角色 |
> | **H2** | **一个实体** | 青璃、翠绿救命丹药、金币钱袋 |
> | H3 | 该实体的变体/视图 | 青璃三视图、丹药的正常/破碎状态 |
>
> 设计稿把 `金币钱袋｜收紧袋口` 写成**同级 H2**，看起来更简单，但代价是「它和金币钱袋是同一个东西」这个关系丢了，你以后要做「这个道具的所有变体一起出图」就只能靠标题里那个 `｜` 去猜。用 H3 表达变体，关系是结构化的。
>
> ## 四、什么时候才该拆文件
>
> 该拆：
> - 按**集/幕/章**拆（第1集角色、第2集角色），因为出图是按集生产的
> - 按**体量**拆（一册超过 50 个实体，一批跑不完）
>
> 不该拆：
> - 按「一个道具一个文件」拆
>
> ## 五、这个决定顺带影响你说的「流水线」
>
> 流水线里「一次批量生产」的天然单位就是**一册**：
>
> ```
> 选定一册（文档）→ 解析出 N 个 H2 实体 → 勾选/全选 → 一个 run 提交 N 个任务 → 逐项状态 → 失败重跑
> ```
>
> 服务端已经有 `batch_id` / `batch_item_id` / `batch_index` 挂在任务上，run 的骨架其实在了，缺的只是「run 是围绕一册组织的」这个约定。按「一册 = 一个 run」定下来，后面的跨环节编排才有稳定的聚合单位。
>
> ## 六、两个需要我现在核实/提醒的点
>
> 1. **同名歧义**：`青璃` 如果在两册里都出现，@提及 和资源卡可能撞名。需要确认 mention 解析是否能用「文档名 + 标题」消歧，否则建议实体标题在项目内保持唯一。
> 2. **层级声明化**（上一轮说的缺口 2）现在更该做了：H3 变体要能按类别声明，而不是被 `levelDocumentResourceSections` 静默过滤掉。
>
> **结论一句话**：不用一实体一文件，你现有的「册 + H2 实体 + H3 变体」已经是最省事的结构，且服务端解析、批量上限、锚点身份都是围着它设计的。**要补的不是文件粒度，是 H3 变体的声明，和「一册 = 一个 run」这个约定。**

## 7.6 这一轮的遗留

我收尾时问"要我继续核同名歧义还是写方案"。你的回应是问题八——把话题扩大到全部五类。

---

<a id="问题八"></a>
# 问题八：那剧本 / 角色 / 场景 / 分镜呢

## 8.1 你的原话

> 那么剧本  角色  还有场景 分镜 了

## 8.2 这一轮的上下文

前七轮基本只谈道具和角色。这一句把范围拉到全部五类：剧本、角色、场景、分镜（+ 道具）。

**潜在的疑问**：前面那套「册 + H2 实体 + H3 变体」是不是对所有类别都成立？剧本这种东西明显不像"实体清单"，怎么归位？

## 8.3 我的思考过程

### 第一步：先假设"都一样"，然后找反例

我先假定五类同构（都是"实体清单"），然后逐类找反例。

**反例 1：剧本连资源都不产出**

回到 `document_resources.go:123-130` 的白名单：

```go
switch category {
case "character", "scene", "prop", "storyboard":
    return true
default:
    return false
}
```

`screenplay` 不在里面。→ 剧本根本不产出资源，它不是"出图对象"。

那它是什么？查它的内容形态。`workspace_state_service_test.go:1086`：

```go
content := "---\ntitle: 第一章 正式标题\ncategory: screenplay\n---\n# 第一章 抽到天级反派模板！（动漫剧本）\n\n## 1-1  未知 水下  绝望地狱·湖底\n\n人物：沈阎、系统\n\n沈阎缓缓沉到湖底。\n"
```

`## 1-1  未知 水下  绝望地狱·湖底` —— 这是**场次标题**：场号 `1-1`、时间 `未知`、环境 `水下`、地点 `绝望地狱·湖底`。

→ 剧本的 H2 是**场次**，自带时间和地点结构。这解释了"场景实体的时间/地点维度从哪来"。

**反例 2：分镜产出的是视频不是图**

查 `services/server/internal/service/generation/storyboard_video_resources.go` 和对应测试 `storyboard_video_resources_test.go:208`：

```go
if reels[0].Title != "第 01 组 总时长：00:09" || reels[0].SectionID != "section_new_01" {
```

以及 `WorkspaceStoryboardVideoReel` 类型带 `generatedVideoCount`、`videos[]`。

→ 分镜的 H2 是"一组镜头"，带总时长，产出视频。`ProjectOverview.tsx` 给分镜走的也是「批量生成视频」那条路（`openStoryboardVideoGenerationBatch`）。

**反例 3：类别之间的能力已经不同，而且是硬编码**

`ProjectOverview.tsx:691-692`：

```ts
const supportsAudioSelection = descriptor.key === "character";
const mediaLabel = supportsAudioSelection ? "图片和音频" : "图片";
```

`canvas-graph.ts:364`：

```ts
canGenerateScene: reference.category === "scene",
```

→ 项目里已经承认"不同类别能力不同"，但写成了硬编码 if。这既是证据（说明差异客观存在），也是问题（第三次出现就该收敛）。

### 第二步：归纳出三种语义

把上面三条反例放在一起，五类自然分成三组：

| 类别 | 语义 | H2 | H3 | 顺序有意义 | 成员可互换 | 产出 |
| --- | --- | --- | --- | --- | --- | --- |
| 角色/场景/道具 | 实体册 catalog | 实体 | 变体/视图 | 否 | 是 | 图 |
| 分镜 | 序列 sequence | 一组镜头 | 镜号 | **是** | 否 | 视频 |
| 剧本 | 源文本 source | 场次 | 场内动作/对白 | **是** | 否 | 不产出 |

### 第三步：找一个"必须避开"的抽象错误

这是这一轮最关键的发现。如果按上一轮的说法只写一个 `variantHeadingLevel: 3`，那么：
- 角色的 H3 = 三视图（**可互换**：哪张当主图都行）
- 分镜的 H3 = 镜头（**不可互换**：顺序和时长是语义的一部分）

**用同一个字段表达这两种东西，所有涉及排序、时长、替换的逻辑都会打架。** 比如"切换变体"按钮如果出现在分镜镜头上，用户点一下就会把镜头顺序换掉。

所以配置必须按 `kind` 分，而不是只放一个层级数字。

### 第四步：把流水线画出来

有了三种语义，整条生产链就清楚了：

```
剧本（场次：场号/时间/地点）
   │  环节① 抽取实体
   ▼
角色册 ─┐
场景册 ─┼─► 环节② 批量出参考图 ──► 参考图（selected assets）
道具册 ─┘                                │
                                         │ 环节③ 按分镜组生成
                                         ▼
                              分镜册（组 → 镜头）
                                         │ 环节④ 批量出视频
                                         ▼
                                      成片
```

这一步也解释了你说"现在就是其中一个环节做批量"——角色/道具出图正好是环节②。

### 第五步：验证"剧本是源头"这个说法有没有代码支撑

我不想只是概念图。查到项目里已有痕迹：
- `document-runtime.ts:152-283` 里有 character/scene/prop 三类写作模板（女主/角色、废弃工厂/场景、道具），说明"从剧本产出设定"这个流程是已设计的
- `settings/lib/skill-markdown.test.ts` 里技能 frontmatter 用 `document_category: scene` 声明目标册——**这就是"环节"的声明化雏形**

→ 所以"环节① 抽取实体"不是幻想，是项目里已有的方向，只是没被归纳成一张表。

### 我考虑过但否掉的答法

- ❌ "五类都一样，照 H2 处理就行" —— 忽略了剧本不产出资源、分镜产出视频这两个事实
- ❌ "剧本要单独建模" —— 过度，它现有的场次结构已经够用，问题只是它不在资源链路上
- ✅ 三种语义 + 一张按 kind 分的配置表 + 明确"剧本是源头"

## 8.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 前面只说道具/角色，其余三类是不是要另做一套 | 你直接点名四类并列 | —— |
| 不确定剧本这种"非实体文本"在批量体系里归哪 | 剧本明显不是"一个角色一张图"的模式 | 你可能已经想清楚剧本是输入，只是要我确认 |
| 想知道流水线整体长什么样 | "流水线批量执行"已经问了两轮 | 你可能只关心"分镜能不能也批量"这个具体问题 |

## 8.5 我的回复（完整）

> 这五类不是同一种东西，混在一起设计就会出错。先说结论：
>
> ## 分三种语义类别，不是五类并列
>
> | 类别 | 语义类别 | H2 是什么 | 产出 | 在资源清单里 |
> |---|---|---|---|---|
> | **剧本** screenplay | **源文本** | 一个场次 | 不产出资源 | ❌ 不在 |
> | **角色** character | **实体册** | 一个角色 | 参考图（+ 音色） | ✅ |
> | **场景** scene | **实体册** | 一个场景 | 场景设定图 | ✅ |
> | **道具** prop | **实体册** | 一个道具 | 道具特写 | ✅ |
> | **分镜** storyboard | **序列** | 一组镜头 | **视频** | ✅ 但产出是视频 |
>
> 证据：
>
> - **剧本不产出资源**。`document_resources.go:123-130` 的 `isWorkspaceDocumentResourceCategory` 只认 `character/scene/prop/storyboard`，剧本被排除在外。这是对的：剧本是上游输入，不是出图对象。
> - **分镜产出的是视频不是图**。`WorkspaceStoryboardVideoReel` 带 `generatedVideoCount`、`videos[]`，测试里标题形如「第 01 组 总时长：00:09」，`ProjectOverview` 给分镜走的是 `批量生成视频` 那条路。
> - **剧本场次自带结构化信息**。`workspace_state_service_test.go:1086` 的实际剧本内容是 `## 1-1  未知 水下  绝望地狱·湖底`——场号 + 时间 + 地点。这不是随便的标题，是场记信息。
>
> ## 三种语义对应的 H2/H3 完全不同
>
> | 类别 | H2 | H3 | 顺序有意义吗 | 成员可互换吗 |
> |---|---|---|---|---|
> | 实体册（角色/场景/道具） | 实体 | **变体/视图**（三视图、日/夜、破损状态） | 否 | 是 |
> | 序列（分镜） | 一组镜头 | **镜号** | **是** | 否 |
> | 源文本（剧本） | 场次 | 场次内的动作/对白 | **是** | 否 |
>
> **这里有个坑要避开**：如果在同一张配置表里只写一个 `variantHeadingLevel: 3`，那么「角色的三视图」和「分镜的镜头」看起来就是同一个概念。它们其实是「可互换的变体」和「有序的序列成员」，所有涉及排序、时长、替换的逻辑都会打架。
>
> 所以配置要按 `kind` 分：
> - `kind: "catalog"` → 实体册，H3 = 变体，无序可换
> - `kind: "sequence"` → 序列，H3 = 成员，有序有时长
>
> ## 真实的流水线是这样（这就是你说的"环节"）
>
> （流水线图见 8.3 第四步）
>
> 几个直接推论：
>
> 1. **剧本是唯一的源**，其他四类都是它的派生物。所以「批量」在剧本这一环不是批量出图，而是**批量抽取**——把场次拆成角色/场景/道具条目。项目里已经有这套技能的痕迹：`document-runtime.ts` 里有 character/scene/prop 三类写作模板，技能 frontmatter 里用 `document_category` 声明目标册。
>
> 2. **场景册的变体维度直接来自剧本场次**。剧本里 `未知 水下`（时间/环境）＋ `绝望地狱·湖底`（地点），正好是场景实体的「地点 = H2，时间/角度 = H3」。这不是我们拍脑袋定的，是剧本本来就带的信息。
>
> 3. **角色是唯一需要音频的类别**。`ProjectOverview.tsx:691` 写死了 `supportsAudioSelection = descriptor.key === "character"`，所以角色弹窗叫「角色 · 图片和音频」，场景/道具只有图片。
>
> 4. **场景有个单独的能力位**。`canvas-graph.ts:364` 写死了 `canGenerateScene: reference.category === "scene"`。
>
> ## 所以现在该收敛的是这张表
>
> 上面这几处硬编码（`supportsAudioSelection`、`canGenerateScene`、`documentResourceDefaultHeadingLevel`、`documentSectionHeadingLevel`）本质上是同一件事：**按类别声明能力**。而项目里已经有这个模式的正确样板——`workflow-node-capabilities.ts`（能力表，视图只查表不判类型）。
>
> 我建议把文档类别也收敛成一张同样的表，最小字段：
>
> ```
> category    kind        resourceLevel  memberLevel  primaryOutput  supportsAudio
> character   catalog     2             3            image          true
> scene       catalog     2             3            image          false
> prop        catalog     2             3            image          false
> storyboard  sequence    2             3            video          false
> screenplay  source      2             3            —              false
> ```
>
> 行为零变化（现在全是 2），但：
> - AI 用错层级时报错而不是静默返回空
> - 加第六个类别（比如「服装」「武器」）是加一行，不是加分支
> - 分镜和实体册不会再被同一个 `variantHeadingLevel` 混为一谈
>
> ## 我的判断
>
> **「H2 = 一个资源」对全部五类都成立，但含义要按 kind 区分**：三种语义共用同一个「H2 切段」机制，共用同一条解析/锚点/引用链路，这是复用的正确边界；而 H3 的含义、产出类型、是否有序、是否需要音频，必须分开声明。
>
> 顺带纠正我上一轮的说法：我上一轮说「H3 = 变体」，那只对实体册成立。分镜的 H3 是镜头，剧本的 H3 是场内动作——那是序列成员，不是变体，不能被同一套"切换变体"的 UI 处理。

## 8.6 这一轮的遗留

我收尾时提了两个可选下一步（写进文档 / 核实同名歧义）。你的回应是让我把整段会话整理成文件——即本文。

---

<a id="问题九"></a>
# 问题九：把规范写成可导入的 skill

## 9.1 你的原话

> 嗯，上述写完后，你还得写一个叫做道具的skill，也准确说不是道具的skill，也就是说，生成道具、生成角色、生成场景的skill就是他们的规范。后期让自动化的时候，他们要使用这个skill啊，我们这句话你也记录到那个文档里面去，还有一个面要记录这东西要告告诉用户怎么去使用你否则你的你说的那些什么段落约束过一会儿就忘记了当然，还加一个标准的生图的skill   这些skill不是让你开发用是后期我需要使用当做一个组件插件导入进来，你后期就可以这样用，或者说通过命令斜杠去生成的时候，是引用哪个skill这样的个目的

拆成四条要求：

1. **写生成道具 / 角色 / 场景的 skill**，内容就是这三类的**规范**；后期自动化要用它们
2. **写一个标准的生图 skill**
3. **每个 skill 必须写明用户怎么使用**，否则段落层面的约束过一段时间就没人记得
4. **定位**：不是给开发用的，是产品资产 —— 后期作为组件/插件导入，斜杠命令生成时按名称引用

## 9.2 这一轮的上下文

前面八轮都是分析，没有产出任何文件。这一轮是第一次要交付**产品资产**（skill 文件），并且你明确划清了用途：不是给我（AI 开发者）读的，是给产品里的 agent 和用户用的。

## 9.3 我的思考过程

### 第一步：先查现有 skill 体系，不能自己发明格式

`glob "**/*skill*"` 找到 9 个内置 skill，全部在：

```
packages/instructions/pkg/pack/builtin/assets/skills/
```

现有清单：

| skill | 职责 |
| --- | --- |
| `character-writer` | 角色**设定文本**写作指导 |
| `scene-writer` | 场景设定文本写作指导 |
| `prop-writer` | 道具设定文本写作指导 |
| `screenplay-writer` | 剧本写作 |
| `storyboard-writer` | 分镜写作 |
| `novel-writer` | 小说/资料写作 |
| `image-generation` | **标准生图流程**（105 行，MCP 表单、提交、落库、通知） |
| `video-generation` | 标准视频生成流程 |
| `auto-mention-resolver` | 自动 @ 引用解析 |

另有 10 个 prompt 片段，含 `character-multi-view`（多视图设定图）、`scene-four-view`、`image-character-concept` 等。

**这一步的结论很关键，它改变了任务的性质**：

- **标准生图 skill 已经有了** —— `image-generation.skill.md`，105 行，且有专门测试 `TestImageGenerationSkillOwnsAgentImageWorkflow` 断言约 40 条流程规则。再写一个"标准生图 skill"就是复制第二份，直接违反唯一事实源
- **三类的写作规范也已经有了** —— `*-writer` 系列
- **真正缺的是中间那一层**：从一个段落**转成出图提示词**的规范，以及每类的**视图规划与一致性锚点**。现有 `image-generation` 自己就写明「视觉风格、构图、景别等业务要求来自业务 prompt 或用户在表单中选择的动态技能包」——它把这一层**委托出去了，而这一层此前并不存在**

### 第二步：确认 skill 的格式约束

读 `packages/instructions/pkg/pack/parse.go:34-42`：

```go
type skillFrontmatter struct {
    Name             string         `yaml:"name"`
    Title            string         `yaml:"title"`
    Description      string         `yaml:"description"`
    Hidden           bool           `yaml:"hidden"`
    DocumentCategory string         `yaml:"document_category"`
    TemplateID       string         `yaml:"template_id"`
    Hint             map[string]any `yaml:"hint"`
}
```

读 `packages/instructions/pkg/pack/builtin/builtin_test.go:20-48`，发现三条硬约束：

```go
if bundle.Manifest.ID != "builtin" ||
    bundle.Manifest.Name != "默认技能包" ||
    counts[pack.KindSkill] != 9 ||        // ← 技能总数被断言
    counts[pack.KindPrompt] != 10 {
```

```go
if entry.Slug == "image-generation" || entry.Slug == "video-generation" {
    if hidden, _ := entry.Metadata["hidden"].(bool); hidden {
        t.Fatalf("%s hidden = %#v, want visible so load_skill can resolve it", ...)
    }
    continue      // ← 这两个可以没有 document_category
}
hint, ok := entry.Metadata["hint"].(map[string]string)
if !ok || hint["document_category"] == "" {
    t.Fatalf("%s hint = %#v, want document category", ...)   // ← 其余必须有分类
}
if entry.Metadata["template_id"] != "" {
    t.Fatalf(...)   // ← template_id 必须为空
}
```

所以新增 skill 必须：给 `document_category`（跨类别的除外）、`template_id` 留空、`hidden` 不设（否则 `load_skill` 解析不到）、**并同步改技能总数断言**。

`builtin.go:13` 是 `//go:embed assets`，所以新增文件放进目录即被打包，不需要额外注册。

### 第三步：定边界，避免和已有 skill 打架

我定了一条规则写进每个新 skill 的开头：**本 skill 不重复定义流程，遇到就引用**。

| 关注点 | 归谁 |
| --- | --- |
| 设定文本怎么写 | `*-writer` |
| 提示词字符串怎么组织 | `image-prompt-standard`（新增） |
| 这一类的视图规划与一致性锚点 | `character-image` / `scene-image` / `prop-image`（新增） |
| 表单、路由、提交、落库、通知 | `image-generation`（已有，不动） |

这样四个 skill 各管一层，没有一句重复。

### 第四步：把前八轮的结论固化进 skill

这是我认为最有价值的部分。前八轮讨论出来的模型结论，如果只留在文档里，agent 是不会知道的。必须写进 skill：

- **一个 H2 = 一个实体**，变体用 H3 —— 三个 skill 都写死了"不得把变体另开成二级标题"，并说明后果（关系丢失、清单虚高）
- **一册 ≤ 50 个实体** —— 写进用户说明，和服务端 `maxGenerationBatchItems = 50` 对齐
- **变体提示词 = 锚点复述 + 差异** —— 写死"不许写同上/其余不变，模型看不到上文"
- **不伪造 sectionId / assetId** —— 沿用 `auto-mention-resolver` 已有的措辞
- **不把 Markdown 标记、章节注释、提及链接当提示词** —— 这是 `document_resources.go:224-237` 只剥离图片行和注释的直接后果
- **场景变体来自剧本场次** —— 把 `## 1-1 未知 水下 绝望地狱·湖底` 这个结构写进 scene-image，让"地点→H2、时间/环境→H3"成为可执行规则

### 第五步：处理"要告诉用户怎么使用"

你的原话是「要告诉用户怎么去使用，否则你说的那些段落约束过一会儿就忘记了」。

我做的是：**每个 skill 的最后一节固定叫「使用说明（给用户）」**，写成人话，包含"在文档里怎么写 → 怎么触发 → 出图后看什么 → 常见误区怎么办"。

> ⚠️ 这一节的结论在 §9.7 被纠正：skill 的读者是 AI，不是用户。该小节已改为「执行时向用户的交代」，写的是要求 AI 做的动作。

但这里有个必须诚实说明的缺口：**skill body 是给 agent 读的，用户在界面上看不到它**。所以「告诉用户怎么用」目前只解决了一半——规范里有了这段话，但没有地方展示给用户。要真正生效，还需要在 UI 上露出（见 §9.6）。我把这个缺口写进待确认，而不是假装已完成。

### 我考虑过但否掉的答法

- ❌ 新建一个"标准生图 skill" —— 会变成 `image-generation` 的第二份，且触发它现有 40 条断言的维护成本
- ❌ 只写三个分类 skill，不写 `image-prompt-standard` —— 那提示词标准就没有单一归属，三个 skill 各自写一套写法，又是三份副本
- ❌ 把 skill 放进新建的独立 pack 目录 —— 会臆造工程层级；`builtin` 就是现成的、随产品分发、斜杠命令可引用的位置
- ✅ 四个 skill 分层、互相引用、总数断言同步更新

## 9.4 我猜测你的顾虑

| 我猜你在担心 | 依据 | 可能猜错的地方 |
| --- | --- | --- |
| 这些约束只存在于这次对话里，过几天 agent 和我都忘了 | 你专门说"否则过一会儿就忘记了" | —— |
| 写文档没人看，必须变成机器可读、可加载的东西 | 你要的是 skill 而不是 markdown 文档 | 你可能也想要一份给人看的版本（文档里已有） |
| 后期 AI 自动化要能按名字找到规范 | 你说"通过命令斜杠去生成的时候，是引用哪个 skill" | —— |
| 不想让我把它做成开发用的内部约定 | 你说"不是让你开发用" | —— |

## 9.5 我的回复（完整）

> 明白，要交付的是**产品资产**（可导入、可被斜杠命令引用的 skill），不是给我看的文档。我先摸清项目现有的 skill 格式，避免造出无法加载的文件。
>
> （核实后）
>
> ## 先说一个必须纠正的前提
>
> 你说的"标准生图的 skill"，**项目里已经有了** —— `packages/instructions/pkg/pack/builtin/assets/skills/image-generation.skill.md`，105 行，还带一个专门的测试断言它约 40 条流程规则（`builtin_test.go:64`）。再写一个"标准生图"就是复制第二份，违反唯一事实源。
>
> 而且它自己就写明了一句关键的话：「视觉风格、构图、景别等业务要求来自业务 prompt 或用户在表单中选择的动态技能包」。**它把"提示词怎么写"这一层委托出去了，而这一层此前根本不存在。** 这才是真正缺的那块。
>
> 所以正确切法是四层，各管一件事：
>
> | 关注点 | skill |
> | --- | --- |
> | 设定文本怎么写 | `character-writer` / `scene-writer` / `prop-writer`（已有） |
> | **提示词字符串怎么组织** | **`image-prompt-standard`（新增）** |
> | **这一类的视图规划与一致性锚点** | **`character-image` / `scene-image` / `prop-image`（新增）** |
> | 表单、路由、提交、落库、通知 | `image-generation`（已有，不动） |
>
> ## 我写了什么
>
> 四个新 skill，全在 `packages/instructions/pkg/pack/builtin/assets/skills/`：
>
> | 文件 | name | title | document_category |
> | --- | --- | --- | --- |
> | `character-image.skill.md` | `character-image` | 角色出图规范 | character |
> | `scene-image.skill.md` | `scene-image` | 场景出图规范 | scene |
> | `prop-image.skill.md` | `prop-image` | 道具出图规范 | prop |
> | `image-prompt-standard.skill.md` | `image-prompt-standard` | 生图提示词标准 | 无（跨类别） |
>
> 每个都按同一骨架写：
>
> 1. **与其它 skill 的边界** —— 明确写"本 skill 不重复定义流程，引用 `image-generation`"，防止以后有人在这里补流程
> 2. **目标单位** —— H2 = 实体，H3 = 变体，写死"不得把变体另开成二级标题"
> 3. **默认视图集** —— 角色 4 视图（正/侧/背/面部）、场景 3 视图（建立/中景/细节）、道具 3 视图（单体/侧后/细节）
> 4. **一致性锚点** —— 每类一组必须逐条重复写出的属性，这是跨镜头一致的唯一保障
> 5. **变体表达** —— `角色名（时期/状态）`、`场景名（雨夜）`、`道具名（收紧袋口）`
> 6. **参考图与延续** —— 主图作为后续视图的参考
> 7. **禁止事项** —— 含"不伪造 sectionId / assetId""不把 Markdown 标记和提及链接当提示词"
> 8. **完成检查** —— 可勾选的清单
> 9. **使用说明（给用户）** —— 你要的那段（§9.7 已纠正：这段的读者应是 AI，不是用户）
>
> `image-prompt-standard` 额外定义了**七段结构**（主体 → 视图构图 → 形态细节 → 材质色彩 → 环境光 → 一致性锚点 → 负面约束）、**长度区间 60–150 字**、**变体写法（锚点复述 + 差异）**、以及**禁止混入提示词的内容清单**（Markdown 标记、章节注释、提及链接、剧情对白、内部 ID、参数名）。
>
> ## 前八轮的结论已经固化进去
>
> 这些不是文档里的口头约定，是写进 skill 的可执行规则：
>
> - 变体不得另开 H2（否则"属于同一实体"的关系丢失、道具清单虚高）
> - 一册 ≤ 50 个实体（对齐服务端 `maxGenerationBatchItems = 50`）
> - 变体提示词必须复述锚点，禁止写"同上""其余不变"
> - 场景变体的时间/环境维度来自剧本场次（`场号 时间 环境 地点`）
> - 不把 Markdown 标记、`<!-- section-id -->`、@提及链接当提示词内容
> - 多视图 ≠ 多个采样：视图是不同提示词的不同任务，采样是数量参数
>
> ## 一处必须诚实说明的缺口
>
> 你说的"要告诉用户怎么使用"——我在每个 skill 里都写了「使用说明（给用户）」这一节，但 **skill body 是给 agent 读的，用户在界面上看不到它**。所以目前这句话只落在文件里，没有露出口。
>
> 要真正解决"过一会儿就忘记"，还需要一个展示面（见下）。我不会假装这块已经做完。
>
> ## 技术验证
>
> - `go test ./pkg/pack/builtin/` 通过（内置包解析 + 三条断言：总数 13、非跨类别 skill 必须有 `document_category`、`template_id` 必须为空）
> - 同步改了两处：`builtin_test.go` 的技能总数 `9 → 13`；例外清单加入 `image-prompt-standard`（它和 `image-generation` 一样是跨类别 skill，不该有 `document_category`）
> - `//go:embed assets` 会自动打包新文件，不需要额外注册

## 9.6 这一轮的遗留

要让「怎么用」真正到达用户，还缺一个展示面。

我原本列了三个候选（斜杠菜单显示 skill 摘要、设置页技能详情页展示 skill 全文、资源预览栏引导卡）。**§9.7 的纠正把前两个否掉了**——skill body 是 AI 执行规范，把它展示给用户等于把祈使句当成用户说明。所以只剩一条：

| 方案 | 做法 | 代价 |
| --- | --- | --- |
| 3 | **在文档工作区的资源预览栏，给初次使用的类别文档显示一次「怎么写才能出好图」的引导卡** | 中，但正好落在本轮要做的那个面板里 |

理由：用户忘记约定的时候正是在写文档的时候，提示必须出现在那个位置。而且引导卡的内容是**给用户的话**，与 skill 里的 AI 规范是两份不同文本，不能互相替代，也不该合并。

## 9.7 修正：skill 的读者是 AI，不是用户

### 你的纠正

> 上述 的skill  是给AI  生成图片使用的 不是给用户的

### 我原来错在哪

我在四个 skill 里各写了一个「使用说明（给用户）」小节，用第二人称直接对用户说话（"你用 `##` 写角色名…"、"点「设为主图」定下形象"）。

这是把两种完全不同的文本混成了一种：

| | 读者 | 载体 | 写法 |
| --- | --- | --- | --- |
| **执行规范** | AI | skill body | 祈使句、规则、判定条件、禁止项 |
| **使用说明** | 用户 | 产品界面 / 文档 | 第二人称、步骤、界面位置 |

skill body 是**模型上下文的一部分**，只会被 agent 读进上下文。把给人看的第二人称说明写在这里，用户永远看不到，还占掉技能长度、稀释真正的执行规则——两头都没落地。

### 现在的处理

**skill 里改成 AI 视角**，四个 skill 各加两处：

1. 边界一节补一句：「本 skill 的读者是执行生成的 AI。它是执行规范，不是给用户阅读的说明文档，不要整段展示给用户。」
2. 原「使用说明（给用户）」小节改写为「**执行时向用户的交代**」—— 内容是**要求 AI 做的动作**，不是给用户看的文字：

   - 提交前用一句话说明将按本规范出哪几张图
   - 用户漏写一致性关键项时指出缺哪一项，不自行编造
   - 用户把变体写成独立二级标题时，提醒改为 `###` 并说明理由
   - 用户把角色长相或剧情写进场景/道具正文时，指出不属于该层提示词
   - 出图后说明哪张是主图、可切换版本
   - **同一句提醒不要每次生成都重复，只在对应情形出现时说一次**

最后一条是刻意加的：不约束频率的话，AI 每次生成都复述一遍规范，用户会觉得被叨扰，反而更快忽略。让提醒"只在出错时出现"，才可能被读到。

### 你那句要求的落点随之明确

「告诉用户怎么使用」由**两个载体分担**，不是塞进 skill：

| 谁来说 | 说什么 | 在哪 | 状态 |
| --- | --- | --- | --- |
| AI（对话内） | 这次出哪些图、缺什么、哪里写错了、主图是哪张 | skill 的「执行时向用户的交代」 | ✅ 已完成 |
| 产品（界面） | 这类文档怎么写才出好图、`##`/`###` 怎么分、一册 50 个上限 | 资源预览栏引导卡 | ❌ 未做（C5） |

所以"段落约束过一会儿就忘记了"的正解是 **skill 约束 AI 的行为 + 界面在写文档的地方提示用户**，而不是把说明写进 skill。

---


<a id="附录A"></a>
# 附录 A：代码事实索引

> 按「问题」归类，便于回查。全部为【结构】级证据。

## A.1 文档类别与描述符

| 结论 | 位置 |
| --- | --- |
| 五类 + 资料集中在一张描述符数组 | `apps/workspace/src/domains/documents/lib/categories.ts:26-38` |
| 服务端模板分支五类共用一个 case | `services/server/internal/service/document/document_templates.go:45` |
| 类别可从标题/内容推断 | `services/server/internal/service/document/document_category_inference.go:83-90` |
| `DocumentCategory` 联合类型 | `apps/workspace/src/domains/documents/stores/types.ts:45-46` |

## A.2 「H2 = 一个资源」

| 结论 | 位置 |
| --- | --- |
| 服务端层级常量 = 2 | `services/server/internal/service/document/document_resources.go:13` |
| 前端层级常量 = 2 | `apps/workspace/src/domains/documents/lib/sections.ts:23` |
| 只匹配严格相等层级（不匹配则丢弃） | `document_resources.go:214-222` |
| 分镜与其他类别走同一层级过滤 | `document_resources.go:92-96` |
| 资源记录字段（含 `CanGenerate`） | `document_resources.go:101-117` |
| 资源 ID = `category:documentId:blockId` | `document_resources.go:102` |
| 只有四类产出资源 | `document_resources.go:123-130` |
| 提示词只剥离图片行与 section-id 注释 | `document_resources.go:224-237` |
| 已生成图数按 documentId+sectionId 聚合 | `document_resources.go:55-81` |

## A.3 段落身份与锚点

| 结论 | 位置 |
| --- | --- |
| 无锚点时身份 = hash(文档\|层级\|序号\|标题) | `services/server/internal/service/document/section_anchor.go:203-211` |
| 缺锚点会被自动补齐（任意层级） | `services/server/internal/service/document/sections.go:174-205` |
| 补锚点会改正文+`Version+1`+`IsDirty` | `sections.go:155-172` |
| 锚点注释格式 | `sections.go:478-480` |
| 一个文档装两个实体有测试覆盖 | `services/server/internal/service/document/document_resources_test.go:23-93` |

## A.4 生成 / 选用 / 回写

| 结论 | 位置 |
| --- | --- |
| 段落图片生成入口 | `apps/workspace/src/domains/documents/components/WritingEditor.tsx:183-198` |
| 段落级生成工作区 | `apps/workspace/src/domains/documents/components/DocumentSectionGenerator.tsx:205-264` |
| 画布参考图上下文还原 | `apps/workspace/src/domains/episode/lib/canvas-generation.ts:16-32` |
| 每次生成自动改主图 | `services/server/internal/service/generation/generation_tasks_service.go:1003-1026` |
| 主图命中判断（前端） | `apps/workspace/src/pages/ProjectOverview.tsx:1757-1763` |
| 切主图接口 | `PUT /generation/selected-assets` |

## A.5 批量能力

| 结论 | 位置 |
| --- | --- |
| 上限 50 项、并发 3 | `services/server/internal/service/generation/generation_batch.go:11-14` |
| 批次状态聚合（failed/partial/completed） | `generation_batch.go:82-101` |
| 路由 `POST /generation/batches` | `services/server/internal/http/routes/routes.go:274` |
| 路由 `GET /generation/batches/:batchId/tasks` | `routes.go:276` |
| 任务上的批次元数据字段 | `services/server/internal/domain/generation_models.go:12-14` |
| 任务查询无 limit = 全量 | `apps/workspace/src/domains/generation/api/generation.ts:260-284`、`generation_tasks_service.go:1162-1164` |

## A.6 现有批量 UI（全部为文件内私有）

| 成员 | 位置 |
| --- | --- |
| `openImageGenerationBatch` | `apps/workspace/src/pages/ProjectOverview.tsx:374-377` |
| `confirmBatchGeneration` | `ProjectOverview.tsx:403-487` |
| `DocumentResourcesDialog` | `ProjectOverview.tsx:604-774` |
| `DocumentResourceCard` | `ProjectOverview.tsx:776+` |
| `BatchSelectionToolbar` | `ProjectOverview.tsx:733-741` |
| `overviewBatchGenerationItems` | `ProjectOverview.tsx:1824-1865` |
| `generationBatchRequestForSection` | `ProjectOverview.tsx:1867-1921` |
| `batchGenerationReferences` | `ProjectOverview.tsx:1923-1943` |
| `batchMentionReferenceInputs` | `ProjectOverview.tsx:1945-1966` |
| `generationBatchNotificationTarget` | `ProjectOverview.tsx:1968-1988` |
| `isFailedGenerationBatchStatus` | `ProjectOverview.tsx:1990-1991` |

## A.7 文档工作区资源栏现状

| 结论 | 位置 |
| --- | --- |
| 资源栏按钮只在分镜文档出现 | `apps/workspace/src/domains/documents/components/DocumentHeaderActions.tsx:63-76` |
| 面板开关限定分镜 | `apps/workspace/src/domains/documents/components/WritingWorkspace.tsx:38` |
| 面板只有分镜文字摘要 | `apps/workspace/src/domains/documents/components/StoryboardTimelinePanel.tsx`（252 行） |
| GAP 记录 | `docs/parity/GAP.md:158`、`GAP.md:220` |

## A.8 重复清单（复用性问题）

见 §1.3 第二步的表格，共 10 处前端 + 3 处服务端。

## A.9 按类别硬编码的能力

| 能力 | 位置 | 写法 |
| --- | --- | --- |
| 角色可选用音频 | `ProjectOverview.tsx:691-692` | `descriptor.key === "character"` |
| 场景可触发生成 | `apps/workspace/src/domains/episode/lib/canvas-graph.ts:364` | `reference.category === "scene"` |
| 资源层级 | `document_resources.go:13` / `sections.ts:23` | 常量 2 |
| 「人物」文案漂移 | `canvas-graph.ts:468` | `character: "人物"` |

## A.10 剧本场次结构证据

| 结论 | 位置 |
| --- | --- |
| 场次标题含场号/时间/地点 | `services/server/internal/service/document/workspace_state_service_test.go:1086` |
| 分镜组标题含总时长 | `services/server/internal/service/generation/storyboard_video_resources_test.go:208` |
| 技能用 `document_category` 声明目标册 | `apps/workspace/src/domains/settings/lib/skill-markdown.test.ts:12-25` |
| 已存在角色/场景/道具写作模板 | `apps/workspace/src/domains/agent/lib/document-runtime.ts:152-283` |

## A.11 技能资产清单（本轮新增）

目录：`packages/instructions/pkg/pack/builtin/assets/skills/`，由 `builtin.go:13` 的 `//go:embed assets` 自动打包，新增文件无需注册。

| 文件 | name | title | document_category | 职责 |
| --- | --- | --- | --- | --- |
| `character-image.skill.md` | `character-image` | 角色出图规范 | `character` | 视图规划、身份锚点、时期/服装变体 |
| `scene-image.skill.md` | `scene-image` | 场景出图规范 | `scene` | 建立镜头、空间锚点、时间/天气变体 |
| `prop-image.skill.md` | `prop-image` | 道具出图规范 | `prop` | 单体/角度/细节、材质尺度锚点、状态变体 |
| `image-prompt-standard.skill.md` | `image-prompt-standard` | 生图提示词标准 | 无（跨类别） | 七段结构、长度、变体写法、禁止混入内容 |

四层的职责边界（互不重复）：

| 关注点 | skill |
| --- | --- |
| 设定文本怎么写 | `character-writer` / `scene-writer` / `prop-writer`（已有） |
| 提示词字符串怎么组织 | `image-prompt-standard`（新增） |
| 这一类的视图规划与一致性锚点 | `character-image` / `scene-image` / `prop-image`（新增） |
| 表单、路由、提交、落库、通知 | `image-generation`（已有，不改） |

同步改动：`builtin_test.go` 技能总数 `9 → 13`；例外清单加入 `image-prompt-standard`（与 `image-generation` 同为跨类别 skill，不该有 `document_category`）。验证：`go test ./pkg/pack/...` 通过。

**读者约定**（见 §9.7）：这四个 skill 的读者是执行生成的 AI，正文用祈使句写规则，**不写面向用户的第二人称说明**。原「使用说明（给用户）」小节已改为「执行时向用户的交代」，内容是要求 AI 在对话里说哪些话、按什么频率说。给用户看的「怎么写才出好图」属于产品界面文案，不能放进 skill。

---

<a id="附录B"></a>
# 附录 B：你已做的决策

| # | 决策 | 内容 | 你的原话/来源 |
| --- | --- | --- | --- |
| 1 | 批量入口 | **文档工作区资源预览栏** | 「文档工作区资源预览栏（推荐）」 |
| 2 | 批量参数 | **直接用记忆设置，不弹窗** | 「批量直接用记忆设置，不弹窗（推荐）」 |
| 3 | 并行分工 | GPT 先做编辑器侧；我接结果侧 | 「在你前面 我会让gtp 先做一部分 你在弄」 |
| 4 | 设计参照 | `E:\Amireux\Downloads\Image Generation UI Design` | 「如代码E:\Amireux\Downloads\Image Generation UI Design」 |
| 5 | 阶段 | 先分析，不写代码 | 「先分析设计稿 我后面会让你继续工作 你在弄」 |
| 6 | 关注点 | **核心是数据模型，不是 UI** | 「我的意思 核心的功能 不是UI」 |
| 7 | 生成规范形态 | **写成可导入的 skill**，不是开发文档 | 「生成道具、生成角色、生成场景的skill就是他们的规范」 |
| 8 | skill 定位 | **产品资产**：后期作为插件导入、斜杠命令按名引用，不给开发用 | 「这些skill不是让你开发用是后期我需要使用当做一个组件插件导入进来」 |
| 9 | skill 必含内容 | 必须写明**用户怎么使用**，否则段落约束会失效 | 「要告告诉用户怎么去使用你否则你的你说的那些什么段落约束过一会儿就忘记了」 |

**决策 2 的一个补充**（我提出、你未反对）：首次运行时记忆为空，需要回退弹一次设置窗。这是空值分支，不是常态弹窗。

---

<a id="附录C"></a>
# 附录 C：待确认事项

> 这四项我**没有核实完**，写在这里而不是写成结论。

| # | 事项 | 为什么要紧 | 影响面 |
| --- | --- | --- | --- |
| C1 | `store.load()` 是否一定在解析资源**之前**补齐锚点 | 若补锚点发生在资源已生成、选中图已落库之后，会出现 id 漂移 → 已选图变孤儿。这是「用户数据第一」里最危险的一类 | 批量出图结果的长期有效性 |
| C2 | 同名实体跨册歧义（两册都有「青璃」） | `@提及` 与资源卡按标题匹配，撞名会指错；需确认是否有「文档名 + 标题」消歧 | 引用正确性、批量勾选是否漏项 |
| C3 | 版本序号语义 | 一次生成 N 张（`params.count`）与多次生成 N 个 task 需合并成一条时间序；删除/失败任务要过滤 | 结果面板「版本 N / M」的准确性 |
| C4 | 主图长期语义 | 要不要服务端加 `autoSelect: false` 开关；不加则面板需提示「重新生成会重置主图」 | 是否需要动后端 |
| C5 | 「怎么写才出好图」如何到达用户 | 该内容不能放进 skill（那里是 AI 规范）。需要产品侧在资源预览栏给首次使用的类别文档显示引导卡，内容与 skill 是两份不同文本 | 「告诉用户怎么用」是否真正生效 |

---

<a id="附录D"></a>
# 附录 D：收敛建议与实施顺序

> 尚未实施，仅为方案。

## D.1 类别能力表（建议）

沿用项目已有的 `workflow-node-capabilities.ts` 模式：视图只查表，不判类型。

```
category    kind        resourceLevel  memberLevel  primaryOutput  supportsAudio
character   catalog     2              3            image          true
scene       catalog     2              3            image          false
prop        catalog     2              3            image          false
storyboard  sequence    2              3            video          false
screenplay  source      2              3            —              false
```

三个 `kind` 的语义差别（不能合并）：

| kind | H3 含义 | 有序 | 可互换 | 产出 |
| --- | --- | --- | --- | --- |
| `catalog` | 变体/视图 | 否 | 是 | 图 |
| `sequence` | 序列成员（镜号） | **是** | 否 | 视频 |
| `source` | 场内动作/对白 | **是** | 否 | 无 |

## D.2 实施顺序（建议）

| 步 | 内容 | 为什么这个顺序 |
| --- | --- | --- |
| 0 | **技能规范（4 个 skill）—— 已完成，见 A.11** | 规范先于实现，否则接线时又会各自发挥 |
| 1 | 抽 `ProjectOverview.tsx` 私有批量函数/组件到共享位置 | 不抽就要复制第 2 份 |
| 2 | 类别能力表 + 层级声明化（替换 A.9 那批硬编码） | 后面所有环节都查这张表，早做省返工 |
| 3 | 层级不匹配时报错，不静默空 | 小改动，防 AI 写错层级后无从排查 |
| 4 | 批量出图（编辑器侧勾选 + 结果面板） | 本轮真正目标 |
| 5 | 收敛 A.8 的重复清单，消除「人物/角色」漂移 | 顺手但单独一次改动 |

## D.3 分册约定

- 一册 ≤ 50 个实体（受 `maxGenerationBatchItems = 50` 约束）
- 拆册依据：集 / 幕 / 章（叙事单位），不是实体数量
- 一册 = 一个 run 的天然单位

## D.4 四层结构（已定）

| 层级 | 含义 | 例子 |
| --- | --- | --- |
| 项目 | 整部剧 | 摆烂修仙记 |
| 文档 | 一册设定集（容器） | 道具设定、第 1 集角色 |
| H2 | 一个实体（catalog）/ 一组镜头（sequence）/ 一个场次（source） | 青璃、第 01 组、1-1 |
| H3 | 变体 / 镜号 / 场内动作（按 kind 不同） | 青璃三视图、镜头 02 |

---

<a id="附录E"></a>
# 附录 E：变更记录

- **2026-10-20 初版**：建立本文，按时间序记录 8 个问题与 5 轮回复，含代码事实索引。
- **2026-10-20 重构**：按你的要求改为「一问题 → 我的思考与猜测 → 我的回复」结构，补齐每轮的检索过程、推理链条、被否掉的答法、猜测依据与可能猜错之处；新增附录 A（代码事实索引，按问题归类）、附录 D（实施顺序）。
- **2026-10-20 追加问题九**：记录「把规范写成可导入 skill」这条要求，新增 `character-image` / `scene-image` / `prop-image` / `image-prompt-standard` 四个内置 skill 并写入附录 A.11；确认标准生图 skill 已存在（`image-generation`）因此不重复创建；新增待确认项 C5（使用说明如何到达用户）。
- **2026-10-20 追加 §9.7 修正**：按你的纠正「skill 是给 AI 生成图片使用的，不是给用户的」，四个 skill 中面向用户的「使用说明」小节改为 AI 视角的「执行时向用户的交代」，并在边界一节声明读者是 AI、不要整段展示给用户；9.6 的三个候选方案收敛为只剩界面引导卡一条；C5 措辞随之改写。


## 2026-10-21：文档 H2 批量图片 P0 与原型接线

本节记录实现取舍；功能状态仍只见 GAP.md。采用 `.cache/delegates/design-document-automation.md` 的当前版本。用户随后用截图纠正批量按钮位置，并指定 `E:/Amireux/Downloads/Image Generation UI Design/src/App.tsx`、`src/index.css` 为交互参考：**“全选 / 批量生成”在正文格式工具栏右端**，右栏展示“段落图片 / 生成结果”。这条最新要求覆盖早先将批量按钮放在资源栏顶部的安排。按钮在该图片资源视图打开时出现。

- `WritingWorkspace` 提供明确的工具栏挂载槽，`MarkdownHybridEditor` / `TiptapToolbar` 只接受通用 actions 插槽；`DocumentResourcePanel` 用 React portal 把同一控制器的 `DocumentBatchToolbar` 放入此槽。没有第二份批量状态、DOM 查询定位按钮或编辑器重挂。资源卡采用原型的大图、标题与版本同行、横向缩略图、重新生成和设为主图；主图按文档与章节独立选用。
- 勾选与关联标记是 ProseMirror decorations；唯一内存 store 按 `(projectId, documentId)` 隔离，只保存当前页面选择、提交保护、回执和已观察 task ID。meta-only 事务不改正文、不入 undo、不触发保存。关联曲线用真实章节 ID 配对，随滚动、尺寸、正文与卡片布局变化更新；隐藏不可见端点，窄屏不画跨栏线。
- 概览的请求组装抽到 `generation/lib/section-batch-requests.ts`，卡片与资源弹窗抽到 documents；原有视频分支保留。图片侧首次没有记忆设置时弹设置，有记忆直接提交；模型/优化路由/提示词包失效时显示错误，不能偷偷换成第一可用模型。设置入口可单独保存，不强制提交。
- 提交前重新读取资源并对照当前保存正文，阻止未保存/冲突、缺失/重复锚点、超过 50 实体、H3 变体聚合、只有标题/图片/注释/编辑器空白占位的目标。浏览器实测发现 `&nbsp;` 会误判非空，已纳入预检和回归。P0 不补锚点、不重写旧资源关联。
- 历史每页明确请求 500 条，读到短页、task ID 去重；失败保留旧显示且禁止按未完整读取的历史提交。成功资产按 `createdAt`、task ID、原始 slot 排序，不用 params.count，也不将删除后的数组下标当原槽位。失败任务留下的图片另列，不冒充成功版本。并发 offset 分页不是一致快照，读取中明确提示，后续重验。
- POST 原回执保留未受理项与原分母，按资源展示执行状态，允许只重试明确失败项。重复点击有同步内存锁；网络/提交异常按结果未知保护，不自动补发；用户核对创作台后可显式解除。刷新只能恢复任务历史，不能恢复没有 task 的失败项，尚无持久 run 或服务端幂等保证。
- UI 按用户截图使用“主图 / 设为主图”，它仍是现有 selected-assets 当前选用语义。关联说明展开后说明新任务成功会替换主图、历史保留，并非定稿锁。手选 POST 使用真实 task ID、slot、文档 ID 与章节 ID；失败保持旧结果。共享选用缓存替换补上文档维度，避免不同册的同章节键相互覆盖。
- 人类写作引导通过关联说明展开显示，沿用角色/场景/道具类别描述符；没有把 AI skill 正文当产品文案，没有复制原型的模拟计时器、硬编码图片或全局单一主图状态。

数据安全核对：①无持久 schema 变更；②无解析失败清空；③无迁移；④无服务端 RawMessage 改动；⑤未触碰画布双状态；⑥媒体与选用继续由既有后端落盘，UI 待响应再更新；⑦未移动/删除资产路径；⑧提交、读取、选用失败均有可见错误且保留已有结果。原有脏文件与四份 skill 改动保持，不纳入本次实现改写。

验证：前端相关 13 个测试文件、83 项通过，覆盖旧概览、分镜工作区、设置/API、主图写入、非连续槽位与分页、章节/正文预检、部分受理/全拒绝/超时、重复点击、decorations 不写正文和不入撤销。真实浏览器读取既有项目确认无运行错误；有图片的视觉与交互用浏览器拦截的临时响应，验证工具栏位置、3 项全选、候选 1/4→2/4、主图按钮、重新生成面板、关联线和重新打开后的选择，桌面 1600×1050 / 窄屏 390×844 截图已核对。测试未产生真实写请求，前后文档 API 响应一致；未消耗供应商额度，因此不能宣称真实供应商出图已实测。截图仅在 `.cache/delegates/document-automation-*.png`。

本轮范围为 P0 与用户当轮要求的原型视觉（关联线提前落地）；H3 安全身份升级、持久 run、定稿锁、AI 多视图规划、分镜视频流水线、画布采用仍属于后续阶段，未实现。拖拽调整资源栏宽度未实现。

质量门补记：最终前端 `pnpm lint` / `pnpm format` / `pnpm build` 均通过；最后加入项目切换保护后，控制器 5 项测试再次通过。`packages/instructions` 的 `go test ./pkg/pack/...` 通过。本轮未改服务端实现，未执行后端 task check/test；构建仅保留原有大 chunk 提示。


### 2026-10-21：按当前项目 UI 增量集成（以本节为准）

用户用现有“新角色”页面明确纠正范围：保留当前项目 UI，只补必要功能。撤回原型整页换肤、标题元信息、正文重排、格式菜单收纳及贯穿顶部的独立右栏；AppLayout 和主题 tokens 无本轮修改。原型仅作为新增候选卡、重生成展开和关联线的交互参考，控件采用项目既有颜色和样式令牌。

角色／场景／道具文档在原编辑器中直接显示章节勾选与工具栏右侧批量操作，无须先打开资源栏。DocumentResourcePanel 的同一控制器保持挂载，仅按资源开关显示预览；点击批量生成展开原资源栏位置并走原提交链路，关闭预览保留勾选且不重挂编辑器。只含标题或空白正文的章节继续禁用生成，不为展示效果修改文档或补造描述。上述旧记录中“按钮仅在资源视图打开时出现”已由本节取代。

验证：使用真实现有“新角色”文档只读截图，对照用户截图确认标题、正文、左侧目录、全部格式工具与顶部栏保持。浏览器临时响应验证 3 项勾选、候选、关联线、重生成、关闭／打开资源栏保留编辑器 DOM 与勾选、窄屏和暗色；所有 API 写请求均拦截，实际写请求为 0，前后服务端文档响应一致。相关 6 个测试文件共 30 项通过，lint／format／build 通过；构建保留原有大 chunk 提示。未调用真实生图供应商。

数据安全复核：①未改持久字段；②未加静默重置；③无迁移；④未改服务端 RawMessage；⑤未碰画布状态；⑥沿用原保存与选用确认；⑦未移动或删除用户资产；⑧读取、提交与选用失败仍显式显示。截图位于 .cache/delegates/document-generation-integrated-*.png，结果截图使用临时测试响应，不是用户真实生成资产。


### 2026-10-21：标题与正文左边界修正

用户截图指出标题被向右顶。根因是原 `.tiptap-editor-surface` 的 60px 块菜单占位叠加行内勾选框占位。仅在 `.project-writing-page` 下取消内部缩进，把块菜单移到页面既有左侧留白；生成勾选框使用 decoration 标记的标题定位，在左侧独立占位，不推移文字。窄屏在页面样式唯一入口保留 48px 共享留白，菜单缩为握柄，文档名、段落标题与正文仍对齐。名称未改写：文档 input 使用 document.title，结果卡使用对应 resource.title。

浏览器 1600／768／390 宽验证三个文字左边界误差小于 1px，菜单与勾选框没有重叠、均可点击、无横向溢出，展开预览后 3 条关联线正常；无 API 写请求，服务端文档前后相同。相关 3 文件 17 测试通过，decorations 仍不改变 Markdown／JSON／撤销历史／自动保存。数据安全八项与上一节相同，均未新增持久化或资产路径改动。截图 `.cache/delegates/document-generation-alignment-*.png` 使用浏览器临时响应。


2026-10-21 控件顺序补充：按用户要求交换左侧勾选与悬浮块菜单的位置，最终从左到右为“勾选框 → 悬浮块操作 → 段落标题”，文字对齐不变。仅调整 tiptap.css 的留白定位；浏览器在 1600／768／390 宽检查顺序、不重叠、菜单打开、勾选及关联线，全部通过；无写请求、文档内容不变。截图 `.cache/delegates/document-generation-controls-*.png`。

### 2026-10-21：悬浮块菜单收敛为一个图片入口

按本地效果代码 `E:/Amireux/Downloads/Image Generation UI Design/src/App.tsx` 的 BlockMenu 与 `src/index.css`，在原 H2 块菜单顶部补充“基于当前段落生成图片”卡片及“使用标题与正文作为提示词”说明。菜单宽度、图标容器、圆角和留白参考原型，配色复用项目主题令牌；原转换、缩进、评论、剪切、复制、删除等编辑操作保留。移除该菜单底部先前补加的图片、视频、音频三个入口，其他位置的媒体能力不受影响。

菜单只传当前章节上下文，WritingEditor 复用既有 openSectionGeneration 打开图片生成弹窗，不另建生成流程。相关 3 个测试文件共 17 项通过，覆盖当前章节标识与正文正确传递、菜单关闭以及文档 JSON／onChange 不变；lint、format、build 通过，构建仅有既有大 chunk 提示。浏览器在 1600／390 宽验证菜单可见、无多余媒体入口、点击带入对应标题与正文。测试响应临时拦截，API 写请求为 0，前后服务端文档一致，未调用真实生图供应商。截图 `.cache/delegates/document-generation-block-menu-*.png`。

数据安全八项复核：①无持久字段改动；②无静默重置；③无迁移；④无服务端 RawMessage 改动；⑤无画布双状态改动；⑥沿用既有生成与保存流程；⑦无资产目录或路径改动；⑧未改变错误反馈与失败时保留数据的行为。

### 2026-10-21：设为主图后立即同步页面

用户反馈“点击没有变化，刷新才生效”。根因是应用 SWRProvider 使用独立缓存，而 DocumentGenerationResult 保存成功与 useDocumentGeneration 任务完成两处刷新未传入当前 provider 的 mutate，默认全局 mutate 无法更新页面所读缓存。两处均改为通过 useSWRConfig 获取 mutate，传给既有 refreshSelectedGenerationAssetDependents；不增加另一份主图状态，不改选用 API 或保存语义。

新增独立 SWR provider 集成回归：旧代码在保存后找不到新版本“主图”标记，修复后无需重挂或刷新即可更新，旧版本不再显示主图。相关 4 文件 12 项测试及 lint／format／build 通过（保留原有构建大 chunk 提示）。浏览器拦截保存请求验证第三个槽位选用后立即更新、其他章节仍为原主图，未发送实际写请求，前后文档响应相同；截图 `.cache/delegates/document-generation-primary-fixed.png`。本轮验证针对缓存同步，不宣称重新实测后端落盘。

数据安全八项复核：①无持久字段变更；②无静默重置；③无迁移；④无服务端 RawMessage 改动；⑤未触碰画布双状态；⑥只在既有保存 API 成功后更新页面缓存；⑦无素材目录或路径变更；⑧保留保存失败提示及旧选用状态。

### 2026-10-21：H2 图片菜单按文档类别开放

用户指出剧本、分镜仍显示“基于当前段落生成图片”。根因是 WritingEditor 无条件传入生成回调，通用块菜单仅检查 H2。业务接线现复用 documentCategoryDescriptorMap 的 resourcePanel 配置，仅 catalog（角色／场景／道具）传入回调，剧本／分镜／资料隐藏此项；引用资源浮层仍使用原生成回调。没有新增类别清单，也不将业务类别判断放进通用编辑器。

相关三文件 20 项测试通过，包含类别切换回归；旧引用预览测试改为按扩展名称定位，避免新增扩展改变数组位置导致误报。数据安全八项：①持久字段、②解析失败处理、③迁移、④服务端 RawMessage、⑤画布双状态、⑥保存流程、⑦资产路径、⑧用户数据错误处理均未触碰。

lint／format／build 通过。浏览器使用临时响应验证剧本与分镜 H2 菜单隐藏图片入口、保留复制等编辑操作，API 写请求为 0，前后服务端文档响应一致；截图 `.cache/delegates/block-menu-category-screenplay.png` 与 `block-menu-category-storyboard.png`。角色／场景／道具保留入口由组件回归覆盖；本轮浏览器角色临时样本未找到标题而超时，未将其计为浏览器通过。

### 2026-10-24：角色／场景／道具出图规范改为单张干净合成板

用户反馈批量出图把章节正文里的场景与道具一起画进画面，角色图不干净，且一张图里出现多个头会导致脸部漂移。三个 `*-image` skill 的默认产出从「多张独立资产」改为「一张合成板」：角色＝大头定妆照 1 个 + 无头身体视图 3 个（正／45°／背）+ 可选细节条；道具＝四角度板；场景＝空镜多角度板。同时把「只写本体，不写剧情、场景、持有者」写成硬约束，并区分「合成板是同一张图内的版面」与「多视图各自独立提示词」，避免被实现成数量参数。

可选第二张（拆分立绘）默认关闭，必须串行并以第一张作参考图；`image-prompt-standard` 第八节同步改写，说明合成板与多资产的区别。

本次只改内置 skill 文本（4 个文件），无代码、无持久结构改动；`go test ./packages/instructions/...` 通过。注意：批量生成按钮走前端直提接口、不经过 Agent，因此这批 skill 改动不会自动影响批量出图，还需在提示词库补对应补充提示词条目，或后续做按文档类别的自动匹配。

同日补充：实际发给图片模型的文字在**提示词库内置条目**里（`packages/instructions/pkg/pack/builtin/assets/prompts/*.md`，用户在提示词库可覆盖），不在 skill 里。已同步改写 `character-multi-view`（角色设定合成板）、`scene-four-view`（场景空镜多角度板），并新增 `prop-multi-angle`（道具多角度板），内置条目数 10 → 11。批量生成弹窗的「补充提示词」勾选这三条即生效；目前仍需手动勾选，按文档类别自动选中尚未实现。

### 2026-10-25：段落图片悬停与资源栏边界修正

连线中点的段落名称恢复为整段悬停时显示。此前 mouseout 在 H2 与正文的 margin 空白处清空状态，且 DOM 顺序判断将右栏空白误归到最后一节；现在以正文内 H2 到下一 H2 的纵向范围判断同一段，末段止于最后内容块，离开整个工作区才处理 mouseleave。空图片卡也保留 section 标识；切换文档重挂连线监听，避免引用旧资源栏。

资源栏原 align-self:flex-start / max-height:100dvh 导致空态背景不到底，有内容时又超过工作区实际高度并被父级裁切。改为由工作区高度约束并拉伸，末张卡片及展开后的重新生成表单在本栏内滚动；窄屏仍限制到工作区的一半。

自动展开直接读取 DocumentResourcePanel 既有任务与选用图片：当前文档已有图片、任务开始或新增结果时展开。已观察记录只存组件 ref；同一文档的轮询不会反复打开用户关闭的栏，重新进入文档重新判断。不另建请求或持久偏好。新增回归覆盖标签、段落空白、空段落末尾、空图片卡、自动展开、关闭后轮询与新结果。当前会话未提供浏览器控制工具，本轮未复验真实浏览器布局和末项按钮点击，不沿用 10/24 实测结论作为本轮验收。

数据安全八项：①无持久字段变更；②无静默重置；③无迁移；④无服务端 RawMessage 改动；⑤无画布双状态改动；⑥沿用既有生成与保存链路；⑦未移动或删除资产路径；⑧未改变数据错误提示或失败保留策略。

验证：相关 5 个测试文件共 20 项通过；工作区全量 lint、format、build（含 TypeScript）通过，构建保留既有大 chunk 与动态导入提示。

### 2026-10-25：右侧栏宽度统一（生成结果 = 评论）

写作页右侧同一位置轮流显示「生成结果」与「评论」两栏，之前宽度不一致：结果栏固定 356px，评论栏是 `w-[min(420px,90vw)] / md:w-[30%] md:min-w-80`，宽屏下比结果栏宽。现在把 356px 抽成 `--document-rail-width`（`apps/workspace/src/styles/document-generation.css` 的 `:root`），`.document-resource-panel` 与新增的 `.document-comments-rail` 都引用它；评论栏窄屏仍退回覆盖层并限制 90vw，md 以上恢复 356px。内边距同时从 `px-5` 改为 `px-4`，卡片内容列与结果栏对齐（356 − 16×2）。

未改动分镜资源栏（`StoryboardTimelinePanel` 仍是 320px）；若也要统一，把它换成同一个变量即可。验证：CommentsGutter / DocumentResourcePanel / WritingWorkspace 共 11 项测试通过；lint 通过。本轮 build 与 format 未过，原因是工作区其它未完成改动的既有报错（WorkflowNodeView 的 `setUpscaleOpen`、canvasIcons 缺 `upscale`、custom-providers 缺 `openai-videos`、ProjectOverview 的 `activeTab` 提前使用），与本次两个文件无关。

### 2026-10-25：右侧栏互斥，评论优先

问题：角色图片的策展栏（`resourcePanel=open`）默认会因为已有图片/新结果自动展开。用户点「评论」（选区气泡的评论、正文批注标记、头部/编辑器批注按钮都会写 `showComments=true`）时，资源栏仍占着右侧位置，评论栏被 `!resourcesOpen` 挡掉，看起来像点了没反应，两个面板实际都想占同一块位置。

改为三层收口：①`WritingWorkspace` 的 `resourcesOpen` 追加 `!showComments`，评论一开资源栏当帧就收起，不存在共存帧；②同一组件里的 effect 在 `showComments` 为真时从 URL 撤掉 `resourcePanel` 参数，任何入口（含自动展开留下的旧参数、刷新恢复）都会收敛到「只有评论」；③`DocumentResourcePanel` 新增 `autoOpen` 属性，评论栏占用右侧时传 `false`，新生成结果照常记录但不再自动抢回右侧位置，手动打开仍然有效。反向仍然保留：打开资源栏会先 `setShowComments(false)`。

顺带修掉同一父节点下 `DocumentGenerationConnections` 与 `DocumentResourcePanel` 的 key 重复（`projectId:documentId` 相同），分别加 `connections:` / `resources:` / `timeline:` 前缀，避免 React 复用错节点。

验证：`WritingWorkspace`、`DocumentResourcePanel`、`CommentsGutter`、`DocumentHeaderActions` 共 19 项测试通过（新增「评论打开时资源栏关闭且 URL 参数被清掉」「评论占用时新结果不自动展开」两条回归）；`oxlint` 0 错误，改动文件 `oxfmt --check` 通过。数据安全八项均未触碰：无持久字段、无迁移、无 RawMessage、无画布状态、无资产路径改动。

### 2026-10-25：评论栏长批注看不全

评论栏是按正文段落位置绝对定位的镜像视图，标签页是 `overflow-hidden`，滚轮又会转给正文编辑器。因此一条很长的批注（例如 Agent 写回的多段说明）会从卡片顶部一路延伸到面板底边之外，卡片尾部被裁掉且无法滚动——正文到底后也没有多余滚动空间，最后几行永远看不到。

改为「卡片内部滚动 + 底部留白」：`CommentsGutter` 测量评论栏可视高度（`paneHeight`）和卡片在面板内的偏移（`paneTop + top`），用 `commentCardMaxHeight()` 算出卡片最大高度＝面板高度 − 顶部偏移 − 20px，超出部分在卡片正文区域内部滚动，底部始终留 20px 空白；标题行和底部操作条 `shrink-0` 不随内容滚动。滚轮处理同时改为：卡片内部还能滚就交给浏览器，否则仍转发给正文编辑器，保持原有滚动联动。

验证：`CommentsGutter` 3 项、`DocumentGenerationConnections` 8 项测试通过（新增 `commentCardMaxHeight` 的 20px 留白与最小高度断言）；`oxlint` 0 错误，改动文件 `oxfmt --check` 通过。仅涉及视图层，未改批注数据结构与持久化。

### 2026-10-27：段落自动参考与多图角色参考组

目标是把「图片作为生成参考」从隐式块引用语义收敛为两套明确来源：

- **当前段落自身生成**：角色/场景/道具的 image 生成读取本段 Markdown 正文图片（`![...](...)`），正文图优先；没有正文图时回退当前 section 的已选主图和附加参考组。块引用（`>`）和代码块中的图片不参与自动提取。
- **跨段落 @ 引用**：先取该 section 的主图（`project_selected_assets`）和显式附加参考组；只有两者都为空时才回退被引用 section 的正文图。`@A` 不递归解析 A 内的 `@B`。
- **显式参考组**：新增 `project_section_reference_images`（project/document/section/asset + sort_order），主图仍由 `project_selected_assets` 的单选语义维护；附加参考组不改变主图。接口为 `GET /api/v1/projects/{projectId}/document-section-reference-images?documentId=...` 与 `PUT /api/v1/projects/{projectId}/documents/{documentId}/sections/{sectionId}/reference-images`，请求体 `{ assetIds: string[] }`。
- **前后端 Markdown 解析统一**：前端用 Tiptap `MarkdownManager` 解析 image 节点，服务端用 Goldmark `ast.Walk`；两边都排除 blockquote/code 图片，支持列表、表格和 reference-style 图片。前端另提供图片指纹，生成预检会检测「只改图片、提示词清洗后相同」的正文变化。
- **生成请求**：`documentContext.documentVersion` 从当前文档写入请求，服务端在版本不一致时拒绝；批量接口逐 section 解析，不把上一段的参考图带到下一段。任务继续把最终 `referenceAssetIds/referenceUrls` 写入既有 `generation_task_references` 快照。
- **UI**：生成结果卡与段落生成弹窗提供 section 级「管理参考图」，显示主图、附加参考和正文自动参考数量，可加入/移出附加参考；不在正文每张图片旁增加开关。引用块图片要参与时，必须显式加入参考组或设为主图。

验证边界：本轮只做代码与单元/集成测试，未调用即梦/可灵真实额度，未做浏览器验收；供应商参考数量继续走既有 route capability/limit 校验，不按供应商硬编码。相关实现与测试文件：`generation_image_references.go`、`generation_document_context.go`、`generation_mention_images.go`、`generation_runtime_tasks.go`、`repository/generation_task_repo.go`、`markdown-image-references.ts`、`mention-generation-references.ts`、`document-generation-preflight.ts`、`DocumentSectionReferenceManager.tsx`。

### 2026-10-27：副图入口收敛

用户反馈段落参考管理把项目全部已选图片平铺，角色段会混入场景/道具图，且列表过长。现在 `DocumentSectionReferenceManager` 只在结果卡主图右下角提供「副图」按钮，点击打开弹窗；弹窗内只列出当前文档类别（角色/场景/道具）的已选图片，额外参考以「副图 N」chip 管理。正文图片自动参与本段生成、引用块图片不自动参与、主图仍由 `project_selected_assets` 单选语义维护；不新增逐图按钮。

同日修正：副图不再藏在管理弹窗里。结果卡主图下方直接渲染每张副图的小缩略图，点击缩略图与主图共用 `PhotoView` 放大；缩略图角标可移除，末尾「+」只负责添加参考图。查看已有副图只需一次点击，不再“先点管理、再点图片”。

同日再次调整：结果卡改为「水平主图 + 右侧副图栏」。右侧上方显示当前副图大图，下方纵向排列小缩略图，默认可见两三张，多了滚动；点小缩略图会切换当前副图并直接打开 `PhotoView` 放大，点当前副图大图也可放大；右上角加号只负责添加参考图。

### 2026-10-27：副图栏、素材库/上传与旧 section 链接回退

用户最终确认的副图栏不再使用「上方当前副图大图 + 下方缩略图」：结果卡右侧只纵向排列已选副图的小缩略图，点击任意缩略图仍用 `PhotoView` 放大；最下方是「副图」添加块（`ImagePlus` 图标），点击打开同一个素材选择弹窗。空态保留窄栏并直接显示这个添加块。副图缩略图上不再放外部减号，移除操作收进弹窗。

弹窗按用户要求分成三段：第一段主图；第二段已选副图（带 `×`，可在弹窗内移除）；第三段未选择素材（素材库网格）。弹窗复用 `MaterialLibraryImportDialog`，本场景传 `beforeGrid`、`hideSelectedAssets`，所以已选图不会在未选择区重复出现。选择范围是项目图片素材库而不是只看当前文档类别；上传调用既有 `uploadMediaAsset(file, projectId, folderId)`，成功后刷新媒体库并默认勾选为副图。

同日排查「角色册里生成了周正华，但分镜里不显示」：分镜正文的 mention 仍指向旧 id `section_a8750be6908b06e1`，角色册当前 `周正华` section 已是 `section_6fca4b564513f778`，已选图片 `selected-18d1b1fc40e9f627bc500459` 的 `resourceId` 也是后者。前端 `resolveSectionReferenceMarkdown` 与服务端 `generationDocumentSectionReference` 增加同一条回退：先按精确 section id，找不到时按唯一 heading title 找当前 section，并返回当前 id；选中主图、附加参考图和正文图都继续按当前 id 解析。这样不是伪造一张图，而是把旧文档链接接回当前段落。

验证：`DocumentSectionReferenceManager` 5 项（含弹窗内移除、上传后默认选中）、`MaterialLibraryImportDialog` 5 项、`mention-generation-references` 6 项、`mention-resolver` 8 项通过；服务端生成包 `go test ./services/server/internal/service/generation` 通过，新增 `TestMentionResolvesStaleSectionIDByTitle`。工作区 `pnpm build` 通过。浏览器截图 `.cache/character-sidecar-new.png` 确认右侧缩略图与底部「副图」添加块；弹窗视觉未单独截图验收。

数据安全：无数据库字段/迁移；不改主图单选语义；只增加不存在的旧 id 的只读回退，不覆盖原 mention 文档数据；上传沿用既有素材库 API；失败时保留已选状态和错误提示。

### 2026-10-28：副图改为图片内浮层

用户反馈结果卡右侧副图栏会压缩主图内容，且弹窗里主图和副图预览一大一小。现在：

- 结果卡不再保留右侧副图栏，主图占满卡片宽度；主图右上角使用与旧「主图」徽标同款灰底白字按钮：「主图」「副图」。两个按钮都打开同一个素材选择弹窗。
- 已选副图缩略图从 26px 起沿图片右缘纵向排列；超过可用高度时只在缩略图容器内滚动，不再横向铺满或占用主图宽度；点击缩略图仍走 `PhotoView`。
- 弹窗内「主图」与「已选副图」预览统一为 `size-20`（80px），保持同样边框和圆角；素材库、上传、`×` 移除和保存副图流程不变。
- 验证：`DocumentSectionReferenceManager` 6 项、`DocumentGenerationResult` 2 项、缓存刷新 1 项通过；浏览器确认主图/副图徽标同入口、副图缩略图沿右缘竖排且不横向铺开、弹窗主/副图预览同为 80px。

### 2026-10-28：批量提交即占位

用户反馈：勾选段落后点「批量生成」，右侧资源栏要立刻展开并给每个段落显示「生成中」占位，而不是先看到「还没有生成的资源」。

- 新增 `domains/generation/lib/batch-generation-status.ts`：`markBatchGenerationSubmitting` / `applyBatchGenerationReceipt` / `markBatchGenerationSubmitFailed` / `pruneSettledOptimisticStatuses`。资源 key 统一用 `resource.id`；项目页批量弹窗原来内联的「提交前 markGenerating、回执后替换或 markFailed」收敛到这一份。
- `useDocumentGeneration.submit` 在服务端批次返回前先给每个目标 section 种 `markGenerating` 占位；回执后按真实 `taskId` 替换，被拒子项标失败；请求已发出但无回执时保持占位并提示「提交结果未知，请核对创作台任务」，不误报失败；服务端任务状态到达后清掉同资源的乐观层。
- 右栏展开本来就有：`DocumentBatchToolbar` 的 `onGenerate` 会调用 `openResources()`，`DocumentResourcePanel.autoOpen` 也会在出现新的 pending/版本时展开；缺的是提交期间的占位数据。卡片沿用 `DocumentGenerationResult` 既有的 `status.kind === "pending"` 转圈层，不新增卡片形态。
- 批量工具栏角标改为「可提交 + 生成中」的选中总数，避免点完批量生成后计数掉成 0。
- 验证：新增 `batch-generation-status` 5 项、`useDocumentGeneration` 5 项通过；`DocumentResourcePanel`、`WritingWorkspace` 通过；`tsc -b`、`oxlint`、`oxfmt` 通过。`ProjectOverview` 的批量 payload 断言仍失败（期望对象缺少 `notificationTarget`/`referenceBindings` 等既有字段，属工作区既有未完成改动，与本次无关）；未做真实浏览器与供应商出图验收。

### 2026-10-28：Agent 批量逐张通知与跨文档进度

问题（用户截图）：Drami 会话里一次确认 7 张，聊天只回一句就结束；右侧资源栏只显示当前文档的 3 张；通知中心没有这 7 张的任何记录。实测批次 `generation-batch-9a53455af308ee13` 7 项全部 `completed`，跨 4 个文档，其中 2 项因 `context deadline exceeded` 缓存失败、`completed` 却没有任何资产。

- 通知目标：`applyGenerationDocumentContext` 在调用方未显式提供 `notificationTarget` 时，按 `documentId + sectionId` 合成 `document-section` 目标（标题、标题层级/序号、Markdown、纯文本、prompt）。Agent 的单张 `generate_media` 与 `generate_media_batch` 子项都只带 documentContext，因此现在每张完成都会像文档编辑器发起的一样写入 `generation_notifications` 并推送 SSE；批量不再是一批一条，而是逐张一条。
- 进度可见：新增 `AgentGenerationBatchProgress`，挂在 `generate_media_batch` 的 `ToolCallCard` 下，轮询 `GET /generation/batches/:batchId/tasks`，按批次项列出资产标题、目标文档和状态；顶部显示总数、生成中/已完成计数，全部到终态弹一次汇总 toast。跨文档批次不再只看到当前文档的 3 张。
- 回合不中断：`GenerateBatch` / `Generate` 的工具说明和 `GenerationMCPInstructions` 要求结束回合前先用自然语言回执「已接单，N 项生成中，完成后逐张通知、可继续其他工作」，不允许只调用工具不说话；后台继续执行，用户可以直接开下一件事。
- 缓存兜底：生成结果落库改用 `context.WithoutCancel` 的 10 分钟上下文，HTTP(S) 素材失败再重试一次；仍失败时用 `SaveLinkedAssetWithOptions` 保留远程地址作为可见资产并写 `asset_cache_warnings`，避免任务 `completed` 但图片从任务资产里消失。已经丢失的旧任务无法恢复，需要重新生成。
- 验证：`generation_document_context` 2 项、`generation_runtime_assets` 2 项、MCP 契约、`AgentGenerationBatchProgress` 2 项通过；`tsc -b`、`oxlint`、`oxfmt` 通过。`go test ./internal/service/generation` 仍有 4 项 `section_reference_completion_test.go` 失败；本次未改动 section 引用/解析逻辑，属工作区既有未完成改动，需另行处理。

## 2026-10-31：资源卡与图片生成工作台

角色、场景、道具资源栏按文档段落展示卡片，包含尚未生成图片的段落；批量选择位于卡片上，沿用文档批量选择状态。角色卡复用项目总览的角色音频选择及试听，图片生成从卡片打开已有生成弹窗。图片弹窗侧栏按当前文档切换对象，本次会话分别保留提示词草稿；按用户要求关闭时不再二次确认，关闭后会话草稿不持久化。结果仍按各自文档与段落关联。右栏版本计算按段落预分组，编辑器标题装饰只在活动范围变化时刷新。

真实项目检查了角色六张卡、音频入口、图片工作台的角色切换；尚未完成完整性能基线对比、用户提供插画的去棋盘格处理及全链路真实音频／生成验收。生成中切换对象的后台任务持久化依赖既有任务链路，仍需端到端回归。资源与画布持久化结构未改。

同日后续：图片工作台切换保留弹窗外壳，不再二次确认关闭；外部设为主图的结果按素材 ID 或任务与槽位匹配弹窗勾选，历史缩略图调小以适配结果区域。会话草稿仅在弹窗打开期间保留。

图片与视频工作台共用素材侧栏；图片侧栏缩略图读取项目当前选中的主图，未选主图时显示占位。上方副图预览为 96px，下方图片结果为 160px 宽；真实项目检查顾晚主图和结果勾选一致，切换角色时弹窗实例保持不变。

同日继续排查：图片工作台的草稿曾被当作不断变化的 `initialPrompt`，触发生成 hook 的重置 effect；现将草稿初始化与原文基准分开，生成请求仍用原文基准判断是否需要提交编辑后的文本。真实项目中输入临时草稿、切换两个角色后确认草稿保留，未提交生成。图片任务的乐观状态按段落资源和本次请求 ID 绑定，旧请求的完成或失败不会覆盖较新请求；明确的 queued/waiting 状态显示「排队中」。这不改变供应商并发限制或服务端队列策略，未进行真实供应商并发压力测试。

数据保护检查：本次无持久化字段变更、无迁移、无文件移动或删除；未改画布节点或其双份内存状态。既有资源保存接口和错误提示继续使用，图片工作台草稿只在弹窗会话中保存；资源读取失败不会写空数据。

图片工作台选入结果后，资源卡在选中的主图变化时切换到对应版本，并兼容素材 ID 与任务槽位关联。工作台附图区提供等尺寸的添加入口和直接移除按钮；移除沿用原有副图绑定接口，保存失败时保留原图并显示错误。

# 2026-11-01：资源卡主图取消与弹窗同步

资源卡可直接取消主图；没有主图时不回退显示历史大图或默认选中历史缩略图，历史仍保留，用户可选版本重新设为主图。弹窗取消生成结果时按当前已选记录 ID 删除主图关联，服务端确认后同步共享缓存、参考输入和资源卡；失败保持原选择并提示。正文插图与副图仍按原规则作为独立参考，不随取消主图删除。
