# ADR-0009: 单条生成任务可取消，但只由用户点击触发

## Status

Accepted（2026-11-01）。已落地：服务端取消接口 + 前端「取消生成」按钮。

## 一句话结论

**每一条生成任务都要能被用户自己停下来；但「停」只能来自用户点击——切角色、换段落、关弹窗都不是取消，它们只是换个地方看。**

## Context

### 触发点：卡住只能干等

用户的原话：

> 「你不能让它卡住啊，所以说得有一个接口能取消掉这条任务。只有批量整个取消，为什么没有单条取消呢？」

当时的实现只有 `POST /generation/batches/:batchId/cancel`，而且它只掐 `queued / optimizing` 的子项——注释里写着「已提交的子项交给各自的生成任务取消流程」，可那条流程根本不存在。结果是：模型额度不足、上游排队、供应商静默不回包的时候，界面只能一直转圈等它自己超时（图片 15 分钟、视频软 10 分钟 / 硬 90 分钟）。

### 用户明确划出的红线

> 「我说的取消是用户点击取消，千万不要是在比如在弹窗里面，用户点切换几个角色，你就把它给取消掉了。想去下一个去生成，你就给它取消掉，不对。」

这条比「能取消」更重要：**取消是用户的决定，不是界面的副作用。** 与之配套的既有约束——切换角色时正在跑的提示词优化不能被掐断——是同一条原则的另一面。

## Decision

### 1. 只加一个入口：`POST /api/v1/generation/tasks/:taskId/cancel`

服务端 `CancelGenerationTask` 做三件事，缺一不可：

| 步骤 | 做什么 | 为什么 |
| --- | --- | --- |
| 掐协程 | 按任务 ID 取消执行体（提交 / 生成）的 `context` | 不掐的话它继续等上游，还会把结果写回来 |
| 落终态 | 状态写 `canceled`，`retryable = true`，保留已有素材 | 「停止等待」不等于「丢掉已经拿到的图」 |
| 同步批次 | 批量子项改 `canceled` 并重算批次头 | 否则资源栏还在显示「生成中」 |

已经结束（`completed` / `failed`）的任务返回 409，不伪造成功；重复点击返回当前记录，不报错。

### 2. 取消是粘性的：晚到的写入不能把它改回去

后台执行体（提交、进度回调、轮询、handoff）都在协程里跑，取消之后它们可能才醒过来，带着「提交成功 / 进度 3/4 / 失败」写回来。

`upsertTask` 对 `requireExisting = true` 的写入加了一条守卫：**库里的状态已经是 `canceled`、而这次写入不是 `canceled`，直接丢弃**。批量子项同理（`finishGenerationBatchItem` 见 `canceled` 即返回）。

手动重试走 `Upsert`（`requireExisting = false`），不受这条限制——用户重试就是要它重新跑。

### 3. 「整批取消」顺带修好

`CancelGenerationBatch` 原来只掐未提交的项，注释把责任推给不存在的单条取消。现在它会遍历 `submitted` 子项逐条调用 `CancelGenerationTask`，「取消整批」名副其实。

### 4. 前端：生成中的地方就有「取消」

| 界面 | 位置 | 组件 |
| --- | --- | --- |
| 批量资源栏（文档右侧「生成结果」） | 卡片上的生成中遮罩 | `DocumentGenerationResult` |
| 生成弹窗 / 创作台历史卡片 | 生成中占位块 | `MediaGenerationHistory` |
| 主结果区（非页签布局） | 生成中占位 | `MediaGenerationResultGallery` |

统一用一个 `GenerationCancelTaskButton`，内部直连 `useCancelGenerationTask`，不靠 prop 一路传。占位 ID（`local:` / `batch:` / `optimistic:`）没有服务端任务，按钮不渲染。

### 5. 取消不是失败

`canceled` 是终态，但**不算失败**：

- 服务端 `isFailedGenerationTaskStatus` 继续排除它（不会推「生成失败」通知）。
- 前端 `resource-generation-status` 新增 `canceled` kind，显示「已取消」而不是红色「生成失败」。
- 历史卡片不画红框、不弹错误气泡。
- 自动化摘要里它仍然算「这一环没产出」，但原因写在任务状态里。

## Consequences

### Positive

- 卡住的等待有了唯一出路：用户点一下就结束，不用等 15 / 90 分钟的超时。
- 取消语义干净：只有点击才发生，切角色 / 关弹窗照常跑完。
- 晚到的结果不会把「已取消」翻回「生成中」，状态机不会被并发写坏。
- 「取消整批」现在真的会停掉已经提交出图的那几项。

### Negative

- **取消只停本地等待，不会退上游的钱。** 供应商侧可能已经受理并计费，接口文案里明确写了「上游可能仍在出图，可稍后重试」。
- 取消后上游若仍返回结果，`UpsertExisting` 会丢弃这次写入，已落盘的素材不会进历史记录（宁可少一条，也不让状态自相矛盾）。
- 文本生成与音频生成的同步请求没有执行体句柄，取消对它们只是「状态置为已取消」，请求本身仍会跑完。

### Neutral

- `canceled` 在批次的 `Failed` 计数里仍然被计入（它确实不是 Completed）。整批全是取消时批次头标 `canceled` 而不是 `failed`。
- 执行体取消表是进程内的：服务重启后残留的「运行中」任务靠既有的启动恢复策略（`RecoverGenerationBatches`）处理，不依赖这张表。

## 给未来的自己：三条不要做

1. **不要在切换角色 / 关闭弹窗 / 路由跳转时调用取消。** 用户明确否决过；那只是换视图，不是放弃生成。
2. **不要为了「省一次上游调用」把取消做成自动的**（比如超时就自动取消）。超时是系统判断，取消是用户判断，两个概念不能合并——视频软超时后仍要在后台继续查，正是这个道理。
3. **不要在 `canceled` 之后允许后台写入把状态改回去**，哪怕它带来了真实结果。要留结果就另立一条记录，不要改状态。

## 追溯：本次涉及的文件

后端：

- `services/server/internal/service/generation/generation_task_cancel.go`（新增：取消入口、执行体取消表、批次同步）
- `services/server/internal/service/generation/generation_task_cancel_test.go`（新增）
- `services/server/internal/service/generation/generation_tasks_service.go`（`canceled` 粘性守卫）
- `services/server/internal/service/generation/generation_runtime_tasks.go`（提交 / 生成前登记执行体，取消不落 failed）
- `services/server/internal/service/generation/generation_batch.go`（子项取消映射、整批取消覆盖已提交项）
- `services/server/internal/service/generation/generation_batch_runner.go`（子项取消不被阶段推进覆盖）
- `services/server/internal/http/handlers/generation_tasks.go`、`services/server/internal/http/routes/routes.go`

前端：

- `apps/workspace/src/domains/generation/api/generation.ts`（`cancelGenerationTask`）
- `apps/workspace/src/domains/generation/hooks/useCancelGenerationTask.ts`（新增）
- `apps/workspace/src/domains/generation/components/GenerationCancelTaskButton.tsx`（新增 + 测试）
- `apps/workspace/src/domains/generation/components/MediaGenerationHistory.tsx`
- `apps/workspace/src/domains/generation/components/MediaGenerationResultGallery.tsx`
- `apps/workspace/src/domains/generation/components/mediaGenerationHelpers.ts`（`isCanceledGenerationStatus`）
- `apps/workspace/src/domains/generation/lib/resource-generation-status.ts`（`canceled` kind）
- `apps/workspace/src/domains/documents/components/DocumentGenerationResult.tsx`
