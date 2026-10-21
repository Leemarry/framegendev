# 交接：文档资源自动化出图 — 设计方案委托 Claude Code

> 用途：把「角色 / 场景 / 道具 / 分镜」自动化批量出图的设计工作交给 Claude Code。
> **它的职责边界：只做架构、流程、接口契约与实施拆分，不做开发、不写实现代码。**
> 实现任务仍然分派给 DeepSeek 和 GPT。
> 建立时间：2026-10-20
> 本文件由主代理（协调者）编写，Claude Code 只读执行。

---

## 一、给 Claude Code 的指令（直接使用本节）

> 你被要求为 MediaGo Drama 复刻项目（仓库根目录即当前工作区）设计一套**文档资源自动化出图流水线**的架构方案。
>
> **严格边界**
>
> 1. **只做设计**。输出架构、流程、状态机、接口契约、文件级变更清单、分阶段实施计划。**不要写实现代码**，不要修改任何既有文件。
> 2. 允许你写**一个**文件：`.cache/delegates/design-document-automation.md`（设计报告）。除此之外整个仓库只读。
> 3. **不要重新论证产品决策**。§三 列出的决策已由用户拍板，直接作为前提使用；如果你认为某个前提有问题，在报告末尾单列一节「前提异议」，不要绕过它另起方案。
> 4. **不要重复已有分析**。§二 的材料里已有大量代码事实核对，直接引用，不要重扫。
> 5. 不要扫描 `.cache/`、`node_modules`、`dist`、`build`、`coverage`、`.git` 和压缩 bundle（`.cache/ref/web/assets/*.js` 需按组件名 grep，不要整份加载）。
> 6. 不要启动子代理、不要调用其它模型、不要跑测试或构建。
> 7. 遇到材料里标了「待确认」的事项（§五），**必须去代码里核实并给出结论**，不要沿用材料里的猜测。
>
> **完成后在回复里给出**：报告路径 + 不超过 400 字的设计要点摘要 + 你核实掉的待确认项结论。

---

## 二、材料清单

### 必读（先全部读完再动手）

| 文件 | 作用 |
| --- | --- |
| `docs/parity/DOCUMENT-RESOURCE-MODEL.md` | **主材料**。九轮讨论的完整记录：问题原话、代码事实核对、模型结论（册/H2/H3 三层、五类文档三种语义）、设计稿可行性、待确认项、收敛建议 |
| `packages/instructions/pkg/pack/builtin/assets/skills/character-image.skill.md` | 角色出图规范（已落地） |
| `packages/instructions/pkg/pack/builtin/assets/skills/scene-image.skill.md` | 场景出图规范（已落地） |
| `packages/instructions/pkg/pack/builtin/assets/skills/prop-image.skill.md` | 道具出图规范（已落地） |
| `packages/instructions/pkg/pack/builtin/assets/skills/image-prompt-standard.skill.md` | 生图提示词标准（已落地，跨类别） |
| `packages/instructions/pkg/pack/builtin/assets/skills/image-generation.skill.md` | **已有**的标准生图流程 skill。你的设计要接在它之上，不要另造一套提交流程 |

### 选读（按需，用于确认边界）

| 文件 | 作用 |
| --- | --- |
| `docs/parity/GAP.md` 第 158 行、第 220 行 | 这两条差距正是本设计的落点（资源预览栏缺批次操作、文档资源批量生成 ❌） |
| `docs/parity/WORKFLOW-DATA-MODEL.md` | 画布节点数据模型。**产出物最终要进画布，设计时必须不与它冲突** |
| `docs/parity/IMPLEMENTATION-PLAN.md` | 现有分期口径，你的分期要和它对齐 |

### 外部参考（不在本仓库）

| 路径 | 作用 |
| --- | --- |
| `E:\Amireux\Downloads\Image Generation UI Design\src\App.tsx` | 用户指定的交互原型（479 行，Figma Make 单文件）。**只提供交互形态，不含实现**，且它缺 5 项必须补的能力（见主材料 §5） |

### 关键代码位置（自己读，不要整目录扫描）

| 主题 | 位置 |
| --- | --- |
| 资源解析（H2 = 资源） | `services/server/internal/service/document/document_resources.go` |
| 章节身份与锚点补齐 | `services/server/internal/service/document/section_anchor.go`、`sections.go` |
| 批量提交与上限 | `services/server/internal/service/generation/generation_batch.go` |
| 任务模型与批次字段 | `services/server/internal/domain/generation_models.go` |
| 自动选中主图 | `services/server/internal/service/generation/generation_tasks_service.go` |
| 现有批量 UI（**全部为文件内私有**） | `apps/workspace/src/pages/ProjectOverview.tsx` |
| 文档工作区资源栏现状 | `apps/workspace/src/domains/documents/components/StoryboardTimelinePanel.tsx`、`WritingWorkspace.tsx`、`DocumentHeaderActions.tsx` |
| 类别描述符 | `apps/workspace/src/domains/documents/lib/categories.ts` |
| 能力表范式（照这个模式做） | `apps/workspace/src/domains/generation/lib/workflow-node-capabilities.ts` |

---

## 三、已知前提（不要再论证，直接采用）

这些是用户已经拍板的，报告里不要讨论"要不要"。

1. **批量入口** = 文档工作区的资源预览栏（不是项目概览弹窗）。
2. **批量参数** = 直接用记忆设置，不弹窗。唯一例外：首次运行记忆为空时回退弹一次。
3. **数据模型** = 三层：文档（一册设定集，容器） / H2（一个实体） / H3（该实体的变体）。**不是**一实体一文件。
4. **一册 ≤ 50 个实体**，拆册依据是集/幕/章这类叙事单位，不是实体数量（上限来自 `maxGenerationBatchItems = 50`）。
5. **五类文档三种语义**：
   - 角色 / 场景 / 道具 = `catalog`（实体册，H3 是变体，无序可互换，产出图）
   - 分镜 = `sequence`（序列，H3 是镜号，有序有时长，产出视频）
   - 剧本 = `source`（源文本，H2 是场次，不产出资源，是其余四类的抽取来源）
6. **skill 分层已经落地**：`*-writer`（写设定文本）→ `image-prompt-standard`（组装提示词）→ `*-image`（本类视图规划与一致性锚点）→ `image-generation`（提交与落库）。四层互不重复，**设计必须沿用这个分工，不要重新划分**。
7. **skill 的读者是 AI，不是用户**。给用户看的「怎么写才出好图」属于产品界面文案，不能放进 skill。
8. **实现分工**：设计完之后，实现任务分给 DeepSeek 和 GPT。所以你的交付物必须能切成互不冲突的工作单元。

---

## 四、需要你设计的内容

### 4.1 流水线环节划分

从「剧本/设定文本」到「成片」的完整链路里，定义清楚有哪些**环节**，每个环节：

- 输入是什么（哪种文档、哪个层级、哪些字段）
- 输出是什么（文本 / 图片资产 / 视频资产 / 状态变更）
- 加载哪个 skill
- 触发方式（用户手动 / AI agent 自动 / 斜杠命令）
- 失败时停在哪、能不能续

主材料 §5 第五轮给过一个初步链路（剧本 → 抽取实体 → 批量出图 → 分镜 → 批量出视频）。**你要把它落成可实现的环节表，并指出哪些环节本轮不做。**

### 4.2 run（批次运行）对象

现在服务端只有 `batch_id` / `batch_item_id` / `batch_index` 挂在任务行上，没有独立的运行实体。请回答：

- 需不需要引入显式的 run 对象？如果需要，是服务端持久化还是前端聚合即可？
- 如果需要，schema 怎么设计（必须遵守「持久化结构只增不改」）
- run 与现有 `generation_batches` 的关系：替代、包一层、还是并存
- 一个 run 的生命周期状态怎么定义（注意现有批次状态只有 submitted / partial / failed / completed，缺「未开始」和「进行中」的粒度）

### 4.3 环节状态机

用户需要看到「哪个角色出到哪一步」。请设计：

- section 维度的环节状态枚举（至少覆盖：未开始 / 已排队 / 生成中 / 成功 / 失败 / 已定稿）
- 这个状态从哪来：现算（从任务反推）还是落库？给出取舍理由
- 状态与 `project_selected_assets`（主图）的关系

### 4.4 与前端的接线方案

- 资源预览栏面板需要哪些数据、调哪些现有接口、缺哪个接口
- 结果面板的「版本 N / M」如何在**不新增后端接口**的前提下聚合（材料里已验证可行，请确认并给出具体算法）
- 段落勾选状态存哪里（提示：不能进文档正文，必须用 ProseMirror widget decoration + 外部 store），请你给出 store 的字段设计
- 主图被自动覆盖的语义问题怎么在 UI 上表达

### 4.5 变更清单

按「新增 / 修改」两类，列出**文件级**清单，每个文件一句话说明改什么。要求：

- 标注每项归谁做（DeepSeek / GPT / 主代理）
- **同一文件不能出现在两个人的任务里**，这是硬约束（并行开发会撞车）
- 遵守「同类问题第二次出现时停下」，如果设计里出现第二份相似逻辑，必须收敛

### 4.6 分阶段计划

给出 P0 / P1 / P2 三段，每段：目标、包含的变更项、验收标准（能跑什么、能看到什么）、明确不做什么。

P0 必须是**不触碰服务端、不碰持久化结构**的最小闭环。

### 4.7 风险清单

至少覆盖：数据安全（用户已有资产不能丢）、并发、额度/成本、失败重跑、AI 写错层级。

---

## 五、必须核实的待确认项

材料里这五项标为「未核实」，你必须在代码里查清并给结论，不要沿用猜测。

| # | 待确认 | 为什么关键 |
| --- | --- | --- |
| C1 | `store.load()` 是否一定在**解析资源之前**补齐章节锚点 | 若补锚点发生在资源已生成、选中图已落库之后，会出现 sectionId 漂移 → 已选图变孤儿。这是最危险的一项 |
| C2 | 同名实体跨册（两册都叫「青璃」）时，@提及与资源卡如何消歧 | 撞名会让引用指错、批量勾选漏项 |
| C3 | 「版本 N / M」的序号语义：一次生成 N 张（`params.count`）与多次生成 N 个任务如何合并成一条时间序 | 决定结果面板的准确性 |
| C4 | 主图的长期语义：要不要给服务端加 `autoSelect: false`（或不加则如何提示） | 决定是否需要动后端 |
| C5 | 「怎么写才出好图」的引导内容如何到达用户 | 不能放进 skill，需要界面承载 |

---

## 六、交付物格式

写入 `.cache/delegates/design-document-automation.md`，结构：

1. **一句话方案**（这套流水线到底是什么）
2. **架构图**（文本/ASCII，标出数据流与存放位置）
3. **环节表**（4.1）
4. **run 对象设计**（4.2）
5. **状态机**（4.3）
6. **前端接线方案**（4.4）
7. **文件级变更清单 + 归属**（4.5）
8. **分阶段计划**（4.6）
9. **风险清单**（4.7）
10. **待确认项核实结论**（C1–C5，逐条给结论和证据 `文件:行号`）
11. **前提异议**（如果你不认同 §三 的某条前提，写在这里；没有就写"无"）

**写法要求**：给结论和依据，不要复述材料。每条设计决策都要能回答"为什么不是另一种做法"。

---

## 七、之后的流转

```
本文件 → Claude Code（只做设计与拆分）
         ↓ 设计报告
         ↓ 主代理复核、拆任务、定文件归属
         ↓
DeepSeek（检索类、机械改动、文档整理）  ‖  GPT（编辑器侧 UI、批量接线）
         ↓
主代理集成 + 跑质量门 + 更新 GAP.md
```

**质量门**（实现阶段必须全绿，设计时要保证方案可满足）：

- 前端：`pnpm lint` / `pnpm format` / `pnpm build`
- 后端：`task check` / `task test`
- 指令包：`go test ./pkg/pack/...`（`packages/instructions` 目录内）
- 数据：改到持久化结构时，必须用旧数据样本回归

---

## 八、参考：本项目不可违反的工程原则

摘自 `AGENTS.md`，设计若违反则方案无效：

1. **先设计后编码**，说不清放哪一层就先读代码。
2. **不打补丁**：同类问题第二次出现时停下，收敛到一处；禁止第三份相似逻辑。
3. **唯一事实源**：类型清单、能力清单、枚举文案只能有一处。
4. **用户数据第一**：持久化结构只增不改、禁止静默重置、迁移无损、服务端保持 `RawMessage`、内存单一真相、必须落盘、改路径先查引用、异常不许吞掉。
5. **画布架构**：视图里出现 `node.type === ...` 判断就是违规，应查能力表。
6. **文档只增不删**。
7. **改动收口**：一次改动只解决一个问题。
