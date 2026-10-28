# 逐篇精读总表（873 篇）

> 每篇一行：文件 ｜ 讲了什么 ｜ 对系统有什么帮助 ｜ 处置（采纳/参考/忽略）。
> 覆盖：bench 803 篇 + shuohao 70 篇 = 873 篇，逐篇不合并。

## 0xsline-short-drama

| README.md | 技能包总览页：命令清单、集数配比、五维评分表 | 仅作包结构与参数速查，规则已在SKILL和references重复 | 忽略 |
| SKILL.md | 命令式工作流：状态文件+分集剧本模板+五维评分 | 可直接改写为drama-plus主提示词：状态机+分集输出模板+评分门 | 采纳 |
| references/compliance-checklist.md | 红线/灰区/题材雷区清单，配P0-P3处置与逐集自检表 | 可做生成后合规lint：红线即删、灰区改写、按P0-P3排序 | 采纳 |
| references/genre-guide.md | 13题材的受众/爽点/要素卡，叠加上限3与出海映射 | 作选材菜单与出海改写表；规则性弱，宜作背景资料 | 参考 |
| references/hook-design.md | 5类钩子及子模式，按阶段/题材配比并禁连用同型 | 可执行规则：每集钩子必填、同型间隔≥3集、卡点用最强钩 | 采纳 |
| references/opening-rules.md | 黄金5秒法则+6种开场模板+首集自检清单 | 首集硬门槛：前5秒冲突、30秒困境、首场不超3人 | 采纳 |
| references/paywall-design.md | 卡点位置/密度公式、5种卡点套路与5条禁忌 | 卡点=最强钩子+最高情绪可借用；付费墙本身不适用 | 参考 |
| references/rhythm-curve.md | 四段15/30/35/20节奏配比+单集三段时间结构 | 可写成节奏表生成公式：按百分比切段并校验高潮间隔 | 采纳 |
| references/satisfaction-matrix.md | 5类爽点公式、强度分级、分阶段密度与题材配比 | 可做爽点排布表：类型轮换、强度递增、密度分阶段 | 采纳 |
| references/villain-design.md | 四层反派出场时段、三段击败与三处伏笔模板 | 可执行：反派按集数比例登场，隐藏反派须预埋3处伏笔 | 采纳 |

## djyy-director

| .github/pull_request_template.md | PR模板：勾选影响范围与四条内容自检 | 仅协作流程，无短剧制作规则，不纳入包 | 忽略 |
| CHANGELOG.md | 按日期记录各技能版本与规则演进 | 规则来源可追溯，属背景资料 | 参考 |
| CONTRIBUTING.md | 四条贡献红线：不混时长、不凑时长 | 可转成审稿清单的四条内容红线 | 参考 |
| examples/README.md | 原创测试剧本、调用话术与七项预期检查点 | 提供提示词调用写法与验收点示例 | 参考 |
| README.md | 七技能分工、七步轻量流程与时长规则总览 | 全景索引，帮助划定模块边界 | 参考 |
| SECURITY.md | 敏感信息与私密报告的约定 | 与短剧制作无关的安全声明 | 忽略 |
| skills/ai-character-performance-assets/references/appearance-and-emotion-details.md | 情绪转眉眼肤色细节，禁止比喻直译 | 可执行的表情与局部外观提示词规则 | 采纳 |
| skills/ai-character-performance-assets/references/expression-action-library.md | 70条表情动作短句，按目标与强度选用 | 可直接做表情候选库与提示词片段 | 采纳 |
| skills/ai-character-performance-assets/references/output-contract.md | 表演方案字段：语言单元、节拍、状态继承 | 可落成结构化表演数据契约 | 采纳 |
| skills/ai-character-performance-assets/references/performance-system.md | 目标、阻碍、策略、节拍、潜台词五要素 | 表演设计检查表，可直接写成规则 | 采纳 |
| skills/ai-character-performance-assets/SKILL.md | 表演层职责、九步流程、语言单元与0.5秒开口 | 表演模块系统提示词蓝本 | 采纳 |
| skills/ai-cinematic-directing-assets/references/camera-grammar-library.md | 焦段、景别、运镜的选择条件与执行写法 | 摄影提示词模板，可直接复用 | 采纳 |
| skills/ai-cinematic-directing-assets/references/continuity-state-ledger.md | 状态账本：世界空间、画面空间、人物、摄影机 | 连续性数据模型，可直接建表 | 采纳 |
| skills/ai-cinematic-directing-assets/references/director-decision-review.md | 七项导演复核问题与五个对照案例 | 交付前语义复核清单 | 采纳 |
| skills/ai-cinematic-directing-assets/references/director-intent-and-scene-classification.md | 场景类型、剧情功能、战斗阶段诊断变量 | 分镜前置分类字段，可做路由 | 采纳 |
| skills/ai-cinematic-directing-assets/references/director-shot-representation.md | 中性导演镜头表示字段与组间转场签名 | 中间层 JSON 契约，可直接落地 | 采纳 |
| skills/ai-cinematic-directing-assets/references/domain-packs.md | 八类题材包的适用条件与禁用边界 | 题材路由表，按剧情条件加载 | 采纳 |
| skills/ai-cinematic-directing-assets/references/examples/confrontation-before-combat.md | 拔剑未交锋：只调对峙、不调交锋 | 演示题材包的条件判断 | 参考 |
| skills/ai-cinematic-directing-assets/references/examples/emotional-dialogue.md | 长台词拆多镜、逐字拼回与反应落点 | 长台词拆镜范例，可作验收对照 | 参考 |
| skills/ai-cinematic-directing-assets/references/examples/index.md | 三条导演案例的索引 | 仅导航，无规则内容 | 忽略 |
| skills/ai-cinematic-directing-assets/references/examples/supernatural-action.md | 异能因果链：来源、路径、反馈、余波 | 特效因果检查模板 | 参考 |
| skills/ai-cinematic-directing-assets/references/module-routing.md | 关键词召回后按条件核验的四步路由 | 可执行的路由算法与优先级 | 采纳 |
| skills/ai-cinematic-directing-assets/references/motion-vfx-causality.md | 动作九步因果链与特效六要素 | 动作与特效提示词规则 | 采纳 |
| skills/ai-cinematic-directing-assets/references/narrative-and-editing.md | 拍谁、谁先知道、为何此刻切的决策 | 视点与切点规则，可写进导演层 | 采纳 |
| skills/ai-cinematic-directing-assets/references/performance-library.md | 七通道降级表演库，供无模块时兜底 | 降级兜底提示词，非主路径 | 参考 |
| skills/ai-cinematic-directing-assets/references/photography-to-visible-language.md | 焦段、景别、机位、运动翻成大白话画面 | 术语转画面句式，最可复用 | 采纳 |
| skills/ai-cinematic-directing-assets/references/relationship-blocking-and-format.md | 双多人关系调度与横竖屏适配 | 站位与画幅规则 | 采纳 |
| skills/ai-cinematic-directing-assets/references/revision-engine.md | 旧版继承五类标记：锁定、保留、可改、失败 | 改稿状态模型，可复用 | 采纳 |
| skills/ai-cinematic-directing-assets/references/shot-function-library.md | 十二种镜头功能与删除合并条件 | 镜头存在理由检查表 | 采纳 |
| skills/ai-cinematic-directing-assets/references/visual-execution-vocabulary.md | 四层摄影表达与动作句法 | 提示词句法模板 | 采纳 |
| skills/ai-cinematic-directing-assets/SKILL.md | 导演层十二步流程、场景路由与质量底线 | 导演模块系统提示词蓝本 | 采纳 |
| skills/ai-comic-scene-assets/assets/gpt-web-scene-batch.template.md | 十张独立场景图的批次模板与变体表 | 生图批次模板，可套用 | 采纳 |
| skills/ai-comic-scene-assets/references/color-and-environment-variants.md | 全剧色卡、白天母资产与天气变体登记 | 场景一致性规则 | 采纳 |
| skills/ai-comic-scene-assets/references/examples/ancient-inn.md | 酒楼场景家族十图与提示词骨架 | 场景家族完整范例 | 参考 |
| skills/ai-comic-scene-assets/references/full-script-scene-modeling.md | 全文扫描、证据四级、场景家族与物件归层 | 场景资产建模规则 | 采纳 |
| skills/ai-comic-scene-assets/references/prompt-inheritance-and-production.md | 父到子生产顺序、锁定块与单图八段结构 | 提示词继承结构，可直接用 | 采纳 |
| skills/ai-comic-scene-assets/references/quality-and-versioning.md | 生图前后审核项与三种裁决 | 场景资产验收闸门 | 采纳 |
| skills/ai-comic-scene-assets/SKILL.md | 场景资产十步流程与五层资产层级 | 场景模块系统提示词蓝本 | 采纳 |
| skills/ai-shot-execution-continuity/references/appearance-and-emotion-details.md | 表演外观细则的检查版，与人物库重复 | 可作连续性校验项，内容已重复 | 参考 |
| skills/ai-shot-execution-continuity/references/execution-control.md | 单镜密封、第一帧、五类状态向量与修复锁 | 连续性检查字段表 | 采纳 |
| skills/ai-shot-execution-continuity/SKILL.md | 十二步镜头落地检查与 PASS 裁决 | 连续性模块提示词蓝本 | 采纳 |
| skills/ai-storyboard-asset-grounding/references/asset-evidence-and-spatial-grounding.md | 证据优先级与参考视角、世界坐标两级 | 资产核验规则 | 采纳 |
| skills/ai-storyboard-asset-grounding/SKILL.md | 成品资产逐项核验为锚定包的流程 | 资产接入模块蓝本 | 采纳 |
| skills/ai-storyboard-blocking-assets/SKILL.md | 每组一张站位图、复用判断与归档命名 | 站位图生产规则，偏工具操作 | 参考 |
| skills/make-ai-comic-drama/references/action-direction.md | 动作模块按条件调1-4个并判资产必要性 | 动作模块路由规则 | 采纳 |
| skills/make-ai-comic-drama/references/appearance-and-emotion-details.md | 表情外观细则第三次重复 | 重复内容，合并引用即可 | 参考 |
| skills/make-ai-comic-drama/references/approved-two-shots.md | 已批准两镜完整写法与0.2秒开口 | 提示词范本，可作 few-shot | 采纳 |
| skills/make-ai-comic-drama/references/asset-and-continuity.md | 人物、场景、道具资产清单与防穿帮表 | 资产字段入门清单 | 参考 |
| skills/make-ai-comic-drama/references/asset-folder-review.md | 资产文件夹扫描匹配与逐项内容审核 | 资产接入流程与四种结论 | 参考 |
| skills/make-ai-comic-drama/references/assets-and-camera.md | 母/子资产分层、十二机位与首尾帧默认0 | 资产与机位规则 | 采纳 |
| skills/make-ai-comic-drama/references/assets-and-image-prompts.md | 资产表四列、角色与道具三视图写法 | 生图提示词结构 | 采纳 |
| skills/make-ai-comic-drama/references/audits-and-state.md | 三轮审核与状态机、生产裁决条件 | 可执行质量闸门 | 采纳 |
| skills/make-ai-comic-drama/references/character-asset-prompt-layout.md | 女主角六格设定表固定模板与负面词 | 角色资产提示词模板 | 采纳 |
| skills/make-ai-comic-drama/references/data-contract.md | 项目目录与 JSON 字段：语言单元、分镜组 | 数据契约，可直接建 schema | 采纳 |
| skills/make-ai-comic-drama/references/directing-knowledge.md | 情绪强度、动作时间预算与知识条目字段 | 知识条目 YAML 结构 | 参考 |
| skills/make-ai-comic-drama/references/director-routing.md | 四层技能调用顺序与降级标记 | 多模块编排规则 | 采纳 |
| skills/make-ai-comic-drama/references/examples/continuity-and-assets.md | 同场景跨组用文字锚点衔接，不用首尾帧 | 跨组衔接范例 | 参考 |
| skills/make-ai-comic-drama/references/examples/continuous-dialogue.md | 三镜连续对白：双人、说话者、听者 | 连续对白提示词范本 | 采纳 |
| skills/make-ai-comic-drama/references/examples/index.md | 三条可执行案例的索引 | 仅导航 | 忽略 |
| skills/make-ai-comic-drama/references/examples/seedance-2.5-action-group.md | 动作模块按需调用与三镜编译示例 | 动作段提示词范本 | 参考 |
| skills/make-ai-comic-drama/references/full-project-workflow.md | 完整项目流程总纲：资产、审核、交付 | 全流程背景，轻量流程用不上 | 参考 |
| skills/make-ai-comic-drama/references/generation-audio-editing.md | 旧文件兼容入口，只指向新规则 | 无实质内容，仅跳转 | 忽略 |
| skills/make-ai-comic-drama/references/global-3d-prompt.md | 写实3D国漫全局固定段与局部覆盖规则 | 可直接复用的全局提示词 | 采纳 |
| skills/make-ai-comic-drama/references/global-live-action-period-prompt.md | 古装竖屏仿真人全局段与光影规则 | 另一风格的全局提示词 | 采纳 |
| skills/make-ai-comic-drama/references/model-seedance-2.0.md | 2.0单组最多15秒，不设最低组时长 | 模型时长参数规则 | 采纳 |
| skills/make-ai-comic-drama/references/model-seedance-2.5.md | 2.5单组最多30秒，同场优先25-30秒 | 模型时长与合组偏好规则 | 采纳 |
| skills/make-ai-comic-drama/references/novel-and-adaptation.md | 小说改剧本：心理转可见、语速估算 | 改编方法，可作前置步骤 | 参考 |
| skills/make-ai-comic-drama/references/novel-and-episode-cards.md | 分集卡十七字段与钩子、反转要求 | 分集卡模板 | 采纳 |
| skills/make-ai-comic-drama/references/prepared-asset-grounding.md | 有成品资产时的固定调用顺序 | 资产优先流程规则 | 参考 |
| skills/make-ai-comic-drama/references/production-execution.md | 七列生产表职责与逐镜写法 | 生产表与逐镜写法 | 参考 |
| skills/make-ai-comic-drama/references/project-contract.md | 旧文件兼容入口，只指向新规则 | 无实质内容，仅跳转 | 忽略 |
| skills/make-ai-comic-drama/references/prompt-contract.md | 分镜模板、六方职责表与六项交付检查 | 提示词交付主检查表 | 采纳 |
| skills/make-ai-comic-drama/references/prompt-format.md | 完整组栏目顺序与每镜写法细则 | 提示词格式规范 | 采纳 |
| skills/make-ai-comic-drama/references/prompt-only-storyboard-delivery.md | 只交分镜模式的文档结构与校验 | 轻量交付模式规则 | 采纳 |
| skills/make-ai-comic-drama/references/prompt-preflight.md | 轻量任务读取入口与交付检查清单 | 检查清单，避免串读 | 参考 |
| skills/make-ai-comic-drama/references/quality-gates.md | 分阶段检查项与常见失败修法 | 故障修复对照表 | 参考 |
| skills/make-ai-comic-drama/references/safety-and-rights.md | 内容转译、平台审核与版权记录 | 合规条款，可作发布前检查 | 参考 |
| skills/make-ai-comic-drama/references/scene-stability.md | 背景依据、动作路径、人物白名单 | 场景稳定与人物范围校验 | 采纳 |
| skills/make-ai-comic-drama/references/sound-design.md | 逐镜音效行、点缀音效与禁BGM | 声音提示词写法 | 采纳 |
| skills/make-ai-comic-drama/references/source-policy.md | 知识可信四档、冲突优先级与拒绝爆款公式 | 规则取舍与防套模板原则 | 采纳 |
| skills/make-ai-comic-drama/references/storyboard-and-cinematography.md | 分镜字段、轴线与运镜光线接续 | 入门分镜规范，较基础 | 参考 |
| skills/make-ai-comic-drama/references/story-planning.md | 选题、整季大纲与每集四问 | 上游故事策划，不涉分镜 | 参考 |
| skills/make-ai-comic-drama/references/universal-directing-and-style.md | 全风格共用导演逻辑，模型只带上限 | 风格无关的总则，可作主规则 | 采纳 |
| skills/make-ai-comic-drama/references/workflow.md | 十阶段工作流与闸门状态机 | 项目状态机，可建流程 | 参考 |
| skills/make-ai-comic-drama/SKILL.md | 主流程七步、合组规则与逐镜写法总纲 | 主系统提示词蓝本 | 采纳 |

## manjuforge

| .github/ISSUE_TEMPLATE/bug_report.md | Issue模板：复现步骤、环境、模型与已生成集数 | 仅工程协作表单，对创作规则无贡献 | 忽略 |
| .github/ISSUE_TEMPLATE/feature_request.md | Issue模板：使用场景、方案与替代方案 | 仅需求收集表单，无可执行内容 | 忽略 |
| CHANGELOG.md | 各版本变更流水，含规则修订与发布纪律 | 可查规则演进与踩坑修复史，作版本管理参考 | 参考 |
| CONTRIBUTING.md | 贡献指南：模板、风格、知识库改进与提交规范 | 工程协作流程，与短剧创作规则无关 | 忽略 |
| demo/README.md | 6集Demo索引：评分表与符号跨集演进对照 | 示范用符号与距离变化证明记忆机制有效 | 参考 |
| demo/第1集_完整版.md | 单集全量产出：剧本、碎片分镜、配音、提示词、自检 | 可作few-shot骨架，锁定输出字段与碎片粒度 | 采纳 |
| demo/第2集_完整版.md | 第2集：告发被拦，用空镜过渡时段并加字幕卡 | 示范跨时段过渡与行为否定加心理认可的写法 | 参考 |
| demo/第3集_完整版.md | 第3集：当众揭账爆发，附完整质量自检段 | 示范爆发集节奏与自检清单的落地格式 | 参考 |
| demo/第4集_完整版.md | 第4集：铺子被封后摆摊，植入第二条主线 | 示范第4集激活主线B与过渡集写法 | 参考 |
| demo/第5集_完整版.md | 第5集：上门推销，用空间距离推进关系 | 示范Show Not Tell：并肩走路替代表白 | 参考 |
| demo/第6集_完整版.md | 第6集：行会联营，个人冲突升级为势力对抗 | 示范第6集升级阵营对抗的写法 | 参考 |
| demo/伏笔表.md | 12根伏笔的完整生命周期表F001至F012 | 可作伏笔字段与健康度实例范本 | 参考 |
| demo/故事圣经.md | 四段式圣经实例：规则、弧光、母题、禁令 | 示范一页纸总纲如何摘要并指向细节文件 | 参考 |
| demo/角色档案.md | 4角色档案：身份不变量与状态变量分栏 | 示范锁死项与逐集变量的边界写法 | 参考 |
| demo/角色关系图.md | 关系矩阵加E1至E6事件时间线与信任值 | 示范关系阶段词与信任曲线的对齐 | 参考 |
| demo/剧情摘要.md | 滚动摘要：A/B主线进度、人物快照、压缩前情 | 示范每集同步记忆文件的更新格式 | 参考 |
| demo/世界观.md | 清河郡世界观：规则、势力、经济与硬约束 | 示范世界观硬约束如何限制生成内容 | 参考 |
| docs/install.md | 四平台安装步骤与一段输入输出示例 | 部署说明，无创作规则可吸收 | 忽略 |
| README.md | 定位、七文件记忆、Demo证据与检查器介绍 | 可借30秒了解加可验证证据表的包装结构 | 参考 |
| README_EN.md | 中文README的英文对照版 | 与中文版重复，无新增规则 | 忽略 |
| references/adapter-contract.md | 执行契约：建job、预览、确认、run四步闸门 | 可落地为生成前置确认与失败重跑规则 | 采纳 |
| references/anime_storyboard_template.md | 横屏分镜表模板与校园、战斗两例 | 字段模板可用，示例偏泛 | 参考 |
| references/camera_movement_guide.md | 运镜定义、情绪对照与景别配合表 | 基础词典，已被分镜规范覆盖 | 参考 |
| references/character_graph.md | 关系矩阵加时间线，信任曲线与阶段不跳级 | 可落地为关系状态与节奏检查规则 | 采纳 |
| references/competitive_analysis_notes.md | 与FeiFei脚本skill对比，催生Hook与心理库 | 说明钩子库来源，规则已在别处 | 参考 |
| references/competitive_dramaclaw_survey.md | DramaClaw拆解：风格锚点防污染、参考图锁身份 | 锚点只锁介质与完成度的规则可采纳 | 参考 |
| references/competitive_hellgrind_survey.md | Hell-Grind十阶段模板：不变量与状态变量 | 支撑角色档案二分与禁止变化清单 | 参考 |
| references/competitive_landscape_2026-10.md | 2026-10市场全景：三层格局与18条吸收点 | 机检、参考图、资产护照的补齐清单 | 参考 |
| references/competitive_seedance_survey.md | Seedance导演式提示词：语序与情绪承载 | 主体加可见动作语序已并入提示词模板 | 参考 |
| references/competitive_shanyin_survey.md | 山音2.0不可得的调研记录与结论 | 无可用规则，仅证明平台分发路径 | 忽略 |
| references/demo_case_study.md | 5集Demo基准：评分趋势与记忆验证数据 | 可作效果对照基线，非生成规则 | 参考 |
| references/douyin_platform_rules.md | 抖音规则：时长、前3秒、标题兑现、结尾三件套 | 平台硬规则，可写成发布前检查项 | 采纳 |
| references/emotion_color_guide.md | 情绪与色调、光影对照表及转换技巧 | 可作提示词色调词的取值表 | 参考 |
| references/evaluation_framework.md | 六维加权评分、各档标准与高频扣分项 | 可落地为自评打分表与返修门槛 | 采纳 |
| references/foreshadow_engine.md | 伏笔七型、状态机、发酵窗口与并发上限 | 可直接写成伏笔登记与回收校验规则 | 采纳 |
| references/hook_formula_library.md | 6型开篇Hook、4型结尾截断与平台适配 | 公式句可直接进提示词，按集型选钩子 | 采纳 |
| references/iterative_demo_workflow.md | 创作、评估、修复、同步循环与收益递减 | 流程顺序原则可复用，细节与SKILL重复 | 参考 |
| references/knowledge_base/ai_execution_fields.md | AI执行版七字段、时间轴与提示词模板规范 | 分镜表与提示词写法的直接落地规范 | 采纳 |
| references/knowledge_base/case_study/01_inception.md | 《盗梦空间》拉片：多层梦境色调与空间层级 | 多层世界可用色调加物理规则区分 | 参考 |
| references/knowledge_base/case_study/02_the_matrix.md | 《黑客帝国》拉片：双世界视觉与子弹时间公式 | 双世界切换的色调与镜头对照可借用 | 参考 |
| references/knowledge_base/case_study/03_spirited_away.md | 《千与千寻》拉片：日常细节与情绪节奏公式 | 用小动作和留白承载情绪的分镜法 | 参考 |
| references/knowledge_base/case_study/04_howl_moving_castle.md | 《哈尔的移动城堡》拉片：机械美学与变形魔法 | 变形段按蓄力、形变、定格三拍拆关键帧 | 参考 |
| references/knowledge_base/case_study/05_kiki_delivery.md | 《魔女宅急便》拉片：飞行韵律与成长弧线 | 任务线加小成就的治愈节奏 | 参考 |
| references/knowledge_base/case_study/06_your_name.md | 《你的名字》拉片：风景情绪与时空交叉剪辑 | 交叉剪辑与黄昏魔幻时刻的用法 | 参考 |
| references/knowledge_base/case_study/07_demon_slayer.md | 《鬼灭之刃》拉片：呼吸视觉化与刀光速度线 | 战斗特效分阶段与关键帧做法 | 参考 |
| references/knowledge_base/case_study/08_attack_on_titan.md | 《进击的巨人》拉片：巨大物压迫与立体机动 | 仰视与比例对比制造压迫的镜头法 | 参考 |
| references/knowledge_base/case_study/09_pantheon.md | 《万神殿》拉片：数字世界分屏与UI可视化 | 抽象概念视觉化参考，短剧用得少 | 参考 |
| references/knowledge_base/case_study/10_china_tales.md | 《中国奇谭》拉片：留白、符号化与东方含蓄 | 留白与意境可补古风镜头语言 | 参考 |
| references/knowledge_base/case_study/11_naza2.md | 《哪吒之魔童闹海》拉片：神话特效与反派立体化 | 反派动机与战斗之势的设计参考 | 参考 |
| references/knowledge_base/case_study/12_blade_of_the_guarded.md | 《镖人》拉片：硬派写实动作与留白刀光 | 少即是多的战斗分镜原则 | 参考 |
| references/knowledge_base/case_study/13_wushan_five_elements.md | 《雾山五行》拉片：水墨打斗与五行法术视觉化 | 战斗分阶段与特效文化根基的范例 | 参考 |
| references/knowledge_base/case_study_output/ep01_full_example.md | 《山海》EP01端到端：38碎片、资产清单、自检 | 可作分镜生成的完整few-shot样例 | 采纳 |
| references/knowledge_base/checklist/quality_checklist.md | 分镜十部分自检清单与1至5分评分表 | 检查项偏泛，与六维评估重复 | 参考 |
| references/knowledge_base/dictionary/shot_dictionary.md | 景别、运镜、角度词条与情绪镜头序列 | 可作术语取值表，避免自造词 | 参考 |
| references/knowledge_base/README.md | 知识库目录索引与各文件简介 | 仅目录页，无可执行内容 | 忽略 |
| references/knowledge_base/rules/split_rules.md | 剧本到场景到镜头：密度、时长、节奏公式 | 镜头数与单镜时长可量化执行 | 采纳 |
| references/knowledge_base/sound_design_layers.md | 四层声音体系、静默用法与音量比例 | 声音列可按四层图标直接填 | 采纳 |
| references/knowledge_base/theory/storyboard_theory.md | 分镜理论：镜头即句子、情绪曲线、节奏空间 | 理论框架可作解释层，非硬规则 | 参考 |
| references/knowledge_base/vertical_short_drama.md | 竖屏构图禁区、V系运镜与三段式节奏 | 9:16分镜的运镜与构图硬规则 | 采纳 |
| references/optimization-log-v1.2.md | v1.2重构日志：去重方法、脚本开发、发布惯例 | 文档瘦身与检查器开发方法可复用 | 参考 |
| references/platform_adaptation.md | 平台参数化：抖音、优酷、红果三档与迁移 | 先锁platform再套规则，避免错配 | 采纳 |
| references/psychological_triggers.md | 信息缺口、共鸣、认知负荷与四类情绪释放 | 每集缺口分级与释放节奏可执行 | 采纳 |
| references/shanhai_landscape_epic_mode.md | 横屏史诗专项：禁互动话术、不可逆代价表 | 长片向的代价与静镜头规则可借用 | 参考 |
| references/state_snapshot_guide.md | 每集状态快照：信任、地位、主线进度百分比 | 用数值验证剧情是否真推进 | 采纳 |
| references/story_bible.md | 故事圣经四段式加视觉母题表设计 | 一页纸总纲与每5集刷新规则 | 采纳 |
| references/strategy_and_positioning.md | 定位、卖点、六个月聚焦与诚实表述原则 | 产品叙事参考，无创作规则 | 参考 |
| references/style_guide.md | 六种风格在台词、分镜、节奏、锚点的差异 | 风格切换时的参数化调整表 | 采纳 |
| references/third_party_evaluation.md | 三集Demo第三方评分与四条关键洞察 | 行为否定加心理认可等手法可提炼 | 参考 |
| references/third_party_evaluation_ep4_6.md | 4至6集评估：信任曲线与联盟节奏警告 | 关系推进过快与一呼百应的反例 | 参考 |
| references/tianzuo_2026_runtime_patch.md | 优酷天作硬门槛与反注水、判废条件 | 反注水判定可作长剧时长校验 | 参考 |
| references/vibefilming-evaluation.md | VibeFilming评估：自动自审与Blocking来源 | 自审门禁与场景俯视图已被吸收 | 参考 |
| references/visual_symbol_patterns.md | 符号三模式：道具递进、习惯变体、台词升级 | 角色跨集符号的设计与频率规则 | 采纳 |
| SKILL.md | 主Skill：七记忆文件、四步流程、自检与发布 | 整套连载流程与门禁的母本 | 采纳 |
| templates/character_graph_template.md | 关系矩阵加事件时间线空白模板 | 关系数据化的最小字段集 | 采纳 |
| templates/character_template.md | 角色档案模板：不变量、状态变量、禁止变化 | 可直接作为人设结构化模板 | 采纳 |
| templates/foreshadow_template.md | 伏笔表模板：11字段、状态图例、健康规则 | 伏笔登记表可直接复用 | 采纳 |
| templates/plot_summary.md | 剧情摘要模板：A/B主线、快照、5集滚动 | 每集同步的记忆更新骨架 | 采纳 |
| templates/story_bible_template.md | 故事圣经四段式空白模板 | 总纲模板，含刷新记录 | 采纳 |
| templates/worldbuilding_template.md | 世界观模板：规则、经济、势力、禁止变化 | 通用空白表，需按题材裁剪 | 参考 |

## manju-laoli-1

| README.md | 套装总览：1总控+12子技能、六道前置锁、生产管线 | 提供技能分层与锁系统的总体架构参考 | 参考 |
| sd-asset-engine/references/character-portrait-templates.md | 写实/3D/2D立绘模板，四格板+声纹锚 | 角色一致性提词骨架，可做资产模板 | 采纳 |
| sd-asset-engine/references/continuity-and-crowd.md | 场景方向锁、道具单实例锁、群像调度 | 补跨镜连续性与群像资产缺口 | 采纳 |
| sd-asset-engine/references/prop-template.md | 道具四格设定图模板与命名延续规则 | 道具单实例与固定版式可复用 | 采纳 |
| sd-asset-engine/references/scene-grid-template.md | 九宫格场景图：1图9视角省素材槽 | 多机位场景图模板，省参考图名额 | 采纳 |
| sd-asset-engine/references/three-list-extraction.md | 从文本提取角色/道具/场景三清单 | 资产提取的结构化输入规范 | 采纳 |
| sd-asset-engine/SKILL.md | 五步资产流程+M0/M1/M2形态+接线单 | 资产阶段状态机与交付三件套 | 采纳 |
| sd-combat-engine/references/combat-cheatsheet.md | 摄影机行为锁、运镜流程、类型专库 | 打戏选镜速查，可做检索层 | 参考 |
| sd-combat-engine/references/combat-construction.md | 打斗四件套、五段节奏、六避坑 | 生成前先定动机与赌注 | 采纳 |
| sd-combat-engine/references/combat-intensity-guardrails.md | 激烈度下限：位移/接触/贴身占比 | 量化打戏不站桩，适合机检 | 采纳 |
| sd-combat-engine/references/combat-iron-laws.md | 铁律0~51：八步写作脑、受力、特效 | 大量可机检的硬规则库 | 参考 |
| sd-combat-engine/references/combat-rhythm-and-load-guardrails.md | IAU上限、镜内四拍、全身景别下限 | 单镜负载与节奏可量化校验 | 采纳 |
| sd-combat-engine/references/eight-sentence-masters.md | 八类自然句母版与语序公式 | 约束句式，去关键词堆砌 | 采纳 |
| sd-combat-engine/references/impact-frame-and-banlist.md | 冲击帧分级与战斗负面词库 | 打击感分级和负面词清单 | 参考 |
| sd-combat-engine/references/moves-library.md | 50招+法阵+角色卡+元素附录 | 玄幻招式素材，通用性低 | 忽略 |
| sd-combat-engine/references/presets-library.md | 20个打戏场景+5种视觉风格声明 | 场景与风格预设可做模板 | 参考 |
| sd-combat-engine/references/seedance-dual-engine.md | 2.0/2.5双档转译与写实修仙双轨 | 多模型版本写法分流参考 | 参考 |
| sd-combat-engine/references/spell-system.md | 法术五件套、三段时序、比例尺 | 玄幻大招参数模板 | 忽略 |
| sd-combat-engine/references/syntax-corpus.md | 27案例提炼六类句式与收束模式 | 提示词句法养料库 | 参考 |
| sd-combat-engine/references/tier-and-finisher-system.md | R1/R2/R3定档+终结技三幕 | 动作强度分档与路由 | 采纳 |
| sd-combat-engine/references/ultimate-array-library.md | 五套剑阵+法相五段式模板 | 大招场面节奏，题材过窄 | 忽略 |
| sd-combat-engine/references/vfx-rendering-mandate.md | 特效手绘化五手法与三层写法 | 治特效同质化的写法约束 | 参考 |
| sd-combat-engine/SKILL.md | 五步打戏流程与硬底线 | 打戏引擎编排参考 | 参考 |
| sd-decision-engine/references/context-mapping.md | E01~E15情境映射+80/15/5权重 | 把“用什么镜头”变成查表 | 采纳 |
| sd-decision-engine/references/emotion-anchor-table.md | 六列情绪锚点表，段级交接凭证 | 分镜前先钉情绪曲线 | 采纳 |
| sd-decision-engine/references/forbidden-zone-whitelist.md | 构图雷区A可解锁/B永禁双态 | 构图检查清单与负向约束 | 采纳 |
| sd-decision-engine/SKILL.md | 六步选型：切节拍→选ID→分权重→判雷区 | 决策层工作流可直接照搬 | 采纳 |
| sd-feed-engine/references/asset-mapping-and-rules.md | 图N编号、映射表、11条引用红线 | 素材引用与投喂顺序规则 | 采纳 |
| sd-feed-engine/references/engineering-language-cleanup.md | 工程语言→画面语言对照与剥离 | 投喂前清洗内部术语 | 采纳 |
| sd-feed-engine/references/feed-mode-and-gates.md | A/B/C输出模式+六道投喂闸门 | 发布前校验清单可直接落地 | 采纳 |
| sd-feed-engine/references/segment-continuity-strategy.md | 指针文件，内容已并入总控 | 无新增内容 | 忽略 |
| sd-feed-engine/SKILL.md | 九步投喂：映射→清洗→闸门 | 交付层流程骨架 | 采纳 |
| sd-jieshuo-engine/references/explainer-formulas.md | 三类解说爆款公式与情绪动线 | 解说赛道结构模板 | 参考 |
| sd-jieshuo-engine/references/history-visual-style.md | 时代锚四要素与历史视觉规范 | 历史题材防现代元素穿帮 | 参考 |
| sd-jieshuo-engine/references/narration-vo-script.md | 旁白4.5~6.5字/秒、钩子五式 | 旁白语速与声画信息差规则 | 参考 |
| sd-jieshuo-engine/SKILL.md | 赛道③解说流程与三类子类型 | 解说赛道规则集 | 参考 |
| sd-overseas-engine/references/evidence-and-authority.md | 四层证据、权限自述分离 | 事实与推断分层，防越权断言 | 参考 |
| sd-overseas-engine/references/language-contract.md | 14字段语言风格合同+三级状态 | 多语项目接口，暂不涉及 | 忽略 |
| sd-overseas-engine/references/north-american-english.md | 北美英语对白适配，禁中译英 | 海外本地化方法，暂不涉及 | 忽略 |
| sd-overseas-engine/references/overseas-platform-and-audience.md | T1故事/T2发行/T3制作三层分开 | 分层评估，标签不替代证据 | 参考 |
| sd-overseas-engine/SKILL.md | 赛道②海外剧流程与两轴对白 | 海外赛道规则集参考 | 参考 |
| sd-qc-engine/references/continuity-ledger.md | 人物/场景/时间轴三账+JSON模板 | 跨镜一致性台账可直接落地 | 采纳 |
| sd-qc-engine/references/editing-transition-gate.md | 四种镜头策略+15秒分段门 | 分段与转场硬约束 | 采纳 |
| sd-qc-engine/references/machine-check-manual.md | C1~C26/H1~H12机检清单 | 机检码体系可映射为校验器 | 采纳 |
| sd-qc-engine/references/post-music-sound-design.md | BGM Cue Sheet、搜索词、版权检查 | 声音后期交付模板 | 参考 |
| sd-qc-engine/references/rule-taxonomy-and-verdict.md | 规则三分类+四级裁决+三态 | 规则治理与冲突裁决机制 | 采纳 |
| sd-qc-engine/references/sound-design-template.md | 声音分层、电平、SOUND_PLAN模板 | 声音设计字段规范 | 参考 |
| sd-qc-engine/references/stage-acceptance-table.md | 六阶段验收，M/S/H校验三分 | 防“声称完成”的阶段门 | 采纳 |
| sd-qc-engine/SKILL.md | 四类质检触发与权威边界 | 质检引擎入口参考 | 参考 |
| sd-real-engine/references/camera-action-specs.md | 镜头五要素、空间两铁律、景别阶梯 | 分镜镜头规格检查表 | 采纳 |
| sd-real-engine/references/defense-evasion-rules.md | 防守三态溃败链+闪避大幅化 | 挨打方反应写法 | 参考 |
| sd-real-engine/references/impact-physics.md | 受力四层、空气动力、合规转译 | 写实打击感与合规替换 | 参考 |
| sd-real-engine/references/kinetic-chain-11.md | 11环动力链，重击完整推导 | 动作物理因果写法 | 参考 |
| sd-real-engine/references/martial-styles-extended.md | 各门派12式、镜头规则与禁忌 | 武学百科，超出通用需求 | 忽略 |
| sd-real-engine/references/multi-opponent-rules.md | 2~4人调度、三拍轮转、防分身 | 多人同场战斗规则 | 参考 |
| sd-real-engine/references/r1-combat-core.md | R1节拍弧、情绪拐点、开局收尾 | 写实打戏总纲 | 采纳 |
| sd-real-engine/references/real-fight-techniques.md | 真实搏击/国术/兵器招式体系 | 写实招式选型库 | 参考 |
| sd-real-engine/references/render-adapters.md | 七段式封装、时长预算、S5机检 | 投喂封装与时长核算 | 采纳 |
| sd-real-engine/references/storyboard-example.md | S1~S6写实格斗15s双版示例 | 端到端样例，可做few-shot | 采纳 |
| sd-real-engine/references/technique-combo-library.md | 突进/连招/呼吸帧/空间变化技法 | 拆招执行级弹药库 | 参考 |
| sd-real-engine/SKILL.md | 六步写实打斗流程与硬底线 | 写实打戏编排参考 | 参考 |
| sd-recon-engine/references/intel-card.md | 对标情报卡13字段与可迁移点 | 竞品采风结构化模板 | 参考 |
| sd-recon-engine/references/recon-evidence.md | 六条证据铁律，禁编造补全 | 事实与推断分离，防幻觉 | 采纳 |
| sd-recon-engine/references/source-ladder.md | T1/T1.5/T2信源分级与选源 | 检索可信度分级 | 参考 |
| sd-recon-engine/SKILL.md | 采风四步：定目标→选源→检索→落卡 | 采风流程骨架 | 参考 |
| sd-script-engine/references/dialogue-naturalization.md | 称呼四变量、撒碎屑四法、认症表 | 台词口语化改写方法 | 采纳 |
| sd-script-engine/references/episode-planning.md | 九遍分集规划+追看公式 | 分集节奏与留存设计 | 采纳 |
| sd-script-engine/references/external-script-polish.md | 外部剧本润色六件产出+回签 | 外部稿接入前置层 | 采纳 |
| sd-script-engine/references/roundtable-review.md | 五席圆桌、十维评分、六硬门 | 剧本评审可追溯机制 | 采纳 |
| sd-script-engine/references/six-stage-pipeline.md | 六阶段编剧链、门禁、两种模式 | 剧本主流程骨架 | 采纳 |
| sd-script-engine/references/source-registration.md | SOURCE_MANIFEST、角色扫描、删减审计 | 来源可追溯与改编审计 | 采纳 |
| sd-script-engine/references/story-bible-and-ip.md | 灵魂卡、关系矩阵、世界/人物锚卡 | 角色IP与圣经字段体系 | 采纳 |

## manju-laoli-2

| sd-script-engine/SKILL.md | 六阶段剧本链与五席圆桌审查 | 规则：剧本门控与来源裁决 | 采纳 |
| sd-storyboard-engine/references/p45-previs-storyboard.md | P4.5六问预演板与三级修订 | 写法：预演板六问与三级修订 | 采纳 |
| sd-storyboard-engine/references/plot-deduction-grid.md | 一景一图与3×3叙事格推演 | 模板：一景一图与3×3叙事格 | 采纳 |
| sd-storyboard-engine/references/scene-space-adaptation.md | S1–X场景景别上限与禁移 | 规则：S1–X景别上限与禁移 | 采纳 |
| sd-storyboard-engine/references/segment-linkage.md | 段缝旧文迁至总控的指针页 | 背景：仅指向段缝权威文件 | 忽略 |
| sd-storyboard-engine/references/short-drama-camera-system.md | 景别焦段机位四轴联动 | 规则：景别四轴联动与特写配额 | 采纳 |
| sd-storyboard-engine/references/shot-economy-and-acting.md | 省镜、面部稀缺与反应镜 | 规则：省镜、反应镜与台词拆镜 | 采纳 |
| sd-storyboard-engine/references/storyboard-sheet-template.md | 七态分格故事板与逐镜检查 | 模板：七态分格与逐镜检查 | 采纳 |
| sd-storyboard-engine/SKILL.md | 分镜继承调度且禁删台词 | 规则：台词不删与分镜继承边界 | 采纳 |
| sd-xuanhuan-engine/references/arsenal-moves-library.md | 11环动力链与兵器身法库 | 模板：11环动力链与招式库 | 采纳 |
| sd-xuanhuan-engine/references/arsenal-parameter-library.md | 写实/仙侠双轨招式参数 | 参数：双轨参数与版本翻译 | 采纳 |
| sd-xuanhuan-engine/references/camera-specs-15modes.md | 五规格15运镜与A–K套路 | 规则：五规格、15运镜与套路 | 采纳 |
| sd-xuanhuan-engine/references/character-scene-presets.md | 九角色卡与二十战场预设 | 模板：九角色卡与战场预设 | 采纳 |
| sd-xuanhuan-engine/references/close-quarters-engine.md | 三轻一重近身节奏与反馈 | 规则：三轻一重与近身反馈链 | 采纳 |
| sd-xuanhuan-engine/references/core-combat-laws.md | 三轮攻守与四终结协议 | 规则：三轮攻守与四终结协议 | 采纳 |
| sd-xuanhuan-engine/references/epic-battlefield-protocols.md | 阵营色锁与超音速Z线 | 规则：阵营色锁与Z线冲锋 | 采纳 |
| sd-xuanhuan-engine/references/grand-scale-domains.md | 尺度四件套与巨物比例 | 规则：尺度四件套与巨物比例 | 采纳 |
| sd-xuanhuan-engine/references/xuanhuan-elements-vfx.md | 四能量态与13系三层特效 | 规则：四能量态与三层VFX | 采纳 |
| sd-xuanhuan-engine/SKILL.md | 玄幻五步流程与硬禁项 | 规则：玄幻五步与四终结协议 | 采纳 |
| short-drama-director/CHANGELOG.md | 670行历史变更与旧口径 | 背景：历史变更，不作现行规则 | 忽略 |
| short-drama-director/README.md | 1控12子技能与六预锁总览 | 背景：套件结构与规则索引 | 参考 |
| short-drama-director/references/acting-direction.md | 五支柱与听反应表演法 | 规则：五支柱与听反应写法 | 采纳 |
| short-drama-director/references/agent-platform-adapters.md | 四平台Agent状态机与契约 | 背景：平台适配，无剧作规则 | 忽略 |
| short-drama-director/references/anime-ultimate-vfx-paradigm.md | 15秒大招三段与去水五律 | 写法：15秒大招三段与去水五律 | 采纳 |
| short-drama-director/references/aspect-ratio-adaptation.md | 画幅三锁与横竖构图路由 | 规则：画幅三锁与构图路由 | 采纳 |
| short-drama-director/references/asset-delivery-modes.md | M0/M1/M2素材形态与接线单 | 规则：三形态与文字锁门禁 | 采纳 |
| short-drama-director/references/asset-first-pipeline.md | Asset-First六阶段与A0–A3 | 规则：六阶段顺序与A0–A3分级 | 采纳 |
| short-drama-director/references/asset-spatial-ledger.md | 16项五官6项材质与空间快照 | 规则：五官材质锁与空间快照 | 采纳 |
| short-drama-director/references/audiovisual-aesthetic-presets.md | 六套电影级视听美学预设 | 模板：六维风格参数与声景 | 采纳 |
| short-drama-director/references/blocking-direction.md | 文字平面图与权力几何调度 | 规则：文字平面图与节拍五段 | 采纳 |
| short-drama-director/references/camera-specs-15rules.md | 15秒完播镜头规格与景别阶梯 | 规则：完播公式与景别阶梯 | 采纳 |
| short-drama-director/references/camera-transitions-6types.md | 三手法六式切接与视听省略 | 规则：三手法六式切接 | 采纳 |
| short-drama-director/references/character-lineage-and-sheets.md | T1–T3亲缘推导与四格板 | 规则：T1–T3亲缘与四格板 | 采纳 |
| short-drama-director/references/cinematic-dramaturgy-rules.md | 镜头三任务与反形容词转译 | 规则：三任务与反形容词转译 | 采纳 |
| short-drama-director/references/comfyui-canvas-automation.md | 闭源模型三层对接与批量载荷 | 背景：接口样例，无剧作规则 | 忽略 |
| short-drama-director/references/creative-transition-library.md | 文戏六式转场与大师技巧 | 写法：文戏六式转场，单集≤3 | 采纳 |
| short-drama-director/references/delivery-pitfalls.md | 交付三件上限与提示词自包含 | 规则：交付≤3件与提示词自包含 | 采纳 |
| short-drama-director/references/dialect-voice-control-dictionary.md | 50套方言配音控制词典 | 参考：方言音质与禁忌词表 | 参考 |
| short-drama-director/references/dialogue-doctor-7d.md | 台词七维诊断与三段改写 | 规则：七维诊断与三段改写 | 采纳 |
| short-drama-director/references/dialogue-speed-check.md | 语速四档与字数时长换算 | 规则：语速四档与6字秒判定 | 采纳 |
| short-drama-director/references/emotion-beat-curve.md | 12节拍情绪分值与波峰法则 | 模板：12节拍分值与波峰规则 | 采纳 |
| short-drama-director/references/facs-au-dictionary.md | FACS动作单元可见形态字典 | 参考：AU形态与易混对照 | 采纳 |
| short-drama-director/references/facs-emotion-recipes.md | 七情绪AU配方与强度时序 | 模板：情绪配方与强度时序 | 采纳 |
| short-drama-director/references/facs-micro-expression.md | FACS五步法与AU分层铁律 | 规则：五步FACS与AU分层 | 采纳 |
| short-drama-director/references/h3-adapter.md | H3六段转换与9图取舍 | 规则：H3六段转换与9图策略 | 采纳 |
| short-drama-director/references/lighting-and-antifake.md | 动机光三件与光比色温对冲 | 规则：动机光、光比与色温 | 采纳 |
| short-drama-director/references/model-adapters.md | Seedance双版本契约与七段式 | 规则：版本契约与七段式 | 采纳 |
| short-drama-director/references/platform-safety-compliance-guide.md | 风控敏感词物理转译词典 | 规则：暴力词物理转译替换 | 采纳 |
| short-drama-director/references/production-ledger-handbook.md | 资产图册六板块与编码台账 | 模板：资产台账六板块编码 | 采纳 |
| short-drama-director/references/project-bundle-contract.md | 可选JSON项目包与导出契约 | 背景：工程数据契约，无剧作法 | 忽略 |
| short-drama-director/references/prompt-feeding-checklist.md | 投喂六步与C1–C26必查 | 规则：投喂六步与C1–C26 | 采纳 |
| short-drama-director/references/quality-gate-review.md | P0–P2门禁与12类废片诊改 | 规则：门禁与废片C码诊改 | 采纳 |
| short-drama-director/references/screenplay-gate-engine.md | 剧本五阶门控与冰山对白 | 规则：五阶门控与冰山对白 | 采纳 |
| short-drama-director/references/seedance-render-engine.md | 三层解耦与微步进四要素 | 模板：三层解耦与微步进切片 | 采纳 |
| short-drama-director/references/segment-splicing.md | 尾帧锚定与末1秒定格 | 规则：尾帧锚定与末1秒定格 | 采纳 |
| short-drama-director/references/spatial-reference-system-V3.md | 旧版空间系统索引与S4边界 | 背景：旧版索引，仅S4备查 | 忽略 |
| short-drama-director/references/spatial-topview-camera.md | 2×2顶视图与CAM1–4 | 模板：顶视图与CAM1–4 | 采纳 |
| short-drama-director/references/storyboard-board-lite.md | 单文件离线分镜看板规范 | 参考：看板只读与降级 | 参考 |
| short-drama-director/references/style-bible/director-param-library.md | 14导演11槽位参数区间 | 参数：11槽位区间与禁项 | 采纳 |
| short-drama-director/references/style-bible/director-style-catalog-74.md | 74组风格候选与AI落地度 | 参考：风格候选与落地度 | 参考 |
| short-drama-director/references/style-bible/director-to-prompt-protocol.md | 导演名转11槽位的植入规程 | 规则：名转参数与C23校验 | 采纳 |
| short-drama-director/references/style-bible/examples/demo-feed-wkw-15s.md | 王家卫文戏15秒成稿 | 参考：文戏画风成稿范本 | 参考 |
| short-drama-director/references/style-bible/examples/demo-feed-xuke-15s.md | 徐克打戏15秒成稿 | 参考：打戏画风成稿范本 | 参考 |
| short-drama-director/references/style-bible/style-archetype-taxonomy.md | 六原型七NOT九类变量 | 规则：六原型七NOT九变量 | 采纳 |
| short-drama-director/references/style-bible/style-bible-spec.md | 画风锁交付规范与C23判据 | 规则：画风交付与C23判据 | 采纳 |
| short-drama-director/references/style-bible/style-fit-and-combat-matrix.md | 风格打斗特效星级与禁用表 | 规则：打斗特效星级筛选 | 采纳 |
| short-drama-director/references/style-bible/style-lock-protocol.md | 画风锁四步收窄与候选卡 | 规则：四步收窄与四卡选择 | 采纳 |
| short-drama-director/references/style-bible/style-prefix-blocks.md | 14套段8段9可粘贴块 | 模板：14套段8/9粘贴块 | 采纳 |
| short-drama-director/references/track-routing.md | 四赛道分流与语言合同 | 规则：四赛道与语言合同 | 采纳 |
| short-drama-director/references/vo-os-weaving.md | VO/OS配额与声画分离 | 规则：VO/OS配额与闭口红线 | 采纳 |
| short-drama-director/references/wenxi-micro-expression.md | 情绪六阶段与对白保护 | 规则：六阶段情绪与对白保护 | 采纳 |

## onlyshot

| assets/templates/01_市场情报.md | 市场情报表：Top5、爆款拆解、审核红线与撞车判断 | 模板：用Top5、撞车、红线字段做选材检查 | 参考 |
| assets/templates/02_IP简报.md | IP七维卡：原型、钩子、爽点公式、受众与付费 | 模板：钩子≤25字与三段爽点公式可直接填写 | 参考 |
| assets/templates/03_完整剧本.md | 72集剧本模板：三幕、情绪曲线、付费点、伏笔账本 | 模板：复用集纲字段、情绪曲线和伏笔账本 | 参考 |
| assets/templates/05_角色圣经.md | 角色圣经模板：五特写锚定、视觉母题、分阶段服装 | 模板：五特写、母题、服装表可做角色卡 | 参考 |
| assets/templates/06_场景圣经.md | 场景圣经模板：高频场景、情绪色、四角度ref提示 | 提示词写法：四宫格场景ref锁定空间一致性 | 参考 |
| assets/templates/07_道具圣经.md | 道具圣经模板：剧情功能、象征、携带规则、三视图 | 提示词写法：道具三视图ref与使用规则防漂移 | 参考 |
| assets/templates/08_自我批判.md | 七维批判表：钩子、同质化、爽点密度、老套度评分 | 模板：七维扣分表可做剧本验收与返工门 | 参考 |
| assets/templates/09_修订记录.md | 修订日志模板：触发原因、影响文件、评分变化 | 仅留痕格式，没有创作规则或提示词 | 忽略 |
| assets/templates/README.md | 项目目录与阶段进度索引，附交付检查清单 | 仅目录索引，规则已散见各专题文件 | 忽略 |
| assets/templates/即梦批量包.md | 逐段提示词批产表：ref清单、参数、剪辑与故障表 | 模板：分段参数、AIGC标识、失败表可复用 | 参考 |
| assets/templates/镜头清单.md | 镜头清单：景别运镜对白连戏，附50/40/10配比 | 规则：按50/40/10景别配比与连戏字段自检 | 参考 |
| assets/templates/剧本.md | 单集剧本模板：三秒冷开场、逐格对白、节奏自查 | 模板：逐格画面、对白、潜台词、音效四件套 | 参考 |
| README.md | 仓库总览：卖点、安装、流程、版本史与参数表 | 纯总览与版本史，规则均已在SKILL重复 | 忽略 |
| references/archetype-catalog.md | 女频男频漫剧题材原型库，配角色反差与口头禅 | 背景资料：题材原型菜单，案例需按市场重筛 | 参考 |
| references/character-design.md | 六人上限、五特写锚定、视觉母题与ref提示规范 | 可执行规则：五特写、母题写入角色硬字段 | 采纳 |
| references/cliche-detector.md | 三级反套路黑名单，逐条给替代方案与扣分 | 可执行规则：立项与脚本两轮黑名单扫描 | 采纳 |
| references/critic-checklist.md | 七维打分细则、必改阈值、尖锐修订与归档流程 | 可执行规则：七维评分、阈值与返工触发器 | 采纳 |
| references/genre-flavors.md | 六流派写法：冲突源、节奏、视觉词与审核禁忌 | 背景资料：六流派节奏和视觉词，需压缩使用 | 参考 |
| references/ip-strategy.md | 五步立项：流派、原型、≤25字钩子、三段爽点公式 | 可执行规则：钩子≤25字、爽点三段式立项 | 采纳 |
| references/jimeng-cli-guide.md | dreamina命令、成本与轮询排障指南 | 工具资料：只覆盖dreamina CLI，不宜入内容包 | 参考 |
| references/jimeng-failure-modes.md | 即梦失败三分类、1500字上限、敏感词与并发阈值 | 可执行规则：长度、敏感词、并发三重预检 | 采纳 |
| references/jimeng-handoff.md | 即梦七要素、角色强声明、字幕与固定排除项 | 提示词写法：七要素骨架加固定排除项 | 采纳 |
| references/market-pulse.md | 市场扫描四步：Top5、真读拆解与差异化三选一 | 可执行规则：撞车检查后给三种差异化角度 | 参考 |
| references/red-fruit-data.md | 红果数据卡：节奏节点、五特写、七宗罪、审核红线 | 背景资料：红果节奏与案例，数据须重新核验 | 参考 |
| references/ref-prompt-industrial.md | ref六段身份块、中性平光、四视图与NOT词上限 | 提示词写法：六段身份块、平光与四视图 | 采纳 |
| references/schemas.md | 项目、节奏地图、分镜JSON字段与时间轴校验 | 数据模型：JSON字段和时间轴校验可复用 | 参考 |
| references/scripting-craft.md | 逐格脚本：台词≤15字、每分钟≤60字、音效配方 | 可执行规则：台词≤15字、每分钟≤60字 | 采纳 |
| references/story-architecture.md | beat枚举、三幕72集、五类开场卡点与伏笔回收 | 可执行规则：beat枚举、三幕节点、伏笔回收 | 采纳 |
| references/storyboard-craft.md | 36格时长变奏、镜头语法、景别配比与连戏标记 | 可执行规则：36格变奏、镜头语法、连戏标记 | 采纳 |
| references/storyboard-frame-industrial.md | 分镜图八段提示词、单主ref加剪影与首帧清单 | 提示词写法：八段分镜SOP、单主ref加剪影 | 采纳 |
| references/storyboard-frames-craft.md | 先图后片五步、四视频模式、候选图与首尾帧策略 | 可执行规则：先图后片、四模式与首尾帧选择 | 采纳 |
| references/troubleshooting.md | 十三类CLI/编码/排队故障的症状与修复 | 排障资料：CLI、编码、排队问题，非内容规则 | 参考 |
| references/v21-97-percent-rules.md | 每集七爆点、36格4-10秒变奏、倒计时收尾 | 可执行规则：七爆点节点与36格时长分配 | 采纳 |
| references/visual-consistency-sop.md | 旧视觉一致性SOP，文首自标归档并被新文档推翻 | 归档资料：关键结论已被三份新SOP取代 | 忽略 |
| SKILL.md | 两阶段全流程：创作、分镜图、按集出片与交互门 | 可执行规则：阶段门、默认参数与产物编排 | 采纳 |

## shuohao-1

| AGENTS.md | 文案禁单字词、skill 自包含、先定故事再定分镜 | 可作包内文案规范与样例生产顺序约束 | 采纳 |
| CHANGELOG.md | 各 skill 版本演进、质量门增减与阈值实测依据 | 查规则来由和阈值数据的背景资料，不直接落地 | 参考 |
| docs/superpowers/plans/2026-08-21-shot-recipes-repository-migration.md | 迁库分步清单：建私有库、rsync、PR、删旧目录 | 纯仓库迁移操作，与短剧创作规则无关 | 忽略 |
| docs/superpowers/specs/2026-08-21-shot-recipes-repository-migration-design.md | 迁移设计：快照范围、历史策略、旧库清理与回滚 | 仓库治理背景，无创作方法可吸收 | 忽略 |
| README.en.md | 英文总览：七 skill 管线图与 staging 交接 | 英文对照的管线全景，属背景资料 | 参考 |
| README.md | 与 README.en.md 字节相同的英文总览 | 内容与上一份重复，仅补管线顺序认知 | 参考 |
| README.zh.md | 中文总览，另有 demo 目录归档约定与站位交接说明 | demo 六目录归档法可作产物落盘规范 | 参考 |
| skills/character-refs/README.en.md | 英文版角色参考图说明：单锚点、四档、四模型 | 与中文版重复，英文措辞可对照 | 参考 |
| skills/character-refs/README.md | 角色参考图：正面全身锚点派生四档视图、版本过期 | 锚点单根加按需升档，可直接写进出图流程 | 采纳 |
| skills/character-refs/references/intake.md | 一句话拆字段：来源标记、上下装分拆、细节四槽位 | 角色输入结构化模板，可直接做成表单与提示词 | 采纳 |
| skills/character-refs/references/models.md | 四种出图模型接法、三档尺寸与视频模型参考图交集 | 模型适配参数与尺寸门，供工程侧实现 | 参考 |
| skills/character-refs/references/prompting.md | 改图只听第一句：几何化取景、短一致性清单、按视图取层 | 首句构图写法可直接复用为出图模板 | 采纳 |
| skills/character-refs/references/schema.md | asset.json 结构：图层、造型、版本链与过期传导 | 资产版本与过期数据结构，供画布侧参考 | 参考 |
| skills/character-refs/SKILL.md | 七步流程：选模型、拆描述、出锚点、派生、检查、报告 | 端到端角色出图工作流，可整段移植 | 采纳 |
| skills/novel-art/README.en.md | 英文版美术设定说明：10 道门、道具四门、接力关系 | 与中文版重复，英文门名可对照 | 参考 |
| skills/novel-art/README.md | 美术设定集：锚点 3–5、光照变体、道具尺度与白底无手 | 场景与道具一致性规则清单，直接可入包 | 采纳 |
| skills/novel-art/references/prop-pass.md | 叙事道具三条件筛选，配尺度、状态变体、白底无手规则 | 道具取舍判据与四条提示词硬约束 | 采纳 |
| skills/novel-art/references/report-style.md | 美术报告版式：KPI 带、场景卡、门面板、导出 JSON | 报告信息架构与截图友好排法，供前端参考 | 参考 |
| skills/novel-art/references/scene-pass.md | 场景写法：先定具体朝代、锚点可核对、表面处理分两档 | 朝代锚定句与两档材质句，可直接抄用 | 采纳 |
| skills/novel-art/references/schema.md | art.json 字段表与 10 道门逐条对应关系 | 数据结构与校验清单，工程实现时对照 | 参考 |
| skills/novel-art/references/sheet.md | 场景与道具设定图 L 形版面、三条硬要求 | 设定图版面提示词骨架，可原样复用 | 采纳 |
| skills/novel-art/references/test-fixtures/upstream/README.md | 夹具说明：上游样例拷贝仅供自测，不作样例引用 | 只解释测试目录来源，无创作规则 | 忽略 |
| skills/novel-art/SKILL.md | 四步流程：seed 骨架、逐场景填、10 门校验、渲染 | 美术阶段可执行流程与边界声明 | 采纳 |
| skills/novel-characters/examples/渡口-cast.md | 《渡口》四角色成稿：画像、逐字依据、中英提示词、音色 | 高质量成品范例，可作 few-shot 与验收基准 | 采纳 |
| skills/novel-characters/README.en.md | 英文版角色设定说明：五件套产出与两趟扫描流程 | 与中文版重复，英文术语可对照 | 参考 |
| skills/novel-characters/README.md | 角色设定集：两趟扫描、别名归并、默认 30 人、三类校验 | 长文拆角色的分块与归并流程，可照搬 | 采纳 |
| skills/novel-characters/references/profile-pass.md | 角色卡八条硬规则：禁人名、形制优先、音色参数串 | 全库最密的角色提示词写法，优先吸收 | 采纳 |
| skills/novel-characters/references/report-style.md | 报告设计：双字域、推断高亮、打印全展开、零外链 | 可信度可视化与打印规范，供前端参考 | 参考 |
| skills/novel-characters/references/roster-pass.md | 第一趟扫描：别名合并、note 要密、引文逐字不拼接 | 分块扫描的子任务提示词模板，可直接用 | 采纳 |
| skills/novel-characters/references/schema.md | cast.json 字段表与「哪些字段用哪种语言」分工 | 中英字段归属规则，防提示词混语言 | 参考 |
| skills/novel-characters/references/sheet.md | 角色设定图三区版面：34% 半身像、三视图、细节条 | 设定图版面硬约束，可直接写进提示词 | 采纳 |
| skills/novel-characters/references/test-fixtures/upstream/README.md | 夹具说明：outline 样例拷贝供自测使用 | 仅测试目录说明，无创作内容 | 忽略 |
| skills/novel-characters/SKILL.md | 九步流程：定语言、seed、分块、归并、选角、出卡、校验 | 角色阶段完整工作流，含断点续跑约定 | 采纳 |
| skills/novel-outline/README.en.md | 英文版大纲说明：五件套、14 道门、先拍板再细化 | 与中文版重复，英文门名可对照 | 参考 |
| skills/novel-outline/README.md | 大纲五件套：砍线合人排爽点、分档上限、14 道门 | 改编结构规则与动态阈值，直接可入包 | 采纳 |

## shuohao-2

| skills/novel-outline/references/episode-pass.md | 分集梗概分批写，每集三栏，爽点落集并标拍摄预警。 | 可落地为分集梗概模板与≤10集分批、爽点对集校验规则。 | 采纳 |
| skills/novel-outline/references/outline-pass.md | 骨架按砍线、合人、收景、排爽点、收道具五步并两轮拍板。 | 可写成大纲构建顺序与角色、场景、爽点上限的硬规则表。 | 采纳 |
| skills/novel-outline/references/report-style.md | 大纲评审单页的区块顺序、时间轴与调度矩阵视觉规范。 | 报告设计参考：质量门报告信息架构，可复用于审稿看板。 | 参考 |
| skills/novel-outline/references/schema.md | 定义大纲 JSON 字段、角色分档、道具判据与校验门。 | 可落地为大纲数据模型与校验器 schema，直接约束生成。 | 采纳 |
| skills/novel-outline/references/volume-pass.md | 分卷摘要按线索、人物、爽点素材和场景输出，须带原文证据。 | 可写成原著压缩中间层，用逐字证据防止凭书名改编。 | 采纳 |
| skills/novel-outline/SKILL.md | 小说转短剧大纲全流程：参数、分卷、骨架拍板、分批梗概、校验。 | 可作为大纲阶段工作流和14门校验的编排蓝本。 | 采纳 |
| skills/novel-script/README.en.md | 英文版剧本层概览：节拍流、时长、钩子与十道质量门。 | 仅背景资料：英文术语与流程摘要；规则与中文版重复。 | 参考 |
| skills/novel-script/README.md | 剧本层概览：动作/台词节拍流、时长预算、钩子与十道门。 | 仅背景资料：模块入口和术语表；细则已被 SKILL 覆盖。 | 参考 |
| skills/novel-script/references/report-style.md | 剧本报告区块、时长仪表、台词本与打印交互规范。 | 报告设计参考：时长可视化与按角色分工的台词本架构。 | 参考 |
| skills/novel-script/references/schema.md | 定义剧本 JSON 的场次节拍字段、时长折算与 ID 纪律。 | 可落地为结构化剧本模型和按语速计时的确定性规则。 | 采纳 |
| skills/novel-script/references/script-pass.md | 写戏硬规则：时长预算、35字短句、常见动作、冷开场与悬念。 | 可写成台词与动作生成提示词和常见病检查清单。 | 采纳 |
| skills/novel-script/references/test-fixtures/upstream/README.md | 声明三份上游 JSON 仅为自测拷贝，不可当样例引用。 | 只是测试夹具说明，不含写作或校验规则，无需进包。 | 忽略 |
| skills/novel-script/SKILL.md | 剧本生成工作流：seed 骨架、逐集写戏、十门校验与报告。 | 可作为剧本阶段的任务编排和门禁清单。 | 采纳 |
| skills/novel-staging/README.en.md | 英文版站位层概览：读图、排站位、程序生成走位句。 | 仅背景资料：blocking 英文术语；流程与中文版重复。 | 参考 |
| skills/novel-staging/README.md | 站位层概览：先认场景图，再定每场开场位置与走位句。 | 仅背景资料：模块入口；细则在 read-pass 与 staging-pass。 | 参考 |
| skills/novel-staging/references/read-pass.md | 从场景图主视角认 4–20 件可站坐物，并推算俯视坐标。 | 可落地为场景资产识别与坐标系标注提示词，防凭空摆位。 | 采纳 |
| skills/novel-staging/references/report-style.md | 站位报告俯视平面、拖拽落点与导出交互的设计规范。 | 交互设计参考：可视化排位编辑器规范，不是文本生成规则。 | 参考 |
| skills/novel-staging/references/schema.md | 定义站位 JSON 的物件、人物位置、坐站朝向与坐标。 | 可落地为开场站位数据模型和跨段一致性校验。 | 采纳 |
| skills/novel-staging/references/staging-pass.md | 按身份关系排主位、对立、孤立，并只使用已认出的物件。 | 可写成开场 blocking 提示词规则与群演控制清单。 | 采纳 |
| skills/novel-staging/references/test-fixtures/upstream/README.md | 声明剧本、美术、大纲 JSON 仅为自测拷贝，不作样例。 | 纯测试夹具说明，无站位方法或可执行规则。 | 忽略 |
| skills/novel-staging/SKILL.md | 站位工作流：认图、排位、8门校验、HTML 调整与导出。 | 可作为分镜前 blocking 阶段的流程与校验蓝本。 | 采纳 |
| skills/novel-storyboard/README.en.md | 英文版分镜层概览：段/切/帧三层与十八道质量门。 | 仅背景资料：英文协议术语；内容与中文版重复。 | 参考 |
| skills/novel-storyboard/README.md | 分镜层概览：15秒段、2–5秒切、逐切帧与 H3 提示词。 | 仅背景资料：模块总览和节奏口径；细则见专项文档。 | 参考 |
| skills/novel-storyboard/references/frame.md | 分镜图按资产合成，逐格列场景、角色、道具挂图清单。 | 可写成参考图挂载合同和分镜图验收提示词。 | 采纳 |
| skills/novel-storyboard/references/h3-prompt.md | H3 提示词结构：图对齐、切点对账、台词逐字与声音分层。 | 可直接做 H3 视频提示词模板和逐字校验规则。 | 采纳 |
| skills/novel-storyboard/references/report-style.md | 分镜报告的节奏带、段卡、批次单与配音对齐单规范。 | 报告设计参考：分镜审片看板信息架构与节奏可视化。 | 参考 |
| skills/novel-storyboard/references/schema.md | 定义分镜 JSON 的段/切/帧字段、构图量化与时长链。 | 可落地为分镜数据模型和从台词到切镜的约束链。 | 采纳 |
| skills/novel-storyboard/references/seedance-prompt.md | Seedance 写法：镜头顺序、固定符号、素材与运镜纪律。 | 可写成 Seedance 模板与程序拼装、禁项检查规则。 | 采纳 |
| skills/novel-storyboard/references/shot-writing.md | 镜头正文写法：单运镜、可完成动作、量化构图、三层声音。 | 可落地为视频镜头正文提示词规范与常见错误检查。 | 采纳 |
| skills/novel-storyboard/references/storyboard-pass.md | 先分段再切2–5秒镜，含正反打、插入与动接动。 | 可写成切镜节奏规则与分镜常见病检查表。 | 采纳 |
| skills/novel-storyboard/references/test-fixtures/shot-recipes/hands-tell.md | 手部代言配方卡：1–2切、特写或大特写、只拍手不露脸。 | 配方卡样例：字段完整，可转成卡库条目但非成体系规则。 | 参考 |
| skills/novel-storyboard/references/test-fixtures/shot-recipes/insert-beat.md | 插入重音配方卡：1切，抓动作进行中的孤立细节。 | 配方卡样例：示范 must_phrases 约束与插入镜写法。 | 参考 |
| skills/novel-storyboard/references/test-fixtures/shot-recipes/ots-shot-reverse.md | 过肩正反打配方卡：2–3切，中景转特写并保留虚前景肩。 | 配方卡样例：正反打字段完整，可转为镜头配方条目。 | 参考 |
| skills/novel-storyboard/references/test-fixtures/upstream/README.md | 声明四份上游 JSON 仅作自测输入，更新不自动同步。 | 纯测试说明，不含分镜方法，无需吸收。 | 忽略 |
| skills/novel-storyboard/SKILL.md | 分镜主流程：seed 节拍、分段切镜、18门校验与投产包。 | 可作为分镜阶段编排、门禁与导出结构的蓝本。 | 采纳 |

## suihe-production

| CHANGELOG.md | 版本变更流水：多格故事板与离线审阅 | 无可用规则：只记功能上线与测试数量 | 忽略 |
| examples/offline/source.md | 三行虚构素材《门口的伞》，演示用 | 无可用规则：仅作离线演练的输入样例 | 忽略 |
| README.md | 项目总览：管线图、安装、CompShare 推广 | 无新增规则：管线与安全项已在 SKILL.md | 忽略 |
| references/company-workflow.md | 八类岗位职责、六道阶段出口与锁画规则 | 可作阶段责任表与“生成完成≠入选”硬规则 | 采纳 |
| references/compshare-execution.md | CompShare 提交合同：5000 字符、4–30 秒 | 供应商特定；字符预算与单变量 A/B 可借 | 参考 |
| references/creative-agreement.md | 按输入类型路由，改剧先给 2–3 个取舍选项 | 可写成“改动前先报方案与得失”的对话规则 | 采纳 |
| references/director-storyboard-handoff.md | 导演→分镜字段映射表、合法拆分与 11 条门 | 偏差记录字段与“意图原样保留”可直接用 | 采纳 |
| references/fish-voice.md | Fish 音色筛选、试听、授权克隆与母版登记 | 声音授权分级（evaluation-only）值得借用 | 参考 |
| references/getting-started.md | 安装后 doctor/offline-demo 首跑步骤 | 无可用规则：只讲依赖安装与离线演练 | 忽略 |
| references/h3-execution.md | MiniMax H3 预检-审批-提交-轮询-下载顺序 | 付费前 preflight→approve→submit 可作清单 | 参考 |
| references/landscape-16x9.md | 16:9 默认规格、横屏调度语法与安全区 | 横屏构图用语与安全区规则可直接进包 | 采纳 |
| references/pipeline.md | 九阶段表、审批六态与返工传播链 | 状态词表与“只有 approved 能付费”是硬规则 | 采纳 |
| references/post-and-qc.md | 样片五要素、后期八步、五类 QC 与问题分级 | 样片选题与五类 QC 清单可直接照做 | 采纳 |
| references/reality-grounding.md | 现实题材五层核对：功能/设备/拓扑/人流/状态 | 现实场景提示词必须写清的字段清单 | 采纳 |
| references/review-handoff.md | 审批交接话术：范围、三个重点、具体问句 | 可直接改成交付时的固定话术模板 | 采纳 |
| references/schema.md | production.json 的制品/任务/审批字段合同 | 六态状态词与哈希绑定审批可作状态设计 | 采纳 |
| references/sound-production.md | 四层声音决策、五种对白路线与绑定句式 | 对白路线选择与 `<Audio 1>` 绑定写法可用 | 采纳 |
| references/storyboard-view.md | 本地 HTML 故事板审阅页的用法与导出 | 审阅页信息架构（筛选/时间带/笔记）可借 | 参考 |
| SKILL.md | 总控 12 条核心规则：哈希、审批、样片优先 | 12 条可作 drama-plus 的顶层约束清单 | 采纳 |
| skills/h3-prompt-writing/SKILL.md | H3 五模式路由与六段/三段式字段顺序 | 提示词骨架与“英文正文、原语台词”直接可用 | 采纳 |
| skills/novel-art/README.en.md | novel-art 英文说明，与中文版同内容 | 与中文 README 同文，无新增信息 | 参考 |
| skills/novel-art/README.md | 美术设定集总览：场景锚点共叙事道具 | 概览性内容，细则已由 scene/prop-pass 覆盖 | 参考 |
| skills/novel-art/references/prop-pass.md | 叙事道具三条件、3–8 件、尺度与白底无手 | 道具筛选问句与提示词硬短语可照抄 | 采纳 |
| skills/novel-art/references/report-style.md | 美术报告 HTML 版式、配色与导出按钮约定 | 无创作规则：只定版式、配色与打印样式 | 忽略 |
| skills/novel-art/references/scene-pass.md | 锚点要可画可认可核对，能做变体别开新景 | 场景锚点写法与“变体优先”可直接用 | 采纳 |
| skills/novel-art/references/schema.md | art.json 字段表与 11 道质量门清单 | 11 道门可改写成出图前自检清单 | 采纳 |
| skills/novel-art/references/sheet.md | 设定图 L 形版面与 codex 出图调用契约 | 版面比例与“细节格不得新增”可借用 | 参考 |
| skills/novel-art/SKILL.md | 场景/道具设定集五步工作流与出图边界 | 母本/变体/成片三层资产划分可直接用 | 采纳 |
| skills/novel-characters/examples/渡口-cast.md | 《渡口》四角色完整卡：画像、提示词、音色 | 高质量 few-shot 样例，可作输出基准 | 参考 |
| skills/novel-characters/README.en.md | novel-characters 英文说明，同中文版 | 与中文 README 同文，无新增信息 | 参考 |
| skills/novel-characters/README.md | 角色卡五件套、两趟扫描与四类校验 | 概览性内容，硬规则在 profile-pass | 参考 |
| skills/novel-characters/references/profile-pass.md | 角色卡 8 条硬规则：禁人名、写死族裔年代 | 人像提示词写法最可直接复用的部分 | 采纳 |
| skills/novel-characters/references/report-style.md | 角色报告三栏布局与宋/黑/等宽分工 | 无创作规则：只定布局、字体与配色 | 忽略 |
| skills/novel-characters/references/roster-pass.md | 第一趟扫描：别名归并、note 要密、引文逐字 | 长文抽角色时的输入输出约定可复用 | 采纳 |
| skills/novel-characters/references/schema.md | cast.json 字段与“人读/机读”语言分工表 | 语言分工表可直接作为字段规范 | 采纳 |
| skills/novel-characters/references/sheet.md | 三区设定图版面与出图六个已知坑 | 三区比例与“细节让位”可借用 | 参考 |
| skills/novel-characters/references/style-presets.md | 画风五块整套换，反向词必须互斥匹配 | “换风格即换全套”可防半吊子提示词 | 采纳 |
| skills/novel-characters/SKILL.md | 分块→归并→出卡→校验的角色生产流程 | 别名归并与分批策略可直接复用 | 采纳 |
| skills/novel-outline/README.en.md | novel-outline 英文说明，同中文版 | 与中文 README 同文，无新增信息 | 参考 |
| skills/novel-outline/README.md | 大纲五件套与 13 道质量门总览 | 概览性内容，门的阈值细则在 schema | 参考 |
| skills/novel-outline/references/episode-pass.md | 每集三栏（梗概/钩子/悬念），每批 ≤10 集 | 分集写作粒度与防崩批量的规则 | 采纳 |
| skills/novel-outline/references/outline-pass.md | 砍线→合人→收场景→排爽点，骨架先拍板 | 改编四步顺序是可直接执行的骨架法 | 采纳 |
| skills/novel-outline/references/report-style.md | 大纲报告区块顺序与图表绘制口径 | 无创作规则：只定报告区块与图表样式 | 忽略 |
| skills/novel-outline/references/schema.md | 角色三档上限、一次性场景 reusePlan、爽点间隔 | 角色/场景预算与爽点节奏可量化执行 | 采纳 |
| skills/novel-outline/references/volume-pass.md | 分卷摘要只收线索/人物/爽点素材/地点 | 长文压缩的中间产物格式可复用 | 采纳 |
| skills/novel-outline/SKILL.md | 骨架快版→用户拍板→分集，靠校验器查联动 | “先拍板再细化”是可直接设的流程门 | 采纳 |
| skills/novel-script/README.en.md | novel-script 英文说明，同中文版 | 与中文 README 同文，无新增信息 | 参考 |
| skills/novel-script/README.md | 剧本层：节拍流、时长预算、10 道门 | 概览性内容，细节在 script-pass/schema | 参考 |
| skills/novel-script/references/report-style.md | 剧本报告版式：时长仪表、分集、台词本 | 无创作规则：只定仪表与台词本版式 | 忽略 |
| skills/novel-script/references/schema.md | script.json：flow 二选一，计时默认关 | “未实测就标未计时”可防伪精度 | 采纳 |
| skills/novel-script/references/script-pass.md | 写戏先定目标/阻碍/转折/代价，再排对白 | 拆戏四问可直接写进提示词指令 | 采纳 |
| skills/novel-script/SKILL.md | advisory 与 strict 分流，不伪造计时与字数 | 创作门与结构门分离的思路可用 | 采纳 |
| skills/novel-storyboard/README.en.md | novel-storyboard 英文说明，同中文版 | 与中文 README 同文，无新增信息 | 参考 |
| skills/novel-storyboard/README.md | 段/切/分镜图三层结构与 19 道门 | 概览性内容，门的细节在 schema | 参考 |
| skills/novel-storyboard/references/frame.md | 分镜图挂参考图按“画面里有什么”，含位置状态 | 参考图职责写法与“位置是连续状态”可用 | 采纳 |
| skills/novel-storyboard/references/h3-api.md | CompShare Job JSON、预检与投产七步 | 供应商执行细节，非创作规则 | 参考 |
| skills/novel-storyboard/references/h3-prompt.md | 六段式字符预算与压缩优先级 | 长提示词分配与“先删形容词”可照用 | 采纳 |
| skills/novel-storyboard/references/report-style.md | 分镜报告节奏带与段卡版式 | 无创作规则：只定节奏带与段卡样式 | 忽略 |
| skills/novel-storyboard/references/schema.md | 段 ≤15 秒不跨场、切 2–5 秒、信息四策略 | 时长约束链与信息展示枚举可直接用 | 采纳 |
| skills/novel-storyboard/references/storyboard-pass.md | 八条切镜手法与“常见病”对照表 | 动接动、段尾留钩、非等比例提速可用 | 采纳 |
| skills/novel-storyboard/SKILL.md | 镜头认领节拍，节拍不重不漏不跨场 | 分镜与剧本可机械对账的机制 | 采纳 |
| skills/short-drama-director/references/ai-video-production.md | H3 五模式合同、声音绑定、逐镜时间窗 | 模式互斥与提示词生成六步可直接用 | 采纳 |
| skills/short-drama-director/references/directing-workflow.md | 五句拆戏、非等比例提速、竖屏调度 | 拆戏模板与压缩顺序可直接执行 | 采纳 |
| skills/short-drama-director/references/schema.md | director-package 全字段与景别/运镜枚举 | 枚举词表与覆盖规则可做数据结构 | 采纳 |
| skills/short-drama-director/references/visual-grammar.md | 景别功能表、焦段、四层运动、轴线规则 | 镜头语法词表可直接写成提示词规范 | 采纳 |
| skills/short-drama-director/SKILL.md | 导演七步：节拍账本→调度→镜头→验证 | 导演层工作流骨架可直接复用 | 采纳 |

## xixihhhh-skill

| `.github/ISSUE_TEMPLATE/generation-failure.en.md` | 生成失败工单：模型、时点、类别、单变量 | 可转成失败证据采集与复盘字段 | 参考 |
| `.github/ISSUE_TEMPLATE/generation-failure.md` | 生成失败模板：模型、时点、类别、单变量 | 用于失败样本脱敏归档与修复追踪 | 参考 |
| `.github/ISSUE_TEMPLATE/model-compatibility.en.md` | 模型兼容表单：版本、入口、限制、证据 | 可转成模型卡核验字段与日期记录 | 参考 |
| `.github/ISSUE_TEMPLATE/model-compatibility.md` | 模型兼容模板：版本、入口、限制、证据 | 用于按日期核验能力与路由边界 | 参考 |
| `benchmarks/tested-observations.en.md` | 匿名实测：碎片失败率、长段、尾帧、响度 | 为长段、四门验收和终混提供实证 | 采纳 |
| `benchmarks/tested-observations.md` | 匿名实测：碎片失败率、长段节拍与音频跳变 | 支撑长段优先、冷观众与后期混音规则 | 采纳 |
| `CHANGELOG.en.md` | 英文版本日志：0.1–0.6能力演进与修复 | 供规则溯源，不直接进入制作规则 | 参考 |
| `CHANGELOG.md` | 中文版本日志：0.1–0.6能力演进与规则来源 | 用于确认规则版本与变更边界 | 参考 |
| `CONTRIBUTING.en.md` | 贡献规范：脱敏、证据分级、单变量修复 | 可提取素材合规与失败复盘纪律 | 参考 |
| `CONTRIBUTING.md` | 贡献规范：权利、脱敏、证据标注、双语文档 | 可做素材授权与验证命令清单 | 参考 |
| `evals/benchmark-report.md` | 20场景验证报告：门禁、模板字段与边界 | 可转成drama-plus回归测试用例 | 采纳 |
| `examples/anthology-episode/README.en.md` | 单元剧合同：冷开场、误读反转、固定收尾 | 可做单元剧单集结构英文样例 | 参考 |
| `examples/anthology-episode/README.md` | 单元剧合同：冷开场、误读反转、固定收尾仪式 | 可直接生成单集结构与季线更新规则 | 采纳 |
| `examples/live-action-90s/README.en.md` | 90秒真人样例：四段钩子、知识锁与声音连续 | 可做真人短剧分块与连续性样例 | 参考 |
| `examples/live-action-90s/README.md` | 90秒真人样例：四段结构、座位与对白锁 | 可直接做真人短剧分块与现场连续性清单 | 采纳 |
| `examples/serialized-episode/README.en.md` | 连续剧合同：单集回报、季线事实与规则后果 | 可做连续剧状态清单与悬念边界 | 参考 |
| `examples/serialized-episode/README.md` | 连续剧合同：单集回报、季线与重复规则 | 可直接做连续剧单集与季线模板 | 采纳 |
| `examples/standalone-90s/README.en.md` | 宠物90秒样例：物种动机、接触点与路线 | 可做宠物片因果与接触设计样例 | 参考 |
| `examples/standalone-90s/README.md` | 宠物90秒样例：物种本能、接触点与尾态 | 可直接做宠物片因果和物理验收清单 | 采纳 |
| `README.en.md` | 英文README：七阶段生产线与十二能力 | 整体架构索引，细节需读references | 参考 |
| `README.md` | 中文README：生产线、模型路由与门禁总览 | 用于快速定位模块，不替代细则 | 参考 |
| `skills/dramake/assets/templates/character-bible.md` | 角色圣经：身份、服装拓扑、表演与声线 | 可直接做角色母版与参考权威模板 | 采纳 |
| `skills/dramake/assets/templates/en/character-bible.md` | 英文角色圣经：身份、表演、声线与权威 | 与中文同构，作英文字段对照 | 参考 |
| `skills/dramake/assets/templates/en/production-brief.md` | 英文生产简报：剧情、导演、道具物理合同 | 可做项目启动与合同字段英文对照 | 参考 |
| `skills/dramake/assets/templates/en/prop-bible.md` | 英文道具圣经：几何、文字图层、状态机 | 可做重复道具与文字后期规则样例 | 参考 |
| `skills/dramake/assets/templates/en/qa-report.md` | 英文候选QA：六门检查与五类处置 | 可做验收表与最小修复决策样例 | 参考 |
| `skills/dramake/assets/templates/production-brief.md` | 生产简报：剧情、导演、道具物理三合同 | 可直接做drama-plus项目输入模板 | 采纳 |
| `skills/dramake/assets/templates/prop-bible.md` | 重复道具圣经：多视角母版、文字图层、状态机 | 可直接做道具漂移防控模板 | 采纳 |
| `skills/dramake/assets/templates/qa-report.md` | 候选QA表：剧情、身份、物理、声音与决定 | 可直接做六门验收与修复决策表 | 采纳 |
| `skills/dramake/references/audio-and-dubbing.md` | 声音路线、声线圣经、嘴型绑定与终混 | 可直接写进drama-plus声音规则 | 采纳 |
| `skills/dramake/references/authorization-and-batch.md` | 四级付费授权、选择性升级与费用账本 | 可直接做预算授权与停止条件规则 | 采纳 |
| `skills/dramake/references/budget-and-quality.md` | 质量档、费用公式与风险重试系数 | 可直接做成本预估与质量路由规则 | 采纳 |
| `skills/dramake/references/comedy-and-animated-performance.md` | 喜剧主线、笑点合同、视线与动画表演边界 | 可直接做萌宠喜剧提示词与验收门 | 采纳 |
| `skills/dramake/references/content-profiles.md` | 内容配置：真人、宠物、奇幻、动画、品牌、UGC | 可直接做分类型约束与表演模式选择 | 采纳 |
| `skills/dramake/references/continuity-and-transitions.md` | 连续性状态、父段门禁、动机转场与重锚 | 可直接做状态传递与接缝规则 | 采纳 |
| `skills/dramake/references/directing-camera-and-pacing.md` | 导演意图、运镜合同、冲击镜头与节奏预算 | 可直接做镜头提示词与节奏规则 | 采纳 |
| `skills/dramake/references/editing-delivery-and-release.md` | 剪辑时间线、标准化、可编辑交付与发布门 | 可直接做成片交付与发布检查规则 | 采纳 |
| `skills/dramake/references/en/audio-and-dubbing.md` | 英文声音参考：声线、嘴型、混音与音乐弧 | 与中文同规则，作英文术语对照 | 参考 |
| `skills/dramake/references/en/authorization-and-batch.md` | 英文授权参考：四模式、费用账本与升级 | 与中文同规则，作授权字段对照 | 参考 |
| `skills/dramake/references/en/budget-and-quality.md` | 英文预算参考：质量档、成本公式与重试 | 与中文同规则，作费用字段对照 | 参考 |
| `skills/dramake/references/en/comedy-and-animated-performance.md` | 英文喜剧参考：笑点合同、视线与表演模式 | 与中文同规则，作英文提示词对照 | 参考 |
| `skills/dramake/references/en/content-profiles.md` | 英文内容配置：真人、宠物、动画、品牌、UGC | 与中文同规则，作分类字段对照 | 参考 |
| `skills/dramake/references/en/continuity-and-transitions.md` | 英文连续性参考：父段门禁、转场与链深 | 与中文同规则，作状态字段对照 | 参考 |
| `skills/dramake/references/en/directing-camera-and-pacing.md` | 英文导演参考：一意图、运镜合同与冲击镜头 | 与中文同规则，作镜头字段对照 | 参考 |
| `skills/dramake/references/en/editing-delivery-and-release.md` | 英文剪辑参考：时间线、标准化与发布门 | 与中文同规则，作交付字段对照 | 参考 |
| `skills/dramake/references/en/format-routing.md` | 英文形态路由：短片、单元剧、连续剧与画幅 | 与中文版同规则，作形态字段对照 | 参考 |
| `skills/dramake/references/en/generation-blocks-and-edit-beats.md` | 英文双时间尺度：生成段、剪辑节拍与负载 | 与中文版同规则，作节拍字段对照 | 参考 |
| `skills/dramake/references/en/identity-voice-and-reference-locks.md` | 英文身份锁：母版短期态、参考职权与文字层 | 与中文版同规则，作权威矩阵对照 | 参考 |
| `skills/dramake/references/en/model-router.md` | 英文模型路由：能力解析、Wan绑定与八问 | 与中文版同规则，作模型卡字段对照 | 参考 |
| `skills/dramake/references/en/physics-and-failure-modes.md` | 英文物理门：接触链、运动向量与失败级别 | 与中文版同规则，作物理合同对照 | 参考 |
| `skills/dramake/references/en/previsualization-and-coverage.md` | 英文预演：三层资产、覆盖试拍与冻结帧 | 与中文版同规则，作预演流程对照 | 参考 |
| `skills/dramake/references/en/production-operations-and-recovery.md` | 英文任务运维：指纹、幂等、候选谱系与恢复 | 与中文版同规则，作任务状态对照 | 参考 |
| `skills/dramake/references/en/project-state.md` | 英文项目状态：事实源、DAG与父子门禁 | 与中文版同规则，作状态文件对照 | 参考 |
| `skills/dramake/references/en/prompt-compiler.md` | 英文提示词编译器：九段骨架与模式差异 | 与中文版同规则，作提示词结构对照 | 参考 |
| `skills/dramake/references/en/qa-and-repair.md` | 英文QA修复：证据包、四门、五决定与预算 | 与中文版同规则，作QA字段对照 | 参考 |
| `skills/dramake/references/en/reference-graph-and-storyboard-images.md` | 英文参考图谱：职责依赖、设定图与分镜图 | 与中文版同规则，作参考清单对照 | 参考 |
| `skills/dramake/references/en/series-memory-and-source-adaptation.md` | 英文系列记忆：分层检索、知识揭示与时间线 | 与中文版同规则，作记忆字段对照 | 参考 |
| `skills/dramake/references/en/spatial-blocking-and-world-state.md` | 英文空间图：锚点、走位、镜面巨物与反向检查 | 与中文版同规则，作空间字段对照 | 参考 |
| `skills/dramake/references/en/story-and-pacing.md` | 英文故事节奏：剧情合同、笑点与抖音预设 | 与中文版同规则，作节奏字段对照 | 参考 |
| `skills/dramake/references/en/style-and-medium-locks.md` | 英文画风锁：写实宠物、动画介质与服装结构 | 与中文版同规则，作介质字段对照 | 参考 |
| `skills/dramake/references/format-routing.md` | 形态路由：短片、单元剧、连续剧与横竖画幅 | 可直接做形态选择和双版本规则 | 采纳 |
| `skills/dramake/references/generation-blocks-and-edit-beats.md` | 生成段与剪辑节拍：8–30秒容器、2–8秒节拍 | 可直接做双尺度拆分与事件负载预算 | 采纳 |
| `skills/dramake/references/identity-voice-and-reference-locks.md` | 身份、声线与参考锁：双态、权威矩阵、道具ID | 可直接做漂移防控与参考职责规则 | 采纳 |
| `skills/dramake/references/model-router.md` | 模型路由：运行时能力、Wan长对白与八问 | 可直接做模型卡与能力核实流程 | 采纳 |
| `skills/dramake/references/physics-and-failure-modes.md` | 物理合同：接触链、世界与屏幕向量、失败分级 | 可直接做动作提示词与物理验收门 | 采纳 |
| `skills/dramake/references/previsualization-and-coverage.md` | 预演：长期母版、覆盖试拍与冻结关键帧 | 可直接做付费前预演门与参考职责 | 采纳 |
| `skills/dramake/references/production-operations-and-recovery.md` | 任务运维：请求指纹、幂等、候选谱系与恢复 | 可直接做任务状态机与断点恢复规则 | 采纳 |
| `skills/dramake/references/project-state.md` | 项目状态：事实源、状态机、DAG与父子依赖 | 可直接做drama-plus状态文件规范 | 采纳 |
| `skills/dramake/references/prompt-compiler.md` | 提示词编译器：九段骨架、模式差异与失效 | 可直接做统一prompt模板与预览规则 | 采纳 |
| `skills/dramake/references/qa-and-repair.md` | QA修复：证据包、六门、五决定与最小修复 | 可直接做验收分级与修复决策规则 | 采纳 |
| `skills/dramake/references/reference-graph-and-storyboard-images.md` | 参考图谱：职责依赖、角色设定图与分镜图 | 可直接做参考资产清单与生成顺序 | 采纳 |
| `skills/dramake/references/series-memory-and-source-adaptation.md` | 系列记忆：分层检索、人物知识、时间线与记忆门 | 可直接做长剧事实账本规则 | 采纳 |
| `skills/dramake/references/spatial-blocking-and-world-state.md` | 空间地图：锚点、走位、镜面巨物与反向检查 | 可直接做空间连续性检查规则 | 采纳 |
| `skills/dramake/references/story-and-pacing.md` | 故事合同、铺垫反转、抖音高密度节奏预设 | 可直接做剧情门禁与节奏模板 | 采纳 |
| `skills/dramake/references/style-and-medium-locks.md` | 画风介质锁：真人、宠物混合、动画与品牌 | 可直接做介质负词与表演模式规则 | 采纳 |
| `skills/dramake/SKILL.en.md` | 英文主Skill：十条铁律、状态机与门禁 | 英文总览与中文版同规则，作术语对照 | 参考 |
| `skills/dramake/SKILL.md` | 主Skill：十条铁律、状态机、门禁与交付分级 | 可直接拆成drama-plus总控与验收流程 | 采纳 |

## zenstory-1

| .agents/notes/implemented/architecture/2026-07-16-rule-tiers-and-script-boundary.md | 规则四级分级，脚本只校验确定性结构 | 给每条规则标约束力级别，避免把创作判断写成硬校验 | 采纳 |
| .agents/notes/implemented/architecture/2026-07-26-self-contained-skills.md | 每个技能目录独立可装，不跨技能链接文件 | 提示词包按阶段切分并自包含，避免断链和版本错位 | 参考 |
| .agents/notes/implemented/architecture/2026-08-22-creator-first-five-documents.md | 每集只留五份创作者 Markdown：剧本到视频提示词 | 用五份中文文档做唯一真相源，替代 JSON 流水线 | 采纳 |
| .agents/notes/implemented/architecture/2026-09-26-payoff-first-adaptation-and-rhythm-profile.md | 爽点表先行选段、项目节奏档案、运镜逐镜选、时代锚点 | 给出首钩/爽点密度/镜长/运镜的可执行规则与默认数值 | 采纳 |
| .agents/notes/implemented/bug-fix/2026-09-28-mixed-cut-audio-format.md | 混剪统一采样率声道，音频解码后只编码一次 AAC | 剪辑实现细节，对提示词与剧作规则无迁移价值 | 忽略 |
| .agents/notes/implemented/bug-fix/2026-09-28-model-scoped-reaction-default.md | 反应镜配方只对 H3 生效，不外推到其他模型 | 提示词写法必须写明目标模型与证据适用边界 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-current-guide-contracts.md | 26 份文档对齐创作台/五文档/参考输入契约 | 文档一致性维护记录，无可复用创作规则 | 忽略 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-assets.md | 资产信息只写进唯一视觉设定文档，不建旧决策文件 | 确立视觉设定单文档制与声音参考单行写法 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-core.md | 核心技能 18 份文档对齐五文档与检查器实际行为 | 局部任务只核对已有文档，不为跑检查补造上游 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-develop.md | 开发文档区分机械校验与语义审查的能力边界 | 提醒结构校验通过不等于来源未被等长改写 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-edit.md | 剪辑文档区分视频原声、独立配音与环境声 | 剪辑工具能力边界说明，与剧作规则无关 | 忽略 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-image-prompts.md | IMG 是提示词条目，REF 是真实图，PLAN 是挂图计划 | 三种参考标记分清，避免把提示词当已出图 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-knowhow.md | 维护者卡固定未亲见媒体，观察归他人报告 | 评测归因规范，与短剧创作规则无关 | 忽略 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-novel-analyze.md | 缺章不计覆盖，原文定位可写在情节点白描里 | 原著分析要保留可回溯定位与覆盖率门禁 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-produce.md | 生产失败不得改上游动作，交回创作与创作者 | 生产只执行不改稿，失败要回到创作层 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-review.md | 审查依据对齐脚本能力，工艺建议不升级为阻断 | 审查只报证据，规则分级不因审查而收紧 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-storyboard.md | 关键帧写当前画面绝对状态，不写与上一镜相同 | 关键帧提示词写成可执行的绝对状态句 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-video-prompts.md | 视频提示词不设通用字数门槛，并行通道按需写 | 提示词按内容与模型上限定长，不设字数门槛 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-15-polish-drama-write.md | VO 占比按去空白留标点口径，冲突检查按条件启用 | 给出可复核的台词时长与 VO 统计口径 | 参考 |
| .agents/notes/implemented/bug-fix/2026-10-20-end-on-peak-keeps-outgoing-pressure.md | 集尾停在峰值那一拍，并与下一集压力同刻发生 | 把钩子写进集尾，不删压力拍也不加余韵 | 采纳 |
| .agents/notes/implemented/bug-fix/2026-10-20-timing-chain-constraints-surface-early.md | 定档时就暴露镜长、语速、整数秒等时长冲突 | 节奏参数前置校验，避免到分镜才发现装不下 | 采纳 |
| .agents/notes/implemented/feature/2026-08-06-single-page-creator-dashboard.md | 创作台一页无标签，屏蔽工程细节（已被推翻） | 产品界面原则，与创作规则无关 | 忽略 |
| .agents/notes/implemented/feature/2026-09-26-dashboard-progress-first-screen-copy.md | 分集进度按五文档计算，正文回首屏，提示词可复制 | 界面交互细节，无创作规则可迁移 | 忽略 |
| .agents/notes/implemented/feature/2026-09-27-dashboard-v2-stage-views.md | 按阶段分视图，服务端解析五文档并提供只读接口 | 文档结构化解析思路，属界面实现 | 忽略 |
| .agents/notes/implemented/feature/2026-09-27-edit-cut-continuity.md | 同场景自动接镜、切点亮度与坏帧报告、对白入出点 | 对白入 0.25 秒、出留 0.4 秒、整段≥1.2 秒可作剪辑默认 | 参考 |
| .agents/notes/implemented/feature/2026-09-27-edit-screen-text-overlay.md | 画面文字四种样式写进剪辑单，Remotion 叠层渲字 | 画面文字交后期叠层，不指望视频模型写字 | 参考 |
| .agents/notes/implemented/feature/2026-09-28-edit-continuous-moves-and-bed.md | 运镜按速度写、环境声跨切点循环、接镜提醒 | 运镜速度与环境声写法，属剪辑工具细节 | 忽略 |
| .agents/notes/implemented/feature/2026-09-28-edit-still-cuts.md | 静帧段、运镜与配音装进同一份剪辑单 | 静态漫剧可用关键帧加配音直接出片 | 参考 |
| .agents/notes/implemented/feature/2026-09-28-edit-voice-across-cuts.md | 配音字幕可跨切点，按有声区间核对重叠 | L-cut/J-cut 与整片时间线核对思路 | 忽略 |
| .agents/notes/implemented/feature/2026-09-28-reaction-contact-keyframe-framing.md | 反应镜先点名情绪再给两处泄露；接触动作按类型拆镜 | 反应镜与接触动作的可复制提示词配方 | 采纳 |
| .agents/notes/implemented/feature/2026-09-28-voice-delivery-and-model-choice.md | 角色音色靠参考音频绑定，台词按括注写语气 | 配音写法：参考音色加逐句语气说明 | 采纳 |
| .agents/notes/implemented/feature/2026-09-28-voice-reference-binding.md | 视频提示词加参考音频行，绑定角色音色并校验 | 把音色参考写进提示词并绑到具体台词 | 参考 |
| .agents/notes/implemented/feature/2026-10-20-partial-check-groups-in-frame-locks.md | 检查器支持局部核对、交付分组与入画锁范围 | 每写完一份文档就局部校验，不必等五份齐 | 参考 |
| .agents/notes/implemented/feature/2026-10-20-scene-blocking-and-camera-terms.md | 站位两层写：场景锚点管全场，提示词按机位写前后景 | 解决隔桌相对等深度关系写不出来的问题 | 采纳 |
| .agents/notes/implemented/feature/2026-10-20-seedance-2-limits-shot-load.md | Seedance 上限、一镜容量、参考图取舍与首尾帧转场 | 给出参考图优先级与超载时删并拆的做法 | 采纳 |
| .agents/notes/implemented/process/2026-07-21-private-knowhow-and-protected-release-gate.md | 私有 knowhow 技能与发布门禁留在公共树之外 | 发布边界流程，与创作规则无关 | 忽略 |
| .agents/notes/implemented/process/2026-09-08-model-behavior-probes-tracked-in-repo.md | 模型实测数字统一记入一张观察表并标样本量 | 规则里的实测数字要有出处与适用边界 | 参考 |
| .agents/notes/implemented/process/2026-09-16-readme-for-readers-not-engines.md | README 按读者顺序重排，删掉划边界的句子 | 对外文档写法，与创作规则无关 | 忽略 |
| .agents/notes/implemented/process/2026-09-16-readme-masthead.md | 六个仓库 README 统一居中 masthead 与徽章 | 品牌排版规范，与短剧创作无关 | 忽略 |
| .agents/notes/implemented/process/2026-09-18-readme-real-outputs-and-faq.md | README 用真实产出节选和十条 FAQ 替代说明文字 | 用真实样例证明规则可执行，属对外文档 | 忽略 |
| .agents/notes/implemented/process/2026-10-03-clawhub-distribution.md | ClawHub 发布用显式清单与单一写入器 | 分发流程，与技能内容无关 | 忽略 |
| .agents/notes/implemented/process/2026-10-03-source-release-contract.md | 稳定 tag 绑定源码、CI 与发布产物的发布契约 | 发布工程契约，与创作规则无关 | 忽略 |
| .agents/notes/implemented/process/2026-10-20-reference-examples-independent-of-benchmark.md | 技能示例必须与评测原著无关，改用合成内容 | 示例要合成改写，避免泄题与过拟合 | 参考 |
| .agents/notes/implemented/simplification/2026-08-18-no-hand-maintained-hashes-in-artifacts.md | 产物不写人工维护的哈希，只留 owner+artifact | 引用不写哈希，上游改动无需全链重绑 | 参考 |
| .agents/notes/implemented/simplification/2026-10-15-retire-legacy-authoring-templates.md | 退役 16 份旧模板，只保留五文档入口 | 只留一条创作入口，旧格式移出技能包 | 参考 |
| .agents/notes/implemented/simplification/2026-10-20-retire-legacy-json-checkers.md | 旧 JSON 检查器移出技能，只留一套检查口径 | 避免两套互斥校验同时出现在包里 | 参考 |
| .agents/notes/implemented/testing/2026-08-07-tests-prove-behavior-not-prose.md | 测试证明行为，不钉死文档文案 | 规则包测试验结构契约而非字句 | 参考 |
| .agents/notes/implemented/testing/2026-09-26-model-probe-round.md | 一轮实测核对模型断言，动作终点改写地标 | 动作终点用接触点/地标，不用厘米 | 采纳 |
| .agents/notes/rejected/feature/2026-09-26-dashboard-benchmark.md | 对标主流短剧工具后的创作台改进提案（被否） | 列出行业通用能力：逐镜表、资产卡、复制提示词 | 参考 |
| .clawhub/README.md | ClawHub 包闭包、指纹与冷启动发布规则 | 分发打包规则，与创作内容无关 | 忽略 |
| AGENTS.md | 仓库硬规则：技能自包含、知识优先、规则分级、审查分离 | 可直接搬成技能包的组织与写作公约 | 采纳 |
| CLAUDE.md | 仅一行 @AGENTS.md 引用 | 无实质内容，只做入口跳转 | 忽略 |
| CONTRIBUTING.md | 贡献规范：知识优先、四级规则、来源边界、测试要求 | 规则分级与来源边界的可执行细则 | 参考 |
| DESIGN.md | 创作台设计：阶段视图、保存语义、可访问性与视觉语言 | 界面设计原则，可作产品参考 | 忽略 |
| docs/character-consistency-across-shots.md | 跨镜一致性三层：连续性锁、参考标记、冻结关键帧 | 最可直接落地的跨镜一致性规则体系 | 采纳 |
| docs/comic-drama-workflow.md | 漫剧全流程：五文档、生产确认、静态漫剧剪辑与卡点表 | 给出端到端流程与常见卡点的处置办法 | 采纳 |
| docs/open-source-short-drama-pipeline.md | 英文版流水线总览与 11 个技能职责表 | 技能分工表可作包结构与路由参考 | 参考 |
| docs/real-outputs.md | 四份文档同一镜头的真实节选与检查器报错 | 提供五文档写法与提示词格式的范本 | 参考 |
| docs/real-outputs_EN.md | 上一篇的英文对照版，内容相同 | 英文对外材料可复用，无新增规则 | 忽略 |
| docs/source-release.md | 源码发布契约：tag 绑定 CI 与发布资产 | 发布流程说明，与创作无关 | 忽略 |
| evaluations/content-quality-cases/01-romance-missed-voice.md | 情感题面：未发送语音只能证明未发出，不能证明动机 | 单集命题卡模板：已知事实+必须保留+禁止偷懒 | 参考 |
| evaluations/content-quality-cases/02-comedy-wrong-banquet.md | 生活喜剧题面：坐错满月席，靠身份错位升级 | 负对照约束写法，防止硬加悬疑与倒计时 | 参考 |
| evaluations/content-quality-cases/03-workplace-credit.md | 职场题面：九十秒死线内用修订记录争署名 | 字面死线加有限证据的命题写法 | 参考 |
| evaluations/content-quality-cases/04-family-night-shift.md | 家庭题面：姐弟二选一，两条路都可执行 | 价值冲突题面，选择必须来自人物 | 参考 |
| evaluations/content-quality-cases/05-suspense-empty-room.md | 悬疑题面：两只杯子改变调查方向，保留普通解释 | 线索题面要保留至少一种日常解释 | 参考 |
| evaluations/content-quality-cases/06-revenge-public-toast.md | 复仇题面：公开身份与潜伏收益互斥，要有代价 | 爽点题面要求只牺牲互斥部分 | 参考 |
| evaluations/content-quality-cases/07-rural-rain-shelter.md | 乡村生活流题面：母女扶秧苗，不靠往事说明 | 生活流负对照：不要二选一、倒计时、事故 | 参考 |
| evaluations/content-quality-cases/08-fantasy-three-breaths.md | 幻想题面：三息借剑，风格化节拍不换算秒数 | 世界观节拍可替代现实秒数计时 | 参考 |
| evaluations/content-quality-cases/09-historical-ledger-margin.md | 古装题面：账页朱砂只能证明后添，不能指认伪造 | 证据强度分级写进题面，避免越权结论 | 参考 |
| evaluations/content-quality-cases/10-sports-pair-oar.md | 竞技题面：停桨保搭档还是保单人艇资格 | 双输选项题面，损失不得在结尾自动撤销 | 参考 |
| evaluations/content-quality-cases/11-slice-life-clothesline.md | 生活流题面：天台晾衣绳，靠分寸感推进关系 | 小事推进关系的写法，结尾可安静开放 | 参考 |
| evaluations/content-quality-cases/12-scifi-cooling-rail.md | 科幻题面：七十五秒内封管撤离，动作容量可信 | 死线加装备限制写出可信换策 | 参考 |
| evaluations/content-quality-cases/13-music-borrowed-bow.md | 音乐题面：借备用弓影响独奏稳定，两路都有价值 | 代价必须具体到可感的能力下降 | 参考 |
| evaluations/content-quality-cases/14-folk-horror-wet-hem.md | 民俗惊悚题面：湿衣角与水痕只给不确定线索 | 惊悚靠声音空间误判，不用全知揭底 | 参考 |
| evaluations/content-quality-cases/15-children-kite-alley.md | 儿童喜剧题面：风筝压豆皮，靠小麻烦出笑点 | 轻量题材不升级成大事件的约束写法 | 参考 |
| evaluations/content-quality-cases/16-rescue-three-locks.md | 救援题面：四十五秒内三道锁扣，状态可核对 | 把完成标准写成可核对的物理状态 | 参考 |
| evaluations/content-quality-generation-prompt.md | 隔离评测出题提示：只读指定技能并输出纯剧本 | 生成提示只读单技能、禁止解释与代码围栏 | 参考 |

## zenstory-2

| evaluations/content-quality-cases/15-children-kite-alley.md | 儿童风筝喜剧的75–100秒命题与约束 | 可作跨题材盲评负样例，检验是否乱套模板 | 参考 |
| evaluations/content-quality-cases/16-rescue-three-locks.md | 工业救援题：三道锁、递减报时与八秒松绳 | 可测试字面死线与可核对完成状态，非创作规则 | 参考 |
| evaluations/content-quality-generation-prompt.md | 中立创作提示：只输出单集剧本正文 | 可复用为隔离A/B生成提示，避免解释与文件操作 | 参考 |
| evaluations/content-quality-judge-prompt.md | 盲评提示：A/B逐维举证并输出固定JSON | 可借其盲评结构与过拟合证据字段 | 参考 |
| evaluations/content-quality-rubric.md | 百分制八维剧本量表与过拟合诊断标签 | 可落成质量评分表和模板化写作检查 | 采纳 |
| evaluations/model-behavior-probes.md | 多模型镜头、口型、音色与尾帧实测写法 | 可直接转成视频提示词避坑规则和验收清单 | 采纳 |
| evaluations/让你管账号/reference-run/RUN-LOG.md | 实跑缺陷日志：VO计时、索引与验收状态 | 提醒工作流须覆盖画外音、索引一致性 | 参考 |
| evaluations/让你管账号/reference-run/剧集/EP001/screenplay.md | EP001剧本：动作白描、VO与画面文字分层 | 示范信息分层写法，可作案头样例 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/creative-brief.md | 创作简报：来源事实逐条绑定可见载体或延后 | 可作改编契约硬规则，防止丢设定 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/_progress.md | 原著分析S0–S5进度表与阈值记录 | 仅流程状态模板，可借阶段清单 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/adaptation-value.md | 按功能判可拍性，并给文字载体换可见方案 | 可作改编评估法：先问功能再看载体 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-1-extract.md | 第1章拆解：穿越、系统绑定、五天百万粉 | 示范开篇一次摆齐能力、短板与死线 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-10-extract.md | 第10章拆解：实弹现场与专业团队对照 | 示范用成片沉默证明内容灵魂 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-11-extract.md | 第11章拆解：首任务结算与老兵新任务 | 示范任务闭环后由人物主动选题 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-12-extract.md | 第12章拆解：老兵素材与公开预告 | 示范三条证词递进累积情感重量 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-13-extract.md | 第13章拆解：预告引争议、对手吴伟登场 | 示范反派攻击资格而非事实 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-14-extract.md | 第14章拆解：谣言升级、沉默被当默认 | 示范交叉剪辑制造舆论压力 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-15-extract.md | 第15章拆解：体制掩护、作品午夜完成 | 示范上级护短与危机重定义 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-16-extract.md | 第16章拆解：MV《如愿》放映完成反转 | 示范让作品内容本身完成辩护 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-17-extract.md | 第17章拆解：数据反转与对手反噬 | 示范用递进数据而非解释完成审判 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-18-extract.md | 第18章拆解：军营敬礼与操场鞠躬 | 示范把网络热度落成集体动作 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-19-extract.md | 第19章拆解：老兵看片并交出军旗 | 示范让被拍摄者确认作品意义 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-2-extract.md | 第2章拆解：手机拍摄、通宵剪辑、押平台 | 示范资源约束逼出主角方法 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-20-extract.md | 第20章拆解：军旗交接与主角不看数据 | 示范用物件交接完成人物弧 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-3-extract.md | 第3章拆解：李林担保、反对者被迫看片 | 示范单点人物扭转群体舆论 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-4-extract.md | 第4章拆解：群体翻转与李林战场回忆 | 示范私人记忆给爆款装情感底座 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-5-extract.md | 第5章拆解：三段市井场景与倒计时 | 示范陌生人反应证明作品破圈 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-6-extract.md | 第6章拆解：泄密误会与领导护短 | 示范误会反转兼塑人物道德底色 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-7-extract.md | 第7章拆解：采访、让功与记者人脉 | 示范用让功动作展示处世能力 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-8-extract.md | 第8章拆解：记者爷爷看片并推动高层 | 示范三个微动作写高位者被打动 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/chapters/ch-9-extract.md | 第9章拆解：军报背书、开放日与征兵热 | 示范把个人作品升级为机构行动 | 参考 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/characters.md | 人物归并只认同指证据，描述称谓不合并 | 防止角色表误并，并保留unresolved交接 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/rhythm-and-emotion.md | 按铺垫—释放—余波追踪情绪点与伏笔 | 可做节奏审查表，提前发现断线 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/story-units.md | 剧情单元按局部戏剧结果闭合切分 | 为分集提供可核查边界，避免按字数切 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/triage.md | 抽样快评：三类可拍性与三处改编风险 | 可在全量拆解前低成本判断值不值得做 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/source-analysis/world.md | 世界设定逐条标出处与不可删难度地基 | 防止改编压掉前提，并暴露需补规则 | 采纳 |
| evaluations/让你管账号/reference-run/项目开发/story-engine.md | 压力=数字+期限，装置条款先定后写 | 可直接做故事引擎与金手指代价模板 | 采纳 |
| examples/README.md | 三套示例目录导航与用途说明 | 仅入口索引，无独立创作规则 | 忽略 |
| examples/creator-first/EP001/分镜.md | 22镜分镜：站位、轴线、单一动作与起止 | 可直接转成分镜提示词规范与自检表 | 采纳 |
| examples/creator-first/EP001/剧本.md | EP001紧凑剧本：画面文字、VO与动作 | 示范信息分层，可作剧本书写样例 | 参考 |
| examples/creator-first/EP001/图片提示词.md | 角色三视图、场景板与道具板提示词 | 可直接复用资产提示词结构和负面约束 | 采纳 |
| examples/creator-first/EP001/视觉设定.md | 人物场景道具锚点与跨镜连续性锁 | 可作视觉设定模板，锁定跨镜一致性 | 采纳 |
| examples/creator-first/EP001/视频提示词.md | 每镜静态锚点、状态链、终点与声音 | 可直接落成视频提示词生成与验收模板 | 采纳 |
| examples/creator-first/README.md | 示例说明：22镜62秒与首帧压力 | 提供节奏参数与集尾钩子样例 | 参考 |
| examples/excerpt-chain/EP001-分镜.md | 分镜写覆盖、观众可见性与揭示条件 | 防止信息提前泄露或漏交代 | 采纳 |
| examples/excerpt-chain/EP001-剧本.md | 生产稿格式，压力升级改变实物与权力 | 可作剧本书写与交稿自检规则 | 采纳 |
| examples/excerpt-chain/EP001-视频提示词.md | 母版/补拍分层，参考图单职责绑定 | 规范补拍不覆盖母版与引用验收 | 采纳 |
| examples/excerpt-chain/EP001-资产设定.md | 资产板按识别、状态、复用职责写提示 | 避免装饰细节污染资产一致性 | 采纳 |
| examples/excerpt-chain/README.md | 四份节选文档的交接索引 | 仅目录导航，无独立规则 | 忽略 |
| examples/golden-project/README.md | 八集回归夹具说明与校验入口 | 仅测试维护说明，非创作方法 | 忽略 |
| examples/golden-project/剧集/EP001/assets/image-prompts.md | EP001三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP001/screenplay.md | 面馆首集：账本规则与一碗面 | 示范用单一物件承载主题规则 | 参考 |
| examples/golden-project/剧集/EP001/storyboard/keyframe-prompts.md | EP001五镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP001/storyboard/video-prompts.md | EP001每镜15秒运动提示与状态落点 | 示范用PSTATE声明镜头结束状态 | 参考 |
| examples/golden-project/剧集/EP002/assets/image-prompts.md | EP002三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP002/screenplay.md | 十元纸币回收与账本状态改写 | 示范用道具闭环兑现上集承诺 | 参考 |
| examples/golden-project/剧集/EP002/storyboard/keyframe-prompts.md | EP002三镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP002/storyboard/video-prompts.md | EP002三镜运动提示与纸币状态落点 | 仅回归样例，PSTATE写法可借鉴 | 参考 |
| examples/golden-project/剧集/EP003/assets/image-prompts.md | EP003三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP003/screenplay.md | 雨夜旧人携铁盒重提十二年旧账 | 示范以未开盒制造跨集悬念 | 参考 |
| examples/golden-project/剧集/EP003/storyboard/keyframe-prompts.md | EP003五镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP003/storyboard/video-prompts.md | EP003五镜运动提示与铁盒关闭状态 | 示范以PSTATE保持悬念不提前泄露 | 参考 |
| examples/golden-project/剧集/EP004/assets/image-prompts.md | EP004三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP004/screenplay.md | 欠条背面改写偿还对象为下一位 | 示范用反转文字升级主题 | 参考 |
| examples/golden-project/剧集/EP004/storyboard/keyframe-prompts.md | EP004四镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP004/storyboard/video-prompts.md | EP004四镜运动提示与欠条状态落点 | 示范用PSTATE控制证据逐层揭示 | 参考 |
| examples/golden-project/剧集/EP005/assets/image-prompts.md | EP005三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP005/screenplay.md | 收不收本金的两难与旧账注 | 示范把主题冲突写成可演选择 | 参考 |
| examples/golden-project/剧集/EP005/storyboard/keyframe-prompts.md | EP005四镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP005/storyboard/video-prompts.md | EP005四镜运动提示与旧账页状态 | 示范用PSTATE承载主题揭示 | 参考 |
| examples/golden-project/剧集/EP006/assets/image-prompts.md | EP006三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP006/screenplay.md | 儿子送夜班热汤照片证善意跨代 | 示范用照片作独立可见证据 | 参考 |
| examples/golden-project/剧集/EP006/storyboard/keyframe-prompts.md | EP006五镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |
| examples/golden-project/剧集/EP006/storyboard/video-prompts.md | EP006五镜运动提示与照片揭示状态 | 示范用PSTATE承载证据出现 | 参考 |
| examples/golden-project/剧集/EP007/assets/image-prompts.md | EP007三条占位式资产图提示词 | 仅回归占位，缺具体视觉锚点 | 忽略 |
| examples/golden-project/剧集/EP007/screenplay.md | 接力面券规则与十元纸币再投入 | 示范用使用规则收束主题 | 参考 |
| examples/golden-project/剧集/EP007/storyboard/keyframe-prompts.md | EP007六镜起止帧占位提示词 | 仅结构占位，无可复用视觉细节 | 忽略 |

## zenstory-3

| examples/golden-project/剧集/EP008/storyboard/keyframe-prompts.md | 每镜START/END两帧，仅复用身份、道具状态与场景地理 | 提示词写法：首尾帧成对命名可借，正文需补构图动作 | 参考 |
| examples/golden-project/剧集/EP008/storyboard/video-prompts.md | 视频提示词模板：15秒竖屏、节拍、表演人、锁定PSTATE | 可执行规则：绑台词、定终态、禁新增事件，直接写进视频模板 | 采纳 |
| examples/golden-project/输入/premise.md | 一句话梗概：账本规则加一笔本金的三选一困境 | 背景资料：示范梗概=一条物件规则+一个不可回避的选择 | 参考 |
| examples/golden-project/项目开发/creative-brief.md | 创作简报：意图、创作者契约、形式边界、戏剧承诺、接受记录 | 示例：字段演示完整，空白模板见198 | 参考 |
| examples/golden-project/项目开发/story-engine.md | 故事引擎：回路、可升级状态表、FACT证据表、制作方向 | 示例：状态表写法可看，空白模板见199 | 参考 |
| examples/README.md | 示例目录说明：三套样例用途与默认入口 | 背景资料：只用于定位样例，无创作规则 | 忽略 |
| maintainers/skills/short-drama-knowhow/references/blind-forward-eval.md | 盲测协议：匿名对照包、八维rubric、独立审查 | 流程：规则上线前A/B验收，非创作规则 | 参考 |
| maintainers/skills/short-drama-knowhow/references/cards-and-coverage.md | 观察卡/决策卡YAML与题材×机制覆盖矩阵 | 知识治理schema，过重；仅借观察与解释分栏 | 参考 |
| maintainers/skills/short-drama-knowhow/references/promotion-ledger.md | 规则晋升台账：决策、哈希、审查、回滚四字段 | 维护者版本治理，与短剧创作无关 | 忽略 |
| maintainers/skills/short-drama-knowhow/references/prompt-production-learning.md | 沿文本链学提示词：五轴选样、prompt_role、压缩公式 | 提示词写法：prompt_role与preserve_set+失效边界可直接用 | 采纳 |
| maintainers/skills/short-drama-knowhow/references/synthesis-and-promotion.md | 去标识、反复刻、公共候选包与晋升门槛 | 流程：吸收外部语料时的去复刻检查清单 | 参考 |
| maintainers/skills/short-drama-knowhow/SKILL.md | 维护者11步：授权隔离、通读全链、卡片、盲测、晋升 | 背景资料：方法总纲，非创作规则 | 参考 |
| README.md | 仓库总览：11技能流水线、五份文档、预览确认再生产 | 背景资料：确认五文档与preview-confirm-run原则 | 参考 |
| README_EN.md | 中文README的英文镜像，含安装与FAQ | 背景资料：与167重复，无新增规则 | 忽略 |
| skills/short-drama/references/audience-reveal.md | 按事实列揭示权限：来源、本镜权限、载体、时机、遮挡 | 可执行规则：分镜增"信息权限"六字段，一条事实一条判断 | 采纳 |
| skills/short-drama/references/contract-and-ownership.md | 契约与所有权：非瀑布流程、输出语言、ID体系、规则分级 | 可执行规则：IMG/REF/PLAN分层与语言优先级 | 采纳 |
| skills/short-drama/references/creator-documents.md | 五份文档字段语法：剧本、视觉设定、分镜、图/视频提示词 | 模板：最完整的产出规范，可直接落drama-plus | 采纳 |
| skills/short-drama/references/creator-workflow.md | 创作者优先流程：按需五文档、请求范围、三处停下 | 可执行规则：范围即交付、不预建空文件 | 采纳 |
| skills/short-drama/references/form-cards/Q版表达.md | Q版形态卡：头身比硬约束、色块记号、符号层与文字预留 | 模板：形态卡四层拆分与"一镜一因果" | 采纳 |
| skills/short-drama/references/form-cards/二维动态漫.md | 二维动态漫：剪影色块、四层拆分、限动与口型策略 | 可执行规则：一镜只让承担因果的一层全动 | 采纳 |
| skills/short-drama/references/form-cards/风格化三维.md | 风格化三维：比例剪影、接触点、材质响应、摄影机动机 | 提示词写法：接触/重量与轴线连续性的可验证描述 | 采纳 |
| skills/short-drama/references/form-cards/国漫二次元.md | 国漫二次元：脸眼发结构差异、氛围色不得吃识别色 | 可执行规则：防角色趋同的枚举式锚点 | 采纳 |
| skills/short-drama/references/form-cards/实拍.md | 实拍形态卡：造型状态、光源方向、可表演动作与现场声 | 提示词写法：情绪写成症状是反模式，造型状态逐镜可比 | 采纳 |
| skills/short-drama/references/form-cards/水墨笔触.md | 水墨形态卡：浓淡干湿飞白洇化留白与不可散边缘 | 提示词写法：把风格词翻成六项可执行墨性 | 采纳 |
| skills/short-drama/references/knowhow-index.md | 规则路由：主题→负责技能→边界，含四级与冲突优先级 | 可执行规则：四级分层+冲突优先级做规则库骨架 | 采纳 |
| skills/short-drama/references/look-development.md | Look Dev：三类代表帧、稳定项/可变量/失效信号 | 可执行规则：删掉风格名后仍能验收的写法 | 采纳 |
| skills/short-drama/references/pickup-and-alternate.md | 母版/补拍/替代版职责与逐项去向交代 | 可执行规则：补拍不得静默替代母版 | 参考 |
| skills/short-drama/references/production-form-profiles.md | 制作形态九维卡与六形态连续性必带项对照 | 可执行规则：形态→必带/可省字段映射 | 采纳 |
| skills/short-drama/references/reference-roles.md | 参考图九种用途及各自可控制/不得控制范围 | 可执行规则：参考图role表做提示词入参校验 | 采纳 |
| skills/short-drama/references/runtime-preflight.md | 项目定位与原子写入、只读当前输入的预检 | 工程写入纪律，非创作规则 | 忽略 |
| skills/short-drama/SKILL.md | 路由技能：阶段owner表、初始化参数、生产边界 | 流程：阶段路由与profile写入顺序可照搬 | 参考 |
| skills/short-drama-assets/references/asset-review-checklist.md | 资产审查清单：机械/语义/craft/taste四级 | 可执行规则：资产生成后的自动+人工检查表 | 采纳 |
| skills/short-drama-assets/references/character-and-look.md | Character最小识别集与Look相容组合的分层方法 | 可执行规则：锚点覆盖侧背远景，模板不得覆盖身份 | 采纳 |
| skills/short-drama-assets/references/continuity-delta.md | 状态表与变化记录：前后值、原因、范围、受影响ID | 可执行规则：五组状态与集间交接检查 | 采纳 |
| skills/short-drama-assets/references/continuity-lock.md | 连续性锁语法：锁面逐字进三类正文，粘词/否定不算 | 可执行规则：跨镜一致性的词级校验，强烈建议 | 采纳 |
| skills/short-drama-assets/references/era-anchors.md | 时代锚点：按原著事实定年代，旧词须有来源 | 可执行规则：防现代戏被写成年代戏 | 采纳 |
| skills/short-drama-assets/references/identity-vs-variant.md | 身份/变体/复用四选一判断与误判案例 | 可执行规则：资产去重决策树 | 采纳 |
| skills/short-drama-assets/references/location-and-view.md | Location存地理、View存方向与状态，禁止裸左右 | 可执行规则：空间用相对锚点，防反打左右翻转 | 采纳 |
| skills/short-drama-assets/references/occurrence-extraction.md | 逐段提取出现证据：六问、四种出现方式、指代不猜 | 可执行规则：从剧本抽资产的取证流程 | 采纳 |
| skills/short-drama-assets/references/prop-and-state.md | 道具身份与状态分离，四种可读文字政策 | 可执行规则：exact_readable等文字政策 | 采纳 |
| skills/short-drama-assets/references/stage-contract.md | 资产阶段契约：AST/CON规则表与四级分级 | 可执行规则：规则ID+分级做规则库骨架 | 采纳 |
| skills/short-drama-assets/references/voice-direction.md | 声音方向：参考音频用途边界、选型判据、专名发音 | 可执行规则：音色参考控制/不得控制边界 | 采纳 |
| skills/short-drama-assets/SKILL.md | 资产拆解流程：身份/变体/瞬态三分与连续性锁 | 流程：可作资产agent系统提示 | 采纳 |
| skills/short-drama-develop/assets/creative-brief.md | 创作简报空白模板：九节，含节奏档案JSON | 模板：字段比158更全，可做表单 | 采纳 |
| skills/short-drama-develop/assets/story-engine.md | 故事引擎空白模板：回路、状态表、装置契约、跨集记忆 | 模板：DEV条款与setup台账可直接用 | 采纳 |
| skills/short-drama-develop/references/adaptation-craft.md | 改编压缩：功能账本、先删线再合并、信息视觉化阶梯 | 可执行规则：删线五问与move_earlier补偿 | 采纳 |
| skills/short-drama-develop/references/creative-reference-intake.md | 参考作品摄取：机制摘要YAML、可影响/不可复制清单 | 模板：对标剧拆机制，防原句与桥段复刻 | 采纳 |
| skills/short-drama-develop/references/director-brief-craft.md | 导演阐述：可验收约束、单集/风格速记写法与反模式 | 提示词写法：把"高级感"改成可判定约束 | 采纳 |
| skills/short-drama-develop/references/episode-design.md | 单集契约：进入状态、钩子、升级链、兑现、出去状态 | 模板：分集设计最完整一篇，可做episode模板 | 采纳 |
| skills/short-drama-develop/references/genre-and-hook-playbook.md | 跨题材压力机制对照表+各题材因果链与钩子 | 可执行规则：按压力机制而非标签选写法 | 采纳 |
| skills/short-drama-develop/references/genre-cards.md | 题材卡索引：召回规则、冲突优先级、15卡一览 | 可执行规则：一次只读一张卡，卡不进交付物 | 参考 |
| skills/short-drama-develop/references/genre-cards/动作任务.md | 动作卡：每次前进换掉一样东西，阶段达成必留损耗 | 可执行规则：任务状态与损耗追踪 | 参考 |
| skills/short-drama-develop/references/genre-cards/复仇打脸.md | 复仇卡：每次翻盘让对手失去一样可执行权力 | 可执行规则：打脸必须改变权力位置，不是亮身份 | 采纳 |
| skills/short-drama-develop/references/genre-cards/古装权谋.md | 古装权谋卡：礼制位分作货币，胜利须换成规矩认可 | 可执行规则：用座次/文书/通传体现权力变化 | 参考 |
| skills/short-drama-develop/references/genre-cards/豪门婚恋.md | 豪门婚恋卡：不对等关系被使用、反抗、重新协商 | 可执行规则：甜虐都要落在条款/门禁等可执行物 | 参考 |
| skills/short-drama-develop/references/genre-cards/家庭关系.md | 家庭关系卡：照料与伤害同一双手，边界真的移动 | 可执行规则：群体按"能做什么"分区反应 | 参考 |
| skills/short-drama-develop/references/genre-cards/逆袭.md | 逆袭卡：把"看不起"写成当众动作，同集兑现首次打脸 | 可执行规则：第一次打脸不拖后，保留喜剧反应 | 参考 |
| skills/short-drama-develop/references/genre-cards/破镜重圆.md | 破镜重圆卡：分离是证明条件，误会分四型 | 可执行规则：先定谁误会谁，再排信息释放 | 参考 |
| skills/short-drama-develop/references/genre-cards/亲子隐秘.md | 亲子隐秘卡：孩子有自己目标，名分落地才算回报 | 可执行规则：孩子知情分层与硬期限 | 参考 |
| skills/short-drama-develop/references/genre-cards/身份错位.md | 身份错位卡：外部任务逼身份作选择，设定梗不作情节 | 可执行规则：先推进任务再吃身份余波 | 参考 |
| skills/short-drama-develop/references/genre-cards/生活流.md | 生活流卡：小目标被现实成本卡住，留下可见余波 | 可执行规则：低强度也要有物件/距离/承诺变化 | 参考 |
| skills/short-drama-develop/references/genre-cards/系统流.md | 系统流卡：奖励先行，面板信息差制造打脸 | 可执行规则：面板只拍视线，数值后期叠加 | 参考 |
| skills/short-drama-develop/references/genre-cards/仙侠修真.md | 仙侠卡：力量规则带代价，境界差落到可复用画面语言 | 可执行规则：法术少而准，用余波承载强度 | 参考 |
| skills/short-drama-develop/references/genre-cards/悬疑规则.md | 悬疑规则卡：每验证一条规则付一次代价 | 可执行规则：规则冲突升级，禁止只加黑暗音效 | 采纳 |
| skills/short-drama-develop/references/genre-cards/职场喜剧.md | 职场喜剧卡：专业能力须第三方当场核对 | 可执行规则：先操作链后反应镜，禁"天才"夸赞 | 采纳 |
| skills/short-drama-develop/references/genre-cards/重生穿越.md | 重生穿越卡：第1集兑现首次打脸，先知随剧情失准 | 可执行规则：前世段压短，少用大段独白 | 参考 |
| skills/short-drama-develop/references/mechanism-loop.md | 机制循环：一次运行须改变认知/难度/范围/退路 | 可执行规则：循环耗尽识别与三种换代处置 | 采纳 |
| skills/short-drama-develop/references/multi-episode-intake.md | 多集整稿接入：字节索引、单集切片、断点续跑 | 工具流程：与创作规则无关 | 忽略 |
| skills/short-drama-develop/references/premise-devices.md | 前提装置：契约条款化、边界与代价、披露可滞后 | 可执行规则：装置不得事后扩权，条款可追溯 | 采纳 |
| skills/short-drama-develop/references/reveal-reversal-payoff.md | 区分揭示/反转/回报/钩子，公平揭示五问 | 可执行规则：反转须从已建立事实生长 | 采纳 |
| skills/short-drama-develop/references/serial-character-and-memory.md | 前史储备、切入窗口、信息权限表、跨集记忆 | 可执行规则：三套知情状态分记与STY-15证据边界 | 采纳 |
| skills/short-drama-develop/references/stage-contract.md | 开发阶段契约：STY规则表与所有权边界 | 规则汇总，内容与203/225重复 | 参考 |
| skills/short-drama-develop/references/story-craft.md | 故事开发：承诺五问、引擎六部件、状态升级 | 可执行规则：承诺缺一项就退化成题材标签 | 采纳 |
| skills/short-drama-develop/SKILL.md | 开发技能SOP：五类入口、方向探索、引擎、分集 | 流程：可作开发agent系统提示 | 参考 |
| skills/short-drama-edit/assets/remotion/README.md | Remotion叠层：画面文字/字幕渲染、字体等待与性能 | 纯代码脚手架，与创作规则无关 | 忽略 |
| skills/short-drama-edit/assets/剪辑单.md | 剪辑单样例：来源、入出点、取舍、声音、字幕 | 模板：剪辑交付格式可借，非生成规则 | 参考 |
| skills/short-drama-edit/references/cut-craft.md | 入出点工艺：对白前后留0.25/0.4秒，切点按信息与表演 | 可执行规则：对白镜1.2秒起试剪 | 采纳 |

## zenstory-4

| skills/short-drama-edit/references/delivery-verify.md | 成片验收清单：切点/台词/字幕/响度 | 可做视频生成结果的验收表 | 采纳 |
| skills/short-drama-edit/references/generated-footage.md | 素材可用区间、缺陷反馈与自动接镜 | 候选片段筛选、同场景调色 | 采纳 |
| skills/short-drama-edit/references/sound-and-subtitles.md | 字幕逐字取剧本、字号4.3%、响度归一 | 字幕烧录与配音对齐规则 | 采纳 |
| skills/short-drama-edit/references/stage-contract.md | EDT规则表：CUT绑定真实素材、入出点自洽 | 剪辑单数据结构与校验 | 采纳 |
| skills/short-drama-edit/references/still-cuts.md | 静帧段运镜、环境声与L/J-cut配音 | 漫剧静帧流水线与配音排时 | 采纳 |
| skills/short-drama-edit/SKILL.md | 剪辑九步流程与剪辑单字段模板 | 成片/剪辑节点流程与表单 | 采纳 |
| skills/short-drama-image-prompts/references/character-and-look.md | 身份锚点与Look分层，人物板配方 | 角色一致性提示词模板 | 采纳 |
| skills/short-drama-image-prompts/references/common-recipe.md | 八段式资产图片提示词通用配方 | 图片生成节点提示词骨架 | 采纳 |
| skills/short-drama-image-prompts/references/edit-and-revision.md | Edit-delta四段：目标/变化/保持/影响 | 局部重绘与修订确认交互 | 采纳 |
| skills/short-drama-image-prompts/references/location-plate.md | 场景空镜地理优先与跨View光线一致 | 场景板生成与空间一致性 | 采纳 |
| skills/short-drama-image-prompts/references/look-and-state-variant.md | Base-delta-validity变体六问与三类变体 | 造型/道具状态变体管理 | 采纳 |
| skills/short-drama-image-prompts/references/lookdev-frame.md | Lookdev三测试轴的风格帧条目写法 | 画风定版对比流程 | 参考 |
| skills/short-drama-image-prompts/references/production-sheet-recipes.md | 角色/场景/道具参考板版式与布光选择表 | 参考板生产模板与布光词汇 | 采纳 |
| skills/short-drama-image-prompts/references/prop-plate.md | 道具板尺度/功能/状态与四级文字政策 | 道具资产与画面文字策略 | 采纳 |
| skills/short-drama-image-prompts/references/review-and-fixtures.md | 图片提示词证据量表与正反例 | 提示词质检清单与示例 | 采纳 |
| skills/short-drama-image-prompts/references/stage-contract.md | IMG-01~11规则表与所有权边界 | 提示词校验规则集 | 采纳 |
| skills/short-drama-image-prompts/SKILL.md | 图片提示词工作流与REF槽位语法 | 图片节点输出规范 | 采纳 |
| skills/short-drama-novel-analyze/references/adaptation-triage.md | 抽样快评：覆盖率声明与六段结论 | 长文改编预判与抽样报告 | 参考 |
| skills/short-drama-novel-analyze/references/adaptation-value.md | 剧情单元三分类：可拍/换载体/纯文学 | 小说转短剧可行性分级 | 采纳 |
| skills/short-drama-novel-analyze/references/aggregation-and-entities.md | 剧情单元六字段与阈值自检 | 分集/剧情单元数据模型 | 参考 |
| skills/short-drama-novel-analyze/references/chapter-extraction.md | 逐章五段提取与情节点四段格式 | 长文解析结构化输出schema | 采纳 |
| skills/short-drama-novel-analyze/references/stage-contract.md | NVA规则：统一索引、结论必带span | 引用溯源机制（治理偏重） | 参考 |
| skills/short-drama-novel-analyze/SKILL.md | S0-S5原著分析管道与停靠点 | 小说改编流水线编排 | 参考 |
| skills/short-drama-produce/references/adapter-contract.md | 生产job文件契约与adapter通信协议 | 生成任务适配层接口设计 | 采纳 |
| skills/short-drama-produce/references/providers/gpt-image-2.md | GPT Image 2参数、参考图上限与端点 | 图片provider接入参考 | 参考 |
| skills/short-drama-produce/references/providers/minimax-h3-video.md | H3适配环境变量与时长/分辨率校验 | 视频provider接入与失败关闭 | 参考 |
| skills/short-drama-produce/references/providers/minimax-music.md | 音乐适配：禁歌词优化器、hex解码 | 音乐节点接入参考 | 忽略 |
| skills/short-drama-produce/references/providers/minimax-speech.md | TTS适配：voice_id必填、情绪参数集 | 配音节点接入与音色绑定 | 参考 |
| skills/short-drama-produce/references/providers/seedance.md | Seedance适配：模型ID必填、duration=-1 | 视频provider接入参考 | 参考 |
| skills/short-drama-produce/SKILL.md | 付费生产硬闸门与job准备流程 | 生成确认、扣费保护与恢复 | 采纳 |
| skills/short-drama-review/references/anti-template-repair.md | 模板感四层诊断与误报反例 | 去AI味审查规则 | 采纳 |
| skills/short-drama-review/references/production-quality-gates.md | 跨环节六类返工原因与阻断分级 | 全链路质检清单 | 采纳 |
| skills/short-drama-review/references/project-calibration.md | 观察记录分级与五种处置 | 生成结果复盘与修订路由 | 参考 |
| skills/short-drama-review/references/review-method.md | 证据式审查：机械先行、finding七要素 | 审查节点规则 | 采纳 |
| skills/short-drama-review/references/rubric-assets-prompts.md | 资产提示词审查表：身份vs变体 | 资产质检rubric | 参考 |
| skills/short-drama-review/references/rubric-source-analysis.md | 原著分析审查：先verify/coverage | 分析产物校验清单 | 忽略 |
| skills/short-drama-review/references/rubric-story-script.md | 剧本审查表：承诺/集形/场景测试 | 剧本评分维度 | 参考 |
| skills/short-drama-review/references/rubric-visual-motion.md | 分镜/关键帧/运动三合一审查表 | 分镜质检维度 | 参考 |
| skills/short-drama-review/references/stage-contract.md | REV-01~11规则表与finding格式 | 审查输出结构 | 采纳 |
| skills/short-drama-review/SKILL.md | 审查范围选择与五步审查工作流 | 审稿节点任务设计 | 参考 |
| skills/short-drama-storyboard/references/blocking-playbooks.md | 竖屏多人、单房对白、证据揭示调度法 | 分镜调度playbook | 采纳 |
| skills/short-drama-storyboard/references/comic-keyframe-lexicon.md | 漫剧三层词表与三类镜头帧型 | 漫剧画风词库与选词入口 | 采纳 |
| skills/short-drama-storyboard/references/coverage-audition.md | 关键场景多方案对比、按观看体验区分 | 导演方案对比功能 | 参考 |
| skills/short-drama-storyboard/references/keyframe-craft.md | 冻结关键帧八步配方与静态测试 | 首帧生成提示词模板 | 采纳 |
| skills/short-drama-storyboard/references/lighting-craft.md | 按镜头职责设计光位并写画面效果 | 打光描述规则 | 参考 |
| skills/short-drama-storyboard/references/production-shot-grammar.md | 拍→镜拆分规则与单集时长加总 | 剧本转分镜的转换规则 | 采纳 |
| skills/short-drama-storyboard/references/review-and-fixtures.md | 分镜完成前结构＋语义检查清单 | 分镜提交前校验 | 采纳 |
| skills/short-drama-storyboard/references/scene-visual-plan.md | 场次视觉计划七问：立场/压力/声音 | 场次级导演规划 | 参考 |
| skills/short-drama-storyboard/references/screenplay-to-keyframe-example.md | 剧本段到关键帧的完整合成示例 | few-shot示例与字段回填 | 采纳 |
| skills/short-drama-storyboard/references/shot-craft.md | 镜头目的、景别动机、时长与切镜方法 | 分镜核心方法论 | 采纳 |
| skills/short-drama-storyboard/references/shot-revision-identity.md | 拆分/合并/重排时SHOT ID稳定规则 | 镜头ID与版本管理 | 采纳 |
| skills/short-drama-storyboard/references/stage-contract.md | SHT/CON规则表与分镜字段职责 | 分镜字段校验 | 采纳 |
| skills/short-drama-storyboard/SKILL.md | 分镜工作流与参考图绑定策略 | 分镜节点实现依据 | 采纳 |
| skills/short-drama-video-prompts/references/camera-audio-continuity.md | 摄影机动机、冲突检测与声音连续性 | 运镜与声音字段校验 | 采纳 |
| skills/short-drama-video-prompts/references/delivery-profile.md | 多镜容器算术与槽位语义 | 批量生成分组与账目 | 采纳 |
| skills/short-drama-video-prompts/references/generability.md | 动作可生成性：四类高风险写法 | 提示词动作改写规则 | 采纳 |
| skills/short-drama-video-prompts/references/minimax-h3.md | H3三段结构、模式选择与对白标签 | H3提示词模板 | 采纳 |
| skills/short-drama-video-prompts/references/motion-recipe.md | 起点-变化-终点七段运动说明 | 视频提示词模板 | 采纳 |
| skills/short-drama-video-prompts/references/performance-action-timing.md | 动作预算、表演弧与对白估时 | 时长与动作量校验 | 采纳 |
| skills/short-drama-video-prompts/references/production-prompt-grammar.md | 通用视频提示词写法与连续性纪律 | 视频提示词组装规则 | 采纳 |
| skills/short-drama-video-prompts/references/review-and-fixtures.md | 视频提示词13维量表与7个反例 | 视频提示词质检 | 采纳 |
| skills/short-drama-video-prompts/references/seedance-2.0.md | Seedance2.0方言：@图片N、起点互斥 | Seedance模板与站位写法 | 采纳 |
| skills/short-drama-video-prompts/references/seedance-2.5.md | 2.5方言：时间段、edit/extend、音色参考 | 长镜、延长与编辑功能 | 采纳 |
| skills/short-drama-video-prompts/references/stage-contract.md | VID-01~23规则表与只读边界 | 视频提示词校验 | 采纳 |
| skills/short-drama-video-prompts/references/target-model-profile.md | 九条能力轴与未声明时的保守写法 | 多模型适配档案设计 | 采纳 |
| skills/short-drama-video-prompts/references/wan-3.0.md | Wan3.0方言：图N、时间段、语速4.6字/秒 | Wan模板与对白估时 | 采纳 |
| skills/short-drama-video-prompts/SKILL.md | 视频提示词工作流与REF/PLAN判定 | 视频节点实现依据 | 采纳 |
| skills/short-drama-write/assets/screenplay.md | 剧本Markdown空模板与标签注释 | 新建剧本骨架 | 采纳 |
| skills/short-drama-write/references/dialogue-craft.md | 议程表、台词即行动、潜台词三层 | 对白生成与评估规则 | 采纳 |
| skills/short-drama-write/references/production-format-dialect.md | △▲符号格式与旧稿兼容识别 | 剧本格式转换与识别 | 参考 |
| skills/short-drama-write/references/scene-handoff-capsule.md | 跨上下文最小交接摘要五项 | 长文续写的记忆胶囊 | 采纳 |
| skills/short-drama-write/references/scene-sound-dramaturgy.md | 场次声音五问与留白/声音桥 | 声音设计规则 | 参考 |
| skills/short-drama-write/references/screenplay-format.md | 场景ID/对白/生产标签格式规范 | 剧本解析器依据 | 采纳 |
| skills/short-drama-write/references/script-craft.md | 目标-反对-转向-退出场景发动机 | 剧本生成核心方法 | 采纳 |
| skills/short-drama-write/references/stage-contract.md | SCR-01~18规则表与事实优先级 | 剧本校验规则 | 采纳 |
| skills/short-drama-write/references/substitutable-realization.md | 功能与实现分离的可替换呈现 | 敏感内容备选方案机制 | 参考 |
| skills/short-drama-write/SKILL.md | 写作工作流与静默反查清单 | 剧本节点编排 | 采纳 |

