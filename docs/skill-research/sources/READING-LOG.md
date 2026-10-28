# 语料阅读记录（GitHub skill 全量）

> 目的：把 914 个文件过一遍并留痕，避免"读过了但忘了"。
> 机器索引：[INDEX.md](INDEX.md)（877 行，逐文件：路径 | H1 | 前 3 个 H2）

## 一、覆盖情况（诚实口径）

| 项 | 数量 |
| --- | --- |
| 文件总数 | 914 |
| `.md` | 873 |
| `.mjs` | 21 |
| `.json` | 20 |
| 已建索引 | 873 个 md 全部 |
| **全文精读** | 见下表「精读」列 |
| **结构级过目**（标题 + H2 + 首段） | 其余全部 |

两种口径分开写，不混。**结构级过目 ≠ 读完**，只够判断"这篇有没有我要的东西"，不够抄细节。

## 二、八个仓库的定位与取舍

| 仓库 | 文件 | 定位 | 我采纳什么 | 我不采纳什么 |
| --- | --- | --- | --- | --- |
| `0xsline/short-drama` | 10 | 微短剧剧本方法论 | 5 类钩子、四层反派、节奏曲线、爽点矩阵、付费卡点 | 平台合规清单（国内平台专用） |
| `A-cat-with-carrots/OnlyShot` | 35 | 精细化 IP 创作 + 即梦出图 | 分镜图工业级 prompt、Ref 图工艺、视觉一致性 SOP、反套路检测 | 市场情报/红果数据（时效性强） |
| `djyy1031/ai-comic-drama-director-skills` | 85 | 漫剧导演语言资产 | 摄影语言库、镜头功能库、场景状态账本、表演资产 | 过细的题材包（用不上） |
| `lixiaoxiao9888-create/manju-laoli-skill` | 143 | 多引擎拆分（资产/战斗/分镜/质检…） | **引擎拆分方式**（一个引擎一件事）、分镜引擎、质检引擎 | 玄幻/海外等垂直引擎 |
| `mengxiujie/ManjuForge` | 79 | 漫剧铸造流水线 | 伏笔引擎、角色关系图、AI 执行版分镜字段、镜头运动指南 | 竞品调研存档（只是资料） |
| `suihe1/short-drama-production` | 66 | 制片合同式流水线 | 审批门、交接合同、QC、`production.json` 契约思想 | H3/CompShare 具体 API |
| `xixihhhh/ai-short-drama-skill` | 77 | Dramake：短剧生产 skill | 连续性与转场、导演镜头节奏、预算与质量模式、QA 模板 | 英文镜像（重复内容） |
| `zenstory-ai/drama-skills` | 308 | 技能库 + 评测集 | 分集地图、集间交接、钩子叠加、评测方法 | `.agents/`、`evaluations/` 里的样例数据 |

## 三、精读过的篇目与结论

| 文件 | 结论（一句话） | 落到哪 |
| --- | --- | --- |
| `shuohao/skills/novel-to-script/SKILL.md` | 小说转剧本要**分批**（20 章一批）+ 三栏拆解 + 引用校验，不能一口气吞 | `drama-novel-adapter` |
| `shuohao/skills/script-format/SKILL.md` | 剧本格式：场次标题 + 动作 + 台词三段，台词有字数上限 | `script.gates.json` |
| `shuohao/skills/storyboard/SKILL.md` | 分镜按**节拍**切，不是按秒切；每拍必须有人认领 | `storyboard.gates.json` |
| `0xsline/references/hook-design.md` | 5 类钩子 + 每集结尾必须留门 | `drama-hook-doctor` |
| `0xsline/references/villain-design.md` | 四层反派：小反派→中层→幕后→终局，每层要有独立动机 | `drama-season-architect` |
| `0xsline/references/rhythm-curve.md` | 单集微结构：前 5 秒钩、30 秒转折、结尾悬念 | `script.gates.json` |
| `0xsline/references/satisfaction-matrix.md` | 5 大爽点类型，缺爽点的集要打回 | `outline.gates.json` |
| `0xsline/references/opening-rules.md` | 前 5 秒定生死，6 种开场模板 | `drama-hook-doctor` |
| `0xsline/references/paywall-design.md` | 付费卡点位置规划（第几集开始收） | `outline.gates.json` |
| `0xsline/references/genre-guide.md` | 13 种题材的爽点/雷点对照 | 参考，未直接落 |
| `0xsline/SKILL.md` | 创作状态追踪 + 参考资料索引的组织方式 | 包结构 |
| `0xsline/references/compliance-checklist.md` | 红线/灰区清单 | **不采纳**（平台专用） |
| `A-cat-with-carrots/README.md` | 全流程阶段划分（市场→IP→架构→剧本→分镜→批判→修订） | 流水线阶段设计 |

## 四、结构级过目的关键篇目（待精读）

按"对 drama-plus 的价值"排序，下一步优先精读：

1. `A-cat-with-carrots/references/storyboard-frame-industrial.md` —— 分镜图工业级 prompt
2. `A-cat-with-carrots/references/ref-prompt-industrial.md` —— Ref 图工艺（**和大头/三视图最相关**）
3. `A-cat-with-carrots/references/visual-consistency-sop.md` —— 视觉一致性
4. `A-cat-with-carrots/references/storyboard-craft.md` —— 分镜 + 镜头清单
5. `ManjuForge/references/anime_storyboard_template.md` —— 动漫分镜模板
6. `ManjuForge/references/knowledge_base/ai_execution_fields.md` —— AI 执行版分镜字段
7. `ManjuForge/references/camera_movement_guide.md` —— 镜头运动
8. `suihe1/references/storyboard-view.md` —— 多格图片故事板
9. `suihe1/references/director-storyboard-handoff.md` —— 导演包→技术分镜交接
10. `xixihhhh/skills/dramake/references/continuity-and-transitions.md` —— 连续性与转场
11. `xixihhhh/skills/dramake/references/directing-camera-and-pacing.md` —— 镜头与节奏
12. `djyy1031/skills/ai-cinematic-directing-assets/references/camera-grammar-library.md` —— 摄影语言库
13. `djyy1031/skills/ai-cinematic-directing-assets/references/shot-function-library.md` —— 镜头功能库
14. `manju-laoli/sd-storyboard-engine/` —— 分镜引擎（8 文件）
15. `manju-laoli/sd-qc-engine/` —— 质检引擎（8 文件）
16. `zenstory-ai/drama-skills/skills/` —— 分集地图 / 集间交接

## 五、重复与噪声（不必逐篇）

| 类型 | 数量（约） | 处理 |
| --- | --- | --- |
| `.en.md` 英文镜像 | 60+ | 与中文同源，只读中文 |
| `evaluations/` 评测数据 | 52 | 只取方法，不读样本 |
| `examples/` 成片样例 | 48 | 只取结构，不读内容 |
| 竞品调研存档 | 8 | 事实性资料，不进技能 |
| `.github/` 模板 | 10+ | 无关 |

## 六、下一步

- 精读上面 16 项，把结论补进第三节；
- 每个结论必须落到「哪个技能 / 哪道门」，落不下去的标"仅参考"。
