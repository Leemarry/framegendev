# 导演台 UI 复刻 —— 交接文档（给能看界面的接手方）

> 2026-10-23 交接。上一手（Claude）**看不到屏幕、无法读图、没有浏览器自动化**，只能靠上游源码 +
> CSS 实测值 + 单元测试推断界面，导致连续几轮在「UI 还是不对」上打转。本文件把目的、现状、
> 待办和踩过的坑一次交代清楚，接手方请**先把项目跑起来用眼睛看**，再动代码。

---

## 一、用户的目的（原话，不要改写需求）

1. 「`E:\Amireux\Music\AiInfiniteCanvas` 有一个项目的导演台非常好 …… 讲一下里面的内容功能」
2. 「点击导演台里面的内容全部换成当前这个项目的 UI 风格一致 只不过我们可以切换主题颜色会变动
   其他的一律拷贝使用 设计与架构要优化 不能乱代码 我的导演台点击里面的内容换成这个项目的并且
   点击就直接全屏了 制定计划流程进行开发确保功能不能丢失」
3. 「要与我们当前的一个工作流能结合上」
4. 「你别把其他地方改乱了呀」
5. 「UI 与功能还是有一定差异 需要分析继续开发 你可以先分析 之间缺少什么 然后补」
6. 「导演台特别卡 且 导演台添加角色 也没有在上面展示呀」

拆成可验收的六条需求：

| # | 需求 | 状态 |
| --- | --- | --- |
| R1 | 导演台的**功能**全部照搬上游，一个都不能少 | 已移植，见「已完成」 |
| R2 | 视觉骨架（布局、尺寸、间距、控件形态）对齐上游 | 主体已做，仍需逐面板肉眼校准 |
| R3 | 配色**改用本项目的设计令牌**，跟随主题切换（不照抄上游硬编码色） | 已做（tokens.css + color-mix） |
| R4 | 点击即**整屏**，不要套弹窗外壳 | 已做（`bare` 模式） |
| R5 | 与现有工作流打通（画布节点 → 导演台 → 截图/视频回填节点） | 已做（`WorkflowDirectorStage`） |
| R6 | 不破坏其他区域 | 每批都跑全量 125 文件测试 + 构建 |

---

## 二、关键背景：上游长什么样

- 上游产物：`E:\Amireux\Music\AiInfiniteCanvas\infinite-canvas-unified\web\public\director\assets\`
  - `index-C2rINwrZ.js` —— **文案与 DOM 结构的唯一事实源**（可 grep 中文串与 className）
  - `index-BNxBGVsU.css` —— **尺寸与视觉的唯一事实源**（全是实测值）
- 上游是**深色**工作台：`header.top-bar` 70px 三列（`220px | 1fr | 300px`）、左右侧栏与顶栏同宽、
  视口铺底、时间轴为底部覆盖面板（z-40）、底部居中胶囊工具条。
- 本项目**没有把这些硬编码色抄进来**，而是映射到 `src/styles/tokens.css` 的令牌，
  所以切换主题时导演台会跟着变——这是 R3 的要求，也是与上游**故意不同**的地方，不要改回去。

提取上游信息的现成做法（不需要浏览器）：

```powershell
# 文案清单
node -e "const s=require('fs').readFileSync('<js路径>','utf8');console.log([...new Set(s.match(/[\u4e00-\u9fa5]{2,}/g))].join('\n'))"
# 某个类的 CSS 规则
node -e "const c=require('fs').readFileSync('<css路径>','utf8');const re=/\.model-library-card\b[^{]*\{[^}]*\}/g;for(const m of c.matchAll(re))console.log(m[0])"
```

---

## 三、代码地图

```
apps/workspace/src/domains/generation/
├── director-stage/
│   ├── spec/          场景限位、画幅预设、相机预设、姿态、截图画幅
│   ├── model/         数据模型（project / object / crowd / document 解析）
│   ├── stage/         three.js：scene-builder（sync 场景）、mannequin、ue-mannequin、
│   │                  transform-gizmo、model-loader、video-export
│   ├── rig/           人偶骨架与姿态
│   ├── state/         *-operations.ts —— 所有数据变更都在这里，视图不许直接改数据
│   └── ui/
│       ├── DirectorStageShell.tsx        整个工作台（唯一组装点）
│       ├── director-stage.css            ★ 视觉基座，上游实测值都在这
│       ├── DirectorTopBar.tsx            70px 三列顶栏
│       ├── DirectorStageViewport.tsx     ★ 唯一碰 WebGL 的地方（渲染循环、点选、出图）
│       ├── DirectorStageToolbar.tsx      底部胶囊工具条（36×36 图标 + 浮出标签）
│       ├── DirectorObjectTree.tsx        左栏对象树（角色/道具/机位 + 群众成员预览）
│       ├── Director*Panel.tsx            右栏属性面板（场景/角色/群众/模型/机位/道具）
│       ├── DirectorTimeline.tsx          时间轴
│       ├── DirectorStageFramingOverlay.tsx  画幅遮罩 + 九宫格
│       ├── DirectorModelLibraryDialog.tsx   模型库浮层
│       └── DirectorCaptureViewer.tsx        截图查看器
└── components/canvas/
    ├── WorkflowDirectorStage.tsx        ★ 工作流挂载点（节点 ⇄ 导演台）
    └── WorkflowNodeView.tsx             节点视图，`directorOpen` 时才挂导演台
```

分层铁律（改的时候别破）：`spec → model → stage/rig → state/*-operations → ui`。
**视图里不写业务逻辑**；所有数据变更走 `state/*-operations.ts` 的纯函数；
能力/入口不要在每个组件里各判一次 `node.type ===`。

---

## 四、已完成（都有验证记录）

按批次，证据在 `docs/dev/director-stage/ACCEPTANCE.md` 与 `docs/parity/GAP.md`：

1. **整套移植**：顶栏 / 双侧栏 / 视口 / 三种工具栏 / 时间轴 / 六个属性面板 / 对象树 / 截图查看器 /
   模型库 / 视频导出 / 路径轨迹 / 坐标控件 / 画幅与九宫格。
2. **样式基座**：`director-stage.css`（约 1100 行）按上游 CSS 实测值写，全部走令牌 + `color-mix`。
3. **差异清单**：把上游 304 条中文文案逐条比对（覆盖 194 / 疑似缺 110），再回读 DOM 定性——
   **110 条里真缺的只有 5 项**，其余是文案/aria 写法差异或早已实现。清单在
   `docs/dev/director-stage/UPSTREAM-UI.md` A–E 节（含「更正旧结论」）。
4. **真实缺口已补**：视口画幅遮罩、时间轴「场景轨道」列头、模型库「模型分类」页签、
   群众成员预览（`ul[aria-label="<名> 成员预览"]`）、时间轴与侧栏解耦。
5. **文案/aria 对齐**：变换滑杆按类型加前缀（角色/模型/机位位置 X）、构图线→九宫格辅助线、
   道具颜色→模型颜色、群众行数/列数、视野角度 (FOV)、时间轴时长、时间轴播放头、
   「X 秒关键帧」、独立滑杆补「滑杆」后缀。
6. **注视目标**：两个按钮 + 二级下拉 → 合并成上游的单下拉（选项「手动坐标」+ 各对象）。
7. **整屏**：`GenerationModalShell` 新增 `bare`（100vw/100dvh、无标题栏、无圆角边框阴影），
   导演台改用它；退出入口移到导演台顶栏（`DirectorStageShell.onExit`）。**其他弹窗不传 `bare`**。
8. **模型库浮层重做**：500×360、41px 标题栏、40px 页签、`repeat(6,66px)` 卡片网格
   （66×66 缩略图 + 名字 + 悬浮删除 + 末尾「本地导入」卡）、空态「暂无任何模型」+「本地导入」。
9. **两个功能缺陷**：
   - 添加角色/几何体一律落在原点、和默认主角重合 → 新增 `nextFreePosition()` 统一落位；
   - 渲染循环每帧无条件重绘 + `preserveDrawingBuffer: true` → 改按需重绘并关掉该选项。

**最后一次全量验证**：`oxlint` 0 warning 0 error、`tsc -b` 干净、
`vitest run src/domains/generation` **125 文件 / 1011 测试通过**、`vite build` 2.33s。

---

## 五、为什么要交接给能看 UI 的一方

我没有：截图能力、读图能力、浏览器自动化。所有「看起来对不对」都是我从 CSS 数值和 DOM 结构
反推的。已经因此返工过：把共享弹窗外壳的标题栏当成导演台的一部分忽略了好几轮；也误判过
「截图查看器缺缩放/下载」「全景球半径缺失」两件事（其实早就有）。

所以：**下面的待办基本都需要「跑起来看」才能收口**，纯代码推断已经到极限。

---

## 六、待办清单（按优先级）

### P0 —— 先跑起来，肉眼校准（这是当前最大缺口）

1. 起服务：后端 `go run ./services/server/cmd/mediago-server --config services/server/configs/server.yaml`；
   前端在 `apps/workspace` 跑 `pnpm dev`，访问 **`http://localhost:5273`**（不是 127.0.0.1）。
2. 打开画布 → 3D 导演台节点 → 点开，**逐块对照上游**（截图或直接在浏览器里开上游 `director/index.html`）：
   - 顶栏高度、三列宽度、标题字号、「导演视角 / 机位视角」分段开关尺寸
   - 左右侧栏宽度（220 / 300）、对象树行高与图标、右侧面板 `padding:20px`、页签下划线 28×3
   - 底部胶囊工具条：bottom 40、radius 999、padding 4、gap 4、36×36 图标、浮出标签位置
   - 时间轴：高度 240、拖拽手柄 9px 命中、工具栏 38px、轨道行高、播放头 3px
   - 画幅遮罩：框外压暗是否到位、九宫格线位置（33.333% / 66.667%）
   - 模型库浮层：500×360、6 列 66px、悬浮才出删除按钮
3. 每发现一处差异，**先记到 `docs/dev/director-stage/UPSTREAM-UI.md` 的差异清单**（上游值 vs 我们值），
   再改 `director-stage.css`——不要边看边瞎调，否则下次又说不清差在哪。

### P1 —— 已知差异，未做

1. **模型库卡片缩略图**：上游 `model-library-thumb-image` 在 `thumbUrl` 有值时才渲染 `<img>`。
   我们的 FBX/OBJ 没有缩略图来源，现在统一 24px 立方体图标占位。
   要做真图得先有「模型预览渲染」管线（离屏渲染成 PNG 存素材库），属于新功能，需用户点头。
2. ~~**画幅遮罩的模糊层**~~ —— **已完成（2026-10-23）**：`.ds-aspect-veil` 用
   `mask-clip: content-box, border-box` + `mask-composite: exclude` 挖洞、
   `backdrop-filter: blur(22px)` 压暗模糊，洞的位置由组件实测画幅框偏移写入 padding；
   不支持遮罩相减时由 `@supports not (...)` 退回 `box-shadow` 方案。
   **仍需肉眼确认**：洞和画幅框是否严丝合缝（尤其改窗口大小、切画幅预设时）。
3. **「道具」vs「模型」命名不统一**：右侧面板标题写「模型」，对象树分组与工具条仍写「道具」。
   这是跨模块改名（牵动测试与文案），一直没做，需用户确认最终用哪个词。
4. **左右镜像**：本项目 `spec/poses.ts` 里左 = +X，上游左 = −X。几何是镜像关系，不是符号写反。
   改会翻转既有场景的朝向（属于用户数据观感变化），**不要擅自改**，先问。

### P2 —— 未实测的交互（我只有单元测试，没有真机验证）

- 滚轮缩放 / 右键平移 / 拖拽坐标控件的手感；
- 截图三种预设（当前 / 四方位 / 十二方位）在真实 WebGL 下是否出图正确；
- 导出视频（`MediaRecorder` + `captureStream(0)`）能否正常产出并可播放；
- 性能：静止不动时 GPU 应基本空闲；若仍卡，下一步查 `pixelRatio`（可降到 1.5）、
  阴影贴图尺寸、以及侧栏面板是否在每次 `project` 变化时整体重挂。
- 大场景（群众 5×5 以上）帧率与对象树滚动。

---

## 七、验证命令（每次改动都要跑）

在 `apps/workspace`：

```powershell
pnpm exec oxfmt --write src/domains/generation
pnpm exec oxlint src/domains/generation
pnpm exec tsc -b --pretty false
pnpm exec vitest run src/domains/generation     # 125 文件 / 1011 项
pnpm exec vite build
```

改动涉及 `src/domains/documents/components/GenerationModalShell.tsx` 时，
额外跑 `pnpm exec vitest run src/domains/documents`（那个弹窗外壳被多个模块共用）。

---

## 八、协作规则与踩过的坑（务必遵守）

1. **文档只增不删**。`docs/parity/GAP.md` 是功能进度的唯一事实源；开发日志写主题文档，不堆进 GAP。
2. **用户数据第一**：`WorkflowNode.data` 等落库结构只增不改（新增可选字段），
   禁止静默重置，解析失败必须报错并保留原数据。导演台的场景数据存在
   `node.data.config.directorStage`，写回时只能 merge 这一个键。
3. **改动收口**：一次只解决一个问题，顺手重构要单独说明。
4. **唯一事实源**：尺寸写 `director-stage.css`，数据变更写 `state/*-operations.ts`，
   不要在组件里再抄一份。
5. **不要用 PowerShell 改 UTF-8 源码**。`Get-Content -Raw` + `.Replace()` + `Set-Content`
   会按 GBK 解码，替换不命中还把中文写成乱码（本项目真实事故：`重置变换` → `閲嶇疆鍙樻崲`）。
   改用编辑器的精确替换。
6. **颜色只用令牌**。禁止在 `director-stage.css` / 组件里写 hex 或 `rgb(...)` 字面量，
   需要新色先在 `src/styles/tokens.css` 加变量。
7. **本项目端口**：前端 5273、后端 8090。不要用 5173 / 8080。
8. 上游没有的能力（素材库模型页签、缺失素材红点、`onExit`）是**我们有意加的**，
   属于工作流联动与数据安全，不是「没照抄」，别删。

---

## 九、给接手方的第一句话（可直接粘贴）

> 请先读 `docs/dev/handoff-director-stage-ui.md`、`docs/dev/director-stage/UPSTREAM-UI.md`
> 的差异清单、`docs/parity/GAP.md` 的「导演台」相关小节。
> 然后在 `http://localhost:5273` 打开 3D 导演台，对照上游
> `E:\Amireux\Music\AiInfiniteCanvas\infinite-canvas-unified\web\public\director\`
> 逐块比较，把**看到的具体差异**（哪个位置、上游是什么样、我们现在是什么样）先补进
> `UPSTREAM-UI.md` 的差异清单，再改 `director-stage.css` 或对应组件。
> 每批改动跑完 oxfmt / oxlint / tsc / vitest / vite build 再汇报。
> 不要动「配色走令牌」这条：主题切换必须生效。
