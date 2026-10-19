# 分镜画布节点架构改造 — 交接

> 交接日期：2026-10-19。适用对象：接手画布/节点相关开发的后续会话或个人。
> 本文只记录**这次会话谈定的原则、已完成的改动、下一步方案**。功能进度仍只在 [差距表](../parity/GAP.md) 维护；架构细节见 [Toonflow 画布交互](../parity/toonflow-workflow-interactions.md)。

## 一、谈定的原则（用户明确要求，改画布前必读）

**1. 节点 = 一个节点 + 一份配置**

文本 / 图片 / 视频 / 音频 / 图片生成 / 视频生成 / 音频生成 / 3D 导演台，本质是**同一个节点**，共用 `WorkflowNodeView`。节点的差异由**配置**决定，不是由类型决定。禁止为节点类型另写组件、另加渲染分支。

**2. 唯一事实源**

同一份事实只允许存在一处。类型清单、能力清单、端口定义、枚举文案、连线约束都从 `workflow-node-capabilities.ts` 派生，不允许手抄副本。

**3. 工具是可复用单元**

一个工具只实现一次，被多个节点按 id 引用。新增特殊节点 = **能力表加一行**（必要时补一个工具），而不是加渲染分支。

**4. 工程原则**（用户此前已写入 AGENTS.md）

先设计后编码；不打补丁；同类问题第二次出现就找共同根因；不写垃圾代码和死代码；一次改动只解决一个问题。

**5. 文档纪律**

文档只增不删；功能进度只进 GAP.md；架构/取舍写主题文档。

## 二、已完成（4 个提交）

| 提交 | 内容 |
| --- | --- |
| `399853e` | **视图层**收敛：能力表成为唯一事实源，删除视图内全部 `node.type ===` 判断 |
| `9695213` | **逻辑层**收敛：生成种类、素材中转、连线约束改由能力表派生 |
| `0820c69` | 文档记录 |
| `fede8a4` | **测试转绿**：18 个既有失败全部消除，套件 1896 全过 |

### 2.1 能力表（核心文件）

[workflow-node-capabilities.ts](../../apps/workspace/src/domains/generation/lib/workflow-node-capabilities.ts)，426 行。导出：

| 导出 | 作用 |
| --- | --- |
| `nodeTools` | 13 个工具注册表，每个带 `label` / `group` / `appliesTo` |
| `nodeCapabilities` | 12 个节点声明（8 个可创建 + 4 个遗留） |
| `nodeCategoryOrder` | 工具栏分组顺序 |
| `listNodeCapabilities(category)` | 按分组取可创建节点 |
| `creatableNodeTypes` | 画布菜单与拖线选节点的唯一类型清单 |
| `getNodeCapability(type)` | 查表，未知类型返回兜底 |
| `nodeMediaKindOf(type)` | 由端口推素材种类，供素材选择器用 |
| `resolveNodeCapabilities({type, outputKind})` | 解析当前可用工具，已按输出种类过滤并排序 |

`NodeCapability` 字段分两类，这个划分是设计要点：

- **视图可见性**：`tools` / `wide` / `textual` / `dropMedia` / `framePicker` / `expandedPanel` / `icon` / `category`
- **逻辑判定**：`settingsKind` / `panelOwnedParams` / `singleReferenceOf` / `handles` / `legacy`

**教训**：只做前一类会让调用方在逻辑层写回类型分支。两类都要覆盖。

### 2.2 关键设计取舍

- **`appliesTo` 让工具与节点解耦**：`captureFirst` 只写一次，`videoNode` 与 `videoGeneration` 都引用它，是否出现取决于**当前输出种类**而非节点类型。
- **图标用字符串**（`NodeIconName`），`lib` 层不引入 `lucide-react`；映射只在 `WorkflowNodeView` 内一处完成。
- **遗留节点**（`imageInpaint` / `videoTrim` / `videoExtractFrame` / `videoExtractAudio`）保留端口定义以读取历史数据，标 `legacy: true`，不出现在工具栏与菜单。
- **`singleReferenceOf`**：把「音频生成只能引用一份图片或音频」这类连线约束做成声明，而不是写在校验函数里的类型特判。
- **`canvasGroup` 判断保留**：它是画布分组容器，不是内容节点，不受上述约束。

### 2.3 删掉的重复与死代码

| 原位置 | 原样 | 现在 |
| --- | --- | --- |
| `WorkflowNodeView.tsx` | `nodeLabels` / `nodeIcons` 两张表 + `isText` / `isMedia` / `isGenerator` | 全查表 |
| `NodeToolbar.tsx` | 手抄 10 项节点清单 | 按分类遍历，88 行 |
| `WorkflowCanvasEditor.tsx` | 第四份手抄类型数组 | `creatableNodeTypes` |
| `workflow-schema-v4.ts` | 100 行 `getDefaultHandles` switch | 查表，公开签名不变 |
| `NodeConfigPanel.tsx` | 195 行，全仓无引用 | **已删除** |
| `workflow-node-generation.ts` | 四层三元 + `textNode` 判断 | `settingsKind` / `textual` |
| `workflow-run-plan.ts` | 三个类型数组 + 特判 | `settingsKind` |
| `workflow-node-output.ts` | 类型数组 + `director3D` 特判 | `dropMedia` / 「只接收引用」谓词 |
| `node-connection.ts` | `audioGeneration` 特判 + 写死类型 | `singleReferenceOf` |

### 2.4 测试转绿的真相（重要）

原以为 18 个失败是 18 个产品 bug，实际只有 **4 个根因，无一是产品缺陷**：

| 文件 | 失败数 | 根因 |
| --- | --- | --- |
| `AssetLibraryButton.test.tsx` | 11 | **1 个**：假定时器在 `render` 之前装上，`waitFor` 轮询假的 `setInterval` 永不触发 → 该测试超时 → 没走到 `useRealTimers()` → 泄漏给后面 10 个 |
| `AssetLibrary.test.tsx` | 4 | 断言的「编辑元数据」按钮**在任何历史版本中都不存在**（用 `git log -S` 逐提交核对过）。改为断言详情面板的可访问名称 |
| `sidebar-navigation.test.ts` | 1 | `global-agent` 已有专属面板，断言其回退到 `projects` 已过时 |
| `AgentChat.test.tsx` | 2 | **纯负载超时**。加 `--testTimeout=20000` 后全过，确认非逻辑错误 |

处置：假定时器只包住防抖窗口并在 `finally` 还原，`afterEach` 再加兜底；给素材详情面板补 `aria-label="素材详情"`（既修测试又提升可访问性）；过时断言拆成两条表达当前规则；`vitest.config.ts` 把 `testTimeout` / `hookTimeout` 提到 20 秒（1896 个测试的套件确实需要）。

## 三、当前状态

- `npx vitest run` → **276 文件 / 1896 测试全过**
- `pnpm lint` 0 error、`pnpm format` 通过、`tsc -b` 通过、`pnpm build` 成功
- 画布内**零** `node.type ===` 判断（剩余匹配经逐条核对，均为端口类型、事件类型、参数类型或分组容器）
- 工作树干净，唯一未跟踪项是 `docs/parity/toonflow-evidence/`

## 四、下一步：NodeShell 抽取（唯一剩余项）

### 现状

[WorkflowNodeView.tsx](../../apps/workspace/src/domains/generation/components/canvas/WorkflowNodeView.tsx) **881 行**，一个组件里混了两层职责和 **12 个 `useState`**：

- **壳**：边框、图标、标题、双击改名、四周端口、选中描边、「保存到素材库 / 复制 / 下载」通用按钮
- **内容**：媒体预览、文本正文、生成提示词 + 参数面板
- **面板状态**：改名、预览、提示词展开、图片工具、音频剪辑、导演台、全景、变速、忙碌、revision

### 目标

```
NodeShell.tsx          ← 壳：画一次，所有节点共用（props: capability, node, selected, children…）
WorkflowNodeView.tsx   ← 变薄：查能力表 → 决定内容塞什么 → <NodeShell>{内容}</NodeShell>
```

拆完的收益：**加新特殊节点只写「内容」那一段，壳完全不用动**——这才是「复用」真正落地。

### 建议顺序

1. 先抽纯展示部分（边框/标题/图标/端口/选中态），行为不变，跑全量测试确认绿
2. 再把通用按钮组移进壳
3. 最后把 12 个 `useState` 按「壳状态 / 内容状态」分流；面板状态可考虑下沉到各自面板组件

### 风险

这是主渲染路径。每步都必须跑全量测试 + 人工看一眼画布（`http://localhost:31531`）。行为不该有任何变化；**任何视觉差异都视为回归**。

## 五、踩过的坑（避免重复踩）

| 坑 | 现象 | 正确做法 |
| --- | --- | --- |
| PowerShell 改中文源码 | `Set-Content` 后中文变乱码、换行丢失，整文件损坏 | 只用编辑器/文件工具改 UTF-8 源码；PowerShell 只用于运行命令 |
| `ReplaceFileW EIO (Win32 1175)` | 编辑报错，重试就好 | 开发服务器（Vite）在监听文件，短暂占用；**重试一次**即可，不要改用 PowerShell 写文件 |
| `waitFor` + 假定时器 | 测试挂到 5 秒超时，报 "Test timed out" | 假定时器只在需要它的窗口内装，且必须在触发输入的**之前**；不要和 `waitFor` 混用，改用直接断言 |
| 全量并行超时 | 单独跑通过、全量跑失败 | 先加 `--testTimeout=20000` 验证是否纯负载问题，再决定改配置还是查逻辑 |
| 测试断言不存在的 UI | `getByRole` 找不到元素 | 先 `git log -S "<文案>"` 核对这个元素**是否曾经存在**，再决定改测试还是改产品 |
| TOMC 写入 | stdio 调用报 `Could not determine home directory` | 子进程 env 必须带 `USERPROFILE` / `HOMEDRIVE` / `HOMEPATH` / `TEMP` / `SYSTEMROOT` |

## 六、常用命令

```powershell
cd E:\AI\framegendev\apps\workspace
npx tsc -b                 # 类型检查
pnpm lint                  # oxlint
pnpm format                # oxfmt --check（要改就直接 npx oxfmt .）
npx vitest run             # 全量测试，约 2 分钟
npx vitest run <文件路径>   # 单文件
pnpm build                 # tsc -b && vite build
```

前端开发服务器：`http://localhost:31531`（**必须用 localhost，不能用 127.0.0.1**）。

## 七、架构记忆位置

- 设计推演与对比：[Toonflow 画布交互](../parity/toonflow-workflow-interactions.md) 的「节点架构设计」「节点架构改造落地」「逻辑层也改由能力表派生」三节
- 长期记忆：TOMC 笔记本 `framegendev` 第 7–9 条（架构约定、视图层改造、逻辑层改造）
- 工程原则与画布约定：[AGENTS.md](../../AGENTS.md) 末尾两节
