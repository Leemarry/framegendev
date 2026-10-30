# 提示词优化模型选择

「优化模型」下拉统一为**两栏级联**：左栏供应商，右栏该供应商下的文本模型。替换了原来
「一个平铺下拉」和「family 下拉 + 路由选择器」两种旧形态。

- 组件：`apps/workspace/src/domains/generation/components/PromptOptimizeModelPicker.tsx`
- 适用范围：三处调用方（见下表），新增调用方一律复用这个组件，不要另写下拉。

## 为什么改成两栏

平铺下拉只show模型名，聚合中转下同一模型可能由官方和多家中转提供，用户看不出选的是哪一家，
上游挂掉时也无法判断该换谁。两栏把「哪家」显式化，同时保留「当前 Agent（Codex）」作为左栏一项，
两者合并在一个下拉里。

## 三个调用方

| 位置 | 文件 | 说明 |
| --- | --- | --- |
| 批量生成弹窗 | `GenerationSettingsForm.tsx`（「优化模型」） | 图片/视频批量生成设置里的优化模型 |
| Agent 表单 | `agent/components/timeline/AgentFormPromptOptimization.tsx` | 智能体表单里的优化模型 |
| 生成工作台浮层 | `PromptOptimizeControl.tsx` | 输入框旁「优化提示词」浮层 |

改动前工作台那处是 `family 下拉 + GenerationModelRoutePicker`（左栏是 version、右栏是 route），
层级顺序与「供应商 → 模型」相反，已一并替换。

## 供应商名的唯一事实源

**不能拿 `route.label` 当供应商名。** 同一个字段在不同来源下含义不同：

- 官方路由：`route.label` 恰好是 `"DeepSeek official"` 这类带供应商字样的串
  （`packages/core/pkg/generation/catalog_data.go` 的 `officialRoute(..., "DeepSeek official", ...)`）；
- 自定义供应商：`route.label` 是**模型名**，因为 `custom.Definition.Route()` 里写死
  `Label: m.Name`（`packages/core/pkg/generation/custom/definition.go`）。

结果就是左栏出现两个都叫 deepseek 的分组，其中一个是中转，用户完全分不清：

```
提供商                       模型
DeepSeek official  2   →   DeepSeek V4 Flash Text / DeepSeek V4 Pro Text
deepseek-v4.1-flash 1  →   deepseek-v4.1-flash     ← 其实是 kittyapi 中转
```

正确来源是 `catalog.providers`（`ProviderInfo{ID, Label, ProviderType}`）：
官方 provider 给中文名，自定义 provider 给用户填的名字
（`services/server/internal/service/generation/custom_providers.go` 的
`core.ProviderInfo{ID: d.ProviderID(), Label: d.Name, ProviderType: core.ProviderTypeAggregator}`）。

解析顺序（`usePromptOptimize.ts` 的 `promptOptimizeProviderName`）：

1. `catalog.providers` 里按 `route.provider` 查到的 label；
2. 前端内置映射 `providerLabel(route.provider)`（`generationFormatters.ts`）；
3. `custom-` 前缀的 id 去掉前缀当名字；
4. 最后才退到 `route.label`。

另外两处细节：

- **分组键必须是 `route.provider`（如 `custom-kittyapi`），不能是任何显示名**——同名供应商是常态。
- 自定义供应商的名字常常整串是中转地址（`https://cdn.kittyapi.xyz`），塞进左栏会挤掉模型列，
  所以显示前压成主机名（`cdn.kittyapi.xyz`），只丢协议和路径。

## 顺手补的映射缺口

`generationFormatters.ts` 的 `providerLabel` 内置映射原来没有 `deepseek`，会回落成裸 id
`deepseek`，导致 `routeProviderLabel` 等处的 DeepSeek 显示成小写 id。已补
`case "deepseek": return "DeepSeek"`。

## 测试

| 文件 | 覆盖点 |
| --- | --- |
| `PromptOptimizeModelPicker.test.tsx` | 关闭态显示「模型 · 供应商」、按供应商分组、切换供应商换模型列、Codex 入口、空态提示 |
| `usePromptOptimize.modelOptions.test.ts` | 供应商名解析（注册表 / 内置映射 / `custom-` 前缀 / URL 压缩）、过滤未配置与非文本路由 |
| `PromptOptimizeControl.test.tsx` | 三处调用方之一：Codex 默认、切到文本模型、切回 Codex、无可选项时禁用 |
| `AgentFormCard.test.tsx` | Agent 表单跟随 catalog 变化后提交到新路由 |
| `MediaGenerationWorkspace.test.tsx` | 工作台用选中文本模型跑优化 |

## 踩过的坑

1. **改 `Kind` 不改 `Capabilities.Output` 不生效** —— 见
   [自定义供应商视频导入](custom-provider-video-import.md) 同一主题：`RuntimeModels()` 优先读
   `Capabilities.Output`。这次模型类型污染与供应商名混用是两个不同层次的同类问题。
2. **测试里 `getByRole("combobox")` 会失效** —— 选择器从 Radix `Select` 换成 `Popover` + `button`，
   断言要改成 `button` 角色；旧测试还按 `模型版本和供应商` 触发器名查找，需同步改。
3. **不要把供应商名断言成 `route.label`** —— 测试夹具里 `route.label` 变了不等于供应商名变了，
   供应商名取自 `catalog.providers`。要把「UI 跟随」验证在提交值（`routeId`）上。
4. **并发改动会误伤判断** —— 本仓库可能同时有别的会话在改 `generation` 包和批量生成前端，
   跑全量测试出现陌生失败时，先看文件 mtime 再决定是否属于自己的改动。
