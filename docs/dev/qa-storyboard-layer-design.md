# 分镜层级设计问答录（一问一答 + 我的理解）

> 2026-10-24 整理。记录一次关于「分镜为什么生成不出来、层级怎么设计、skill 怎么补」的完整问答。
> 每条都包含：你的问题原意 → 我的理解 → 代码证据 → 结论。
> 配套文件：[分镜层级设计稿](design-storyboard-shot-layers.md)、[全自动流水线验收话术](test-prompt-autopipeline.md)。

---

## 背景：这次争论的起点

交付 EP001 五份文档后，分镜册写成了「组01 升旗台（合计 30 秒）」这种结构，里面 8+14+8 三个镜头；组02 甚至写到 46 秒。用户在生成视频素材里发现最长只能选 10 秒，于是整条链路卡住。

---

## 问 1：这些文档是你直接在我项目里建的吧？我在 app 里跟 agent 聊，它也能生成吗？能达到这个标准吗？

**我的理解**：你在问两件事——(a) 五份文档到底是谁做的；(b) app 内的 agent 是否具备同等产能，如果不具备，差在哪。

**答**：不是同一个来源，必须说清楚，否则后面全是错的判断。

| 文档 | 谁写的 | 实际过程 |
| --- | --- | --- |
| EP001 剧本 | app 里的 agent（dsh + flash 模型） | 第一轮只写到「场1 + 一行占位注释」（约 1000 字就停），补发一条「继续」才写完；最后一条回复还把工具调用标记当正文吐出来 |
| 角色册 / 场景册 / 道具册 / 分镜册 | 外层 agent（我） | 读剧本全文 → 自定骨架 → 写 → 用真实 sectionId 拼引用 → 回读校验并修 |

**结论**：agent **能生成，但达不到这个标准**。原因不是「模型笨」，而是四个具体缺口：

1. 单轮输出被截断（约 1000 字），长文档必然中途停，且状态仍报 `completed`；
2. 结构是「自定」的——`character-writer.skill.md` 原文写着「结构自定…不要套固定字段」；
3. 会编 ID——分镜的 @引用 一旦编错就全断，我这次 46 处全可解析是因为 ID 由我从 API 读回；
4. 没有验收环节——写完就交，没人检查体量、字段、锚点。

---

## 问 2：一个镜头里可能是大镜头（30 秒），里面包 8 秒 / 10 秒 / 12 秒的小镜头，但 AI 生成最长 10 秒（或以后改 30 秒），所以我这个分镜拆分不合理。怎么调？

**我的理解**：你要保住的不是「组」这个层级，而是「大镜头包小镜头」这个**叙事结构**；卡的是一旦进到执行层（生成对话框 / 画布），那个 8 秒的子镜根本没有落点。

**答**：这不是「拆分不合理」，是**层级缺了一级**。代码事实：

- `services/server/internal/service/generation/storyboard_video_resources.go:123` → `return heading.level == 2`：只有二级标题会被当成一个 `reel`；
- 一个 reel = 一次视频请求 = 一个 `duration`，`storyboardVideoPrompt()` 把整节 markdown 原样当提示词；
- `apps/workspace/src/domains/episode/lib/storyboard-shots.ts` 里 `shots: [parseShotSection(...)]`：**每节恒定只产出 1 个 shot**。

也就是说：组 30 秒 → 系统理解成「一个 30 秒的镜头」，参数最长 10 秒，必然装不下；组里第 2、3 镜在系统里**没有任何承载位**。

**结论**：要么把「组」拆平（一镜一个 H2），要么给系统补上「镜」这一级（H2=组、H3=镜）。

---

## 问 3：那 46 秒的第二个镜头怎么办？进画布又没有正文，我不知道画什么、搭什么工作流。

**我的理解**：这是两个独立问题——时长装不下（执行问题），以及进画布后信息丢失（数据传递问题）。第二个更致命，因为画布是精修的地方。

**答**：画布之所以空，是因为正文形态不被解析。

- 画布节点数据：`apps/workspace/src/domains/episode/lib/canvas-graph.ts` 的 `EpisodeCanvasNodeData { title, subtitle, body, shots, references, source, videoUrl }`；
- `body` / `shots` 来自 `parseShotSection()`，它只认这些字段：`时长`（或 `时间`）、`运镜`、`视角`、`景别`、`动作`（或 `画面`/`描述`），其余行进 `prompt` 与 `body`；
- 我上一版写的是 6 列 markdown 表格 + 「镜头落点」说明段 + 一串 `@[标题](mention://…)` → **字段一个都没对上**，画布节点只剩标题。

**结论**：每个镜头必须写成可解析的字段行（见文末「最终设计约定」），并且每个镜头自己带 @引用，画布才拿得到 reference。

---

## 问 4：《EP001｜分镜（雨过天晴）》这个文件，对应的是漫剧的一集吗？分镜的 H2 到底什么级别？不像电视剧的一集那样好理解。

**我的理解**：你不清楚文档层级的语义——文档是什么、H2 是什么、为什么一集会有这么多 H2。

**答**：文档 = **一集**。

- 证据：`GET /workspace/episodes/{documentId}`（`HandleGetEpisodeTimelineState`，「返回文档关联的剧集时间线状态」）——剧集时间线是按文档取的；
- 所以 H2 不是「集」，而是**该集内部的一次生成单元**；
- 「一集里有很多 H2」是必然的：它装的是一整集 120–150 秒，不是一镜。

语义对照表：

| 层级 | 是什么 | 跨集吗 | 例子 |
| --- | --- | --- | --- |
| 文档 | 一集（120–150 秒） | 不跨集，一集一篇 | EP001｜分镜 |
| H2 | 一次生成单元（现在的「组」，建议改称「镜」） | — | 镜07 08s｜讲台上·拉链 |
| H3 | 现在被静默丢弃，不参与任何解析 | — | （不要用） |
| 角色/场景/道具册 | 跨集共用的设定册（书级） | 全季复用 | 雨过天晴·角色册 |
| 立项书 / 60 集总表 | 项目级参考（reference） | 全书 | 雨过天晴 立项书 |

---

## 问 5：哪来的 C 方案？当前批量生成图片用的是 H2 吧？如果分镜改用 H3，两边就不统一了，你怎么想？

**我的理解**：你在质疑两件事——C 方案是不是我凭空造的；以及「生成单元所在层级」不能一边 H2 一边 H3。

**答**：

1. **C 方案撤回。** 它是我从数据结构反推的：`StoryboardVideoReel.Videos []` 允许一个 reel 挂多个产物，加上 ```` ```video ```` 有 `start/end`，我就想「一个 H2 里放多段 fence」。但官方模板里**一个 H2 只有一个 fence**，界面上也没有任何地方能编辑多段——属于自造格式，不作数。
2. **你记的没错，图片批量生成就是 H2。** `document_resources.go:13` → `documentResourceDefaultHeadingLevel = 2`，第 95、211 行都按这个常量过滤；分镜 reel 也是 `level == 2`。**两边本来就共用同一条规则：H2 = 章节锚点 = 一个可生成单元。**
3. **所以 H3 的代价不是「改两处」，而是把一条规则变成一张映射表。** 需要跟着改的消费者：

| 消费者 | 现在 | 分镜改 H3 后 |
| --- | --- | --- |
| `documentResourceDefaultHeadingLevel` | 常量 2 | 要变成 `category → level` |
| 分镜 reel 解析 | `level == 2` | `level == 3` |
| 前端 `documentSectionHeadingLevel`（sections.ts:23） | 常量 2 | 同上函数 |
| 画布 `parseStoryboardShots` | 每节 1 shot | 每节 N shot |
| 资源栏 / 章节锚点 / @引用解析 | 全部按 H2 | 分镜 H3、其他 H2 分叉 |
| agent skill「一实体一 H2」 | 统一 | 分镜例外 |

**漏一处就是静默失效**（H3 现在连报错都没有，直接被丢掉）。这正踩在项目「唯一事实源」的红线上。

**结论**：**采用 H2，不引入 H3，也取消「组」这个概念。**

---

## 问 6：组取消之后怎么组织才好看？

**我的理解**：你不想用「组」这个词，但分镜毕竟是十几个镜头，需要一眼能看出分块和进度。

**答**：用**镜号 + 场景标签**做视觉分组，不新增层级：

```
## 镜07 08s｜讲台上·拉链
## 镜08 10s｜讲台上·掏包
## 镜09 06s｜讲台上·空信封
## 镜10 08s｜后排·江野的手
```

- 连续镜号本身就有序列感，进度一眼可见；
- 竖线后写场景区域，连续几个同名自然形成视觉分块；
- 排序靠镜号；去重不受影响——`storyboardVideoReelDedupeKey()` 在标题不含「第 N 组」时回退到 `section:<sectionId>`，所以去掉「组」是安全的；
- 将来若真要「按场折叠」，把 `scene` 放进 sections 的 `metadataJson`（现在是 `{}`），由视图层折叠，**不动 markdown 层级**。

---

## 问 7：这不是拆分的问题，是你的分镜 skill / 全自动流有没有做好的问题，否则后期还会做成这样。给我话术，我自己建项目测。

**我的理解**：你要的不是「这一次改对」，而是「机制上不再跑偏」，同时要一段能立刻验证 agent 能不能自主达标的复制粘贴话术。

**答**：对，根子在两层：

1. **skill 文案层**：`storyboard-writer` / `document-automation` 里没有「一镜一 H2、≤10 秒、六字段、禁表格禁 H3」这些硬约束，模型每次自由发挥；
2. **执行校验层**：写完没人验，体量不足、字段缺失、出现 H3 都不会被发现。

可复制的话术已单独成文：[全自动流水线验收话术](test-prompt-autopipeline.md)（含一次跑完版、续跑版、5 条判定指标）。

**话术的作用是「替 skill 说话」**，测试结果有两种意义：

- 照话术能做对 → 证明规则可执行，直接原样写进 skill；
- 不提醒就做不到 → 确认是 skill 缺口，必须补文案 + 服务端校验兜底。

---

## 最终设计约定（本次结论，后续沿用）

1. **文档 = 一集**；分镜、剧本按集各一篇；角色/场景/道具册跨集共用。
2. **H2 = 一个可生成单元**，全项目唯一约定，不引入 H3，不引入「组」这一级。
3. **分镜**：一镜一个 H2，标题 `## 镜07 08s｜讲台上·拉链`，单镜 ≤ 10 秒，全集合计 120–150 秒，镜头 12–18 个。
4. **每镜正文六字段**（一个一行，缺字段等于画布拿不到信息）：

```
景别：中近景
视角：过肩
运镜：固定
时长：8秒
动作：她把拉链拉到一半停住，手在包底捏住一层硬挺的纸边。
台词：王瑞华：掏出来。
```

5. **禁表格、禁「镜头落点」说明段、禁 H3**。
6. **每镜自己带 @引用**（指向真实 sectionId），画布按节点取 reference。
7. **批量生成一批共用一套参数**（`BatchGenerationSettings.params` 只有一个 `duration`），所以同批镜头尽量同规格（全 8 秒或全 10 秒）。

## 待办（本轮未执行，需批准）

- [ ] `storyboard-writer.skill.md`：写入上面 3–7 条硬约束（含「禁表格/禁 H3/一镜一节」）。
- [ ] `document-automation.skill.md`：补「一次只写一个实体 → 写完自检 → 不达标续写」的生成纪律，避免单轮截断后误报完成。
- [ ] `character-writer` / `scene-writer` / `prop-writer`：把「结构自定」改成固定骨架（身份/功能/外形锚点/本集依据）。
- [ ] 服务端兜底校验（P1）：分镜 H2 数量与单镜时长上限、六字段齐备、出现 H3 即失败；校验失败带差异续写，而非直接报完成。

## 代码证据索引

| 事实 | 位置 |
| --- | --- |
| 分镜只有 H2 成为 reel | `services/server/internal/service/generation/storyboard_video_resources.go:123` |
| 整节 markdown 即提示词 | 同文件 `storyboardVideoPrompt()` |
| 无「第 N 组」时按 sectionId 去重 | 同文件 `storyboardVideoReelDedupeKey()` |
| 文档资源默认层级 = 2 | `services/server/internal/service/document/document_resources.go:13`（95、211 行调用） |
| 前端章节层级常量 = 2 | `apps/workspace/src/domains/documents/lib/sections.ts:23` |
| 画布每节只产 1 个 shot | `apps/workspace/src/domains/episode/lib/storyboard-shots.ts` `sectionToLaneSource()` |
| 画布节点数据结构 | `apps/workspace/src/domains/episode/lib/canvas-graph.ts` `EpisodeCanvasNodeData` |
| 官方分镜节模板（10 秒级） | `apps/workspace/src/domains/episode/lib/storyboard-reels.ts:17` |
| agent 分镜示例（visual/audio fence） | `apps/workspace/src/domains/agent/lib/document-runtime.ts:177` |
| 一批一套生成参数 | `apps/workspace/src/domains/generation/components/BatchGenerationSettingsDialog.tsx` `BatchGenerationSettings.params` |
| 文档 = 一集 | `GET /workspace/episodes/{documentId}` → `HandleGetEpisodeTimelineState` |
