# 交接：文档自动化流水线 / Skills

> 范围：只覆盖「文档自动化流水线」技能与相关自动化环节。
> 状态：**现象已确认，根因未定位，未改任何代码。**
> 记录日期：本次会话。

## 1. 用户报告的现象

原话：「文档自动化流水线 的技能经常只有角色」

经选项确认，具体是指：**跑流水线只抽出角色，场景和道具没生成。**

不是指技能文件缺失，也不是指技能清单界面看不到，也不是指技能文档写得偏角色。

## 2. 技能本体（已核对，完整且对称）

唯一文件：`packages/instructions/pkg/pack/builtin/assets/skills/document-automation.skill.md`
frontmatter：`name: document-automation`、`title: 文档自动化流水线`

它定义四个环节，角色／场景／道具在三处都是并列的：

| 环节 | 内容 | 引用的子技能 |
| --- | --- | --- |
| 1 抽取实体 | 剧本 H2 场次 → 角色册／场景册／道具册新增的 H2 实体与设定文本 | `screenplay-writer`、`character-writer`、`scene-writer`、`prop-writer` |
| 2 批量出图 | 实体 H2 正文 → 每个实体的参考图与主图 | `character-image` / `scene-image` / `prop-image` + `image-prompt-standard` + `image-generation` |
| 3 生成分镜 | 剧本场次 + 第 2 步参考图 → 分镜册 H2 镜头组 | `storyboard-writer` |
| 4 批量出片 | 分镜镜头组 + 引用参考图 → 每组视频 | `video-generation` |

`packages/instructions/pkg/pack/builtin/assets/skills/` 下共 14 个技能文件，上述 6 个子技能**全部真实存在**：

```
character-image  scene-image  prop-image  image-prompt-standard
character-writer scene-writer prop-writer screenplay-writer
storyboard-writer image-generation video-generation novel-writer
auto-mention-resolver document-automation
```

**所以「只有角色」不是缺技能文件导致的。**

## 3. 流水线状态模型（前端唯一事实源）

`apps/workspace/src/domains/documents/lib/automation-stages.ts`

- 环节状态：`not_started` / `queued` / `generating` / `succeeded` / `failed`
- 类别语义三种：`catalog` → 产出 image、`sequence` → 产出 video、`source` → 不产出媒体
- 关键函数：`automationKindForCategory()`、`automationProfileForCategory()`
- 该文件里**不含「角色」这类实体概念**，只描述「一个章节实体在流水线上的位置」

## 4. 文档类别（对称）

`apps/workspace/src/domains/documents/lib/categories.ts`

6 个类别：`screenplay`(剧本) / `character`(角色) / `scene`(场景) / `prop`(道具) / `storyboard`(分镜) / `reference`(资料)

其中 `character`、`scene`、`prop` **三者都是 `resourcePanel: "catalog"`**，配置完全对称。

文档由用户显式创建（`NewDocumentDialog` 选类别），代码里没有「新建项目自动生成哪几册」的模板 —— `category: "character"` 之类只出现在测试夹具中。

## 5. 真实数据核查（决定性，推翻了初始假设）

项目 `project-bf24706571b44627`（娶错娘嫁错郎），
`GET /api/v1/projects/{projectId}/workspace/documents` 返回 **4 篇文档，四册齐全**：

| category | 文档标题 | H2 | H3 | section-id | 正文长度 |
| --- | --- | --- | --- | --- | --- |
| screenplay | 娶错娘嫁错郎 | 12 | 42 | 12 | 12248 |
| scene | 娶错娘嫁错郎·场景册（第一集出场） | 3 | 0 | 3 | 2152 |
| character | 娶错娘嫁错郎·角色 | 4 | 0 | 4 | 1860 |
| prop | 娶错娘嫁错郎·道具册（第一集出场） | 4 | 0 | 4 | 1923 |

结论：**场景册和道具册都存在，而且各有 3 / 4 个带 section-id 的 H2 实体，不是空壳。**

所以「只抽出角色」也**不是缺文档**导致的。

对照：当次批量生成只提交了 4 个角色参考图（沈知夏、春杏、徐氏、沈万川），而场景册 3 个实体、道具册 4 个实体一个都没进批次。

## 6. 已排除的原因

1. 不是技能文件缺失 —— 6 个子技能全在。
2. 不是文档缺失或为空 —— 场景册 3 个实体、道具册 4 个实体都在。
3. 不是类别配置不对称 —— character/scene/prop 三者同为 catalog。
4. 不是前端环节状态定义的问题 —— 状态模型里没有实体类别概念。

## 7. 未验证的怀疑点（下一步要查的）

**怀疑 A（最可能）：环节 2 那行 `/` 被模型读成三选一。**
原文是 `` `character-image` / `scene-image` / `prop-image` ``。中文语境里 `/` 既可读作「都要」也可读作「按情况选一个」。如果模型按后者理解，就会挑最典型的一类（角色）走完，场景和道具被跳过。环节 1 的「必须装载」列同样是并列写法，存在同样歧义。

**怀疑 B：批次是按「文档」还是按「全项目」组装，需要查清。**
当次只跑了角色参考图，需要确认批次组装逻辑（`apps/workspace/src/domains/generation/lib/section-automation-run.ts`、`section-batch-requests.ts`）是遍历所有 catalog 文档，还是只取了当前打开的那一册。如果只取当前文档，用户停在角色册上跑，就只会出角色 —— 这能完整解释「经常只有角色」。

**怀疑 C：实体抽取是否只写了角色册。**
即环节 1 是否真的往场景册／道具册写了新 H2，还是只补了角色册。场景册／道具册现有的 3 / 4 个实体可能是用户手写的，而非流水线产出。需要对比创建时间或查看 agent 运行记录来确认。

**怀疑 D：`resourcePanel: "catalog"` 的三册是否被统一遍历。**
`automationProfileForCategory` 是按单篇文档类别取 profile 的（入参是 `document.category`），天然是「一篇文档一次」粒度。如果编排层没有把同项目的三册聚合成一个 run，就会表现为「跑到哪册算哪册」。

## 8. 建议的下一步（按顺序）

1. 读 `section-automation-run.ts` 与 `section-batch-requests.ts`，确认批次是「按当前文档」还是「按项目全部 catalog 文档」组装 —— 优先排除怀疑 B / D。
2. 若确认是按单篇文档组装，那就是产品设计层面的缺口：需要决定「一条龙」是跨册聚合跑，还是逐册跑并由 UI 明确告知用户当前只跑哪一册。
3. 若确认是 `/` 歧义，改技能文案为明确的「三类各做一遍」，不要用 `/` 分隔。
4. 怀疑 C 需要 agent 运行记录或文档创建时间才能判定。

## 9. 约束提醒

- 第 1–8 节全是只读排查，未改代码。
- 改技能文案属于改 `packages/instructions` 资产，需要重新构建并重启后端才生效，且会影响所有项目的自动化行为。
- 功能进度只更新 `docs/parity/GAP.md`，本文只作为排查交接记录。

## 10. 用户追问「H3 是做变体以前说没说过」的结论

**说过，而且是用户本人参与定的，有明确书面记录。**

- `docs/parity/DOCUMENT-RESOURCE-MODEL.md` 定死三层模型：文档（一册设定集，容器）/ H2（一个实体）/ H3（该实体的变体）。**不是**一实体一文件。
- 同文档记录了用户当时的原话顾虑：「那我要不要把创建的一个文件当作一个道具或者一个角色……我担心的是道具很多，比如丹药，不同丹药就很多，那么要创建很多文件了」。当时的结论是：不用一实体一文件，「册 + H2 实体 + H3 变体」已经是最省事的结构，且服务端解析、批量上限、锚点身份都是围着它设计的。
- 三个出图 skill 都写死了这条：
  - `character-image.skill.md:24`「该段落下的三级标题（`###`）= 该角色的变体（时期、状态、服装、视图）」
  - `scene-image.skill.md:22`「= 该场景的变体（时间、天气、季节、角度、损毁状态）」
  - `prop-image.skill.md:22`「= 该道具的状态变体（完整、破损、激活、旧化、不同规格）」
  - 三者都追加了「不得把变体另开成二级标题」，并写明了后果（关系丢失、清单虚高）。
- 同文档第 1516 行还有一处重要更正记录：H3 = 变体**只对实体册成立**；分镜的 H3 是镜头、剧本的 H3 是场内动作，属于序列成员而非变体，不能被同一套「切换变体」UI 处理。

## 11. 代码侧的缺口：H3 变体根本进不来

技能已经写对了，卡住的是代码——层级被写死成常量：

- 前端：`apps/workspace/src/domains/documents/lib/sections.ts:23` → `export const documentSectionHeadingLevel = 2;`
- 后端：`services/server/internal/service/document/document_resources.go:214` → `levelDocumentResourceSections` 只保留 `section.headingLevel == level`，H3 被**静默丢弃**，不报错。

`docs/parity/DOCUMENT-RESOURCE-MODEL.md:1052-1054` 早就预警过这个坑，原文：「缺口 2：层级是常量，不是声明……一旦 agent 用 H3 排布角色，`levelDocumentResourceSections` 会**静默返回空数组**，表现为「文档里明明写了角色，资源栏却是空的」，而且不报错。这类静默为空最难排查。」

真实数据印证：project `project-bf24706571b44627` 三册 H3 **全部为 0**（character H2=4/H3=0、scene H2=3/H3=0、prop H2=4/H3=0），说明变体能力从来没被真正用起来过。

**结论：这不是 skills 的问题，要做的是文档里第 1298 行那条「层级声明化」（按类别声明实体层级与变体层级），不是改技能。**

## 12. 本次实际改动（skills 侧）

只改了 `packages/instructions/pkg/pack/builtin/assets/skills/document-automation.skill.md`，针对「只抽出角色」的歧义：

1. 环节表第 1 行：把 `screenplay-writer`、`character-writer`、`scene-writer`、`prop-writer` 的并列写法改成「以及三个写作 skill **各自对应一类实体**」。
2. 环节表第 2 行：把 `` `character-image` / `scene-image` / `prop-image` `` 的斜杠并列（易被读成三选一）改成「按实体类别装载对应的出图 skill：角色用 `character-image`、场景用 `scene-image`、道具用 `prop-image`；三类都叠加 `image-prompt-standard` 与 `image-generation`」。
3. 新增小节「### 三类实体都要做，不是三选一」，写明：缺册/缺实体要向用户说明缺哪一类，不许用角色顶替也不许默默跳过；某一类确实无新增要明确写「道具本集无新增」；汇报进度按类别给数量，只报总数会让人误以为只做了角色。
4. 完成检查加一条：「角色、场景、道具三类都处理过，没有只做角色；跳过某一类时已写明原因」。

第 14 行与 `image-prompt-standard.skill.md:11` 的同类斜杠写法属于「引用说明」而非执行指令，语义由「每类的」限定，本次未动，避免过度改动。

验证：`go test ./packages/instructions/...` 全部 ok（cmd/mediago-pack、pkg/official、pkg/pack、pkg/pack/builtin、pkg/pack/codec）。

**生效方式**：`packages/instructions/pkg/pack/builtin/builtin.go` 用 `//go:embed assets` 把技能编译进二进制，改完必须重新构建并重启后端才生效，前端 HMR 覆盖不到。

## 13. 仍未解决的问题

「只抽出角色」的机制尚未完全钉死。本次改的是技能文案层面的歧义（怀疑 A）。仍未验证的：

- **怀疑 B**：批次是按「当前打开的文档」还是「项目全部 catalog 文档」组装。若只取当前文档，用户停在角色册上跑就只会出角色。要读 `apps/workspace/src/domains/generation/lib/section-automation-run.ts` 与 `section-batch-requests.ts`。
- **怀疑 C**：现存场景/道具实体是流水线抽出的还是用户手写的，需对比创建时间或运行记录。
- **怀疑 D**：`automationProfileForCategory` 入参是单篇文档 category，粒度天然「一篇一次」，编排层有没有把三册聚合成一个 run。

下一步应优先验证怀疑 B，它能完整解释「经常只有角色」。

---

## 14. 2026-10-23：`MISSING_CREDENTIAL` 根因、五份文档实测与两个新缺口

### 14.1 现象与结论

用户跑流水线时整轮失败，报错为：

```
dsh: MISSING_CREDENTIAL: llm-pi-ai: no credential for provider route "sub2api";
its profile resolves SUB2API_API_KEY, which is not set …
```

证据：`<workspace>/.mediago-drama/logs/acp-2026-10-23.log` 06:50:22 / 06:52:12 两条，`acp prompt failed`，
命令行是 `…\runtime\agents-20261021\dsh\dsh-acp.exe`，cwd 为 `projects/project-91cba810cb16568c/work`。

**结论：不是流水线代码问题。** 链路为 后端 → `dsh-acp.exe`（ACP）→ `dsh --profile headless` → `llm-pi-ai` 解析
provider `sub2api` 的 `apiKeyEnv` 失败，turn 在第 2 秒就退出，四个环节一个都没开始。

### 14.2 复现与非根因排除

- 把 `~/.dsh` 的 profiles 与 `.credentials.yaml` 复制到工作区，用 `DSH_HOME=<副本> dsh --profile headless` 跑，
  **复现同一错误**：与应用无关。
- 同一条命令加上环境变量 `SUB2API_API_KEY`，**正常返回**：Key 本身有效。
- 只保留 `refs.SUB2API_API_KEY` 的最小凭据文档、以及故意写坏的凭据文档，**都仍报同一错误且没有加载报错**：
  说明这份 build 的 headless 运行并不把 `~/.dsh/.credentials.yaml` 的 `refs` 当作有效来源，
  **手改该文件无效**，必须用 Models 页面写，或走进程环境变量。
- 因此修复方式（已验证）：**启动后端前导出 `SUB2API_API_KEY`**，`dsh-acp` 子进程继承；
  `dshacp.CLIRunner.environ()` 会剥掉继承的 `DSH_*`，只补 `DSH_PROFILE`/`DSH_HOME`，不会把父会话的 profile 带进去。

### 14.3 实测产出（project-91cba810cb16568c 雨过天晴 EP001）

| 类别 | 文档 | 结构 |
| --- | --- | --- |
| screenplay | 雨过天晴·EP001 剧本 | 9 场，3798 字，结尾落在卡点句 |
| character | 雨过天晴·角色册（EP001 出场） | 5 个 H2 实体（林小满/周雨桐/郑可/王瑞华/江野） |
| scene | 雨过天晴·场景册（EP001 出场） | 4 个 H2 实体（升旗台/讲台区/座位区/后门过道） |
| prop | 雨过天晴·道具册（EP001 出场） | 7 个 H2 实体（信封/记账本/钥匙串/收据摞/书包/圆珠笔/铅笔盒） |
| storyboard | EP001｜分镜（雨过天晴） | 9 组镜头（合计 138 秒），46 处 `mention://` 引用 |

`POST /workspace/sections/reconcile` 后，剧本 + 三册 + 分镜共 34 个 active section，`/workspace/resources`
能按类别解析出角色/场景/道具/分镜资源。

写作口径（本轮定下，后续沿用）：
- 实体册**只用 H2**，不写 H3 变体（H3 目前会被后端静默丢弃，见 §11）；
- 每册开头写「册口径」，每个实体固定「身份/功能 + 外形锚点（生图用） + 本集依据」，锚点段跨集复用不改；
- 分镜每组末尾给「引用」段，直接写 `@[标题](mention://<documentId>/<sectionId>)`，出片时即参考图来源。

### 14.4 两个新缺口（本轮实测遇到，未修）

1. **单轮输出截断**：`deepseek-v4.1-flash` 一次只写约 1000 字（EP001 剧本首轮只到场 1 + 一行占位注释），
   且最后一轮把工具调用标记（`<thinking>` / 参数块）当正文吐出来，`turn_end` 却是 `completed`。
   → 需要流水线层做「章节补写」循环（检测正文是否到达要求体量，未达则自动续写），而不是靠人再发一条「继续」。
2. **workspace 全接口死锁**：第二轮 agent 运行结束后，`/workspace/documents`、`/workspace/state`、
   `/workspace/resources` 对**所有项目**都超时，而 `/projects` 正常；日志在 07:23:43 之后不再写新行；
   重启后端即恢复。指向文档服务的互斥锁被某个未返回的调用长期占用，需要加超时或单飞。
</parameter>
</parameter>
<parameter name="justification">将本轮根因与实测记录追加到既有交接文档（只增不删）。</parameter>
</invoke>
