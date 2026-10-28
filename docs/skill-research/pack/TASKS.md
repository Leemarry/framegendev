# 技能包任务板（drama-pro）

> 目标：交付一个**可导入的短剧技能包**，不修改现有 14 个内置技能。
> 每个任务都有「验收」一栏，做完就打勾并写证据。**未验收 = 未完成。**
> 状态：`未开始` / `进行中` / `已完成` / `阻塞`
> 实测证据统一记录在 [VERIFY.md](VERIFY.md)。

## 总览

| # | 任务 | 层 | 状态 |
| --- | --- | --- | --- |
| T1 | 包骨架 + manifest + 版本 | 包 | ✅ 已完成 |
| T2 | 8 个技能 SKILL.md | 包 | ✅ 已完成 |
| T3 | 声明式质量门 gates/*.json | 包 | ✅ 已完成 |
| T4 | 零依赖 CLI `bin/drama-gate.mjs` | 包 | ✅ 已完成 |
| T5 | 正例 + 反例 fixture | 包 | ✅ 已完成 |
| T6 | 构建脚本 + zip 产物 | 包 | ✅ 已完成 |
| T7 | 后端 zip 导入 API | 代码 | ✅ 已完成 |
| T8 | 导入后 `/` 菜单可见 | 代码 | ✅ 已完成 |
| T9 | MCP：`run_automation` 等工具 | 代码 | ✅ 已完成 |
| T10 | 自动化数据安全（PUT→按文档写） | 代码 | ✅ 已完成 |
| T11 | 文档与验收记录 | 文档 | ✅ 已完成 |

**当前可交付**：`skillpack/drama-pro/dist/drama-pro-1.0.0.zip`（52.6 KB，8 技能，33 道门）。
双击导入后，聊天框输入 `/` 即可看到 8 个 `drama-*` 技能。

## T1 · 包骨架 ✅

`VERSION` = 1.0.0；`manifest.json` 含 8 技能、gates 声明、entrypoints、requires。
验证：`node -e "...manifest.json..."` → `1.0.0 8`。

## T2 · 8 个技能 ✅

| 技能 | 解决 | 判据来源 |
| --- | --- | --- |
| `drama-bootstrap` | G1 没有剧本也能开工 | 自研（13 项一次问完 + 立项书 12 项） |
| `drama-novel-adapter` | G6 小说/聊天 → 剧本 | shuohao 分批 + 三栏 + 引用校验 |
| `drama-season-architect` | G5 反派升级/伏笔/全季 | 0xsline 四层反派 + zenstory 分集地图/交接 |
| `drama-hook-doctor` | G4 卡点钩子强度 | 0xsline 5 钩子 + zenstory 6 钩子 + 叠加规则 |
| `drama-entity-extract` | G3 不少角色 | 四分类判据 + 强制三类计数 |
| `drama-asset-bible` | G2 三册出图化 | 音色 / 空景可抠 / 状态变体 / 锚点派生 |
| `drama-storyboard-director` | G2 镜头衔接 | manju-laoli 五维衔接 + 禁止段界 + 节拍认领 |
| `drama-pipeline` | G3/G7 编排与分支询问 | 逐环节报数 + 按项隔离 + 中断上报 |

行数 96–145，均 <200；无跨技能硬依赖。

## T3 · 质量门 ✅

`gates/script.gates.json` 7 道、`storyboard.gates.json` 9 道、`outline.gates.json` 12 道、`entity.gates.json` 5 道，共 **33 道**。

## T4 · CLI ✅

`list` / `validate` / `checkup` / `stats`；退出码 0/1/2；`--json`、`--no-log`。
修复：分镜 `ep-duration` 回落到剧本 `targetSeconds`；`episodeSeconds` 支持 segments。

## T5 · 样例 ✅

正例 33/33 全过；反例 25 处失败全部可定位（含镜号/场次/字数/秒数）。

## T6 · 构建 ✅

```
node scripts/build-skillpack.mjs
→ 8 技能 / 26 文件 / 52.6 KB / sha256 d36dbff2...
```

ZIP 自实现（deflate + CRC32），固定时间戳可复现；解压后 CLI 可直接运行。

## T7 · 导入 API ✅

`POST /api/v1/skills/import`（multipart `file`）。

行为：解压 → 校验 → 创建/复用同名 **local** 包 → 逐个 `CreateInPack`（已存在则 `Save` 覆盖）→ 返回 `installed/updated/skipped/failed`。

安全：拒绝 `..` 与绝对路径、单文件 256KB、总量 8MB、条目 ≤200、未知文件回报 skipped。

实测：`installed=8, failed=0`。

## T8 · 菜单可见 ✅

`GET /api/v1/packs` 出现 `drama-pro (source=local, skills=8)`；`GET /api/v1/skills` 27 个，其中 8 个 `drama-*` 为 `source=user, pack=drama-pro`。

无需改前端：`/` 菜单读同一份 registry。

## T9 · MCP 工具 ✅

三个工具：`run_automation` / `get_automation_run` / `retry_automation_run`。

| 层 | 文件 | 内容 |
| --- | --- | --- |
| 契约 | `packages/mcp/pkg/mcp/automation.go` | 输入/输出类型 + `AutomationTools` 三个 `ToolDefinition` |
| 暴露 | `packages/mcp/pkg/mcp/tools.go` | 挂进 `AgentDocumentTools` |
| 注册 | `packages/mcp/internal/tools/v2/register.go` | `Dispatcher` 加 3 方法 + `registerAutomationTools` |
| 依赖 | `packages/mcp/pkg/server/store.go` | `AutomationStore` 并入 `DocumentServices` |
| 实现 | `services/server/internal/app/mcp/automation.go` | 内存 run 登记 + 后台 goroutine 跑 engine |
| 接线 | `services/server/internal/app/mcp/document_server.go` | `SetAutomationBaseURL(serverOrigin(BridgeURL))` |

要点：
- **base URL 不硬编码**：`serverOrigin` 从 `BridgeURL` 取 `scheme://host`，端口只有一个事实源；取不到时返回 `ErrAutomationUnavailable`，而不是打到错误的地址。
- **立即返回**：`run_automation` 只启动 goroutine 并返回 `runId`，agent 回合可以立刻结束，不用原地轮询。
- **重试不重复花钱**：`retry_automation_run` 用同一 target 重跑，已成功的条目仍是 `succeeded`。
- **run 里只有 id 和状态**，不含文档正文，可安全打印。

验收（实测）：

```
go test ./services/server/internal/app/mcp/ -run 'TestServerOrigin|TestAutomationTarget|TestRunAutomation|TestAutomationOutput|TestGetAutomationRun' -v
→ 6 个测试全 PASS（serverOrigin 4 子用例 / target 映射 / 无 baseURL 拒绝 / 无 routeId 拒绝 / 阶段计数 / 未知 run 报错）

go test ./packages/mcp/pkg/server/
→ ok，工具清单断言含 run_automation、get_automation_run、retry_automation_run（共 12 个文档工具）
```

## T10 · 数据安全 ✅

`ExtractEntities` / `BuildStoryboard` 改为逐文档 `PATCH`，404 时 `POST`；不再 `PUT /workspace/state`（会整体替换工作区）。
删除死代码 `putJSON` / `workspaceStatePath` / `workspaceStateRequest`；测试加 `wholeStateWrites == 0` 回归断言。

## T11 · 文档 ✅

本文件 + [VERIFY.md](VERIFY.md)（实际命令与输出）+ [../01-分析.md](../01-分析.md) 等研究文档。

## 依赖关系

```
T1 → T2 → T3 → T4 → T5 → T6          （包，全部完成）
T7 → T8                              （导入链，全部完成）
T10 → T9                             （都已完成）
T11 最后
```
