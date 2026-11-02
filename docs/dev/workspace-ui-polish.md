# Workspace UI polish

Status: phase 1–3 complete (2026-10-29). This log records visual/interaction decisions only;
functional progress stays in `docs/parity/GAP.md`.

## Scope

Phase 1 覆盖全局视觉基座和两个最高频空页面；Phase 2 覆盖素材库与设置：

- 项目管理 (`/projects`)
- 生成历史 / 工具箱 (`/toolbox`, `/history`)
- 素材库 (`/library`)
- 设置 (`/settings`)
- 文档写作 (`/projects?projectId=…&documentId=…`)
- Agent 空态（`/agent`、项目内 Agent）

No API, data model, permission or generation behavior changed.

## Problems found

- 项目管理：无封面项目使用与页面同色的空矩形，卡片之间没有层级；创建卡和项目卡权重相同；
  顶部只有右侧两个小按钮，缺少项目数量和最近更新时间。
- 生成历史：`/toolbox` 只有一句“从左侧选择或新建一个会话”，整页几乎空白；新用户没有
  可见的生成入口。
- 生成空态：`/history` 的 `HistoryEmptyState` 只有两行文字，没有下一步动作。
- 组件层：生成类型的 label/icon 在创建弹窗、侧栏、工具箱各写一份；创建会话并在成功后跳转的
  逻辑也散落在侧栏组件里。

## Changes

### Shared foundation

- `shared/components/ui/page-intro.tsx`：统一的页内标题（eyebrow + title + description + actions），
  不重复 AppLayout 的窗口标题。
- `domains/generation/lib/studio-kinds.ts`：四种生成类型的唯一元数据（label/description/icon），
  同时派生创建弹窗的 `studioConversationGroups`，侧栏和工具箱不再各维护一份。
- `domains/generation/hooks/useCreateGenerationConversation.ts`：抽出“选类型/填标题 → 创建会话 →
  刷新会话列表”的流程；导航由调用方的 `onCreated` 决定，避免在无 Router 的侧栏测试里强依赖
  `useNavigate`。

### 项目管理

- 页面内容改为 `bg-background`，卡片改为 `bg-card`，拉开页面/卡片对比。
- 无封面卡片使用确定性的渐变底色 + 项目首字水印（`workspace-shell.css` 的
  `.project-cover-fallback`），不再是一块纯深色矩形；保留封面图 + 底部渐变。
- 卡片顶部增加文档数/“新项目”胶囊，底部统一名称与更新时间；悬停轻微上浮、描边提亮。
- 创建卡改为虚线边框 + 次级说明，和真实项目卡区分。
- 内容区增加 `PageIntro`：项目数量、最近更新时间；导入/打开目录收进右侧 actions。

### 生成历史 / 工具箱

- `/toolbox` 改为“开始一次创作”启动页：四个类型卡（视频/图片/文本/音频），点击即打开对应
  类型的创建会话弹窗；“新建生成”按钮提供同一入口。
- 底部增加一条生成过程提示：可以离开页面继续工作，逐张完成通知，全部完成汇总。
- `/history` 空态改为带图标的卡片，保留官方文案 `暂无…生成记录`，增加“打开工具箱”按钮。

### 素材库 / 设置

- 素材库搜索框收成独立的圆角输入容器，图标、输入和 focus ring 只出现一次；工具栏不再是一排
  悬浮图标。
- 素材加载改为 8 张骨架卡，不再是一块空白 spinner 区域。
- 素材空态改为居中的虚线面板：图标圆片、标题、说明和“导入文件 / 新建文件夹”动作；筛选无结果
  时保留“清除筛选”，隐藏文本时保留“显示文本”。
- 素材卡统一 `rounded-lg`、hover 上浮/阴影和缩略图轻微放大，底部操作区与卡片背景分离。
- `SettingsPanelLayout` 头部统一为图标块 + 16px 标题 + 说明，正文左右留白从 20px 调到 24px。
- 基础设置正文改为居中的 `max-w-3xl`，三个分组用卡片承载；每节补一句用途说明，避免大量
  label 直接漂在页面背景上。

### 文档写作 / Agent

- 写作页正文容器限制为 `72rem`，保留左右 95px 阅读边距；底部增加 96px 安全区，避免浮动 Drami
  按钮遮住最后一行正文（窄屏同样保留 96px）。
- 没有选中文档时的空态从一行灰字改为虚线卡片：文件图标、标题和“从左侧选择或新建文档”的说明。
- 文档标题输入补 `aria-label="文档标题"`，方便读屏和自动化定位。
- Agent 起点卡改用 8px 图标块、14px 标题、圆角 `rounded-xl`，增加 hover 上浮/阴影和 reduced-motion
  处理；不改变点击后填充 prompt 的行为。

## Verification

Run from `apps/workspace`:

```text
pnpm format        # all files formatted
pnpm exec oxlint . # 0 warnings, 0 errors
pnpm exec tsc -b   # pass
pnpm build         # pass
pnpm exec vitest run src/pages/Projects.test.tsx src/pages/GenerationHistory.test.tsx src/pages/Studio.test.tsx
# 25 + 4 tests pass
pnpm exec vitest run src/domains/workspace/components/WorkModeSwitcher.test.tsx
# 4 tests pass
pnpm exec vitest run src/domains/settings/components/BasicSettingsPanel.test.tsx src/pages/Settings.test.tsx src/pages/AssetLibrary.test.tsx src/domains/workspace/components/AssetLibraryButton.test.tsx
# 106 tests pass
pnpm exec vitest run src/domains/documents/components/WritingEditor.test.tsx src/domains/documents/components/WritingWorkspace.test.tsx src/domains/agent/components/AgentChat.test.tsx
# 25 tests pass
```

Screenshots captured from the running app (not committed): `.cache/ui-audit/projects-v3.png`,
`.cache/ui-audit/toolbox-v3.png`, `.cache/ui-audit/settings-v2.png`,
`.cache/ui-audit/library-v2.png`, `.cache/ui-audit/library-empty-v2.png`,
`.cache/ui-audit/workspace-doc-current.png`.

`pnpm format` also normalized four already-modified in-flight files
(`ToolCallCard.tsx`, `settings/api/packs.ts`, `SkillsEditorPanel.tsx`, `skill-catalog.ts`);
formatting only, no logic changes.

Known pre-existing failures, unrelated to this phase:

- `src/pages/ProjectOverview.test.tsx` → `submits document-derived resources for background batch
  image generation` still expects the old batch payload without `notificationTarget`,
  `referenceBindings`, `projectId`, `provider`, `resourceType`, `sectionId`, `versionId`.
- Full-suite `AgentChat.test.tsx` can time out under parallel load; it passes in isolation.

## Handoff

已完成的是“页面壳和空态层”的收敛：项目管理列表、工具箱/生成历史、素材库、设置、写作页阅读宽度
和 Agent 起点卡。没有改 API、数据模型、生成流程或任何用户数据。

还没做，按优先级：

1. **项目内总览 `ProjectOverview`**：当前仍是“项目名 + 两组统计卡 + 视频生成空卡”，右侧和底部
   空白大；建议加页内概览头（项目名/创建时间/文档数）和最近文档/快捷入口，收敛统计卡图标与间距。
2. **Agent 对话主体**：这次只改了起点卡；消息时间线、工具调用卡、运行中状态和 composer 的密度
   尚未审。全局 Agent 空态仍有较大空白，项目内 Agent dock 也没有做截图验收。

3. **写作页细节**：正文宽度/底部安全区/无文档空态已改；工具栏、批注 gutter、目录和窄屏仍未审。
   文档里出现的破图 `Image` 是素材缺失的数据问题，不是本次 UI 改动。
4. **主题与响应式**：目前主要看的是 1440×900 深色；浅色主题、1280/1024 和窄屏需要补截图。

建议下一轮先做 `ProjectOverview`，再做 Agent 时间线，最后补浅色/窄屏。不要把这轮的大量
无关工作区改动一起提交；本记录涉及的文件见 `git status` 中对应路径。

### 2026-11-01 Drami 会话恢复

运行中恢复会话后，如果新的根运行标识在没有临时占位的情况下到达，`bindRootRun` 继承当前根会话的消息，避免只显示新运行日志。测试覆盖历史消息恢复与运行事件重新绑定；项目会话数据通过只读接口确认仍在。收起和展开的浏览器端到端复测尚待完成。
