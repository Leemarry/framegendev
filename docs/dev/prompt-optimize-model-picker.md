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

## 左栏里的供应商从哪来（2026-10-31 补充）

「优化模型」左栏只列 `kind=text` 且 `configured` 的路由，来源是应用自己的模型接入：
官方 provider + 应用里建的自定义供应商。2026-10-31 起多了一类**由 DSH 同步生成**的
托管供应商（ID `dsh-<route>`、`source=dsh`），所以用户只改 DSH 应用「Models」页也能在
这里选到 `kkrich`、`lk888`；从 DSH 里删掉的 route 会在下次同步时消失。

反过来，用户自己建的供应商（例如 `cdn.kittyapi.xyz`）不会因为 DSH 那边删了就消失——
它属于应用自己的数据。判断它是否还能用，看供应商卡片上最近一次测试结果（`ProviderTestSummary`），
不能用了就在卡片上删除。同步的设计、对账规则和局限见
[DSH 供应商同步](dsh-provider-sync.md)。

左栏是动态的：每次打开选择器都会重取一次模型目录，后端在读目录前也会按
DSH 配置文件的指纹自动对齐，所以改完 DSH 应用直接点开这里就是最新供应商，
不需要先进设置页点同步。

## 顺手补的映射缺口

`generationFormatters.ts` 的 `providerLabel` 内置映射原来没有 `deepseek`，会回落成裸 id
`deepseek`，导致 `routeProviderLabel` 等处的 DeepSeek 显示成小写 id。已补
`case "deepseek": return "DeepSeek"`。

## 测试

| 文件 | 覆盖点 |
| --- | --- |
| `PromptOptimizeModelPicker.test.tsx` | 关闭态显示「模型 · 供应商」、按供应商分组、点/悬停供应商只换模型列且不关闭、选中对勾不随预览移动、点模型才回调、Codex 入口、空态提示 |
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

## 点一下就要有反应：左栏只换右栏（2026-10-31）

用户先反馈「每一个供应商他点不动，切换似乎有问题」，随后纠正了方向：**左栏点了不该关闭浮层、
也不该直接选中**，选中要靠右栏的二级菜单，关闭只该发生在点模型或点浮层外面。在真实 Chrome 里
用 CDP 驱动同一组件（真实模型目录、真实 Radix 浮层、外层还套了一层 `GenerationModalShell`）
复验后确认，切换逻辑一直是通的，问题在视觉反馈和两个副作用：

1. 左栏只是「预览」：点供应商只换右栏，触发按钮仍是已选模型。多个中转的模型都叫
   `deepseek-v4.1-flash` 时，右栏内容一模一样，用户点完看不出发生了什么，以为没反应。
2. 打开浮层时 Radix 的自动聚焦落到第一个供应商行，这一行原来挂着 `onFocus` 预览，于是预览列
   被抢到第一家（选中项还在别家），看起来像「选中态和右栏对不上」。
3. `hover:bg-card` / `bg-card/60` 在深色主题里和浮层底色几乎一样，高亮等于没有。

现在的交互（点左栏不关、不选）：

- **左栏点一下只换右栏**，浮层保持打开；想看哪家就看哪家，不会因为手滑把选择改掉。
- **选中要再点右栏的模型**：点了就记住（`rememberLastUsedModelRouteId`）、回调 `onSelectRoute`、
  关闭浮层。Codex 那一项仍然是点一下即切换（它没有二级菜单）。
- **关闭只有两条路**：点右栏模型，或点浮层外面（Radix 默认行为）。点左栏、悬停、滚动都不会关。
- **高亮和对勾分开**：左栏高亮跟着「正在看哪一家」，对勾（`aria-current`）跟着「当前选的是哪一家」；
  预览别家时二者分处两行，用户能看出还没生效。
- **右栏标题带供应商名**（`模型 · DSH · kkrich`），即使模型同名也能看出换没换。
- 去掉了供应商行上的 `onFocus` 预览：它只该跟鼠标/点击走，否则自动聚焦会把预览列抢走。

`PromptOptimizeModelPicker.test.tsx` 覆盖：点供应商只换右栏且不选中、预览别家时选中对勾不动、
悬停预览、右栏标题跟供应商走、点模型才回调。

（2026-10-31 当天曾短暂改成「点左栏即选中并关闭」，用户明确否掉——关闭只该由选模型或点外面触发，
已经改回。）

## 默认值：沿用上次选择（2026-10-31）

三处调用方（含技能包）打开时默认就是用户上一次真正点过的模型/技能包，不再每次回到目录默认。
实现、存储 key、优先级和失效回落见 [模型与技能包的总默认](last-used-model-default.md)。

改动落点：

- `lib/last-used-model.ts`：`localStorage` 记忆，key `mediago.generation.last-used-models.v1`。
- `defaultPromptOptimizeModelOption(options, codexAvailable)`：优化模型默认（记住 `codex` 时返回 `null`，
  调用方按「当前 Agent」显示）。
- `preferredRoute(routes, purpose)`：生成类型默认路由先看上次选择，再走原来的目录启发式。
- `PromptOptimizeControl` 的技能包列表：种一次上次用的技能包，用户可再点一次取消。

注意：默认只在「本来就没有显式选择」的地方生效，已存进节点/批量设置/项目偏好的选择不会被覆盖。
