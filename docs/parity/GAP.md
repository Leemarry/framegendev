# MediaGo Drama 0.1.17 差距表

本文件是 0.1.17 复刻项目**功能点进度**的事实源。每完成一个功能点就更新它的状态行。它只记状态与缺口，不记开发流水；实现细节写进对应主题文档（同目录的需求、数据模型、画布交互文档），本表只留结论和链接。

- 官方版本：`E:/AI/MediaGo Drama`（0.1.17）
- 我们的仓库：`E:/AI/framegendev`
- 官方前端参考源码：`.cache/ref/web/assets/*.js`（`drama-server.exe` 隔离运行导出，见 `scripts/parity/export-official-web.py`）
- 截图基线：`E:/AI/mediago-gap-shots/快照-0.1.17-完整流程-2026-10-17/`（26 张有效）、`screenshots/`（106 张）、`exe-flow/`（43 张）

## 状态口径

| 标记 | 含义 |
|---|---|
| ✅ | 已对齐（结构、交互、文案可用，且有真实流程验证） |
| 🟡 | 部分对齐（主体存在，缺官方的一段交互/文案/接口） |
| ❌ | 缺失 |
| 🅿 | 【待接入】商业服务（登录/会员/积分/充值/飞书/云端），只保留结构，不伪造成功 |
| 🚧 | 【待开发】依赖尚未就绪的底层（桌面壳、运行时安装框架） |

工作量：`S` ≤ 半天，`M` 约 1 天，`L` 2 天以上。

## 证据分层

写结论时按这四层标注，不允许把低层当高层：

1. **可见**：截图、i18n 文案、DOM class。只能说明"官方有这个东西"。
2. **运行**：官方实例实际渲染/CDP 观察到的状态。能说明交互行为。
3. **结构**：chunk 源码里的组件、路由、IPC、API 调用。能说明实现约束。
4. **推断与限制**：以上都拿不到时的合理推断，必须写清限制。

没有经过第 2 层验证的能力，状态最多到 🟡。

## 总览

| 模块 | 条目数 | 主要工作量 | 当前状态 |
|---|---|---|---|
| [shell：路由与工作区壳](#shell) | 23 | 3 L / 7 M / 12 S | 🟡 |
| [assets：素材库](#assets) | 21 | 3 L / 9 M / 9 S | 🟡 |
| [documents：文档工作区](#documents) | 14 | 3 M / 8 S | 🟡 |
| [episode：剧集与剪辑](#episode) | 15 | 2 L / 4 M / 6 S | 🟡 |
| [generation：生成与生成历史](#generation) | 16 | 1 L / 8 M / 5 S | 🟡 |
| [agent：Drami](#agent) | 19 | 3 L / 11 M / 5 S | 🟡 |
| [settings：设置](#settings) | 25 | 7 L / 9 M / 7 S | 🟡 |
| [newtools：工作流/浏览器/运行时](#newtools) | 15 | 6 L / 7 M / 2 S | ❌ |
| [electron：桌面壳](#electron) | 16 | 3 L / 4 M / 9 S | 🅿 |
| **合计** | **163** | — | — |

建议实施顺序（`DEEPSEEK.md` §6 任务队列）：路由对齐 → shell 收尾 → 项目管理页 → REA 壳分析 → 素材库 → 文档工作区 → 生成历史 → Drami → 设置 → 剪辑工作台 → 新增工具。桌面壳全部条目依赖是否决定做 Electron 包装，暂列🅿，不占主线。

---

<a id="shell"></a>
## shell：路由与工作区壳

官方证据来源：`workspace-bootstrap-B2gIwLIX.js`（路由表 `xw`、屏幕层级 `sg`）、`projects-CRxAboE1.js`、`Projects-*.js`、`i18n-C-qwNjMx.js` 的 `userMenu` / `projectSidebar`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| shell | 路由 `/library` | `workspace-bootstrap` `xw`：`{path:"/library",element:aw}` 懒加载 AssetLibrary；`tg()` 有 projectId 时映射 `project-asset-library`，无则 `asset-library` | `routes.tsx` 已有 `/library`；`/assets` 走 `LegacyAssetLibraryRedirect` 并保留 query；`AssetLibraryButton` 链接、页面自身 `location.pathname` 拼接、`App.tsx` 的整屏分支都已改；`router/routes.test.tsx` 两条用例覆盖重定向 | 侧栏屏幕 `asset-library`/`project-asset-library` 还没进 `SidebarScreenId`（见「侧栏屏幕层级」）；未做运行时点击核对 | S | 🟡 |
| shell | 路由 `/history`、`/history/{image,video,text,audio}` | `ow/sw/cw/lw/uw` 对应 `GenerationHistory-*.js` 的 `GenerationHistoryHome/Image/...`；home 无 projectId 时按 video→image→text→audio 顺序跳到第一个非空会话，有 projectId 时直接进 `/history/video?projectId=`；侧栏标题 `generationCenter:生成历史` | `pages/GenerationHistory.tsx` 已按官方逻辑实现 5 条路由，空状态文案照抄官方 zh（暂无生成记录 / 完成一次生成后，记录会按类型显示在左侧。）；侧栏 12 屏已能解析 `generation-history`、`project-generation-center` | 侧栏按钮仍是 `GlobalToolboxButton` 打开抽屉，没有改成跳路由；官方 `presentation:"history"` 这一层没有对应实现 | M | 🟡 |
| shell | 路由 `/project-settings` | `rw` 是 `ProjectSettings-*.js`；带 projectId 进 `project-settings` 屏，不带进 `projects` 屏 | `ProjectSettings.tsx` 已注册到 `/project-settings`；`settingsPath()` 产出新路径，`ProjectNavigator.tsx:120` 随之改跳；`/settings?projectId=` 由 `SettingsRoute` 重定向并保留其他参数；`isProjectSettingsRoute` 同时认新旧路径 | 未做运行时点击核对 | S | 🟡 |
| shell | 路由 `/agent`、`/agent/archived` | `iw` 是 `GlobalAgent-*.js`；屏幕 `global-agent`(2)、`global-agent-archive`(3) | 已注册独立全局与归档页面，开放 Drami 侧栏；项目浮窗只挂载 `/projects?projectId=` 内容区 | 全局生命周期端到端仍待验收 | L | 🟡 |
| shell | 路由 `/embedded-browser/*`（8 个子路由） | `xw` 前 8 项：profiles/bookmark/download/downloads/import/upload/prompt；`Cw` 遇 `/embedded-browser` 前缀绕开工作区壳 | 无 | 仅桌面端使用；建壳 + 8 页骨架，真实渲染依赖 Electron WebContentsView → 🅿 | L（骨架 M） | 🅿 |
| shell | `/` 与 `/projects` 语义 | `bw`：`/` 按 mode 渲染 Studio 或 Projects；`tg`：`/projects` 对应 `project` 屏 | `RootShell` 和 `Home` 已一致 | 无 | - | ✅ |
| shell | 独立调试入口 | `index-shuvi2qg.js`：`/debug/center` 和 `/debug/system-prompts` 各有 bootstrap | `pages/Debug.tsx` 没挂到入口 | 补两个调试页入口，可放设置-调试下 | S | 🟡 |
| shell | 侧栏屏幕层级 | `sg={projects:1,studio-types:1,project:2,project-asset-library:3,project-generation-center:3,project-settings:3,global-agent:2,global-agent-archive:3,asset-library:2,generation-history:2,studio-conversations:2}`，settings 9999；`tg()` 决定屏幕，`ng()` 决定工作模式，`ug()` 决定标题 | `ProjectNavigatorTypes.ts` 已有 12 种屏幕；`resolveSidebarScreen` 按官方 `tg()` 顺序判定（含项目范围区分的素材库/生成历史/项目设置）；`workModeForScreen` 按 `ng()`；`sidebarScreenLevel` 按官方 `sg`（settings 9999）；`app-route-descriptor.ts` 的标题按 `ug()`（项目管理/素材库/生成历史/Drami/已归档会话/设置，项目屏取项目名） | 素材库、生成历史、Drami、已归档四个屏还没有专属侧栏面板，暂由 `sidebarStackScreen()` 复用最近的现有面板（project/settings/studio-types/projects），面板补齐后删掉这层映射；未做运行时动画核对 | M | 🟡 |
| shell | 项目卡：在新窗口中打开 | `actions.openInNewWindow:在新窗口中打开`、`openWindowFailed:无法打开项目窗口` | `Projects.tsx:151` 已有 `openProjectWindow` | 核对菜单文案和失败提示 | S | 🟡 |
| shell | 打开已有项目目录 | `projects-CRxAboE1.js`：`POST /projects/reopen {directory}`（timeout 120s）单步完成；返回 `{project,assets:{issues,unresolvedLinks}}`，有问题时 warning `reopenNeedsRepair` | `domains/projects/api/projects.ts:104-115` 分两步 `/projects/open/preview` + `/projects/open` + fingerprint | 后端加 `/projects/reopen`（或改造 open）返回 assets 修复信息；前端改单步 + 修复提示 | M | ❌ |
| shell | 项目导入/导出 | `GET /projects/{id}/export` 返回 blob 下载；`POST /projects/import` 用 `application/octet-stream`，上限 2 GiB，扩展名 `.mediago-project`，类型名"MediaGo 项目归档" | `projects.ts:118-145` 用 JSON 传本地路径，扩展名 zip | 改二进制上传/下载流式接口（浏览器端也能用）；扩展名和文案改"项目归档"；加 2 GiB 校验 | M | 🟡 |
| shell | 项目卡封面/调色 | 每张卡拉 generation 的 `kind:image` 素材作封面，用 `resource-card-palette` 取色；`project-folio-label-{id}` 白字阴影，3:4 | 卡片框架已用官方类名（`aspect-[3/4] rounded-md border border-divider-subtle bg-surface-raised`），但没有封面图和取色 | 补封面拉取和 palette 渐变，标签按有无封面切换样式 | M | ❌ |
| shell | 项目元数据 | `GET /projects/{id}/metadata` | 无 | 后端加接口（卡片/概览用），前端 api 补上 | S | ❌ |
| shell | 项目创建权限门 | `fa.requestProjectCreationAccess()`、`entitlement.defaultTitle:需要 Drama 会员权益` | 无 | 留钩子，标【待接入】 | S | 🅿 |
| shell | 账户菜单：头部 | `userMenu.menuLabel:用户菜单：{{name}}{{update}}`；未登录显示 `localUse:本地使用`/`notSignedIn`；头像首字母、会员徽章、积分 | `WorkspaceUserMenu.tsx:84-101` 触发器 `aria-label="用户菜单：未登录"`，身份区"未登录 / 本地使用"+"待接入"徽章 | 头像用通用图标而非首字母；会员徽章与积分需账户数据（🅿），本地态已真实 | S | 🟡 |
| shell | 账户菜单：更新提示 | `updateAvailable:，有可用更新`，触发器带红点 | 无 | 接应用更新状态（桌面端），显示红点和菜单项 | S | 🚧 |
| shell | 账户菜单：系统公告 | `GET /announcements`，SWR 每 60s；localStorage 键 `drama.announcements.last-seen.v1`；未读红点 + 弹窗"知道了" | `WorkspaceUserMenu.tsx:199` 是 disabled + 待接入 | 后端 `GET /announcements`（可返回空数组）；前端补公告弹窗和未读红点 | M | ❌ |
| shell | 账户菜单：反馈 | 弹窗 `feedbackDescription`，二维码 + `qqGroup:QQ群：1075312237` | 现在打开 GitHub issues（:205） | 改成反馈弹窗（二维码 + 群号） | S | 🟡 |
| shell | 账户菜单：帮助 | `N_="https://github.com/mediago-dev/mediago-drama"` | 打开 repositoryUrl | 核对 URL 是否一致 | S | 🟡 |
| shell | 账户菜单：语言 | `languageModes:{system:跟随系统,zhCN:中文,en:English}`，有 i18n 运行时 | `:46-53` 中文固定，另外两项待接入；全项目没有 i18n | 文案改"中文"；真正切换语言要引入 i18n（全局 L），否则保留【待接入】 | S / L | 🟡 |
| shell | 侧栏底部 | `nC`：用户菜单（flex-1）+ 通知按钮 size-9；全局底部是 Drami/项目管理/素材库/生成历史 | `ProjectNavigatorProjectPanels.tsx:135-170` | 结构已对齐；只剩 Drami 启用和两个按钮改走路由（见上） | - | ✅ |
| shell | 表面/分隔线 token | 官方用 `divider`、`divider-subtle`、`surface-interactive`、`surface-section`、`surface-inset`、`surface-raised` 作 Tailwind 主题色 | 之前全缺（`bg-surface-interactive` 等类静默失效，无色无边框）；现已补 | `tokens.css` 补明暗两套变量并映射进 `tailwind.css` 的 `@theme inline` | S | 🟡 |
| shell | 项目管理页版式 | `oc` 页头 `h-11 border-b border-divider-subtle bg-ide-toolbar px-3`；Tab 容器 `inline-grid grid-cols-3 rounded-sm border border-divider-subtle bg-surface-interactive p-0.5`，按钮 `h-7 min-w-16 px-3 text-xs`，选中 `bg-surface-section shadow-sm`；网格 `grid-cols-[repeat(auto-fill,minmax(min(100%,10.5rem),11.5rem))] gap-x-4 gap-y-6`；创建卡 `aspect-[3/4] rounded-md border border-divider-subtle bg-gradient-to-br from-surface-raised via-surface-inset to-info-surface` | `pages/Projects.tsx` 已按官方类名重写，`styles/projects.css` 整份删除（仅 `.project-management-shell` 三条并入 `workspace-shell.css`） | 无（封面与取色见「项目卡封面/调色」）；未做运行时截图核对，按证据分层记 🟡 | - | 🟡 |

**已对齐（无需再动）**：`/`、`/projects`、`/toolbox/*`（7 条）、`/settings`、`/prompt-pack-editor`、404；项目管理页三个 Tab（项目/归档/垃圾箱）、创建卡、重命名/归档/移到垃圾箱/恢复/永久删除及确认文案、空状态插图、归档时间戳；全局搜索 ⌘K、最近项目及其菜单；项目页导航（项目素材库/项目生成历史/项目设置）；分组/目录视图切换；深色模式；技能包管理；软件设置。

**限制**：参考包里没有 Electron 原生应用菜单（只有 web 资源），该项无法用 chunk 比对，见 [electron](#electron)。`RuntimeProjectCard`/`RuntimeProjectPanel` 属设置-安装设置，`ImportTarget` 属素材库，`ProfileMark`/`menu-item` 是通用小组件，均不计入本模块。

**官方有、我们 `services/server/internal/http/routes/routes.go` 没有的接口**：

- `POST /api/projects/reopen`（我们只有 `/projects/open`、`/projects/open/preview`）
- `GET /api/projects/:id/metadata`
- `GET /api/projects/:id/export`（blob 下载；我们是 `POST /projects/:id/package/export` 传路径）
- `POST /api/projects/import`（octet-stream；我们是 `POST /projects/packages/import` 传 JSON 路径）
- `GET /api/announcements`
- `/api/account/{session,login,login/:provider,bypass,commercial,links,usage,usage/tasks}`（`edition-CvYYe0B0.js`，🅿；至少让 `session/bypass` 返回本地模式）
- `/api/flow-runs`、flow-run 的 `cancel` 和 `stages/:stage/{confirm,reroll}` 已实现（见 [newtools](#newtools)），另有自定义 `stages/:stage/report` 用于回报真实生成结果；`/api/flow-snapshots`、`/api/flow-snapshots/:id` 仍缺

---

<a id="assets"></a>
## assets：素材库

官方 0.1.17 把素材库重写成独立的 `/asset-catalog` 体系（i18n 命名空间 `assetHub.*`，API 客户端在 `useCatalog-CZ7EuMwb.js` 的 `ci()`）。我们还停在 0.1.8 的 `/media-assets` + `/asset-library-folders` 加前端过滤；`apps/workspace/src` 里搜不到 `assetHub`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| assets | 路由与 URL 状态 | 官方把筛选全部放 URL：`hg=['view','root','usage','minRating','includeDescendants','kind','q','resource','source','folder','sort','tag','favorite','status']`，页面用 `view==='assets'`、`root==='legacy-work'`、`minRating` 0–5 钳制、`folder` 还原目录 | `/library` 上线；新增 `library-route-state.ts` 按官方参数读写 `view`/`kind`/`q`/`tag`/`sort`/`resource`/`source`/`usage`/`minRating`/`favorite`/`includeDescendants`/`folder`（旧 `folderId` 仍可读），页面模式下 URL 即唯一状态，弹窗仍走本地状态 | `source`、`sort` 的值域还是本地（media/selected、updatedDesc…），官方是 upload/browser/…、created-desc；`root`、`status` 未接；滚动位置记录未做 | M | 🟡 |
| assets | 数据层/API | `useCatalog`：`ci('/assets',…,{limit:100})` 加 cursor 分页（useSWRInfinite）；`GET/PATCH/DELETE /assets/{id}`、restore 写操作用 expectedRevision 与 operationId | 新增列表和单项 GET、revision + operationId 保护的 PATCH/DELETE/restore，以及幂等 `POST /assets/{id}/copy-to-project`；列表用数据库 cursor/limit 和 scope revision，筛选支持 kind/q/tag/folder/source/favorite/minRating；前端读取并迭代所有 cursor 页 | 前端尚未改为可见范围内按需 loadMore；relink、analysis、imports/entries/facets/layout/refresh/events 尚未实现 | L | 🟡 |
| assets | 浏览视图 | `assetHub.browseView`：directory/all/favorites/trash；`directoryBrowse`、`upOneLevel`、`openFolder`、`directoryCount`、面包屑；`U('/entries')` | 有目录浏览和"返回上级文件夹"，没有回收站视图，也没有 `/entries` | 补 view 切换（含 trash）、面包屑，改走 entries 接口 | M | 🟡 |
| assets | 回收站 | 官方素材条目带 `status`（`ready`/`trashed`）与 `assetHub.restore`、`assetHub.remove`，回收站条目可恢复或彻底移除 | 后端加 `trashed_at` 软删除：`POST /media-assets/{id}/trash`、`.../restore`、`GET /media-assets?status=trashed`，所有列表查询排除已入回收站的行，文件保留；前端删除改为「移到回收站」，`/library?status=trashed` 显示回收站，卡片提供「恢复」与「彻底删除」 | 没有保留期与自动清理、没有批量恢复/清空；回收站视图仍复用普通筛选工具条 | M | 🟡 |
| assets | 工作区文件根 | `root:'legacy-work'` → `assetHub.work:'工作区文件'` | 无 | 第二个根（项目工作区文件） | M | ❌ |
| assets | 文件夹树 | FolderTree `ke/Ae` 递归懒加载（`B('/folders')`），`onDropAssets` 用 dnd-kit；`B('/layout')` 返回 `folderRoles`（13 种）；`newSubfolder`、`folderActions`、`searchFolders`、`chooseFolderHint` | `AssetLibraryFolders.tsx` 有增/改/删/移，一次全量加载 | 补预设角色文件夹（layout 接口）、拖素材进文件夹、移动对话框里的文件夹搜索、子文件夹快捷新建 | M | 🟡 |
| assets | 新建文件夹对话框 | `POST /folders {name,parentId,operationId}`；`PATCH` 带 `expectedRevision` | `AssetLibraryFolderNameDialog` 已有 | 只差 revision / operationId | S | 🟡 |
| assets | 导入 | 官方素材库有「导入队列」区块：标题 `importQueue`、`importProgress`（已导入 {{done}} / {{total}} 项）状态行、「清除已完成」、每行 `<progress>` 进度条 + 状态文案（`importStatus` 等待导入/正在导入/已导入/导入失败）、失败行带「重试」 | 文件选择支持多选，逐项顺序上传；队列区显示汇总进度、每行进度条与状态、失败行给出错误与「重试」、「清除已完成」移除成功项；上传走 `onUploadProgress` 真实百分比。官方的关联目标（`ImportTarget`）只出现在「用于创作」，已按该位置实现（见下一行） | 队列不跨页面留存（刷新即清空）；不做并发上传与取消；导入队列内不提供章节绑定（与官方一致） | M | 🟡 |
| assets | 导入关联目标 | `ImportTarget-DpUcK9iS.js`：受控组件（`projectId`/`value`/`onChange`/`onValidity`/`disabled`），选项取自项目文档 section 资源，`creationTarget.label:'关联文档 / 分镜（可选）'`、`libraryOnly`、`loading/unavailable/hint/failed` | `components/ImportTarget.tsx`：拉 `GET /projects/{id}/workspace/resources`，只保留同时有 documentId+sectionId 的资源；首项「仅保存到素材库」；已选值失效时显示禁用的「上次关联已不可用，请重新选择」（加载中为「正在核对上次关联…」），通过 `onValidity` 上报；读取失败给 `role=alert` 的「读取关联目标失败，可以选择“仅保存到素材库”后继续。」；无项目时渲染空 | 未做跨项目文档的全局搜索（官方也只列当前项目） | S | ✅ |
| assets | 刷新/扫描/事件 | `POST /refresh`、`DELETE /scans/{id}`、`xi=EventSource(ci('/events'))` 推送；`refreshing:'正在同步…'`、`synced` | 有 `/media-assets/scan`，同步调用 | 后台扫描任务、SSE 事件、取消扫描 | M | 🟡 |
| assets | 搜索/排序/筛选 | 官方空状态在有多条件时给「清除筛选」，一次清掉 `q`/`kind`/`tag`/`minRating`/`source`/`resource`/`usage`；筛选条件全在 URL | 选项基本齐（类型、来源、用途、资源类型、评分、收藏、标签），空状态已补「清除筛选」，一次重置全部筛选（含收藏与记录来源）| 已选筛选项没有 chip 汇总条；标签候选取自本地数据而非服务端 `tags` | S | 🟡 |
| assets | 偏好持久化 | 官方把视图偏好写进 URL/存储，`mg` 存 picker 过滤器、位置与滚动位置 | `thumbnailSize` 走 `library-preferences.v1`（zustand persist，120–300 钳制，默认 190）；`sort`、`view`、详情开关已随「路由与 URL 状态」进 URL；滚动位置按「状态|项目|文件夹」分别记在 `scrollPositions`（滚动 200ms 防抖落盘、切目录/关闭时立即刷写、最多 32 条按写入顺序淘汰，重新打开或切回目录时还原，挂载发生在弹窗动画之后也能恢复） | picker 上次选择未记录（官方 `mg`） | S | 🟡 |
| assets | 多选/批量 | `selected:'已选择 {{count}} 项'`、`bulkHint`、`commonTags`；批量 move/favorite/trash/restore；`selectedTray` | 选中态在 `lib/library-selection.ts`（与官方一致：普通点选替换为单项、Ctrl/Cmd 切换、Shift 从锚点扩区间并在 Ctrl 时并集、`Ctrl+A` 全选、页面模式 Esc 清空）；卡片 `aria-pressed` + `ring-primary` 选中环；选中 2 项以上时右侧换成 `AssetLibraryBulkPanel`：`已选择 N 项`、合计体积、`bulkHint`、`共同标签`（逗号编辑，按差集逐项合并，其余标签保留）、`移动到文件夹`、`切换收藏`、`移入回收站`/`恢复`（回收站内）；批量动作逐项顺序执行，失败项保持选中并 toast「操作失败，请重试」，成功给「共 N 项」；切目录/回收站/筛选后自动清理不在列表里的选中项 | 批量属性只做标签（评分/备注未批量）；没有右键批量菜单与拖拽批量；`selectedTray` 只在 official picker 出现，库内未做 chip 行；批量执行没有进度条与逐个撤销 | L | 🟡 |
| assets | 比较 | `compare:'比较两张图片'`，正好选中 2 张图片时可用；`zoomPreview/fitPreview` | 选中正好 2 张图片时批量面板出现「比较两张图片」，打开 `AssetLibraryCompareDialog`：标题栏 + 一个共享的 `原始尺寸/适应窗口` 切换 + 关闭按钮，正文两列 `grid-cols-2`，每列可滚动、`适应窗口` 时居中缩放，下方是文件名 caption（做对比时能看清各自文件名） | 官方入口在每张卡片的「更多操作」菜单里，我们放在批量面板（卡片菜单尚未做）；没有叠加/差异高亮与单独缩放每侧 | S | 🟡 |
| assets | 用于创作 | 官方 `vt` 对话框：选目标项目（`assetHub.chooseProject`，有来源项目时锁定）→ 图片/视频才显示 ImportTarget（关联文档/分镜）→ `useHint` 说明 → 提交 `POST /asset-catalog/use`，body `{operationId, sourceProjectId, projectId, target?{documentId,sectionId}, assetIds[]}`，响应 `{items[{...,error?}]}`，逐项错误用 `role=status` 列表展示、全成功才关闭；失败保留原 payload（同一 `operationId` 重试即幂等）；非图片/视频显示 `copyOnlyHint` | 后端 `POST /asset-catalog/use`（项目前缀等价路由同名）：校验 operationId/projectId/assetIds，target 解析为章节并只接受 character/scene/storyboard/prop；每个素材复制进目标项目（同 content_hash 复用、已属该项目的直接复用），图片/视频再写入 `project_selected_assets` 候选；逐项 `{sourceId,assetId,added,error?}`，来源项目不符与已入回收站都给逐项错误；operationId 结果写进 `asset_catalog_operations` 表，重放返回首次响应。前端 `AssetLibraryUseDialog.tsx`：目标项目下拉（素材属项目时锁定）、图片/视频才出 ImportTarget、其余显示 copyOnlyHint、逐项结果 `role=status`、全成功才关闭、失败保留 payload 用同一 operationId 重试，文案照官方中文 | 批量面板的「用于创作」把整个选中集一次提交（对应官方 `Bt` 用 `Q` 全部选中素材），预览侧栏仍可单项提交；没有跨项目「已保存」toast；「仅保存到素材库」时不做章节校验；官方在卡片上按 `f` 打开的快捷键没做 | M | 🟡 |
| assets | 详情面板 | `basicInfo`；dimensions/duration/fileSize/format/addedAt/fileModifiedAt；`palette`/`copyColor`；`analyzing`/`retryAnalysis`；`sourceURL`；`folderLocation` + `changeFolder`；`technicalDetails`；评分；标签 chip；备注；自动保存 `saving/saved/saveFailed/unsaved/retrySave`；未选中时显示文件夹/视图属性 | `AssetLibraryMetadataEditor.tsx` 已有自动保存属性面板与主色板复制；服务端保存/扫描图片时提取最多 5 个主色并写入 `assets.colors_json`，历史素材列表按需回填；详情含来源网址、文件修改时间和文件夹路径 | 主色提取不覆盖 WebP；缺官方独立 `GET /asset-catalog/assets/{id}/analysis`、重试分析与完整技术详情；未选中时文件夹/视图属性模式仍缺 | M | 🟡 |
| assets | 用途/使用状态 | `uses`、`removedUse`、`noUses`、`projectUse`、`useKinds.*`（project-reference / generation-input / generation-output / document-binding / generation-list / selected-resource） | `/references` 现在每条用途带 `id`、`kind`、`label`、`removed`：选入资源记 `selected-resource`、文档内嵌图记 `document-binding`，标题按官方 `label → resourceTitle → 文档标题 → 项目名` 取值，行内显示 `标题 · 已选资源`，被项目移除的选用行（`deleted_at` 非空，仓储改用 Unscoped 查回来）排在存活用途之后并追加 `· 已移除的用途`；活着的文档用途渲染成 `Link` 跳 `/projects?projectId=…&documentId=…`，空态文案 `尚未用于项目`，标题是 `用途（N）`；左侧「使用状态」筛选（已选用/候选/用作参考/未使用）保留 | 只产出 selected-resource 与 document-binding 两种 kind，生成参考/生成结果/生成历史三类还没有数据源；用途行只能跳到文档，不能定位到具体章节/资源卡片，也没有「恢复已移除的用途」动作 | S | 🟡 |
| assets | 重新关联/修复 | `relink`、`relinkHint`、`relinkConflict`、`repair`、`missing`；`POST /assets/{id}/relink {targetAssetId,targetRevision}` | 无 | 缺失文件的重新关联流程 | M | ❌ |
| assets | 预览 | 官方预览器是整屏弹窗：标题 + 图片专用缩放开关（`zoomPreview` 原始尺寸 / `fitPreview` 适应窗口）、左右「上一个素材/下一个素材」、方向键切换、空格关闭、失败文案 `previewFailed`、以及「打开本地目录」 | 详情面板内提供图片/视频/音频/文本预览，补上「上一个素材」「下一个素材」（禁用态跟随列表边界）与图片「原始尺寸/适应窗口」切换（换素材自动复位），图片加载失败显示「无法预览此素材」，另有下载/重命名/收藏/复制路径/在文件夹中显示 | 仍是右侧详情面板而非独立整屏弹窗；面板内没有方向键切换与空格关闭；音频/视频失败没有专门文案 | S | 🟡 |
| assets | 来源分组 | `sourceOptions` upload/browser/generation/other/unknown | 有（"浏览器采集（待接入）"） | 内嵌浏览器导入维持 🅿 | S | 🅿 |
| assets | 范围侧栏 | `assetSidebar.searchProjects:'搜索项目'`、`noMatchingProjects:'没有匹配的项目'`、`enterProject:'进入项目'`、`noProjectAssets:'暂无项目素材'` | `AssetLibraryScopes.tsx` 有桌面项目列表与移动端下拉，新增项目搜索框（按名称过滤、无结果时显示「没有匹配的项目」），两处列表都跟随过滤 | 顶栏「进入项目」入口未单独提供；`loadFailed` 文案仍是自定义的「项目范围加载失败」 | S | 🟡 |

**已对齐**：全局/项目范围切换、文件夹增删改移基础功能、收藏、评分、按类型/资源/来源/使用状态筛选、缩略图大小、在文件夹中显示、复制路径、媒体 content/poster 读取。

**官方有、我们尚未补齐的素材库接口**（官方前缀 `/api/v1/asset-catalog{path}?projectId=`；列表与单条 GET/PATCH/DELETE/restore/copy-to-project 已补）：

- `POST /asset-catalog/assets/{id}/relink`
- `GET /asset-catalog/assets/{id}/analysis`（主色板/媒体信息）
- `GET /asset-catalog/entries`、`/facets`、`/layout`
- `GET/POST /asset-catalog/folders`、`PATCH /asset-catalog/folders/{id}`（带 revision）
- `POST /asset-catalog/imports`（multipart，policy=keep-both，folderId）
- `POST /asset-catalog/refresh`、`DELETE /asset-catalog/scans/{id}`、`GET /asset-catalog/events`（SSE）

`AssetModel` 已有软删除与 palette 字段；revision 当前由 `updated_at` 提供，后续需要校验这与官方完整技术详情/分析接口的粒度一致。`AssetLibraryFolderModel` 仍缺 revision 和 role 绑定。`/api/v1/media-assets/{id}/content` 和 `/poster` 官方仍在用，我们已有。

---

<a id="documents"></a>
## documents：文档工作区

官方证据：`WritingWorkspace-D5-aetNc.js`（工作区壳）、`tiptap-*.js`（编辑器扩展）、`i18n-C-qwNjMx.js` 的 `documentWorkspace` / `comments` / `history` / `section` / `search` / `tracks` 命名空间。我们的实现在 `apps/workspace/src/domains/documents`（40 个源文件）。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| documents | 工作区视图与工具栏分组 | `views:`文档工作区视图、`content`正文、`timeline`时间轴；`openComments/closeComments`、`openResources/closeResources`、`collaborationTools`/`projectTools`/`historyTools` | `WritingWorkspace.tsx:70/81` 正文/时间轴 tab；`:113` CommentsGutter；`:118` EpisodeTimelineView；`DocumentHeaderActions.tsx:44-70` 变更记录/批注/资源栏开关 | 无（结构对齐） | - | ✅ |
| documents | 文档类型与新建入口 | `categories`：screenplay 剧本 / character 角色 / scene 场景 / prop 道具 / storyboard 分镜 / reference 资料 + overview；新建文档对话框含各类型说明与"其他方式""资料上传"分支 | `lib/categories.ts` 6 类齐（含 overview 过滤）；入口在项目侧栏 | 对话框本体文案与"其他方式/资料上传"分支需运行验证；侧栏入口与官方"新建文档"弹窗形态不一致 | S | 🟡 |
| documents | 章节历史 | `section.*`：区块历史、恢复当前区块到{{version}}、仅此区块（其他区块保持不变）、恢复会写入新的整篇历史、这个区块还没有历史版本 | `DocumentHistoryPanel` 只有整篇历史，无区块维度 | 加章节历史面板、区块级比较与恢复入口 | M | ❌ |
| documents | 整篇历史抽屉 | `history.*`：整篇文档/选择历史版本/恢复生成新版本/元数据变更提示/当前版本·时间/版本计数/`dirty`（等待保存完成）/`conflictDescription` | `DocumentHistoryPanel.tsx:282` 选择历史版本 combobox；`DocumentHistorySnapshot` 当前版本/历史版本 hash；恢复确认文案已有 | 缺 `historyRail`（当前 / 查看更早的 {{count}} 个版本）分组、元数据变更提示、保存中禁用文案 | S | 🟡 |
| documents | 差异视图 | `diff.*`：并列/统一布局、上一个/下一个变更、变更 {{position}} / {{count}}、阅读视图、源文件、展开 {{count}} 未变更行、无变化 | `DocumentHistoryDiff.tsx` 支持 parallel + reading | 缺布局切换按钮组、变更导航与计数、展开未变更行 | S | 🟡 |
| documents | 批注 | 结构：`WritingWorkspace-D5-aetNc.js` 的 `comments.*`；正文/悬空与交给 Agent 同行，正文批注 `overflow-hidden` 按锚点布局；可见：用户提供 0.1.17 截图 | `CommentsGutter` 顶部分类/提交、宽批注区与正文同底色、卡片随锚点滚动，批注区滚轮驱动正文；按完整可见文本匹配跨格式/跨段引用，真正删除的引用保留悬空；`WritingEditor` 在编辑器句柄更新时重新注册，点击批注选中全文引用；本地浏览器：现有 6 条显示正文 4/悬空 2，滚动 180px 两侧同移，点击选区及打开 Drami 保留 documentId 已验证；截图 `.cache/parity/drami-dock-review/comments-layout-fixed.png`、`comments-selection-fixed.png`；相关 35 测试及 lint/format/build 通过 | 官方拖动调整栏宽、密集批注折叠仍未实现；未重新运行官方实例验证 | S | 🟡 |
| documents | 正文内查找 | 文档搜索：`搜索正文`、上一个/下一个匹配、第 {{position}} 个匹配共 {{total}} 个、没有匹配结果、Escape 关闭 | 无 | 缺正文内查找栏与快捷键 | S | ❌ |
| documents | 全局文档搜索 | `search.*`：搜索{{scope}}文档、所有项目/当前项目、最近文档/最近更新、标题匹配/正文匹配、找到 {{count}} 个匹配、部分项目文档加载失败 | 无（⌘K 只搜项目） | 缺文档搜索对话框 + 后端按标题/正文检索 | M | ❌ |
| documents | 资源预览栏 | `resourcePreview`：批量操作、`「{{title}}」还没有可生成的资源`、打开项目后预览文档生成的资源、调整资源预览宽度 | 分镜栏保留；角色/场景/道具新增图片结果栏，保持现有项目 UI，直接在正文格式工具栏追加全选/批量生成（无需先开资源栏），预览支持候选/主图/重生成与段落关联线，见 [资源模型](DOCUMENT-RESOURCE-MODEL.md#2026-10-21文档-h2-批量图片-p0-与原型接线) | 仍缺拖拽调宽；真实供应商出图未实测 | S | 🟡 |
| documents | 分镜同步轨道 | `tracks`：画面/旁白/字幕/音乐/素材 + 各自空态；`groupCount:{{count}} 个组 · {{duration}}`；折叠/展开分镜同步面板 | `StoryboardTimelinePanel.tsx:41-62` 5 轨齐全，空态文案与官方一致 | 音乐轨道标签写"背景音乐"，官方为"音乐"；缺分组计数与折叠按钮 | S | 🟡 |
| documents | 区块生成入口 | `章节音频`/`章节视频`；audio/video 生成弹窗的 `source`：文章语音 / 文章视频 / 文章生成 / 文章文本 | `DocumentSectionGenerator.tsx` + `GenerationModalShell.tsx`；按用户要求，H2 图片菜单仅角色／场景／道具显示，剧本／分镜／资料隐藏，见 [类别接线](DOCUMENT-RESOURCE-MODEL.md#2026-10-21h2-图片菜单按文档类别开放) | 核对四种 source 文案与弹窗标题 | S | 🟡 |
| documents | 目录模式操作 | `directory.actions`：变更类型/新建子文件夹/重命名/删除/在文件管理器中展示；删除文件夹时子项上移；删除含 {{count}} 篇子文档需二次确认 | `lib/folder-actions.ts`、`lib/categories.ts`、侧栏目录模式 | 缺"变更类型"、删除文件夹"子项上移至上一级"提示文案 | S | 🟡 |
| documents | @提及与章节生成 | `document-mention` / `mention-resolver` / `mention-section-*` chunk | `lib/mention-suggestion.ts`、`lib/mention-resolver.ts`、`MentionSectionCreateDialog`、`MentionSectionTargetDialog` 全部已有 | 无 | - | ✅ |
| documents | 保存队列与冲突 | `window.saveConflict`、`window.saveFailed` | `DocumentStateSync`、`DocumentConflictNotice`、`stores/document-save-queue.ts`；冲突/恢复提示已移入正文顶部正常布局，不再与底部 Drami 重叠，浏览器 2040/960 宽核对；恢复读取显示实际 HTTP 错误与加载状态，超时保留原稿并允许重试；补齐恢复生命周期：安全载入后标记来源快照已处理；正文、元数据和既有评论已被保存的旧稿自动归档；可手动保留当前正文并归档旧稿，原副本保留，新修改仍提示；恢复/保存/仓储 60 条测试及 lint/format/build 通过；浏览器两窗口和再次刷新均无旧稿提示，证据 `.cache/parity/drami-dock-review/recovery-lifecycle-fixed.png` | 无 | - | ✅ |

**已对齐**：正文/时间轴双视图、评论栏与资源栏开关、整篇历史与并排差异、@提及解析、章节生成引用、保存队列与冲突提示、批注正文/悬空分类、文档 6 类型。

---

<a id="episode"></a>
## episode：剧集与剪辑

官方证据：`episode-D7cmY_MY.js`、`GenerationHistory-*.js`、`JianyingDraftPanel-DXNEnHGV.js`、`srt-parser-yw0KTlPU.js`，以及 `i18n-C-qwNjMx.js` 的 `workbench` / `export` / `previewError` / `frameCapture` / `tracks` 命名空间。我们的实现在 `apps/workspace/src/domains/episode`（50 个源文件）。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| episode | 剪辑工作台布局 | `title:剪辑工作台`、`close:关闭剪辑工作台`；素材区 / 预览 / 时间轴 / 检查器四区 | `EpisodeNLEWorkbench.tsx`：`剪辑素材区`、`剪辑预览`、`剪辑时间轴`、`片段检查器`、`片段参数` aria 齐全 | 无 | - | ✅ |
| episode | 撤销/重做 | `undoTimeline` / `redoTimeline` | `EpisodeNLEWorkbench.tsx:191/207` 撤销/重做 | 无 | - | ✅ |
| episode | 分割片段 | `splitClip:分割片段` | 无 | 按播放头分割片段的工具栏按钮与逻辑 | M | ❌ |
| episode | 吸附 | `snap:吸附`（开关） | 无 | 吸附开关 + 对齐到播放头/相邻片段 | S | ❌ |
| episode | 逐帧 | `nextFrame:下一帧` / `previousFrame:上一帧` | 无 | 逐帧按钮与快捷键 | S | ❌ |
| episode | 素材视图/筛选 | `viewAssets:素材视图`、`filterAssets:筛选素材` | 有素材区 + `搜索剪辑素材` + `素材分类` | 官方是"视图 + 筛选"两层，我们是单层分类；需运行核对 | S | 🟡 |
| episode | 生成剪辑方案 | `generatePlan:生成剪辑方案`；`previewProposal:预览{{label}}`、`apply:应用{{label}}`、`applyAll:全部应用`、`undoApply:取消应用{{label}}` | 无 | 方案生成（后端）+ 预览/应用/撤销（前端） | L | ❌ |
| episode | Drami 剪辑指令 | `command:Drami 剪辑指令`、`name:Drami 剪辑助手`、`readStoryboards:已读取 {{count}} 个分镜`、`defaultPrompt` | `EpisodeNLEWorkbench.tsx:424` 占位"Drami 剪辑助手【待开发】" | 接 agent 会话，输出剪辑指令并落到方案 | L | 🚧 |
| episode | 导出（视频 + 剪映） | `exportAll:导出全部分镜`、`exportAllTitle`、`exportJianying:导出剪映草稿`、`savedCount:已保存 {{count}} 个视频`、`skippedCount:跳过 {{count}} 个未生成分镜`、`partial`、`failedCount` | `EpisodeTimelineView.tsx:452` 剪映导出入口 + `EpisodeNLEExportDialog`（导出剪映草稿、已导出 N 个分镜） | 缺"导出全部分镜视频"（批量保存/下载）与跳过统计 | M | 🟡 |
| episode | 剪映导出前置校验 | `jianyingFolderMissing`（→设置里选草稿文件夹）、`jianyingNoClips`、`noVideos`、`exists`（同名草稿已存在）、`unsupported`（非本地素材无法写入） | `EpisodeNLEExportDialog.tsx:70` 只有"导出失败，请重试" | 补 5 类前置校验与精确文案 | S | 🟡 |
| episode | 预览失败态 | `previewError.title:预览播放失败`、`description`、`notReady:预览播放器尚未准备好` | 无 | 预览器错误态与重试 | S | ❌ |
| episode | 字幕 | `tracks.caption:字幕`、`captionEmpty:未填写对白字幕`；SRT 解析在 `srt-parser-*.js` | `EpisodeNLECaptionInspector.tsx` 有片段字幕编辑 | 缺 SRT 导入/导出（解析器已在官方包里，需自实现或引依赖） | M | 🟡 |
| episode | 截帧 | `frameCapture`：截取视频画面、保存首帧/尾帧、快捷截取（不定位直接入库）、拖动时间轴选帧、截帧时间输入 | 无 | 截帧对话框（写入素材库） | M | ❌ |
| episode | 保存草稿 | `saveDraft:保存草稿`、`save.*`（保存失败/文件已保存/视频素材保存失败） | NLE 编辑随项目状态持久化，无显式"保存草稿"入口 | 显式保存入口与失败提示需运行验证 | S | 🟡 |
| episode | 分镜同步面板 | `分镜同步` 5 轨 + `groupCount` + 折叠/展开 | `StoryboardTimelinePanel` 已有 | 同 documents 分镜同步行 | - | ✅ |

**已对齐**：NLE 三栏工作台、撤销/重做、素材区搜索与分类、片段检查器、音频目标轨道、画幅切换、剪映草稿导出主链路、分镜同步轨道、片段条播放/定位/生成。

**官方有、我们没有的接口**：剪映导出走本地草稿目录（`JianyingDraftPanel`，我们已有设置项）；方案生成与截帧若走后端，需要 `POST /episodes/:id/clip-plans` 与 `POST /generation/frames` 之类的新接口（官方 chunk 里未出现固定路径，属推断，实施前需用官方实例验证）。

---

<a id="generation"></a>
## generation：生成与生成历史

官方证据：`GenerationHistory-BX0kGHxc.js`、`MediaGenerationDialog-C_wPklEs.js`、`GenerationSettingsForm-D81TIX9P.js`、`useGenerationWorkspace-*.js`，以及 `i18n-C-qwNjMx.js` 的 `history` / `generation.sidebar` / `studio` / `materialDialog` / `dialogs` / `moreActions` / `documentResources` / `frameCapture` 命名空间。

官方接口（从上述 chunk 提取）：`/generation/{batches,estimate,models,notifications,notifications/events,notifications/read,provider-prompt-preview,selected-assets,selected-assets/:id,sessions,tasks,tasks/:id,voice-preview}`、`/media-assets/import`、`/messages/optimize-and-generate`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| generation | `/history/*` 整页 | `GenerationHistoryHome/Image/Video/Text/Audio` 各为一个路由；左侧记录列表按类型分组，右侧详情 | 5 条路由已建；kind 页复用 `GenerationWorkspace`（`initialKind` + `lockKind` + `requireConversation` + `uploadIdPrefix=history-<kind>-generation`）；项目变体走 `projectGenerationConversation()` 合成会话（`projectId` + `mediaAssetProjectId`） | 抽屉还没降级成快捷入口；项目变体的会话标题用「项目 · 图片」而不是真实项目名；`presentation:"history"` 布局未单独实现 | M | 🟡 |
| generation | 生成会话侧栏 | `generation.sidebar`：groups 音频/图片/文本/视频生成、`newConversation`、新建会话对话框（生成类型 + 会话名称 + `{{kind}}探索`）、删除会话（"{{count}} 条记录一并删除"）、历史会话、当前 | 后端 `/generation/sessions` 全有（GET/POST/DELETE/preferences）；前端 `Studio.tsx` 用 `?conversation=` 定位，侧栏走 `studio-conversations` 屏 | 缺新建会话对话框（类型 + 名称）与分组标题文案；删除确认文案需对齐 | M | 🟡 |
| generation | 历史列表与状态 | `history.emptyKindTitle:暂无{{kind}}生成记录`、`emptyDescription`、`item.cancelled`、`item.failed`、`generating`、`timing.*`（已用/生成 {{time}}/导入 {{time}}）、`units`（张/段/个） | `MediaGenerationHistory.tsx`（44KB）含派生、用此提示词、复制提示词、选入 | 缺"已取消"状态、timing/units 文案、"素材导入"来源标签 | S | 🟡 |
| generation | 历史条目删除语义 | `item.delete{Title,Description}`（按 kind：删除这张图片？）、`deleteRecordTitle`、`deleteImported*`（仅从生成列表移除，素材库源文件保留）、`deleteMixed*`、`deleteAfterFinish` | 有删除，统一按记录删除 | 缺"素材导入项只移除列表项"的区分与混合确认文案 | M | 🟡 |
| generation | 历史操作菜单 | `history.actions`：取消生成、截取画面、复制/使用提示词、删除、派生、下载、编辑、预览、从素材库中选择 | 已有派生/提示词/下载/预览；视频普通生成列表补齐素材库卡片，空列表及已有结果时均可导入，沿用真实素材上传/加入历史/选用契约 | 缺视频结果截帧；图片入口的素材库卡片尚未接入 | M | 🟡 |
| generation | 选入/取消选入 | `selectImage/selectVideo/selectAudio/selectResult` + `cancel*` | `GenerationImagePreviewSlider.tsx:55` 选入/取消选入 | 无 | - | ✅ |
| generation | 生成通知 | `/generation/notifications`(GET)、`/read`、`/events`；`title:生成通知`、`{{count}} 条未读`、`全部已读`、`empty:生成完成后会显示在这里` | `GenerationNotificationSync` + `GenerationNotificationButton`；server 侧 `routes.go:461-486` 已有三组通知路由 | 缺未读数徽标与"全部已读"，SSE 断点需核对 | S | 🟡 |
| generation | 生成弹窗入口与标题 | `MediaGenerationDialog-C_wPklEs.js`：视频普通生成显示素材库卡片、视频工作台抽屉；父层 rightPane 在普通/工作流模式下共用 | 时间线及 section 视频入口已接素材库卡片和视频工作台；时间线右侧列出所有视频分镜，切换同步标题/提示词/历史/选用归属，工作流共用此栏；两分镜实际导入/选用/刷新持久化通过 | 通用 section 入口仍只显示当前资源，缺同文档完整资源切换；底部提示词工具栏布局仍需对齐；图片/音频入口待补 | M | 🟡 |
| generation | 素材库选择对话框 | `materialDialog`：按 kind 上传/搜索/空态、selectedCount；普通生成确认为“加入生成列表”，工作流节点确认为选用素材 | 视频普通生成由列表卡片打开，确认加入列表后再选入分镜；工作流节点复用素材库选择；实测本地视频导入和选入持久化 | 缺官方素材库范围选择/排序筛选及镜头设计入口；其他 kind 文案需核对 | M | 🟡 |
| generation | 生成参数控件 | `dialogs`：`count`生成数量、`primary/secondary`（其他设置）、`reference`（使用参考素材/参考图）、`voice`音色（全部/收藏 + 年龄/性别/语言/音色风格） | `BatchGenerationSettingsDialog`、`ReferenceSelectionDialog`、`MediaGenerationDialogs.tsx:233-660` 音色选择（收藏持久化 `generation.minimax.voiceFavorites`） | 无 | - | ✅ |
| generation | 提示词操作 | `moreActions`：`copyPrompt`、`documentation`模型文档、`importPrompt`（覆盖并导入/替换当前编辑器提示词/禁用/无提示词/已一致/标题） | `PromptEditor` + `PromptOptimizeControl` | 缺"导入提示词（覆盖确认）"与"模型文档"链接 | S | 🟡 |
| generation | 生成设置表单 | `GenerationSettingsForm` + 模型/版本/供应商、`modelPicker`：ComfyUI 实例 / ComfyUI 工作流 / HyperFrames 模板 | `GenerationSettingsForm.tsx`(28KB) + `useGenerationSettingsForm.ts`(30KB) + `GenerationModelRoutePicker` | 缺 comfyInstance / comfyWorkflow / hyperFramesTemplate 三类选择器 | M | 🟡 |
| generation | 生成预设 | `modelPreset:生成预设`、`unavailableModel`、`chooseModel:选择预设模型`、`clearPreset`、`presetNotConfigured`、`optionalPreset`、`catalogError` | 无（`apps/workspace/src` 搜不到"生成预设"） | 加预设选择器与不可用提示 | M | ❌ |
| generation | 文档资源批量生成 | `documentResources`：`batchGenerate:批量生成`、全选/清空、按类型空态、卡片主图与预览 nth、状态 pending/failed/completed | 已接 H2 图片 P0：正文勾选、记忆设置直接提交、分页版本、主图、部分失败与超时保护，见 [资源模型](DOCUMENT-RESOURCE-MODEL.md#2026-10-21文档-h2-批量图片-p0-与原型接线) | H3、持久 run、定稿锁及 episode/视频自动化未接；真实供应商待验 | L | 🟡 |
| generation | 截帧 | `frameCapture`（同 episode） | 无 | 与 episode 共用同一个截帧组件 | M | ❌ |
| generation | 生成预估 | `POST /generation/estimate` | 无（`routes.go` 无 estimate） | 后端加接口；积分预估部分 🅿 | S | 🅿 |

**已对齐**：批量生成设置、参考素材选择、图片贴纸编辑、提示词优化、音色选择与试听（含收藏）、任务取消/重试、SSE 通知主链路、`/generation/selected-assets` 增删查、`/messages/optimize-and-generate`。

**官方有、我们 `routes.go` 缺的接口**：`POST /generation/estimate`、`POST /generation/provider-prompt-preview`。

---

<a id="agent"></a>
## agent：Drami

官方证据：`GlobalAgent-BS94XvQE.js`、`agent-Bi7lj6gm.js`（API 客户端）、`workspace-bootstrap-B2gIwLIX.js`（悬浮窗、起点卡片、侧边栏）、`AgentCoreMotionPanel-BDGfylKU.js`、`i18n-C-qwNjMx.js` 的 `quickStarts` / `runtimeConfig` / `sessions` / `agentSurface` / `agentSidebar` / `archivedAgent` / `agentCoreMotion`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| agent | `/agent` 全局页 | `GlobalAgent-*.js` 渲染 `<s globalScope readOnly={isArchived}/>`；`workbench-route` 有 `p=e=>e==="/agent"\|\|e==="/agent/archived"` | `pages/GlobalAgent.tsx` 以 `globalScope` 复用 AgentPanel，状态同步使用空 projectId | 全局页已接入；商业服务仍待接入 | M | ✅ |
| agent | `/agent/archived` 归档页 | 用 `?agentSessionId=`；无参数显示"选择归档会话 / 从左侧选择一条归档会话查看完整内容" | `pages/GlobalAgent.tsx` 只读 AgentPanel，AgentStateSync 读取 archived 列表 | 归档无参数空态文案仍可细化 | M | ✅ |
| agent | Drami 侧边栏（全局会话） | `agentSidebar`：返回项目/新建会话/已归档会话（带计数），标题写死 `Drami`，会话列表 `appearance:"status-dot"`、`projectId:null` | `GlobalAgentSidebarPanel` 提供全局会话列表、状态点、新建/归档入口 | 归档数量徽标与来源标签待补 | M | ✅ |
| agent | 会话管理菜单 | `sessions.*`：归档会话/恢复会话/永久删除/运行中无法归档/所有会话/还没有归档会话/飞书来源标签 | 服务端 lifecycle active/archived、archive/restore/delete API；侧栏提供逐会话操作 | 标题栏历史弹层仍是轻量菜单 | M | ✅ |
| agent | 全局空态与起点 | `quickStarts.globalTitle`：Drami 可以帮你做什么？；`globalDescription`：这里不读取任何项目内容；4 张卡：解答 Drama 使用问题 / 创建或修改技能包内容 / 创建 ComfyUI 工作流 / 创建 HyperFrames 模板 | `AgentQuickStarts` 使用官方标题、说明、四卡及完整提示词；仅空会话显示，点击填充 Composer | 结构与单测已核对，全局完整运行流程仍待验收 | M | 🟡 |
| agent | 项目空态与起点 | `projectTitle`：今天想创作什么？；`projectDescription`：选一个起点，我会把完整需求放进输入框；4 张卡：从灵感开始写剧本 / 把故事拆成分镜 / 为我构思一个好故事 / 看看 Agent 能帮我什么 | `AgentQuickStarts` 项目四卡及官方提示词；实际点击仅填充，收起再展开保留草稿；官方与本地运行截图 `.cache/parity/drami-dock-review/03-expanded.png`、`05-local-expanded.png`（运行/结构） | 模型执行仍取决于真实运行时配置 | S | ✅ |
| agent | 项目内悬浮 Agent 面板 | `section.global-agent-surface`，`absolute z-[45] bottom-4`，折叠 `h-12` 胶囊，展开 `--global-agent-width/height`（320×280 ~ 2400×1600）；拖动、四角与边缘 resize、键盘微调、拖放附件、`data-agent-surface-layer` | `ProjectAgentDock` 复用 `AgentPanel`，仅项目内容区底部居中，默认最小 256×48 自适应胶囊/展开 900×640；背景文档保留，新建与历史保留 documentId；会话恢复仅更新 agentSessionId，保留文档/素材/视图参数与路由 state/hash；交给 Agent 直接打开浮窗，不重写页面地址；新增 3 条路由回归测试先复现再通过，浏览器打开/发送按钮检查保留正文（消息请求拦截，无真实运行）；拖动、上边缘/左右/上角缩放、键盘调整、几何持久化、Escape/外部点击收起；按当前作用域运行会话计数（同一会话去重），3 秒刷新；悬浮/键盘聚焦在上方展示任务名与状态，使用 Portal 避免裁切；217 条相关测试及 lint/format/build 通过，浏览器以临时响应验证 2→1→0（未提交真实 Agent 任务）；官方及本地截图在 `.cache/parity/drami-dock-review/` | 附件拖放与 surface-layer 门户待对齐；键盘缩放测试通过，鼠标拖动最终验收受 CDP 超时限制 | L | 🟡 |
| agent | 运行中会话指示 | `agentSurface.runningCount:{{count}} 个执行中`、`#agent-running-sessions` 弹窗、`/agent/sessions/running` | 无 | 折叠胶囊与标题栏加入口 | S | ❌ |
| agent | Composer 运行时选项 | `runtimeConfig`：模型（提供商 + 模型）、推理强度（最低/低/中/高/极高/超高）、权限（请求批准/帮我批准 autoReview/完全访问）、速度 `serviceTier`（标准/快速/弹性/优先） | `AgentRuntimeConfigControls.tsx:110-133` 有模型、推理强度，权限叫"模式" | "模式"改名"权限"并对齐选项；新增"速度"下拉；补"默认提供方/默认速度/MiniMax 国内" | M | 🟡 |
| agent | Composer 提示与占位 | 项目：`@ 引用文档`、`/ 调起 Skill`、`Enter 发送`；全局：`/ 选择技能包内容`、`Enter 发送`，占位"向 Drami 提问，或让它创建和修改技能包内容" | 项目提示已加 `/ 调起 Skill`；全局为 `/ 选择技能包内容 · Enter 发送`，不注入项目批注；归档完全隐藏 Composer 和运行操作 | 快捷键 chip 和速度选项仍待对齐 | S | 🟡 |
| agent | 技能包 Slash 菜单 | `skillMenu.authoringTitle:技能包内容`，kind 有 工作流/提示词/Skill，source 有 自定义/包内，还有"已覆盖" | `AgentSkillSlashMenu.tsx` 只列 Skill | 全局模式下列出技能包 authoring 内容（flow/prompt/skill）并加来源与覆盖标签 | M | 🟡 |
| agent | 附件上传 | `POST …/sessions/:id/attachments`（multipart、`X-Upload-ID`、进度）、`…/attachments/:aid/import` | `AgentChat.tsx:236,478` 直接写项目资料，无项目时报错"请先进入项目" | 改会话级附件上传（带进度），全局会话也能用 | M | 🟡 |
| agent | A2UI 交互决策 | `POST …/sessions/:id/interactions/:iid/decision {runId,actionId,values}` | `lib/a2ui-actions.ts` 存在 | 核对调用的端点是否是 interactions | S | 🟡 |
| agent | Drami 吉祥物与动效 | `agent-core-mascot-face/eye`、`data-agent-core-motion-layer=pose/ambient`；姿态 idle/thinking/working/waiting/success/error，标题栏 size-6、折叠态 size-16、空态 | `domains/drami/`：声明式宠物包（art + 姿态 themes/motion）+ 帧引擎 `motion.ts` + 校验注册表；内置 Nomi/Kiki/Aura/Nene 四只，`DramiMascot` 按 `data-drami-pet/pose/motion` 输出 pose+ambient 两层，rAF 逐帧插值、reduced-motion 与页面隐藏停静止帧；姿态由 `useDramiPose()` 投影（运行=执行、待授权=等待、别处待确认=通知、闲置=静候，完成/异常 6s 后回落）；**本次新增第 7 姿态 `notify`（通知）**，四只内置宠物各补暖橙配色与短促摇摆，老宠物包缺该姿态由 `dramiPoseFallbacks` 回落 `waiting`（校验器放行、渲染器沿回落链取） | 官方只有六姿态，第 7 姿态为本次用户需求新增；完成/异常停留时长未逐帧比对 | L | 🟡 |
| agent | 跨项目待确认中心 | 官方无对应功能（官方确认只在当前会话内可见） | `GET /api/v1/agent/attention` 聚合三类待确认（agent 表单含 `form` 与领域自定义 kind / `permission_request` / `document_tool_approval`），只取 `pending` 且未过期、项目名回落 id、按 `createdAt` 升序、源失败返回 500 不静默丢；`sessionState`/`sessionEnded` 由后端按 `domain.AgentRunStatusIsTerminal` 判定，失效确认显示「需要重新发起」；入口不用侧边抽屉：聊天框顶部常驻汇总条，单条点一下直接落到该会话、多条展开为浮在聊天内容上方的图层（不挤压对话）由用户选先处理哪个；接管后顶部显示「正在处理哪个项目」并能一键按原路返回；草稿按 `(projectId, sessionId)` 隔离持久化，来回切换不丢字不串会话；点确认仍走该会话原生确认卡（不代提交）；`AgentAttentionNotificationSync` 对**别的项目**主动发系统通知（无权限退 toast 且带项目名）+ `DramiMascot` 角标（数字=待确认条数）+「通知」姿态；重启后落库的待确认实测能重新列出；设计见 [Drami 待确认中心](docs/dev/drami-attention-center.md) | 失效确认暂不能一键重开（需重新发起）；工具调用授权只在内存、重启即失；不代用户提交（服务端对参数/选项 fail-closed） | L | 🟡 |
| agent | 设置「Drami 动效」页 | `AgentCoreMotionPanel`：自动播放开关、上一个/下一个状态、状态序列、三档生产尺寸 | `domains/settings/components/DramiMotionPanel.tsx` 已实现（详见 settings 行「Drami 动效」）；`settings-navigation.ts` 不再列为待开发 | 无 | - | ✅ |
| agent | 设置「Agent 扩展/工具」 | `AgentExtensionsPanel` 内嵌 xterm + `AgentToolsPanel`（ffmpeg 等命令工具可用性、转写 installNote、`/settings/transcription`） | `settings-navigation.ts:51` 只有标题 | 实现工具列表与可用性检测；xterm 可复用 `timeline/XtermView.tsx` | M | ❌ |
| agent | 调试「System Prompts」 | `SystemPrompts-*.js` + 独立 bootstrap；路径 `/debug/system-prompts`，只允许 localhost/127.x；按 scope(global/project) 过滤，展示规则数/条件/channel/bytes/digest/content | 无 | 加调试页 + 后端报告接口 | M | ❌ |
| agent | 飞书来源会话 | `sessions.feishu:飞书` | 无 | 只加标签，🅿 | S | 🅿 |

**已对齐**：ACP 时间线、工具卡、计划（livePlan）、权限请求卡、stateSync 恢复文案、会话状态文案、selection 卡、文档工具审批、SSE events（带 after 断点续传）、cancel/status、模型二级菜单。10/21 修：输入框 `/` 技能菜单原来只认半角斜杠（U+002F），中文输入法在全角标点状态打出 `／`（U+FF0F）时菜单不弹，形式上就是「按了斜杠选不了」；`AgentComposer` 现两种斜杠都触发，并补了回归测试。

**超出官方的扩展：本地 DeepSeek Harness 后端**（官方只有 codex / opencode）。`internal/service/dshacp` + `cmd/dsh-acp` 把 DSH headless CLI 包成 ACP agent，设置页「模型接入 → Agent 后端」可直接切换（`POST /agent/backends/active`，选择持久化到 app 设置）。10/21 已在 8090 真实服务上跑通整条链路：切到 `dsh` → 建会话 → 发中文消息 → 中文原样回「测试通过吗」。模型菜单也已拉通：`GET …/agent/runtime-config` 返回 profile 里的 3 个模型，选中后经 `--patch`（provider+model）落到 DSH，实测切到 `deepseek-v4-flash` 正常出结果；文件引用同样可用，给绝对路径 DSH 会调工具读回内容。仍缺：无交互式权限确认、未 vendored 需本机安装、不支持换 provider。10/21 补上 MCP 桥接：`Initialize` 声明 `mcpCapabilities.http`，`session/new` 的 `mcpServers` 经 `mcp_patch.go` 翻成 `@deepseek-ai/dsh-mcp-client` 的 `insert` 覆盖层，工具以 `mcp__mediago_drama__*` 出现在模型工具表（最小 stdio server 已实测挂载成功）。方案、踩坑与缺口见 [DeepSeek Harness 作为 ACP agent 后端接入](../dev/dsh-agent-backend.md)。

**官方有、我们没有的接口**（`routes.go` 的 agent 路由只挂在 `projectRoutes` 下）：

- 全局作用域（不带 `/projects/:id` 前缀）整套：`POST /agent/sessions`、`GET /agent/sessions[?lifecycle=archived]`、`GET /agent/runtime-config`、`GET /agent/chat`、`GET /agent/sessions/:sid/chat|status|events`、`POST /agent/sessions/:sid/messages|cancel`、`POST /agent/sessions/:sid/permission-requests/:rid/decision`、`/agent/selections/:id[/decision]`
- `GET /agent/sessions/running`
- `POST /agent/sessions/:sid/archive`、`/restore`、`DELETE /agent/sessions/:sid`
- `POST [/projects/:id]/agent/sessions/:sid/attachments`（multipart）与 `…/attachments/:aid/import`
- `POST [/projects/:id]/agent/sessions/:sid/interactions/:iid/decision`
- `POST /agent/sessions` 的 body 支持 `{newSession}`
- `runtime-config` 返回值要带 `serviceTier` 和 permission 的 `autoReview/fullAccess`
- `GET /debug/system-prompts`（带 scope 参数）

---

<a id="settings"></a>
## settings：设置

官方侧栏结构取自 `workspace-bootstrap-B2gIwLIX.js` 的 `X_` 函数，文案取自 `i18n-C-qwNjMx.js` 的 `settingsSidebar` 和 `Xt`。四组顺序：

- **工作区**：账户（`account.settings@1` 门控）/ 用量分析（`account.usage@1` 门控）/ 基础设置 / 浏览器设置 / 存储管理 / 快捷键 / 应用更新
- **生成服务**：本地 ComfyUI(`local-models`) / 云端 ComfyUI(`cloud-comfyui`) / MG 动画(`mg-animation`) / 安装设置(`runtime-source-settings`)
- **生成配置**：模型接入(`api-keys`) / Agent 扩展(`agent-extensions`) / 飞书 Agent(`feishu`) / 技能包(`prompt-packs`) / Drami 动效(`agent-core-motion`)
- **调试**：只在打开调试模式时出现，里面只有"调试页面"(`debug`)

Tab 从 URL `?tab=` 读取并经 `Hf` 归一化：`runtime` → `local-models`，`codex-access` / `codex-relay` → `api-keys`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| settings | 侧栏分组、顺序、tab 值 | `X_`；value 用 `api-keys`/`agent-extensions`/`local-models`/`cloud-comfyui`/`runtime-source-settings`/`account-usage`/`feishu`/`agent-core-motion` | `lib/settings-navigation.ts` 的 `officialSettingsGroups`；`ProjectNavigatorPanels.tsx` 的 `settingsNavGroups()` | 四组顺序已对齐，但 value 不同（我们是 `model-access`/`extensions`/`comfyui-local`/`comfyui-cloud`/`installation`/`billing`/`feishu-agent`/`drami-motion`）；"生成配置"多挂了 Codex 技能和智能体指令；缺"调试"组；`normalizeSettingsTab` 缺 `Hf` 映射 | S | 🟡 |
| settings | 账户/用量门控 | `ma('account.settings@1')`、`ma('account.usage@1')` | 两项常驻 | 改成按 capability 显示，商业部分 🅿 | S | 🟡 |
| settings | 基础设置 | `AppearancePanel`：外观（浅色/深色/跟随系统）、语言（zh-CN/en + "跟随系统语言，当前为 {{language}}"）、工作区目录、使用偏好（匿名使用数据、调试模式开关）；`/settings/ui-preferences` | `BasicSettingsPanel.tsx`：语言只有简体中文【待开发】，匿名统计与调试模式都是占位 | 接 ui-preferences 读写；调试开关驱动侧栏"调试"组；英文语言包（i18n 是 L） | M | 🟡 |
| settings | 浏览器设置 | `BrowserSettingsPanel`：默认搜索引擎（百度/Google）、自定义搜索引擎增删改（最多 20 个，模板 `%s`）、弹窗表单 | `PendingSettingsPanel` 占位 | 整页缺失，后端缺偏好存储 | M | ❌ |
| settings | 存储管理 | `StorageSettings`：当前工作区、预览缓存总预算、按分类预览清理、候选清理量、保留、legacyNotice；`GET /settings/storage`、`POST /settings/storage/preview`、`POST /settings/storage/cleanup` | `StoragePanel.tsx` 调 `/storage/statistics` 和 `/storage/poster-cache/*` | 改成官方分类预览/清理协议（previewId）并重写文案 | M | 🟡 |
| settings | 应用更新 | `UpdatesPanel`：软件版本 + 运行时版本两行、更新策略、更新通道（"由安装包决定"）、校验中、回滚（"已恢复上一运行时版本"） | `UpdatesPanel.tsx` 只有桌面端（GitHub Releases） | 补运行时版本行、通道/策略行、校验和回滚状态 | M | 🟡 |
| settings | 快捷键 | 23 条文案 | `ShortcutKeysPanel.tsx`（另收画布四组，键位由 `lib/workflow-canvas-shortcuts.ts` 派生，与画布内「画布操作」面板同源） | 无 | - | ✅ |
| settings | 模型接入 | `APIKeysPanel`：Codex 接入（ChatGPT 订阅 + 中转渠道列表，新增/编辑/测试/删除/清 Key、切换全局账号）、会员 CLI 接入、官方 API 与聚合平台；连接卡状态（已配置/部分已配置/等待授权/由应用管理/待接入）；`/settings/generation/providers`、`/settings/codex-relay/channel`、`/settings/codex-relay/profiles/:id/api-key` | `model-access/ModelAccessPanel.tsx` 分四块（Codex、会员 CLI、官方 API、聚合平台）+ `CodexRelayPanel.tsx`；provider 缺失时补齐 0.1.17 展示目录，动作仍调用真实接口 | 【结构】复用 vendor/tool.json，可替换入口；登录/生成共用解析，聚合接口返回真实 CLI 路径/包版本；【可见/运行】高级设置、只读路径、小云雀 XYQ_ACCESS_KEY 折叠配置及桌面三列/390px 单列已查；LibTV 1.0.2 真实授权、凭据保存、账号/当前账户查询与重启保留通过（生成未测）；Dreamina 1.4.20 真实退出、重新授权与重启复用通过；10/18 再查 user_credit 已返回有效账号及额度，但未返回会员等级，保持 partial，生成权限未验证；修复前端 10s/后端 30s 轮询超时错位（单次 checklogin + 专用请求时限）、过期/等待/拒绝授权状态、授权成功后账号查询失败不得回退为登录失败；真实过期码已从 HTTP500 改为 expired，浏览器重新登录复用成功且显示登录已完成；长授权链接限制卡片宽度；Pippit 下载网络失败未安装；新增自定义供应商接入（版本化 JSON、密钥隔离、三种文本协议、Images 生成/编辑、Videos 异步生成、动态模型目录与 OpenCode 映射）；10/19 自定义供应商补「Videos 异步生成」协议：提交→轮询→可选鉴权下载，参考素材走 image_urls，模型只声明自身时长/比例/分辨率，未对真实中转实测（见 [自定义供应商视频协议](custom-provider-video-protocol.md)）；10/20 追加：音频复用同一异步通道（`asyncmedia.go`，路径必填、不收参考素材），新增 ComfyUI 工作流协议（占位符替换 + `/upload/image`→`/prompt`→`/history`→`/view`，无需密钥，见 [自定义供应商 ComfyUI 工作流](custom-provider-comfyui-workflow.md)）；10/20 本机 ComfyUI 0.39.0 实测通过：文生视频 1m15s 出 608×352 h264/aac 成片、首帧图生视频经 `/upload/image` 同样成功，顺带修掉 BOM 导致的工作流解析失败；同日后半程补齐 ComfyUI 能力声明化（`frameGrid` 秒数转帧数、`pixels` 分辨率比例转像素、未填的参考图槽位连节点一起裁掉，一个模型即可跑文生/首帧/首尾帧），界面时长与分辨率下拉改为读模型声明，实测 5 秒 9:16 产出 352×608、124 帧；OpenAI 形状的视频/音频中转仍无真实上游端到端实测；新增接入本地 Codex（只读来源、导入中转/官方凭据到独立目录）；修复 Windows .cmd 入口未注入 Codex 环境和 app-server 参数兼容；【运行】当前页面实际切换 GPT-5.6-Sol / GPT-6.1-Sol 并对话成功，后者验证 medium/read-only；【可见】附件/权限/模型/推理工具栏及 390px 无横溢出已查。DeepSeek 先前验证通过，ChatGPT 官方授权仍按要求后测。新增取消登录竞态、后台 SSE 连接释放；【运行】确认 Windows Low 完整性后端/CLI 阻止用户目录及 HKCU 凭据写入，scripts/dev/start-local-server.ps1 将运行文件安装到用户应用目录后真实退出/保存成功；【结构】低完整性预检、LibTV 异步失败状态/停止轮询、旧回调隔离及凭据标记竞态修复；前后端专项测试通过（本轮 17 项前端、完整 settings 测试二进制和 handlers 测试）；lint/format/build/vet 通过；全量 task check 被其他 Go 文件格式阻塞，task test/race 缺 CGO；Codex 偶发诊断日志数据库写入警告，未阻断两次对话；10/18 自定义供应商【运行】灵动 API 经 14188→18087 的 discover-models 返回 HTTP200、27 个模型（仅发现，生成未测）；已更新本地前后端及代理配置，删除 local-contract 模拟供应商；修复 workflow 编译接线并保留路由，handler/settings/workflow 专项与 Swagger 路由覆盖检查通过；完整质量门禁仍以此前未通过项为准；自定义模型保存修复【结构】取消默认空模型、区分候选列表与已添加模型、提交前定位无效 ID 并保留输入；【可见】浏览器确认新建为空列表且禁用保存；8 项专项测试及局部类型检查通过（含中文 ID、候选添加、未添加拦截、未完成手动行保留），全量 format/build 仍受 workflow 既有错误阻塞；【可见】MediaGo 支持模型标签移入卡片，桌面三卡等高、按钮底部对齐，390px 卡片无横溢出；相关 40 项测试与局部类型检查通过，lint 无错误，全量 format/build 仍受既有 workflow 文件阻塞；10/18 Codex 修复复测【结构】开发/桌面运行包自动发现、隔离桌面环境覆盖、当前中转模型进入运行配置及驻留进程指纹；全局会话旧外键迁移为条件项目约束并保留数据、前端全局 SSE/轮询/历史刷新按会话隔离；【运行】14188→18087 使用保存中转的 gpt-6-astra，浏览器全局回复 ASTRA LIVE VERIFIED、项目内回复 PROJECT CODEX VERIFIED，服务重启后两份历史恢复；gpt-6.1-sol 实测上游 404（当前分组不支持），已将本地中转默认模型改为实测可用项；正式 bin/mediago-server.exe 已更新，8080 自动发现运行包成功但其独立 dev-workspace 尚未登录；【可见】全局 Drami 390px 侧栏改为会话抽屉、模型/推理控件正常显示；相关前端 104 项及 Go repository/chat/events/settings/acp/handlers/app/main 测试、lint/format/build/vet 通过；task check 仍受既有其他 Go 文件格式阻塞，task test/race 缺 CGO，ChatGPT 官方授权仍待后测 | M | 🟡 |
| settings | Agent 扩展 Tab 容器 | `AgentExtensionsPanel` 下三 Tab：技能(`CodexSkillsPanel`) / MCP(`CodexMCPPanel`) / 工具(`AgentToolsPanel`)，URL `section=skills\|mcp\|tools` | `CodexSkillsPanel.tsx` 是独立侧栏项；`extensions` 是占位 | 新建 Tab 容器，把 CodexSkills 挪进来 | S | 🟡 |
| settings | ↳ MCP | 分"MediaGo 管理"与"外部配置"（全局/项目），可安装/更新/卸载、看进度与文档；`/settings/codex-mcp` | 无 | 前后端都要新建 | L | ❌ |
| settings | ↳ 工具 | "音视频转录"模型可下载/切换/删除/修复（带进度）；"Agent 命令工具"列表（随应用提供/系统环境/未检测到）；`/settings/agent-tools`、`/settings/transcription` | 无 | 前后端都要新建（依赖 Runtime） | L | 🚧 |
| settings | ↳ 技能 | 汇总卡（总数/可用/需处理/未确认）、状态与来源筛选、详情抽屉 | `CodexSkillsPanel.tsx` | 基本对齐，核对汇总卡文案 | S | 🟡 |
| settings | 飞书 Agent | `FeishuPanel` + `FeishuRuntimeFields`：扫码建机器人（二维码倒计时、替换）、手动填凭据、允许的 Open ID、启用开关、连接状态（检查配置/重新连接/待发送/失败计数）、专用模型与思考强度；`/settings/feishu`、`/status`、`/check`、`/reconnect`、`/chats`、`/onboarding`、`/onboarding/:id/poll` | 占位 | 页面结构照官方搭好，🅿 | M | 🅿 |
| settings | 技能包 | `PromptPacksPanel`：技能/提示词/工作流三个目录、搜索、按来源/分类/状态/所属技能包筛选；只读 Quick Look（上一个/下一个，工作流显示画布预览，受保护内容只显示索引）；顶部导入 + 技能包管理 | `pages/Debug.tsx` 的 `prompt-packs` 调试 tab + `debug/PromptPackWorkspace.tsx`（编辑器形态） | 缺官方目录 + Quick Look 视图；编辑器退到"技能包管理"入口后 | L | 🟡 |
| settings | Drami 动效 | `AgentCoreMotionPanel`：姿态预览（静候/思考/执行/等待/完成/异常）、自动轮播（5.2s，页面隐藏时暂停）、上一个/下一个、三档尺寸 24/40/64px | `domains/settings/components/DramiMotionPanel.tsx` 按官方结构实现，`settings-navigation.ts` 去掉占位、`pages/Settings.tsx` 渲染；另加电子小宠物选择（主使用/内置/导入）与宠物包导入校验 | 官方页面没有宠物选择与导入，为本次用户需求新增；未与官方实例逐像素比对 | M | 🟡 |
| settings | 本地 ComfyUI | `ComfyUIRuntimePanel`：下载源码安装；模型目录与工作流目录可打开/重新扫描；工作流分视频/图片，状态有可用于 Drama/未发布/发布无效 | 占位 | 依赖 Runtime；先搭结构 | L | 🚧 |
| settings | 云端 ComfyUI | `CloudComfyUIPanel`：实例连接增删/启用/测试、桥接器版本检测、已发布工作流列表；`/settings/generation/comfyui/connections`、`.../bridge/prepare` | 占位 | 前后端都要新建 | L | ❌ |
| settings | MG 动画 | `HyperFramesRuntimePanel`：我的模板（新建/导入/预览/删除，Blank 与 Warm Grain）、官方技能安装与更新 | 占位 | 依赖 Runtime；先做结构 | L | 🚧 |
| settings | 安装设置 | `RuntimeSourceSettingsPanel` + `RuntimeWorkspaceAvailability`：下载来源（国内镜像/官方源 + 官方源备用开关）、动态表单字段（上移/下移/添加地址）、恢复默认、未保存修改拦截；安装位置可自定义；`/settings/runtime/source-settings`（含 `/active-profile`、`/official-fallback`、`/reset`）、`/settings/runtime/workspace` | 占位 | 前后端都要新建 | L | ❌ |
| settings | 账户 | `AccountPanel`：账户概览（登录/退出）；会员与积分（当前版本、项目上限、可用积分、到期、刷新、充值）；`/account/session`、`/login`、`/links` | `AccountPanel.tsx` 结构已有，标🅿 | 结构已对齐，商业维持🅿 | S | 🅿 |
| settings | 用量分析 | `AccountUsagePanel`（recharts）：积分统计、每日图表、按模型、任务明细分页、明细弹窗（计费方式/单价/RequestId）；`/account/usage?days=`、`/account/usage/tasks` | `domains/billing/components/BillingPanel.tsx`（本地 Token 表） | 布局改成官方图表 + 分页明细；积分数据🅿，本地数据可继续用 | M | 🟡 |
| settings | 调试 | `DebugPanel`：单卡"Drama 调试中心" + "打开调试中心"，走 `/debug/center/browser-link` | `pages/Debug.tsx` 有多个 tab（智能体指令、技能包） | 改成单页 + 外链调试中心；智能体指令挪出侧栏 | S | 🟡 |
| settings | 剪映草稿 | 官方 `R=!1`，入口隐藏 | `Settings.tsx` 里 `jianyingDraftSettingsEnabled=false` | 无 | - | ✅ |
| settings | 项目设置 | `ProjectSettings`：技能包 / 飞书群 / 项目文件 / 项目管理；标题"项目设置 · {{name}}"；技能包可选 inherit 或 custom 启停（"已启用 {{enabled}} / {{total}}""恢复全局默认""冲突提示"）；飞书群可选群/搜索/加载更多/群内允许用户/项目单独模型/解除绑定；`GET/PUT /projects/:id/prompt-packs`、`/projects/:id/feishu` | `pages/ProjectSettings.tsx`，侧栏在 `ProjectNavigatorPanels.tsx:660` 附近 | 四个分类与项目管理已对齐；缺项目级技能包启停（前后端）；飞书群目前只显示"待接入"，需补完整表单结构 | M | 🟡 |
| settings | 设置外壳原子组件 | `SettingsSection`/`Group`/`Row`/`Item`/`Field`/`Status`/`FormActions`/`settings-layout`/`settings-feedback` | `SettingsPanelLayout.tsx`、`lib/settings-layout` | 缺 Section/Row/Field/Status/FormActions 原子层，新面板先补齐 | S | 🟡 |

**已对齐**：快捷键、剪映草稿（隐藏）、项目设置的项目文件与项目管理、Codex 技能主体、账户页结构。

**官方有、我们没有的接口**：

- 偏好与存储：`/settings/ui-preferences`；`/settings/storage`（GET）、`/storage/preview`、`/storage/cleanup`（我们只有 `/storage/statistics`、`/storage/poster-cache/*`）
- 模型接入：`/settings/generation/providers`；`/settings/codex-relay/channel`；`/settings/codex-relay/profiles/:id/api-key`；`/settings/api-keys/:provider/login/check`
- Agent 扩展：`/settings/codex-mcp` 及其子路由、`/settings/agent-tools`、`/settings/transcription`
- Runtime/ComfyUI：`/settings/runtime/source-settings`（含 `/active-profile`、`/official-fallback`、`/reset`）、`/settings/runtime/workspace`、`/settings/runtime/projects`（含 install/cancel/service/logs/skills/templates/models/resources/workflows）、`/settings/generation/comfyui/connections`（含 `/:id`、`/:id/check`、`/:id/workflows`）、`/settings/generation/comfyui/bridge/prepare`
- 飞书（🅿）：`/settings/feishu`（含 `/status`、`/check`、`/reconnect`、`/chats`、`/onboarding`、`/onboarding/:id/poll`）、`/projects/:id/feishu`
- 项目技能包：`/projects/:id/prompt-packs`（GET/PUT）
- 账户（🅿）：`/account/{session,login,links,commercial,bypass,usage,usage/tasks}`
- 调试：`/debug/center`、`/debug/center/browser-link`

另外：我们 server 有 `/billing/summary`，官方没有对应接口；`/settings/model-platforms`、`/settings/codex-account`、`/settings/jianying-draft` 我们已有。

本地 MiniMax H3：framegendev 已以可维护 JSON 声明首尾帧模式、4–10 秒及 0.2MP/768p 预设，菜单与工作流参数贯通，自定义路由轮询恢复；本轮真实文生与单张尾帧任务均已完成并入库。配置与验证边界见[接入记录](local-minimax-h3-comfyui.md)，Runtime 安装面板缺口保持不变。

---

<a id="newtools"></a>
## newtools：工作流画布 / 内嵌浏览器 / 运行时

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| newtools | 画布媒体比例与节点包裹 | 用户 2026-10-21 提供横图、竖图和视频参考：节点随内容比例贴合、标题置于框外、减少留白 | 图片/视频素材与生成节点共用比例布局，窄边框和原始尺寸标注；浏览器验证跨比例候选切换及连线更新，见[交互说明](toonflow-workflow-interactions.md#2026-10-21媒体节点按实际比例包裹) | 本项无；极端长宽比保留最小操作空间 | S | ✅ |
| newtools | 视频候选过渡与历史记录弹窗布局 | Toonflow `nodeShared/src/components/mediaHistory.vue`：左右列表/预览、独立滚动、预览就绪后确认；用户 2026-10-21 要求优化闪动与弹窗 UI | 保留已解码视频元素直到新帧就绪再淡入，节点尺寸平滑适配；历史弹窗正确居中、列表/预览/详情分区，加载失败可重试，见[交互说明](toonflow-workflow-interactions.md#2026-10-21视频候选过渡与历史记录布局修正) | 本项无；实测为隔离画布与本地视频 | M | ✅ |
| newtools | 工作流画布编辑器 | `WorkflowCanvas-Bsr72eqv.js`(121KB) + `workflow-canvas-B1tguCME.js`（@xyflow/react 打包）；节点角色 input/stage/constant/result、子工作流 subflow；"开始搭建工作流""双击空白处创建节点""自动布局""删除连线""工作流名称/描述""公开接口""节点设置""必填输入""作为输出公开""常量文本""从选中的 {{count}} 个节点生成" | `WorkflowGenerationSurface` 已实现图片/视频/音频/文字节点、双击空白处创建、拖动/连线/删除、缩放/锁定/网格布局、选中节点提示词及素材选择；图节点使用 kind/config/value | 缺官方端口类型约束、Inspector 完整参数、子工作流、多选生成、技能包常量上传；当前为本地编辑器，运行明确标【待接入】；10/18 并行开发集成修复【结构】修正 JSX、缺失导入/类型、重复 API 前缀与节点资产路由，合并重复 ExecutionService，移除假执行进度并返回 501；【可见/运行】14188 设置页及模型接入点击/状态加载通过，53 项前端专项、Go workflow/handlers/app、相关 vet 与 Go build 通过，前端 lint/format/build 通过；全量前端 1771 通过/22 失败（Agent/素材库/导航），task check 仍被其他 Go 文件格式阻塞，task test 的 race 缺 CGO；后端新二进制已构建，自动审批拒绝替换运行实例，18087 尚未升级；10/18 阶段 2 对照 E:/Amireux/Music/AI漫剧/toonflowLocal/apps/web/src/pages/workspace/panels/canvas 手动转写成 React/xyflow：滚轮平移、Ctrl/⌘+滚轮与捏合以指针为中心缩放（zoomOnScroll=false + panOnScroll）、连线点击改为跟随指针的圆形「断开连接」按钮（移开即关）、整理画布 / 整理选中节点 / 打组 / 解组后出现「撤销整理」浮层，帮助面板补齐 G / Shift+G / F 快捷键；10/19 二轮补齐画布缺口：按住 Alt 拖动复制节点（Alt+Ctrl 连内部连线一起复制，对应 Toonflow copyOnDrag / duplicateOnDrag）、选中/拖动节点的连线高亮、Alt+G 与右键「合并分组」（mergeWorkflowGroups，须选中 ≥2 个分组并把子节点世界坐标重算到合并后的组）、画布内素材库面板（搜索/上传/预览/重命名/删除/放到画布）、节点工具栏「保存到素材库」改为弹窗选输出并真实上传项目素材、并补 Tab 在画布中间新建节点、Ctrl/⌘ + =、-、0 缩放快捷键、Backspace/Delete 删除选中节点与连线，帮助面板同步；10/19 视频节点属性对齐 Toonflow（生成模式/首尾帧/时长分辨率比例/生成音频，以真实模型目录驱动），视频节点可截取首尾帧与放大取任意帧创建图片节点，节点能力改为统一配置表 [详见](toonflow-workflow-interactions.md#2026-10-19视频节点属性与首尾帧源码对照-toonflow-videogenerationnode)；10/19 左键拖拽无法平移画布已修（框选改 Shift+拖拽），节点浮动工具栏改为悬停即显示并按能力表补全每个节点的全部动作，[详见](toonflow-workflow-interactions.md#2026-10-19左键平移与节点浮动工具栏补全)；10/19 浮动条按官方 `nodeSkeleton` 分左右两段（分隔线右侧放标记/复制节点/创建副本/下载/全屏），工具改回平铺不再收进下拉，去掉 `overflow-x-auto` 导致的右侧裁切，标记改为节点内联画笔（画笔/矩形/圆形/文本/橡皮/颜色/粗细/撤销/恢复/清空/保存，保存出「… - 标记」新节点），[详见](toonflow-workflow-interactions.md#2026-10-19左键平移与节点浮动工具栏补全)；10/19 画布快捷键文案收敛到 `lib/workflow-canvas-shortcuts.ts`（画布「画布操作」面板与设置 → 快捷键同源），补上此前按不出来的 Alt+G 合并分组、Shift+G 解组、Shift+Z 重做与 Delete 删连线，[详见](toonflow-workflow-interactions.md#2026-10-19画布快捷键清单与画布操作面板同源) | L | 🟡 |
| newtools | 画布节点底部提示词面板（引用条 / 提示词 / 模型 / 参数 / 生成） | `nodeSkeleton.vue` 的 `bottomSlot`（`bottomVisible = node.selected`、`bottomWidth=660`）+ 文本/图片生成/视频生成/音频生成节点各自的 `bottom` 模板：`promptCard` 内是 `referenceItem` 引用条 → `promptInput`（可展开的富文本提示词，@ 引用带缩略图）→ `promptFooter`（模型选择 + `generationSettings` 比例/分辨率/秒数 + 圆形发送按钮 `IconArrowUp`） | 已改为四个生成节点共用 `canvas/WorkflowNodePromptPanel.tsx`：外壳复用生成弹窗的 `GenerationComposerPanel`，提示词用同一个 `PromptEditor`（富文本 + 展开到大编辑器），模型选择统一为 `components/GenerationModelSelect.tsx`（按供应方分组、可搜索、带品牌图标），时长/分辨率/画幅/比例收进一个「生成设置」下拉（`canvas/WorkflowGenerationSettings.tsx` + `lib/workflow-generation-options.ts`：比例常驻官方通用列表、分辨率与时长按模型能力置灰并说明，未选模型时四项仍可见），视频另有生成模式与音频开关，其余参数进「参数」下拉；引用条带序号与删除，生成中/失败/未配置模型都有明确状态与文案，未接真实模型时不伪造结果 | 与官方仍有差异：提示词内 @ 引用标签（官方 `x-sender` 行内 chip）未做，引用只能通过连线产生；无圆形图标按钮的纯图标形态 | M | 🟡 |
| newtools | 画布工具模式与选区悬浮条 | `pages/workspace/panels/canvas/index.vue`：`panOnDrag = handMode ? true : [1]`、`selectionKeyCode = !handMode`、`selectionMode = Partial`、`zoomActivationKeyCode`；`components/selectionToolbar.vue`：`[水平排列][垂直排列][宫格排列] │ [创建副本][打组][解组]`，贴在选区上沿居中、按画布宽夹取、拉框时隐藏；`canvasControls.vue`（folders/sitemap/map/magnet/arrow-guide/focus-centered）、`nodeMenu.vue`（copy-plus/trash/upload/plus/arrow-back-up/arrow-forward-up/clipboard/layout-columns/layout-rows/layout-grid）；`lib/canvasShortcuts.ts` 的 `moveTool: KeyV`、`handTool: KeyH`、`pan: Space`、`arrange: Alt+Shift+KeyF` | 已接线：V 移动 / H 抓手 / 按住 Space 临时抓手 / Alt+Shift+F 整理画布；移动工具下左键是框选、中键才平移，抓手或按住 Space 才整块平移；新增 `CanvasSelectionToolbar`（排列三项 + 分隔线 + 创建副本/打组/解组），选中即出现、拉框时隐藏；节点悬浮时加淡描边，选中仍是实心主色描边；图标收敛到 `components/canvas/canvasIcons.ts`（节点图标 + 工具图标唯一映射），「添加节点」菜单每类用自己的图标，左下工具条换成官方对应的 folders/sitemap/map/route；快捷键文案只显示当前平台修饰键（Windows 写 Ctrl，macOS 写 ⌘），不再并列 | 缺官方设置页的**改键**（按录制键位/冲突检测/恢复默认）；悬浮条夹取宽度用固定值近似，极端窄画布下可能贴边；未做真实浏览器实屏复核 | M | 🟡 |
| newtools | 工作流执行面板 | `workflow-BVgqWbwe.js`："工作流执行面板""配置步骤""运行记录""下一次运行""等待确认""使用所选并继续/完成""重新生成""从头开始""补全输入：{{inputs}}""候选 {{index}}""在创作工作区打开" | 画布内 `WorkflowRunControls` 逐步运行：服务端 `workflow_runs`/`workflow_stage_runs` 持久化运行，状态机 queued→running→awaiting→completed/failed/cancelled，按依赖序只排生成节点，`使用所选并继续/完成` 提交 `slotIndex`，`重新生成` 走 reroll，`从头开始` 新建 run，取消把排队步骤标 skipped；画布节点候选数与选中下标回写服务端 | 缺按步骤选模型与预设面板、文本节点 LLM 改写；已补运行记录列表 UI，可从当前画布重新打开持久化 run | L | 🟡 |
| newtools | 工作流在生成弹窗里的入口 | `MediaGenerationDialog-C_wPklEs.js` 懒加载 `WorkflowSurface-DKekcKRB.js`，作用域 project/resource；父层共用资源栏 | 时间线工作流开关、默认单视频节点、新建/重命名/切换、本机保存/失败重试/重开恢复、素材上传选择；右栏提升至弹窗，时间线支持多分镜切换且草稿隔离 | 缺官方 `/workflow-documents` 路径（已有 `/api/v1/workflows`）、通用 section 入口多资源切换、图片/音频入口、真实执行；官方独立桌面截图 `.cache/parity/workflow-followup/13~15-official-*.png`，复刻导入/两分镜切换/刷新截图 `17~22-dev-*.png`；REA 普通弹窗分析 `.cache/rea/ordinary-generation-web.json`（47,684 AST 节点、537 findings、0 解析失败），画布分析见 `.cache/rea/workflow-web.json`；静态证据不等于执行验证；10/18 阶段 1 接入进行中：分镜/时间线共用弹窗已接入服务端 WorkflowManager，新建、切换、重命名、删除、文档/分镜隔离和 v4 保存已有实现及 34 项相关测试；用户明确画布须完整参考 Toonflow（E:/Amireux/Music/AI漫剧/toonflowLocal，localhost:3001/#/workspace），当前基础 ReactFlow 编辑器仅临时接线，不视为画布验收完成。已实读 canvas/index.vue、canvasHost.vue、canvasControls.vue、nodeMenu.vue、nodeSkeleton.vue、connection.ts 和节点插件；实屏证据 .cache/parity/workflow-stage1/toonflow-workspace.png、toonflow-node-menu.png。用户最终确认使用 React + ReactFlow 手动重写，不采用 Vue 微前端或复制源码。 10/19 已实测修复连线 SVG 0 宽不可见；导演台、局部重绘/打光/多角度/全景入口与 AAC 导出已接入，仍需完整供应商和分镜候选回写验收。10/18 已补全屏、右键/双击菜单、节点/连线操作撤销重做（当前会话最多 100 条）、选中节点及内部连线复制粘贴、文本粘贴、媒体拖入/上传/素材库选择、图片/视频/音频预览、节点名称与模型目录参数配置、依赖列布局、帮助；修复菜单坐标偏移、双击意外缩放、连线点击即删除、缩放比例和视口保存。交互设计说明见 [Toonflow 画布交互](toonflow-workflow-interactions.md)，参考录制位于 C:/Users/Amireux/.config/browser-harness/agent-workspace/recordings/toonflow-reference-20261018。10/19 继续补齐【结构】选中节点上方工具栏、下方引用缩略图及移除引用、Markdown 文本编辑/全屏预览/下载、图片标记/裁剪/宫格切分实际上传入库、视频截取当前帧、拖线到空白处筛选兼容类型并自动连接、多选横排/竖排/网格、成组/解组/缩放/复制整组、缩放输入及预设、小地图位置、节点搜索和撤销整理；分组坐标与父子关系随 v4 保存，布局按节点尺寸计算。图片/视频/音频节点已接现有生成 API、模型路由及必填参数校验、文本/媒体引用收集、异步结果轮询与重开任务恢复、候选切换及输出保存；仅接口集成与本地测试，尚未调用真实供应商验证。新增文本 LLM 流式生成、按依赖顺序逐步运行、逐节点候选确认后继续/重生成/失败重试/停止后续步骤；此运行队列仅当前画布会话有效，关闭后不自动继续。lint/format/build 与 14 项针对性测试通过，真实本地 API 保存读取验证分组尺寸/父子关系/候选/输出/视口完整保留；未消耗供应商额度测试。项目已启动于 5173/8080，Toonflow 源码已恢复读取；用户指定的内置浏览器插件初始化报 node:process 导入被禁止，本批无新增实屏验收。10/19 新增音频剪辑面板：分割/删除/粘合片段、撤销重做、剪辑结果试听、WAV 导出上传并创建新音频节点，普通音频和生成结果共用；继续实读 Toonflow audioPlayer.vue/audioClipEditor.vue，补齐跨声道峰值波形、按时长排列的片段轨道/刻度/游标、点击定位/方向键微调/Delete 删除、试听与游标双向联动；3 项针对性测试验证双声道峰值/样本顺序及删除缺口，lint/format/build 通过，尚无本批浏览器实测。已补连线传值闭环：图片/视频/音频素材节点支持输入端口，旧画布自动升级且保留原输出端口；媒体中继节点沿上游连线解析最新候选与 assetId，下游生成请求和保存素材读取同一解析结果；已覆盖生成→图片→图片→下游生成、候选切换、断线和保存重开测试，浏览器已实际打开工作流并看到端口。仍缺服务端持久化 DAG 运行/日志及分镜候选归属、图片局部重绘/打光/多角度/全景、导演台高级交互与持久化操作日志，完整复刻仍为进行中。10/19 新增服务端 `POST /projects/:projectId/media-assets/:assetId/process`（`media.Process`，仅服务端拼 ffmpeg 参数、路径不接受客户端输入）：保调变速 `atempo` 逐级 0.5–2 倍覆盖 0.1–4 倍、截取片段、提取音轨、分离音视频，结果重编码为 AAC/M4A 与 H.264/MP4 并登记为 toolbox 新素材、原素材保留；参考 Toonflow、未复制源码，画布音频节点「保持音高变速」（按 `标签 · 1.50×` 命名）与视频节点「截取片段/提取音轨/分离音视频」接入该接口。质量门禁：`go build ./...`、针对 `media` 包的 vet/gofmt、14 项处理测试（含 0.1/0.5/2/4 倍真实 ffmpeg 产物的 440 Hz 音高断言）、tsc/lint/format 与 2 项命名测试通过；工作区全量 vitest 另有 16 项失败（15 资产库 + 1 侧栏）在本次改动前的基线即已存在。真实本地 API 往返验证：临时工作区 18099 建立项目、上传 4 秒 440 Hz 测试素材，0.1/0.5/2/4 倍分别得 39.925/8.007/2.019/1.019 秒音频且音高均 440 Hz，截取得 2 秒、提取音轨 4.017 秒、静音视频仅 H.264 4 秒，文件均已落盘入库且临时目录无残留；越界速率/时间、未知操作、跨项目素材均返回 400。实测暴露并修复两个缺陷：`separate` 对音频产物求导时被类型校验拒绝、临时目录改用工作区内 `.mediago-drama/temp`。本批仍无浏览器视觉验收；本轮按 videoActions.vue 补视频胶片轨道（10 帧独立解码、拖动起止边界/键盘微调/舍弃遮罩/播放游标），修复加工临时目录父路径未创建；18088 实际上传→截取/提取音轨/静音/2 倍保调变速→入库全部成功，已清理测试素材。独立前端 5174 代理 18088（8080 被其他 Java 服务占用）。前端 lint/format/build、处理专项测试、media vet、Go build 通过；task check 仍被已有 Go 格式问题阻塞，race 因缺 CGO 无法运行；本轮修复拖线释放后的点击关闭菜单问题，保留待连接预览并补反向拖线/撤销回归；修复缩放后中间预览线坐标与线宽；文本节点编辑同步生成提示词；浏览器已确认实际连线与拖线菜单；新增可编辑人偶、运镜关键帧和 PNG/MP4 导出的 React 导演台，缺官方私有工具循环与独立场景文件，见 [交互说明](toonflow-workflow-interactions.md#2026-10-19连线显示与导演台-react-切片)；10/20 提取音轨/分离音视频已对齐 Toonflow 紧凑弹窗、修复 StrictMode 自动取消和结果叠盖，真实浏览器完成处理与画布插入并验证输出流，见 [工具修复](toonflow-workflow-interactions.md#2026-10-20提取音轨与分离音视频的弹窗及执行修复) | M | 🟡 |
| newtools | 技能包里的 flow 条目 | `PromptPackEditor-DH8viDnV.js`：`kind==='flow'` 用 `FlowEntryEditor-Bapm6Lin.js` 编辑（内嵌 WorkflowCanvas）；`PromptPacksPanel`："工作流目录""此技能包尚未添加工作流""新建空白工作流""手动创建工作流"；`/packs/:id/resources` | 后端 `domain/pack_models.go` 的 `Kind` 是自由字符串，服务层没有 flow 校验；前端技能包编辑器没有 flow 分支 | 前端缺 flow 条目的列表/编辑/新建；后端缺 `/packs/:id/resources`（常量媒体资源） | M | 🟡 |
| newtools | 工作流文档/运行 API | `/flows?projectId`、`/flow-runs`（GET 查询 / POST）、`/flow-runs/:id`、`/flow-snapshots`(POST)、`/flow-snapshots/:id`；`/workflow-documents`（GET ?projectId&scopeType&scopeId / POST）、`/workflow-documents/:id`(GET/PUT)、`/workflow-documents/:id/task-links`(GET/POST) | 已实现 `GET/POST /api/v1/flow-runs`、`GET /api/v1/flow-runs/:runId`、`POST /api/v1/flow-runs/:runId/stages/:stageId/{report,confirm,reroll}`、`POST /api/v1/flow-runs/:runId/cancel`（`report` 为自定义扩展：画布回报真实生成结果与候选数）；另有 `/api/v1/workflows`（GET/POST）、`/api/v1/workflows/:id`（GET/PUT/DELETE）、`/api/v1/workflow-templates`（GET） | 缺 `/flows` 技能包 flow 路径映射、`/flow-snapshots` 快照、`/workflow-documents`、`/workflow-documents/:id/task-links` | L | 🟡 |
| newtools | 内嵌浏览器主体 | `EmbeddedBrowser-DwScvRl_.js` 调桥接 createTab/closeTab/activateTab/reorderTabs/navigate/goBack/goForward/reload/stop/showTabMenu；能力 `embedded-browser.native@2`、`.tools@1`、`.workspace@1`；"输入网址或搜索内容""在网页中查找""新建标签页""在外部浏览器打开""收藏当前页面" | `shared/desktop/actions.ts` 只有 openPath/openProjectWindow/notification/update | 页面结构（标签栏、地址栏、查找栏、收藏栏）可本地实现；真实网页渲染依赖 Electron WebContentsView → 🅿 | M（UI）+ 🅿 | 🅿 |
| newtools | 浏览器子窗口 | `desktop-browser-C80jxvl5.js`：`/embedded-browser/import`（网页截图/导入到 Drama）、`/profiles`（浏览器 Profile）、`/upload`（选择文件/Drama 素材选择器）、`/bookmark`、`/download`（保存到 Drama 素材库）、`/downloads`、`/prompt`（插入提示词） | 无路由 | 7 个窗口页都缺；截图框选、素材选择器、提示词插入可本地做 | M | ❌ |
| newtools | 收藏夹 | `bookmarks-BFG73xp-.js`：`/browser-bookmarks` GET/POST、`/:id` PATCH/DELETE、`/order` PUT（"所有项目共享的常用网页"） | 无 | 后端 CRUD + 排序，全本地可做 | S | ❌ |
| newtools | 浏览器下载入库 | `/browser-downloads` GET、`/:id` PUT{projectId,target}、`/:id/import` POST、`/:id` DELETE；"文件将由 Drama 下载并直接进入所选素材库""全局素材库" | 无 | 后端 API + 导入素材库本地可做；下载事件来源依赖桌面壳 | M | 🟡 |
| newtools | 浏览器设置 | `BrowserSettingsPanel-B-JYYFoe.js`：默认搜索引擎、添加/编辑自定义搜索引擎、Profile 管理（新建/删除/清除浏览数据） | `settings-navigation.ts` 的 `browser` 是"待开发"占位 | 搜索引擎配置本地可做；Profile 隔离依赖桌面壳 | S | 🟡 |
| newtools | 运行时项目框架 | `RuntimeProjectPanel/Card/Operation`、`RuntimeWorkspaceAvailability`：`/settings/runtime/projects`、`/:id/install`(POST/DELETE)、`/:id/install/cancel`、`/:id/service`(POST/DELETE)、`/:id/workflows/prepare`、`/settings/runtime/workspace` GET/PUT；`runtime.project.toasts.*`；starting 状态每 1500ms 轮询 | 无 | 缺统一的"安装→启停→日志→卸载"框架与进度轮询（本地进程管理可在 Go 侧做） | L | ❌ |
| newtools | 运行时下载源 | `RuntimeSourceSettingsPanel`：`/settings/runtime/source-settings` GET/PUT、`/active-profile`、`/official-fallback`、`/reset`；字段 python/uv/node/npm/git/mise/chromium/ffmpeg/process-compose，分组 comfyui/hyperframes/playwrightMcp/runtime | 无 | 配置页 + API 本地可做 | M | ❌ |
| newtools | 本地 ComfyUI | `ComfyUIRuntimePanel-RcsOaJVS.js`（复用运行时项目） | `comfyui-local` 占位（TASK-120） | 依赖运行时框架；安装 Python/ComfyUI 是重活 | L | 🚧 |
| newtools | ComfyUI 连接/云端 | `CloudComfyUIPanel`：`/settings/generation/comfyui/connections`（CRUD、`/:id/check`）、`/bridge/prepare`；"连接正常，但未安装工作流桥接器""已发布工作流""图片/视频工作流" | `comfyui-cloud` 占位 | 远程连接 + 读取工作流列表本地可做；云端实例 🅿 | M | 🟡 |
| newtools | HyperFrames / MG 动画 | `HyperFramesRuntimePanel-vE_zHBs_.js`：`hyperframes.skills.*`、i18n"HyperFrames 视频生成""新建/导入 HyperFrames 模板""{{name}} · HyperFrames 预览" | `mg-animation` 占位 | 依赖运行时框架 + Node 环境，还有模板导入与预览窗口 | L | 🚧 |

**已对齐**：`/packs` CRUD、导入导出、`/agent/runtime-config`、`@xyflow/react` 依赖。

**判断**：

- 可以本地实现：工作流画布、执行、文档、快照（全栈可做），收藏夹、下载入库、搜索引擎设置，运行时下载源，ComfyUI 远程连接。
- 依赖桌面壳，🅿：`embedded-browser.native/tools/workspace` 桥接（真实渲染、Profile 隔离、下载拦截、右键导入）。浏览器 UI 先做壳，没有桥接时降级为"外部浏览器打开"。
- 云端 ComfyUI 🅿。
- 本地 ComfyUI 与 HyperFrames 可以本地做，但量大，建议排在工作流之后。

**官方有、我们没有的接口**：

- `/flows`、`/flow-runs`、`/flow-runs/:id`、`/flow-snapshots`、`/flow-snapshots/:id`
- `/workflow-documents`(GET/POST)、`/workflow-documents/:id`(GET/PUT)、`/workflow-documents/:id/task-links`(GET/POST)
  已有自有 v4 等价接口 `/api/v1/workflows` 与 `/api/v1/workflow-templates`，但官方路径尚未映射。
- `/packs/:id/resources`
- `/browser-bookmarks`(GET/POST)、`/:id`(PATCH/DELETE)、`/order`(PUT)
- `/browser-downloads`(GET)、`/:id`(PUT/DELETE)、`/:id/import`(POST)
- `/settings/runtime/projects`、`/:id/install`、`/:id/install/cancel`、`/:id/service`、`/:id/workflows/prepare`
- `/settings/runtime/workspace`、`/settings/runtime/source-settings`（含 `/active-profile`、`/official-fallback`、`/reset`）
- `/settings/generation/comfyui/connections`（含 `/:id`、`/:id/check`）、`/settings/generation/comfyui/bridge/prepare`
- `/debug/center/browser-link`

---

<a id="electron"></a>
## electron：桌面壳

桌面壳（主进程、preload、托盘、更新、原生对话框、嵌入式浏览器）只存在于 `E:/AI/MediaGo Drama/resources/app.asar`，网页 bundle 里没有。本节的证据来自 **REA 静态分析 + asar 解包直读**，没有启动过 exe，所以全部按「结构」层记录，不做运行时断言。

**分析对象**：`app.asar` 1,879,845 B，sha256 `632ee844…f33d25`，208 个 entry。顶层只有 `main.js`（698,794 B）、`preload.cjs`（19,362 B）、`package.json`、`release-config.json`、`node_modules/`（只有 electron-updater 及其依赖）。`package.json`：`name: mediago-drama`、`productName: MediaGo Drama`、`version: 0.1.17`、`type: module`、`main: main.js`。也就是说主进程是**单个 ESM 文件**，没有源码分目录。

**REA 结果**：`npx -y rea-agents@latest analyze-javascript-application "E:/AI/MediaGo Drama/resources/app.asar" --json`。统计：192 个相关文件、174 个 JS 被解析、241,882 个 AST 节点、1,563 条 findings、0 解析失败。图规模：1,175 节点 / 2,167 边，其中 `javascript-module` 704、`asar-entry` 192、`browser-window` 6、`ipc-channel` 2、`ipc-handler` 1、`context-bridge-api` 1、`electron-main` 1。**REA 只认出 2 条 IPC 通道**（都是动态 channel 表达式），因为通道名是在 `preload` 里泛化转发的；真实清单靠读 `main.js` 里的字面量映射表补齐（见下）。

> 运行备注：`npx -y rea-agents@latest` 首次安装会拉 frida 的预编译包，本次在 15 MB 处卡住；`frida` 是 `optionalDependencies`，直接从 npx 缓存里执行 `node scripts/rea.mjs …` 即可跑通静态分析。输出经 PowerShell 重定向会写成 UTF-16（385 MB），已转 UTF-8 留 `.cache/delegates/rea-electron.utf8.json`（192 MB）。IPC 清单 `.cache/delegates/rea-electron-ipc.json`。asar 解包用 `python scripts/parity/asar-extract.py`，解出的 `main.js` sha256 前 16 位 `d7b5aee5f515e6af`、`preload.cjs` `afeae91668b03c53`，与 REA 记录的 artifact sha 一致。

| 模块 | 项 | 官方（证据） | 我们现状 | 缺口/动作 | 工作量 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| electron | 窗口与 webPreferences | `main.js` 里 4 处 `new BrowserWindow({…})`（行 206/11240/14112/15212）+ 1 个迁移恢复窗口；每处 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`devTools: developerToolsEnabled`、`preload: preloadPath`；REA 记 6 个 `browser-window` 节点、24 条显式 webPreferences | 无桌面壳 | 建 `apps/workspace/electron/` 主进程，按同参数开窗 | M | 🅿【待接入】 |
| electron | preload 桥 | `preload.cjs` 末尾 `contextBridge.exposeInMainWorld("mediagoDesktop", desktopSdk)`；`desktopSdk` 由 `createDesktopSdkPreload({arch, platform, transport})` 生成，transport 是 `ipcRenderer.invoke/on/removeListener` 的泛化包装（channel 由调用方传入，所以 REA 只能看到动态通道） | 无 | 同上；渲染侧 `window.mediagoDesktop` 的类型要落 `packages/desktop-sdk` 契约 | M | 🅿【待接入】 |
| electron | IPC 通道清单 | `main.js` 的 `desktopSdkInvokeChannels`：**74 条** invoke 通道，命名 `desktop:<kebab-ns>-<kebab-method>`；`desktopSdkEventChannels`：**11 条**事件。命名空间分布：embeddedBrowser 41、autoUpdater 7、runtimeUpdater 7、fileSystem 6、browserWindow 5、shell 3、application 2、dialog 2、notification 1。事件：`application.settingsChanged`、`autoUpdater.{status,releaseChannelChanged}`、`runtimeUpdater.{status,releaseChannelChanged}`、`browserWindow.{navigate,closeRequested}`、`embeddedBrowser.{downloadsChanged,stateChanged,chromeAction}`、`notification.clicked` | 无 | 桌面壳落地时按 `.cache/delegates/rea-electron-ipc.json` 逐条实现 | L | 🅿【待接入】 |
| electron | IPC 参数与错误契约 | 同名 `desktopSdkInvokeArgumentCounts` 给 74 条通道各配固定参数个数，`registerDesktopSdkHandler` 里先校验个数、再执行、异常统一走 `serializeDesktopSdkError` | 无 | 契约照抄，别自创形状 | S | 🅿【待接入】 |
| electron | IPC 发送方校验 | `assertTrustedIpcSender`：要求 `event.senderFrame === event.sender.mainFrame` 且 `isTrustedRendererURL`（只认 loopback 的 localhost/127.0.0.1/::1 + 受信渲染路径），否则抛 `desktop IPC request came from an untrusted renderer`；router 里先 `authorize(event)` 再执行 | 无 | 照抄；这是我们 Go 服务之外唯一的安全边界 | S | 🅿【待接入】 |
| electron | 渲染进程导航守卫 | `configureRendererWindow`（`main.js:151`）：`setWindowOpenHandler` 一律 `deny`，只有判定 `open-external` 才 `shell.openExternal`；`will-navigate` 用 `resolveRendererNavigation` 三态（allow/open-external/deny）；`will-attach-webview` 直接 `preventDefault` | 无 | 照抄 | S | 🅿【待接入】 |
| electron | 应用菜单 | 主进程只提供 `setMenu(template)` → `Menu.setApplicationMenu(Menu.buildFromTemplate(template))`，模板由渲染进程通过 SDK 传入，**菜单条目在网页 bundle 里**，asar 内没有应用菜单定义 | 无 | 菜单内容按渲染层实现，桌面壳只做透传 | S | 🅿【待接入】 |
| electron | 托盘菜单 | `main.js:16173` `new Tray`；模板两项：`打开 MediaGo Drama`（显示主窗）、`退出 MediaGo Drama`（走 `requestQuit` 协调器）；macOS 用模板图标 + `popUpContextMenu`，Windows 用 `setContextMenu` + 点击显窗；tooltip `MediaGo Drama` | 无 | 照抄；退出要接 `createQuitCoordinator`（活动任务/下载确认） | S | 🅿【待接入】 |
| electron | 标签页右键菜单 | `main.js:15359` 用 `Menu.buildFromTemplate` 弹窗：`关闭标签页`、`关闭其他标签页`、`关闭右侧标签页`、`复制标签页`、`固定标签页/取消固定标签页`、`在其他 Profile 中打开`、`剪切`、`复制`、`粘贴` | 无（网页里没有嵌入浏览器） | 随 embeddedBrowser 一起做 | M | 🅿【待接入】 |
| electron | 原生对话框 | `dialog.showErrorBox("MediaGo Drama 无法安全启动", …)`（`showStartupError`）；`showOpenDialog` 7 处、`showSaveDialog` 6 处、`showMessageBox` 16 处调用 | 网页端用自绘 Dialog；Go 服务用服务端路径 | 目录/文件选择在桌面端走原生对话框；无壳时保持现有服务端方案 | S | 🅿【待接入】 |
| electron | 更新（应用） | `electron-updater`；`resources/app-update.yml`：`provider: generic`、`url: https://drama-releases.oss-cn-beijing.aliyuncs.com/desktop/latest`、`channel: latest`、`publisherName: Zhengzhou Xingju Network Technology Co., Ltd.`；SDK 的 `autoUpdater.*` 7 个通道 + 2 个事件 | 无 | 桌面壳接 electron-updater；界面上的更新红点/菜单项见 shell「账户菜单：更新提示」 | M | 🅿【待接入】 |
| electron | 更新（运行时） | `resources/release-config.json`：`bundledRuntimeVersion: 0.1.8`、`updateBaseURL …/desktop`、`runtimeUpdateBaseURL …/drama-server`、`runtimeSigningPublicKey`；独立的 `runtimeUpdater.*` 7 个通道 + 2 个事件 | Go 服务是本地自编译二进制，没有运行时下载/签名校验 | 若要复刻自动升级运行时，需要签名校验 + 下载器 | L | 🅿【待接入】 |
| electron | 嵌入式浏览器 | `WebContentsView`（3 处）+ `embeddedBrowser` 41 个通道（标签/Profile/下载/查找/截图/交互/站点数据）+ 3 个事件；`session.fromPath`、`setPermissionRequestHandler` | 无 | 对应网页路由 `/embedded-browser/*`（见 shell 节，8 个子路由） | L | 🅿【待接入】 |
| electron | 系统通知 | `notification.show` / `notification.clicked` 两个通道，`main.js` 里 1 处 `new Notification` | 网页用 sonner toast | 桌面端换成原生通知 | S | 🚧【待开发】 |
| electron | 单实例与退出 | `requestSingleInstanceLock`（3 处）、`second-instance` 处理、`createQuitCoordinator` 统一退出（活动任务/下载确认） | 无 | 桌面壳照抄 | S | 🅿【待接入】 |
| electron | 恢复页协议 | 恢复窗口走 `mediago-recovery://quit` 自定义协议 + `loadURL(recoveryPageURL(…))`，`devTools: false` | 无 | 桌面壳照抄 | S | 🅿【待接入】 |

**关键结论**

1. 官方桌面壳的 IPC 是**语义化 SDK + 私有通道名**两层：渲染层只见 `mediagoDesktop.<ns>.<method>`，通道名由 `desktopSdkInvokeChannels` 映射成 `desktop:*` 私有串，并且有参数个数校验和发送方校验。复刻时这两层都要有，否则后端接口会被任意渲染内容调用。
2. 应用菜单不在 asar 里——菜单条目由渲染进程下发（`application.setMenu`）。所以在网页里做的菜单配置将来可以直接复用。
3. 更新分成**应用**和**运行时**两套（`autoUpdater` / `runtimeUpdater`），运行时更新指向 `…/drama-server` 并带签名公钥。我们当前是本地 Go 二进制，这块属于🅿（缺发布链路与签名）。
4. 未验证项：所有窗口的实际 URL、IPC 的运行时配对、更新的真实下载行为。REA 的 10 条 limitations 已提示「inert syntax、未执行 bundle」，本节的 🅿 状态不因静态证据充分而升级。

---

## 维护约定

1. 本文件只维护功能点状态，不复制需求全文、开发日志或另建台账；需要细节时链接主题文档。不删除、不合并已有文档。
2. 完成一个功能点后，把状态改成 ✅ 或 🟡，并在同一次提交里带上代码。
3. 新增缺口时写清三件事：官方证据（哪个 chunk / 哪条文案 / 哪个接口）、我们当前文件与行号、具体缺口。缺一样不许记。
4. 状态 🅿/🚧 的条目必须写明解锁条件（缺哪个商业服务、缺哪个底层能力）。
5. 官方接口清单按模块收在每节末尾；实现一个就删一条。
6. 表格单元格有长度上限：现状与缺口各自不超过约 120 字。超了就把过程写成主题文档（`docs/parity/<主题>.md`），单元格里只留「已实现 A、B；缺 C，详见 [链接]」。不得把逐日开发记录追加到单元格里。
7. 同一段过程只写一处。已在主题文档里写过的实测数据、截图路径、报错细节，本表不重复。
8. AI 需要细节时先读本表对应模块行，再按链接打开主题文档的相应章节，不整目录通读。
