# 模型与技能包的「总默认」：沿用上次选择

2026-10-31。用户要求：优化提示词、视频、图片等所有模型/技能包选择框，打开时默认就是**他上一次用过的那个**，
不用每次重选；「有时候忘记选了」，就按目录默认跑，结果不稳定。这里记录实现方式和边界。

## 存什么、存在哪

- 模块：`apps/workspace/src/domains/generation/lib/last-used-model.ts`
- 存储：`localStorage`，key `mediago.generation.last-used-models.v1`，形状是
  `{ "<purpose>": "<id>", … }`，只存 id，不存整个模型对象。
- 读取一律 `try/catch` + 白名单校验：坏 JSON、未知 purpose、非字符串都当没记过，不抛错、不阻塞渲染。
- 选择 localStorage 而不是后端：这是**单台机器上「我习惯用哪个」**的偏好，跨入口（生成工作台、批量生成弹窗、
  Agent 表单、画布节点）共享，且和 catalog 刷新无关；后端不需要为此加表。

purpose 与对应选择器：

| purpose | 记忆对象 | 记录点 | 读取点 |
| --- | --- | --- | --- |
| `image` / `text` / `video` / `audio` | 该类型上次用的生成路由 | `GenerationModelRoutePicker`、`GenerationModelSelect` | `preferredRoute(routes, purpose)` → `firstUsableRoute` |
| `prompt-optimize` | 优化提示词用的文本模型（或 `codex` 哨兵） | `PromptOptimizeModelPicker`、`GenerationModelRoutePicker` | `defaultPromptOptimizeModelOption`、`usePromptOptimize.resolveTextRoute` |
| `prompt-pack` | 优化提示词用的技能包 | `PromptOptimizeControl`、`GenerationSettingsForm.setPromptOptimizationItemId`、`AgentFormPromptOptimization.selectPackage` | `defaultPromptPackId(items)` |

`codex` 是哨兵值，表示「当前 Agent」，只对 `prompt-optimize` 有意义；`preferredRoute` 会跳过它，
不会把生成类型的路由默认带偏。

## 优先级没有变，只是在最后多了一层

`resolveGenerationSettingsValue` 原本的链路是：

当前值 > 任务上下文 > 批量生成已存设置 > 项目/资源类型偏好 > `firstUsableRoute`（目录默认）

本次只改最后一步：`firstUsableRoute` 调 `preferredRoute(configuredRoutes, kind)`，先看「上次用的」，
没有或已失效再回落到原来的目录默认（`preferredTextRoute` → 第一条已配置路由 → 第一条）。

所以**已保存的显式选择永远优先**：节点里存的 `routeId`、批量生成偏好、项目偏好都不会被这条默认覆盖，
只有「本来就没有选择、要替你挑一个」的地方才生效。这一点是刻意的——用户数据第一，不静默改别人的选择。

技能包同理：`resolvePromptOptimizationDraftItemId` 的兜底顺序变成
已存技能包 > 上次用的技能包（且仍在当前列表里）> 列表第一个。

## 失效与回落

- 记忆里的 id 在当前 catalog/技能包列表里找不到时，一律当作没记过，回落到原来的默认。
  目录会随 DSH 同步、供应商删除而变，这条必须成立，否则用户会被卡在一条不存在的选项上。
- `defaultPromptPackId(items)` 只返回**当前列表里确实存在**的 id，否则返回空串。
- 只有「用户真的点了一下」才写记忆：点 Codex 写 `codex`，点某条路由写路由 id，取消勾选技能包不清记忆
  （下次打开仍然是它，符合「上次用过的」语义）。

## 各处怎么用的

| 位置 | 默认逻辑 |
| --- | --- |
| 生成工作台 / 视频弹窗（`MediaGenerationWorkspace`） | `selectedPromptOptimizeModel = find(当前值) ?? defaultPromptOptimizeModelOption(...)`；生成模型本身走原有持久化 + `preferredRoute` |
| 批量生成弹窗（`useGenerationSettingsForm`） | `preferredPromptOptimizationModel` 改用 `defaultPromptOptimizeModelOption`；`updateFamily` 传 `kind` 给 `preferredRoute` |
| Agent 表单（`AgentFormPromptOptimization`） | 模型默认同上；打开优化且没有已选技能包时，自动带上上次用的技能包 |
| 工作台浮层技能包（`PromptOptimizeControl`） | 列表到齐后种一次「上次用的技能包」；之后用户自己切 |

## 测试

| 文件 | 覆盖点 |
| --- | --- |
| `lib/last-used-model.test.ts` | 分 purpose 记忆、Codex 哨兵、空值/坏 JSON/未知 purpose、技能包默认只在列表内生效 |
| `hooks/generationCatalog.test.ts` | `preferredRoute` 优先上次路由、跳过未配置与 `codex`、无记忆时保持旧行为 |
| `hooks/usePromptOptimize.modelOptions.test.ts` | `defaultPromptOptimizeModelOption`：记住路由 > Codex、记住 Codex、首次回落、失效 id |
| `components/generationSettingsValue.test.ts` | 默认 routeId 跟随上次选择，失效后回落第一条已配置路由 |
| `components/GenerationModelRoutePicker.test.tsx` | 点选后写入记忆 |
| `components/PromptOptimizeControl.test.tsx` | 技能包默认选中上次使用、再点一次可取消 |
| `components/PromptOptimizeModelPicker.test.tsx` | 优化模型点选后写入记忆 |

## 边界与未做

- 只记「哪个模型/技能包」，不记参数（比例、分辨率、时长）；参数仍按现有设置链路走。
- 记忆是**本机浏览器**级，不跟随账号同步；换浏览器/清缓存后回到目录默认。
- DSH 同步换掉供应商后，旧 route id 可能整体消失，此时按上面的失效规则回落，不会报错。
- 本次未做浏览器端端到端实测，结论来自单元/组件测试；真实环境首次使用时请留意默认项是否符合预期。
