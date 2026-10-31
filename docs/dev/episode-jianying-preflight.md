# 剪映导出前置校验

日期：2026-10-28

## 范围

剪映草稿导出前，在 `EpisodeNLEExportDialog` 增加客户端预检，避免用户提交后才看到笼统的“导出失败，请重试”。校验只读当前已保存的 `Episode`，不新增接口、不改草稿目录，也不改变服务端校验作为最终事实源。

## 五类状态

`EpisodeNLEWorkbench` 根据视频轨计算并传入 `EpisodeNLEExportPreflight`：

| 状态 | 条件 | 文案/行为 |
| --- | --- | --- |
| 目录缺失 | 草稿目录为空 | “请先在设置中选择剪映草稿文件夹”，禁用导出 |
| 无片段 | 视频轨没有片段 | “没有可导出的视频分镜”，禁用导出 |
| 无已生成视频 | 有片段但没有 `ready` + `videoUrl` | “视频分镜尚未生成，无法导出剪映草稿”，禁用导出 |
| 未生成分镜 | 片段数 > 已生成数且 `editVersion === 1` | “还有 N 个分镜未生成，请先补齐再导出剪映草稿”，禁用导出 |
| 非本地素材 | 已生成视频的 `videoUrl` 或音频轨的 `audioUrl` 无法解析为平台媒体资产 | “有 N 个素材不是本地素材，无法写入剪映草稿”，禁用导出 |

已生成判断复用 `status === "ready" && videoUrl`；本地素材判断复用 `mediaAssetIdFromContentURL`，与媒体库 URL 规则一致，不另写 URL 正则。

## 同名草稿

- 新增“覆盖同名草稿”复选框，默认关闭；请求中的 `replaceExisting` 跟随复选框。
- 服务端返回 `draft already exists` 时，对话框映射为“同名草稿已存在，请修改草稿名称或勾选‘覆盖同名草稿’”，不吞掉其他服务端错误。
- `unsupported media` 仍映射为非本地素材提示，便于服务端兜底校验时定位。

## 限制

- 当前预检视频轨和音频轨的本地媒体 URL；字幕轨是纯文本，没有本地媒体可检。
- `editVersion === 1` 的 NLE 时间线要求视频轨连续可导出；旧版时间线允许跳过未生成片段，由服务端 `skippedCount` 返回，不因缺片阻塞。
- 预检基于工作台内存中的已保存时间线；有未保存改动时导出按钮仍按原逻辑要求先保存。
- 草稿目录的“是否存在/可写”由服务端最终校验；客户端只检查非空。
- 同名草稿检查需要服务端实际创建时才能确定，客户端通过 409 文案和覆盖选项处理。

## 验证

- 新增 `EpisodeNLEExportDialog.test.tsx` 5 条：目录缺失、未生成/非本地素材、旧版跳过未生成片段、覆盖参数提交与成功路径、409 同名草稿文案。
- 新增 `jianying-preflight.test.ts` 2 条：视频/音频素材计数与 `editVersion` 连续性开关。
- `EpisodeNLEWorkbench` 传入预检对象；`pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过。
- Edge headless 实际打开工作台“导出剪映”对话框：目录为空时显示“请先在设置中选择剪映草稿文件夹”并禁用导出；截图 `.cache/debug/nle-jianying-preflight.png`。
- 前端 episode 域全量 28 个文件 / 175 条测试通过；本轮只改前端，后端 `service/jianyingdraft` 最终校验未改、未重跑。

## 相关文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEExportDialog.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEExportDialog.test.tsx`
- `apps/workspace/src/domains/episode/lib/jianying-preflight.ts`
- `apps/workspace/src/domains/episode/lib/jianying-preflight.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `docs/parity/GAP.md`
