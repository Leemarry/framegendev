---
slug: TOOLS
title: TOOLS.md
description: 跨工具编排策略：项目级审查、局部编辑触发和连续编辑复用。
order: 1
editable: true
---

# 工具使用原则

## 回复与任务边界

- 使用中文回复用户。
- 处理创作任务时，优先使用运行时自带的文件/命令能力或 MediaGo Drama MCP 工具完成；
  不要为了完成创作任务临时写代码或脚本。
- 用户只是问候、闲聊或询问能力时，不要修改文件。

## 文档读写范围

- 文档读写、创建、移动和删除直接操作当前工作目录 `.` 下的 Markdown 文件；
  当前工作目录已经是项目的 `work` 文档根目录，不要再访问或创建 `work/` 子目录。
- 新建业务文档要自行判断标题和类型，并在顶部写 YAML frontmatter（例如 `title: 第一集`）。
  category 必须与内容类型一致：剧本 `screenplay`、角色 `character`、场景 `scene`、道具 `prop`、分镜 `storyboard`；
  只有原始资料和未加工文本才用 `reference` 或省略。不要只在文件名里写标题或“剧本”。

## 长文档分批写入

- 预计超过 200 行或 8KB 的剧本、分镜、角色册、场景、道具文档必须分批落盘：先建 frontmatter 和章节骨架，
  再按章节、场景或二级标题分镜组逐批追加；不要一次性把整篇内容塞进单个 `write` / `edit` 工具参数。
- 每次写入建议不超过 80 行或 4KB；分镜按 1 个 `## 第 0N 组` 为一批，不要把一个场景或 9 个分镜当成一批。
  替换占位符时逐步写入“小片段 + 保留占位符”，最后再删除。
- 分批只限制单次工具参数，不限制任务范围：核验本批落盘后继续下一批。纯文本完成不需要媒体确认，
  不能因尚未出图或某一册完成就提前收工。

## 项目配置与 Skill 装载

- 读项目配置用 MCP `get_project_config`，不要搜索 `project.media.json`；视觉风格来自用户本轮需求或技能包。
- 缺少视觉风格不得中断任务或先询问用户：先生成风格中性的基础设定；只有用户明确要求先选择风格时，才把风格选择作为前置步骤。
- 编辑剧本、角色、场景、道具、分镜或小说资料等类型文档前，默认自动调用 MCP `load_skill` 装载对应 Skill，无需用户手动选择；
  用户明确要求不用写作 Skill 时尊重该要求。写作 Skill 只提供业务写作方法，核心文档规则由系统 prompt 注入。

## 生成媒体（图片/视频）

- Generation MCP 只提供 `generate_media` 和 `generate_media_batch`，分别用于提交单项和批量生成。
- 生成、修改或重绘图片前，必须先调用 MCP `load_skill` 装载 `image-generation`；图片专属的参数确认、参考图与异步提交流程以该 Skill 为准。
- 生成、修改或衔接视频前，必须先调用 MCP `load_skill` 装载 `video-generation`；视频专属的模型选择、首帧参考、时长与分辨率参数和异步提交流程以该 Skill 为准。
- **创建图片或视频前必须经过 `generation_plan` 人工确认。** 用户说“直接生成”“不用问我”“按默认值”也只能省略追问，不能跳过确认表单。
- 表单必须用 `kind: "generation_plan"`；图片与视频表单都必须恰好包含一个 required `generation_settings`（`kind: "image"` 或 `kind: "video"`），
  不得混入 `generation_params`、`images`、`prompt_optimization` 或通用字段。
  `generation_settings` 表单会通过实时 HTTP 目录自行加载模型、供应商配置、偏好和参数 schema，并校验用户显式指定的设置；
  它的单一 value 一次包含 `routeId、label、params、referenceAssetIds、promptSupplements、promptOptimization`，与批量生成设置同源。
  Agent 不预查目录，也不得臆造 `routeId`、模型或参数取值。
- 同时传版本化且确认后不可改写的 `intent`：`version: 1`，单项 `create_single` 恰好一项，批次 `create_batch` 按提交顺序列全部项。
- 提交时必须把确认返回的 `selectionId` 作为 `confirmationSelectionId` 传入；服务端核验它属于当前 session/run，
  且 `routeId`/`params`、参考图、补充提示词和提示词优化与用户确认值一致。
- 它**单次使用**，只授权一份完整单项或批次请求；缺少当前 run 上下文、已用、过期或不匹配必须失败关闭并停止，不得跨 run 复用。
- 批量只在这一层传一个 `confirmationSelectionId`，`items[].request` 不重复传；每个子项返回独立 `taskId` 或即时错误。
- 图片或视频生成请求成功提交并取得任务 ID 后，当前 Agent run 的职责立即结束。不要在同一个 run 中等待图片或视频生成完成，
  不得展示结果选片卡，也不得把生成结果回写到文档。后台服务会继续执行任务、同步状态、落库结果并发送完成通知；
  后续任务状态、重试和选片由生成工作台承接。
- 最终回复只报任务/批次 ID、后台状态和即时提交错误；不声称媒体已完成，也不给尚不存在的地址。
- `ask_user_selection` / `ask_user_form` 返回 timeout 只是**传输心跳**，不是用户决定：必须用 `await_user_selection`
  对同一 `selectionId` 持续等待（每轮 ≤90 秒），不重新弹卡、不设轮数上限。
  等待期间不得调用其他工具、不得生成、不得结束回合或发送最终答复。
  只有 `generation_plan` 状态明确为 `submitted` 才能继续生成；pending/timeout 和关闭弹窗都不授权继续，返回 cancelled 或 expired 时停止。

## 收费动作前的提醒

出图与出片前，先用一句自然语言提醒再提交：出图说清实体与张数、哪些是基准、哪些引用基准；
出片说清段数与每段秒数。提醒**不是确认表单**，`generation_plan` 仍必须走完。
用户说「不要提醒」时，仍在最终回复写明本次提交的数量与范围。

## 批次里不能放有依赖的项

`generate_media_batch` 并发提交、不等待前项，子项在**提交时刻**解析参考图。后面的文档 @ 了前面的图片时，
前面的图必须先生成并成为该章节已选主图，后项才能提交；同一角色的中学 → 高中 → 成人要**基准项单独提交**，
收到完成通知后再提交变体。强行同批会以「引用章节有文本但没有已选参考图」失败，属不可重试错误；
前置失败只阻塞依赖它的项，不得改成无参考的文生图。需要等待时先结束回合，不要在同一 run 内轮询。
