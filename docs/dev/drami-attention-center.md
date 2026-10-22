# Drami 待确认中心（Attention Center）

> 状态：实现中。功能进度只记录在 [差距表](../parity/GAP.md)，本文件记录架构取舍与接口契约。

## 1. 要解决的问题

Agent 会在三种情况下停在「等你点一下」：

| 场景 | 现状位置 | 是否花钱 |
| --- | --- | --- |
| 生成前参数确认（`generation_plan`） | 对话流内的表单卡 | 是 |
| ACP 工具权限请求（`permission_request`） | 对话流内的 `PermissionRequestCard` | 否，但阻塞运行 |
| 文档工具审批（`document_tool_approval`） | 对话流内的审批卡 | 否，但阻塞运行 |

这三种卡都只在**当前项目的当前会话**里可见。用户在别的项目干活时，完全感知不到另一个项目已经停在那里等确认——任务就这么挂着。

我们**不做**的：超时自动提交。生成要花钱且不可撤回，服务端已按 fail-closed 实现（`selection.RetrieveTTL` 到期即 `expired`，`ClaimGenerationUse` 拒绝过期记录），系统提示词也明文禁止跳过确认表单。所以「用户半天不输入就自动继续」这条不适用于付费动作。

**要做的**：把「有待确认」变成一个**跨项目、全局可见、不打断当前工作**的信号，点一下就地完成确认。

## 2. 三条铁律

1. **不打断**：确认在**抽屉**里完成，不导航、不切换项目、不卸载当前聊天编辑器。因此用户输入一半的消息天然不会丢（`AgentComposer` 的 TipTap 内容是组件内部状态，`agent-persistence.v1` 不存草稿，切换模块必丢——这是抽屉存在的技术原因，不是 UI 偏好）。
2. **单一事实源**：三种待确认的聚合只在服务端一处实现（`internal/service/attention`），前端不各自拼装。
3. **只增不改**：宠物包新增第 7 姿态是**可选**键，老包缺这个键仍然可用（回落见 §4）。

## 3. 接口契约

```
GET /api/v1/agent/attention
```

全局路由（不挂在 `projectRoutes` 下）——这是它区别于 `GET /api/v1/projects/:projectId/agent/selections` 的关键。

响应 `data` 为数组，每项：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 稳定唯一 id，形如 `generation_plan:<selectionId>` |
| `kind` | string | `generation_plan` / `permission_request` / `document_tool_approval` |
| `projectId` | string | 所属项目 |
| `projectName` | string | 项目名，用于跨项目展示 |
| `title` | string | 卡片标题 |
| `detail` | string | 一行补充说明（可选） |
| `sessionId` | string | 用于权限请求决定的会话 id |
| `requestId` | string | 权限请求 id（仅 `permission_request`） |
| `itemCount` | int | 生成计划内的子项数，其余为 1 |
| `createdAt` | string | 创建时间，用于排序 |

排序：`createdAt` 升序（久的先处理）。前端只做展示，不重排。

数据源：

- `generation_plan` / 其他 selection：`agent_selections` 表 `status = 'pending'`，**跨项目**查询。
- `document_tool_approval`：`document_tool_approvals` 表 `status = 'pending'`，**跨项目**查询。
- `permission_request`：**内存**（ACP runner 的 `activeClients` → `pendingRequests`），因为权限请求只在一轮 run 阻塞期间存在，落库没有意义。

项目名来自 `workspace_projects`。聚合时按 `projectId` 批量取名，取不到就回落到 projectId，不让单个项目缺失影响整体。

## 4. 第 7 姿态 `notify`

`DramiPose` 从六态扩到七态，新增 `notify`（通知——有消息来了）。

**兼容策略**：`PetDefinition.themes` / `.motion` 是 `Record<DramiPose, …>` 全量映射，直接加键会让所有已导入的宠物包校验失败。所以：

```ts
// pose.ts —— 单一事实源
export const dramiPoseFallbacks: Partial<Record<DramiPose, DramiPose>> = { notify: "waiting" };
```

含义：**声明了 fallback 的姿态对宠物包是可选的**；缺省时按 fallback 链取用。

- 校验器（`pets/registry.ts`）：`themes` / `motion` 遍历 `dramiPoses` 时，缺失且有 fallback 的键跳过，存在则照常校验形状。
- 渲染器：`pets/motion.ts` 新增 `poseTheme(pet, pose)` / `poseMotion(pet, pose)` / `poseEyes(pet, pose)`，沿 fallback 链取第一个存在的键，找不到最后回落 `idle` / `normal`。`DramiMascot`、`petFrameForPose`、`petStaticFrame`、`eyesForPose` 全部改走这三个函数——回落逻辑只有一份，渲染组件里没有 `pose === "notify"` 这种分支。

内置四只宠物（nomi / kiki / aura / nene）都补上 `themes.notify` 与 `motion.notify`：暖橙色系 + 轻微前倾 + 短促摇摆（`intro: shake`），与 `waiting` 的侧身静候区分开。

## 5. 姿态映射顺序

`resolveDramiPose` 增加 `hasAttention` 输入：

| 优先级 | 条件 | 姿态 |
| --- | --- | --- |
| 1 | 当前会话等待授权 | `waiting` |
| 2 | 当前会话运行中 | `working` |
| 3 | 别处有待确认（`hasAttention`） | `notify` |
| 4 | 上次 run 完成 / 失败 | `success` / `error` |
| 5 | 其他 | `idle` |

`notify` 不是一次性收尾姿态，不进 `isTerminalDramiPose`，所以在待确认被处理前会一直保持。

## 6. 前端结构

| 文件 | 职责 |
| --- | --- |
| `domains/agent/lib/attention.ts` | `AgentAttentionItem` 类型 + SWR key/fetcher |
| `domains/agent/hooks/useAgentAttention.ts` | 全局轮询（`refreshInterval`），返回 `{ items, count, error }` |
| `domains/agent/components/AgentAttentionDrawer.tsx` | 待确认抽屉，按 `kind` 渲染对应确认体 |
| `domains/drami/useDramiPose.ts` | 接入 `hasAttention` |
| `domains/drami/DramiMascot.tsx` | 角标（数字）叠层，点角标开抽屉 |

抽屉里的确认体**复用**已有组件与接口：

- `generation_plan` → `GET /projects/:id/agent/selections/:selectionId` 取记录，用现有 `AgentFormGenerationSettings` / 选项卡渲染，提交走 `POST .../decision`。
- `permission_request` → 复用 `PermissionRequestCard`，提交走 `POST /projects/:id/agent/sessions/:sessionId/permission-requests/:requestId/decision`。
- `document_tool_approval` → `GET /projects/:id/agent/document-tool-approvals` 里匹配该条，复用现有审批渲染，提交走 `POST .../:approvalId/decision`。

抽屉是浮层，**不改变路由、不改变当前项目**。确认完成后原地刷新列表；若列表空了自动关闭。

## 7. 测试点

- 后端：三个数据源各自有/没有待确认；项目名缺失回落；排序；`permission_request` 无 projectID 时跳过。
- 后端：跨项目查询只返回 `pending`，不返回 `submitted` / `expired`。
- 前端：`resolveDramiPose` 的优先级表逐条断言；`notify` 不是終态。
- 前端：老宠物包（六态、无 `notify`）通过校验，且渲染时用 `waiting` 的取值。
- 前端：抽屉不渲染时不影响编辑器；打开抽屉后编辑器内容仍在。

## 8. 实现记录（2026-10-22）

本节记录落地时与上文计划的差异和落地细节；**与上文冲突处以本节为准**。

### 8.1 抽屉只做「清单 + 明确跳转」，不在抽屉里就地确认

§6 计划在抽屉里内联渲染三种确认体。落地时改成清单 + 显式「去处理」按钮，原因是就地确认在服务端是**不安全**的，不是省事：

- `generation_plan`：`generation_confirmation.go` 会校验 route / 参数 / 引用 / 补充提示词 / 优化开关是否与计划一致，不一致直接 fail-closed。抽屉里没有 `useGenerationSettingsForm` 的完整控制器状态，硬提交只会被判非法，或者更糟——用一个「看起来对」的参数把付费任务提上去。
- `permission_request`：请求体（`toolCall`、`options`）只存在于那条会话的**内存**里（`acpAgentRunner.activeClients` → `acpClient.pendingRequests`），不落库。跨项目抽屉拿不到 options，无法给出合法选项。
- `document_tool_approval`：可以按 projectId 取到记录，但它的审批体与文档页上下文绑定，抽屉里重做一份等于复制第三份审批 UI。

所以：**抽屉负责让人知道并愿意过去，真正提交必须回到原会话的卡片上**。跳转是用户点按钮后的显式行为，不是自动打断；抽屉本身打开、关闭都不动路由和当前项目，草稿不丢。

每行都写明后果（「确认后才会真正提交生成并计费」等），避免用户以为点一下只是「查看」。

### 8.2 角标的可交互性由回调决定

`DramiMascot` 的角标有两种形态，同一个组件不出现挂载点判断：

- 传了 `onAttentionClick` → `<button>`，点击开抽屉。
- 没传 → `<span role="status">`，只显示数字。

原因：工作台折叠态的 mascot 被包在「打开 Drami」的 `<button>` 里，嵌套 button 是非法结构。因此折叠态只显示角标，展开态和空态页（`AgentQuickStarts`）才可点击。

### 8.3 类型层面表达「后加姿态可选」

§4 写的 `Partial<Record<DramiPose, DramiPose>>` 会让 `keyof` 退化成全部姿态，推不出「哪些是可选的」。落地改为：

```ts
export const dramiPoseFallbacks = { notify: "waiting" } as const satisfies Partial<Record<DramiPose, DramiPose>>;
export type DramiOptionalPose = keyof typeof dramiPoseFallbacks;      // "notify"
export type RequiredDramiPose = Exclude<DramiPose, DramiOptionalPose>;
export type PetPoseRecord<T> = Record<RequiredDramiPose, T> & Partial<Record<DramiOptionalPose, T>>;
```

`PetDefinition.themes` / `.motion` 用 `PetPoseRecord`，于是**老宠物包缺 `notify` 在类型上就成立**，`import-guide.ts` 的示例包也不必写 `notify`（示例即「可选」的活文档）。`dramiPoseHasFallback()` / `fallbackDramiPose()` 是唯一判断入口；`pets/motion.ts` 里用一处 `poseEntry()` 收敛「用任意姿态索引映射」的 cast。

同时 `poseEyes` 没有单独做成函数：`eyesForPose` 内部改调 `poseMotion(pet, pose).eyes`，已经走回落链，再包一层就是重复。

### 8.4 后端落地

| 层 | 文件 | 内容 |
| --- | --- | --- |
| repository | `agent_selection_repo.go` | `ListPendingAgentSelectionsAllProjects()`，`status = 'pending'`，`created_at ASC` |
| repository | `document_tool_approval_repo.go` | `ListPendingDocumentToolApprovalsAllProjects()`，同上 |
| service | `service/attention/attention.go` | `Kind` / `Item` / `PendingPermission` + 四个消费方接口 + `List()` |
| handler | `http/handlers/attention.go` | `GET /api/v1/agent/attention` |
| route | `http/routes/routes.go` | 挂在**全局** group（与 `/generation/notifications` 同级），不是项目 group |
| wire | `app/wire.go` | `attention.NewService(selections, approvals, projects, agentRuntime)` |

几个刻意的选择：

- **权限请求要带项目归属**：`acpClient` 原本只有 `sessionID` / `runID`，跨项目聚合没法知道这条权限属于哪个项目。加了 `projectID`（来自 `AgentRunRequest.ProjectID`），并由 `acpAgentRunner.PendingPermissionEntries()` 跨会话快照。`AgentRuntime.PendingPermissionsForAttention()` 把它转成 `attention.PendingPermission`——`attention` 包不认识 ACP，`acp` 包也不认识 attention，方向是 agent → attention。
- **源失败直接返回 500**，不返回部分结果：藏掉一条待确认比报错更糟，这正是这个功能要解决的问题。
- **项目名缺失回落项目 id**：项目被删或测试夹具缺行时仍可点，而不是显示空白。
- **选择类只放行 `generation_plan`**（`pendingSelectionKinds` 白名单）：`ask_user_selection` 之类的卡片仍在原会话里，不扩大本次范围；以后要纳入只改这一行。
- **数据库没打开时传 nil 接口而不是 nil 仓库指针**：`workspaceRepos` 是零值时字段是 nil 指针，装进接口会得到非 nil 接口并在调用时空指针解引用。

### 8.5 落地后的门禁结果

- 前端：`pnpm lint` / `pnpm format` / `pnpm build` 全绿；`vitest` 相关文件全绿（`attention`、`AgentAttentionDrawer`、`DramiMascot`、`pose`、`pets/*`、`App`、`AgentPanel`）。
- 后端：`gofmt`（本次文件）/ `go vet` / `go build ./...` 全绿；`go test` 覆盖 `attention` / `agent` / `acp` / `handlers` / `repository`。
- 实测：重启后端后 `GET http://127.0.0.1:8090/api/v1/agent/attention` 返回 `{"code":0,"data":[],"success":true}`（当前无待确认）。注册前同一请求是 404，可作路由生效的对照。
- 遗留（非本次引入）：`internal/domain/media_models.go`、`media_usage.go`、`internal/platform/deepseek/client.go` 在 `gofmt -l` 下不干净，`git status` 显示本次未改这三个文件。

### 8.6 端到端实测（不碰用户数据）

单测和 handler 测试都用桩，证明不了「真实 sqlite → 聚合 → HTTP」这条链。实测方式：

1. 用 `workspace_dir` 指向 `.cache/e2e-attention/workspace` 的临时配置在 8199 起第二个实例（用户实例 8090 不动）。
2. 一次性 seed 程序往临时库插 2 个项目 + 1 条 `pending` 生成计划（`itemCount` 2）+ 1 条 `pending` 文档审批。
3. `GET /api/v1/agent/attention` 实际返回：

```json
{"code":0,"message":"成功","success":true,"data":[
  {"id":"generation_plan:e2e-sel-pending","kind":"generation_plan","projectId":"e2e-project-a",
   "projectName":"雨夜木屋","title":"生成 2 张参考图","sessionId":"e2e-session-a",
   "itemCount":2,"createdAt":"2026-10-22T01:56:25Z"},
  {"id":"document_tool_approval:e2e-appr-pending","kind":"document_tool_approval","projectId":"e2e-project-b",
   "projectName":"旧城故事","title":"写入 角色册","detail":"新增 青璃","itemCount":1,
   "createdAt":"2026-10-22T01:58:25Z"}
]}
```

验证到：两条都出现且只包含待确认；项目名从项目表解析（不是 id）；`createdAt` 升序；`itemCount` 从 `IntentJSON.items` 解析出来；`detail` 省略时不出现在 JSON 里（`omitempty` 生效），前端按可选字段处理。

4. 前端侧：`http://localhost:5273/api/v1/agent/attention` 经 Vite 代理返回同一份响应，确认 baseURL/代理链路可用；`/src/domains/agent/components/AgentAttentionDrawer.tsx` 等新模块由 dev server 正常转译（200）。
5. 实测后删除临时实例、临时库、seed 程序与临时配置，用户实例（8090）全程未被写入。

### 8.7 顺手修掉的两个门禁问题（都不是本功能引入）

- **swagger 文档缺新路由**：`internal/app` 有个守卫测试要求每条注册路由都在 `/openapi.json` 里。该文件由 `task -d services/server swagger` 生成到 `.cache/server-swagger/swagger.json`（`.cache` 已 gitignore，属本地生成物）。本机 `swag` 生成原本失败：不带 `--parseDependency` 时解析不到 `media.ProcessRequest`，带上后又在 `%TEMP%` 建工作目录被拒。把 `TMP`/`TEMP` 指到可写目录后生成成功，新路由已进文档。换机器重跑同样的命令即可（需要能下载 swag 模块）。
- **`promptpack` 测试写死内置 skill 条数**：断言 `len(first) != 9`，而内置包已有 14 个 skill（上一轮文档自动化等改动新增）。改成断言「非空 + 两次读取一致 + 无重复项 + 必含指定 slug」——条数本来就不该抄进测试。

### 8.8 修正：kind 白名单是一次真实漏报（2026-10-22）

第一版用白名单决定哪些 selection kind 进待确认：

```go
var pendingSelectionKinds = map[string]Kind{"generation_plan": KindGenerationPlan}
```

上线后用户报「我在另一个项目，它没有通知，我一直不知道」。查真实库：

```
project=project-bf24706571b44627（娶错娘嫁错郎）
kind="form"  status="pending"  title="生成参数"   （4 张角色参考图）
```

**真实的生成参数确认表单 `kind` 是 `form`，不是 `generation_plan`**，被白名单整条丢弃，接口返回 `[]`，因此角标、抽屉、通知全都没有。

根因不是漏了一个字面量，而是**用白名单去匹配一个开放集合**：`ask_user_form` 允许 `form` 加领域自定义 kind（见 `service/selection/store.go`），枚举永远追不上。改为：

- 任何 `status = pending` 的 selection 都进待确认，只有 `generation_plan` 单独归类（因为只有它需要「点了才花钱」的警告），其余统一归 `selection`。
- 同时过滤已过期条目（`expires_at` 已过），语义与 selection 服务的清扫判定一致；否则用户点进去会发现提交不了。

### 8.9 为什么必须主动通知，而不只是角标

角标长在 Drami 面板上。用户没打开面板，角标就等于不存在——这正是「一直不知道」的直接原因。所以新增 `AgentAttentionNotificationSync`：

- 只对**不属于当前项目**的待确认发通知（当前项目自己的有会话内卡片，重复提醒只会让人关掉提醒机制）；
- 走系统通知（桌面壳原生 / 浏览器 Notification），拿不到权限退回应用内 toast（带「查看」动作），保证至少有一次可见提示；
- 通知正文带项目名——用户正在别的项目里，不写清哪个项目等于没提示；
- 按 id 去重，事项消失后解除记录，同一 id 再次出现仍能提醒；
- 点通知只开抽屉，不自动跳项目（跳走会切掉当前模块，草稿跟着没）。

通知通道已收敛成 `permission-notifications.ts` 里的一个 `showSystemNotification`：权限确认和跨项目待确认只是文案不同，通道逻辑分两份必然行为分叉。

### 8.10 重启后的行为（实测）

| 类型 | 重启后能否恢复告知 | 依据 |
| --- | --- | --- |
| 生成参数确认 / 其他表单（`agent_selections`） | **能**，从库里重新读出 | 实测：重启前后接口返回同一条 `selection:selection-0ee25447a0233b3e` |
| 文档改动审批（`document_tool_approvals`） | **能**，同上 | 同表持久化 |
| 工具调用授权（`permission_request`） | **不能**，只活在 `acpClient.pendingRequests` 内存里 | 重启即失，且 ACP 子进程同时被杀 |

但「恢复告知」不等于「还能继续处理」：启动时 `reconcileInterruptedRuns()` 会把在跑的会话标成 `paused`，实测该会话为：

```
last_status="paused"
last_message="上次运行已因应用重启暂停。"
```

也就是说重启后用户能看到那条待确认，点进去却是一个已暂停的会话。这是本功能的已知边界，记在这里而不是假装已经解决：要彻底解决需要「中断的确认」这一新状态（显示为「已失效，需重新发起」并一键重开），属于会话状态机的改动，未在本次实施。

顺带观察到：agent 自己会处理过期——上一张确认卡过期后它补发了一张新的（`createdAt` 比原卡晚 30 分钟），所以过期并不总是意味着彻底丢失。

### 8.11 「已暂停」提示：不加新状态的最小代价做法

8.10 记下的那个坑（重启后能看到确认、点进去却是死对话）已按最小代价补上，**没有新增任何状态**：

- `agent_sessions.last_status` 本来就有 `paused`，含义正是「上次运行已因应用重启暂停」。所以这件事不需要新状态机，只需要**读出来显示**。
- 仓储加 `ListAgentSessionLastStatuses(sessionIDs)` 批量查（一次查询覆盖整页，避免每个条目一次 SQL 的 N+1）。
- `domain.AgentRunStatusIsTerminal(status)` 成为「运行已结束」的唯一定义。它原本只写在 `service/selection/store.go` 里（`isTerminalSelectionRunStatus`），现在 selection 与 attention 共用一份，避免一边说能办、一边说不能办。
- `attention.Item` 加两个字段：`sessionState`（原始状态）与 `sessionEnded`（结论）。结论由后端算，前端不重复维护「哪些状态算结束」的清单。
- 前端 `attentionSessionNotice(item)` 给文案：`paused` → 「该对话已暂停（应用重启过），需重新发起」，其他结束状态 → 「该对话已结束，需重新发起」，并把按钮从「去处理」改成「去查看」。
- 权限请求**不参与**这个判定：它只存在于内存里，说明那次运行正卡在等人，按定义就是可处理的。

仍未做（要动会话状态机，风险另算）：「一键重新发起」——把原意图（提示词、文档位置、角色清单）带到新的一次运行里。现在只做到「告诉你这条路已经断了」，不代你重开。

验证方式：先用会话内确认卡产生一条 pending，然后重启后端，再看抽屉——该条会显示「该对话已暂停（应用重启过），需重新发起」。

### 8.12 不用抽屉：聊天框顶部的待确认条 + 就地接管

用户反馈两轮，方向才定下来：

1. 第一轮否掉「跳过去再跳回来」：「去确认的内容本质就在这个聊天框里」。于是改成点「去处理」直接落到那条会话。
2. 第二轮否掉右侧抽屉：「点击用户还视角看右侧抽屉，不合适」。抽屉要把视线挪到屏幕边，再挪回聊天框，来回两趟——而待确认本来就在聊天框里办。

**最终形态**：入口与内容都在聊天框顶部，没有浮层抽屉。

- 顶部一条常驻汇总条：`N 项待确认 · M 个决定`，带展开箭头。
- **只有一条**：点角标/汇总条 **直接切到那条会话**，不用再点第二下。
- **多条**：展开成**浮在聊天内容上方的图层**（`absolute top-full z-50` + `bg-popover` + `shadow-lg`），**不把聊天内容挤下去**——挤下去会让人正在看的对话跳位置。浮层点外面自动收起。
- 点某条 → 就地接管：聊天框内容换成那条会话，顶部显示「正在处理 <项目> 的待确认任务」+「返回 <我的项目>」。

**确认动作不新增任何提交逻辑**：用户点的是那条会话原生的确认卡。这不只是省事——服务端对 route/参数/session 一致性 fail-closed，`permission_request` 的选项只活在宿主会话内存里，任何「远程确认」都做不到。

配套两件事，缺一不可：

1. **记住来处**（`agent-layout.attentionReturnTo`），一键按原样路径返回。**要持久化**：刷新时丢了落点，用户就被困在别人的项目里。同一项目内切会话不算接管，会清掉落点。返回按钮上的项目名按 `projectId` 实时解析，拿不到才退回落点里存的那份（SWR 未返回时不会永久显示裸 id）。
2. **草稿按会话隔离**（`useComposerDraftStore`，键 `composerDraftKey(projectId, sessionId)` → `<projectId||global>:<sessionId||draft>`）。切会话会让输入框重挂，没发出去的字本来只活在编辑器内存里。不隔离则更糟：在 B 项目打的字会出现在 A 项目的输入框里，一按回车就发错地方。

统一入口：`useAttentionTakeover()` 一处实现「记落点 + 落到会话 + 单条直达」，角标（`AgentPanel` / `AgentQuickStarts`）、汇总条、系统通知点击全部走它，不再各写一遍。

踩到的坑：

- TipTap 空编辑器的 HTML 不是空串而是 `<p></p>`，只判 `trim()` 会把空输入框当成有内容，本地永远留一条空草稿。`isBlankComposerHtml` 用正则识别空壳；但**不能**把所有标签剥掉再判空——只插了一个引用/技能 chip 时正文是空的，那个 chip 是用户真实放置的内容。

角标数字本身就是待确认**条数**（2、3…），展开后即「选哪个先处理」的队列。
