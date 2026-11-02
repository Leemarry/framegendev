> 历史说明：原有 ACP / 0.144.0 部署章节已过期，仅供参考。当前实现以本文末尾「2026-10-30：本机原生 Codex」为准。

# Codex Runtime (local dev)

Scope: how the replica runs the Codex (GPT) agent backend locally, and why a fresh
checkout reports `Agent 运行环境暂不可用` / `bundled Codex account service is unavailable`.

## Architecture: ACP here, app-server upstream

| | This replica (0.1.8 lineage) | Official 0.1.17 | `infinite-canvas-unified` |
|---|---|---|---|
| Transport | ACP over stdio | Codex app-server JSON-RPC | Codex app-server JSON-RPC |
| Process | `codex-acp` adapter → `codex` | vendored `codex.exe` | `node @openai/codex/bin/codex.js app-server --stdio` |
| Manifest | `agents/codex/agent.json` with `bin` + `codexBin` | `agents/codex/agent.json`, `bin` **is** the CLI, no `codexBin` | npm dependency, no manifest |

Evidence for the official side: `resources/agents/codex/agent.json` in the installed
0.1.17 app names `vendor\x86_64-pc-windows-msvc\bin\codex.exe` with no `codexBin`,
and `drama-server.exe` contains `codex-app-server` / `starting app-server: %w` with
zero `codex-acp` strings. Our `bin/mediago-server.exe` still contains `codex-acp`,
`CODEX_PATH` and the ACP engine. ADR-0005 pins the adapter contract.

Consequence: the ACP adapter is **our** runtime dependency. Upstream stopped shipping
it, so it has to be vendored (below) instead of copied from the official install.

## Vendoring

```powershell
pwsh scripts/dev/vendor-codex-agent.ps1
```

That installs `codex-acp@1.1.2` + `@openai/codex@0.144.0` into `bin/agents/codex/adapter`
(gitignored), writes `bin/agents/codex/agent.json` and the `codex-acp.cmd` launcher shim.

Keep both versions pinned to ADR-0005. `codex-acp` 2.x and Codex 0.16x changed the
event and metadata contract the runner translates.

## Environment

`scripts/parity/dev-isolated.sh` exports both:

- `MEDIAGO_AGENT_BIN_DIR=<repo>/bin/agents` — `AgentBackendService` looks for
  `<binDir>/<id>/agent.json`; without it the backend falls back to the `codex-acp`
  command on `PATH` and the probe fails with `executable file not found in %PATH%`.
- `CODEX_HOME=<repo>/.cache/codex-home` — Codex state lives here instead of
  `%USERPROFILE%\.codex`.

`CODEX_HOME` is required on machines that also run the newer Codex desktop app: that
app owns `%USERPROFILE%\.codex` with a newer sqlite state schema and locked
`tmp/arg0` directories, so the pinned codex 0.144 exits with
`failed to initialize sqlite state runtime`. An isolated home keeps the two installs
from fighting and never touches the user's global Codex data.

## Login

The Codex backend needs a ChatGPT login even though the runtime starts fine:

1. Start the dev stack and open 设置 → 模型接入 → Codex 接入.
2. Trigger the browser login. The callback is served by the server process on
   `http://localhost:1455/auth/callback`, so keep that server running while an
   attempt is pending (`codexAccountLoginTimeout` = 10 minutes).
3. `GET /api/v1/settings/codex-account` then returns
   `{"status":"loggedIn","email":...}` instead of `notLoggedIn`.

A Codex relay profile (`设置 → 模型接入`, `responses` protocol) is the alternative to a
ChatGPT subscription; it writes an isolated home plus a local bearer token under
`<workspace>/.mediago-drama/runtime/agents/codex/home`.

## Symptom → cause

| Symptom | Cause |
|---|---|
| `503` on `/agent/runtime-config`, `acp config probe failed ... codex-acp: executable file not found` | `MEDIAGO_AGENT_BIN_DIR` unset and no global `codex-acp` |
| `503` on `/settings/codex-account`, `bundled Codex account service is unavailable` | `agent.json` missing or has no `codexBin`; `SetCodexCLIPath` is never called |
| probe fails at `stage=session_new` with `Authentication required` | Runtime is healthy; Codex is not logged in |
| codex exits with `failed to initialize sqlite state runtime` | Process inherited the desktop app's `%USERPROFILE%\.codex`; set `CODEX_HOME` |


## 2026-10-30：本机原生 Codex

选择 Codex 后运行本机 app-server；OpenCode / DeepSeek 保持 ACP。
运行来源集中在 service/settings/codex_runtime.go；通信共用 platform/codexapp；
service/codex 负责 Agent 事件、审批与线程续接，app/wire.go 负责组合。没有新增 TypeScript Agent 服务。
旧清单不参与 Codex 原生执行，旧目录、账号、渠道和密钥保留。历史章节中固定版本及必须登录项目账号的要求不再适用于本机模式。

### 运行来源与配置

- GET/PUT /api/v1/settings/codex-runtime 管理 mode=local|managed、可选 executable / home。
- 默认 local；程序顺序为显式路径 → CODEX_APP_RUNTIME_CLI_PATH → PATH 的 codex。指定路径无效即报错，不回退内置旧版。
- 目录顺序为显式 home → CODEX_HOME → 用户 .codex。模型、profile、提供方、认证由 Codex 原生加载；不要求 auth.json。
- 环境凭据继承后端进程；外部终端/系统环境改变后需要重启后端。配置与认证文件变化下一轮读取。
- 过滤宿主桌面会话的线程、工具管道及会话私有覆盖变量。本系统新建会话，不接管当前桌面聊天。
- managed 复用旧独立目录/渠道准备逻辑，但也走原生执行器。明确保存该模式后才挂载高级登录/中转界面。
- Windows 支持带空格的 exe/cmd/bat/ps1 路径及隐藏窗口；共享 childprocess 私有 Job Object 只清理自己的子进程树。

### 会话与用户数据

每轮启动独立 app-server，并读取当前工作目录的有效配置。程序/home、配置/认证、工作目录、项目指令、会话覆盖决定兼容性；指纹只在服务端保存，不包含可逆凭据输出。
有效配置先解码并按键序规范化 JSON，再计算指纹；原生 map 的输出顺序随进程变化，直接哈希原始 JSON 会误建线程，已有专项及真实两轮续接回归。
兼容时 thread/resume；配置或会话覆盖改变时，以已有历史回顾创建新线程。恢复“跟随本机”也重建，避免继承原生旧线程里的覆盖。
仅明确的“线程不存在”错误允许回顾重建；认证、权限、连接错误不会重发已执行任务。中断调用 turn/interrupt。

新增 CodexThreadID / CodexFingerprint，不复用 ACP 字段。SetCodexSessionState 在 turn/start 前提交绑定，失败就不提交任务。
普通会话索引 upsert 不更新原生绑定，避免聊天索引的旧快照覆盖它；真实重启回归发现并修复了这一问题。
项目 MCP、工作目录及 developer instructions 使用会话参数；审批按 request/session 隔离，复用现有 SSE 和权限界面。
只解析对应方法的事件结构，MCP 启动通知里的字符串 error 不能当作 turn error 对象。空最终答复明确失败，不伪造完成。

用户数据八项核对：

1. 仅增加会话绑定字段，WorkflowNode/候选结构不变。
2. 失败不清空历史或画布。
3. 没有画布迁移或按白名单重建节点。
4. 节点 RawMessage 不变。
5. 不涉及 React Flow / graphRef 双状态。
6. 线程先落盘再执行，结果走现有历史持久化链路。
7. 没有移动或删除素材、候选、结果、旧 Codex 目录。
8. 新失败路径明确返回脱敏原因，不自动重发任务。

### 页面与诊断

“已选择”和连接状态分开；程序路径、版本、home、当前模型可见。高级设置收纳独立登录/中转。
每分钟及重新聚焦时重检，重检中/后端失败时显示未知；刷新不覆盖未保存的路径输入。
自检只验证程序、配置、协议，明确“模型调用未验证”。保留本机自定义模型，不以项目渠道 /models 为前提。
错误区分程序发现、启动、协议、配置、认证及模型调用；脱敏保留 HTTP 状态，移除凭据和 URL。
文本生成与聊天使用同一来源，local-default 选择值不会发送为模型名。

### 验证及限制（2026-10-30）

- 本机自定义 Responses 配置且无 auth.json：桌面运行时 0.166.0-alpha.5.1 / gpt-6-astra 真实最小对话、同线程续接、读取临时文件通过。
- 临时项目：真实 get_project_config MCP 和文档读取通过，结果落入应用聊天；服务重启后原生绑定及全部消息恢复。
- 8090/5273 浏览器检查：PATH 程序 D:\nodejs\codex.cmd / 0.166.0，390px 无水平溢出，高级设置默认折叠；断连后状态未知，旧成功消失，无脚本异常。浏览器仅在测试标签页预览 Codex 选择，未修改实际服务选择。
- 前端 44 项相关测试、lint/format/typecheck/build 通过；原生 transport/runner/文本工具/仓储/接口专项测试通过。
- 官方登录只覆盖模拟测试，未做真实官方账号请求。

显式开启以下测试会产生模型用量，普通测试默认跳过：

~~~powershell
$env:MEDIAGO_CODEX_LIVE_TEST = '1'
go test ./services/server/internal/service/codex -run TestNativeLive -count=1 -v
go test ./services/server/internal/app -run TestNativeLiveProject -count=1 -v
~~~

全库门禁有独立阻塞：task check 的 fmt/vet 通过，lint 仍报 workflow/automation/media/dsh 等既有规则错误；全量 Go 测试有提示词、生成文档上下文、模型发现分类的既有失败；task test/race 缺少 CGO/gcc。未重写这些业务逻辑。
另外仅补充了当前模型发现代码缺少的 regexp import，以恢复编译。

已有 8090 服务运行较早构建且选择 DeepSeek，本次没有接管或停止它。加载最新后端需按仓库约定重启：

~~~powershell
go run ./services/server/cmd/mediago-server --config services/server/configs/server.yaml
~~~

前端访问 http://localhost:5273，在模型接入选择 Codex 并重新检测。

### 2026-11-01 项目 MCP 回环连接

本机 Codex 的 HTTP MCP 初始化曾被代理返回 502，模型因此看不到项目工具。Codex 子进程保留已有 `NO_PROXY` 排除项并加入回环地址，让项目桥接直接连接本机服务。修正真实集成测试，以实际 `get_project_config` 工具事件判断调用成功，避免用户提示词中的工具名造成误报。隔离项目实测通过，8090 重启后在项目内只读调用 `load_skill(screenplay-writer)` 成功，返回来源 `drama-plus`。

空项目文档发现使用核心文档规则中的跨平台文件枚举指引，空目录正常完成，文件系统错误仍需报告。2026-11-01 在空项目真实会话验证 PowerShell 文件枚举完成并加载编剧技能。模型仍可自主选择工具，实际命令由模型决定。
