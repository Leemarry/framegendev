# DeepSeek Harness 作为 ACP agent 后端接入

## 2026-11-01：模型控件恢复与开发适配器执行上下文

旧“服务端能读 profile”自检不能证明子适配器也可用。实际复现：仓库 `bin/dsh-acp` 启动后，向用户 Temp 写供应商 overlay 报 Access denied；相同字节在用户应用运行目录启动则返回 3 家供应商、4 个模型和推理等级。`resolveCatalog` 不再吞掉 DumpConfig 失败，NewSession 失败不留下空配置会话。开发环境将已构建适配器按内容哈希放在 `os.UserCacheDir()/MediaGoDrama/runtime/dsh`；正式包仍从 manifest 定位，不需要 Go。部分 Windows 运行环境对临时文件重命名为 EXE 返回跨磁盘错误，因此复制到最终路径并校验哈希，进程内锁避免并发加载半成品。

健康检查执行适配器 `--diagnose`，使检查与真实模型目录处于相同权限上下文。新建对话读取当前配置；提示词优化每轮构建新的 Harness runner，不长期缓存旧供应商配置。安装目录选择、动态文本目录与聊天切换缓存规则见 [CodeBuddy / 本地 Agent 接入](codebuddy-acp-backend.md)。

## 打包应用的依赖发现

桌面包会把本项目的 `dsh-acp` 适配器放在 `resources/agents/dsh/`，用户不需要另外编译。常规和跨平台构建都包含适配器；开发环境在仓库根目录执行 `task build:dsh-agent` 后，`go run` 启动的服务会发现 `bin/dsh-acp/`。自检同时检查 Harness 与应用适配器，缺少任何一项都不能报告可用。

DeepSeek Harness 本体由用户从 [官方网站](https://www.deepseek.com/harness/) 安装并在 Models 页配置模型；不必保持桌面窗口打开。每次检测/新运行按指定路径、PATH、Windows 标准安装目录查找 `dsh.cmd`，所以安装后可以重新检测，不把启动时路径永久缓存。设置页可选择非标准路径，保存到本机应用设置；留空恢复自动检测。`dsh.path` 仍可提供初始值。自检读取 profile、模型及凭据可用状态，不发送模型请求，也不向前端输出密钥。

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
- dump 只取一次并缓存（`sync.Once`），profile 改了要等下一个进程（新会话或新探针）。2026-10-31
  起 provider 清单不再依赖 headless 那份，改为每次进程启动时读 DSH 应用的配置，见
  「供应商跟随 DSH 应用」一节。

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

## provider 回退：一个 key 失效不再拖垮整个后端（2026-10-30）

上面那套"注入缺的 key"只解决了**取不到**的问题，没解决**这条 route 已经不该用**的问题。
两个 profile 是独立目录，各自硬编码 provider，DSH 自己也不做 failover：

| profile | 配置目录 | 谁改它 |
| --- | --- | --- |
| desktop | `~/.dsh/profiles/desktop/cordis.patch.yml` | DSH 应用「Models」页面 |
| **headless** | `~/.dsh/profiles/headless/cordis.patch.yml` | 只在需要时手工改，产品实际跑这份 |

实测事故形态：用户在桌面端删掉 `sub2api`、换成 `token6688`，headless 那份仍写着
`provider: sub2api` / `apiKeyEnv: SUB2API_API_KEY`。凭据库里对应 key 已不存在，于是

- 设置页自检报 `不可用：凭据 未通过`（detail `SUB2API_API_KEY：缺失`）；
- 发消息直接 `MISSING_CREDENTIAL`，整轮失败。

`llm-retry` 只重试**同一个** route，不会换 route；适配器此前也只会注入 key、从不换 route，
所以"自动换下一个"在任何一层都不存在。

### 做法

新增 `internal/service/dshacp/providers.go`，把 provider 拼装从"扫 apiKeyEnv 名字"升级为
"解析 provider 清单"，并在 `--dump-config` 之上做一次**有 credential 意识的 route 选择**：

1. `ParseProviders` 解析 `providers:` 下每个 route 的 `apiKeyEnv` / `displayName` /
   **该 route 自己的 `models:` 清单**；`ParseCatalog` 在它之上补 `agent-default-model` 的默认
   provider/model。
2. `SelectProvider` 先看默认 route：凭据能解析就用它，行为与改动前完全一致，
   **不会给已经正常的配置平白加 overlay**。默认 route 不可用时，取第一个凭据可用的 route。
3. 选定 route 的模型清单成为模型下拉的唯一来源；默认模型落到**该 route 自己的第一个模型**。
4. `agent.routeFor` 只在"这次 turn 需要的 route+model 与 profile 默认不同"时才写
   `--patch`（provider + model 必须同时给，见下文踩坑 6）；默认配置下一个字节的 overlay 都不写。
5. 自检 `checkCredentials` 改成 route 级：**任一 route 可用即通过**，detail 写明
   `使用 token6688（TOKEN6688_API_KEY：DSH 凭据库）；跳过 sub2api`；只有全部 route 都缺凭据
   才报 error，并在 detail 里逐条列 `sub2api：SUB2API_API_KEY 缺失`。

凭据判定收敛到一处 `credentialResolver`，自检与真实运行共用同一份规则，
避免"自检说可用、跑起来失败"这类两套口径。

### 必须一起改 profile

回退是**适配器**的能力，但候选 route 必须真的在 headless profile 里声明过。本轮已把桌面端的
`token6688` / `kkrich` 同步进 `~/.dsh/profiles/headless/cordis.patch.yml`，默认改成可用的
`token6688`，`sub2api` 保留为最后兜底。该文件在仓库外，**换机器/重装 DSH 后要重做这一步**，
否则 headless 又只剩一条死 route。

> 2026-10-31 起手工同步不再是常态：应用里的 provider 清单会被直接覆盖到 headless 上（见
> 「供应商跟随 DSH 应用」），headless 只保留一份同样内容的兜底。本节记录的是当时的做法与坑。

### 实测证据（2026-10-30，本机真实 DSH）

- 自检（改 profile 后）：`state=ok`，`凭据：使用 token6688（TOKEN6688_API_KEY：DSH 凭据库）；跳过 sub2api`，
  `模型：当前 deepseek-v4.1-flash，共 2 个可选（provider token6688）`。
- 回退 e2e `TestEndToEndRoutesAroundDeadProviderWithRealDSH`：构造"默认 sub2api 无 key、
  token6688 有 key"的 profile，真实 ACP turn 通过（6.89s，`end_turn`，回复「收到」），
  适配器日志 `credentials taken from DSH credential store: DEEPSEEK_API_KEY, TOKEN6688_API_KEY`。
  未修时同一路径报 `MISSING_CREDENTIAL`。
- 单元测试：`ParseProviders` 的 route/models 归属与块边界、`SelectProvider` 三态
  （默认可用 / 回退 / 全不可用）、`providerForModel` 反查 route、`routeFor` 的"默认不动 vs
  回退必写 overlay"、自检回退与全缺两态，共 16 条，随包全绿。

### 新踩的三个坑

1. **模型名是 route 私有的，不能跨 route 复用**。实测 `deepseek-official` 只认
   `deepseek-flash` / `deepseek-v4-pro`，给它 `deepseek-v4.1-flash` 直接
   `INVALID_REQUEST`（400）。所以模型清单、默认模型都必须跟着**选中的 route** 走，
   `Selection.Models` 不做全局并集。
2. **`--patch` 只给 `provider` 不给 `model` 会被校验拒绝**（`ValidationError: invalid config`）。
   provider 一换，model 必须同批给出，且得是该 route 声明过的 id。
3. **headless 的 dump 里 provider 数量决定一切**。改 profile 前实测只有 `sub2api` 一条，
   也就是说"自动换下一个"当时**没有候选**——候选必须先在 profile 里声明出来。

## 聊天框模型菜单：按厂商分组（2026-10-30）

上面那节解决的是"turn 别死"，这一节解决"用户能不能看见并换掉它"。用户原话：要像别的产品那样
"厂商 → 该厂商模型"两级选，避免"不知道现在默认是哪一家"，某家坏了能立刻切。

### 前端本来就是两级，问题在后端没给厂商

`apps/workspace/.../AgentRuntimeConfigControls.tsx` 早就是两栏（`提供商` / `模型`），
分栏依据是**选项值的 `provider/model` 形状**：`splitAgentProviderModel` 按第一个 `/` 拆，
`agentRuntimeModelCategories` 按拆出的厂商聚合，拆不出来就全落进「默认提供方」一栏。
`acp_runtime_config.go` 转换时也会把 ACP 的 grouped 选项**拍平**，所以分组信息只能靠这个命名约定带下来。

而 `dshacp` 之前只发当前 route 的裸模型名，于是：厂商列只有一栏、看不出配了几家、也切不走。

### 做法

- `providers.go` 新增 `Catalog.Choices()`：按 profile 顺序列出**每个** provider，各带自己的
  models 和 `Available`（凭据是否解析得到）；`Catalog.ChoiceForPickerValue()` 把
  `route/model` 解析回那一家——**从值里读 route，不从模型名猜**，因为同一个 id 可能被多家声明。
- `agent.go` 发出 ACP 的 `Grouped` 选项：一个 provider 一组，值统一是 `route/model`。
  凭据缺失的组**照样列出**，其 option 带 `description: 不可用：缺少凭据`；前端据此显示「不可用」角标并禁用。
- 选中即切 route：`routeFor` 认得 `route/model`，走哪家由用户点的那个值决定，不再拿模型名反查。
- 关掉的触发器显示 `厂商 · 模型`（`triggerLabel`），一眼能看出当前是哪家。

### 推理等级（同一批补上）

用户说"四个等级"——那指的是推理强度。查下来 headless profile **原本完全没有**
`reasoningEfforts`，桌面端有而 headless 没有，所以后端从来没发过这个控件。已补齐：

- profile 的每个 model 下带 `reasoningEfforts`（token6688 五级 `off/low/medium/high/max`，
  kkrich 另有 `xhigh`），`agent-default-model` 带 `reasoningEffort: high`。
- `ParseProviders` 按缩进把 `reasoningEfforts` 归属到**声明它的那个 model**（等级是 per-model 的）。
- `effortConfigOption` 发 `thought_level` 类目控件；当前值取会话选择，否则取 profile 默认，
  再否则取第一个声明的等级——**不会**把 `high` 显示成 `off`。
- 选择随 `RunRequest.Reasoning` 进 `agent-default-model` 的 patch（`reasoningEffort:` 键）。
  换模型会清掉旧等级，因为等级是绑定模型的。

### 实测（2026-10-30，真实 headless profile）

```
current = token6688/deepseek-v4.1-flash
provider token6688    token6688          [token6688/deepseek-v4-pro-0813  token6688/deepseek-v4.1-flash]
provider kkrich       kkrich             [kkrich/deepseek-v4.1-flash]
provider sub2api      Sub2API DeepSeek   [sub2api/deepseek-v4-flash [不可用：缺少凭据] …]
reasoning current = high  levels = [off=Off low=Low medium=Medium high=High max=Max]
```

- 回退 e2e `TestEndToEndRoutesAroundDeadProviderWithRealDSH` 通过（默认 route 无 key 时仍完成 turn）。
- 推理 e2e `TestEndToEndReasoningOverrideWithRealDSH` 通过（5.13s，`reasoningEffort: max` 的 overlay 被 DSH 接受）。
- 单测：分组归属、`不可用` 标记、`route/model` 往返、跨厂商切换、等级 per-model、拒绝模型未声明的等级。

### 这一节新增的两个坑

4. **`--profile` 只接受 profile 名，不接受路径**。传路径报
   `dsh: invalid profile name "C:\\...\\probe"`。写 e2e 时把 `DSH_PROFILE_REASONING` 设成路径踩过。
5. **`CLIRunner.environ()` 会剥掉所有 `DSH_*` 变量**（含 `DSH_HOME`），防止子进程被父会话带偏。
   所以测试里必须用 `Home` 字段显式传 home，只设环境变量是无效的——症状是 shell 里跑得通、测试里 dump 失败。

## 供应商跟随 DSH 应用（2026-10-31）

用户反馈：在 DSH 应用「Models」页删掉已经死掉的中转、换上新的之后，项目里点「重新检测」还是
旧的供应商和模型，Agent 用不上新配的那家。

根因不是缓存，而是**两份配置**：应用写 `profiles/desktop/cordis.patch.yml`，项目跑
`profiles/headless`，各有一份 provider 清单。上一节「必须一起改 profile」靠手工同步，同步一次
就漂一次；自检读的是 headless，于是还会报「可用」，与实际能用的中转完全脱节。

### 做法

- 新增 `internal/service/dshacp/desktop_providers.go`：直接读应用那份 patch 的
  `llm-pi-ai.providers` 与 `agent-default-model`，**原样**（保留 `!!js`、注释、相对缩进）
  渲染成 `--patch` 覆盖层。
- `CLIRunner.providerOverlay()` 在进程内缓存一次；`--dump-config` 与每一次 turn 都带上这个
  覆盖层，所以目录、凭据名、模型、默认 route 全部来自应用那一份，provider 不再有第二处事实源。
- 覆盖层对 `providers:` 是**替换**而不是深合并（实测 `dsh --patch` 如此），因此 headless 里
  写什么都不会和它混在一起；没装应用或应用里没配 provider 时退回 headless 自带清单。
- 默认模型只在该 route 确实被这份覆盖层声明时才写入，否则丢弃——DSH 校验 provider/model
  成对，写错会让整棵树启动失败。
- 自检的「配置」项写明来源：`profile 已加载（供应商跟随 DSH 应用：kkrich、lk888）`；没跟随时
  写明用 profile 自带清单。
- 设置页「重新检测」同时失效 `runtime-config` 缓存，聊天框的「提供商/模型」立即按最新配置重拉；
  切换 Agent 后端后也重拉（不同后端的模型清单本来就不同）。

### 生效范围

`dsh-acp` 进程内缓存目录与覆盖层，所以：

- 「重新检测」和聊天框模型菜单（各自是新探针进程）**立即**反映应用里的最新配置；
- 已经开着的聊天会话沿用该会话进程启动时那份，**新建会话**即生效，不需要重启整个后端。

### 验证（2026-10-31）

- 真实 headless + 应用 patch：`go test -run TestModelPickerShapeAgainstInstalledHarness` 输出
  `provider kkrich / lk888`，默认 `lk888/deepseek-v4.1-flash`、`reasoning current = max`。
- 隔离 `DSH_HOME`（headless 保留 kkrich/lk888，desktop 只放 `probe888`）再跑同一用例，分组
  只剩 `probe888`，证明清单确实取自应用那份，而不是 headless 副本。
- 单测 9 条：入口定位、`!!js` 原样保留、默认 provider 未声明时丢弃、缩进归一、BOM、缺文件回落、
  空覆盖层不落 temp 文件。
- 前端：`AgentBackendSection.test.tsx` 8 条（新增「重新检测同时刷新 runtime-config」「切换后端
  也刷新」）、`Settings.test.tsx` 35 条；oxlint / oxfmt / `pnpm build` 通过。

## 自检（设置页可见，不花 token）

`GET /api/v1/agent/backends/:id/health` 返回四项检查：

| 检查 | 通过条件 |
| --- | --- |
| 启动器 | `dsh.path` 指向的文件存在，或在 PATH 里能找到 dsh |
| 配置 | `dsh --profile <p> --patch <应用 providers> --dump-config` 能跑通；detail 写明供应商是跟随 DSH 应用还是用 profile 自带清单 |
| 凭据 | **任一** route 的 `apiKeyEnv` 能从环境变量或 DSH 凭据库解析到（detail 写明用哪条、跳过哪条） |
| 模型 | 能解析出选中 route 的当前模型和可选清单 |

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
