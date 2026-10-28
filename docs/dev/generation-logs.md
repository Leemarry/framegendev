# 生成日志（MVP）

- 日期：2026-10-27
- 入口：设置 → 生成日志（`/settings?tab=generation-logs`）
- 目标：先跑通生成请求的可追溯记录，覆盖提示词、JSON 参数、厂商/模型、路由和返回结果。

## 数据来源

首版不新增日志表，复用现有 `generation_tasks` 任务记录，通过 `GET /api/v1/generation/tasks?limit=200` 读取全部项目最近的任务。任务表已经保存：

- `prompt`、`params_json`、`reference_urls`、`reference_media_json`、`source_refs_json`
- `provider`、`model_id`、`model`、`route_id`
- `status`、`message`、`text`、`error`、`usage`
- 生成素材 `assets`（图片/视频/音频/文本）及执行记录 `attempts`

面板把这些字段整理为“请求 JSON”和“响应 JSON”，方便直接复制排查。响应里的 base64 会替换为长度，避免详情过大。

## 交互

- 列表：最近 200 条，按提示词、厂商、模型、任务 ID、参数搜索；按类型/状态/项目筛选。
- 详情抽屉：元数据、完整提示词、返回素材、文本/错误、请求 JSON、响应 JSON、执行记录；支持复制。
- 刷新：手动刷新 + 30 秒轮询；数据量较大时只展示最近 200 条，并标注“最近 200 条”。
- 素材预览只在详情抽屉加载，列表使用类型图标，避免一次加载大量原图。

## 后续

- 若需要“删除任务后日志仍保留”，应新增独立 `generation_logs` 表，而不是依赖任务生命周期。
- 若需要第三方原始 HTTP 报文，应在 provider 调用层单独落库/落文件；当前保存的是平台标准化后的任务记录（错误文案保留上游返回内容）。
