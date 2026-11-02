<!-- one ai-guides:start -->
# Codex 工作区 AI 指南

本段内容由 One CLI 基于项目模板为 `AGENTS.md` 自动生成。请优先修改模板 AI 片段，或通过 `one add` 刷新；不要直接手改这段受管内容。

## 工作区

- 根目录：当前包含 `one.manifest.json` 的工作区目录
- AI 提供方：`codex`
- 模板分组数：3

## custom

适用项目：
- `packages/core`
- `packages/instructions`
- `packages/jianyingdraft`
- `packages/mcp`
- `packages/tools`

### 内置指引
- 当前模板 `custom` 没有内置 AI 最佳实践片段。
- 先阅读该项目的 README、package.json、脚本和样式/运行时入口，再开始修改。
- 优先保持现有技术栈和目录约定，不要臆造新的工程层级。

## go-api

适用项目：
- `services/server`

# go-api — Agent Guide

Go HTTP API service. Stack: **Go + Gin + Gorm + Viper + Zap + go-task**.

## Project layout

```
cmd/server/                 # executable entrypoint (main.go)
internal/
├── app/                    # application wiring (DI / startup)
├── http/
│   ├── handlers/           # Gin handler funcs — HTTP I/O only
│   ├── middleware/         # logger, request_id, metrics
│   └── response/           # consistent JSON response shape
├── domain/                 # domain models (User, etc.)
├── repository/             # Gorm repositories — the ONLY DB layer
├── service/                # business services
├── platform/
│   ├── jwt/                # JWT signing / parsing
│   └── logger/             # zap logger setup
└── config/                 # Viper config loader
api/                        # OpenAPI spec
configs/                    # config.yaml + .env.example
migrations/                 # SQL migrations
scripts/                    # ops scripts
Taskfile.yml                # go-task tasks
```

## Architecture boundaries — NEVER violate

- **Handler** (`internal/http/handlers/`): bind request → call service → write response. Thin. No business logic. No DB access. No SQL.
- **Service** (`internal/service/`): business logic. Stateless. Take dependencies via constructor.
- **Repository** (`internal/repository/`): the ONLY layer that touches Gorm / SQL. Returns domain models, not Gorm structs.
- **Domain** (`internal/domain/`): pure structs and methods. No imports of Gin / Gorm / Viper.
- **Cross-cutting** (auth, logging, request ID, metrics) → middleware in `internal/http/middleware/`.

## Pre-wired infrastructure — DO use, DON'T recreate

| Need | Where |
|------|-------|
| Config (env + yaml) | `internal/config` (Viper-backed). Inject `*config.Config` into constructors. |
| Logger | `internal/platform/logger` (Zap). Pass `*zap.Logger` via constructor — never use `log.Print*`. |
| JWT | `internal/platform/jwt` |
| Request ID | `middleware.RequestID` — already wired in `internal/app` |
| Structured response | `internal/http/response` (success / error / list helpers) |
| DB | Gorm via `repository/`; configure in `internal/app` |
| API docs | `api/openapi.yaml` feeds Swagger UI at `/api/docs`; keep it in sync with routes and response shapes. |

## Engineering discipline — mandatory

1. `task check` (gofmt + vet + golangci-lint) exits 0
2. `task test` passes — new code must come with tests
3. `go build ./...` compiles
4. Stage explicitly: `git add <file>`. Never `git add -A`.
5. Conventional commit messages: `feat(user): add password reset endpoint`.
6. Never commit secrets. Use `one secrets set <KEY> --env <env>`.

If any fails, stop. Fix the root cause, don't paper over.

## Testing conventions

- Unit tests: `<name>_test.go` next to source. Standard Go testing package.
- Use **table-driven tests** for cases with shared setup.
- Mock external deps (DB, HTTP) at the interface boundary — define interfaces in the consumer package, not the producer.
- Repository tests: use a real DB in CI (Docker), mock interfaces in service tests.
- `go test -race ./...` must pass.

## Code style

- ❌ Don't use `interface{}` / `any` unless necessary. Use generics or a concrete type.
- ❌ Don't return `(value, bool)` for "not found" — use `(value, error)` with `errors.Is(err, ErrNotFound)`.
- ❌ Don't use `panic` outside `init()` / `main`. Return errors.
- ❌ Don't `log.Print*`. Inject `*zap.Logger`.
- ❌ Don't read `os.Getenv` in business code. Read via `*config.Config`.
- ✅ Every exported func / type has a doc comment starting with the identifier.
- ✅ Wrap errors with context: `fmt.Errorf("loading user %d: %w", id, err)`.
- ✅ Use `context.Context` as the first parameter for any operation that may block / be cancelled.

## Common patterns

**Add a new endpoint**

1. Define request DTO in `internal/http/handlers/<feature>.go` (struct with `binding` tags).
2. Add validation: `c.ShouldBindJSON(&req)` → returns 400 on failure.
3. Call the service: `svc.DoThing(c.Request.Context(), req)`.
4. Write response via `response.OK(c, data)` or `response.Error(c, err)`.
5. Register route in `internal/http/router.go`.
6. Add unit test for the handler (mock the service interface).
7. Add OpenAPI doc in `api/openapi.yaml` and verify it renders in Swagger UI at `/api/docs`.

**Add a new repository method**

1. Define interface method in `internal/repository/<feature>_repo.go`.
2. Implement against Gorm. Convert Gorm struct → domain model before returning.
3. Update the service that consumes it.
4. Add migration in `migrations/` if schema changes.

**Add config**

1. Add field to `internal/config/config.go` struct (with `mapstructure` tag).
2. Add default in `configs/config.yaml`.
3. Document env var override in `.env.example`.

## Quality gates

```bash
task check         # gofmt + vet + lint
task test          # go test -race ./...
task build         # go build -o bin/server ./cmd/server
```

All must pass before declaring a change complete.

## react-spa

适用项目：
- `apps/app`
- `apps/workspace`

# react-spa — Agent Guide

CSR (client-side rendered) React app. Stack: **React 19 + Vite + TypeScript + shadcn/ui + Tailwind CSS v4 + SWR + Zustand + sonner**.

The homepage at `src/pages/Home.tsx` is intentionally minimal (Vue/React-scaffold style). Don't bring back demo galleries — extend by composing the pre-wired infrastructure below.

## Project layout

```
src/
├── App.tsx              # Shell (header + routes + footer). Theme toggle lives here.
├── main.tsx             # Mount point + providers wiring
├── api/                 # Pure functions, "key + fetcher" shape (api/demo.ts is the canonical example)
├── components/
│   ├── ui/              # shadcn primitives — atoms (Button, Card, Badge, Input, Alert, Label)
│   └── ErrorBoundary.tsx # Wraps the router, catches render errors
├── hooks/               # Custom hooks (useToast)
├── lib/
│   ├── stores/          # Zustand slices (theme, toast)
│   ├── http.ts          # Axios instance — use as SWR fetcher
│   ├── toast.ts         # Sonner-backed toast singleton
│   ├── app-info.ts      # Read VITE_* env vars
│   └── utils.ts         # cn() classname merger
├── pages/               # Route-level components (Home.tsx is "/")
├── providers/           # SWRProvider, ThemeProvider
├── router/routes.tsx    # react-router-dom route table
└── styles/
    ├── tokens.css       # Design tokens — CSS variables, light + dark
    ├── tailwind.css     # Tailwind v4 entry
    ├── index.css        # Global styles entry
    └── reset.css
```

## Pre-wired infrastructure — DO import, DON'T recreate

| Need | Import |
|------|--------|
| Theme toggle | `useThemeStore` from `@/lib/stores/theme` (returns `{ mode, toggle, setMode }`) |
| Toast notifications | `useToast` from `@/hooks/useToast` — `toast.success / .info / .warning / .error` |
| HTTP client | default export from `@/lib/http` (axios) |
| Data fetching | `useSWR(key, fetcher)` — pair with `@/lib/http` |
| Error boundary | already wraps the router (`@/components/ErrorBoundary`) |
| Class merging | `cn()` from `@/lib/utils` |
| App metadata | `appInfo`, `getEnvironmentLabel` from `@/lib/app-info` |

## Atomic design (advisory — physical folders NOT enforced)

| Layer | Where | Examples |
|-------|-------|----------|
| atoms | `src/components/ui/` | Button, Card, Badge, Input |
| molecules | `src/components/` | Compose atoms — e.g. a SearchInput = Input + Button |
| organisms | `src/components/sections/` (create when needed) | Page-level blocks like NavBar |
| pages | `src/pages/` | Route-level components |

Don't dump unrelated logic in atoms. Don't import organisms from atoms (one-way dependency: atoms ← molecules ← organisms ← pages).

## Design tokens — use Tailwind utilities, never hex/rgb

Tokens live in `src/styles/tokens.css` as CSS variables (light + dark themes). The Tailwind classes below map to these variables — use them so theme switching just works.

| Concern | Use these classes |
|---------|-------------------|
| Surface | `bg-background`, `bg-card`, `bg-popover`, `bg-muted` |
| Text | `text-foreground`, `text-muted-foreground`, `text-primary` |
| Border | `border-border`, `border-input` |
| Accent | `bg-primary`, `bg-secondary`, `bg-destructive` |
| Semantic | `bg-success-surface` / `bg-info-surface` / `bg-warning-surface` / `bg-error-surface` (and matching `border-*` / `text-*-foreground`) |

❌ DON'T write `bg-[#ff0000]`, `text-blue-600`, or any hex/rgb. If you need a new color, add a CSS variable to `tokens.css` first.

## Common patterns

**Counter / stateful slice**

```ts
// src/lib/stores/counter.ts
import { createStore } from "@/lib/utils";
export const useCounterStore = createStore<{ count: number; inc: () => void }>(
  (set) => ({ count: 0, inc: () => set((s) => ({ count: s.count + 1 })) }),
  "counter",
);
```

**SWR data fetch**

```tsx
import useSWR from "swr";
import { demoKey, getDemo } from "@/api/demo";
const { data, error, isLoading, mutate } = useSWR(demoKey, getDemo);
```

**Toast notifications**

```tsx
const toast = useToast();
toast.success("Saved", { description: "Draft updated" });
toast.error("Failed", { description: err.message });
```

**Throw to ErrorBoundary**

```tsx
if (somethingWrong) throw new Error("...");  // Caught by ErrorBoundary, shows fallback UI
```

## Quality gates

```bash
pnpm lint          # oxlint
pnpm format        # oxfmt --check
pnpm build         # tsc -b && vite build  (runs typecheck)
```

All three must pass before declaring a change complete.

<!-- one ai-guides:end -->

## 官方 0.1.17 复刻项目

本节为项目自定义指引，位于 One CLI 受管片段之外。

- 目标：完整复刻官方 MediaGo Drama 0.1.17（`E:/AI/MediaGo Drama`），布局、交互、功能一致即可，不要求像素级。商业服务（登录/会员/积分/充值/飞书/云端）保留页面结构并标【待接入】，不伪造成功。
- 进度事实源：[差距表](docs/parity/GAP.md)。它唯一记录**功能点状态**，每行只写官方证据、我们现状、缺口、工作量和状态。
- 开发日志不进 GAP.md。实现细节、方案取舍和实测记录写进对应主题文档（如 [Toonflow 画布交互](docs/parity/toonflow-workflow-interactions.md)、[工作流数据模型](docs/parity/WORKFLOW-DATA-MODEL.md)），GAP.md 该行只留一两句结论和链接。
- 文档只增不删：不得删除或合并已有文档（含本文件各节、`docs/parity/*`、`docs/dev/*`、`CODEX-HANDOFF.md`、`DEEPSEEK.md`）。确实过时就在文首加一行「已过期，仅供参考」，不要删除。
- 文档各守一块：`docs/parity/*` 按主题分工（差距、需求、数据模型、画布交互），内容重叠时补链接而不是复制整段。
- 参考来源（按可信度）：官方前端源码 `.cache/ref/web/assets/*.js`（从 `drama-server.exe` 隔离运行导出，见 GAP.md）> 截图 `E:/AI/mediago-gap-shots/快照-0.1.17-完整流程-2026-10-17/`、`screenshots/`、`exe-flow/`。读源码时按组件名 grep，不要整份加载。
- AI 读文档按需：先读本文件和 GAP.md 中当前模块，需要细节再打开对应主题文档的相关章节，不整目录通读。
- 过期文档在文首加一行「已过期，仅供参考」并指明以什么为准，不要删除、不要重写：`CODEX-HANDOFF.md`、`DEEPSEEK.md`、`packages/*/CLAUDE.md`、`docs/parity` 中 2026-10-18 的旧分析已按此处理。`packages/*/CLAUDE.md` 是脚手架模板残留，不描述本项目，不要按它建目录或加版本约束。
- 工作方式：按模块开发 → 对照官方源码/截图 → 跑 lint/format/build 和相关测试 → 明确路径提交 → 下一模块。不做冗长验收记录。

## 本地开发端口约定（用户 2026-10-20 明确要求，启动项目前必读）

本项目本地开发**不使用 8080 和 5173**（8080 常被本机 Nacos 占用，5173 是 Vite 默认值容易撞端口）。固定使用：

| 服务 | 端口 | 唯一事实源 |
| --- | --- | --- |
| 后端 API | **8090** | `services/server/configs/server.yaml` 的 `port` |
| 前端工作台 | **5273** | `apps/workspace/vite.config.ts` 的 `server.port` 默认值 |

- 前端 `/api` 代理目标默认指向 `http://127.0.0.1:8090`，同样在 `apps/workspace/vite.config.ts`。
- 改端口时只改上面两处配置，不要靠启动时临时传环境变量（`MEDIAGO_SERVER_PORT`、`PORT`、`VITE_API_PROXY_TARGET` 仍可用作覆盖，但不是常态）。
- 访问地址用 `http://localhost:5273`，不要用 `127.0.0.1`（Vite 只监听 `::1`）。
- 后端在本机只能用 `go run ./services/server/cmd/mediago-server --config services/server/configs/server.yaml` 启动；直接运行 `bin/mediago-server.exe` 会因该数据目录写入受限报 `Access is denied`。

## 工程原则（用户 2026-10-19 明确要求，写代码前必读）

先设计、后编码。动手前先说清这个改动放在哪一层、和已有代码什么关系；说不清就先读代码或先提方案，等确认再写。禁止「先打补丁让它跑起来」。

- **不打补丁**：同类问题第二次出现时停下，找出共同根因，收敛到一处解决；不复制粘贴第三份相似逻辑，不用条件判断掩盖结构问题。重复三次的分支就是要抽出来的信号。
- **唯一事实源**：同一份事实只允许存在一处。类型清单、能力清单、路由表、枚举文案、配置项都从一处派生，禁止手抄副本。已经手抄的，遇到就顺手收敛，而不是再加一份。
- **写复用代码**：优先复用既有组件、hook、工具函数和类型；确实缺才新增，新增放在所有人能引用的位置，而不是就近塞进调用方。
- **不写垃圾代码**：不写没有调用方的导出、用不到的参数和配置项、被注释掉的旧实现、`TODO` 占位后被遗忘的空壳、复制来的注释、只为绕过 lint 的写法。
- **不写死代码**：删掉的路径要真删干净，不留永远不成立的分支、不再被触发的兜底、没人引用的类型别名和样式。
- **改动收口**：一次改动只解决一个问题；顺手重构要单独说明，不和功能修复混在同一批修改里。
- **自检**：提交前确认没有留下注释掉的代码、调试输出、临时文件名、重复实现和未使用导入。

## 用户数据第一（用户明确要求，任何改动前必读）

**第一原则：用户的画布、素材、生成结果是资产，代码可以改，数据不能丢。** 改动前先问一句「这会不会动到已有数据的结构、目录或文件」，答不上来就先读代码再动手，不要边改边试。

已经发生过的真实事故：视频生成节点的候选 1/2/3 在几次改动后消失。这类丢失几乎都不是「某一行写错了」，而是下面几种结构性设计缺陷，改代码前必须逐条核对。

### 改动前的硬性清单

1. **持久化结构只增不改**：`WorkflowNode.data` 等会落库的字段，只能新增可选字段（`xxx?:`），不得改名、不得改类型、不得复用旧字段表达新含义。本次候选改造就是反例教训：`candidates` 从 `{url,dataType,assetId}` 扩成 `WorkflowCandidate`（加 `runId`/`attempt`）必须保持旧数据可读，不能让旧候选因形状变化被判为非法。
2. **禁止静默重置**：解析失败、校验失败、字段缺失时，不能 `return emptyWorkflowGraphV4()` 之类直接给用户一张空画布。必须区分「确实没有数据」和「读不出来」：读不出来就报错并保留原数据，绝不用空值覆盖。
3. **迁移必须无损**：迁移函数要保留自己不认识的前端私有字段，不能按白名单重建节点。`lib/workflow-migration.ts` 的 v3→v4 分支按字段重建（只留 `prompt`/`params`/单个 output），天然会丢候选、历史等字段——这类迁移只能用于真正的旧格式，不能被当成通用加载路径。
4. **服务端保持 RawMessage**：`services/server/internal/domain/workflow_graph.go` 用 `Nodes []json.RawMessage` 是刻意设计，为了让服务端不解读的字段（节点配置、outputs、候选）原样留存。禁止把节点改成强类型 struct：Go 的 `json.Unmarshal` 会丢弃结构体里没声明的字段，下一次保存就把用户数据抹掉了。
5. **内存里只有一份真相**：画布节点数据同时存在 React Flow `nodes` 状态和 `graphRef.current` 里，`graphFrom` 用 `...node.data.node` 展开合并。任何新写入都必须同时更新两者，否则另一次保存会用旧快照覆盖新结果（本次候选丢失的候选原因之一）。
6. **必须落盘才算完成**：保存是 500ms 防抖 + 单槽 `pending`。生成结果、候选切换这类「用户看得见的工作成果」不能只活在前端内存里，要显式触发保存；改代码/热更新导致的组件重挂会丢掉未 flush 的 pending。
7. **改目录/文件路径先查引用**：移动、重命名、删除文件或目录前，先用 `grep` 确认没有运行时引用（import、动态拼接路径、`public/` 静态资源、上传目录 `assets/<id>`）。删掉被引用的文件 = 运行时异常 = 用户素材打不开。
8. **异常不许吞掉**：捕获到错误就 `console.error` 后继续跑，等于把数据问题藏起来。用户数据相关的失败要显式暴露（toast / 状态位），并保证失败路径不改写数据。

### 验证要求

- 改到持久化结构时，必须用**旧数据样本**回归：拿改造前的画布 JSON 加载一次，确认候选、提示词、输出、连线全在。
- 改完自查一遍上面 8 条清单，逐条回答「这次改动是否触碰」。
- 记录位置：结构变更的取舍写进 [工作流数据模型](docs/parity/WORKFLOW-DATA-MODEL.md)，进度只更新 [差距表](docs/parity/GAP.md)，不在这里堆实现细节。

## 画布节点架构（用户 2026-10-19 明确要求，改画布前必读）

- 文本/图片/视频/音频/图片生成/视频生成/音频生成/3D 导演台本质是**同一个节点**，共用 `WorkflowNodeView` 和通用壳，不要为节点类型另写组件。
- 节点的功能由**配置**决定，唯一事实源是能力表 `lib/workflow-node-capabilities.ts`：「截取首帧/尾帧」只在视频输出上出现，「替换图片」只在图片节点上出现，「保存到素材库」所有节点都有。
- 工具是可复用的实现单元，一个工具只实现一次，被多个节点按 id 引用；新增特殊节点 = 能力表加一行 + 必要时补一个工具，**不是加渲染分支**。
- 视图里出现 `node.type === …` 判断就是违规，应改为查能力表。
- 插件化按「注册表 → 声明式自定义节点 → 可执行包」三步走，不采用 toonflowLocal 的 UMD + 全局宿主方案。设计细节见 [Toonflow 画布交互](docs/parity/toonflow-workflow-interactions.md)「节点架构设计」一节。
- 首尾帧机制见 `lib/workflow-video-frames.ts`：引用图片按顺序映射为首帧/尾帧，生成模式随引用数量自动切换。
- 视图层与逻辑层已全部改为查能力表，画布内不再有 `node.type ===` 分支；改造过程、设计取舍、剩余项（NodeShell 抽取）和踩过的坑见 [画布节点架构交接](docs/dev/handoff-canvas-node-refactor.md)。
- 开发约定见 `docs/dev/frontend`、`docs/dev/backend`。依赖版本错位要对齐版本重装，不加 shim/alias 绕过。

## DeepSeek Harness 辅助开发

- 2026-10-19 用户明确授权：开发时可以调用本地 DeepSeek Harness 辅助工作，减少主代理重复阅读和 token 消耗；适合有明确范围的检索、对照、文档整理、机械检查及日志分析。简单任务直接处理，不为委托而委托。
- 独立调用说明：`E:/AI/DeepSeek-Harness/README.md`；PowerShell 入口：`& E:/AI/DeepSeek-Harness/dsh.ps1 headless '<任务>'`。在目标项目目录运行；脚本复用 `%LOCALAPPDATA%/Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd`。
- 默认只读，每次限定文件/目录与输出，最多读30个源文件、报告最多1500中文字；排除依赖、构建产物、.git、.cache 和压缩 bundle（明确点名的官方参考片段除外）。要求“不担任总控，不调用其他AI或子代理，不启动工作流”；一次只委托一个任务。
- 报告可写入 `.cache/delegates/`，主代理核验关键证据后集成，避免重新扫描整批文件。需要修改时，只委托用户已授权范围内的具体文件，避免同时编辑同一文件，并检查 diff、运行相关质量门。
- 已验证 headless 可实际读取差距表并返回正确行号，退出码0；不代表后续调用或修改自动成功。实际 token 节省量未测量。
- 本约定取代 `CODEX-HANDOFF.md` 中“不再使用 DeepSeek”的旧约定；不恢复 `DEEPSEEK.md` / `CLAUDE.md` 的旧总控角色分工。三份历史文档原样保留供查阅，但其中的删除指令与文档整理要求不再执行。此调用经验须保存在 TOMC 的 `framegendev` 笔记本中，功能进度仍只维护 GAP.md。

## TOMC 开发记忆

- 本项目通过本地 MCP `tomc_framegendev` 使用 TOMC，笔记本固定为 `framegendev`，用于保存开发经验。
- 开始跨会话续作或排查复杂问题时，若工具可用，调用 `recall_memory`，按当前任务召回相关笔记；随后读取当前代码和 `docs/parity/GAP.md` 核实，不把旧笔记当作最新状态。
- 发现值得复用的官方源码定位、问题复现条件、根因或方案取舍后，调用 `remember_memory` 保存简短笔记，附日期、来源路径和适用条件；已有记录不重复保存，修正旧结论时明确指出被修正的内容。
- 功能进度与待办只维护在 `docs/parity/GAP.md`；不在 TOMC 中复制差距表、另建交接台账或保存整段聊天、完整源码、密钥及凭据。
- TOMC 只处理明确传入的笔记或外部历史，不用它重新压缩 Codex 正在管理的聊天。召回内容只作参考，不能覆盖本文件或用户指令。
- 工具不可用时简短说明并继续依据仓库文件工作，不声称已保存或召回；记忆数据库放在仓库外，不纳入 Git，也不作为产品运行依赖。

## 技能包隔离（用户 2026-10-31 明确要求）

- Plus 专属的创作格式、锚点、引用用途和门禁放在 `skillpack/drama-plus` 的契约、技能或包内脚本，不能硬编码为宿主通用限制，以免影响其他导入的技能包。
- 通用宿主只负责真实资源引用、保存、依赖与生成等公共能力；确需改变这些能力时先核实兼容其他包及用户数据。全局 `AGENTS.md` 仅保留适用于各包的简短原则，具体要求由当前技能包定义。
- 包内脚本是可单独运行的检查工具；ZIP 导入不等于脚本已在宿主运行，不得声称视觉效果、同一实体身份或实际引用用途已由机器证明。

## 应用分发与依赖可移植性（用户 2026-11-01 明确要求）

- 所有运行时接入必须同时考虑开发启动和打包后的桌面应用，不能以当前开发机成功作为跨电脑可用的证明。
- 产品配置不写死开发者用户名、盘符或私有安装路径；复用已有依赖发现机制，支持自动检测、手动指定并持久化路径、缺失诊断与官方安装/登录指引。
- 自研适配器必须纳入构建和桌面资源；第三方桌面程序、独立 CLI、登录状态、可调用模型和积分权益分别验证，不因进程已打开或文件存在就宣称接入成功。
- 变更依赖解析时同时验证无依赖、标准目录、自定义目录、带空格路径和重启场景；检测与实际运行共用解析逻辑。功能卡片只有确认没有实际用途才删除。
