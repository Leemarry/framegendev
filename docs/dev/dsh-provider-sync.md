# DSH 供应商同步（2026-10-31）

把 DSH 应用「Models」页配置的中转搬进应用的「模型接入」，让「优化模型」「生成模型」
这些选择器既能选到新配的中转，也不会继续列已经删掉的中转。

## 为什么需要

同一台机器上有两份供应商清单：

| 谁 | 存在哪 | 谁在读 |
| --- | --- | --- |
| DSH 应用「Models」页 | `~/.dsh/profiles/desktop/cordis.patch.yml` + `~/.dsh/.credentials.yaml` | DSH（Agent 后端那条链路） |
| 应用「模型接入」 | 应用设置 `generation.custom-provider.*` + 应用密钥库 | 生成、优化提示词、自定义供应商卡片 |

用户按 DSH 的提示删掉失效中转、换上能用的之后，应用这份不会跟着变：
`cdn.kittyapi.xyz` 这类旧条目继续出现在「优化模型」左栏，而 `kkrich`、`lk888`
这些新配的却根本选不到。两份清单各自维护一次就漂一次，所以改成单向同步。

## 做法

- `services/server/internal/service/settings/dsh_providers.go`
  - `ReadDSHProviderRoutes`：用 YAML 节点树读 `llm-pi-ai.config.providers`，只取
    `displayName` / `baseURL` / `apiKeyEnv` / `models`；`!!js` 等未知标签按节点原样跳过，
    不执行也不报错。
  - `ReadDSHCredentials`：读 `.credentials.yaml` 的 `refs`，只接受字符串值；对象形状的
    记录属于别的凭据类型，直接忽略。
  - `SyncDSHProviders`：物化成 v2 自定义供应商并对账。
- 每条 route 变成一个供应商：ID 为 `dsh-<route>`（route 里的点、大写归一成 `-`），
  显示名加 `DSH · ` 前缀——应用里可能已经有同名的老供应商（例如手动建过 `lk888`），
  两个都叫 lk888 时用户分不清来源。模型全部声明为文本路由（`openai-completions`，
  `input` 里带 `image` 时 `vision=true`），definition 额外字段 `source=dsh` 作为托管标记。
- 密钥从 DSH 凭据库读出来写入应用密钥库（`custom.KeyName("dsh-kkrich")`），
  生成执行器沿用既有自定义供应商路径，不需要第二套取 key 逻辑。

### 对账规则

1. 只增/改/删 `dsh-` 开头且 `source=dsh` 的行；用户自己建的供应商一行都不碰，
   哪怕 ID 长得像托管行。
2. 托管行沿用用户手动设置的启停状态：同步不会把用户停用的又打开。
3. 比对只覆盖同步拥有的字段（名称、baseURL、模型、密钥），无变化不写库，
   所以打开设置页自动同步是幂等的。
4. 缺 `apiKeyEnv` 或凭据库里没有对应 key 的 route 记入 `skipped`，不落一份用不了的供应商。
5. DSH 里删掉的 route，下次同步移除对应托管行；仍有进行中任务时跳过并记入 `skipped`
   （沿用 `ErrCustomProviderInUse` 的保护）。

### 接口与入口

- `POST /api/v1/settings/custom-providers/dsh-sync` → `{available, added, updated, removed, skipped}`；
  本机没有 DSH 配置时 `available=false`，前端保持静默。
- 后端启动时对齐一次（`internal/app/wire.go`），失败只记 warn、不挡启动。
- 之后每次列供应商（`ListCustomProviders`，目录、选择器、设置页都走它）都会先比对
  `cordis.patch.yml` 与 `.credentials.yaml` 的 mtime+size 指纹：变了才同步，没变直接返回。
  所以用户改完 DSH，不需要进设置页点按钮，下一次读取就是新结果。
- 设置 → 模型接入 → 供应商：新增「从 DSH 同步」按钮；打开页面时也会静默对齐一次。
  有变化时刷新供应商列表并让生成目录、`runtime-config` 一起失效，选择器立即看到新供应商。

### 前端什么时候重取

后端跟随只是前提，页面还得愿意重新拉：

- SWR 全局改成 `revalidateOnFocus: true`：从 DSH 应用切回浏览器标签页就重取一次。
- 「优化模型」「生成模型」两个选择器每次打开都会 `mutate` 一次模型目录；
  Agent 输入框的模型菜单打开时会重读 `runtime-config`。不切标签页也能立刻看到改动。

`DSHProviderSync` 这个 app 配置项只在 `cmd/mediago-server/main.go` 打开（测试不打开），
所以单测不会去读开发机自己的 `~/.dsh`；`dsh.home` 配了的话，agent 后端与供应商同步
读同一个目录。

## 已知限制

- DSH 是托管行的唯一来源：在应用里改托管行的模型或密钥，下次同步会被覆盖（启停状态保留）。
- 只导入文本路由。DSH 的 provider 是 `llm-pi-ai`（OpenAI chat completions），
  不存在图片/视频中转声明，所以不会生成出图/出片供应商。
- 密钥在两边各存一份。改 DSH 之后需要再同步一次，应用这边才会拿到新 key。
- 只读桌面端 profile。项目 Agent 跑的 `headless` profile 不参与同步。

## 验证（2026-10-31）

- 真实 `~/.dsh`：临时数据库上跑同步，`added=[dsh-kkrich dsh-lk888]`，凭据按
  `KKRICH_API_KEY` / `LK888_API_KEY` 落库，第二次同步无变化。
- 另起一个隔离数据目录的后端（8091，临时 workspace）：启动即导入 2 个供应商，
  `POST /settings/custom-providers/dsh-sync` 返回全空（幂等），
  `GET /generation/models` 出现 `custom-dsh-kkrich-…` / `custom-dsh-lk888-…`，
  `kind=text`、`configured=true`，验证完已删除临时目录。
- `services/server/internal/service/settings/dsh_providers_test.go`：解析、`!!js` 不炸、
  缺 profile、凭据对象值跳过、导入/删除、幂等、停用状态保留、缺凭据跳过、ID 归一，
  共 10 条；`DSH_HOME_DIR=~/.dsh` 可跑真实环境用例（只写临时库）。
- 前端 `UnifiedProviders.test.tsx`：打开页面自动同步、手动按钮、DSH 托管行来源标注，
  与原有供应商用例一起 9 条通过；`Settings.test.tsx` 35 条通过。

### 动态跟随端到端实测（2026-10-31，隔离 8091）

临时目录里放一份 profile + 凭据副本，用 `dsh.home` 指过去，进程内不重启、不点按钮：

1. 启动后 `GET /api/v1/generation/models` → `custom-dsh-kkrich`、`custom-dsh-lk888`。
2. 往副本 profile 里加一个 `probe`（`apiKeyEnv: KKRICH_API_KEY`）→ 立刻再 `GET`，
   目录多出 `custom-dsh-probe`，设置页供应商列表也多出 `DSH · probe`。
3. 从副本里删掉 `probe` → 再 `GET`，目录与列表同步消失，回到两条。

证明「读一次列表就把 DSH 的增删改带上」，靠的是指纹变化后重新对账，不依赖重启或手动同步按钮。
验证完已杀掉 8091 进程并删除临时目录。真实 8090 后端重启后同样导入 2 条托管行，
`GET /generation/models` 两条 `kind=text`、`configured=true`。

## 幽灵供应商的根因与修法（2026-10-31）

症状：用户在 DSH 里早就删掉了 `cdn.kittyapi.xyz`，应用「优化模型」左栏还一直列着。

排查结论（证据都在本机数据里，不是前端缓存）：

1. 那条记录在 `settings.db` 的 `app_settings` 里真的存在，`enabled:true`、带密钥，
   `updated_at` 从 2026-10-25 建好之后一次都没变过——说明应用里从来没有成功删过它，
   选择器只是老实显示了后端真实数据。
2. 它是用户手动建的普通供应商（ID 就是 `kittyapi`，没有 `source=dsh`）。第一版同步
   「只碰 `dsh-` 开头的托管行」，于是这类行既不会被 DSH 的删除带走，也不会被同步更新。
   DSH 那边删了 route，应用这边无人对账，行就一直在。
3. 反向也有一个坑：如果同步给同一个中转再建一条 `dsh-` 重复行，用户在应用里删掉
   自己那条之后，`dsh-` 那条还在，看起来仍然「删不干净」。

修法（`dsh_providers.go`）：

- 托管行的身份从「ID 前缀 `dsh-`」改成 `definition.source=dsh` 标记，并新增
  `dshRoute` 记下它来自哪条 route。认领来的行保留原 ID，模型路由不变。
- 认领规则：DSH 里的 route 在应用里找不到对应托管行时，先找一条「同地址、且它声明的
  模型全被这条 route 覆盖」的自建行，接管它而不是新建重复行。带视频/图片模型的行不认领
  （DSH 只声明文本模型，接管会把那些模型删掉），宁可让 route 空着并在 `skipped` 里说明。
- 托管 ID 已被一行覆盖不了的自建行占着时，直接跳过并报告，不覆盖用户配置。
- `desired` 改成按 route 名记录：route 还在、只是这一刻缺 key 时只记 `skipped`，
  不再把托管行（连同密钥）当成「被删的 route」删掉。
- 更新托管行时把用户自己加的、route 没声明的模型合并保留。
- 一轮里同一行只归一条 route（长 route 名截断成 ID 后可能撞车）。

结果：DSH 删 route → 下一次读供应商列表就把对应行删掉，删的就是用户在设置页看到的那一行；
用户真正自己建的、与 DSH 无关的供应商一行都不会被碰。

### 验证（2026-10-31）

- 新增 4 条用例：认领后跟随 DSH 删除、带视频模型的自建行不被认领也不被删、
  同 ID 冲突不覆盖、托管行保留用户加的模型；`go test ./internal/service/settings` 全绿。
- 拿真实 `settings.db` 副本（含 `lk888`/`qh`/`token6688*`/`local-comfyui-minimax-h3`
  等自建行）跑一次真实 `~/.dsh` 同步：`added=[] adopted=[] updated=[dsh-kkrich dsh-lk888]
  removed=[] skipped=[]`，所有自建行的 ID、模型种类、密钥原样不动。
- 前端 `DSHProviderSyncResult` 增加 `adopted`，设置页提示改为「新增/接管/更新/移除」四类计数，
  卡片文案说明「DSH 删掉这条中转，这里也会跟着消失」。

### 补强：已经有 dsh- 行时也要认领（2026-10-31）

上一版只在「同地址找不到任何托管行」时才认领，所以如果同步早已建了 `dsh-lk888`，
用户后来照着同一个中转又手建一条 `lk888`（文本模型完全相同），那条手建行永远不会被同步接管，
DSH 删掉 route 时照样留下幽灵——和 kitty 是同一个根因的另一种走法。

现在认领优先于更新：只要「同地址、模型全被这条 route 覆盖」的自建行存在，就接管它，
并把它原本会归属的那条 `dsh-` 行当重复删掉（否则选择器里同一个中转会并列两条，密钥也存两份）。
认领后的行保留原 ID，模型路由不变；姓名、地址、模型、密钥按 DSH 覆盖（同一中转，以 DSH 的 key 为准）。
幂等：认定之后该行 ID 不再是 `dsh-`，下一轮不会再换认领对象，也不会来回翻。
两种情况保持现状不动、只写进 `skipped`：一是这条 route 早就认领过一行（ID 不是 `dsh-`），
用户又新建了一条同中转的；二是要删的那条 `dsh-` 行上有 DSH 没声明的模型（用户自己加的）。
多出来的行和模型都是用户自己建的，静默删掉等于替他做决定。

验证：`TestSyncDSHProvidersAdoptsOverExistingManagedRow` 覆盖「已有 dsh- 行 + 手建同中转 →
adopted=mykkrich、removed=dsh-kkrich → 再同步无变化 → DSH 删 route 后两条都不留」；
`TestSyncDSHProvidersKeepsManagedRowWithUserModelsOnAdopt` 覆盖「同步行上有用户加的模型时
不改认领、只 skipped，两条行和模型都留着」。
真实 `settings.db` 副本上跑同样场景（复制 8090 的库到临时工作区、临时 `~/.dsh`、端口 8091），
结果 `adopted=[mykkrich] removed=[dsh-kkrich]`，其余 7 条自建行（含同 baseURL 的 `lk888` 视频行）
ID、模型种类、密钥全部不动；验证后已销毁临时目录与进程。

