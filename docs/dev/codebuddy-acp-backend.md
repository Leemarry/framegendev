# WorkBuddy / CodeBuddy Code 作为 ACP agent 后端接入

## Windows 安装器与原生目录选择验证（2026-11-01）

本节更新下文“NSIS 构建未通过”的历史结论，尚不代表另一台电脑的安装运行验收。

- 修正全局会话提示后已重新构建测试安装包：`.cache/local-agent-desktop-package-updated/mediago-drama-0.1.0-beta.0-win-x64.exe`，SHA-256 `6A5E7E6F39082E9484AA37CC578987D8EC66E0A94B52FE63376215AFF9932B97`；归档检查通过，包内后端与新编译二进制一致。下文原安装包为先前验证产物。
- 隔离桌面运行实测：用户关闭占用 48273 端口的官方程序后，将 `win-unpacked` 复制到用户缓存的独立目录，并设置独立 `APPDATA` 启动；服务端日志确认工作区位于该测试目录。设置页自动发现官方 CodeBuddy CLI，切换后聊天显示其模型和推理选项，真实回复测试标记；再切换 DeepSeek Harness，桌面自检四项通过、模型控件刷新，真实回复 `DESKTOP DSH OK`。测试应用已关闭，端口已释放。验证过程中发现全局会话的无项目 MCP 提示错误地写死 Codex，已在 ACP 公共提示处改为说明项目工具不可用。此验证运行的是解包桌面应用，未执行 NSIS 安装或在其他电脑验收。
- 后续隔离实测：以安装包的 `resources/agents` 为 Agent 目录，清除 CodeBuddy 显式路径，从 PATH 自动发现独立 CLI，在临时项目完成真实 MCP 调用、一次授权及第二轮会话加载/技能调用；`TestCodeBuddyLiveProjectMCP` 通过，日志 `.cache/local-agent-packaged-discovery-live.log`。将包内 DSH 适配器和 manifest 复制到用户缓存中的独立目录后运行 `--diagnose`，启动器、配置、凭据、模型均为 `ok`。这些测试没有安装或启动完整桌面应用，不证明其他机器已验收。
- 最新前端（Electron 构建模式）、主进程、服务端及 DSH 适配器已重新构建。NSIS 构建退出 0，产物为 `.cache/local-agent-desktop-package/mediago-drama-0.1.0-beta.0-win-x64.exe`（422,598,180 字节，未签名），SHA-256 为 `BAD3955305FC852D0E668E540CB715D2390D1E4DDF5DC8DDDE370CD6F5A0913E`。归档完整性检查退出 0，安装资源内后端与 DSH 适配器的哈希和本轮编译输出一致。未覆盖或运行用户现有官方应用。
- 旧 `!tempfile` 失败来自仓库缓存内 NSIS 工具的 Windows Low Mandatory Level 上下文。将相同版本工具复制到 `%LOCALAPPDATA%/MediaGoDramaDev/build-tools/nsis-3.0.4.1`，通过 electron-builder 支持的 `ELECTRON_BUILDER_NSIS_DIR` 指定，最小 `!tempfile` 探针和完整安装器构建均通过。这是本机构建环境处理，不写入产品配置、不修改用户目录 ACL。构建日志：`.cache/local-agent-desktop-package.log`。
- 本机 API 实际打开 Windows 文件夹窗口，通过窗口中的路径输入框选择 npm 安装目录并确认，返回其真实目录（会解析目录联接）。选择不保存，复查原手动路径仍为空。之前的跨进程窗口消息探针使用了不适用于跨进程的 `WM_USER` 字符串地址，导致探针打开的窗口崩溃；改用标准输入框 `WM_SETTEXT` 与确认操作后通过，不把自动化探针错误当产品缺陷。
- 桌面进程/IPC 专项 27 项通过。全量 race 已结束，仍有 app 超分 worker 的 nil repository、临时目录影响的 ACP/剪映/运行目录断言，以及 settings 的 Windows SID/checkptr 失败；没有据此宣称全仓门禁通过。其他物理电脑和安装后的完整桌面运行仍待验证。

## 动态目录、切换与安装目录选择修正（2026-11-01 后续）

以下记录更新前文同日验证结论；旧记录保留作为过程证据。

- 文本执行器统一注册到 `textcompletion.Service`。`GET /generation/text-agents` 仅返回本机已安装、配置与协议探测通过的 Agent，模型来自运行时；安装后重新检测或重新打开优化模型菜单即可发现。CodeBuddy 通过 ACP 执行隔离文本任务，DSH 使用本机 Harness；选择带供应商的 DSH 模型会传递对应 provider，不能把 `provider/model` 整串当模型名。Codex、DSH、CodeBuddy 可共存，优化选择不会改变聊天后端。
- 聊天配置按项目和 backendId 缓存，响应也带 backendId；切换使用当前 SWR provider 的 mutate。旧实现错误使用模块全局 mutate，无法刷新应用自定义缓存。错误返回不再继续展示上次的模型；没有协议选项时显示检测/设置入口。
- 标准 npm 安装 `@tencent-ai/codebuddy-code@2.179.1` 后，本机 PATH 自动检测成功，实际界面点击恢复自动检测后路径保持为空且 CLI 可用，聊天显示 Hy4 preview 与 16 个模型。旧测试目录只是手动覆盖，不作为通用默认安装路径。未独立核对 WorkBuddy 与 CLI 的积分账本。
- 设置页新增“选择安装目录”。Electron 复用已有目录选择桥；浏览器本机开发入口通过受本机地址限制的 API 打开系统目录选择窗。选择本身不保存，保存时只检查已知安装布局并持久化真实入口；错误目录保留原配置，不递归扫描磁盘。WorkBuddy 桌面精简包不被当成独立 CLI。恢复自动检测若找不到程序，保留已有手动路径并说明原因。
- DSH 模型控件消失的根因及修复见 [DSH 接入文档](dsh-agent-backend.md)。浏览器已确认供应商/推理控件恢复，以及切换到 CodeBuddy 后模型菜单真实改变。

验证：本轮相关 Go 专项、前端 48 项最终专项通过，较广生成相关测试曾为 1348/1353；新增目录数据源后暴露的旧 mock 与测试清理问题已修正并重跑相关 58 项通过。CodeBuddy 已通过隔离应用的实际目录→明确选模型→文本回复测试。前端 lint（1 条其他模块 warning）、format、build 和 Go build 通过。完整 Go check 在既有 workflow/media/settings 等 lint 问题处失败；启用原生 GCC 并把工具临时目录放到可写缓存后，race 可运行，但全量 app 测试暴露 `upscale.ResumeUnfinished` 的 nil repository panic，不能宣称全量门禁通过。未在其他物理电脑安装验收；旧 NSIS 构建失败不代表此次已完成安装包验收。

用户数据检查：①未改画布持久化字段；②未加空数据重置；③未改迁移；④未改 RawMessage；⑤未改画布内存双状态；⑥未改成果保存；⑦未动项目/素材目录；⑧路径、配置加载和切换失败均显式反馈，失败不覆盖旧配置。新增 backendId 仅属运行配置响应，目录选择复用已有本机路径设置，不修改用户资产。

## 面向打包应用的运行规则（2026-11-01）

最新验证（本轮收尾）：前端 20 项专项测试、前端 build/lint、Go agent/dshacp/handlers/app 测试、Go build 和相关 vet 通过；CLI 显式路径且无运行包目录的真实两轮项目 MCP/会话续接通过，DSH 已安装程序的真实自检通过。Swagger 已重新生成并通过路由覆盖检查。Windows `electron-builder --dir` 构建成功，产物 `apps/workspace/release/win-unpacked/` 含 `resources/agents/dsh/agent.json` 与适配器；为避开下载故障使用了本地已安装的同版本 Electron。未在其他物理电脑安装验收，也未宣称 NSIS 安装器测试通过。

8090 开发服务已按仓库配置通过 `go run` 更新；当前 CLI 路径通过新 API 保存于本机设置，仓库配置无用户名/盘符。CodeBuddy 2.179.1 和 DSH（含应用适配器）自检均通过；项目仍为 10 个。更新前核对全局与各项目均无运行中的 Agent，会标记 running 的 4 条生成记录最后活动均为 10 月 30 日，原样保留。1440px/390px 浏览器验证路径显示、安装入口和卡片布局，390px 无横溢出、无浏览器运行异常。

质量门禁限制：全量 `task check`/`task test` 被当前环境未启用 CGO 的 race 要求阻塞；全量前端 format 仍包含其他模块的既有格式问题。本次相关文件格式与 diff 检查通过，不能据此声称全仓所有门禁已绿。用户数据 8 条检查：没有修改持久化画布字段、加载/迁移、服务端 RawMessage、前端画布双状态、结果保存或资产路径；仅新增本机程序路径设置键，写盘失败显式报错且不更新内存值。

桌面安装包不把某台开发机的绝对路径写进配置。检测和启动共用解析器，按以下顺序发现官方 CLI：

1. 设置页持久化的程序路径（没有保存设置时读取 `agent.codebuddy_path` / `MEDIAGO_CODEBUDDY_PATH`）；
2. 应用运行包中的 `codebuddy/agent.json` 或 npm 包；
3. `PATH` 中的 `codebuddy` / `codebuddy.cmd` / `cbc`；
4. Windows 原生安装目录 `%LOCALAPPDATA%/codebuddy/bin`、用户 `~/.local/bin`、`%APPDATA%/npm`。

运行包里没有 CodeBuddy 不会遮蔽用户另装的 CLI；指定路径失效或 manifest 损坏会报错，不悄悄切换安装。**WorkBuddy 桌面内置 lite 包不等于独立 CLI，不参与自动发现。**通过 npm 安装需要 Node.js 18.20+，原生版无需 Node.js。Windows npm 包装器解析为官方脚本入口，通过 Node 启动，避免把 `.cmd` 当可执行文件或 JS。首次在官方 CLI 登录后，无需打开 WorkBuddy 桌面窗口；应用不复制私有凭据，也不承诺桌面与 CLI 会员额度相同。

设置页提供官方安装指引、检测来源与实际路径、重新检测、手动输入路径和桌面文件选择器；空路径恢复自动检测。路径只保存在本机应用设置中，写入失败保留原值，新运行使用保存后的路径。此改动不改变项目/画布/素材结构或目录。

DeepSeek Harness 的检测、打包和凭据说明见 [DSH 接入](dsh-agent-backend.md#打包应用的依赖发现)。OpenCode 保留：它仍负责本平台配置的 API 供应商和模型；并非无用途卡片。没有安装它时，应按其官方指引安装，不伪装可用。

官方依据：[ACP](https://www.codebuddy.cn/docs/cli/acp)、[CLI 安装](https://www.codebuddy.cn/docs/cli/installation)、[身份与登录](https://www.codebuddy.cn/docs/cli/iam)。2026-11-01 重新读取安装文档确认 Windows 原生路径与无需 Node.js 的说明。

以下保留接入调查的历史记录；桌面 lite、旧自检行为和早期未登录结论以本节及最新验证为准。

> 2026-11-01 最新验证：用户同意改用官方 CodeBuddy CLI + ACP。桌面与 CLI 的账户 uid、uin 一致；CLI 实际调用显示积分消耗，但未独立核对两个产品的余额扣减是否同池。官方 2.179.1 已安装于当前 `agent.bin_dir/codebuddy`，后端注册 `codebuddy` 并经 Node 运行官方 `--acp`。隔离项目实测单次授权后 `get_project_config` 成功、回复持久化，第二轮重新加载同一 ACP 会话成功。`CODEBUDDY_DEFER_TOOL_LOADING=0` 避免 CLI 延迟工具嵌套时“一次允许”被错误拒绝，可能增加输入 token；该设置不扩大权限。自检只验证 CLI 版本，不证明登录。桌面 WorkBuddy 内部 sidecar 曾验证可启动独立进程并真实回复，但非公开接口且未用于产品。正式服务是否已加载新代码以运行实例为准。

> 早期验证记录：设置页 CodeBuddy 卡片展示和切换的组件回归通过，当时全量前端 format/build、Go lint/race 存在阻塞。最新 build 与门禁结论以上方收尾记录为准。

> 运行层从 Agent 注册表一次读取后端 ID 和 argv，再按 ID 准备进程配置；不再凭路径中的目录名猜测 CodeBuddy，以免误配其他自定义 Agent。不同后端选择使用各自的会话指纹；并发切换与两轮真实项目 MCP 已回归。

> 2026-11-01：本机 8090 服务已加载包含该接入的代码，`GET /api/v1/agent/backends` 返回并选中 `codebuddy`，自检返回 CLI 2.179.1；隔离浏览器看到选中卡片，正式服务独立全局会话 `session-86e041ad72de99e4` 实际回复 `CODEBUDDY_CONNECTION_OK`，会话保留在历史中。隔离项目中验证项目 MCP、单次授权、第二轮加载 `screenplay-writer` 和会话续接。

安装到其他运行环境时，需要 Node.js 和 npm；将官方包安装至配置的 `agent.bin_dir/codebuddy`：`npm install --prefix "<agent.bin_dir>/codebuddy" --no-save @tencent-ai/codebuddy-code@2.179.1`。使用该目录下的 `node_modules/@tencent-ai/codebuddy-code/bin/codebuddy` 启动 CLI 完成登录，然后在设置中的 Agent 后端选择 CodeBuddy CLI。存在有效 `agent.json` 时优先使用其启动路径；该路径的自检会实际执行版本检查，不证明协议或登录。CLI 使用自己的登录状态，不自动读取 WorkBuddy 桌面登录；自检不发送模型请求。

> 2026-11-01 补充：下文有关 `--acp` 静默退出的结论已被新的启动参数验证修正。WorkBuddy 2.165.0 的 lite 包使用 `--serve --acp --acp-transport stdio --port 0` 可完成 ACP `initialize` 和 `session/new`，但独立进程的 `session/prompt` 返回 `refusal`，错误明确为 `Authentication required`，尚无模型回复。桌面登录态在这个独立进程中不可用；不能仅凭此次测试断言桌面登录复用在所有架构下不可能。桌面 sidecar 的宿主启动路径涉及凭据保护上下文，尚未确认可供外部应用使用的受支持接口。HTTP 桌面会话曾回流当前聊天，尚不能认定是死锁或可安全用于独立会话。产品尚未增加 WorkBuddy 后端或完成端到端接入。启动横幅包含 HTTP 服务口令，接入时必须避免泄露并处理 stdout 的非协议内容。

> 2026-11-01 联网补充：腾讯 [ACP 文档](https://www.codebuddy.cn/docs/cli/acp) 规定官方 CodeBuddy CLI 使用 `codebuddy --acp`；[安装文档](https://www.codebuddy.cn/docs/cli/installation) 明确与 WorkBuddy 共用引擎，并建议隔离配置以避免冲突。[身份文档](https://www.codebuddy.cn/docs/cli/iam) 提供 CLI 登录、API Key 等方式，未承诺自动复用 WorkBuddy 桌面登录或会员权益。官方 npm 包 `@tencent-ai/codebuddy-code@2.179.1` 已隔离安装在 `.cache/codebuddy-official`；本机用 `--acp` 实测 `initialize` 成功，使用独立 CLI 进行一次最小文本请求仍返回 `Authentication required`。该结论不代表 WorkBuddy 账号不能用于 CLI，登录状态与权益仍需实测。第三方 [dsh-plugin-workbuddy-lite](https://github.com/zhouxf08/dsh-plugin-workbuddy-lite) 提供单独的 WorkBuddy 浏览器登录，但自述依赖非公开接口，不是桌面登录直接接入的官方证明。

本文记录「把桌面端自带的 CodeBuddy Code CLI 接成产品第四个 agent 后端」的可行性实测。
结论先说：**协议层是现成的（原生 `--acp`，不需要像 DSH 那样写适配器），但截至 2026-11-01
尚未跑通端到端**，卡在两处：CLI 未登录、以及 lite 变体下 `--acp` 静默退出。
功能进度只记在 [差距表](../parity/GAP.md)，本文只讲实现与证据。

## 背景

产品 agent 通道是 ACP（JSON-RPC over stdio），后端起进程的方式就是「命令 + argv」：

- `internal/service/agent/agent_backends.go` 的 `builtinAgentBackends()` 列内置后端；
- `AgentBackendService.ActiveArgv()` 优先读 `<agents.bin_dir>/<id>/agent.json` manifest，
  读不到才退化成 `strings.Fields(command)`；
- 前端设置页卡片完全来自 `GET /api/v1/agent/backends`，加后端不用改前端。

当前 CodeBuddy 使用原生 ACP，DSH 通过 `dsh-acp` 适配；Codex 已改为原生 app-server（见 [Codex 运行层](backend/codex-runtime.md)）。
用户诉求是「把自己的 WorkBuddy 接进去」，于是先确认它属于哪一类。

## 实测事实（2026-11-01，本机）

```text
D:\Program Files\WorkBuddy\resources\app.asar.unpacked\cli\bin\codebuddy
包名 @genie/agent-cli   版本 2.165.0
别名 codebuddy-code / cbc / cbc-prewarm / codebuddy-lowmem
```

`--help` 里与接入直接相关的参数：

| 参数 | 作用 |
| --- | --- |
| `--acp` | 以 ACP agent 身份启动，stdio 上走 `ndJsonStream` |
| `--acp-transport <t>` | `stdio`（默认）/ `streamable-http` |
| `--serve` | 起 HTTP 服务（Web UI + REST + ACP over HTTP SSE） |
| `--permission-mode <m>` | `default` / `acceptEdits` / `bypassPermissions` / `dontAsk` / `plan` / `auto` |
| `--port <n>` | HTTP 服务端口；不传时读一个「首选端口」，见踩坑 1 |
| `-p, --print` | 无头跑一轮，`--output-format json` 可拿到结构化结果 |

也就是说**它是 ACP 原生后端**：只要 `codebuddy --acp` 能在 stdio 上完成
`initialize` / `session/new` / `session/prompt`，产品侧加一条后端记录即可，不需要适配器。

### 随包的只有 lite 变体

`dist/` 下只有：

```text
dist/codebuddy-lite-wb.mjs        9.8 MB   WorkBuddy 专用精简 bundle
dist/lazy-lite-wb/*.mjs           74 个    ACP SDK 在 1572 / 1006 两个 chunk 里，确实在
```

没有 `dist/codebuddy.js`（完整 TUI）也没有 `dist/codebuddy-headless.js`。
`bin/codebuddy` 的分派逻辑用 env 选变体，优先级 `lite-wb > headless > tui`，
产物缺失才逐级回退——**所以任何 spawn 都必须带 `CODEBUDDY_FORCE_LITE_WB_BUNDLE=1`**。

## 与 DSH 后端的对比

| | DeepSeek Harness | CodeBuddy Code |
| --- | --- | --- |
| 是否说 ACP | ❌ 不说，需 `dsh-acp` 适配器 | ✅ 原生 `--acp` |
| 分发方式 | Electron 应用，配置 `dsh.path` | 随桌面端安装，固定路径 |
| 协议实现位置 | 自研 `internal/service/dshacp` | CLI 内部 |
| 接入成本 | 高（事件映射、凭据注入、MCP patch） | 低（仅进程启动参数与环境隔离） |
| 当前状态 | 已通，见 [dsh-agent-backend](dsh-agent-backend.md) | **协议未验证** |

## 实测拦路点

### 1. 默认端口被桌面进程占着

不传 `--port` 时，CLI 会去绑一个「首选端口」，而这台机器上它撞了两次：

| 现象 | 占用者 |
| --- | --- |
| `listen EADDRINUSE 127.0.0.1:57536` | WorkBuddy 桌面进程（PID 53860，会话启动时的 broker） |
| `listen EADDRINUSE 127.0.0.1:59910` | `WorkBuddy.exe`（PID 55176，本次桌面实例） |

也就是 CLI 默认端口会跟宿主桌面进程撞车。**子命令不接受 `--port`**
（`codebuddy config list --port 58791` 报 `unknown option`），只有主命令接受。
产品侧接入时要么显式传一个探测到的空闲端口，要么传 `--port 0` 让系统分配（待验证是否支持）。

### 2. 环境变量会被父进程带偏

本会话进程里注入了 **65 个** `CODEBUDDY_*` 变量，其中至少两个会改变子进程行为：

| 变量 | 影响 |
| --- | --- |
| `CODEBUDDY_DOCUMENT_IPC_ADDRESS=\\.\pipe\WorkBuddy_Broker_<pid>_<hash>` | 子进程可能被拽回桌面 broker |
| `CODEBUDDY_FORCE_LITE_WB_BUNDLE=1` | **必须保留**，否则去找不存在的 `dist/codebuddy`，报 `Cannot find module '../dist/codebuddy'` |

这与 dsh 文档里「环境变量必须改名隔离」是同一类坑，只是方向相反：dsh 要**剔除**继承的
`DSH_*`，codebuddy 要**剔除一部分、保留一部分**。

### 3. 未登录（当前主要阻塞）

```console
$ codebuddy --port 58778 -p "只回复四个字：接入成功" --output-format json --permission-mode dontAsk
Authentication required. Please use /login command to sign in to your account
```

`~/.codebuddy/settings.json` 里只有 `enabledPlugins`，没有 `apiKeyHelper`，也没有
`env.CODEBUDDY_API_KEY`；`~/.codebuddy/user-state.json` 里没有任何账号态。
桌面端的登录态**不会**共享给 CLI，两者各存一份。

可用凭据通道（代码里 `resolveToken()` 的顺序）：

1. 环境变量 `CODEBUDDY_API_KEY`（其次 `CODEBUDDY_AUTH_TOKEN`）；
2. settings 里的 `apiKeyHelper` 脚本或 `env.CODEBUDDY_API_KEY`；
3. 以上都没有 → 要求 `/login`。

对产品的含义：**不要依赖 `~/.codebuddy` 里的交互登录态**。WorkBuddy 桌面是把自己的凭据
通过 spawn env 传给 sidecar 的（本会话里那 65 个 `CODEBUDDY_*` 就是证据，只是凭据本身被宿主
剥掉了）。产品侧若要走这条后端，应由服务端配置项注入 `CODEBUDDY_API_KEY`，自检项直接验它，
而不是让用户在 CLI 里登录一次、再指望服务读得到。

### 3.1 桌面登录态为什么 CLI 复用不到（实测）

用户已在桌面端登录，CLI 依然报未登录。日志给出了确切原因：

```text
[FileAuthenticationStorage] [AtRestEncryption] unavailable adapter=credential-fields
  resource=auth/workbuddy-desktop.info operation=read category=missing-key
[AuthenticationManager] userId changed: a9d91bc0-…-61300df5db06 -> <empty>
```

凭据文件本身是存在的、也是有效的：

```text
C:\Users\<user>\AppData\Local\CodeBuddyExtension\Data\Public\auth\workbuddy-desktop.info
  auth.accessToken.$wbEncrypted  = 1
  auth.accessToken.envelope      = 2960 chars
  auth.refreshToken.envelope     = 2960 chars
  auth.expiresAt                 = 1796083043430（未过期）
  account.uid / account.lastLogin = true
```

token 是 `$wbEncrypted` 信封加密，**只有桌面进程持有解密密钥**；外部 spawn 的 CLI
（`processRole=cbc`）拿不到，于是降级成"未登录"。
同一份失败记录还写了退避：

```json
// Data/Public/security/at-rest-failures-v1.json
{ "resourceId": "auth/workbuddy-desktop.info", "adapter": "credential-fields",
  "category": "missing-key", "processRole": "cbc", "attemptCount": 12,
  "nextRetryAt": 1793552483691 }
```

所以「复用桌面登录」这条路在架构上就是堵死的，不是配置问题。可行的只有两条：
**注入 `CODEBUDDY_API_KEY`**，或**让 CLI 自己做一次 TUI 登录**（它会生成自己的凭据 + 自己的密钥，
与桌面那份互不相干）。

### 4. `--acp` 在 lite 变体下静默退出（协议未验证）

这是最关键的一条。三种跑法、三次结果一致：

| 跑法 | stdout | stderr | 退出 |
| --- | --- | --- | --- |
| `--acp --port 58860 --debug` | 只有一行 `serve 58860` | `fetch config failed TypeError: Right-hand side of 'instanceof' is not callable`（`setProxy`）+ `mods: loaded mod "subscription-gate"` | `exit 0`，端口随后未监听 |
| `--acp --acp-transport stdio --port 58891` | 空 | 同上（无 `serve` 行） | `exit 0` |
| `--acp`（不带端口） | 空 | 先 `EADDRINUSE` | `exit 1` |

**全程没有一行 JSON-RPC 输出**，说明 `initialize` 根本没被处理。
对照组：同一个二进制 `--serve --port 58840` 能正常打印 Web UI 地址并保持服务。

两个可能原因，需要登录后才能区分：

1. **未登录**：ACP 会话在建立前就因缺少凭据退出，且不像 `-p` 那样把提示打到 stdout；
2. **lite 变体裁掉了 stdio transport**：bundle 里 `resolveAcpStartTransport()` 和
   `acpServer.start({transport})` 都在，`ndJsonStream` 只出现 2 次，理论上应可用；
   但精简包剔了 channel / lsp / update 等桶，不排除 stdio 接线被裁。

另外 `fetch config failed ... setProxy` 是 lite bundle 自身的一个崩溃（代理设置分支里
`instanceof` 右侧不可调用），被 catch 住后继续跑，但会污染 stderr。产品把适配器 stderr
当红色「运行日志」渲染，接入时必须过滤或加 `MEDIAGO_*_DEBUG` 开关。

## 验证方法（探针已入库）

新增 `scripts/dev/probe-codebuddy-acp.mjs`，以 ACP 客户端身份直连 CLI，
跑完 `initialize → session/new → session/prompt` 并打印回复与用量：

```bash
node scripts/dev/probe-codebuddy-acp.mjs --port 58891 --timeout 60
node scripts/dev/probe-codebuddy-acp.mjs --prompt "只回复四个字：接入成功" --cwd .
```

退出码：`0` 拿到 `end_turn`；`2` 超时；`3` 子进程提前退出；`4` JSON-RPC 报错。
当前实测为 `3`，输出即上文拦路点 4 的证据。

## 下一步（按优先级）

1. **登录一次**，再跑探针。这是唯一能把「未登录」和「lite 裁掉 transport」区分开的动作：
   ```bash
   node "D:/Program Files/WorkBuddy/resources/app.asar.unpacked/cli/bin/codebuddy" --port 58890
   # 进入 TUI 后输入：/login
   ```
   或者给进程一个 `CODEBUDDY_API_KEY`。
2. 若 stdio 通了：按下面的接入方案落地，并补端到端证据。
3. 若 stdio 仍不通：退路是 `--acp-transport streamable-http`（对照组已证明 serve 可用），
   但那要求 `acp_runner` 支持 HTTP transport，或者在中间放一个极薄的
   stdio ↔ HTTP 桥（工作量远小于 `dsh-acp`，因为不需要事件映射）。

## 接入方案（待协议验证通过后执行）

| 层 | 文件 | 改动 |
| --- | --- | --- |
| service | `internal/service/agent/agent_backends.go` | `builtinAgentBackends()` 加 `codebuddy`（Name 待定，Command `codebuddy --acp`） |
| 运行时 | `<agents.bin_dir>/codebuddy/agent.json` | `{"id":"codebuddy","bin":"codebuddy.cjs","args":["--acp"],"version":"2.165.0"}`，见下 |
| service | 新增 `internal/service/codebuddy/`（或复用 acp 包） | 空闲端口分配 + 干净 env 构造 |
| api | `GET /agent/backends/:id/health` | 四项自检：启动器 / 登录态 / 端口 / 协议握手 |

两个实现细节：

- **必须走 manifest**。`splitAgentBackendCommand()` 用 `strings.Fields` 拆命令，扛不住
  `D:\Program Files\...` 这种带空格的路径；manifest 的 `bin` 是相对路径，正好避开。
  manifest 里放一个 `.cjs` 垫片（`execPath` + 真实 bundle 路径），比 `.cmd` 稳——
  dsh 文档踩坑 3 已经证明 Windows 上 `.cmd` 需要 `SysProcAttr.CmdLine` 特判。
- **端口要动态分配**。复用桌面端口必撞（拦路点 1），建议在 49152–65535 里探测一个空闲端口，
  每次会话进程启动时传入，并在自检里回报实际端口。

自检项设计（对齐 dsh 的四项口径）：

| 检查 | 通过条件 |
| --- | --- |
| 启动器 | CLI 文件存在且 `--version` 能返回 `2.165.0` |
| 登录态 | `settings.json` 有 `apiKeyHelper`/`env.CODEBUDDY_API_KEY`，或 `~/.codebuddy` 有账号态；缺失时 hint 指向 `/login` |
| 端口 | 能绑定一个空闲端口，且不落在桌面进程已占用的端口上 |
| 协议 | `initialize` 在 3s 内返回 `protocolVersion` |

Codex / OpenCode 目前返回 `unsupported` 不假装通过，codebuddy 应给真实结论。

## 未验证声明

以下内容**没有**实测证据，不要在其它文档里当成结论引用：

- `--acp` 在登录后能否完成 stdio 握手；
- 模型清单与切换（CLI 有 `--model` 与 `SetSessionConfigOption` 的痕迹，未验证）；
- MCP server 注入（`--mcp-config` 参数存在，未验证产品侧的 `mcpServers` 能否透传）；
- 权限请求（`session/request_permission`）在 `--permission-mode` 各档下的行为。

## 实测记录（2026-11-01）

- CLI 版本与参数：`--version` → `2.165.0`；`--help` 含 `--acp` / `--acp-transport` / `--serve`。
- 无头调用：`-p` 返回 `Authentication required`，退出码 0（凭据缺失不当作错误退出）。
- serve 对照：`--serve --port 58840 --auth none` 打印 `http://127.0.0.1:58840`、密码与
  `Config C:\Users\<user>\.codebuddy\settings.json`，服务保持运行。
- ACP 探针：`--port 58891` 与 `--port 58860 --debug` 均 `exit 0`、零 JSON-RPC；
  不带端口时 `EADDRINUSE`，`exit 1`。
- 端口占用者：57536 → PID 53860；59910 → `WorkBuddy.exe`（PID 55176）。
- 环境：本会话注入 65 个 `CODEBUDDY_*`；剥离全部后 lite 分派失效，报
  `Cannot find module '../dist/codebuddy'`。
