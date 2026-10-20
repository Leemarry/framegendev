# 模型接入层重构说明（以 toonflowLocal 为参照实现）

> 本文是自包含的交接材料，供外部实现者（GPT/Codex）独立阅读后动手，无需额外上下文。
> 代码引用格式 `文件路径:行号`。所有结论都已核对源码或线上实测，标 `【实测】` 的是网络探测结果。
> 相关文档：[聚合平台接入方案](model-platform-plan.md)、[生成路由参数协议](generation-route-protocol.md)。

---

## 0. 读者与目标

- **读者**：负责重构 `framegendev` 模型接入层的实现者。
- **目标**：让 `framegendev` 能接入新的聚合中转平台（首个目标是「灵动 API」`https://www.lingdongapi.com`），且不破坏现有的 catalog / 路由 / 参数 / 凭据 / 智能体四套机制。
- **参照实现**：`E:\Amireux\Music\AI漫剧\toonflowLocal`（Toonflow 2.0 二次开发者本地版），它是一个**已经跑通灵动 API** 的开源实现，可以对照其 wire format。
- **一句话结论**：toonflowLocal 用「插件文件 + 沙箱执行代码」表达厂商方言；`framegendev` 用「编译期 catalog + 固定 adapter」表达厂商方言。灵动是聚合平台，应作为**第 4 个 aggregator（内置 provider）**接入，**不要**走自定义供应商（custom）通道，原因见 §6.3。

---

## 1. 结论摘要（先看这段）

1. 两个项目的模型接入是**两种互斥的架构**：toonflow 把「协议」写成代码放进可执行插件；framegendev 把「协议」固化成 Go adapter 枚举 + 声明式路由数据。
2. 因此 toonflow 里**看不到** `openai-completions / openai-responses / anthropic-messages` 这类协议字段出现在媒体供应商上——协议就是代码本身；这三个枚举在 toonflow 里只用于**文本供应商**（§3.4）。
3. `framegendev` 的 custom 自定义供应商**必须**声明协议枚举，因为它不允许执行外部代码，只能用 4 种固定 wire format 之一（§4.5）。
4. 灵动不是标准 OpenAI：**没有 `/images/edits`**，参考图靠 `/images/generations` 的 JSON `images[]` 数组传递，本地素材要先 `POST /media/uploads` 换 URL，视频走 `/videos` 提交 + 轮询 + `/content` 下载（§6）。
5. custom 通道在灵动上只能覆盖「文本 + 文生图」。参考图生图会 404，视频无法表达（custom 协议白名单不含 video）。**漫剧的核心场景（角色参考图、视频）全部落在 custom 能力之外**。
6. 推荐方案：新增内置聚合 provider `lingdong`，照 `openrouter` 包的结构实现 `text / image / video` 三个 adapter，路由写进 catalog。分三阶段（§8.3）。

---

## 2. 事实源索引

### 2.1 toonflowLocal（参照实现）

| 主题 | 位置 |
|---|---|
| 灵动媒体供应商实现 | `data/providers/lingdongApi.ts`（1480 行） |
| 供应商加载与沙箱 | `apps/server/src/utils/media/provider.ts` |
| 供应商类型契约 | `packages/providers/types.d.ts` |
| 文本供应商协议分派 | `apps/server/src/utils/ai/index.ts` |
| 节点/工具/扩展加载 | `apps/server/src/utils/plugins/{nodes,tools,ext}.ts` |
| 插件安装与校验 | `apps/server/src/utils/plugins/install.ts` |
| 设置存储 | `data/settings.json` |
| 媒体供应商设置界面 | `apps/web/src/components/settings/panels/mediaModel/*.vue` |

### 2.2 framegendev（本项目）

| 主题 | 位置 |
|---|---|
| 模型目录数据（唯一事实源） | `packages/core/pkg/generation/catalog_data.go`（311 行） |
| 路由/家族/版本类型 | `packages/core/pkg/generation/catalog_types.go` |
| provider 类型与登记 | `packages/core/pkg/generation/providers.go` |
| 凭据槽 | `packages/core/pkg/generation/credentials.go` |
| adapter 与 provider 常量 | `packages/core/pkg/generation/catalog_adapters.go` |
| 路由构造器 | `packages/core/pkg/generation/catalog_builders.go` |
| 参数协议（canonical + 翻译） | `catalog_types.go:166-191`、`param_translation.go`、`params_image.go`、`param_ids.go` |
| 运行时分派 | `packages/core/pkg/generation/runtime/provider.go:167-215` |
| 已配置判定 | `services/server/internal/service/generation/generation_helpers.go:425-435` |
| 运行时实例化 | `services/server/internal/service/generation/generation_runtime_provider.go:27-41` |
| 自定义供应商契约 | `packages/core/pkg/generation/custom/definition.go` |
| 自定义供应商图片实现 | `packages/core/pkg/generation/custom/image.go` |
| 自定义供应商并入目录 | `services/server/internal/service/generation/custom_providers.go:13-37` |
| 智能体模型模板 | `services/server/internal/service/settings/agent_model_profiles.go:555` |
| API 密钥页分组 | `apps/workspace/src/domains/settings/components/model-access/model-access-providers.ts:325-388` |

---

## 3. toonflowLocal 的模型接入

### 3.1 五个扩展点，全部是磁盘文件

宿主启动时**扫目录**，不从数据库读插件清单：

| 类型 | 目录 | 元数据载体 | 加载器 |
|---|---|---|---|
| 媒体供应商 | `data/providers/*.ts` | `export default { id, label, rules, models, generateImage… }` | `utils/media/provider.ts:157`（babel AST 静态解析） |
| 画布节点 | `data/nodes/*.umd.js` | 首行 `/*! toonflowNode:{...} */` | `utils/plugins/nodes.ts:24` |
| 工具 | `data/tools/*.tool.js` | 首行 `/*! toonflowTool:{...} */`，第 2 行 `toonflowToolClient` | `utils/plugins/tools.ts:27,38` |
| 文件查看器 | `data/ext/*.umd.js` | 首行 `/*! toonflowExt:{...} */` | `utils/plugins/ext.ts:28` |
| 技能 | `data/skills/<name>/SKILL.md` | YAML frontmatter | `apps/server/src/agent/skills/index.ts` |

目录位置由配置目录派生：`provider.ts:228-237` 拼 `dirname(conf.path)/providers`。

### 3.2 媒体供应商的加载链路

```
UI 粘贴 TS 源码
  → POST /api/providers/media/add
  → parseProvider()  静态校验（不执行）：id 必须小驼峰且等于文件名、models 必须是 JSON 字面量、规则必须是对象数组
  → 写 data/providers/<id>.ts，revision = sha256(source)
生成时
  → getMediaProvider(id) 读文件
  → loadMediaProviderSource(source, config)
      · Bun.Transpiler 转译 TS
      · node:vm 的 SourceTextModule 执行；codeGeneration: strings=false, wasm=false
      · import 被拒绝，只能用注入的 this.tool
      · this.config = { ...rules 默认值, ...settings.mediaProviderConfigs[id] }
  → generateImage/generateVideo 由宿主 call(context, request)
```

关键点（`provider.ts:382-487`）：

- **沙箱只能做「限制全局 + 禁 import」**，源码注释已自述「不可信代码需要独立进程等更强隔离」。
- 宿主提供 `tool.fetch`（唯一网络出口）、`tool.errorMessage`（脱敏）、`tool.image`（Bun.Image）、`tool.media`（缩放/探测）、`tool.audio.convert`、`tool.ffmpeg`。
- 宿主还会包一层 fetch，统计并发、嗅探错误响应体，把上游错误信息合并进异常消息。

### 3.3 模型清单从哪来

写在供应商文件的 `models` 数组里，被 AST 抽成 JSON（`provider.ts:24-28, 136-155`）：

```ts
models: [{ id, label, type: "image"|"video"|"audio"|"text", mode, imageSizes, imageRatios, durationResolutionMap, voices }]
```

- 校验：`id/label` 非空≤200、`type` 四选一、id 不重复、≤2000 个。
- 可选 `modelsUrl`：宿主用同一把 Key 去 `GET` 拉模型列表并按 `modelInfo` 合并能力（`provider.ts:322-366`）。
- 灵动的 `models` 是手写的 22 条，另有独立的 `capabilities` 表（视频 20 条，描述每种模型的参考素材上限、时长区间、比例、分辨率）。

### 3.4 文本供应商是另一条路，`protocol` 只在这里出现

文本供应商不走插件文件，而是结构化配置（`data/settings.json` → `settings.customProviders[]`）：

```json
{ "id": "debnh", "label": "上述", "apiUrl": "https://www.lingdongapi.com/v1",
  "protocol": "openai-responses", "apiKey": "sk-…", "models": [] }
```

`protocol` 只有三个合法值，由 zod 校验（`utils/ai/index.ts:17`），作用是选请求构造器：

```ts
const aiApis = {
  "openai-completions": openAICompletionsApi(),
  "openai-responses":   openAIResponsesApi(),
  "anthropic-messages":  anthropicMessagesApi(),
};
aiApis[provider.protocol].streamSimple(model, context, { apiKey, signal });
```

影响三处：端点（`/chat/completions` vs `/responses` vs `/messages`）、消息字段（`messages` vs `input`）、附件类型（`text`/`image_url`/`video_url` vs `input_text`/`input_image`/`input_file` vs `image`/`document`）（`utils/ai/index.ts:97-121, 143`）。

**全仓库 grep 结论**：`protocol` 只出现在 `utils/ai/*` 与 `agent/runtime/*`，`utils/media/*` 中一次都没有（唯一命中是无关的 `z.url({protocol:/^https?$/})`）。所以：

> 媒体供应商不需要 protocol 字段，因为**它的代码就是协议**。`types.d.ts:209` 保留该字段只是为了「同一个供应商也卖文本模型」的场景，灵动的 `models` 只有 image/video，因此不填。

### 3.5 凭据

- 媒体：`settings.mediaProviderConfigs.<id>.apiKey`，由 `provider.ts:317-320` 读取，会剥掉 `Bearer ` 前缀。明文存 `data/settings.json`。
- 文本：`settings.customProviders[].apiKey`。
- 表单由供应商 `rules[]` 声明，UI 用 form-create 渲染（`mediaModel/editProviderDialog.vue:97-98`），保存即写 settings。

### 3.6 该架构的取舍

| 得到 | 付出 |
|---|---|
| 任意厂商方言都能接，不用改宿主 | 每个厂商自己重写 HTTP/上传/轮询/错误处理（灵动 1480 行） |
| 装文件即新增供应商，不重编译 | 沙箱隔离弱，只有全局限制 + 禁 import |
| 模型能力随文件走，可用 `modelsUrl` 动态拉取 | 供应商质量参差，宿主无法统一约束参数语义 |
| 社区可分发包 | 同一平台两处 Key（媒体 + 文本），容易不一致 |

---

## 4. framegendev 的模型接入

### 4.1 分层

```
catalog_data.go ──▶ ModelFamily / ModelVersion / ModelRoute（编译期常量）
                          │
                          ▼
              route.Provider + route.Adapter
                          │
                          ▼
   runtime/provider.go providerForRoute（按 ProviderType 分派）
                          │
                          ▼
      packages/core/pkg/generation/<provider>/  （真正的 HTTP 实现）
                          │
                          ▼
              credentials.go 的 Key 槽（api_keys 表）
```

### 4.2 provider 只是一个 Key 槽

`credentials.go:15-101` 声明 12 个槽，`providers.go:23-43` 把它们登记成 provider，并标类型：

| ProviderType | 成员 | 含义 |
|---|---|---|
| `official` | openai / google / minimax / deepseek / volcengine / aliyun | 直连厂商 |
| `aggregator` | **mediago / dmx / openrouter** | 聚合中转平台 |
| `local` | jimeng / libtv / xiaoyunque | 本地 CLI（OAuth 或 Access Key） |

`ProviderType` 决定运行时走哪个分支（`runtime/provider.go:185-214`）。

### 4.3 一条 route 的构成

`catalog_types.go:60-86`：

```go
ModelRoute{
  ID, FamilyID, VersionID, Label, Kind,     // 逻辑模型身份
  Provider,                                  // "dmx" / "openrouter" / "mediago"
  Model,                                     // 厂商侧模型名，如 "doubao-seedream-5.0-lite"
  Adapter,                                   // wire format 实现，如 "dmx.responses.image"
  AuthKeys: []string{"dmx"},                 // 需要哪些 Key 槽
  Params []ParamSpec,                        // UI 参数（由 canonical 派生）
  CanonicalParams []RouteParam,              // 该 route 允许的参数子集
  Translation ParamTranslation,              // canonical → 厂商字段的映射
  Combos []ParamCombo,                       // 稀疏合法组合
  Status, StatusReason, Async, MaxReferenceURLs, DocURL, LegacyModelID,
}
```

构造器在 `catalog_builders.go`：`dmxRoute`(47)、`jimengRoute`(87)、`officialRoute`、`mediagoRoute`、`openRouterRoute`、`libTVRoute`、`mediagoTextRoute`。它们做同一件事：填 Provider/Adapter/AuthKeys，再用 `routeParamSpecs(kind, canonicalParams)` 派生出 UI 参数。

### 4.4 参数协议是这套架构的核心资产

- **canonical param**：全项目统一的参数名（`ParamID`），如图片的 `aspectRatio`、`resolution`（`512px/1K/2K/3K/4K`）、`n`、`quality`、`outputFormat`、`outputCompression`、`moderation`、`background`、`watermark`（`params_image.go`）。
- **ParamTranslation**：把 canonical 翻成厂商字段，三种手段（`catalog_types.go:166-191`）：
  - `ParamMove{From, To, Values}`：改名 + 值映射；
  - `ParamJoin{From[], To, Table}`：多参数合成一个厂商字段；
  - `VendorConst{To, Value}`：注入厂商固定值。
- **ParamCombo**：声明稀疏合法组合，UI 只展示合法项，服务端也校验。
- 约束由 `catalog_conformance_test.go` 自动体检：route 提供的选项必须是 canonical 字典的子集，默认组合必须落在 combo 表里。

**这是 toonflow 完全没有的一层**：toonflow 的参数语义由插件作者自己解释，宿主只透传。

### 4.5 唯一的动态扩展：custom 声明式供应商

`custom/definition.go`，**versioned JSON，不含代码，不含 URL 内凭据**：

```json
{ "schemaVersion": 1, "id": "myrelay", "name": "My Relay",
  "baseURL": "https://relay.example/v1", "enabled": true,
  "models": [
    { "id": "gpt-image-2.5-flare", "name": "Flare", "kind": "image",
      "protocol": "openai-images", "generation": true, "editing": true,
      "maxReferenceImages": 16, "sizes": ["1024x1024"], "outputFormats": ["png"] }
  ] }
```

- 协议白名单（`definition.go:17-22`）：`openai-completions` / `openai-responses` / `anthropic-messages` / `openai-images`。
- 校验规则（`definition.go:91-110`）：
  - `chat/responses/anthropic` → `kind` 必须是 `text`，且不得声明 generation/editing；
  - `openai-images` → `kind` 必须是 `image`，必须声明 generation 或 editing，最多 16 张参考图；
  - **其它一律「不支持的协议」→ 即 video 表达不出来**。
- 路由运行时派生：`Definition.Route(model)`，路由 ID = `custom-<id>-sha256(protocol+model)[:12]`，改名字/改地址不影响历史路由（`definition.go:130-156`）。
- 图片实现（`custom/image.go`）：
  - 无参考图 → `POST {baseURL}/images/generations`，JSON `{model, prompt, n, size?, quality?, output_format?}`；
  - **有参考图 → `POST {baseURL}/images/edits`，multipart，字段 `image[]`** ← 这里是关键分歧点（§6.3）。
- 持久化：app settings，revision CAS；Key 独立存在 `custom-provider:<id>:api-key` 槽。

### 4.6 可配置性来自「Key 是否配置」

- `GenerationRouteConfigured(route, hasAPIKey)`：route 的 `AuthKeys` 全部有非空 Key 才算已配置（`generation_helpers.go:425-435`）。
- 前端筛选：`isConfiguredRoute`（`apps/workspace/src/domains/generation/hooks/generationCatalog.ts:31`）。
- 结论：**填了哪个 provider 的 Key，生成选择器就出现哪个 provider 的模型**；UI 不需要维护"隐藏清单"。

### 4.7 BaseURL 的处理方式（重构时注意）

- 只有第一方 `mediago` 的 BaseURL 走配置：`config.MediagoBaseURL` → `wire.go:261` → `GenerationService` → `runtime.Config.MediagoBaseURL`。
- `dmx` 与 `openrouter` **用包内常量兜底**：`dmx/provider.go:22` = `https://www.dmxapi.cn`，`openrouter/provider.go:19` = `https://openrouter.ai/api/v1`；`runtime.Config` 里的 `DMXBaseURL`/`OpenRouterBaseURL` 字段存在但服务端未注入（`generation_runtime_provider.go:27-41` 只传了 `MediagoBaseURL`）。
- **新增 provider 的最小做法**：照 dmx/openrouter，在包内给 `defaultBaseURL` 常量即可，不必新增配置项。

### 4.8 智能体（opencode）侧是另一条路

生成和智能体是两套独立子系统：生成直连 provider；智能体由 ACP 引擎（codex-acp / opencode）驱动。

- 智能体模型清单来自模板：`AgentModelProfileTemplates()`（`agent_model_profiles.go:555`，现有 openrouter / minimax / deepseek）→ `officialAgentModelProfileSpecs()` 映射到 Key 槽 → 只要 Key 有值，就自动渲染进引擎配置。
- 注入点在 `prepareProcessConfig`（`acp_runner.go:349-394`）：它按命令推断 `agentID`，再调 `PrepareACPProcessConfig`。`OPENCODE_CONFIG_DIR` **只对 opencode 注入，codex 会被显式删除**（`acp_runner.go:378-383`）。所以「平台模型在不改引擎的情况下可用于智能体」这件事，实际只在 `AGENT=opencode` 成立。

所以「新平台的两侧接入」＝ 生成侧加 provider+routes+adapter，智能体侧加模板+映射，共两处。

---

## 5. 逐项对比

| 维度 | toonflowLocal | framegendev |
|---|---|---|
| 扩展单位 | 一个可执行文件（`.ts` / `.umd.js` / `SKILL.md`） | 一条 `ModelRoute`（编译期）或一个 `Definition` JSON |
| 元数据位置 | 文件内部（首行注释 / `export default`） | Go 源码 + 数据库 settings |
| 新增模型要重编译 | 否 | 内置要；custom 不要 |
| 能否写任意逻辑 | 能（vm 沙箱） | 不能（固定 adapter / 声明式 JSON） |
| 协议表达 | 代码即协议；文本层用 3 个 `protocol` 枚举 | adapter 常量枚举；custom 用 4 个协议枚举 |
| 参数语义 | 插件自定义，宿主透传 | canonical + `ParamTranslation` + `ParamCombos`，有 conformance 测试 |
| 错误处理/轮询 | 每个供应商自己写 | 各 provider 包内实现，公共工具在 `internal/adapterutil` |
| 凭据 | `settings` 明文 | `api_keys` 表，按 provider 分槽 |
| 可用性判定 | 装了文件就出现在列表 | Key 配了才进选择器 |
| 隔离性 | 弱（源码自述） | 无代码执行面 |
| 社区分发 | 插件市场 | 无（新增平台需发版） |

---

## 6. 灵动 API 实测事实（重构的直接输入）

### 6.1 端点

| 端点 | 方法 | 用途 | 结果 |
|---|---|---|---|
| `/v1/models` | GET | 模型清单（Bearer 鉴权） | 【实测】200，19 个模型，带能力字段与价格 |
| `/v1/images/generations` | POST | 文生图 + 参考图生图（JSON `images[]`） | 【实测】400 提示词校验（端点存在） |
| `/v1/images/edits` | POST | OpenAI 标准编辑端点 | 【实测】**404** `{"message":"openai_error","type":"bad_response_status_code"}` |
| `/v1/chat/completions` | POST | OpenAI Chat 协议 | 【实测】503「模型不可用」（路由存在，无对应文本模型） |
| `/v1/responses` | POST | OpenAI Responses 协议 | 【实测】503「模型不可用」（路由存在） |
| `/v1/media/uploads` | POST | 上传参考素材换 URL | 见 toonflow 实现 |
| `/v1/videos` | POST | 提交视频任务，返回 `task_id` | 见 toonflow 实现 |
| `/v1/videos/{id}` | GET | 轮询状态 | 见 toonflow 实现 |
| `/v1/videos/{id}/content` | GET | 下载 mp4 字节 | 见 toonflow 实现 |

鉴权统一 `Authorization: Bearer <key>`。

### 6.2 模型清单（19 个，本次实测）

| id | 类型 | 参考图/视频/音频 | 时长 | 比例 | 分辨率 | 价格 |
|---|---|---|---|---|---|---|
| `gpt-image-2.5-flare` | image | 16 / 0 / 0 | – | 由 size 决定 | 1K/2K/4K | ¥0.06/次 |
| `gpt-image-2.5-sunburst` | image | 16 / 0 / 0 | – | 由 size 决定 | 1K/2K/4K | ¥0.08/次 |
| `cvk` | video | 9 / 3 / 3 | 4–15 | 1:1 16:9 9:16 4:3 3:4 | 720p | ¥3/次 |
| `cvk-s` | video | 9 / 3 / 3 | 5–15 | 同上 | 720p | ¥2.2/次 |
| `cvk-q` | video | 9 / 3 / 3 | 4–15 | 同上 | 720p | ¥3.4/次 |
| `cvk-k` | video | 9 / 3 / 3 | 4–15 | 同上 | 720p | ¥2.8/次 |
| `cvk-2.5-480` | video | 30 / 10 / 10 | 4–30 | 同上 | 480p | ¥0.45/秒 |
| `cvk-2.5-720` | video | 30 / 10 / 10 | 4–30 | 同上 | 720p | ¥0.68/秒 |
| `cvk-2.5-1080` | video | 30 / 10 / 10 | 4–30 | 同上 | 1080p | ¥1.2/秒 |
| `cvk-原生满血-480` | video | 9 / 3 / 3 | 5–15 | 同上 | 720p | ¥0.25/秒 |
| `cvk-原生满血-720` | video | 9 / 3 / 3 | 5–15 | 同上 | 720p | ¥0.45/秒 |
| `满血-480p` | video | 9 / 3 / 3 | 4–15 | 同上 | 480p | ¥2.8/次 |
| `sd-2.0-特价` | video | 9 / 3 / 3 | 5–15 | 同上 | 720p | ¥1.8/次 |
| `sd-2.5-720-v3` | video | 30 / 10 / 10 | 4–30 | 同上 | 720p | ¥15/次 |
| `sd2.5-满血-301010` | video | 30 / 10 / 10 | 4–30 | 1:1 16:9 9:16 3:4 4:3 21:9 | 720p | ¥5/次 |
| `sd2.5-满血-301010-2` | video | 30 / 10 / 10 | 4–30 | 同上 | 720p | ¥6/次 |
| `sd-fast-720-a` | video | 9 / 3 / 3 | 4–15 | 21:9 16:9 3:2 4:3 1:1 3:4 2:3 9:16 | 720p | ¥2/次 |
| `seedance2.0-满血-720` | video | 9 / 3 / 3 | 5–15 | 1:1 16:9 9:16 4:3 3:4 | 720p | ¥0.36/秒 |
| `minimax-h3-1` | video | 9 / 0 / 3 | 5–15 | 21:9 16:9 4:3 1:1 3:4 9:16 | 无 | ¥0.8/次 |

图片模型 `size_control` 原文：

> 通过 size 控制尺寸与比例，支持 1K/2K/4K 共 10 种比例，例如 1024x1024（1:1）、720x1280（9:16）、1280x720（16:9）；不传时默认 1024x1024。

注意：`/v1/models` **只返回媒体模型，没有文本模型**。文本模型名需要另行确认（`/chat/completions` 与 `/responses` 路由存在，但探测用的假模型返回 503）。

### 6.3 与 OpenAI 标准的四处偏离（重构必须照做）

1. **参考图不走去 `/images/edits`**：灵动的 `/images/edits` 是 404。参考图必须塞进 `/images/generations` 的 JSON 字段：

   ```json
   { "model": "gpt-image-2.5-flare", "prompt": "红色气球", "size": "1024x1024", "n": 1,
     "images": ["https://…/uploaded.png"] }
   ```

   参考图 URL 来自先一步的 `POST /v1/media/uploads`（multipart，`X-Media-Kind: image`、`X-File-Name`，返回 `{ "url": "…" }`）。

2. **`/images/generations` 的返回兼容两种形态**：`{ data: [ { url } | { b64_json } ] }`，且容许被包一层 `data.data`。

3. **视频是异步任务**：`POST /v1/videos` 返回 `data.task_id`（或 `id`）→ 每 5 秒 `GET /v1/videos/{id}` → `status` 命中 `completed/success/…` 后 `GET /v1/videos/{id}/content` 拿 mp4。

4. **没有 firstFrame/lastFrame 概念**：首尾帧只能作为 `images[]` 的元素 + 提示词描述（toonflow 适配器遇到 `firstFrame/lastFrame` 直接报错）。

### 6.4 为什么 toonflow 能出「红色气球」而我们的 custom 不能

- toonflow 的 `generateImage` **永远**打 `/v1/images/generations`，无参考图时 `images: []`，所以文生图通。
- 有参考图时，它先 `upload()` 换 URL，再放进同一个 `images` 数组，仍然打 `/generations`。
- 我们的 `custom` 图片适配器**一检测到参考图就切 `/images/edits` + multipart**（`custom/image.go:74-95`），所以在灵动上必然 404。
- 结论：**不是灵动坏了，是通用适配器不认识这家方言**。这也说明「一个通用协议枚举覆盖所有聚合平台」这个假设不成立。

---

## 7. 重构目标（可验收的行为）

1. 用户在「设置 → API 密钥 → 聚合平台」里能填灵动 Key，填完后生成选择器出现灵动模型。
2. 文生图、参考图生图（≤16 张）、视频（含参考图/视频/音频）三族都能真实出结果。
3. 一把 Key 同时服务生成与智能体（`AGENT=opencode` 时后者生效）。
4. 不新增「第二套灵动的 Key 槽」，不复制 `custom` 的校验逻辑。
5. `task check` / `task test` / `go build ./...` 全绿；`catalog_conformance_test.go` 通过。

**非目标**：把 toonflow 的插件沙箱搬过来；给 custom 增加 video 协议；把 19 个模型全量写进 catalog（先做有代表性的子集）。

---

## 8. 方案：新增第 4 个内置 aggregator `lingdong`

### 8.1 落点清单

| # | 文件 | 改动 |
|---|---|---|
| 1 | `packages/core/pkg/generation/lingdong/provider.go` | **新建**。`Config{BaseURL, APIKey, HTTPClient}`、`NewProvider`、`Name()`、`Generate` 按 `request.Kind` 分派 |
| 2 | `packages/core/pkg/generation/lingdong/image.go` | **新建**。`/images/generations` JSON，含 `images[]` 上传编排 |
| 3 | `packages/core/pkg/generation/lingdong/upload.go` | **新建**。`POST /media/uploads`（multipart）→ URL |
| 4 | `packages/core/pkg/generation/lingdong/video.go` | **新建**。提交 + 5s 轮询 + `/content` 下载 |
| 5 | `packages/core/pkg/generation/lingdong/text.go` | **新建**（P2）。OpenAI 兼容 chat/responses |
| 6 | `packages/core/pkg/generation/lingdong/provider_test.go` | **新建**。照 `openrouter/provider_test.go` 用 `httptest` 断言请求形状 |
| 7 | `packages/core/pkg/generation/catalog_adapters.go` | 加 `ProviderLingdong = "lingdong"` 与 `lingdong.chat_text` / `lingdong.images` / `lingdong.video` |
| 8 | `packages/core/pkg/generation/providers.go` | 登记为 `ProviderTypeAggregator` |
| 9 | `packages/core/pkg/generation/credentials.go` | 加 Key 槽（label「灵动 API」，placeholder/help 一并给） |
| 10 | `packages/core/pkg/generation/catalog_versions.go` | 新增 family / version / route ID 常量（命名规则见现有文件） |
| 11 | `packages/core/pkg/generation/catalog_data.go` | 给目标模型加 `lingdongRoute(...)` 路由，参数用 canonical + `ParamTranslation` |
| 12 | `packages/core/pkg/generation/runtime/provider.go` | `Config` 加 `LingdongBaseURL`（可选，留空用包内常量）；`providerForRoute` 的 aggregator 分支加 `case` |
| 13 | `services/server/internal/service/settings/agent_model_profiles.go` | P2：加 `lingdong` 模板 + `officialAgentModelProfileSpecs` 映射 |
| 14 | `apps/workspace/src/domains/settings/components/model-access/model-access-providers.ts` | P2：把 `lingdong` 加入 `knownAggregatorProviderIDs`（第 22 行）与 `aggregatorProviderOrder`（第 33 行），否则它不会出现在「自定义接口」分组 |

### 8.2 代码草图

**adapter 常量**

```go
const (
    ProviderLingdong = "lingdong"

    AdapterLingdongChatText = "lingdong.chat_text"
    AdapterLingdongImages   = "lingdong.images"
    AdapterLingdongVideo    = "lingdong.video"
)
```

**route 声明**（`catalog_data.go`）

> 现有常量见 `catalog_versions.go:4-48`（如 `FamilyGPTImage = "gpt-image"`、`VersionGPTImage2 = "gpt-image-2"`）。**闪电/太阳花不是 gpt-image-2 的同一逻辑模型**，建议新增 family 与 version 常量，而不是硬塞进 `FamilyGPTImage`。

```go
// catalog_versions.go 新增
FamilyLingdongImage  = "gpt-image-2.5"
VersionLingdongFlare = "gpt-image-2.5-flare"
VersionLingdongBurst = "gpt-image-2.5-sunburst"

// catalog_data.go 新增
lingdongRoute(RouteLingdongFlare, FamilyLingdongImage, VersionLingdongFlare, KindImage,
    "gpt-image-2.5-flare", AdapterLingdongImages, lingdongDocsURL,
    gptImageParams(), false, true, "", withReferenceURLLimit(16))

lingdongRoute(RouteLingdongBurst, FamilyLingdongImage, VersionLingdongBurst, KindImage,
    "gpt-image-2.5-sunburst", AdapterLingdongImages, lingdongDocsURL,
    gptImageParams(), false, true, "", withReferenceURLLimit(16))
```

视频侧统一挂到现有 `FamilySeedance` 之外的新 family（如 `lingdong-video`），每条 route 的时长/比例/分辨率必须取自 §6.2 的实测表，不要凭感觉写。

**参数翻译关键点**（图）

> 现成范例：`catalog_gptimage.go:22-80` 的 `gptImageParams()` 已经做了「`aspectRatio` + `resolution` → 厂商 `size`」的 join 与查表，灵动的图片参数**直接照抄这张表**，把像素值换成灵动支持的即可，不要新造一套翻译机制。

| canonical | 厂商字段 | 说明 |
|---|---|---|
| `resolution`（1K/2K/4K） | `size` | 与 `aspectRatio` 联合查表；用 `ParamJoin{From:[resolution, aspectRatio], To:"size", Table:…}` |
| `aspectRatio` | 同上 | 1:1 / 16:9 / 9:16 |
| `n` | `n` | 灵动当前一次一张，route 上把 `ParamN` 收窄为 1–1 |
| `outputFormat` | `output_format` | png / jpeg / webp |

> 若 1K/2K/4K × 10 比例的组合过多，可先只开放 1024x1024 / 1280x720 / 720x1280 三个 `size`，用 `ParamCombo` 限定合法组合，符合 `catalog_conformance_test.go` 的约束。

**图片请求流程**（Go 伪代码）

```
prompt 非空校验
references := request.ReferenceURLs
urls := []
for each ref in references:
    if ref 是 http(s): urls = append(urls, ref)
    else: urls = append(urls, upload(ref))          // POST /v1/media/uploads
body := { model, prompt, n: 1, size?, images: urls }
resp := POST {baseURL}/v1/images/generations
解析 data[]，取 url 或 b64_json
若 url 属于 baseURL 同源 → 带 Key 下载；否则裸下载
返回 Response{Status:"completed", Assets:[{Kind:image, URL 或 Base64}]}
```

**视频请求流程**

```
提交 { model, prompt, duration, ratio, watermark, images[], videos[], audios[], resolution?, generate_audio? }
→ task_id
loop 5s:
    GET /v1/videos/{task_id}
    failed 系列 → 返回错误；completed 系列 → break
GET /v1/videos/{task_id}/content → 字节 → 落盘/返回
只提交一次；超时 45 分钟；连续 8 次查询失败即放弃
```

### 8.3 分阶段

| 阶段 | 范围 | 验收 |
|---|---|---|
| **P0** | `lingdong` 包（`provider.go` + `image.go` + `upload.go`）+ adapters/providers/credentials/runtime 登记 + `gpt-image-2.5-flare/sunburst` 两条 route | 填 Key 后生成选择器出现这两个模型；文生图与 ≤16 张参考图生图成功；`provider_test.go` 用 httptest 断言 body 含 `images[]` |
| **P1** | `video.go` + `cvk-2.5-480/720/1080`、`minimax-h3-1` 路由 | 提交/轮询/下载闭环；失败与超时路径有测试 |
| **P2** | `text.go` + 智能体模板与前端分组 | `AGENT=opencode` 下智能体选择器出现灵动模型 |

每阶段独立可交付，互不阻塞。

---

## 9. 明确不做的事

1. **不给 `custom` 加 video 协议**：那是把「代码即协议」的思路塞进声明式层，会立刻长出第一个特例分支。
2. **不照抄 toonflow 的 `images:[url]` 逻辑进 custom/image.go**：custom 的定位是「标准 OpenAI Images API」，迁就某一家方言会让它变成四不像。
3. **不新建第二个 Key 槽**：灵动一把 Key 同时覆盖生成与智能体。
4. **不把 19 个模型一次全塞进 catalog**：先做有代表性的子集，其余按需追加（catalog 是编译期的，追加成本低但会让 conformance 测试维护量上升）。
5. **不引入插件/脚本执行**：现有架构没有代码执行面，这是安全资产。

---

## 10. 质量门（合并前必须全绿）

```bash
task check                  # gofmt + go vet + golangci-lint
task test                   # go test -race ./... + 前端 lint/format/build
go build ./...              # 编译
```

专项：

- `packages/core/pkg/generation/catalog_conformance_test.go`：route 选项必须是 canonical 字典子集、combo 默认值必须合法。
- 新增 `lingdong/provider_test.go`：至少覆盖「文生图 body 形状」「参考图先上传再进 images[]」「视频轮询到完成」「上游 4xx 错误透出且脱敏」四类断言。

---

## 11. 待决策的开放问题

1. **图片参数粒度**：先只暴露 3 个 size，还是按 `size_control` 原文开放 1K/2K/4K × 10 比例的完整组合？（后者需要 `ParamCombo` 表，维护成本高）
2. **`minimax-h3-1` 无分辨率**：它的 `supported_resolutions` 为空，canonical `resolution` 参数要不要在这个 route 上省略？
3. **视频首尾帧**：灵动不支持 `firstFrame/lastFrame`。是复用 `withReferenceURLLimit` 走「全能参考 + 提示词」，还是在 UI 层对灵动 route 隐藏首尾帧选项？（现有 `workflow-video-frames.ts` 按引用数量自动切模式，可能天然兼容）
4. **文本模型名**：`/v1/models` 不返回文本模型，需要向灵动确认可用文本模型 ID 后，再决定 P2 的 route 声明。
5. **是否需要 `modelsUrl` 式的动态发现**：framegendev catalog 是编译期的，若希望灵动新增模型无需发版，需要评估「运行期把远端模型并入 catalog」的成本——这会与 §4.6 的「Key 即开关」模型产生交集，属于独立提案，不在本重构范围内。

---

## 附录 A：本次实测命令与原始响应

```bash
# 1. 模型清单
curl -s -H "Authorization: Bearer $KEY" https://www.lingdongapi.com/v1/models
# → 200，19 个模型

# 2. 标准图片编辑端点是否存在
curl -s -X POST https://www.lingdongapi.com/v1/images/edits \
  -H "Authorization: Bearer $KEY" -F "model=gpt-image-2.5-flare"
# → 404 {"error":{"message":"openai_error","type":"bad_response_status_code"}}

# 3. 图片生成端点（缺提示词，用于确认端点存在）
curl -s -X POST https://www.lingdongapi.com/v1/images/generations \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"model":"gpt-image-2.5-flare"}'
# → 400 {"error":{"message":"提示词校验失败：提示词不能为空…","code":"lingdong_invalid_prompt"}}

# 4. 文本协议路由是否存在（假模型，避免计费）
curl -s -X POST https://www.lingdongapi.com/v1/chat/completions -d '{"model":"__probe__",…}'
# → 503 {"error":{"message":"模型不可用：请更换模型后重试"}}
curl -s -X POST https://www.lingdongapi.com/v1/responses -d '{"model":"__probe__","input":"hi"}'
# → 503 同上（路由存在，无对应模型）
```

## 附录 B：toonflow 灵动适配器的请求形状（可直接对照实现）

```ts
// 图片（lingdongApi.ts:1379-1386）
{ model, prompt, size: "1024x1024" | "1280x720" | "720x1280", n: 1, images: [url…] }
// → POST /v1/images/generations

// 视频（lingdongApi.ts:1441-1456）
{ model, prompt, duration, ratio, watermark: false,
  images: [url…], videos: [url…], audios: [url…], resolution?, generate_audio? }
// → POST /v1/videos → { data: { task_id } }
// → GET /v1/videos/{id}（5s 间隔，8 次连续失败放弃）
// → GET /v1/videos/{id}/content → video/mp4

// 上传（lingdongApi.ts:459-466）
// POST /v1/media/uploads
//   Content-Type: <mimeType>
//   X-Media-Kind: image | video | audio
//   X-File-Name: encodeURIComponent(name)
//   body: 原始字节
// → { url: "https://…" }
```
