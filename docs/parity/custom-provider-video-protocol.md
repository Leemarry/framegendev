# 自定义供应商视频协议（openai-video）

> 2026-10-25 更新：本文的旧协议沿革保留供查阅；末节“自动获取后补充参考图能力”所述额外接口探测方案已过期，仅供参考。当前行为以文末“通用供应商接入”一节为准。

状态行见 [差距表](GAP.md) `settings / 模型接入`。本文只记设计与取舍，不记进度。

## 为什么加这一层

改造前 `custom.Validate` 只接受四种协议（`openai-completions`、`openai-responses`、`anthropic-messages`、`openai-images`），并且 `ImageProvider.Get` 明确返回「标准图片接口不支持远程任务查询」。结果是**任何异步中转视频站都接不进来**——它们的协议是「提交拿任务 id → 轮询状态 → 取成品」，不是一次请求直接返回结果。

对比 toonflowLocal：它把每个媒体中转写成一个可执行的 ts 插件（`data/providers/*.ts`，运行时 `Bun.Transpiler` + `vm.SourceTextModule`），所以天然能表达任意异步流程。我们不嵌 TS 执行器（见 `AGENTS.md`「注册表 → 声明式自定义节点 → 可执行包」三步走），所以用**声明一个协议族 + 三个可覆盖路径**来表达同一件事。

## 设计

### 协议族语义

`Model.Protocol` 表示**协议族**（wire semantics），不表示某一家站的 URL 布局。形状差异进 `Model` 的字段，不进协议枚举——否则会退化成 `openai-video-seedance`、`openai-video-koko` 这种枚举爆炸。

`Videos = "openai-video"` 是异步媒体任务族：一次提交、多次轮询。

### 端点默认值与覆盖

| 步骤 | 默认 | 字段 |
|------|------|------|
| 提交 | `POST /videos` | `submitPath` |
| 查询 | `GET /videos/{id}` | `pollPath`（必须含 `{id}`） |
| 下载 | `GET /videos/{id}/content` | `contentPath`（可留空，表示不用） |

只加这三个字段，是因为已知的真实差异**只在这三处**：KOKO 网关是 `/videos` + `/videos/{id}` + `/videos/{id}/content`；OpenRouter 风格是 `/video/generations` + 同一个 `/videos/{id}`。字段名差异不进配置，交给下面的宽容解码。

### 宽容解码

中转站对字段名的分歧远大于语义分歧。`custom/video.go` 里三个有序列表各自「取第一个命中」：

- 任务 id：`id` / `task_id` / `video_id` / `taskId` / `generation_id`，顶层与 `data` 内都查
- 状态：`status` / `state` / `task_status`
- 成品地址：约 20 条路径，含顶层、`data.*`、`result.*`、`output.*`、`data.0.*`、`unsigned_urls.0`

命中即用，未命中**向下穿透而非报错**，所以一个解码器能服务所有布局。

状态归一化复用 `generation/internal/adapterutil.NormalizeVideoStatus`，不另写一份——这是既有唯一事实源，多写一份就会和中转侧状态机漂移。

### 异步生命周期

`Definition.Route()` 对视频模型输出 `Async: true`。配合既有机制：

1. `Generate` 提交后返回 `ID = JoinTaskID(routeID, 上游taskID)`、`Status = submitted`、无 assets
2. `handOffPendingGeneration` 认这个带冒号的 id，把任务存成 pending 并记 `ProviderTaskID`
3. 后台 `PollPendingGenerationTasks` → `PollGenerationTask` → `Provider.Get`

所以 `Get` 是**单次状态查询，不阻塞**。写成轮询循环会在 `maxPollConcurrency = 5` 下卡住池子。

### 成品字节的两种来源

成品有两种形态：

- 中转直接给出公开 URL → `Asset{URL}`
- 中转把字节藏在鉴权端点后面（KOKO 的 `/content`），不返回任何 URL → 配了 `contentPath` 就由后端带 Bearer 取回，转成 `Asset{Base64, MIMEType}`

任务已完成但既无 URL 又没配 `contentPath` 时报「请配置下载路径」，不静默返回空结果。

### 参考素材

视频参考素材统一走 `image_urls: string[]`（OpenAI Videos 风格）。`maxReferenceImages` 声明上限，`Route` 据此给出 `SupportsReferenceURLs` 与 `MaxReferenceURLs`，`Generate` 在本地先校验再发。

**已知取舍**：`maxReferenceImages = 0` 时不接受任何参考素材，也**不区分**「首帧 / 尾帧 / 参考图」，全部按顺序当参考图发。需要首尾帧语义的私有平台（如 ComfyUI 的 `LoadImage` 节点入参、`toonflowH3.ts` 的 15 节点工作流）无法用这一层表达，要等可执行包那一步。

### 参数

视频模型的 `durations` / `ratios` / `resolutions` 直接变成路由的 `select` 参数，生成面板只提供模型自己声明过的值——不猜上游能接受什么。参数名与请求字段的映射在 `VideoProvider.payload`：`duration`→数字，`aspectRatio`→`aspect_ratio`，其余直译。

### 聚合接入只做 OpenAI 标准抽象（10/24 追加，取代同日的「供应商级接口配置」草案）

聚合供应商的职责只有一个：用 Base URL + Key 调 `/models` 拿到模型清单，按上游声明的 category / group_name / supported_endpoint_types / capabilities（缺失时按名字）判定 kind，并把视频的时长、比例、分辨率、画质、参考图上限一起带进模型声明。

- 模型不声明 `submitPath` / `pollPath` / `wire` 时，走 `openai-video` 的协议默认值。
- 字段名或路径不同的中转，不在聚合界面加输入框；走「自定义供应商」的配置模板：下载 JSON → 填好 → 导入 → 测试。
- 比例、时长、画质是生成参数，在生成面板选择，不在供应商配置里出现。
- 已知三家的写法只作为文档参考（KOKO `/videos` + ratio + images；灵动 `/video/generations` + ratio + images；token6688 `/videos/generations` + aspect_ratio + images），不进入运行时。

## 改动清单

- `packages/core/pkg/generation/custom/definition.go`：新增 `Videos` 与 `ProtocolValues`、`Model` 的视频字段、`Validate` 视频分支、`Route` 的 `Async`/参考素材/参数派生（图片参数派生同时收敛成 `routeParams` + `paramSource`）
- `packages/core/pkg/generation/custom/video.go`：新增 `VideoProvider`（`Generate` 提交、`Get` 单次查询、`download` 取字节）
- `services/server/internal/service/generation/custom_providers.go`：按 `Kind` 分派到 `VideoProvider`
- `services/server/internal/service/settings/custom_provider_operations.go`：发现协议白名单改用 `ProtocolValues`；测试视频模型时提示「已提交，结果需在对话中查看」而非「调用通过」
- `apps/workspace/src/domains/settings/api/custom-providers.ts`、`CustomProviderDialog.tsx`：协议下拉加「OpenAI Videos（异步任务）」，模型卡片改三分支（文本 / 视频 / 图片），视频分支给参考素材数量、时长/比例/分辨率、三个路径覆盖

## 验证状态（诚实记录）

- 结构：`go build` 双模块通过、`go vet` 通过、`gofmt` 无差异；`go test ./pkg/generation/...`、`settings`、`generation` 全通过
- 新增测试：`custom/video_test.go` 覆盖校验分支、`Async` 与参数派生、payload 字段映射、五种任务 id 形状、上游报错、任务 id 缺失、参考素材上限、七种状态解码、鉴权下载、路径模板
- 前端：`pnpm build`（含 `tsc -b`）、`lint`、`format` 通过；`CustomProviderDialog.test.tsx` 新增一条视频模型用例（切协议后无「文生图」、保存后协议/kind/时长/比例/查询路径正确）
- **未实测**：没有对任何真实异步视频中转跑通端到端。KOKO 开放平台余额为 0 积分，`minimaxh3` 平台侧维护中，`seedance-2.0` / `seedance-2.5-full` 需充值后才能提交。参考图以 data URI 传入是否被上游接受也未验证。
- 已知未做：`custom_provider_operations.go` 的 `TestCustomProvider` 对视频只证明「任务被受理」，不代表能出片；前端未提供视频模型的试跑入口。

## 追加：音频复用同一个异步通道（10/20）

音频和视频的线上形状相同（提交 → 轮询 → 可选鉴权下载），因此没有再写一个 provider，而是把 `video.go` 收敛成 `asyncmedia.go` 的 `AsyncMediaProvider`，由 `Model.Kind` 决定产物类型和错误文案。

三处**故意不通用**的差异：

- **路径必须自己填**。音频中转没有事实上的布局约定，`/videos` 那一套只对视频成立，所以 `asyncMediaProblem` 要求 `submitPath` 与 `pollPath` 必填，`AsyncMediaProvider.endpoint()` 对音频返回空而不是继承视频默认值。
- **不接受参考素材**。往音频接口发 `image_urls` 是凭空编的契约，`MaxReferenceImages > 0` 直接报错「音频协议暂不支持参考素材」。
- **MIME 与产物名不同**。`mimeType()` 按 kind 返回 `video/mp4` 或 `audio/mpeg`，`noun()` 决定报错里说「视频」还是「音频」。

同时修掉一个真实缺陷：原来把非 `completed`/`failed` 的状态一律降级成 `submitted`，会把上游已经应答的 `running` 打回去。现在只接受 `NormalizeVideoStatus` 的四个取值，不明字符串才收成 `submitted`。

前端把视频/音频合并成一个 `AsyncMediaFields` 分支（音频只显示时长、隐藏比例/分辨率/参考素材，并把提交与查询路径标为必填），`protocolKinds` / `customModelKindLabels` 成为协议与文案的唯一派生点。

测试：`custom/asyncmedia_test.go` 12 项（校验表 15 行、视频与音频的 Route 形状、payload 映射、音频自定义端点、6 种任务 id、上游错误、7 种状态、鉴权下载、音频 MIME 兜底、路径必填）；`CustomProviderDialog.test.tsx` 新增音频用例（无「文生图」、无比例/分辨率/参考素材、保存后协议/kind/时长/路径正确）。

ComfyUI 这类私有工作流协议仍未覆盖，见 [自定义供应商 ComfyUI 工作流](custom-provider-comfyui-workflow.md)。

## 2026-10-25：自动获取后补充参考图能力

> 已过期，仅供参考。运行时已撤销本节的 /logical-models、/openapi.json 固定探测与 preferConfiguredRequest 特例。

`/models` 的 `category=video` 只证明输出视频，不能证明接受参考图。以 yf.token6688.com 当日的公开机器可读接口为例：`/v1/logical-models` 对 `seedance-2-0-promo` 声明 `param_schema.images.max_items=9`，`mode` 含 `first-frame` 和 `reference`；根路径 `/openapi.json` 声明 `POST /v1/videos/generations` 的 `images`/`mode` 字段及 `GET /v1/tasks/{task_id}`。这是**该中转的声明**，不能按 Seedance 模型名推广到别的中转。

自动获取先读 `/models`，再可选读取同源的 `/logical-models` 和 `/openapi.json`。仅当模型 ID 精确对应、图片上限为正、模式支持图片且 OpenAPI 中提交/查询路径与图片字段唯一可确认时，补充图片输入、参考图上限、模式及路径。扩展接口缺失、返回异常或路径歧义时保持 `unknown`，由导入 JSON 明确配置；不会因名字带 Seedance 就解锁。前端重新获取时只补全已选模型的缺失声明，保留用户自填 wire、路由 ID 和勾选，新增模型不自动勾选。

该中转的 `/videos` 可返回参数校验错误，因此“先尝试默认路径”不能安全地判断它是否接收了有偿任务；从机器可读文档确认路径后，`preferConfiguredRequest` 使提交直达已确认的路径。没有确认路径的供应商仍保留默认协议行为。Mock 覆盖了图片进入请求体、模式、轮询结果、文本模式防误判和默认路径跳过；未把 Mock 结果当成真实视频成片一致性验证。

## 2026-10-25：通用供应商接入（当前）

- 自动获取只读模型列表：明确 API 根地址只请求其 /models；只给域名时，仅在同源检查 /models、/v1/models、/api/v1/models，结果有歧义则要求填写根地址。不会猜测其他接口。
- /models 声明优先；模型名只能提示输出模态，不能证明参考图输入。参考能力 unknown 时保留用户选择并尝试一次；显式 unsupported 才拦截。未知参数不编造上限，也不主动发送未选择的时长、画质或比例。
- 一个 provider.json 包含同构 models[]。协议内置默认值与 requestOverride/resultOverride 声明式配置逐字段合并；配置的提交路径优先。一次生成只提交一次，不因错误自动切换到另一个收费端点。
- openai-videos 与既有 openai-video 分开：前者使用 seconds/size/input_reference 参数名，后者保留异步 JSON 中转形状。此处记录的是协议兼容形状，不代表任何特定上游当前可用。
- scripted-http-v1 只在导入配置显式指定时执行。脚本拥有 submit、parseSubmit、poll、parsePoll、download、parseDownload 转换钩子；后端负责 HTTP、凭据、素材与任务状态。脚本进程不注入网络、文件、进程或环境变量接口；相对路径、产物 URL 同源性和返回 Schema 由后端校验，HTTP 响应在送入脚本前脱敏。脚本不可用时直接报错，不改走其他协议。若中转只返回跨域 CDN 地址，当前脚本协议会明确拒绝，需中转提供同源下载接口或扩展受信任产物域名配置后再接入。
- 生成任务保存无密钥脚本配置快照与哈希，供应商后续修改不会让已提交任务换成新查询路径。模型级测试超时可继续查询已保存任务 ID，不会再次提交；真实上游仍须逐模型验证。

## 2026-10-26：异步任务供应商重建后的续查与恢复

真实故障：上游任务 `task-1793016999392-57733` 已返回 `completed`，本地任务 `generation-5061bb86708da273` 却一直停在 `running`。原因是供应商 `custom-yf-token6688-com` 被删除后以新 ID 重建，旧异步任务没有保存 `provider_config_snapshot_json`，后台每次轮询都按旧 route ID 找不到供应商，持续报「自定义供应商不存在」。

修复分四层：

- 所有异步媒体任务提交时保存无密钥配置快照（`provider_config_version` + `provider_config_snapshot_json`），后续轮询不再依赖实时供应商定义。API Key 仍只存在 `api_keys`，快照不含密钥。
- 旧任务兼容：实时 route ID 找不到且任务记录存在时，按旧供应商 ID 的域名主机、模型 ID、稳定路由后缀做唯一匹配；多个候选直接失败，避免串号轮询其他账号。
- 新增 `POST /api/v1/generation/tasks/{taskId}/reconcile`，body `{"routeId":"..."}`。只调用供应商 `Get` 查询已有 `providerTaskId`，不调用 `Generate`、不重新提交、不再扣费；完成后缓存产物、更新任务并记录 `reconcile` attempt。
- 删除仍有进行中任务的供应商返回 409，避免删除唯一可用于续查的凭据。完成态资产落库时，创建任务时留下的占位删除槽不会吞掉后来到达的成片；已有真实资产被用户删除时仍保留删除语义。

真实恢复结果：`generation-5061bb86708da273` 已变为 `completed`，视频保存为 `asset-971a117787e18d89`（1,379,696 字节，640×640，4.096 秒，`video/mp4`），源地址为 `https://cdn.token6688.com/mirror/delivered/2026/10/26/7780992136d3437aadbba85c6eb82ba597960393.mp4`。任务资产表已写入 slot 0，占位删除槽已清除；未重新提交生成，也未产生新的上游计费。

验证：`go test ./services/server/internal/service/generation ./services/server/internal/service/settings ./services/server/internal/http/handlers` 与 `go build ./services/server/...` 通过；新增测试覆盖旧路由域名迁移、进行中任务删除保护、只查询不提交的 reconcile，以及占位删除槽与新到成片的区分。
