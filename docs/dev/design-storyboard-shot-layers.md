# 分镜层级设计：文档 / 组 / 镜，以及「30 秒的戏怎么真的生成出来」

> 2026-10-23。纯设计讨论稿，不含代码改动。结论在第 0 节，证据在第 1、2 节，方案在第 3 节。
> 触发原因：EP001 分镜写成「组01 = 30 秒、组02 = 46 秒」，用户在生成视频素材里只能选到 10 秒，
> 进无限画布又因为正文没被解析成字段而「不知道要画什么、搭什么工作流」。

## 0. 结论先说

1. **《EP001｜分镜》这篇文档 = 一集**（AI 漫剧第 1 集，120–150 秒），不是整部剧，也不是一个镜头。
2. 现在系统里**只有一级可生成单元**：`H2 = 组 = 一个 reel = 一次视频生成`。
   所以「30 秒的组里包 3 个 8 秒的镜」这种两级结构，**当前代码表达不了**——缺的是「镜」这一级，不是写法问题。
3. 有两条路：**方案 A 不动代码**（H2 直接切成可生成镜，今天就能出片）；
   **方案 B 补上「镜」这一级**（H2=组、H3=镜，符合直觉但要改前后端）。方案 C 是 B 的低成本实现捷径。
4. 画布之所以空，是因为我的正文是 markdown 表格 + 镜头落点，不是解析器认识的
   `景别/视角/运镜/动作/台词` 或 ```` ```video ```` 里的 `visual/audio` 字段。

## 1. 当前层级：谁对谁（代码证据）

| 层级 | 在系统里是什么 | 证据 |
| --- | --- | --- |
| 文档 | **一集**。剧集时间线按 `documentId` 取 | `GET /workspace/episodes/{documentId}` → `HandleGetEpisodeTimelineState`（"文档关联的剧集时间线"） |
| 文档 H2 | **组 = 一个 reel = 一次视频生成** | `services/server/internal/service/generation/storyboard_video_resources.go`：`storyboardVideoLaneSections()` 只收 `heading.level == 2`；`storyboardVideoReelsFromDocument()` 一 H2 一 reel |
| 组的提示词 | 整节 markdown 原样变成 `prompt` | 同文件 `storyboardVideoPrompt()`（只剔除 `<!-- section-id -->`、媒体行、`PLACEHOLDER`） |
| 文档 H3 | **不存在**。资源与章节解析都只认一级 | 前端 `apps/workspace/src/domains/documents/lib/sections.ts:23` `documentSectionHeadingLevel = 2`；后端 `document_resources.go` `levelDocumentResourceSections(sections, level)` 精确匹配单个层级 |
| 批量生成 | **一批共用一套参数** | `BatchGenerationSettings.params: Record<string, unknown>`，一次对话框一个 `duration` |

官方模板长这样（说明「组」本来就是 10 秒级的东西）：

- 新建分镜组的模板：`apps/workspace/src/domains/episode/lib/storyboard-reels.ts:17` →
  `## 第 01 组 总时长：00:10` + `景别/视角/运镜/动作/台词`
- 给 agent 的示例：`apps/workspace/src/domains/agent/lib/document-runtime.ts:177` →
  `## 第 01 组 总时长：00:10` + ```` ```video `` `start/end/visual/audio` ``` ``

## 2. 为什么「大镜头包小镜头」现在做不出来（三个断点）

**断点 1｜生成单元太大。** 生成以 reel（= H2）为单位，一个 reel 一次请求、一个 `duration`。
组 30 秒 → 参数最长 10 秒，必然装不下；46 秒更不可能。

**断点 2｜组内的镜在画布里不存在。** `apps/workspace/src/domains/episode/lib/storyboard-shots.ts`：
`shots: [parseShotSection(section.title, section.markdown)]` —— **每节恒定只产出 1 个 shot**。
所以画布一个 lane 只能有一个镜头摘要，组内的第 2、3 镜根本没有承载位。

**断点 3｜正文形态不被解析。** 画布节点数据是
`EpisodeCanvasNodeData { title, subtitle, body, shots, references, source, videoUrl, status }`，
`body`/`shots` 来自 `parseShotSection()`；它认的是
`景别 / 视角 / 运镜 / 动作 / 台词` 或 ```` ```video `` → `start/end/visual/audio`。
我写的是 6 列表格 + 「镜头落点」+ 一串 `@[标题](mention://…)`，字段一个都没对上 →
进画布只剩标题，正文是空的，自然「不知道要画什么」。

## 3. 三种调整方案

### 方案 A：一镜一个 H2（零代码，今天可用）

```
## 第 07 组 总时长：00:08

**景别**：中近景　**视角**：过肩　**运镜**：固定
**动作**：林小满把拉链拉到一半停住，手在包底停住，捏住一层硬挺的纸边。
**台词**：王瑞华：掏出来。
@[林小满](mention://…)
```

- **每个 H2 直接可点「生成视频素材」**，时长 8–10 秒，落在模型上限内；
- 画布每个 lane 都有完整正文与引用；
- **叙事层级靠命名维持**：`第 07 组`～`第 10 组` 都属于「场 8 讲台上」，可在标题里写
  `## 第 07 组 总时长：00:08（场8-1）`——但组号仍必须从 01 连续编，否则分组去重会乱
  （`storyboardVideoGroupNumberPattern` 按 `第 N 组` 归并）。
- 代价：一个 30 秒的戏变成 3–4 个平级 H2，父子关系只剩约定，没有结构。

### 方案 B：组(H2) → 镜(H3) 两级（目标态，需改代码）

```
## 组01 升旗台（30 秒 · 3 镜）
### 镜1 08s 大全景｜雨后操场，队伍散开
```video
start: 0
end: 8
visual: …
audio: …
```
### 镜2 14s 双人中景｜周雨桐追上王瑞华
…
```

- 生成粒度下沉到 H3（一镜一次请求）；
- 画布 lane = H2 组，`shots` = 组内多个镜；生成对话框按镜列项、按组合并展示；
- 需要动的位置：
  1. `storyboardVideoLaneSections()` 由「只收 level==2」改为「组 + 其下镜」；
  2. `levelDocumentResourceSections()` / `documentSectionHeadingLevel` 从「写死一级」改为可传层级；
  3. `parseStoryboardShots()` 由「每节 1 shot」改为「每节 N shot」；
  4. 生成对话框与批量提交：item 粒度 = 镜，`assetTitle` / 分组展示；
  5. 兼容：旧文档 H2 下没有 H3 时按「1 组 = 1 镜」处理（**无损**，旧数据照常可生成）。
- 代价：M–L，跨前后端；收益是「设计直觉」和「数据结构」终于一致。

### 方案 C：H2=组，正文用多段 ```` ```video ```` fence（B 的实现捷径）

一个 H2 里放 3 段 fence，`start/end` 首尾相接、合计 = 组时长；解析器按段产多 shot，
生成时按段拆成多个 item，产物都挂同一个 reel（`StoryboardVideoReel.Videos []` 本来就允许多个产物）。

- 改动比 B 小（主要是解析 + 提交拆分），画布立刻有多个 shot；
- 限制：批量参数只有一套，**同组内各段必须同规格**（都 8 秒或都 10 秒）；
- 适合先让画布「活过来」，再补 H3 的编辑体验。

### 推荐

**B 作为目标态，A 作为过渡**；C 是 B 的第一步（先让一节产出多镜），可以单独先做。

## 4. 文档语义对照（回答「这个文件到底代表什么」）

| 你的疑问 | 答案 | 是否跨集 |
| --- | --- | --- |
| 《EP001｜分镜》是什么 | **一集**（第 1 集，120–150 秒）的分镜 | 不跨集，一集一篇 |
| 里面的 H2 是什么 | **组**，一次生成单元 | — |
| 组里的小镜头 | 现在**没有层级承载**（方案 B 的 H3 就是它） | — |
| 《角色册》《场景册》《道具册》 | **跨集共用的设定册**（书级），一实体一 H2 | 全季复用 |
| 《立项书》《60 集逐集总表》 | 项目级参考（reference） | 全书 |

一句话：**剧本按集、分镜按集、角色/场景/道具册按企划（跨集）**。
所以「分镜文档里有很多小镜头」是必然的——它装的是一整集，而不是一个镜头。

## 5. EP001 现状需要怎么改（只在设计层面）

- 现在：9 组 / 138 秒 / 一个 H2 里 3 个镜（8+14+8）→ 不可生成。
- 方案 A 下：拆成 **15 个镜 × 8–10 秒**（约 135 秒），每镜一个 H2、标题带总时长、正文 `景别/视角/运镜/动作/台词`、每镜自己带 @ 引用。
- 剧本那篇不动：场次是剧本的层级，分镜只按「可生成镜头」切。

## 6. 需要你拍板的三件事

1. **目标态选 A 还是 B**：长期就用「一镜一 H2」（A，零代码），还是把「组→镜」做进系统（B）？
2. **组号编法**：全集连续（`第 01…第 15 组`），还是按场分段（场 1 = 组 01–03）？
3. **一集一篇分镜是否固定**：以后会不会出现「一集拆 2 篇分镜」？现在系统按 doc+section 归并，一集一篇最稳。
