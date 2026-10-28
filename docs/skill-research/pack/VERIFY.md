# 验收记录（VERIFY）

> 每条都是**实际执行过的命令与真实输出**，不是"预期"。
> 环境：Windows / PowerShell / Go 1.x / Node 18+，仓库 `E:\AI\framegendev`。

## T1 包骨架 ✅

```
node -e "const m=require('.../manifest.json'); console.log(m.version, m.skills.length)"
→ 1.0.0 8
```

## T2 八个技能 ✅

```
drama-asset-bible             104 行    5924 B
drama-bootstrap               135 行    5889 B
drama-entity-extract           96 行    5302 B
drama-hook-doctor             101 行    5335 B
drama-novel-adapter           145 行    7173 B
drama-pipeline                 98 行    5388 B
drama-season-architect        115 行    7008 B
drama-storyboard-director     125 行    6884 B
共 8 个技能
```

全部 <200 行；frontmatter 含 `name/title/description/group/document_category`；无跨技能硬依赖。

## T3 质量门定义 ✅

```
node bin/drama-gate.mjs list
→ script 7 道 / storyboard 9 道 / outline 12 道 / entities 5 道，共 4 组 33 道
```

门用 `check` 名引用 CLI 实现；未知 check 会在启动时报错（不会静默通过）。

## T4 零依赖 CLI ✅

`validate` / `checkup` / `stats` / `list` 四个子命令；退出码 0/1/2。

**修复的真实缺陷**：分镜的 `ep-duration` 原来在分镜文档里找 `targetSeconds`（不存在），改为回落到剧本那一集；同时 `episodeSeconds` 增加 segments/cuts 分支。

## T5 正例 + 反例 ✅

**正例全部通过：**

| 文件 | 结果 |
| --- | --- |
| `examples/good/script.json` | 7 通过 / 0 失败 |
| `examples/good/storyboard.json`（带 script） | 9 通过 / 0 失败 |
| `examples/good/entities.json` | 5 通过 / 0 失败 |
| `examples/good/outline.json` | 12 通过 / 0 失败 |
| **合计** | **33 / 33** |

**反例全部被拦，且可定位（共 25 处失败）：**

| 文件 | 失败数 | 样例详情 |
| --- | --- | --- |
| `bad/script.json` | 6 | `第 1 集 场 2「郑可」不在本场人物里`；`第 1 集 16.3s / 目标 120s` |
| `bad/storyboard.json` | 6 | `E1-1#1 7s（允许 2–5s）`；`第 1 集 场 1 第 2 拍没人认领`；`E1-1#1 同框 4 人，未写拆解说明` |
| `bad/entities.json` | 3 | `缺 场景（角色 1 / 场景 0 / 道具 1）`；`「记账本」缺尺度参照` |
| `bad/outline.json` | 10 | `lead 6 人，允许 1–5`；`第 1–10 集之间空档 9 集`；`角色「周母」没有任何一集用到` |

## T6 构建 + zip ✅

```
node scripts/build-skillpack.mjs
→ ✓ 校验通过：8 个技能
  ✓ 打包 26 个文件
  ✓ dist/drama-pro-1.0.0.zip
    大小 52.6 KB
    sha256 d36dbff276db241ee420883193ae0b2711ed745b0abe52f04c8fbfe81da25851
```

ZIP 自己实现（deflate + CRC32），零依赖、固定时间戳（同一份源产出同一 sha256）。

**解压回归**：

```
Expand-Archive → drama-pro/{bin,examples,gates,scripts,skills,manifest.json,NOTICE.md,README.md,VERSION}
技能数：8
关键文件：全部 OK
解压后跑门：9 通过 / 0 失败
```

## T7 导入 API ✅

`POST /api/v1/skills/import`（multipart，字段 `file`）。

实测上传 `drama-pro-1.0.0.zip`：

```
packId = drama-pro
installed = 8
  + drama-asset-bible  (资产设定集)
  + drama-bootstrap  (立项引导)
  + drama-entity-extract  (实体抽取)
  + drama-hook-doctor  (钩子诊断)
  + drama-novel-adapter  (小说/聊天改编)
  + drama-pipeline  (流水线编排)
  + drama-season-architect  (全季结构)
  + drama-storyboard-director  (分镜衔接)
failed = 0
```

**安全边界**（`import.go`）：拒绝 `..` 路径穿越、拒绝绝对路径、单文件 256KB、总量 8MB、条目 200、不再使用的文件回报 `skipped` 而不是静默丢弃。

单元测试 7 个用例全过，含：路径穿越被拒、无 SKILL.md 被拒、超大文件被拒、references 追加、重复导入转为更新、坏技能不阻断好技能。

## T8 导入后聊天可用 ✅

```
GET /api/v1/packs
  drama-pro    source=local    skills=8
  builtin      source=default  skills=14
  bazong-...   source=local    skills=5

GET /api/v1/skills
  总数 27
  drama-* 8 个，全部 source=user、pack=drama-pro
```

技能本就在 registry 里，`/` 菜单读同一份数据，**无需改前端**。现有 14 个内置技能一个字符都没动。

## T10 数据安全 ✅

`ExtractEntities` / `BuildStoryboard` 不再调用 `PUT /workspace/state`（该接口整体替换工作区，会删掉 payload 里没有的文档），改为逐文档：

```
PATCH /api/v1/projects/{id}/workspace/documents/{documentId}
   └─ 404 → POST /api/v1/projects/{id}/workspace/documents
```

- 新增 `httpStatusError` 携带状态码，`upsertDocument` 据此分支；
- 删除死代码 `putJSON` / `workspaceStatePath` / `workspaceStateRequest`；
- 测试加重回归断言：`wholeStateWrites` 必须为 0。

```
go test ./services/server/internal/service/automation/  → ok
go test ./services/server/internal/service/skill/       → ok
go build ./services/server/...                          → exit 0
go vet  (三个改动包)                                     → exit 0
gofmt -l (五个改动文件)                                  → 空
```

## T9 MCP 工具 ✅

三个工具已注册并可调用：`run_automation` / `get_automation_run` / `retry_automation_run`。

**工具清单断言**（`packages/mcp/pkg/server`，测试要求工具数量与名字完全一致）：

```
go test ./packages/mcp/pkg/server/
→ ok
文档工具共 12 个，新增：
  run_automation
  get_automation_run
  retry_automation_run
```

**逻辑单测**（`services/server/internal/app/mcp/automation_test.go`）：

```
go test ./services/server/internal/app/mcp/ -run 'TestServerOrigin|TestAutomationTarget|TestRunAutomation|TestAutomationOutput|TestGetAutomationRun' -v
--- PASS: TestServerOriginStripsBridgePath (4 子用例)
--- PASS: TestAutomationTargetMapsEntitiesAndShots
--- PASS: TestRunAutomationRefusesWithoutBaseURL
--- PASS: TestRunAutomationRefusesMissingRouteId
--- PASS: TestAutomationOutputCountsStages
--- PASS: TestGetAutomationRunUnknownRunFails
```

覆盖的真实行为：
- `serverOrigin("http://127.0.0.1:8090/api/v1/internal/agent/spawn")` → `http://127.0.0.1:8090`（端口不硬编码，来自 BridgeURL）；
- 相对路径/空值不猜，直接拒绝；
- 没有 base URL 时 `run_automation` 报 `automation requires a reachable server base URL`，不会打到错误地址；
- 没有 `routeId` 时拒绝启动（避免提交到未确认的生成路线）；
- 阶段计数正确：成功 1 / 失败 1 / 排队 1，失败原因原样带回（`provider timeout`）；
- 未知 runId 报错，不返回空壳。

**质量门**：

```
go build ./services/server/... ./packages/mcp/...   → exit 0
go vet   （mcp/automation/skill 四组包）              → exit 0
gofmt -l （七个相关目录）                             → 空
```

**已知环境问题（与本次改动无关）**：`services/server/internal/app` 的 `TestDevelopmentDocsRoutes` 失败，报 `swagger document missing GET /api/v1/agent/backends/{id}/health`。原因：`.cache/server-swagger/swagger.json` 生成于 2026-10-23 22:01，而 `HandleBackendHealth` 是工作区里**未提交**的新增（`git show HEAD:` 里没有该函数）；重新生成需要联网下载 `swag@v1.8.12`，本机网络不通。本次改动未触碰该 handler。

## 结论

- **技能包本体：完成并验证**（8 技能 / 33 门 / 正反例 / zip / 导入 / 可用）。
- **数据安全修复：完成并验证**。
- **MCP 自动化工具：完成并验证**（注册 + 6 个逻辑用例）。
- **剩余**：`TestDevelopmentDocsRoutes` 的环境性失败（非本次改动引入），以及可选的前端「导入技能包」上传按钮。
