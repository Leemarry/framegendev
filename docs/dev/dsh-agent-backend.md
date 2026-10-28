# DeepSeek Harness 作为 ACP agent 后端接入

本文记录把本地 DeepSeek Harness（下称 DSH）接成产品第二个 agent 后端的方案、实测证据与已知缺口。
功能进度只记在 [差距表](../parity/GAP.md)，本文只讲实现。

## 背景

产品的 agent 通道是 ACP（Agent Client Protocol，JSON-RPC over stdio）：服务端
`internal/service/acp/acp_runner.go` 拉起一个符合 ACP 的**子进程**，现有实现是 vendored
`codex-acp.exe` 和 `opencode acp`。codex 走不通时（账号、额度、网络）没有可切换的替代后端。

DSH 本身**不说 ACP**：它是 Electron 应用里的 profile 启动器，`headless` 模式是
「跑一个任务、把结果打到 stdout、退出」。因此不能把 `agent.json` 指向 dsh 了事，
需要在中间放一个 ACP ↔ DSH 的适配器。

## 实测事实（2026-10-21，本机 DSH）

`dsh --profile headless --json "<任务>"` 输出 NDJSON，实测事件类型：

```json
{"type":"session","sessionId":"session-<uuid>","cwd":"E:\\AI\\framegendev"}
{"type":"status","phase":"turn_start","turn":1}
{"type":"status","phase":"step_start","turn":1,"step":1}
{"type":"tool_call","callId":"call_00_...","tool":"read","input":{"file_path":"docs/parity/GAP.md","limit":10}}
{"type":"tool_result","callId":"call_00_...","status":"completed","result":"<path>…</path>\n<content>…"}
{"type":"status","phase":"step_end","turn":1,"step":1,"usage":{"inputTokens":15796,"outputTokens":60,"totalTokens":15856}}
{"type":"text","text":"第一行标题是 `# MediaGo Drama 0.1.17 差距表`。"}
{"type":"status","phase":"turn_end","turn":1,"reason":{"kind":"completed"}}
{"type":"final","text":"第一行标题是 `# MediaGo Drama 0.1.17 差距表`。"}
```

结论：

- 有真实的**工具调用与结果**事件，可映射成 ACP 的 `tool_call` / `tool_call_update`，前端能正常渲染。
- 有**用量**（`usage.inputTokens/outputTokens`），可映射成 `PromptResponse.Usage`。
- 有 `sessionId`，配 `--session-id <id>` 可续跑同一会话。
- 会话语义是「一次进程一轮对话」，没有 ACP 的常驻连接。

DSH 工具面（`dsh --profile headless --dump-config` 的插件清单）与 codex 同级：
`tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-fs`、`tool-fs-search`、`tool-web`、
`sandbox`、`sandbox-policy`、`approval`、`permission`、`subagent`、`tool-workflow`、`plan-mode`。
即读写用户文件、执行命令、联网、开子代理都具备。

## 分层方案

新增一个**独立可执行文件**，它对外是 ACP agent、对内驱动 dsh：

```
产品服务端 (acp_runner)
      │  spawn: dsh-acp        ── ACP over stdio（与 codex-acp 同构）
      ▼
services/server/cmd/dsh-acp     ── 只做 stdio 与进程生命周期接线
      │  调用
      ▼
internal/service/dshacp         ── 事件解析 + ACP 映射（唯一事实源，可测）
      │  spawn: dsh --profile headless --json ...
      ▼
DeepSeek Harness
```

放置理由：

- ACP 协议细节和 DSH 事件解析都放进 `internal/service/dshacp`，`cmd/dsh-acp` 保持瘦入口，
  和仓库既有「handler 薄、service 厚」的约定一致。
- 事件映射集中在一处（`events.go` 的 `MapEvent`），新增 DSH 事件类型只改这一张表。

改动点清单：

| 层 | 文件 | 改动 |
| --- | --- | --- |
| service | `internal/service/dshacp/agent.go` | ACP `Agent` 实现：Initialize / NewSession / Prompt / Cancel |
| service | `internal/service/dshacp/events.go` | NDJSON 事件结构与 ACP session update 映射 |
| service | `internal/service/dshacp/runner.go` | 拉起 `dsh`、读 NDJSON、会话续跑 |
| cmd | `cmd/dsh-acp/main.go` | stdio ↔ `AgentSideConnection` 接线 |
| service | `internal/service/agent/agent_backends.go` | 内置后端表加 `dsh` |
| config | `internal/config/config.go`、`configs/server.yaml` | `dsh.path` / `dsh.profile` / `dsh.home` |
| app | `internal/app/wire.go` | `AgentID == "dsh"` 的进程环境分支 |

前端不需要改：后端列表来自 `GET /agent/backends`（`apps/workspace/src/domains/agent/api/agent.ts`），
新增内置后端会自动出现在选择器里。

## 会话与进程模型

- ACP `session/new` 只记录 `cwd`；真正拉起 DSH 进程发生在第一次 `session/prompt`。
- 第一次运行的 `session` 事件里的 `sessionId` 被记住，后续 prompt 用
  `--session-id <id>` 续跑，保持多轮上下文。
- 若续跑失败（会话已被清理），回退为不带 `--session-id` 的新会话，并在 stderr 记录，
  不静默吞掉。
- ACP `session/cancel` 直接终止子进程，`PromptResponse.StopReason` 返回 `cancelled`。

### 七个实测踩坑（都已修进代码，别再退回去）1. **环境变量必须改名隔离**。适配器原本读 `DSH_CLI` / `DSH_PROFILE`，而产品又常常运行在
   DSH 会话里（本会话就是 `DSH_PROFILE=desktop`）。子进程继承后，适配器把父进程的
   `desktop` 当自己的配置，dsh 报
   `profile "desktop" is managed exclusively by the Electron application`。
   现在适配器配置用 `MEDIAGO_DSH_CLI` / `MEDIAGO_DSH_PROFILE` / `MEDIAGO_DSH_HOME`，
   且 `CLIRunner.environ()` 会剔除全部继承来的 `DSH_*`（含 `DSH_SESSION_ID`，否则子任务会
   挂到父会话上），再显式写入自己的 `DSH_PROFILE`。
2. **任务文本走 stdin，不走 argv**。dsh 支持 `-` 从 stdin 读任务。用户提示词里常有引号、
   换行，任何 argv 引号规则都撑不住；现在固定用 `--profile X --json [--session-id Y] -`
   并把任务写进 stdin。
3. **Windows 上不能把 `.cmd` 直接交给 `cmd.exe /c`**。DSH 默认装在
   `...\Programs\DeepSeek Harness\...`，路径带空格；用 Go 默认参数转义会得到
   `'C:\Users\...\Programs\DeepSeek' is not recognized`。`command_windows.go` 用
   `SysProcAttr.CmdLine` 显式拼 `/c ""<launcher>" <args>..."`，`command_other.go` 直接
   `exec.Command`。
4. **`agent.json` 带 UTF-8 BOM 会让后端"找不到可执行文件"**。manifest 由
   `loadAgentManifest` 读取，`encoding/json` 不认 BOM，解析失败后
   `ActiveArgv()` 会**静默**退回裸命令名，最终报
   `starting ACP agent "dsh-acp": exec: "dsh-acp": executable file not found in %PATH%`，
   而真正原因与 PATH 无关。PowerShell 的 `Set-Content -Encoding utf8` 默认写 BOM，
   极易踩中。现在读取时先剥 BOM（`utf8BOM`），并有
   `TestAgentBackendServiceReadsManifestWithUTF8BOM` 守着。

5. **`--patch` 必须放在 app 参数之前**。dsh 的 `--patch` 属于启动器参数，`--json` /
   `--session-id` / 任务是应用参数。写成 `--profile X --json --patch f -` 会把 `--patch`
   当应用参数，dsh 直接 `exit status 1` 且 stderr 为空。正确顺序是
   `--profile X --patch f --json [--session-id Y] -`。
6. **模型 overlay 必须带 `provider`**。`agent-default-model` 的 config schema 里
   `provider` 是必填项，只给 `model` 会让插件校验失败（
   `$.provider missing required value`），进而 `headless-runner` 等不到
   `agentDefaultModel` 服务，整个 harness 起不来（表现为
   `dsh exited: exit status 1`）。
7. **读 `--dump-config` 必须按条目边界截断**。默认 provider/model 只在
   `- id: agent-default-model` 这一个条目里读，读到下一个顶层 `- id:` 就停。曾因为一路扫到文件末尾，
   把后面 `headless-runner` 的 `provider: spawn` 当成默认 provider 写进 overlay，dsh 报
   `dsh: NO_ADAPTER: no adapter registered for provider "spawn"`。真实 dump 第 293/307 行就有
   `provider: spawn`，`TestParseModelsStopsAtEntryBoundary` 守着这个边界。

## 模型列表与切换（deepseek 走 profile overlay）

headless 模式没有 `--model` 参数，模型只能通过 profile / `--patch` 改，因此：

- `CLIRunner.DumpConfig` 执行 `dsh --profile <p> --dump-config`，`ParseModels` 从中解析出
  provider 的 `models:` 清单与 `agent-default-model` 的默认 provider/model。
  模型清单**不手抄**，永远来自 DSH 自己的配置。
- `NewSession` 把清单作为 ACP `SessionConfigOption`（`Category: model`）返回，产品据此渲染模型
  下拉；`GET /api/v1[/projects/:id]/agent/runtime-config` 实测返回
  `{"configId":"model","currentValue":"deepseek-v4.1-flash","options":[3 个模型]}`。
- 用户选模型后产品随消息下发 `model: {configId, value, source}`，`acp_runner` 调
  `SetSessionConfigOption`，适配器记到会话状态上，下一次 `Prompt` 用
  `--patch`（`provider` + `model`）落到 dsh；未知模型直接报错，不会静默忽略。
- dump 只取一次并缓存（`sync.Once`），profile 改了要重启后端。

## 文件引用与读取

产品目前只发 ACP 文本块，附件以路径/引用令牌形式进提示词，DSH 用自带文件工具直接读，
实测「读取文件 <路径>」能正确返回文件内容（工具调用 + 结果）。

`promptText` 另外兼容标准 ACP 的 `resource_link`、内嵌资源（有 `text` 就用文本，只有 `uri` 就转成
路径引用）、`image`（明确告知本后端不能接收内联图片，而不是静默丢弃）。这些分支是给
`dsh-acp` 这个通用 ACP agent 二进制用的协议兼容，本产品不会产生。

## 凭据自动跟随（本地能跑 ⇒ 项目就能跑）

DSH 的 provider 用 `apiKeyEnv` 声明密钥来源。桌面端把中转密钥存在自己的凭据库里，而 headless
不一定会读到同一条记录（实测 0.2.1-rc.2 只认 `records.<id>.{kind,payload}`，旧格式里顶格的
`refs:` 不再生效），于是项目里一发消息就报
`MISSING_CREDENTIAL: llm-pi-ai: no credential for provider route "sub2api"`。

适配器现在会：

1. 从 `--dump-config` 里取出所有 `apiKeyEnv` 名字（`ParseAPIKeyEnvNames`）；
2. 逐个看环境变量，缺的再去 DSH 凭据文件（`$DSH_HOME/.credentials.yaml` 或 `~/.dsh/.credentials.yaml`）
   的 `refs` 里取；
3. 只把**缺的那些**注入子进程环境，绝不覆盖已有的环境变量，日志只写名字不写值。

于是"本机 DSH 能跑"就等于"项目里能用"，中转换 key 也只改 DSH 一处。注意：适配器日志受
`MEDIAGO_DSH_DEBUG` 控制，默认 `io.Discard` —— 产品会把适配器 stderr 当成红色「运行日志」卡片
渲染在回复开头，所以正常路径必须静默。

## 自检（设置页可见，不花 token）

`GET /api/v1/agent/backends/:id/health` 返回四项检查：

| 检查 | 通过条件 |
| --- | --- |
| 启动器 | `dsh.path` 指向的文件存在，或在 PATH 里能找到 dsh |
| 配置 | `dsh --profile <p> --dump-config` 能跑通 |
| 凭据 | 每个 `apiKeyEnv` 都能从环境变量或 DSH 凭据库解析到 |
| 模型 | 能解析出当前模型和可选清单 |

失败时每项带 `hint`（例如"在 DSH 应用的 Models 页面保存 SUB2API_API_KEY，或设置同名环境变量后
重启后端"）。设置页「模型接入 → Agent 后端」在卡片下方展示 `自检：可用 / 不可用：凭据 未通过`，
并可点「重新检测」。Codex / OpenCode 返回 `unsupported`，不假装通过。

## 后端选择器与切换 API

前端不再是"改配置重启"才能换后端：

- `GET /api/v1/agent/backends` 列出全部后端与生效项（原有）。
- `POST /api/v1/agent/backends/active`，body `{"id":"dsh"}`，切换并**持久化**到 app 设置
  `agent.backend`；非法 id 返回 400，持久化失败返回 500。
- 服务层 `AgentBackendService.SetActive` / `RestoreActive` / `ActiveBackendID`；持久化通过
  `SetActivePersister` 注入 `AppSettingRepository`，启动时 `RestoreActive` 复原，存了已被移除
  的后端 id 就清掉该设置并回落到默认后端。
- 设置页 `设置 → 模型接入` 顶部新增「Agent 后端」区（
  `apps/workspace/src/domains/settings/components/model-access/AgentBackendSection.tsx`），
  卡片列出 name/description/command，点一张即切换，Toast 反馈；列表完全来自接口，前端不硬编码
  后端清单，以后加后端无需改前端。
- 切换后新的会话走新后端，运行中的会话沿用原后端（进程只在 prompt 时按当前 argv 拉起）。


## 验证记录（2026-10-21）

- 单元测试：事件映射、工具卡、截断（按 rune，不切坏中文）、会话续跑、取消、重试策略、
  环境隔离、批处理命令行拼装、后端切换/持久化/BOM manifest，全部通过。
- 端到端 `TestEndToEndWithRealDSH`（需 `MEDIAGO_DSH_CLI`）：构建 `dsh-acp` → 用 SDK 的 client 端
  发 `initialize` / `session/new` / `session/prompt` → 真的拉起 DSH → 流式收到「收到」，
  `stopReason=end_turn`。通过。
- **产品级实测**（8090 真实服务）：`POST /agent/backends/active {"id":"dsh"}` 切换 → 重启后
  `activeId` 仍为 `dsh`（持久化生效）→ `POST /projects/:id/agent/sessions` 建会话 →
  `POST .../messages` 发「请只回复字：测试通过吗」→ `GET .../agent/chat` 里用户消息中文原样、
  助手回「测试通过吗」，`phase=final_answer`。整条 服务端 → ACP → dsh-acp → DSH 链路通。
- **模型列表与切换实测**（8090）：`GET /projects/:id/agent/runtime-config` 返回
  `model.options = [deepseek-v4-flash, deepseek-v4-pro, deepseek-v4.1-flash]`，`currentValue`
  = profile 默认；发消息时带 `model:{configId:"model",value:"deepseek-v4-flash"}`，适配器写出
  `provider+model` 的 overlay，助手正常回复「通过」，`status=complete`。
- **文件引用实测**（8090）：提示词给出绝对路径，DSH 先发一次工具调用，再返回文件内容
  `MAGIC-TOKEN-7731`，说明能真实读取工作区/本机文件。
- 前端：设置页「Agent 后端」卡片切换 + Toast；`vitest` 该组件 4 条用例、`src/domains/settings`
  全量 134 条通过；`tsc -b` 与 `pnpm build` 通过；oxlint 0 warning，新文件 oxfmt 合规。
- 全量 `go test ./...`：本次改动相关包全绿；`internal/app` 的 `TestDevelopmentDocsRoutes`
  （swagger 少 `GET /api/v1/flow-runs`）与 `internal/service/promptpack` 的
  `TestServiceSeedsBuiltinPackIdempotently`（技能数 13≠9）在本次改动前就已失败，与本后端无关。
- `golangci-lint` 未跑：`task lint` 需要联网拉取 v1.64.8，本机离线。
- 手工用 PowerShell 打接口时，命令行里的中文会被控制台代码页转成 `?`（复现时看到
  `content":"???????:??"`）。这不是产品问题，但排查时极易误判；验证中文请用
  `[System.Text.Encoding]::UTF8.GetBytes($json)` 传 `-Body`，或直接看设置页。

## 本地启用步骤

```powershell
# 1. 构建适配器
cd services/server
task dsh:build            # → ../../bin/dsh-acp/dsh-acp.exe

# 2. 放进 agent.bin_dir（当前配置是 ...\MediaGoDramaDev\runtime\agents-20261021）
#    目录形如 <bin_dir>\dsh\，内含 dsh-acp.exe 与 agent.json：
#    {"id":"dsh","bin":"dsh-acp.exe","args":[],"version":"0.1.0"}
```

服务端配置（`services/server/configs/server.yaml`）：

```yaml
agent:
  id: dsh
dsh:
  path: "C:/Users/<you>/AppData/Local/Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd"
  profile: headless
  home: ""           # 留空用默认 ~/.dsh（登录凭据和会话都在这里）
```

也可以不改 `agent.id`，在设置页的 agent 后端选择器里切换：后端列表来自
`GET /agent/backends`，新后端会自动出现。

## 已知缺口（接入但不隐瞒）

1. ~~**画布 MCP 工具未打通**~~ **2026-10-21 已解决**。原先适配器忽略 `session/new` 的
   `mcpServers`，且 `Initialize` 未声明 `mcpCapabilities.http`（ACP 规定：agent 不声明，客户端
   就不会下发 HTTP 类 server），所以 DSH 后端拿不到文档/生成工具，`load_skill`、
   `generate_media`、`ask_user_form` 全部缺失，`document-automation` 也无法装载。

   现在的做法：
   - `Initialize` 声明 `McpCapabilities{Http: true}`（stdio 无需声明，协议层所有 agent 都支持）。
   - `sessionState` 记住 `params.McpServers`，每轮经 `RunRequest.MCPServers` 传下去。
   - `internal/service/dshacp/mcp_patch.go` 把它们翻译成 `@deepseek-ai/dsh-mcp-client` 的
     profile 条目，写成临时 YAML，用第二个 `--patch` 覆盖层挂载。
   - 工具以 `mcp__<serverName>__<tool>` 出现，例如 `mcp__mediago_drama__load_skill`、
     `mcp__mediago_drama_generation__generate_media_batch`。

   两个踩过的坑（都已进单元测试）：
   - **`--patch` 裸条目只能覆盖、不能新增**，写裸条目的结果是
     `patch: entry "mcp-…" not found`；新增必须包在 `insert:` 下。
   - `toolCallTimeoutMs` 必须显式放大（取 15 分钟）：DSH 默认 60s，而
     `ask_user_form`/`await_user_selection` 要等用户填表，默认值会把它判成工具失败。

   实测证据：用同一份 `insert` 覆盖层挂一个最小 stdio MCP server，`dsh headless` 回复
   `mcp__smoke__ping`，说明插件确实加载并连上了外部 server。
   MediaGo 自己的 MCP server 在本机受限环境里挂不上（`mediago-document-mcp.exe` 打开工作区
   DB 时报 `chmod …\.mediago-drama\db: Access is denied`，与本次改动无关，是 AGENTS.md 里
   记录的本地限制），所以「真实工具列表」留给在正常权限下运行的应用验证。
2. **无交互式权限确认**。DSH headless 是非交互进程，不会向 ACP client 发
   `session/request_permission`，产品的权限弹窗在此后端下不会触发。工具执行边界由 DSH 自己的
   `sandbox` / `approval` 配置决定。生成类工具因此**必须**靠 `generation_plan` 确认表单
   （走 ACP 的 A2UI 通道）而不是权限弹窗。
3. **不能 vendored**。DSH 是 Electron 应用（安装体积远大于 codex-acp），不放进
   `packages/vendor/dist`，改为配置 `dsh.path` 指向本机已安装的 `dsh.cmd`。
4. **无常驻进程优化**。每次 prompt 起一个新进程，首 token 延迟高于 codex 的 resident 模式。
   实测一次任务 `inputTokens` 约 1.5 万，系统提示开销明显。
5. **凭据**。DSH 需要自己的登录/API Key（`~/.dsh/.credentials.yaml` 或 profile 里的 provider
   配置）。产品不代管，缺凭据时表现为运行失败。
6. **模型选择的边界**。已实现：模型清单来自 profile dump，选择经 `--patch`（provider + model）
   落到 dsh，实测可切换并正常出结果。限制是只能选 profile 里该 provider 声明的模型；换 provider
   本身仍未支持（要改 `provider` 名，暂未做 UI）。
7. **MCP server 崩溃会拖慢启动**。插件默认 `failOnStartupError: false`，server 连不上时
   harness 照常启动但没有工具；重连退避从 500ms 起翻倍到 30s，连续 10 次失败后工具被移除。
   所以「工具突然没了」通常意味着 MCP sidecar 挂了，看日志而不是改 prompt。

## 待验证项（下一步）

- 在正常权限下用应用跑一次：确认 `mcp__mediago_drama__*` 与
  `mcp__mediago_drama_generation__*` 出现在工具列表，并完成文档自动化四环节。
- 验证 `--session-id` 续跑在跨进程重启后仍可用。
- skill 文档里统一写「工具名不带前缀」，各后端按自己的命名加前缀；若要写死名字，需按后端分支，
  暂不做。

## 踩坑：改 `dshacp` 后必须重建运行时二进制（2026-10-22）

本轮最耗时的误判来自这里，记下来省下一次。

应用**不是**直接跑仓库里的 Go 代码，而是按 `agents.bin_dir` 下的 manifest 启动预置二进制：

```
C:\Users\<you>\AppData\Local\MediaGoDramaDev\runtime\agents-<日期>\dsh\agent.json
  → {"id":"dsh","bin":"dsh-acp.exe","args":[],"version":"0.1.0"}
  → 实际执行 ...\runtime\agents-<日期>\dsh\dsh-acp.exe
```

所以 `go test` 全绿、`go build ./...` 通过，都**不代表应用跑上了新代码**。当时的现象是
`dshacp` 的 `Initialize` 明明声明了 `mcpCapabilities.http`，但 ACP 日志里始终是
`mcp_capability_http:false`——因为跑的是 10/21 22:27 构建的旧 exe，比源码改动还早。

判据很直接：ACP 日志的 `acp initialize completed` 一行里

| 字段 | 旧二进制 | 修好后 |
| --- | --- | --- |
| `mcp_capability_http` | `false` | `true` |
| `agent` | `""` | 非空 |

改完 `dshacp` 后重建：

```powershell
cd services/server
go build -o "$env:LOCALAPPDATA\MediaGoDramaDev\runtime\agents-20261021\dsh\dsh-acp.exe" ./cmd/dsh-acp
```

manifest 是每次运行现查的，所以**不用重启后端**，下一次 prompt 就用新二进制。旧 exe 我留了
`.bak` 便于回滚。

另外 `bin/dsh-acp/dsh-acp.exe` 也是同类产物（被 `.gitignore` 忽略），容易过期，重建时一并更新。

端到端证据（`go test -run TestEndToEndMCPBridgeWithRealDSH`，需 `DSH_CLI`）：ACP
`session/new` 下发一个 stdio MCP server，模型回答里出现 `mcp__smoke__ping`，说明
翻译 → `--patch` 覆盖层 → `dsh-mcp-client` 连接这条链真的通了。这个用例现在是常驻回归测试，
没设 `DSH_CLI` 时自动跳过。
