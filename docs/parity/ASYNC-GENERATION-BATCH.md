# 异步生成批次（`/generation/batches`）

> 2026-10-30 落地。记录批次从「同步阻塞提交」改为「受理即返回 + 服务端波次执行」的契约、数据模型与取舍。
> 功能进度只看 [差距表](GAP.md) 的 generation / 文档资源批量生成 一行，本文件只讲设计与实测。

## 为什么改

原实现把整批当成一个 HTTP 请求处理：逐项调用「优化提示词 → 提交出图」，全部跑完才返回。

由此产生四个结构性问题：

1. **响应时间随批次线性增长**。每项优化都要一次文本模型往返，7 项批次十几秒，50 项批次可能超过任何合理的 HTTP 超时；前端只能靠 `timeout: 1_000_000` 硬扛。
2. **批次在服务端没有身份**。批次 id 只是一个标签，写在子任务的 `batch_id` 上；子项在提交成功前根本不存在任务行，所以「已受理但还没提交」这件事无法表达，进程重启后无从恢复。
3. **优化失败等于整项失败**。优化是增强手段，却成了硬门槛：文本路由抖动会让本该出图的项直接失败。
4. **整批共用一份优化配置却复制 N 份**。同一份设置随每个子项各存一份，配置冲突时没有裁决依据。

## 契约（A1）

`POST /generation/batches` 立刻返回，不等任何模型调用：

```json
{
  "id": "generation-batch-...",
  "status": "queued",
  "total": 3,
  "accepted": 3,
  "failed": 0,
  "items": [{ "id": "scene-a", "index": 0, "status": "queued" }]
}
```

- `status` 只能是 `queued`（全部受理）、`partial`（部分被当场拒绝）、`failed`（一条都没受理）。
- **受理响应里没有 `taskId`**。任务要等服务端执行到该项才产生。这是与旧契约唯一的破坏性变化，也是 A1 的全部含义：不给前端一个还不存在的 id。
- 只有「不调模型就能判定」的错误在受理阶段落终态：`PreflightError`（可信适配器的授权拒绝）和空 `prompt`。其余一律排队，由执行器在真正提交时决定成败。分镜时长这类本地校验同理，改在执行阶段暴露。

配套读取与取消：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/generation/batches/:batchId/tasks` | 批次头 + 逐项状态 + 已产生的子任务 |
| POST | `/generation/batches/:batchId/cancel` | 取消尚未提交的项；已提交的项走各自的取消流程 |

## 数据模型

新增两张表，全部为增量，不改 `generation_tasks`。

### `generation_batches`（批次头）

`id`、`project_id`、`conversation_id`、`scope_id`、`kind`、`status`、`total`、`concurrency`、`requested_at`、`started_at`、`settled_at`、`canceled_at`、`error`、`prompt_optimization_json`、`created_at`、`updated_at`。

`prompt_optimization_json` 是**整批唯一一份**优化配置快照；`concurrency` 记录受理时的波次宽度，重启后按原值续跑。

### `generation_batch_items`（子项槽位）

`batch_id`、`item_id`（复合主键）、`batch_index`、`status`、`request_json`、`prompt`、`optimized_prompt`、`optimization_task_id`、`optimization_error`、`generation_task_id`、`message`、`error`、`error_code`、`retryable`、`attempts`、`lease_until`、`created_at`、`updated_at`。

单个子项的完整请求以 JSON 落库（`request_json`），这是重启后能继续执行的唯一依据。`batch_id` / `batch_item_id` / `batch_index` 是服务端内部字段（`json:"-"`），不随 `request_json` 保存，执行前从行数据恢复。

### 子项阶段

```
queued → optimizing → submitting → submitted → completed / failed
                                   ↘ canceled（取消）
                                   ↘ uncertain（重启中断）
```

`submitted` 之后由 `generation_tasks` 接管：批次项展示任务状态，批次阶段只描述「提交之前」。

## 执行器

- 受理后在同进程启动一个批次执行器，以 `concurrency`（默认 3，最多等于项数）为信号量按波次推进。
- 逐项流程：取项 → 认领（`queued` → `optimizing`，写 `attempts` 和 `lease_until`）→ 若开启优化则调用共用的 `createPromptOptimizationHistoryTask` → 提交（复用 `CreateGenerationMessage`）→ 绑定 `generation_task_id`。
- 执行器不复制任何生成逻辑：优化与提交都走单项入口的同一份实现，批量与单项不会漂移。
- 所有子项终态后结算批次头（`completed` / `partial` / `failed`），并写 `settled_at`。

### 优化失败降级

优化抛错时**不让该项失败**：记录 `optimization_error`，用原始提示词继续提交。理由很直接——用户要的是出图，优化只是提升质量的中间步骤。前端据此提示「本次未优化」，而不是报生成失败。

### 取消

取消只对 `queued` / `optimizing` 生效（这些项还没有供应商侧结果），批量置为 `canceled`；已提交的项交给既有任务取消流程，避免出现「批次说取消、任务还在跑」的两套真相。

## 重启恢复（S1）

进程启动后的第一次后台 tick 调用 `RecoverGenerationBatches`：

- `queued` 项重新入队，批次继续执行。
- `optimizing` / `submitting` 且租约过期的项 → 标记 `uncertain`，**绝不自动重提**。这两个阶段可能已经在供应商侧生效，自动重提等于重复扣费。这与 [ADR-0001](../adr/0001-intent-bound-agent-generation-authorization.md) 的失败即关闭取向一致：未知结果交给人核对。
- `uncertain` 项 `retryable=true`，前端提示「提交中断，请核对创作台任务」。

租约未过期的项视为可能仍被其他执行器持有，跳过不动。

## 事件与轮询

- SSE 新增 `generation.batch.progress`，只带 `{ id, kind, status, total }`：客户端据此重拉批次详情，逐项状态不进事件体，避免事件随批次规模膨胀。
- 进度卡按 `status` 是否为进行中决定 `refreshInterval`（3s），结束即停。轮询是 SSE 的兜底，也是断线后的自愈路径。
- 前端已容忍未知状态（按 pending 处理），因此新增阶段对旧前端是降级而非报错。

## 前端取舍

- **受理回执不再用 `taskId` 判成败**。旧逻辑「没有 taskId 即失败」在异步下会把整批标成失败，改为按 `status` 判定，排队/优化/提交都保持「生成中」并给出阶段文案。
- 进度卡改为按 `items` 渲染而不是按 `tasks`：受理后还没有任何任务行，按任务渲染会出现空白卡。
- 取消入口放在进度卡上（「取消剩余」），对应服务端 `/cancel`。

## MCP 与 Agent 口径

`generate_media_batch` 的返回从「batch id + 每项 taskId」改为「batch id + 排队中的子项」。工具描述与系统 prompt 同步改为：

- `status=queued` 只代表已受理，不代表已提交到模型，更不代表已出图；
- 回复用户必须说「已受理，N 项排队生成中，完成后通知你」；
- 拿到 batch id 后立即结束回合，不在同一 run 内轮询等待 taskId 或出图。

## 已知边界

- 执行器与进程同生命周期：进程退出即停，靠 S1 在下次启动续跑，不是独立的常驻队列。
- `uncertain` 项目前只能人工处理，没有「确认未生成后重提」的一键路径。
- 批次并发是常量 3，未做成可配置项；也没有跨批次的全局并发上限。
- 真实供应商下的长时间批次未做端到端实测。

## 2026-11-02 恢复与并发续作

本节修正上面的 S1 自动续跑和固定并发描述：批次并发可配置，默认 3；服务启动时，启动前的排队项和优化中断项暂停，用户需主动继续。提交中断且没有唯一关联任务的项标为结果未知；已有唯一关联任务的项重新绑定，由原任务轮询负责找回结果。已取消项不重启。Agent 批次进度卡提供继续和取消剩余入口。

这些改动尚未覆盖所有入口：文档资源栏的批次回执只保存在内存，重启后尚无法发现暂停的批次；单项优化并生成仍需接入同一安全取消机制。真实供应商恢复、并发及完整界面流程尚未验收。
