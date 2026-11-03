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
| [agent：Drami](#agent) | 20 | 3 L / 12 M / 5 S | 🟡 |
| [settings：设置](#settings) | 25 | 7 L / 9 M / 7 S | 🟡 |
| [newtools：工作流/浏览器/运行时](#newtools) | 15 | 6 L / 7 M / 2 S | 🟡 |
| [electron：桌面壳](#electron) | 16 | 3 L / 4 M / 9 S | 🅿 |
| **合计** | **164** | — | — |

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
| assets | 数据层/API | `useCatalog`：`ci('/assets',…,{limit:100})` 加 cursor 分页（useSWRInfinite）；`GET/PATCH/DELETE /assets/{id}`、restore 写操作用 expectedRevision 与 operationId | 新增列表和单项 GET、revision + operationId 保护的 PATCH/DELETE/restore，以及幂等 `POST /assets/{id}/copy-to-project`；列表用数据库 cursor/limit 和 scope revision，筛选支持 kind/q/tag/folder/source/favorite/minRating；前端读取并迭代所有 cursor 页；新增 `GET /asset-catalog/facets`，从 `tags_json` 去重并支持 `q`，返回官方前端可消费的 `[{tags}]` | 前端尚未改为可见范围内按需 loadMore；前端标签候选仍走本地数据；relink、imports/entries/layout/refresh/events 尚未实现；analysis 后端 `GET /asset-catalog/assets/{id}/analysis` 与前端详情已接通 | L | 🟡 |
| assets | 浏览视图 | `assetHub.browseView`：directory/all/favorites/trash；`directoryBrowse`、`upOneLevel`、`openFolder`、`directoryCount`、面包屑；`U('/entries')` | 有目录浏览和"返回上级文件夹"，没有回收站视图，也没有 `/entries` | 补 view 切换（含 trash）、面包屑，改走 entries 接口 | M | 🟡 |
| assets | 回收站 | 官方素材条目带 `status`（`ready`/`trashed`）与 `assetHub.restore`、`assetHub.remove`，回收站条目可恢复或彻底移除 | 后端加 `trashed_at` 软删除：`POST /media-assets/{id}/trash`、`.../restore`、`GET /media-assets?status=trashed`，所有列表查询排除已入回收站的行，文件保留；前端删除改为「移到回收站」，`/library?status=trashed` 显示回收站，卡片提供「恢复」与「彻底删除」 | 没有保留期与自动清理、没有批量恢复/清空；回收站视图仍复用普通筛选工具条 | M | 🟡 |
| assets | 工作区文件根 | `root:'legacy-work'` → `assetHub.work:'工作区文件'` | 无 | 第二个根（项目工作区文件） | M | ❌ |
| assets | 文件夹树 | FolderTree `ke/Ae` 递归懒加载（`B('/folders')`），`onDropAssets` 用 dnd-kit；`B('/layout')` 返回 `folderRoles`（13 种）；`newSubfolder`、`folderActions`、`searchFolders`、`chooseFolderHint` | `AssetLibraryFolders.tsx` 有增/改/删/移，一次全量加载 | 补递归懒加载；预设角色文件夹（layout 接口，14 种）、子文件夹快捷新建、拖素材进文件夹、移动对话框搜索已补 | M | 🟡 |
| assets | 新建文件夹对话框 | `POST /folders {name,parentId,operationId}`；`PATCH` 带 `expectedRevision` | `AssetLibraryFolderNameDialog` 已有 | 只差 revision / operationId | S | 🟡 |
| assets | 导入 | 官方素材库有「导入队列」区块：标题 `importQueue`、`importProgress`（已导入 {{done}} / {{total}} 项）状态行、「清除已完成」、每行 `<progress>` 进度条 + 状态文案（`importStatus` 等待导入/正在导入/已导入/导入失败）、失败行带「重试」 | 文件选择支持多选，逐项顺序上传；队列区显示汇总进度、每行进度条与状态、失败行给出错误与「重试」、「清除已完成」移除成功项；上传走 `onUploadProgress` 真实百分比。官方的关联目标（`ImportTarget`）只出现在「用于创作」，已按该位置实现（见下一行） | 队列不跨页面留存（刷新即清空）；不做并发上传与取消；导入队列内不提供章节绑定（与官方一致） | M | 🟡 |
| assets | 导入关联目标 | `ImportTarget-DpUcK9iS.js`：受控组件（`projectId`/`value`/`onChange`/`onValidity`/`disabled`），选项取自项目文档 section 资源，`creationTarget.label:'关联文档 / 分镜（可选）'`、`libraryOnly`、`loading/unavailable/hint/failed` | `components/ImportTarget.tsx`：拉 `GET /projects/{id}/workspace/resources`，只保留同时有 documentId+sectionId 的资源；首项「仅保存到素材库」；已选值失效时显示禁用的「上次关联已不可用，请重新选择」（加载中为「正在核对上次关联…」），通过 `onValidity` 上报；读取失败给 `role=alert` 的「读取关联目标失败，可以选择“仅保存到素材库”后继续。」；无项目时渲染空 | 未做跨项目文档的全局搜索（官方也只列当前项目） | S | ✅ |
| assets | 刷新/扫描/事件 | `POST /refresh`、`DELETE /scans/{id}`、`xi=EventSource(ci('/events'))` 推送；`refreshing:'正在同步…'`、`synced` | 有 `/media-assets/scan`，同步调用 | 后台扫描任务、SSE 事件、取消扫描 | M | 🟡 |
| assets | 搜索/排序/筛选 | 官方空状态在有多条件时给「清除筛选」，一次清掉 `q`/`kind`/`tag`/`minRating`/`source`/`resource`/`usage`；筛选条件全在 URL | 选项基本齐（类型、来源、用途、资源类型、评分、收藏、标签），空状态已补「清除筛选」，一次重置全部筛选（含收藏与记录来源）| 已选筛选项没有 chip 汇总条；标签候选取自本地数据而非服务端 `tags` | S | 🟡 |
| assets | 偏好持久化 | 官方把视图偏好写进 URL/存储，`mg` 存 picker 过滤器、位置与滚动位置 | `thumbnailSize` 走 `library-preferences.v1`（zustand persist，120–300 钳制，默认 190）；`sort`、`view`、详情开关已随「路由与 URL 状态」进 URL；滚动位置按「状态|项目|文件夹」分别记在 `scrollPositions`（滚动 200ms 防抖落盘、切目录/关闭时立即刷写、最多 32 条按写入顺序淘汰，重新打开或切回目录时还原，挂载发生在弹窗动画之后也能恢复） | picker 上次选择未记录（官方 `mg`） | S | 🟡 |
| assets | 多选/批量 | `selected:'已选择 {{count}} 项'`、`bulkHint`、`commonTags`；批量 move/favorite/trash/restore；`selectedTray` | 选中态在 `lib/library-selection.ts`（与官方一致：普通点选替换为单项、Ctrl/Cmd 切换、Shift 从锚点扩区间并在 Ctrl 时并集、`Ctrl+A` 全选、页面模式 Esc 清空）；卡片 `aria-pressed` + `ring-primary` 选中环；选中 2 项以上时右侧换成 `AssetLibraryBulkPanel`：`已选择 N 项`、合计体积、`bulkHint`、`共同标签`（逗号编辑，按差集逐项合并，其余标签保留）、`共同评分`、`共同备注`、`移动到文件夹`、`切换收藏`、`移入回收站`/`恢复`（回收站内）；批量动作逐项顺序执行，失败项保持选中并 toast「操作失败，请重试」，成功给「共 N 项」；批量执行时显示 done/total 进度；切目录/回收站/筛选后自动清理不在列表里的选中项 | 批量属性已补评分/备注；右键批量菜单已补基础动作（收藏/用于创作/移入回收站或恢复/彻底删除/清空选择）；`selectedTray` chip 行已补（逐项移除/清空），批量成功 toast 可撤销（收藏/回收站/恢复/移动/标签/评分/备注，彻底删除除外）；右键菜单已补移动到文件夹；拖拽批量已补 | L | ✅ |
| assets | 比较 | `compare:'比较两张图片'`，正好选中 2 张图片时可用；`zoomPreview/fitPreview` | 选中正好 2 张图片时批量面板出现「比较两张图片」，打开 `AssetLibraryCompareDialog`：标题栏 + 一个共享的 `原始尺寸/适应窗口` 切换 + 关闭按钮，正文两列 `grid-cols-2`，每列可滚动、`适应窗口` 时居中缩放，下方是文件名 caption（做对比时能看清各自文件名）；卡片「更多操作」菜单也已补「比较两张图片」 | 没有叠加/差异高亮与单独缩放每侧 | S | 🟡 |
| assets | 用于创作 | 官方 `vt` 对话框：选目标项目（`assetHub.chooseProject`，有来源项目时锁定）→ 图片/视频才显示 ImportTarget（关联文档/分镜）→ `useHint` 说明 → 提交 `POST /asset-catalog/use`，body `{operationId, sourceProjectId, projectId, target?{documentId,sectionId}, assetIds[]}`，响应 `{items[{...,error?}]}`，逐项错误用 `role=status` 列表展示、全成功才关闭；失败保留原 payload（同一 `operationId` 重试即幂等）；非图片/视频显示 `copyOnlyHint` | 后端 `POST /asset-catalog/use`（项目前缀等价路由同名）：校验 operationId/projectId/assetIds，target 解析为章节并只接受 character/scene/storyboard/prop；每个素材复制进目标项目（同 content_hash 复用、已属该项目的直接复用），图片/视频再写入 `project_selected_assets` 候选；逐项 `{sourceId,assetId,added,error?}`，来源项目不符与已入回收站都给逐项错误；operationId 结果写进 `asset_catalog_operations` 表，重放返回首次响应。前端 `AssetLibraryUseDialog.tsx`：目标项目下拉（素材属项目时锁定）、图片/视频才出 ImportTarget、其余显示 copyOnlyHint、逐项结果 `role=status`、全成功才关闭、失败保留 payload 用同一 operationId 重试，文案照官方中文 | 批量面板的「用于创作」把整个选中集一次提交（对应官方 `Bt` 用 `Q` 全部选中素材），预览侧栏仍可单项提交；没有跨项目「已保存」toast；「仅保存到素材库」时不做章节校验；官方在卡片上按 `f` 打开的快捷键没做 | M | 🟡 |
| assets | 详情面板 | `basicInfo`；dimensions/duration/fileSize/format/addedAt/fileModifiedAt；`palette`/`copyColor`；`analyzing`/`retryAnalysis`；`sourceURL`；`folderLocation` + `changeFolder`；`technicalDetails`；评分；标签 chip；备注；自动保存 `saving/saved/saveFailed/unsaved/retrySave`；未选中时显示文件夹/视图属性 | `AssetLibraryMetadataEditor.tsx` 已有自动保存属性面板与主色板复制；服务端保存/扫描图片时提取最多 5 个主色并写入 `assets.colors_json`，历史素材列表按需回填；详情含来源网址、文件修改时间和文件夹路径 | 主色提取不覆盖 WebP；独立 `GET /asset-catalog/assets/{id}/analysis` 已接通前端详情（主色板、技术详情、重试分析）；未选中时文件夹/视图属性模式仍缺 | M | 🟡 |
| assets | 用途/使用状态 | `uses`、`removedUse`、`noUses`、`projectUse`、`useKinds.*`（project-reference / generation-input / generation-output / document-binding / generation-list / selected-resource） | `/references` 现在每条用途带 `id`、`kind`、`label`、`removed`：选入资源记 `selected-resource`、文档内嵌图记 `document-binding`，标题按官方 `label → resourceTitle → 文档标题 → 项目名` 取值，行内显示 `标题 · 已选资源`，被项目移除的选用行（`deleted_at` 非空，仓储改用 Unscoped 查回来）排在存活用途之后并追加 `· 已移除的用途`；活着的文档用途渲染成 `Link` 跳 `/projects?projectId=…&documentId=…`，空态文案 `尚未用于项目`，标题是 `用途（N）`；左侧「使用状态」筛选（已选用/候选/用作参考/未使用）保留 | 只产出 selected-resource 与 document-binding 两种 kind，生成参考/生成结果/生成历史三类还没有数据源；用途行只能跳到文档，不能定位到具体章节/资源卡片，也没有「恢复已移除的用途」动作 | S | 🟡 |
| assets | 重新关联/修复 | `relink`、`relinkHint`、`relinkConflict`、`repair`、`missing`；`POST /assets/{id}/relink {targetAssetId,targetRevision}` | 无 | 缺失文件的重新关联流程 | M | ❌ |
| assets | 预览 | 官方预览器是整屏弹窗：标题 + 图片专用缩放开关（`zoomPreview` 原始尺寸 / `fitPreview` 适应窗口）、左右「上一个素材/下一个素材」、方向键切换、空格关闭、失败文案 `previewFailed`、以及「打开本地目录」 | 详情面板内提供图片/视频/音频/文本预览，补上「上一个素材」「下一个素材」（禁用态跟随列表边界）与图片「原始尺寸/适应窗口」切换（换素材自动复位）；新增「全屏预览」独立整屏 Dialog：标题、上一个/下一个、图片缩放、方向键切换、空格/Esc 关闭，全屏内也可在文件夹中显示；图片失败显示「无法预览此素材」，视频/音频播放失败显示「无法播放此视频/音频」、具体原因和「重试」；见 [素材库整屏预览](../dev/asset-library-fullscreen-preview.md) | 无；全屏层不重复下载/重命名入口，仍从详情面板操作（官方预览器本身也不含这些动作） | S | ✅ |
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
| documents | 章节历史 | `section.*`：区块历史、恢复当前区块到{{version}}、仅此区块（其他区块保持不变）、恢复会写入新的整篇历史、这个区块还没有历史版本 | `DocumentSectionHistoryDialog.tsx` 按 H2 选择章节，读取历史版本内容，仅替换目标区块并保留其他区块；恢复走现有保存队列生成新的整篇历史；无历史时显示“这个区块还没有历史版本”；见 [P1 实现](../dev/p1-gap-implementation.md) | 无（官方区块级差异视图未单独做，当前为区块全文对比） | M | ✅ |
| documents | 整篇历史抽屉 | `history.*`：整篇文档/选择历史版本/恢复生成新版本/元数据变更提示/当前版本·时间/版本计数/`dirty`（等待保存完成）/`conflictDescription` | `DocumentHistoryPanel.tsx:282` 选择历史版本 combobox；`DocumentHistorySnapshot` 当前版本/历史版本 hash；恢复确认文案已有 | 缺 `historyRail`（当前 / 查看更早的 {{count}} 个版本）分组、元数据变更提示、保存中禁用文案 | S | 🟡 |
| documents | 差异视图 | `diff.*`：并列/统一布局、上一个/下一个变更、变更 {{position}} / {{count}}、阅读视图、源文件、展开 {{count}} 未变更行、无变化 | `DocumentHistoryDiff.tsx` 支持 parallel + reading | 缺布局切换按钮组、变更导航与计数、展开未变更行 | S | 🟡 |
| documents | 批注 | 结构：`WritingWorkspace-D5-aetNc.js` 的 `comments.*`；正文/悬空与交给 Agent 同行，正文批注 `overflow-hidden` 按锚点布局；可见：用户提供 0.1.17 截图 | `CommentsGutter` 顶部分类/提交、宽批注区与正文同底色、卡片随锚点滚动，批注区滚轮驱动正文；按完整可见文本匹配跨格式/跨段引用，真正删除的引用保留悬空；`WritingEditor` 在编辑器句柄更新时重新注册，点击批注选中全文引用；本地浏览器：现有 6 条显示正文 4/悬空 2，滚动 180px 两侧同移，点击选区及打开 Drami 保留 documentId 已验证；截图 `.cache/parity/drami-dock-review/comments-layout-fixed.png`、`comments-selection-fixed.png`；相关 35 测试及 lint/format/build 通过 | 官方拖动调整栏宽、密集批注折叠仍未实现；未重新运行官方实例验证 | S | 🟡 |
| documents | 正文内查找 | 文档搜索：`搜索正文`、上一个/下一个匹配、第 {{position}} 个匹配共 {{total}} 个、没有匹配结果、Escape 关闭 | `DocumentFindBar.tsx` + `WritingEditor`：Ctrl/Cmd+F 打开，上/下一个匹配与计数，Enter/Shift+Enter 导航，Escape 关闭；编辑器句柄按文本节点定位并滚动选区；见 [P1 实现](../dev/p1-gap-implementation.md) | 无 | S | ✅ |
| documents | 全局文档搜索 | `search.*`：搜索{{scope}}文档、所有项目/当前项目、最近文档/最近更新、标题匹配/正文匹配、找到 {{count}} 个匹配、部分项目文档加载失败 | `ProjectDocumentSearchDialog.tsx`：当前项目用 store、其他项目并发加载；标题/正文匹配、最近更新、匹配计数；部分项目失败保留其余结果并提示；见 [P1 实现](../dev/p1-gap-implementation.md) | 仍是前端按项目加载后检索，未做服务端全文索引 | M | ✅ |
| documents | 资源预览栏 | `resourcePreview`：批量操作、`「{{title}}」还没有可生成的资源`、打开项目后预览文档生成的资源、调整资源预览宽度 | 分镜栏保留；角色/场景/道具新增图片结果栏，保持现有项目 UI，直接在正文格式工具栏追加全选/批量生成（无需先开资源栏），预览支持候选/主图/重生成与段落关联线，主图可在外部取消并与弹窗同步，见 [资源模型](DOCUMENT-RESOURCE-MODEL.md#2026-10-21文档-h2-批量图片-p0-与原型接线) | 仍缺拖拽调宽；真实供应商出图未实测；2026-10-27 已接段落正文自动参考、主图+附加参考组和多图管理；副图弹窗改为「主图／已选副图／未选择素材」三段，支持素材库和上传，旧 section id 按唯一标题回退；2026-10-28 副图改为图片右上角灰色「主图／副图」徽标同入口，已选缩略图沿右缘竖排，弹窗主/副图预览统一 80px（未真实供应商验收） | S | 🟡 |
| documents | 分镜同步轨道 | `tracks`：画面/旁白/字幕/音乐/素材 + 各自空态；`groupCount:{{count}} 个组 · {{duration}}`；折叠/展开分镜同步面板 | `StoryboardTimelinePanel.tsx:41-62` 5 轨齐全，空态文案与官方一致 | 音乐轨道标签写"背景音乐"，官方为"音乐"；缺分组计数与折叠按钮 | S | 🟡 |
| documents | 区块生成入口 | `章节音频`/`章节视频`；audio/video 生成弹窗的 `source`：文章语音 / 文章视频 / 文章生成 / 文章文本 | `DocumentSectionGenerator.tsx` + `GenerationModalShell.tsx`；按用户要求，H2 图片菜单仅角色／场景／道具显示，剧本／分镜／资料隐藏，见 [类别接线](DOCUMENT-RESOURCE-MODEL.md#2026-10-21h2-图片菜单按文档类别开放) | 核对四种 source 文案与弹窗标题 | S | 🟡 |
| documents | 目录模式操作 | `directory.actions`：变更类型/新建子文件夹/重命名/删除/在文件管理器中展示；删除文件夹时子项上移；删除含 {{count}} 篇子文档需二次确认 | `lib/folder-actions.ts`、`lib/categories.ts`、侧栏目录模式 | 缺"变更类型"、删除文件夹"子项上移至上一级"提示文案 | S | 🟡 |
| documents | @提及与章节生成 | `document-mention` / `mention-resolver` / `mention-section-*` chunk | `lib/mention-suggestion.ts`、`lib/mention-resolver.ts`、`MentionSectionCreateDialog`、`MentionSectionTargetDialog` 全部已有 | 无 | - | ✅ |
| documents | 保存队列与冲突 | `window.saveConflict`、`window.saveFailed` | `DocumentStateSync`、`DocumentConflictNotice`、`stores/document-save-queue.ts`；冲突/恢复提示已移入正文顶部正常布局，不再与底部 Drami 重叠，浏览器 2040/960 宽核对；恢复读取显示实际 HTTP 错误与加载状态，超时保留原稿并允许重试；补齐恢复生命周期：安全载入后标记来源快照已处理；正文、元数据和既有评论已被保存的旧稿自动归档；可手动保留当前正文并归档旧稿，原副本保留，新修改仍提示；恢复/保存/仓储 60 条测试及 lint/format/build 通过；浏览器两窗口和再次刷新均无旧稿提示，证据 `.cache/parity/drami-dock-review/recovery-lifecycle-fixed.png` | 无 | - | ✅ |
| documents | 文档自动化流水线（写→出图→分镜→出片） | 官方无对应功能，本项目扩展 | 技能 document-automation 四环节 + 服务端 internal/service/automation（pipeline/engine/http_executor）+ cmd/automation-run；前端 utomation-stages.ts / section-automation-run.ts 只由任务派生运行视图。实测链路（2026-10-23）：后端带 SUB2API_API_KEY 启动后，app 内 dsh agent 可正常读写文档；EP001 五份文档（剧本 9 场 / 角色 5 / 场景 4 / 道具 7 / 分镜 9 组）已产出并带完整 section 锚点，见 [交接](docs/dev/handoff-document-automation-skills.md) | ① 未设凭据时 agent 整轮失败（MISSING_CREDENTIAL），~/.dsh/.credentials.yaml 的 
efs 对 headless 不生效；（2026-10-30 已解决：适配器按 provider 选择可用 route，默认 route 无凭据时自动回退并写明跳过谁，见 [DSH 后端](docs/dev/dsh-agent-backend.md)「provider 回退」一节）② 单轮输出约 1000 字即截断，需二次「续写」提示；③ 长轮次后 workspace 全接口死锁，只能重启后端；④ H3 变体层级仍被后端静默丢弃（levelDocumentResourceSections 只认 H2） | M | 🟡 |
| documents | 三种交互模式与生成前置（全自动／半自动／引导式） | 官方无对应功能，本项目扩展 | Plus 1.11.11 按角色、场景、道具及画面格式分批确认追加提示词；新建创作的选择与授权见[交互契约](../../skillpack/drama-plus/references/interaction-modes.md)，历史背景见[交互模式与生成前置](../skill-research/10-交互模式与生成前置-2026-10-29.md) | 有 @ 依赖的图片仍须等待前置图后分批提交；真实模型会话待验证 | M | 🟡 |
| documents | 通用 SOP 计划与验收（扩展） | 用户要求按交付物保存目标、进度和验收并支持续作 | 内置 `/sop`、会话开关与 Plus 1.11.9 分别登记角色与分镜文本；程序对账交付、状态、证据和文件；[设计边界](../skill-research/16-sop-task-records.md) | 真实模型中断续作及桌面打包待验证；会话开关仅保存在本机，程序不能证明内容质量 | M | 🟡 |
| settings | Plus 分镜规格与结构保护（扩展） | 用户要求默认横屏、指定段长、台词预算及原结构保留 | Plus 1.11.13 已导入，在原格式内细化首次分镜；保留主视频助手，增强剧情适配补充条目，见[内容细化](../dev/generation-prompt-optimize-instructions.md)。画幅、新稿时长及旧稿保护仍按原[格式契约](../../skillpack/drama-plus/references/format-contract.md) | 实际路由与生成表单仍需核对；结构及导入测试通过，未做真实模型验证 | M | 🟡 |
| settings | 多平台创作口径（扩展） | 用户要求区分平台赛道与内容形态，创作全程沿用选择 | Plus 1.11.14 已导入并引用 `creation-kernel`，选择卡、立项、续作与开场声画规则见[交互契约](../../skillpack/drama-plus/references/interaction-modes.md)；默认技能源码已更新 | 当前服务内置 `creation-kernel` 仍为旧版，需更新宿主；真实模型联网、卡片、首秒声音及跨阶段续作尚待验证 | M | 🟡 |

**已对齐**：正文/时间轴双视图、评论栏与资源栏开关、整篇历史与并排差异、章节历史与区块恢复、正文内查找、全局文档搜索、@提及解析、章节生成引用、保存队列与冲突提示、批注正文/悬空分类、文档 6 类型。

---

<a id="episode"></a>
## episode：剧集与剪辑

官方证据：`episode-D7cmY_MY.js`、`GenerationHistory-*.js`、`JianyingDraftPanel-DXNEnHGV.js`、`srt-parser-yw0KTlPU.js`，以及 `i18n-C-qwNjMx.js` 的 `workbench` / `export` / `previewError` / `frameCapture` / `tracks` 命名空间。我们的实现在 `apps/workspace/src/domains/episode`（50 个源文件）。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| episode | 剪辑工作台布局 | `title:剪辑工作台`、`close:关闭剪辑工作台`；素材区 / 预览 / 时间轴 / 检查器四区 | `EpisodeNLEWorkbench.tsx`：`剪辑素材区`、`剪辑预览`、`剪辑时间轴`、`片段检查器`、`片段参数` aria 齐全 | 无 | - | ✅ |
| episode | 撤销/重做 | `undoTimeline` / `redoTimeline` | `EpisodeNLEWorkbench.tsx:191/207` 撤销/重做 | 无 | - | ✅ |
| episode | 分割片段 | `splitClip:分割片段` | `nle-editing.ts` 的 `splitNLEClip` 校验切点、按速度继承源时间并保留总时长；工作台工具栏与 `EpisodeNLEWorkbench` 播放头分割已接；见 [P1 实现](../dev/p1-gap-implementation.md) | 无 | M | ✅ |
| episode | 吸附 | `snap:吸附`（开关） | `snapTimelineTime` + `timelineSnapPoints` 对齐播放头、片段起止与画幅边界；工作台“吸附”开关控制时间轴点击与分割落点 | 无 | S | ✅ |
| episode | 恢复原始时长 | 用户 2026-10-28：10s 视频拉伸/缩短后快速恢复原状 | 新增 `restoreNLEClipSource` 纯函数和工作台“恢复原始时长”按钮：保留片段当前 `start` 与其他 edit 参数，重置 `sourceIn=0`、`speed=1`、`end=start+素材原始时长`，视频轨后续片段按既有规则 ripple；视频用素材 `durationSeconds`，音频支持原生 metadata，时长未知时禁用并提示；恢复进入撤销栈；见 [恢复片段原始时长](../dev/episode-restore-source-duration.md) | 需要素材原始时长元数据；对分割片段会恢复整段素材，不保留分割段起点 | S | ✅ |
| episode | 剪辑快捷键 | 剪映时间线常用键盘操作（本次按桌面剪辑习惯补齐） | `EpisodeNLEWorkbench` 新增 `Delete/Backspace` 删除、`Ctrl/Cmd+D` 创建副本、`Ctrl/Cmd+Z` 撤销、`Ctrl/Cmd+Shift+Z`/`Ctrl+Y` 重做；输入框/下拉框/contenteditable 和弹窗打开时不拦截；复用现有 `removeNLEClip`/`duplicateNLEClip`/undo/redo，按钮与快捷键共用逻辑，并补 `aria-keyshortcuts` 和时间轴提示；全局 `Space` 播放/暂停、`←/→` 逐帧通过 `EpisodeNLEPlayerHandle` 调用播放器，播放器聚焦时跳过全局监听；见 [剪辑工作台键盘快捷键](../dev/episode-keyboard-shortcuts.md) | 快捷键不可自定义；播放器聚焦时 Space/方向键由播放器自身处理 | S | ✅ |
| episode | 时间轴拖拽/裁剪 | 剪映式视频片段拖动排序与两侧裁剪（官方工作台未提供显式按钮文案，按剪映交互补齐） | `EpisodeNLEWorkbench.tsx` 视频轨片段支持 pointer 拖动重排：`moveNLEClip` 按目标中心点重排并重排整条视频轨，保持连续、其他轨绝对时间不变；左右边缘 handle 做 ripple 裁剪：`replaceNLEClip` 缩短片段并左移后续片段，左裁推进 `sourceIn`，30fps 对齐；删除视频片段走 `removeNLEClip` 的 ripple delete，剩余片段从 0 重新连续排布，工作台检查器已开放视频删除入口；创建副本走 `duplicateNLEClip`，视频副本插在原片段后并 ripple 后续片段，字幕/音频副本接在原片段结束处并生成唯一 id；字幕/音频轨支持 `slideNLEClip` 按住拖动平移时间、保持时长，并用 `trimNLEClip` 两侧原地裁剪（不 ripple，音频左裁推进 `sourceIn`）；字幕片段还可在字幕区用“移动片段”选择器或直接上下拖拽跨字幕轨搬移（`moveNLEClipToTrack`，保持时间/内容/样式）；音频片段同样用 `moveNLEClipToTrack` 在旁白/音乐轨之间上下拖拽搬移，保持时间、内容和音频数据；吸附开启时裁剪/平移按 `timelineSnapPoints` 吸附并显示 `.nle-snap-guide` 竖线；回归 `nle-editing.test.ts`、`EpisodeNLEWorkbench.test.tsx`，见 [时间轴拖拽、裁剪与字幕/音频移动裁剪](../dev/episode-timeline-editing.md) | 视频轨支持排序/裁剪/删除/创建副本和吸附参考线；可新增空视频轨并把视频片段跨轨搬移，搬移保持绝对时间、目标区间占用时明确报错；播放、预检、成片导出和剪映草稿均合并所有视频轨并按时间排序，导出仍要求全局视频片段连续；真实浏览器尚未复测多轨完整流程 | M | 🟡 |
| episode | 音频淡入/淡出 | 剪映式音频包络（按剪映交互补齐；官方 0.1.17 工作台未提供显式文案） | 检查器音频片段和视频“音频”面板新增淡入/淡出秒数（0..片段时长，两者之和不超过时长）；预览用 `nleFadeGain` + Web Audio 实时包络，视频原声和外部音轨同步；后端 `TimelineClipEditRecord.FadeIn/FadeOut` 透传，FFmpeg 在 `volume` 后插入 `afade`（淡出起点 = 片段时长 - 淡出），覆盖视频原声和外部音轨；音频轨和视频轨片段顶部圆点均可拖拽调整淡入/淡出，按轨道像素宽度换算秒数并实时显示渐变区域；剪映草稿导出在 `common_keyframes` 写 `KFTypeVolume` 音量关键帧，视频原声和独立音轨同步；见 [音频淡入/淡出](../dev/episode-audio-fade.md) | 只支持线性淡入/淡出；视频/音频轨都已支持时间轴拖拽手柄；剪映草稿写线性音量关键帧，不支持曲线 | M | ✅ |
| episode | 时间轴缩放 | 剪映时间轴缩放交互（本次按剪映习惯补齐） | 时间轴顶部提供 1x–4x 滑杆和 `−/+` 按钮，按容器实测宽度放大轨道；支持 Ctrl/Cmd+滚轮和触控板捏合缩放并阻止页面缩放；滚轮以指针所在时间位置为锚点重算 `scrollLeft`，倍率写入 `localStorage` 的 `nle-timeline-zoom.v1` 并在重开时恢复；标尺、片段、播放头、吸附线、拖拽换算共用同一实际宽度，缩放不写 episode；独立 `EpisodeTimelineView` 片段条顶部也增加“片段条缩放”下拉（`fit/50/100/150`，复用自身 `zoom` store）；见 [时间轴缩放](../dev/episode-timeline-zoom.md) | 独立 `EpisodeTimelineView` 片段条已有缩放选择，但 NLE 1x–4x 与片段条是不同尺度；NLE 按钮/滑杆按视口中心锚定，滚轮按指针锚定 | S | ✅ |
| episode | 逐帧 | `nextFrame:下一帧` / `previousFrame:上一帧` | `EpisodeNLEPlayer` 增加上一帧/下一帧按钮，按 30fps 步进；播放器聚焦时支持方向键逐帧、空格播放/暂停 | 无 | S | ✅ |
| episode | 素材视图/筛选 | `viewAssets:素材视图`、`filterAssets:筛选素材` | 素材区在分类 tab + 搜索上新增网格/列表视图，以及素材/音频的“全部素材/已使用/未使用”筛选；素材 tab 再补“全部类型/视频/图片”类型筛选和“全部来源/本地导入/AI 生成/其他来源”来源筛选；素材/音频还支持“≥3/≥4/5 星”评分筛选、“仅看收藏”和“全部文件夹/未归档/具体文件夹”筛选，文件夹列表当前项目来自 `getLibraryFolders`，跨项目时用 `summarizeAssetFolderLoads` 合并成功请求的文件夹（`allFolders`）并保留失败项目名，筛选栏显示“部分文件夹未加载（N）：项目名”和重试按钮，失败项目仍可按项目筛选且不阻断其它项目；新增“当前项目/全部项目/指定项目”项目筛选，打开工作台时并行加载全局素材、项目名和各项目文件夹，默认仍为当前项目；见 [素材视图与筛选](../dev/episode-asset-view-filter.md) | 官方筛选维度和入口位置仍需运行核对；跨项目文件夹需逐项目请求；失败项目的文件夹选项在重试成功前仍暂缺；已删除文件夹的历史 `folderId` 不显示但可保留在“全部文件夹” | S | 🟡 |
| episode | 素材全屏预览 | 剪映式素材大图查看（本次按剪辑工作台交互补齐；官方 0.1.17 工作台素材区为内嵌预览） | 选中图片/视频/音频后，素材详情预览标题栏出现“全屏预览”；固定全屏层显示文件名、`N / M`、上一个/下一个/关闭，左右方向键按当前筛选列表切换，空格/Esc 关闭且不关闭工作台；媒体渲染抽成 `AssetMediaPreview`，内嵌与全屏共用；新增图片/视频 50%–300% 缩放、适应窗口/原始尺寸切换和下载当前素材；见 [工作台素材全屏预览](../dev/episode-asset-preview.md) | 只覆盖工作台素材区，不是全局素材库详情的整屏预览；缩放暂不支持拖拽平移/双指手势；原始尺寸下需滚动查看；列表随当前筛选 | S | ✅ |
| episode | 生成剪辑方案 | `generatePlan:生成剪辑方案`；`previewProposal:预览{{label}}`、`apply:应用{{label}}`、`applyAll:全部应用`、`undoApply:取消应用{{label}}` | `lib/nle-edit-plan.ts` 本地规则生成方案：统一字幕样式、删除空字幕、压缩字幕停顿，并覆盖所有字幕轨；新增“统一音频淡入淡出”，按 0.12 秒（短片段半时长封顶）写入旁白/音乐片段现有 `edit.fadeIn/fadeOut`；新增“旁白自动闪避”，把与旁白重叠且音量高于 35% 的音乐片段降到 35%，复用现有 `edit.volume`；新增“压缩长镜头”，可在 Drami 面板选择 2/3/4/5 秒节奏（默认 4 秒），把超过阈值的视频镜头右裁到阈值并 ripple，保留镜头起点；工作台 Drami 面板支持生成、预览跳转、逐项应用/取消应用、全部应用，应用走统一 `change()` 撤销栈；新增 `nle-edit-plan-assistant.ts`，把本地候选交给 `/generation/text/complete` 只做筛选/排序，返回整体说明和逐项理由，非法/超时响应保留本地方案；见 [Drami 本地剪辑方案](../dev/episode-drami-edit-plan.md) | 未接 agent 会话；模型只读取时间线统计和候选描述，不读画面；方案覆盖字幕、音频淡入淡出、旁白音量闪避和长镜头按所选 2/3/4/5 秒右裁（默认 4 秒），未规划真实镜头选择/画面节奏；取消应用使用内存快照，应用后若有其它编辑会拒绝回滚并提示全局撤销；官方 0.1.17 自身为静态提案演示 | M | 🟡 |
| episode | Drami 剪辑指令 | `command:Drami 剪辑指令`、`name:Drami 剪辑助手`、`readStoryboards:已读取 {{count}} 个分镜`、`defaultPrompt` | 工作台预览区已有 `Drami 剪辑助手` 输入框、`已读取 N 个分镜`、`生成剪辑方案` 和方案卡；已接 `/generation/text/complete`：本地先生成候选，模型只从候选 id 白名单中筛选/排序并返回 `summary` 与逐项 `reason`，严格 JSON 解析失败、超时或未知 id 回退本地规则；模型结果只存在组件内存，应用仍走 `change()`；见 [Drami 本地剪辑方案](../dev/episode-drami-edit-plan.md) | 单轮文本补全而非 agent 会话；不读取视频画面，不能做真实镜头选择/画面节奏分析；模型不可用时仅本地规则 | L | 🟡 |
| episode | 导出（视频 + 剪映） | `exportAll:导出全部分镜`、`exportAllTitle`、`exportJianying:导出剪映草稿`、`savedCount:已保存 {{count}} 个视频`、`skippedCount:跳过 {{count}} 个未生成分镜`、`partial`、`failedCount` | `EpisodeTimelineView` 已有“导出全部分镜”：选择目录后逐条保存已生成分镜的 `videoUrl`，并提示跳过/失败数；工作台工具栏新增同名入口，复用同一个 handler（未保存时禁用），两个入口导出中显示 `n/total` 逐项进度；另新增“打包分镜 ZIP”，`lib/zip.ts` 生成 store-only ZIP 并通过单个下载交付，支持 UTF-8 文件名和重名去重；工作台“导出成片”：`EpisodeNLEVideoExportDialog` → `POST /workspace/episodes/:documentId/export.mp4`，按当前（含未保存）时间线渲染 H.264/AAC MP4；实测单段 4.096s、双段拼接 8.192s，末尾未生成片段跳过并提示；见 [成片导出与自动保存](../dev/episode-video-export-and-autosave.md) | ZIP 在浏览器内存中组装，超大合集受内存限制；批量导出仍使用已保存 episode；1080p 按画幅输出 | M | ✅ |
| episode | 剪映导出前置校验 | `jianyingFolderMissing`（→设置里选草稿文件夹）、`jianyingNoClips`、`noVideos`、`exists`（同名草稿已存在）、`unsupported`（非本地素材无法写入） | `EpisodeNLEExportDialog.tsx` 已补客户端预检：目录空、无片段、无已生成视频、未生成分镜、非本地视频/音频素材；同名草稿可勾选“覆盖同名草稿”，409 与 unsupported 映射精确文案；回归 `EpisodeNLEExportDialog.test.tsx`，见 [剪映导出前置校验](../dev/episode-jianying-preflight.md) | 字幕轨是纯文本无本地媒体；草稿目录可写性与真实 409 仍由服务端最终判定 | S | ✅ |
| episode | 预览失败态 | `previewError.title:预览播放失败`、`description`、`notReady:预览播放器尚未准备好` | `EpisodeNLEPlayer` 在视频错误时显示覆盖层“预览播放失败”、说明与“重试”；无片段时显示“预览播放器尚未准备好”；截帧复用同一播放源 | 无 | S | ✅ |
| episode | 连续预览 | `workbench.actions.playPreview`（官方 0.1.17 工作台为静态预览，未接真实视频；此行为按剪映式时间轴连播补齐） | `EpisodeNLEPlayer` 按视频轨顺序自动接播：第一段原生 `ended` 后直接把播放头落到下一条可用片段，不等中间未生成槽位；RAF 不再用已结束素材覆盖片段边界，并预加载下一条成片；播完最后一个可预览片段正常停住，不再进入空槽报“缺少媒体”。回归 `EpisodeNLEPlayer.test.tsx` 两例，见 [连播说明](../dev/episode-preview-playback.md) | 槽位时长大于成片真实时长时，播放头会跳到下一片段起点；成片真实时长尚未回写时间轴（数据源问题） | S | ✅ |
| episode | 字幕样式预设 | 剪映文字模板/字幕样式预设（本次按常用样式补齐） | 新增 `caption-style-presets.ts` 单一数据源：清爽白字、黄黑强调、黑底白字、顶部注释；`EpisodeNLECaptionInspector` 提供“字幕预设”按钮组，点击只填入当前字幕草稿，继续由“应用字幕”统一校验/落盘；新增“应用样式到本轨”，通过 `applyCaptionStyleToTrack` 把当前样式批量写入当前字幕轨全部片段，保留文字/时间并进入撤销栈；新增“应用到同语言字幕轨”，通过 `applyCaptionStyleToLanguage` 把当前样式写入所有相同 `language` 字幕轨，未设置语言时禁用；预设沿用 `TimelineCaptionStyle` 现有字段，旧数据兼容；见 [字幕样式预设](../dev/episode-caption-style-presets.md) | 只有基础静态样式，不含花字/动画/商用字体；批量应用支持当前字幕轨和同语言字幕轨；不持久化自定义预设 | S | ✅ |
| episode | 字幕 | `tracks.caption:字幕`、`captionEmpty:未填写对白字幕`；SRT 解析在 `srt-parser-*.js` | `EpisodeNLECaptionInspector.tsx` 有片段字幕编辑，并新增字幕字号/颜色/位置/预设字体/描边/背景（可选 `captionStyle`，预览和 FFmpeg 成片同步）；工作台字幕区新增“导入 SRT / 导出 SRT”：支持 BOM、CRLF、可选序号、逗号/点毫秒和多行文本，导入追加到当前字幕轨，导出当前字幕轨；新增“新增字幕轨”与字幕轨选择器，`addCaptionTrack` 创建独立空轨、`addNLEClip` 支持指定 `trackId`，可分别维护双语/多版本字幕，选中片段后可用“移动片段”选择器或上下拖拽跨字幕轨搬移；新增“复制字幕轨”，`duplicateCaptionTrack` 复制当前轨全部 cue 的时间、文本、状态、样式和语言标记，插入源轨后并生成独立 track/cue id，复制后自动选中新轨；新增“翻译字幕”：选择目标语言后调用 `/generation/text/complete` 复用已配置文本模型，严格解析 JSON 并创建独立目标语言轨，翻译期间源轨变化会拒绝应用；字幕轨新增可选 `language` 语言标记（中文/英文/日文/韩文/西班牙文/法文），随草稿保存并在 SRT 文件名体现；重叠字幕由 `captionLaneMap` 自动分 lane 显示；回归 `srt-captions.test.ts`、`caption-layout.test.ts`、`EpisodeNLEWorkbench.test.tsx`，见 [SRT 字幕导入导出](../dev/episode-srt-captions.md)、[字幕自动翻译](../dev/episode-caption-translation.md)、[字幕按语言批量样式](../dev/episode-caption-language-style.md)、[字幕新增样式继承](../dev/episode-caption-style-inheritance.md) | 字幕样式已覆盖字号/颜色/位置/预设字体/描边/背景；字幕轨可选 `captionStyle` 默认样式，空轨可先设“默认样式”，新增/导入字幕优先使用轨默认、无默认时继承最近字幕；“应用样式到本轨/同语言”同步轨默认；后端 `TimelineTrackRecord.CaptionStyle` 保留；支持多字幕轨、语言标记、整轨复制、自动翻译、按语言批量套用样式、下拉/拖拽跨轨移动和新增字幕自动继承；选择轨样式预设会同步本轨已有字幕并作为新增默认；重叠字幕在时间轴由 `captionLaneMap` 分 lane；预览按每条字幕 `position` 分组到顶/中/底容器，同一位置的多条字幕共用容器并按轨道顺序纵向堆叠（`display:flex` + 4px gap），预览偏移不写回 episode | 同一位置固定纵向堆叠，不支持只显示当前轨或自定义错开；未做浏览器像素核对 | M | 🟡 |
| episode | 截帧 | `frameCapture`：截取视频画面、保存首帧/尾帧、快捷截取（不定位直接入库）、拖动时间轴选帧、截帧时间输入 | 共享 `FrameCaptureDialog`：视频预览、时间轴滑杆/时间输入、首帧/上一帧/下一帧/尾帧、保存当前帧到素材库；工作台工具栏“截帧”按播放头定位；见 [P1 实现](../dev/p1-gap-implementation.md) | 无 | M | ✅ |
| episode | 保存草稿 | `saveDraft:保存草稿`、`save.*`（保存失败/文件已保存/视频素材保存失败） | `EpisodeNLEWorkbench` 保留手动“保存草稿”，并新增 1.2s 防抖自动保存；保存成功只记录实际提交的时间线快照，失败后停止自动重试、保留编辑并提示，手动保存可恢复；回归 `EpisodeNLEWorkbench.test.tsx`，见 [成片导出与自动保存](../dev/episode-video-export-and-autosave.md) | 失败提示已接；无需额外保存入口 | S | ✅ |
| episode | 分镜同步面板 | `分镜同步` 5 轨 + `groupCount` + 折叠/展开 | `StoryboardTimelinePanel` 已有 | 同 documents 分镜同步行 | - | ✅ |
| episode | 片段颜色调整 | 剪映式片段“调节”：亮度、对比度、饱和度、色温（本次按剪映调节面板补齐；官方 0.1.17 工作台未提供显式文案） | 视频检查器“画面”面板新增亮度/对比度/饱和度/色温数值（亮度等 0.1–2.0，色温 0.5–1.5，默认均 1.0）；预览用 CSS filter 和冷暖色遮罩，FFmpeg 成片在旋转后追加 `eq` 与 `colorbalance`；`TimelineClipEdit` 新增可选字段，旧数据按中性值 1.0 读取，服务端 `TimelineClipEditRecord` 透传并在导出前归一零值；剪映草稿导出通过 `common_keyframes` 写入亮度/对比度/饱和度/色温关键帧；见 [片段颜色调整](../dev/episode-color-adjustment.md) | 仅视频轨画面；不含高光/阴影/曲线/HSL/LUT；色温已接前端检查器/预览遮罩/FFmpeg `colorbalance`/剪映 `KFTypeTemperature`，剪映桌面需复验；CSS、FFmpeg 与剪映调节的视觉结果可能有轻微差异 | S | 🟡 |
| episode | 剪映字幕样式导出 | 剪映草稿字幕文字样式（本次按剪映草稿 schema 补齐；官方 0.1.17 工作台未提供字幕样式入口） | `packages/jianyingdraft` 的 `Caption` 新增可选 `Style`：字号按 38px→8.0 近似缩放，颜色写入 `text_color` 和 content fill，位置写入 transform.y（top .8 / center 0 / bottom -.8），描边写入 `border_width` / `border_color` 和 content strokes，背景写入 `background_color` / `background_alpha`；服务端 `export_audio.go` 把 `TimelineCaptionStyleRecord` 映射到草稿；无样式时保持原白字 8.0 / 黑描边 .08 / 底部外观；见 [剪映字幕样式导出](../dev/episode-jianying-caption-style.md) | 字体族未映射（使用剪映默认字体）；未做花字/动画/商用字体；字号为 1080p 近似比例，schema 需用真实剪映桌面打开复验；只覆盖字幕文字，不影响视频/音频样式 | S | 🟡 |

**已对齐**：NLE 三栏工作台、撤销/重做、分割片段、吸附、逐帧、素材区搜索与分类、片段检查器、音频目标轨道、画幅切换、预览失败态与重试、连续预览、截帧、成片 MP4 导出、自动保存、剪映草稿导出主链路、分镜同步轨道、片段条播放/定位/生成。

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
| generation | 历史操作菜单 | `history.actions`：取消生成、截取画面、复制/使用提示词、删除、派生、下载、编辑、预览、从素材库中选择 | 已有派生/提示词/下载/预览；视频结果通过共享 `FrameCaptureDialog` 截帧并写入素材库；视频普通生成列表补齐素材库卡片，空列表及已有结果时均可导入，沿用真实素材上传/加入历史/选用契约 | 图片入口的素材库卡片尚未接入 | M | 🟡 |
| generation | 选入/取消选入 | `selectImage/selectVideo/selectAudio/selectResult` + `cancel*` | `GenerationImagePreviewSlider.tsx:55` 选入/取消选入 | 无 | - | ✅ |
| generation | 生成通知 | `/generation/notifications`(GET)、`/read`、`/events`；`title:生成通知`、`{{count}} 条未读`、`全部已读`、`empty:生成完成后会显示在这里` | `GenerationNotificationSync` + `GenerationNotificationButton`；server 侧 `routes.go:461-486` 已有三组通知路由 | 缺未读数徽标与"全部已读"，SSE 断点需核对；2026-10-28 Agent 单张/批量提交自动按 documentId+sectionId 合成通知目标，逐张完成都进通知中心；聊天内批量进度卡轮询批次任务、跨文档可见；缓存失败保留远程地址兜底（见 [资源模型](DOCUMENT-RESOURCE-MODEL.md#2026-10-28agent-批量逐张通知与跨文档进度)） | S | 🟡 |
| generation | 生成弹窗入口与标题 | `MediaGenerationDialog-C_wPklEs.js`：视频普通生成显示素材库卡片、视频工作台抽屉；父层 rightPane 在普通/工作流模式下共用 | 视频工作台支持同文档分镜切换；图片弹窗新增同文档资源切换和会话草稿，见 [资源卡与图片工作台](DOCUMENT-RESOURCE-MODEL.md#2026-10-31资源卡与图片生成工作台) | 图片工作台生成中切换仍需端到端回归；音频入口与工具栏布局待核对 | M | 🟡 |
| generation | 素材库选择对话框 | `materialDialog`：按 kind 上传/搜索/空态、selectedCount；普通生成确认为“加入生成列表”，工作流节点确认为选用素材 | 视频普通生成由列表卡片打开，确认加入列表后再选入分镜；工作流节点复用素材库选择；实测本地视频导入和选入持久化 | 缺官方素材库范围选择/排序筛选及镜头设计入口；其他 kind 文案需核对 | M | 🟡 |
| generation | 生成参数控件 | `dialogs`：`count`生成数量、`primary/secondary`（其他设置）、`reference`（使用参考素材/参考图）、`voice`音色（全部/收藏 + 年龄/性别/语言/音色风格） | `BatchGenerationSettingsDialog`、`ReferenceSelectionDialog`、`MediaGenerationDialogs.tsx:233-660` 音色选择（收藏持久化 `generation.minimax.voiceFavorites`） | 无 | - | ✅ |
| generation | 提示词操作 | `moreActions`：`copyPrompt`、`documentation`模型文档、`importPrompt`（覆盖并导入/替换当前编辑器提示词/禁用/无提示词/已一致/标题） | `PromptEditor` + `PromptOptimizeControl`；支持优化历史，批量设置可单独追加自由文本，见[优化与追加](../adr/0008-prompt-optimize-single-reference-with-append.md) | 缺"导入提示词（覆盖确认）"与"模型文档"链接；选中视频与其提示词的关联仍待完成 | S | 🟡 |
| generation | 生成设置表单 | `GenerationSettingsForm` + 模型/版本/供应商、`modelPicker`：ComfyUI 实例 / ComfyUI 工作流 / HyperFrames 模板 | `GenerationSettingsForm.tsx`(28KB) + `useGenerationSettingsForm.ts`(30KB) + `GenerationModelRoutePicker` | 缺 comfyInstance / comfyWorkflow / hyperFramesTemplate 三类选择器 | M | 🟡 |
| generation | 模型与技能包默认沿用上次选择（10/31，本项目扩展） | 官方无对应能力（每次打开回目录默认模型，优化技能包不记忆）；用户要求「优化提示词/视频等选择框默认上一次用过的」 | `lib/last-used-model.ts` 按 purpose 记 id 到 `mediago.generation.last-used-models.v1`（image/text/video/audio/prompt-optimize/prompt-pack，Codex 用 `codex` 哨兵）；点选即写，读取时先和当前 catalog/技能包列表对一遍；`preferredRoute` 与 `firstUsableRoute` 末位兜底、`defaultPromptOptimizeModelOption` 统一优化模型默认、技能包在工作台浮层/批量设置/Agent 表单默认上次。优先级不变：显式保存值 > 上下文 > 批量设置 > 项目偏好 > 上次使用 > 目录默认；DSH 换供应商后旧 id 自动回落。见 [总默认](../dev/last-used-model-default.md) | 只记模型/技能包不记参数；本机浏览器级、不跟账号同步；优化模型左栏点一下只换右栏、不选中也不关，选中仍点右栏模型，关闭只由选模型或点浮层外面触发；右栏标题带供应商名，修掉打开时自动聚焦把预览列抢到第一家；未做浏览器端到端实测 | M | ✅ |
| generation | 生成预设（扩展） | `modelPreset:生成预设`、`unavailableModel`、`chooseModel:选择预设模型`、`clearPreset`、`presetNotConfigured`、`optionalPreset`、`catalogError`（官方仅有创作节点“预设模型”，无用户自定义模型+参数预设） | `GenerationPresetPicker` + `generation-presets.ts` + 服务端 `generation_presets`：保存整表单快照、应用回填、删除、同名覆盖；按**项目 + 图片/视频**持久化，项目内角色/场景/道具/分镜共享；生成设置本身按资源类型隔离（`settingsByCategory`），角色改动不影响道具；旧 localStorage 预设不再自动导入，避免删除后被旧数据回灌；见 [P1 实现](../dev/p1-gap-implementation.md) | 扩展功能，非官方对齐项；preset payload 为宽松 JSON 快照，后续表单增删字段可兼容 | M | ✅ |
| generation | 文档资源批量生成 | `documentResources`：`batchGenerate:批量生成`、全选/清空、按类型空态、卡片主图与预览 nth、状态 pending/failed/completed | 已接 H2 图片 P0：正文勾选、记忆设置直接提交、分页版本、主图、部分失败与超时保护，见 [资源模型](DOCUMENT-RESOURCE-MODEL.md#2026-10-21文档-h2-批量图片-p0-与原型接线)；2026-10-30 `/generation/batches` 改为异步持久批次（受理即返回 `queued`，服务端按波次优化+提交，优化失败降级用原提示词），见 [异步批次设计](ASYNC-GENERATION-BATCH.md)；Agent 批次可由服务端从确认快照组装。批次可配置并发，重启后暂停未提交项，Agent 进度卡可继续 | H3、定稿锁及 episode/视频自动化未接；真实供应商待验；2026-10-27 批量已按 section 独立解析正文/主图+附加参考，未浏览器验收；2026-10-28 批量提交前逐段占位「生成中」并展开资源栏（乐观状态收敛到 `batch-generation-status`）。文档侧重启后尚不能发现暂停批次，单项安全取消与真实供应商恢复仍待完成和验证 | L | 🟡 |
| generation | 截帧 | `frameCapture`（同 episode） | 视频生成历史卡片与右键菜单“截取画面”，复用 `FrameCaptureDialog`，保存到素材库；与 episode 共用 `shared/lib/video-frame.ts` | 无 | M | ✅ |
| generation | 参考图首帧衔接（软约束） | 官方 0.1.17 无对应文案（本项目扩展；用户 2026-10-31 要求“用提示词告诉模型这张是上一镜尾帧”） | 参考条图片左上角 `Flag` 开关「设为首帧（接上一镜尾帧）」，**每个分镜只有一条标记**（点第二张是改标，未标记图片只在悬停/聚焦时露旗子），标记存本地偏好（按 sectionId / historyScopeId）；提交时把该图排到参考第 1 位并追加一段提示词说明它是上一镜尾帧、本镜首帧；`role` 仍是 `reference`，请求字段一个不增；视频只作运动/风格参考、不参与首帧；声明了首尾帧 `videoMode` 的模型不出现该开关（走字段级首尾帧）。见 [软首帧衔接](../dev/generation-soft-first-frame.md) | 未在真实中转上跑过端到端；与「硬首尾帧」的互斥靠路由能力判定，未覆盖自定义供应商全部声明形态；触屏无 hover 时截图入口需点击才可见；2026-10-31 复查修掉三处静默失效（标记地址同源化后与请求相对地址对不上导致重排没生效、认不出来源时仍谎称第 1 张、`@图片N` 编号不跟随上游图序），并把这段说明同时作为提示词优化的“额外要求”，见文档「排序与编号」一节 | M | ✅ |
| generation | 生成预估 | `POST /generation/estimate` | 无（`routes.go` 无 estimate） | 后端加接口；积分预估部分 🅿 | S | 🅿 |

**已对齐**：批量生成设置、参考素材选择、图片贴纸编辑、提示词优化、生成预设、音色选择与试听（含收藏）、任务取消/重试、视频结果截帧、SSE 通知主链路、`/generation/selected-assets` 增删查、`/messages/optimize-and-generate`。

**分镜段「优化并生成」2026-10-30 修复**：该入口此前无条件把界面正文当 prompt override 提交，顶掉服务端的文档回填，导致分镜时长校验以「必须包含一个带时长的段标题」400 失败（普通「生成视频」不受影响）。现改为提示词未编辑时不传 override，服务端再从文档 section 补回段标题参与校验（仅标题取自文档，正文时长仍按用户提交校验）。取舍与验证见 [优化提示词](docs/dev/generation-prompt-optimize-instructions.md)。

**分镜提示词优化 2026-10-31 收口**：视频优化统一以服务端 `VIDEO_PROMPT_OPTIMIZE` 为基准，分镜段追加 `STORYBOARD_OPTIMIZE`（只改写 `动作`，其余字段、数字、台词逐字保留），结果由服务端 `finalizeStoryboardOptimization` 确定性回填原段；客户端不再拼默认优化 prompt、也不再发视频系统提示词。新增 `generation_prompt_optimizations` 保存每次的完整原文与优化结果，下一镜默认只读关联上一镜（`起段/换场/时间跳跃` 跳过，面板可关）。这样同时修掉「优化后缺时长字段」和「整段结构被改写」两类失败。入口分流、表结构与验证见 [优化提示词 2026-10-31](docs/dev/generation-prompt-optimize-instructions.md#2026-10-31-追加视频模板收口分镜只回填动作上一镜参考与原文优化结果落库)。

**分镜提示词优化 2026-10-31 修正**：上一条里「追加 `STORYBOARD_OPTIMIZE` / 只回填动作」作废。按用户要求，`VIDEO_PROMPT_OPTIMIZE` 的原规则不改，分镜视频不再追加分镜附加约束，也不做服务端动作合并；触发优化时只把上一镜原文与已保存的优化结果作为附加上下文交给助手。失败任务 `generation-fc710c528e875d62` 证明旧链路误用了 `PROMPT_OPTIMIZE` 出图助手，输出压成连续自然语言才丢 `时长`，改用视频助手即可按它自己的结构规则执行。`generation_prompt_optimizations` 保存完整原文与完整优化结果，下一镜读取逻辑不变。

**官方有、我们 `routes.go` 缺的接口**：`POST /generation/estimate`、`POST /generation/provider-prompt-preview`。

---

<a id="agent"></a>
## agent：Drami

官方证据：`GlobalAgent-BS94XvQE.js`、`agent-Bi7lj6gm.js`（API 客户端）、`workspace-bootstrap-B2gIwLIX.js`（悬浮窗、起点卡片、侧边栏）、`AgentCoreMotionPanel-BDGfylKU.js`、`i18n-C-qwNjMx.js` 的 `quickStarts` / `runtimeConfig` / `sessions` / `agentSurface` / `agentSidebar` / `archivedAgent` / `agentCoreMotion`。

| 模块 | 功能点 | 官方证据 | 我们现状 | 缺口 | 工作量 | 状态 |
|---|---|---|---|---|---|---|
| agent | `/agent` 全局页 | `GlobalAgent-*.js` 渲染 `<s globalScope readOnly={isArchived}/>`；`workbench-route` 有 `p=e=>e==="/agent"\|\|e==="/agent/archived"` | `pages/GlobalAgent.tsx` 以 `globalScope` 复用 AgentPanel，状态同步使用空 projectId | 全局页已接入；商业服务仍待接入 | M | ✅ |
| agent | CodeBuddy CLI 后端（项目扩展） | 官方无对应能力；用户同意使用同账号的官方 CLI + ACP | 已完成真实项目 MCP/续接、动态本机模型目录及后端切换；隔离解包桌面应用中 CodeBuddy 与 DSH 均真实回复，原生目录选择和安装器归档检查通过；见 [接入调查](../dev/codebuddy-acp-backend.md) | 桌面与 CLI 积分未独立对账；其他电脑及 NSIS 安装后运行待验收，全仓 lint/race 尚有既有失败 | M | 🟡 |
| agent | `/agent/archived` 归档页 | 用 `?agentSessionId=`；无参数显示"选择归档会话 / 从左侧选择一条归档会话查看完整内容" | `pages/GlobalAgent.tsx` 只读 AgentPanel，AgentStateSync 读取 archived 列表 | 归档无参数空态文案仍可细化 | M | ✅ |
| agent | Drami 侧边栏（全局会话） | `agentSidebar`：返回项目/新建会话/已归档会话（带计数），标题写死 `Drami`，会话列表 `appearance:"status-dot"`、`projectId:null` | `GlobalAgentSidebarPanel` 提供全局会话列表、状态点、新建/归档入口 | 归档数量徽标与来源标签待补 | M | ✅ |
| agent | 会话管理菜单 | `sessions.*`：归档会话/恢复会话/永久删除/运行中无法归档/所有会话/还没有归档会话/飞书来源标签 | 服务端 lifecycle active/archived、archive/restore/delete API；侧栏提供逐会话操作 | 标题栏历史弹层仍是轻量菜单 | M | ✅ |
| agent | 全局空态与起点 | `quickStarts.globalTitle`：Drami 可以帮你做什么？；`globalDescription`：这里不读取任何项目内容；4 张卡：解答 Drama 使用问题 / 创建或修改技能包内容 / 创建 ComfyUI 工作流 / 创建 HyperFrames 模板 | `AgentQuickStarts` 使用官方标题、说明、四卡及完整提示词；仅空会话显示，点击填充 Composer | 结构与单测已核对，全局完整运行流程仍待验收 | M | 🟡 |
| agent | 项目空态与起点 | `projectTitle`：今天想创作什么？；`projectDescription`：选一个起点，我会把完整需求放进输入框；4 张卡：从灵感开始写剧本 / 把故事拆成分镜 / 为我构思一个好故事 / 看看 Agent 能帮我什么 | `AgentQuickStarts` 项目四卡及官方提示词；实际点击仅填充，收起再展开保留草稿；官方与本地运行截图 `.cache/parity/drami-dock-review/03-expanded.png`、`05-local-expanded.png`（运行/结构） | 项目内已实测空文档枚举及 `load_skill(screenplay-writer)` 成功，见 [Codex 运行时](../dev/backend/codex-runtime.md) | S | ✅ |
| agent | 项目内悬浮 Agent 面板 | `section.global-agent-surface`，`absolute z-[45] bottom-4`，折叠 `h-12` 胶囊，展开 `--global-agent-width/height`（320×280 ~ 2400×1600）；拖动、四角与边缘 resize、键盘微调、拖放附件、`data-agent-surface-layer` | `ProjectAgentDock` 复用 `AgentPanel`，仅项目内容区底部居中，默认最小 256×48 自适应胶囊/展开 900×640；背景文档保留，新建与历史保留 documentId；会话恢复仅更新 agentSessionId，保留文档/素材/视图参数与路由 state/hash；交给 Agent 直接打开浮窗，不重写页面地址；新增 3 条路由回归测试先复现再通过，浏览器打开/发送按钮检查保留正文（消息请求拦截，无真实运行）；拖动、上边缘/左右/上角缩放、键盘调整、几何持久化、Escape/外部点击收起；按当前作用域运行会话计数（同一会话去重），3 秒刷新；悬浮/键盘聚焦在上方展示任务名与状态，使用 Portal 避免裁切；217 条相关测试及 lint/format/build 通过，浏览器以临时响应验证 2→1→0（未提交真实 Agent 任务）；官方及本地截图在 `.cache/parity/drami-dock-review/` | 附件拖放已补（仅 Files，拖入提示，复用附件上传链路）；surface-layer 已按官方 Context 机制标记 Popover/Select/Tooltip/历史菜单，悬浮面板补 `global-agent-surface` 类与 `z-[45]`；键盘缩放测试通过；运行标识重绑时保留已有会话消息，收起展开仍待浏览器复测，见 [工作台界面](../dev/workspace-ui-polish.md)；鼠标拖动最终验收受 CDP 超时限制 | L | 🟡 |
| agent | 运行中会话指示 | `agentSurface.runningCount:{{count}} 个执行中`、`#agent-running-sessions` 弹窗、`/agent/sessions/running` | `AgentPanel` 标题栏与折叠胶囊显示当前作用域的 `N 个执行中`（同一会话去重）；点击计数打开 `#agent-running-sessions` Popover，列出任务名及运行/等待状态，复用已轮询的会话快照，不重复请求；后端 `/agent/sessions/running` 已有 | 无 | S | ✅ |
| agent | Composer 运行时选项 | `runtimeConfig`：模型（提供商 + 模型）、推理强度（最低/低/中/高/极高/超高）、权限（请求批准/帮我批准 autoReview/完全访问）、速度 `serviceTier`（标准/快速/弹性/优先） | 模型菜单按提供商分组（含「默认提供方」「MiniMax 国内」）；推理强度保留；权限已由「模式」改名并映射「请求批准/帮我批准 autoReview/完全访问」；新增「速度」下拉，映射标准/快速/弹性/优先与 default「默认速度」；后端 `AgentRuntimeConfigResponse` 识别 `service_tier`，`AgentMessageRequest`/`AgentRunRequest` 透传到 ACP `set_config`，前端持久化支持 `speed` | 无 | M | ✅ |
| agent | Composer 提示与占位 | 项目：`@ 引用文档`、`/ 调起 Skill`、`Enter 发送`；全局：`/ 选择技能包内容`、`Enter 发送`，占位"向 Drami 提问，或让它创建和修改技能包内容" | 项目提示已加 `/ 调起 Skill`；全局为 `/ 选择技能包内容 · Enter 发送`，不注入项目批注；归档完全隐藏 Composer 和运行操作 | 快捷键 chip 仍待对齐 | S | 🟡 |
| agent | 技能包 Slash 菜单 | `skillMenu.authoringTitle:技能包内容`，kind 有 工作流/提示词/Skill，source 有 自定义/包内，还有"已覆盖" | `AgentSkillSlashMenu.tsx` 只列 Skill | 全局模式下列出技能包 authoring 内容（flow/prompt/skill）并加来源与覆盖标签 | M | 🟡 |
| agent | 附件上传 | `POST …/sessions/:id/attachments`（multipart、`X-Upload-ID`、进度）、`…/attachments/:aid/import` | `AgentChat.tsx:236,478` 直接写项目资料，无项目时报错"请先进入项目" | 改会话级附件上传（带进度），全局会话也能用 | M | 🟡 |
| agent | A2UI 交互决策 | `POST …/sessions/:id/interactions/:iid/decision {runId,actionId,values}` | `lib/a2ui-actions.ts` 存在 | 核对调用的端点是否是 interactions | S | 🟡 |
| agent | Drami 吉祥物与动效 | `agent-core-mascot-face/eye`、`data-agent-core-motion-layer=pose/ambient`；姿态 idle/thinking/working/waiting/success/error，标题栏 size-6、折叠态 size-16、空态 | `domains/drami/`：声明式宠物包（art + 姿态 themes/motion）+ 帧引擎 `motion.ts` + 校验注册表；内置 Nomi/Kiki/Aura/Nene 四只，`DramiMascot` 按 `data-drami-pet/pose/motion` 输出 pose+ambient 两层，rAF 逐帧插值、reduced-motion 与页面隐藏停静止帧；姿态由 `useDramiPose()` 投影（运行=执行、待授权=等待、别处待确认=通知、闲置=静候，完成/异常 6s 后回落）；**本次新增第 7 姿态 `notify`（通知）**，四只内置宠物各补暖橙配色与短促摇摆，老宠物包缺该姿态由 `dramiPoseFallbacks` 回落 `waiting`（校验器放行、渲染器沿回落链取） | 官方只有六姿态，第 7 姿态为本次用户需求新增；完成/异常停留时长未逐帧比对 | L | 🟡 |
| agent | 跨项目待确认中心 | 官方无对应功能（官方确认只在当前会话内可见） | `GET /api/v1/agent/attention` 聚合三类待确认（agent 表单含 `form` 与领域自定义 kind / `permission_request` / `document_tool_approval`），只取 `pending` 且未过期、项目名回落 id、按 `createdAt` 升序、源失败返回 500 不静默丢；`sessionState`/`sessionEnded` 由后端按 `domain.AgentRunStatusIsTerminal` 判定，失效确认显示「需要重新发起」；入口不用侧边抽屉：聊天框顶部常驻汇总条，单条点一下直接落到该会话、多条展开为浮在聊天内容上方的图层（不挤压对话）由用户选先处理哪个；接管后顶部显示「正在处理哪个项目」并能一键按原路返回；草稿按 `(projectId, sessionId)` 隔离持久化，来回切换不丢字不串会话；点确认仍走该会话原生确认卡（不代提交）；`AgentAttentionNotificationSync` 对**别的项目**主动发系统通知（无权限退 toast 且带项目名）+ `DramiMascot` 角标（数字=待确认条数）+「通知」姿态；重启后落库的待确认实测能重新列出；设计见 [Drami 待确认中心](docs/dev/drami-attention-center.md) | 失效确认可一键新建会话重开（原确认本身不可恢复，需在新会话重新发起）；工具调用授权只在内存、重启即失；不代用户提交（服务端对参数/选项 fail-closed） | L | 🟡 |
| agent | 设置「Drami 动效」页 | `AgentCoreMotionPanel`：自动播放开关、上一个/下一个状态、状态序列、三档生产尺寸 | `domains/settings/components/DramiMotionPanel.tsx` 已实现（详见 settings 行「Drami 动效」）；`settings-navigation.ts` 不再列为待开发 | 无 | - | ✅ |
| agent | 设置「Agent 扩展/工具」 | `AgentExtensionsPanel` 内嵌 xterm + `AgentToolsPanel`（ffmpeg 等命令工具可用性、转写 installNote、`/settings/transcription`） | `settings-navigation.ts:51` 只有标题 | 实现工具列表与可用性检测；xterm 可复用 `timeline/XtermView.tsx` | M | ❌ |
| agent | 调试「System Prompts」 | `SystemPrompts-*.js` + 独立 bootstrap；路径 `/debug/system-prompts`，只允许 localhost/127.x；按 scope(global/project) 过滤，展示规则数/条件/channel/bytes/digest/content | 无 | 加调试页 + 后端报告接口 | M | ❌ |
| agent | 飞书来源会话 | `sessions.feishu:飞书` | 无 | 只加标签，🅿 | S | 🅿 |

**已对齐**：ACP 时间线、工具卡、计划（livePlan）、权限请求卡、stateSync 恢复文案、会话状态文案、selection 卡、文档工具审批、SSE events（带 after 断点续传）、cancel/status、模型二级菜单。10/21 修：输入框 `/` 技能菜单原来只认半角斜杠（U+002F），中文输入法在全角标点状态打出 `／`（U+FF0F）时菜单不弹，形式上就是「按了斜杠选不了」；`AgentComposer` 现两种斜杠都触发，并补了回归测试。

**超出官方的扩展：本地 DeepSeek Harness 后端**（官方只有 codex / opencode）。`internal/service/dshacp` + `cmd/dsh-acp` 把 DSH headless CLI 包成 ACP agent，设置页「模型接入 → Agent 后端」可直接切换（`POST /agent/backends/active`，选择持久化到 app 设置）。10/21 已在 8090 真实服务上跑通整条链路：切到 `dsh` → 建会话 → 发中文消息 → 中文原样回「测试通过吗」。模型菜单也已拉通：`GET …/agent/runtime-config` 返回 profile 里的 3 个模型，选中后经 `--patch`（provider+model）落到 DSH，实测切到 `deepseek-v4-flash` 正常出结果；文件引用同样可用，给绝对路径 DSH 会调工具读回内容。仍缺：无交互式权限确认、未 vendored 需本机安装、不支持换 provider。10/21 补上 MCP 桥接：`Initialize` 声明 `mcpCapabilities.http`，`session/new` 的 `mcpServers` 经 `mcp_patch.go` 翻成 `@deepseek-ai/dsh-mcp-client` 的 `insert` 覆盖层，工具以 `mcp__mediago_drama__*` 出现在模型工具表（最小 stdio server 已实测挂载成功）。10/31 起 provider 不再维护第二份：`desktop_providers.go` 把 DSH 应用「Models」页写的 `llm-pi-ai.providers` 原样渲染成 `--patch`，dump 与每轮 turn 都带它，设置页「重新检测」同时失效 `runtime-config` 缓存，改完应用配置点一次即可看到新供应商（已开着的会话需新建会话）。方案、踩坑与缺口见 [DeepSeek Harness 作为 ACP agent 后端接入](../dev/dsh-agent-backend.md)。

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
| settings | 侧栏分组、顺序、tab 值 | `X_`；value 用 `api-keys`/`agent-extensions`/`local-models`/`cloud-comfyui`/`runtime-source-settings`/`account-usage`/`feishu`/`agent-core-motion` | `lib/settings-navigation.ts` 的 `officialSettingsGroups`；`ProjectNavigatorPanels.tsx` 的 `settingsNavGroups()` | 四组顺序已对齐，但 value 不同（我们是 `model-access`/`extensions`/`comfyui-local`/`comfyui-cloud`/`installation`/`billing`/`feishu-agent`/`drami-motion`）；"生成配置"只多挂一个 Codex 技能（智能体指令已并入技能包，菜单项删除）；缺"调试"组；`normalizeSettingsTab` 缺 `Hf` 映射 | S | 🟡 |
| settings | 账户/用量门控 | `ma('account.settings@1')`、`ma('account.usage@1')` | 两项常驻 | 改成按 capability 显示，商业部分 🅿 | S | 🟡 |
| settings | 基础设置 | `AppearancePanel`：外观（浅色/深色/跟随系统）、语言（zh-CN/en + "跟随系统语言，当前为 {{language}}"）、工作区目录、使用偏好（匿名使用数据、调试模式开关）；`/settings/ui-preferences` | `BasicSettingsPanel.tsx`：语言只有简体中文【待开发】，匿名统计与调试模式都是占位 | 接 ui-preferences 读写；调试开关驱动侧栏"调试"组；英文语言包（i18n 是 L） | M | 🟡 |
| settings | 生成日志（用户扩展） | 非官方对齐项：用户要求记录生成图片/视频等请求的提示词、JSON 参数、厂商/模型及返回结果，先做简单可用版本 | `settings-navigation.ts` 在「基础设置」后新增「生成日志」；`GenerationLogsPanel.tsx` 通过 `GET /generation/tasks?limit=200` 展示全部项目最近日志，支持类型/状态/项目/关键词筛选，详情抽屉展示提示词、请求 JSON（params/references）、响应 JSON（文本/错误/用量/资源）与结果链接 | 未独立建 `generation_logs` 表，删除生成任务后日志随之消失；未保存第三方完整原始 HTTP 报文，响应为平台标准化后的任务记录；仅最近 200 条，无分页/导出；见 [实现说明](../dev/generation-logs.md) | S | 🟡 |
| settings | 浏览器设置 | `BrowserSettingsPanel`：默认搜索引擎（百度/Google）、自定义搜索引擎增删改（最多 20 个，模板 `%s`）、弹窗表单 | `BrowserSettingsPanel` + `/settings/browser`：默认/自定义引擎 CRUD、`%s` 校验，见[说明](../dev/browser-local-data.md) | 内联表单替代弹窗 | M | ✅ |
| settings | 存储管理 | `StorageSettings`：当前工作区、预览缓存总预算、按分类预览清理、候选清理量、保留、legacyNotice；`GET /settings/storage`、`POST /settings/storage/preview`、`POST /settings/storage/cleanup` | `StoragePanel.tsx` 调 `/storage/statistics` 和 `/storage/poster-cache/*` | 改成官方分类预览/清理协议（previewId）并重写文案 | M | 🟡 |
| settings | 应用更新 | `UpdatesPanel`：软件版本 + 运行时版本两行、更新策略、更新通道（"由安装包决定"）、校验中、回滚（"已恢复上一运行时版本"） | `UpdatesPanel.tsx` 只有桌面端（GitHub Releases） | 补运行时版本行、通道/策略行、校验和回滚状态 | M | 🟡 |
| settings | 快捷键 | 23 条文案 | `ShortcutKeysPanel.tsx`（另收画布四组，键位由 `lib/workflow-canvas-shortcuts.ts` 派生，与画布内「画布操作」面板同源） | 无 | - | ✅ |
| settings | 模型接入 | `APIKeysPanel`：Codex 接入（ChatGPT 订阅 + 中转渠道列表，新增/编辑/测试/删除/清 Key、切换全局账号）、会员 CLI 接入、官方 API 与聚合平台；连接卡状态（已配置/部分已配置/等待授权/由应用管理/待接入）；`/settings/generation/providers`、`/settings/codex-relay/channel`、`/settings/codex-relay/profiles/:id/api-key` | `model-access/ModelAccessPanel.tsx` 分四块（Codex、会员 CLI、官方 API、聚合平台）+ `CodexRelayPanel.tsx`；provider 缺失时补齐 0.1.17 展示目录，动作仍调用真实接口 | 【结构】复用 vendor/tool.json，可替换入口；登录/生成共用解析，聚合接口返回真实 CLI 路径/包版本；【可见/运行】高级设置、只读路径、小云雀 XYQ_ACCESS_KEY 折叠配置及桌面三列/390px 单列已查；LibTV 1.0.2 真实授权、凭据保存、账号/当前账户查询与重启保留通过（生成未测）；Dreamina 1.4.20 真实退出、重新授权与重启复用通过；10/18 再查 user_credit 已返回有效账号及额度，但未返回会员等级，保持 partial，生成权限未验证；修复前端 10s/后端 30s 轮询超时错位（单次 checklogin + 专用请求时限）、过期/等待/拒绝授权状态、授权成功后账号查询失败不得回退为登录失败；真实过期码已从 HTTP500 改为 expired，浏览器重新登录复用成功且显示登录已完成；长授权链接限制卡片宽度；Pippit 下载网络失败未安装；新增自定义供应商接入（版本化 JSON、密钥隔离、三种文本协议、Images 生成/编辑、Videos 异步生成、动态模型目录与 OpenCode 映射）；10/19 自定义供应商补「Videos 异步生成」协议：提交→轮询→可选鉴权下载，参考素材走 image_urls，模型只声明自身时长/比例/分辨率，未对真实中转实测（见 [自定义供应商视频协议](custom-provider-video-protocol.md)）；10/20 追加：音频复用同一异步通道（`asyncmedia.go`，路径必填、不收参考素材），新增 ComfyUI 工作流协议（占位符替换 + `/upload/image`→`/prompt`→`/history`→`/view`，无需密钥，见 [自定义供应商 ComfyUI 工作流](custom-provider-comfyui-workflow.md)）；10/20 本机 ComfyUI 0.39.0 实测通过：文生视频 1m15s 出 608×352 h264/aac 成片、首帧图生视频经 `/upload/image` 同样成功，顺带修掉 BOM 导致的工作流解析失败；同日后半程补齐 ComfyUI 能力声明化（`frameGrid` 秒数转帧数、`pixels` 分辨率比例转像素、未填的参考图槽位连节点一起裁掉，一个模型即可跑文生/首帧/首尾帧），界面时长与分辨率下拉改为读模型声明，实测 5 秒 9:16 产出 352×608、124 帧；OpenAI 形状的视频/音频中转仍无真实上游端到端实测；新增接入本地 Codex（只读来源、导入中转/官方凭据到独立目录）；修复 Windows .cmd 入口未注入 Codex 环境和 app-server 参数兼容；【运行】当前页面实际切换 GPT-5.6-Sol / GPT-6.1-Sol 并对话成功，后者验证 medium/read-only；【可见】附件/权限/模型/推理工具栏及 390px 无横溢出已查。DeepSeek 先前验证通过，ChatGPT 官方授权仍按要求后测。新增取消登录竞态、后台 SSE 连接释放；【运行】确认 Windows Low 完整性后端/CLI 阻止用户目录及 HKCU 凭据写入，scripts/dev/start-local-server.ps1 将运行文件安装到用户应用目录后真实退出/保存成功；【结构】低完整性预检、LibTV 异步失败状态/停止轮询、旧回调隔离及凭据标记竞态修复；前后端专项测试通过（本轮 17 项前端、完整 settings 测试二进制和 handlers 测试）；lint/format/build/vet 通过；全量 task check 被其他 Go 文件格式阻塞，task test/race 缺 CGO；Codex 偶发诊断日志数据库写入警告，未阻断两次对话；10/18 自定义供应商【运行】灵动 API 经 14188→18087 的 discover-models 返回 HTTP200、27 个模型（仅发现，生成未测）；已更新本地前后端及代理配置，删除 local-contract 模拟供应商；修复 workflow 编译接线并保留路由，handler/settings/workflow 专项与 Swagger 路由覆盖检查通过；完整质量门禁仍以此前未通过项为准；自定义模型保存修复【结构】取消默认空模型、区分候选列表与已添加模型、提交前定位无效 ID 并保留输入；【可见】浏览器确认新建为空列表且禁用保存；8 项专项测试及局部类型检查通过（含中文 ID、候选添加、未添加拦截、未完成手动行保留），全量 format/build 仍受 workflow 既有错误阻塞；【可见】MediaGo 支持模型标签移入卡片，桌面三卡等高、按钮底部对齐，390px 卡片无横溢出；相关 40 项测试与局部类型检查通过，lint 无错误，全量 format/build 仍受既有 workflow 文件阻塞；10/18 Codex 修复复测【结构】开发/桌面运行包自动发现、隔离桌面环境覆盖、当前中转模型进入运行配置及驻留进程指纹；全局会话旧外键迁移为条件项目约束并保留数据、前端全局 SSE/轮询/历史刷新按会话隔离；【运行】14188→18087 使用保存中转的 gpt-6-astra，浏览器全局回复 ASTRA LIVE VERIFIED、项目内回复 PROJECT CODEX VERIFIED，服务重启后两份历史恢复；gpt-6.1-sol 实测上游 404（当前分组不支持），已将本地中转默认模型改为实测可用项；正式 bin/mediago-server.exe 已更新，8080 自动发现运行包成功但其独立 dev-workspace 尚未登录；【可见】全局 Drami 390px 侧栏改为会话抽屉、模型/推理控件正常显示；相关前端 104 项及 Go repository/chat/events/settings/acp/handlers/app/main 测试、lint/format/build/vet 通过；task check 仍受既有其他 Go 文件格式阻塞，task test/race 缺 CGO，ChatGPT 官方授权仍待后测；批量图片和视频设置可发现未配置或停用的导入模型并提示原因，见 [导入说明](../dev/custom-provider-video-import.md) | M | 🟡 |
| settings | 自定义供应商异步任务恢复（10/26） | 真实上游任务 `task-1793016999392-57733` 已 `completed`；本地任务 `generation-5061bb86708da273` 因供应商删除重建且旧任务无配置快照卡在“生成中” | 异步任务保存无密钥配置快照；旧路由按同域名、模型和路由后缀唯一回退；新增 `POST /api/v1/generation/tasks/:taskId/reconcile`，只查询已有上游任务、不重新提交；有进行中任务时禁止删除供应商；真实任务已拉回并挂载 `asset-971a117787e18d89`（见 [自定义供应商视频协议](custom-provider-video-protocol.md)） | 无 | S | ✅ |
| settings | 供应商跟随 DSH 应用（10/31，本项目扩展） | 官方无对应能力（官方不接 DSH）；用户要求「DSH 里换掉失效中转后，应用的选择器要跟着变」 | `POST /api/v1/settings/custom-providers/dsh-sync`：读桌面端 profile 的 `llm-pi-ai.config.providers` 与凭据库，物化成托管供应商（`source=dsh` + `dshRoute` 记来源 route）；同地址且模型被 route 覆盖的自建行优先「认领」而不是再建一条 `dsh-` 重复行（已经有 `dsh-` 行时也改认领那条自建行，并把重复的 `dsh-` 行删掉），所以 DSH 删 route 时删的就是用户看到的那一行；地址、声明过的模型、密钥由 DSH 覆盖，启停状态与用户自己加的模型保留；route 还在但缺凭据时只跳过、不删行；被非文本行占住同 ID 时不覆盖并说明原因。启动对齐一次 + 每次列供应商前按 profile/凭据文件指纹自动对齐（改完 DSH 免手动）+ 设置页静默对齐与「从 DSH 同步」按钮 + 前端切回标签页/打开模型选择器即重取。真实 `~/.dsh` 同步出 kkrich/lk888（见 [DSH 供应商同步](../dev/dsh-provider-sync.md)） | 密钥在两边各一份；只导入文本路由；`headless` profile 不参与 | M | ✅ |
| settings | Agent 扩展 Tab 容器 | `AgentExtensionsPanel` 下三 Tab：技能(`CodexSkillsPanel`) / MCP(`CodexMCPPanel`) / 工具(`AgentToolsPanel`)，URL `section=skills\|mcp\|tools` | `CodexSkillsPanel.tsx` 是独立侧栏项；`extensions` 是占位 | 新建 Tab 容器，把 CodexSkills 挪进来 | S | 🟡 |
| settings | ↳ MCP | 分"MediaGo 管理"与"外部配置"（全局/项目），可安装/更新/卸载、看进度与文档；`/settings/codex-mcp` | 无 | 前后端都要新建 | L | ❌ |
| settings | ↳ 工具 | "音视频转录"模型可下载/切换/删除/修复（带进度）；"Agent 命令工具"列表（随应用提供/系统环境/未检测到）；`/settings/agent-tools`、`/settings/transcription` | 无 | 前后端都要新建（依赖 Runtime） | L | 🚧 |
| settings | ↳ 技能 | 汇总卡（总数/可用/需处理/未确认）、状态与来源筛选、详情抽屉 | `CodexSkillsPanel.tsx` | 基本对齐，核对汇总卡文案 | S | 🟡 |
| settings | 飞书 Agent | `FeishuPanel` + `FeishuRuntimeFields`：扫码建机器人（二维码倒计时、替换）、手动填凭据、允许的 Open ID、启用开关、连接状态（检查配置/重新连接/待发送/失败计数）、专用模型与思考强度；`/settings/feishu`、`/status`、`/check`、`/reconnect`、`/chats`、`/onboarding`、`/onboarding/:id/poll` | 占位 | 页面结构照官方搭好，🅿 | M | 🅿 |
| settings | 技能包 | `PromptPacksPanel`：技能/提示词/工作流三个目录、搜索、按来源/分类/状态/所属技能包筛选；只读 Quick Look（上一个/下一个，工作流显示画布预览，受保护内容只显示索引）；顶部导入 + 技能包管理 | `pages/Debug.tsx` 的 `prompt-packs` 调试 tab + `debug/PromptPackWorkspace.tsx`（编辑器形态） | 缺官方目录 + Quick Look 视图；编辑器退到"技能包管理"入口后 | L | 🟡 |
| settings | 技能包 · 系统助手提示词（扩展） | 官方无此页；用户要求把散落在代码里的系统提示词集中可编辑并可回滚 | `debug/PromptPacksPanel.tsx` 新增第三个 tab（技能 / 提示词库 / 系统助手提示词），tab 标签等宽铺满顶部；面板改为左侧列表 + 右侧详情的侧边栏布局，不再用下拉菜单选提示词；后端 `prompttemplates` 服务 + `instruction_template_versions` 表，保存即产生版本并应用、可应用旧版本、可删除版本、随时恢复官方默认；5 条为软提醒不拦截；8 条助理级提示词已接入（`PROMPT_OPTIMIZE`/`DIRECTOR_PLANNER`/`TEXT_REWRITE`/`CAPTION_TRANSLATION`/`NLE_EDIT_ASSISTANT`/`STORYBOARD_OPTIMIZE`/`TEXT_UTILITY`/`AGENT_FINAL_MESSAGE`/`AGENT_PERSONA`/`SESSION_TITLE`，注入式智能体指令不在此列），见 [系统助手提示词](../dev/frontend/system-prompt-templates.md) | 官方没有对应页面，属扩展；智能体快捷开局文案、历史会话标题等内部模板仍写在代码里 | M | ✅ |
| settings | 系统助手提示词 · 分镜连续性修缮助手（扩展，2026-11-01） | 用户要求新增一条默认内置助手：只修分镜跨镜逻辑错位（左右手、站位、空间归属、道具持手与流转、人数/过肩矛盾），格式、台词、时长、字段行一律冻结，不润色不扩写 | 新增官方资产 `STORYBOARD_CONTINUITY_FIX`（assistant / editable / 非注入），同步 Go 清单测试、前端 usage 说明与测试；见 [系统助手提示词 · 2026-11-01](../dev/frontend/system-prompt-templates.md#2026-11-01-新增分镜连续性修缮助手-storyboard_continuity_fix) | 当前无独立前端按钮与后端修缮入口，模板先在面板内可编辑；后续修缮任务接入时再经 `ResolveContent` 取正文 | S | 🟡 |
| settings | Skill ZIP 覆盖与文本先行引用（扩展） | 本项目扩展，默认包保留 | 已实现包命名空间原子导入、能力别名/优先级、内置依赖、热读取；@ 无图资源与同册年龄状态、图片依赖及防重复提交已补回归，见 [设计与验证](../skill-research/08-技能隔离与引用依赖.md) | 待宿主部署与真实供应商验收；会员权益分流、持久 run 与自动视觉验收未接；全库质量门仍有既有问题 | L | 🟡 |
| settings | Plus 场景基准与视角派生（扩展） | 用户要求基准图与多视角 H2、按需补图及固定空间方向 | Plus 1.11.0 扩展 `drama-scene-prompt`，内置四类场景画面提示词；空间核对见 [场景出图与空间核对](../skill-research/14-场景出图与空间核对.md) | 需重新加载 Plus 并更新宿主内置包；普通批量不等待基准，真实供应商图片一致性及自动视觉验收未验证 | M | 🟡 |
| settings | Plus 引用用途与三册格式（扩展） | 用户要求 @ 仅用于实际参考，剧本/分镜可引用，三册仅引用同实体必要变体，并保留锚点与出图提示词 | Plus 1.11.2 格式契约和包内检查器负责引用与三册门禁；通用引用指引和分镜检查移除强制 @，见 [引用用途与三册格式](../skill-research/15-引用用途与三册格式-2026-10-31.md) | 通用修复需更新并重启宿主；宿主不安装 CLI，真实会话及媒体提交待验 | M | 🟡 |
| settings | Plus 三册读写效率（扩展） | 用户 2026-11-01 要求排查角色册 12 次读取和 12 次编辑，减少反复加工 | Plus 1.11.3 合并设定与提示词成稿，每批集中核验与修复，遵从宿主容量并保留真实引用门禁；见 [排查与优化](../skill-research/15-引用用途与三册格式-2026-10-31.md#2026-11-01-三册反复读写排查与优化) | 实际耗时与调用次数需真实任务复测；文件变化冲突的来源待定位 | S | 🟡 |
| settings | Plus 连续性与声音表演扩展（用户需求） | 非官方对齐项；用户要求修复相机、重复人物、站位、时长与音色/表演冲突 | Plus 1.4.0 的 13 技能已导入本地应用，完整正文与附件经真实加载核对，29 项离线回归通过；[报告复核与边界](../skill-research/07-分镜报告复核与声音表演.md) | CLI 未接网页提交；产品旧 check_document 口径未统一；未新增角色声音数据库绑定或口型服务；未生成验收新片 | M | 🟡 |
| settings | Drami 动效 | `AgentCoreMotionPanel`：姿态预览（静候/思考/执行/等待/完成/异常）、自动轮播（5.2s，页面隐藏时暂停）、上一个/下一个、三档尺寸 24/40/64px | `domains/settings/components/DramiMotionPanel.tsx` 按官方结构实现，`settings-navigation.ts` 去掉占位、`pages/Settings.tsx` 渲染；另加电子小宠物选择（主使用/内置/导入）与宠物包导入校验 | 官方页面没有宠物选择与导入，为本次用户需求新增；未与官方实例逐像素比对 | M | 🟡 |
| settings | 本地 ComfyUI | `ComfyUIRuntimePanel`：下载源码安装；模型目录与工作流目录可打开/重新扫描；工作流分视频/图片，状态有可用于 Drama/未发布/发布无效 | 占位 | 依赖 Runtime；先搭结构 | L | 🚧 |
| settings | 云端 ComfyUI | `CloudComfyUIPanel`：实例连接增删/启用/测试、桥接器版本检测、已发布工作流列表；`/settings/generation/comfyui/connections`、`.../bridge/prepare` | 占位 | 前后端都要新建 | L | ❌ |
| settings | MG 动画 | `HyperFramesRuntimePanel`：我的模板（新建/导入/预览/删除，Blank 与 Warm Grain）、官方技能安装与更新 | 占位 | 依赖 Runtime；先做结构 | L | 🚧 |
| settings | 安装设置 | `RuntimeSourceSettingsPanel` + `RuntimeWorkspaceAvailability`：下载来源（国内镜像/官方源 + 官方源备用开关）、动态表单字段（上移/下移/添加地址）、恢复默认、未保存修改拦截；安装位置可自定义；`/settings/runtime/source-settings`（含 `/active-profile`、`/official-fallback`、`/reset`）、`/settings/runtime/workspace` | `domains/settings/components/RuntimeInstallSettingsPanel.tsx` + `api/runtime-settings.ts`；后端 `service/runtimeinstall` 与 8 个 `/settings/runtime` 路由；安装位置可自定义，按运行活动锁定；schema v3 下载源可编辑、恢复默认、脏数据切换拦截（[说明](../dev/runtime-install-settings.md)） | 运行时项目框架/安装器尚未接入，安装位置锁暂无真实活动可验；未做浏览器手工验收 | M | 🟡 |
| settings | 账户 | `AccountPanel`：账户概览（登录/退出）；会员与积分（当前版本、项目上限、可用积分、到期、刷新、充值）；`/account/session`、`/login`、`/links` | `AccountPanel.tsx` 结构已有，标🅿 | 结构已对齐，商业维持🅿 | S | 🅿 |
| settings | 用量分析 | `AccountUsagePanel`（recharts）：积分统计、每日图表、按模型、任务明细分页、明细弹窗（计费方式/单价/RequestId）；`/account/usage?days=`、`/account/usage/tasks` | `domains/billing/components/BillingPanel.tsx`（本地 Token 表） | 布局改成官方图表 + 分页明细；积分数据🅿，本地数据可继续用 | M | 🟡 |
| settings | 调试 | `DebugPanel`：单卡"Drama 调试中心" + "打开调试中心"，走 `/debug/center/browser-link` | `pages/Debug.tsx` 只有 `prompt-packs`（技能包）一个 tab，旧 `instructions` tab 已并入技能包的「智能体指令」，侧栏同名菜单项也已删除 | 改成单页 + 外链调试中心；智能体指令已挪出侧栏 | S | 🟡 |
| settings | 剪映草稿 | 官方 `R=!1`，入口隐藏 | `Settings.tsx` 里 `jianyingDraftSettingsEnabled=false` | 无 | - | ✅ |
| settings | 项目设置 | `ProjectSettings`：技能包 / 飞书群 / 项目文件 / 项目管理；标题"项目设置 · {{name}}"；技能包可选 inherit 或 custom 启停（"已启用 {{enabled}} / {{total}}""恢复全局默认""冲突提示"）；飞书群可选群/搜索/加载更多/群内允许用户/项目单独模型/解除绑定；`GET/PUT /projects/:id/prompt-packs`、`/projects/:id/feishu` | `pages/ProjectSettings.tsx`，侧栏在 `ProjectNavigatorPanels.tsx:660` 附近 | 四个分类与项目管理已对齐；缺项目级技能包启停（前后端）；飞书群目前只显示"待接入"，需补完整表单结构 | M | 🟡 |
| settings | 项目风格（扩展） | 用户要求项目全局信息和图片风格一致 | 项目全局信息可保存风格版本、选择素材及提示词库或反推结果；文档图片生成支持风格选择、批次和重生成快照。见 [项目风格](../dev/project-style.md) | 画布入口、项目归档完整往返和实际出图仍需验证或接入；质量门尚未全部通过 | L | 🟡 |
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
| newtools | 工作流画布编辑器 | `WorkflowCanvas-Bsr72eqv.js`(121KB) + `workflow-canvas-B1tguCME.js`（@xyflow/react 打包）；节点角色 input/stage/constant/result、子工作流 subflow；"开始搭建工作流""双击空白处创建节点""自动布局""删除连线""工作流名称/描述""公开接口""节点设置""必填输入""作为输出公开""常量文本""从选中的 {{count}} 个节点生成" | `WorkflowGenerationSurface` 已实现图片/视频/音频/文字节点、双击空白处创建、拖动/连线/删除、缩放/锁定/网格布局、选中节点提示词及素材选择；图节点使用 kind/config/value | 端口类型约束已实现并有专项单测（类型/单输入/单引用/循环）、Inspector 完整参数、子工作流、多选生成已补（多选右键菜单按能力表顺序运行）、技能包常量上传；当前为本地编辑器，运行明确标【待接入】；10/18 并行开发集成修复【结构】修正 JSX、缺失导入/类型、重复 API 前缀与节点资产路由，合并重复 ExecutionService，移除假执行进度并返回 501；【可见/运行】14188 设置页及模型接入点击/状态加载通过，53 项前端专项、Go workflow/handlers/app、相关 vet 与 Go build 通过，前端 lint/format/build 通过；全量前端 1771 通过/22 失败（Agent/素材库/导航），task check 仍被其他 Go 文件格式阻塞，task test 的 race 缺 CGO；后端新二进制已构建，自动审批拒绝替换运行实例，18087 尚未升级；10/18 阶段 2 对照 E:/Amireux/Music/AI漫剧/toonflowLocal/apps/web/src/pages/workspace/panels/canvas 手动转写成 React/xyflow：滚轮平移、Ctrl/⌘+滚轮与捏合以指针为中心缩放（zoomOnScroll=false + panOnScroll）、连线点击改为跟随指针的圆形「断开连接」按钮（移开即关）、整理画布 / 整理选中节点 / 打组 / 解组后出现「撤销整理」浮层，帮助面板补齐 G / Shift+G / F 快捷键；10/19 二轮补齐画布缺口：按住 Alt 拖动复制节点（Alt+Ctrl 连内部连线一起复制，对应 Toonflow copyOnDrag / duplicateOnDrag）、选中/拖动节点的连线高亮、Alt+G 与右键「合并分组」（mergeWorkflowGroups，须选中 ≥2 个分组并把子节点世界坐标重算到合并后的组）、画布内素材库面板（搜索/上传/预览/重命名/删除/放到画布）、节点工具栏「保存到素材库」改为弹窗选输出并真实上传项目素材、并补 Tab 在画布中间新建节点、Ctrl/⌘ + =、-、0 缩放快捷键、Backspace/Delete 删除选中节点与连线，帮助面板同步；10/19 视频节点属性对齐 Toonflow（生成模式/首尾帧/时长分辨率比例/生成音频，以真实模型目录驱动），视频节点可截取首尾帧与放大取任意帧创建图片节点，节点能力改为统一配置表 [详见](toonflow-workflow-interactions.md#2026-10-19视频节点属性与首尾帧源码对照-toonflow-videogenerationnode)；10/19 左键拖拽无法平移画布已修（框选改 Shift+拖拽），节点浮动工具栏改为悬停即显示并按能力表补全每个节点的全部动作，[详见](toonflow-workflow-interactions.md#2026-10-19左键平移与节点浮动工具栏补全)；10/19 浮动条按官方 `nodeSkeleton` 分左右两段（分隔线右侧放标记/复制节点/创建副本/下载/全屏），工具改回平铺不再收进下拉，去掉 `overflow-x-auto` 导致的右侧裁切，标记改为节点内联画笔（画笔/矩形/圆形/文本/橡皮/颜色/粗细/撤销/恢复/清空/保存，保存出「… - 标记」新节点），[详见](toonflow-workflow-interactions.md#2026-10-19左键平移与节点浮动工具栏补全)；10/19 画布快捷键文案收敛到 `lib/workflow-canvas-shortcuts.ts`（画布「画布操作」面板与设置 → 快捷键同源），补上此前按不出来的 Alt+G 合并分组、Shift+G 解组、Shift+Z 重做与 Delete 删连线，[详见](toonflow-workflow-interactions.md#2026-10-19画布快捷键清单与画布操作面板同源) | L | 🟡 |
| newtools | 画布节点底部提示词面板（引用条 / 提示词 / 模型 / 参数 / 生成） | `nodeSkeleton.vue` 的 `bottomSlot`（`bottomVisible = node.selected`、`bottomWidth=660`）+ 文本/图片生成/视频生成/音频生成节点各自的 `bottom` 模板：`promptCard` 内是 `referenceItem` 引用条 → `promptInput`（可展开的富文本提示词，@ 引用带缩略图）→ `promptFooter`（模型选择 + `generationSettings` 比例/分辨率/秒数 + 圆形发送按钮 `IconArrowUp`） | 已改为四个生成节点共用 `canvas/WorkflowNodePromptPanel.tsx`：外壳复用生成弹窗的 `GenerationComposerPanel`，提示词用同一个 `PromptEditor`（富文本 + 展开到大编辑器），模型选择统一为 `components/GenerationModelSelect.tsx`（按供应方分组、可搜索、带品牌图标），时长/分辨率/画幅/比例收进一个「生成设置」下拉（`canvas/WorkflowGenerationSettings.tsx` + `lib/workflow-generation-options.ts`：比例常驻官方通用列表、分辨率与时长按模型能力置灰并说明，未选模型时四项仍可见），视频另有生成模式与音频开关，其余参数进「参数」下拉；引用条带序号与删除，生成中/失败/未配置模型都有明确状态与文案，未接真实模型时不伪造结果 | 与官方仍有差异：提示词内 @ 引用标签（官方 `x-sender` 行内 chip）未做，引用只能通过连线产生；无圆形图标按钮的纯图标形态；视频时长开关按要求默认关闭（官方 0.1.17 默认开启），未表态时摘要条显示置灰「时长关」 | M | 🟡 |
| newtools | 画布工具模式与选区悬浮条 | `pages/workspace/panels/canvas/index.vue`：`panOnDrag = handMode ? true : [1]`、`selectionKeyCode = !handMode`、`selectionMode = Partial`、`zoomActivationKeyCode`；`components/selectionToolbar.vue`：`[水平排列][垂直排列][宫格排列] │ [创建副本][打组][解组]`，贴在选区上沿居中、按画布宽夹取、拉框时隐藏；`canvasControls.vue`（folders/sitemap/map/magnet/arrow-guide/focus-centered）、`nodeMenu.vue`（copy-plus/trash/upload/plus/arrow-back-up/arrow-forward-up/clipboard/layout-columns/layout-rows/layout-grid）；`lib/canvasShortcuts.ts` 的 `moveTool: KeyV`、`handTool: KeyH`、`pan: Space`、`arrange: Alt+Shift+KeyF` | 已接线：V 移动 / H 抓手 / 按住 Space 临时抓手 / Alt+Shift+F 整理画布；移动工具下左键是框选、中键才平移，抓手或按住 Space 才整块平移；新增 `CanvasSelectionToolbar`（排列三项 + 分隔线 + 创建副本/打组/解组），选中即出现、拉框时隐藏；节点悬浮时加淡描边，选中仍是实心主色描边；图标收敛到 `components/canvas/canvasIcons.ts`（节点图标 + 工具图标唯一映射），「添加节点」菜单每类用自己的图标，左下工具条换成官方对应的 folders/sitemap/map/route；快捷键文案只显示当前平台修饰键（Windows 写 Ctrl，macOS 写 ⌘），不再并列 | 缺官方设置页的**改键**（按录制键位/冲突检测/恢复默认）；悬浮条夹取宽度用固定值近似，极端窄画布下可能贴边；未做真实浏览器实屏复核 | M | 🟡 |
| newtools | 工作流执行面板 | `workflow-BVgqWbwe.js`："工作流执行面板""配置步骤""运行记录""下一次运行""等待确认""使用所选并继续/完成""重新生成""从头开始""补全输入：{{inputs}}""候选 {{index}}""在创作工作区打开" | 画布内 `WorkflowRunControls` 逐步运行：服务端 `workflow_runs`/`workflow_stage_runs` 持久化运行，状态机 queued→running→awaiting→completed/failed/cancelled，按依赖序只排生成节点，`使用所选并继续/完成` 提交 `slotIndex`，`重新生成` 走 reroll，`从头开始` 新建 run，取消把排队步骤标 skipped；画布节点候选数与选中下标回写服务端 | 10/23 执行面板新增「配置步骤」：按节点展开选择模型并调整该模型参数，写回画布节点后随运行使用（复用 GenerationModelSelect / WorkflowNodeParamFields）；生成预设已接入（按 image/video 步骤保存/应用/删除，写回 `modelId + params`）；文本节点 LLM 改写已补（润色/精简/扩写，流式预览后应用）；已补运行记录列表 UI，可从当前画布重新打开持久化 run | L | 🟡 |
| newtools | 工作流在生成弹窗里的入口 | `MediaGenerationDialog-C_wPklEs.js` 懒加载 `WorkflowSurface-DKekcKRB.js`，作用域 project/resource；父层共用资源栏 | 时间线工作流开关、默认单视频节点、新建/重命名/切换、本机保存/失败重试/重开恢复、素材上传选择；右栏提升至弹窗，时间线支持多分镜切换且草稿隔离 | 缺官方 `/workflow-documents` 路径（已有 `/api/v1/workflows`）、通用 section 入口多资源切换、图片/音频入口、真实执行；官方独立桌面截图 `.cache/parity/workflow-followup/13~15-official-*.png`，复刻导入/两分镜切换/刷新截图 `17~22-dev-*.png`；REA 普通弹窗分析 `.cache/rea/ordinary-generation-web.json`（47,684 AST 节点、537 findings、0 解析失败），画布分析见 `.cache/rea/workflow-web.json`；静态证据不等于执行验证；10/18 阶段 1 接入进行中：分镜/时间线共用弹窗已接入服务端 WorkflowManager，新建、切换、重命名、删除、文档/分镜隔离和 v4 保存已有实现及 34 项相关测试；用户明确画布须完整参考 Toonflow（E:/Amireux/Music/AI漫剧/toonflowLocal，localhost:3001/#/workspace），当前基础 ReactFlow 编辑器仅临时接线，不视为画布验收完成。已实读 canvas/index.vue、canvasHost.vue、canvasControls.vue、nodeMenu.vue、nodeSkeleton.vue、connection.ts 和节点插件；实屏证据 .cache/parity/workflow-stage1/toonflow-workspace.png、toonflow-node-menu.png。用户最终确认使用 React + ReactFlow 手动重写，不采用 Vue 微前端或复制源码。 10/19 已实测修复连线 SVG 0 宽不可见；导演台、局部重绘/打光/多角度/全景入口与 AAC 导出已接入，仍需完整供应商和分镜候选回写验收。10/18 已补全屏、右键/双击菜单、节点/连线操作撤销重做（当前会话最多 100 条）、选中节点及内部连线复制粘贴、文本粘贴、媒体拖入/上传/素材库选择、图片/视频/音频预览、节点名称与模型目录参数配置、依赖列布局、帮助；修复菜单坐标偏移、双击意外缩放、连线点击即删除、缩放比例和视口保存。交互设计说明见 [Toonflow 画布交互](toonflow-workflow-interactions.md)，参考录制位于 C:/Users/Amireux/.config/browser-harness/agent-workspace/recordings/toonflow-reference-20261018。10/19 继续补齐【结构】选中节点上方工具栏、下方引用缩略图及移除引用、Markdown 文本编辑/全屏预览/下载、图片标记/裁剪/宫格切分实际上传入库、视频截取当前帧、拖线到空白处筛选兼容类型并自动连接、多选横排/竖排/网格、成组/解组/缩放/复制整组、缩放输入及预设、小地图位置、节点搜索和撤销整理；分组坐标与父子关系随 v4 保存，布局按节点尺寸计算。图片/视频/音频节点已接现有生成 API、模型路由及必填参数校验、文本/媒体引用收集、异步结果轮询与重开任务恢复、候选切换及输出保存；仅接口集成与本地测试，尚未调用真实供应商验证。新增文本 LLM 流式生成、按依赖顺序逐步运行、逐节点候选确认后继续/重生成/失败重试/停止后续步骤；此运行队列仅当前画布会话有效，关闭后不自动继续。lint/format/build 与 14 项针对性测试通过，真实本地 API 保存读取验证分组尺寸/父子关系/候选/输出/视口完整保留；未消耗供应商额度测试。项目已启动于 5173/8080，Toonflow 源码已恢复读取；用户指定的内置浏览器插件初始化报 node:process 导入被禁止，本批无新增实屏验收。10/19 新增音频剪辑面板：分割/删除/粘合片段、撤销重做、剪辑结果试听、WAV 导出上传并创建新音频节点，普通音频和生成结果共用；继续实读 Toonflow audioPlayer.vue/audioClipEditor.vue，补齐跨声道峰值波形、按时长排列的片段轨道/刻度/游标、点击定位/方向键微调/Delete 删除、试听与游标双向联动；3 项针对性测试验证双声道峰值/样本顺序及删除缺口，lint/format/build 通过，尚无本批浏览器实测。已补连线传值闭环：图片/视频/音频素材节点支持输入端口，旧画布自动升级且保留原输出端口；媒体中继节点沿上游连线解析最新候选与 assetId，下游生成请求和保存素材读取同一解析结果；已覆盖生成→图片→图片→下游生成、候选切换、断线和保存重开测试，浏览器已实际打开工作流并看到端口。仍缺服务端持久化 DAG 运行/日志及分镜候选归属、图片局部重绘/打光/多角度/全景、导演台高级交互与持久化操作日志，完整复刻仍为进行中。10/19 新增服务端 `POST /projects/:projectId/media-assets/:assetId/process`（`media.Process`，仅服务端拼 ffmpeg 参数、路径不接受客户端输入）：保调变速 `atempo` 逐级 0.5–2 倍覆盖 0.1–4 倍、截取片段、提取音轨、分离音视频，结果重编码为 AAC/M4A 与 H.264/MP4 并登记为 toolbox 新素材、原素材保留；参考 Toonflow、未复制源码，画布音频节点「保持音高变速」（按 `标签 · 1.50×` 命名）与视频节点「截取片段/提取音轨/分离音视频」接入该接口。质量门禁：`go build ./...`、针对 `media` 包的 vet/gofmt、14 项处理测试（含 0.1/0.5/2/4 倍真实 ffmpeg 产物的 440 Hz 音高断言）、tsc/lint/format 与 2 项命名测试通过；工作区全量 vitest 另有 16 项失败（15 资产库 + 1 侧栏）在本次改动前的基线即已存在。真实本地 API 往返验证：临时工作区 18099 建立项目、上传 4 秒 440 Hz 测试素材，0.1/0.5/2/4 倍分别得 39.925/8.007/2.019/1.019 秒音频且音高均 440 Hz，截取得 2 秒、提取音轨 4.017 秒、静音视频仅 H.264 4 秒，文件均已落盘入库且临时目录无残留；越界速率/时间、未知操作、跨项目素材均返回 400。实测暴露并修复两个缺陷：`separate` 对音频产物求导时被类型校验拒绝、临时目录改用工作区内 `.mediago-drama/temp`。本批仍无浏览器视觉验收；本轮按 videoActions.vue 补视频胶片轨道（10 帧独立解码、拖动起止边界/键盘微调/舍弃遮罩/播放游标），修复加工临时目录父路径未创建；18088 实际上传→截取/提取音轨/静音/2 倍保调变速→入库全部成功，已清理测试素材。独立前端 5174 代理 18088（8080 被其他 Java 服务占用）。前端 lint/format/build、处理专项测试、media vet、Go build 通过；task check 仍被已有 Go 格式问题阻塞，race 因缺 CGO 无法运行；本轮修复拖线释放后的点击关闭菜单问题，保留待连接预览并补反向拖线/撤销回归；修复缩放后中间预览线坐标与线宽；文本节点编辑同步生成提示词；浏览器已确认实际连线与拖线菜单；新增可编辑人偶、运镜关键帧和 PNG/MP4 导出的 React 导演台，缺官方私有工具循环与独立场景文件，见 [交互说明](toonflow-workflow-interactions.md#2026-10-19连线显示与导演台-react-切片)；10/20 提取音轨/分离音视频已对齐 Toonflow 紧凑弹窗、修复 StrictMode 自动取消和结果叠盖，真实浏览器完成处理与画布插入并验证输出流，见 [工具修复](toonflow-workflow-interactions.md#2026-10-20提取音轨与分离音视频的弹窗及执行修复) | M | 🟡 |
| newtools | 技能包里的 flow 条目 | `PromptPackEditor-DH8viDnV.js`：`kind==='flow'` 用 `FlowEntryEditor-Bapm6Lin.js` 编辑（内嵌 WorkflowCanvas）；`PromptPacksPanel`："工作流目录""此技能包尚未添加工作流""新建空白工作流""手动创建工作流"；`/packs/:id/resources` | 后端 `domain/pack_models.go` 的 `Kind` 是自由字符串，服务层没有 flow 校验；前端技能包编辑器没有 flow 分支 | 前端缺 flow 条目的列表/编辑/新建；后端缺 `/packs/:id/resources`（常量媒体资源） | M | 🟡 |
| newtools | 工作流文档/运行 API | `/flows?projectId`、`/flow-runs`（GET 查询 / POST）、`/flow-runs/:id`、`/flow-snapshots`(POST)、`/flow-snapshots/:id`；`/workflow-documents`（GET ?projectId&scopeType&scopeId / POST）、`/workflow-documents/:id`(GET/PUT)、`/workflow-documents/:id/task-links`(GET/POST) | 已实现 `GET/POST /api/v1/flow-runs`、`GET /api/v1/flow-runs/:runId`、`POST /api/v1/flow-runs/:runId/stages/:stageId/{report,confirm,reroll}`、`POST /api/v1/flow-runs/:runId/cancel`（`report` 为自定义扩展：画布回报真实生成结果与候选数）；另有 `/api/v1/workflows`（GET/POST）、`/api/v1/workflows/:id`（GET/PUT/DELETE）、`/api/v1/workflow-templates`（GET） | 缺 `/flows` 技能包 flow 路径映射、`/flow-snapshots` 快照、`/workflow-documents`、`/workflow-documents/:id/task-links` | L | 🟡 |
| newtools | 内嵌浏览器主体 | `EmbeddedBrowser-DwScvRl_.js` 调桥接 createTab/closeTab/activateTab/reorderTabs/navigate/goBack/goForward/reload/stop/showTabMenu；能力 `embedded-browser.native@2`、`.tools@1`、`.workspace@1`；"输入网址或搜索内容""在网页中查找""新建标签页""在外部浏览器打开""收藏当前页面" | `shared/desktop/actions.ts` 只有 openPath/openProjectWindow/notification/update | 页面结构（标签栏、地址栏、查找栏、收藏栏）可本地实现；真实网页渲染依赖 Electron WebContentsView → 🅿 | M（UI）+ 🅿 | 🅿 |
| newtools | 浏览器子窗口 | `desktop-browser-C80jxvl5.js`：`/embedded-browser/import`（网页截图/导入到 Drama）、`/profiles`（浏览器 Profile）、`/upload`（选择文件/Drama 素材选择器）、`/bookmark`、`/download`（保存到 Drama 素材库）、`/downloads`、`/prompt`（插入提示词） | 7 个 `/embedded-browser/*` 路由 + `/browser`；bookmark/downloads 可用，见[说明](../dev/browser-local-data.md) | 截图/选文件/提示词注入待 Electron | M | 🟡 |
| newtools | 收藏夹 | `bookmarks-BFG73xp-.js`：`/browser-bookmarks` GET/POST、`/:id` PATCH/DELETE、`/order` PUT（"所有项目共享的常用网页"） | `browserdata` 收藏夹 CRUD/排序 + `BookmarksPanel`，见[说明](../dev/browser-local-data.md) | 按钮排序替代拖拽 | S | ✅ |
| newtools | 浏览器下载入库 | `/browser-downloads` GET、`/:id` PUT{projectId,target}、`/:id/import` POST、`/:id` DELETE；"文件将由 Drama 下载并直接进入所选素材库""全局素材库" | `browserdata` 下载列表/目标/导入/删除 + 工作台下载页，见[说明](../dev/browser-local-data.md) | 下载事件待桌面壳；目标选择仅全局 | M | 🟡 |
| newtools | 浏览器设置 | `BrowserSettingsPanel-B-JYYFoe.js`：默认搜索引擎、添加/编辑自定义搜索引擎、Profile 管理（新建/删除/清除浏览数据） | `BrowserSettingsPanel` 默认/自定义引擎 + Profile 占位，见[说明](../dev/browser-local-data.md) | Profile 管理待 Electron | S | 🟡 |
| newtools | 运行时项目框架 | `RuntimeProjectPanel/Card/Operation`、`RuntimeWorkspaceAvailability`：`/settings/runtime/projects`、`/:id/install`(POST/DELETE)、`/:id/install/cancel`、`/:id/service`(POST/DELETE)、`/:id/workflows/prepare`、`/settings/runtime/workspace` GET/PUT；`runtime.project.toasts.*`；starting 状态每 1500ms 轮询 | 无 | 缺统一的"安装→启停→日志→卸载"框架与进度轮询（本地进程管理可在 Go 侧做） | L | ❌ |
| newtools | 运行时下载源 | `RuntimeSourceSettingsPanel`：`/settings/runtime/source-settings` GET/PUT、`/active-profile`、`/official-fallback`、`/reset`；字段 python/uv/node/npm/git/mise/chromium/ffmpeg/process-compose，分组 comfyui/hyperframes/playwrightMcp/runtime | 后端 `runtimeinstall` 已实现 source-settings GET/PUT、active-profile、official-fallback、reset 与 workspace GET/PUT/DELETE；前端安装设置页可编辑四组下载源（[说明](../dev/runtime-install-settings.md)） | 安装器尚未消费配置；默认镜像地址需按官方后端校准；未做真实下载验证 | M | 🟡 |
| newtools | 超分（画布后置增强） | 官方 0.1.17 无此节点；用户 2026-10-25 要求新增，优先低显存方案 | 能力表 `upscale` 工具挂图片/视频节点；点一下在源节点右侧派生一个素材节点并显示「生成中」，2×/4× 可选；后端代理独立超分微服务（`services/upscale`，127.0.0.1:8010），结果另存项目素材，见[超分说明](UPSCALE.md) | 真实微服务已落地并实测：合成素材 720P 视频 2× 1216 秒/6144MB；**项目真实素材**（媳妇之我养全家十年，720P/97 帧）2× 3377 秒/5.78GB ≈34.8 秒每帧；写实角色图 2×→3072×2048、4×→6144×4096 实测正确。图片默认已从 anime 改为通用 `realesrgan`（anime 会抹掉毛孔睫毛，§11.2）；`tiny`/`sdpa` 更慢，现有默认已是 8G 上限（§11.3）。2026-10-26 用户要求改为「点超分直接派生节点」，弹窗与自动超分入口下线，另加设置页「画布节点」逐个禁用画布能力（§12）。当日复测：4× 图片 5248×4796 与 6144×4096、2× 视频 2560×1440（走完整产品链路约 12 分钟）均已实跑入库；「一直显示生成中」根因是任务推进只靠前端轮询，已改为服务端每 10 秒推进，刷新页面也能收敛（§12.6）；视频 4× 实测跑不完且取消无效（2 帧 42 分钟无产物、interrupt 无效需重启 ComfyUI），已按输出种类收口为只给 2×。**加速（2026-10-26 深夜）**：视频拆成「快速=逐帧 Real-ESRGAN」与「高质量=FlashVSR」两档，快速档端到端 2× 9.1 秒/帧、4× 8.7 秒/帧（5120×2880 实跑出片）、12 帧 106.4 秒（同素材原 12 分钟，6.8×）；质量档关掉 `keep_models_on_cpu` 再省 13.7%；视频 4× 只在快速档放开，见[超分说明 §13](UPSCALE.md)。**二次加速（2026-10-27）**：补上原生 2× 权重 `RealESRGAN_x2plus.pth`，2× 快速从 9.1 秒/帧降到 **1.8 秒/帧**（12 帧 21.3 秒，5×），4× 仍 8.7 秒/帧；实测 `--cache-none`、`--lowvram` 对快速档都无差异，质量档每次约 6 分钟固定初始化摊不薄；闪烁已量化——归一化纹理游动 1.04–1.07（阈值 1.2），逐帧路线未引入可见闪烁；本机 973 个节点里没有能加速这两条链路的节点，见[超分说明 §14](UPSCALE.md)。**长片 OOM（2026-10-27）**：640×640/241 帧点 4× 报 `DefaultCPUAllocator` 18.95 GB——`ImageUpscaleWithModel` 把整批帧一次性搬到 CPU float32；已改为按 `UPSCALE_CPU_BUDGET_MB`（默认 2 GB）用 ffmpeg 分段超分再拼回，实测 4× 9 段 1085 秒出 2560×2560/241 帧、2× 3 段 214 秒出 1280×1280/241 帧，帧数与源片一致，见[超分说明 §15](UPSCALE.md) | M | 🟡 |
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
- `/settings/runtime/projects`、`/:id/install`、`/:id/install/cancel`、`/:id/service`、`/:id/workflows/prepare`
- `/settings/runtime/workspace`、`/settings/runtime/source-settings`（含 `/active-profile`、`/official-fallback`、`/reset`）
- `/settings/generation/comfyui/connections`（含 `/:id`、`/:id/check`）、`/settings/generation/comfyui/bridge/prepare`
- `/debug/center/browser-link`

**3D 导演台（自有实现，非官方复刻）**：画布 3D 导演台已按「全量重写」方案换成自有 React + three.js 模块 `src/domains/generation/director-stage/`，替代并已删除旧 `WorkflowDirector3D` 与 `workflow-director*`（含测试）。数据落 `config.params.directorStage`，旧 `params.director` 不再读写、原样保留。已完成：8 素体 / 20 姿势 / 关节调节、场景与变换、群众阵列、多机位与四·十二方位截图、模型导入（IndexedDB + FBX/OBJ）、多轨时间轴（30fps 吸附 + rAF 回放）、MP4 导出（1280×720@30 6Mbps）、点节点内容即全屏、截图/视频落素材建节点、空格播放、运动轨迹、撤销/重做。未完成：滚轮平移与 Ctrl+滚轮缩放、模型缺失跨设备继承；浏览器实测截图证据待补。清单与验收见 [计划](docs/dev/director-stage/PLAN.md)、[验收表](docs/dev/director-stage/ACCEPTANCE.md)。

**导演台 AI 场景助手与场景计划 API（2026-10-28）**：节点下方输入框自动关联当前分镜并显示「已关联分镜」标记，同一个 AI 会话读取分镜 + 用户补充要求，生成可编辑基础场景；服务端新增 `POST /api/v1/projects/{projectId}/director-stage/plan`，返回经过枚举校验、数值夹紧和 upsert 语义的场景计划，不直接改用户项目。实现、契约、数据安全边界和对外暴露要求见 [导演台 AI 场景助手](docs/dev/director-stage/AI-SCENE-ASSISTANT.md)。10/28 修正：导演台 AI 输入框新增可见技能条，默认「分镜与空间连续性」`/drama-storyboard-shot`；输入 `/` 或全角 `／` 弹出同一份 Skill 列表，可切换/移除，选择随请求以 `【使用技能】/...` 带给规划器，解决此前该入口没有斜杠技能入口的问题。证据：`DirectorAssistantPanel` 5 条测试、浏览器实屏 `.cache/director-skill-selected.png`、`tsc -b` 与 `oxlint` 通过。

**导演台动作关键帧与运镜（2026-10-28）**：角色支持 `pose`/`position`/`rotation` 轨，当前机位支持 `position`/`fov` 轨；修复导出渲染未同步采样机位的问题。段02 已写入三人起势/动作/收势和主机位推近，导出归一为 10.500s（315 帧），`freezedetect` 无超过 1 秒的静止段，见 [动作与运镜](docs/dev/director-stage/AI-SCENE-ASSISTANT.md#10-动作与运镜2026-10-28)。当前限制：AI 场景计划仍未输出动作节拍/运镜关键帧，本次段02 是数据驱动的手工验证，不是 AI 自动生成。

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

### 导演台 UI 复刻：按上游 CSS/DOM 重建骨架（2026-10-23）

上游包 `web/public/director/assets/index-*.js|css` 里可提取真实设计规格（中文文案 302 条 + 布局尺寸），已整理成对照基准 `docs/dev/director-stage/UPSTREAM-UI.md`。

按该基准重排后的骨架：顶栏 70px 三列（标题「3D导演台」/ 导演视角·机位视角分段开关 / 右侧状态）、视口铺满、**底部居中胶囊工具条**（bottom 40px、圆角 999px、blur）、**左侧 220px 覆盖式栏**、**右侧 300px 属性面板（随选中对象切换）**、**底部覆盖式时间轴**；视角开关只保留在顶栏一处。

尚未对齐（按优先级）：左栏只放对象树+搜索（场景设置移入右侧「场景」面板）、角色面板拆「属性/姿势」两页签、预设网格 4×57px、字段高 40px、面板卡圆角 18px、机位面板「截图/列表」两页签、截图查看器大图/缩放/下载/清空、场景自身平移旋转缩放、天空颜色 HEX、六向轴向视角、时间轴拖高、模型库改为弹层且只支持 FBX。
### 导演台：补齐「添加角色/群众/道具/机位」入口（2026-10-23）

之前视口工具条只有画幅、构图线、截图、导出——**没有新增对象的入口**，等于上游的「添加角色 ▾（8 种素体）/ 添加群众 / 模型库 / 添加机位」整组缺失。现已按上游补齐：

- `DirectorStageToolbar`：添加角色（点按用当前体型新增）+ 体型下拉（`选择角色体型`，8 种素体逐字对齐：男性/女性/宽厚/健壮/纤细/少年/儿童/二头身）、添加群众、添加道具 ▾（6 种几何体）、模型库（切到右侧「模型」面板）、添加机位。
- 外壳持有「新增体型」状态，动作直接调 `state/project-operations` 的 `addCharacter`/`addCrowd`/`addGeometry`/`addCamera`，视图层不写业务逻辑。
- 截图按钮文案对齐上游：`当前机位截图` / `四方位截图` / `十二方位截图`。
- 测试：工具栏 8 条（含「下拉恰好 8 种素体」「选体型回传并收菜单」），导演台 27 文件 / 291 测试全绿。

架构约束（不因赶 UI 而松）：新增对象只经由 `state/project-operations`；视图只发回调；体型来源仍是 `spec/body-types.ts` 单一事实源；主题仍只跟 chrome 走。
### 导演台：左右栏结构对齐上游（2026-10-23）

按 `UPSTREAM-UI.md` 的 CSS/DOM 事实改结构，不再自己排版：

- **左栏（220px）= 场景对象树**：新增搜索框（`搜索场景内容`、`请输入搜索内容`）、按 **角色 / 道具 / 机位** 分组（`{title}分组`）、行内可见/锁定/删除，空场景与「未搜索到内容」各有提示。原来混在左栏的「添加对象」与场景参数已移出。
- **右侧属性面板（300px）= 四个页签：场景 / 角色 / 模型 / 机位**，与上游一致；群众并入「角色」面板（上游就是角色面板内的群众分组），变换并入「角色」「模型」的属性区，不再单独占页签。面板仍随选中对象自动切换（角色→角色、道具→模型、机位→机位、点空白→场景）。
- **场景面板**：补上场景自身**平移/旋转/缩放**（X/Y/Z 滑杆 + 整体缩放）、天空颜色**取色器 + HEX 双入口**，地面与网格、全景球参数保留。
- 新增对象入口只剩工具条一处，避免与左栏重复。

证据：`DirectorObjectTree.test.tsx`（6 条：分组、空提示、搜索过滤、选中、可见/锁定互不影响、删除清空选中）、`DirectorScenePanel.test.tsx`（4 条：场景变换、开关与滑杆、天空色双入口、限位夹取）。导演台 28 文件 / 293 测试全绿。
### 导演台：全景图链路 + 工作流双向接线（2026-10-23）

**入边（新）**：`lib/director-panorama.ts` 的 `directorPanoramasOf(graph, nodeId)` 只认 **输出声明的 `dataType === "IMAGE"`**（或连线自身标了 IMAGE），不写 `node.type ===`；连到导演台的图片即候选全景图，带 `edgeId`/`sourceNodeId`。`WorkflowNodeView` 把它传给导演台，`onRemovePanorama` 走 `disconnect(edgeId)` 删边——导演台里断开，画布上的线同步消失。

**出边（新）**：`onAssets` 改为 `insertAssets(assets, workflowSpinoffPosition(...), { outputOf: node.id })`，截图与视频节点创建后自动从导演台连线过来，不再是散落素材。

**全景图功能（对齐上游）**：`DirectorProject.panorama` 为**只增字段**（`{kind: workflow|local, url, fileName, projection, edgeId?, sourceNodeId?}`），解析失败只当没设置、不判整份文档损坏；`state/project-operations.ts` 新增 `setPanorama`；`ui/DirectorPanoramaPanel.tsx` 提供来源列表、连接状态（`未连接全景图` / `未选择全景图，可从下方来源里选一张`）、缩略图、使用/断开/删除、`导入全景图`（仅 JPG/PNG/WEBP，尺寸读不出显式报错）；视口新增 `panoramaUrl` 用 `TextureLoader` 真正贴图（`setPanoramaTexture` 此前无调用方），加载失败给 `role="alert"` 提示。

证据：`lib/director-panorama.test.ts`（4 条：图片输出→候选、等距柱状投影、非图片/空值/连到别处不算、无连线为空）、`ui/DirectorPanoramaPanel.test.tsx`（7 条：未连接提示、未选择提示、使用写入、使用中态、删除只清当前图、断开删边并清图、格式不支持报错）。整域 118 文件 / 937 测试全绿，`oxlint 0/0`，`vite build` 通过。

仍未做：③ 截图作为节点候选、视频作为本节点输出；④ 素材库 3D 模型复用；以及 `UPSTREAM-FEATURES.md` 里的面板内部页签、六向视角、截图查看器、时间轴拖高。
### 导演台：角色/机位面板页签与截图查看器（2026-10-23）

- **角色面板拆成「属性 / 姿势」两页**（上游同构）：属性页 = 变换 + 8 种素体 + 配色（预设色 + 取色器 + `角色颜色 HEX`）；姿势页 = 20 个姿势预设 + 25 条关节滑杆。
- **统一缩放**：`DirectorTransformPanel` 增加 `统一缩放` 一条滑杆，一次写三轴（角色与道具共用，不写两份）。
- **机位面板补变换**：`旋转 X/Y/Z` 逐轴写回，位置/旋转互不影响。
- **截图查看器重做为上游形态**：`查看截图 {name}` 大图、`放大图片`/`缩小图片`（1×→1.5×→2×→3×）、`下载图片`、逐张 `发送到画布 {name}`、`删除截图 {name}`、`清空全部`；工具栏带 `相机截图查看器工具栏` 语义。发送改成把「留下的那些」交出去，删掉的不再落库。

证据：`DirectorCharacterPanel.test.tsx`（10 条，含页签默认态、属性页无姿势滑杆、姿势页 25 滑杆、HEX 双入口、统一缩放写三轴）、`DirectorCameraPanel.test.tsx`（10 条，含旋转互不影响）、`DirectorCaptureViewer.test.tsx`（8 条，含缩放档位、单张发送后移除、清空收起、下载文件名）。整域 118 文件 / 948 测试全绿。

仍缺：六向坐标切换、机位「截图/列表」页签与切换机位入口、模型库弹层、时间轴拖高、自动帧；工作流③④（截图变候选、视频变输出、素材库模型复用）。
### 导演台 ⇄ 工作流：出边连线与双向候选（2026-10-23）

**出边（②）**：导演台节点此前只有入端口，截图/视频落成节点后接不回去。现在 `workflow-node-capabilities.ts` 的 `director3D` 增补两个 source 端口：`capture`（IMAGE，截图）与 `video`（VIDEO，视频）。`insertAssets` 的 `connectFrom.handleId` 改成可省略，省略时按**素材数据类型**在能力表里挑端口（用既有 `handleSupportsType`，不另写判断）；老节点没存这个端口时就地按能力表补一条再连线——只增不改，不动已有字段。

**双向（③）**：截图除了落成画布节点，同时并进导演台节点自己的 `candidates`（`{url, dataType:"IMAGE", assetId}`），导出视频写进本节点 `outputs.video`。下游引用导演台时直接拿到截图候选与视频输出，不必先去追那些派生节点。

**模型面板（④ 的上游形态部分）**：`我的模型`标题 + 数量、`暂无任何模型`、空列表时显示「导入模型（.fbx / .obj）」、有素材时显示「重新导入模型（.fbx / .obj）」。

证据：`workflow-node-capabilities.test.ts` 新增「导演台端口」两条断言（两个输出端口 id/类型、入端口仍是唯一多类型参考口）；整域 119 文件 / 951 测试全绿，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.33s。

**未完**：④「画布素材库里的 3D 模型直接放进导演台」当前无法落地——`MediaAssetKind` 只有 `image | video | audio | text`，全仓（排除 director-stage）没有任何 `.glb/.fbx` 支持，画布侧还不存在 3D 模型资产类型。要真做需要先决定模型资产放在哪：扩 `MediaAssetKind` 加 `model`（动服务端 + 全画布筛选），还是让导演台自己维护一份项目级模型库。等用户定。
### ④ 模型来源已定：扩素材库类型（2026-10-23，用户选定）

用户选择「扩 `MediaAssetKind` 增加 `model`」，把 3D 模型做成素材库第一类公民，而不是塞进导演台私有库。落地要点（下一步）：

- **服务端**：`internal/service/shared/asset_files.go` 已有 `AssetKindImage/Video/Audio/Text/Binary`，新增 `AssetKindModel = "model"`；`KindFromMIMEType` 补 `model/gltf-binary`、`model/gltf+json`、`model/obj` 等，并为 `.glb/.gltf/.fbx/.obj` 加扩展名兜底（这几类文件常见 `application/octet-stream`，只靠 MIME 会落到 `binary`）。`service/media/store.go` 的 `MediaKind*` 别名同步加一行。
- **前端**：`domains/workspace/api/media.ts` 的 `MediaAssetKind` 加 `"model"`；上传白名单与画布素材库筛选各加一类。
- **导演台**：`DirectorModelPanel` 增加「素材库模型」区，`放入场景` 时按 URL 取字节写进 `AssetBinaryStore`，再 `addModelAsset` + `addModelProp`（沿用现有导入路径，不新写一套）。

约束不变：只增类型，不改既有 kind 语义；历史数据里的 `binary` 一律不动。
### ④ 落地：素材库新增 model 类型，画布模型可直接进导演台（2026-10-23）

**服务端**：`internal/service/shared/asset_files.go` 新增 `AssetKindModel = "model"`；`KindFromMIMEType` 认 `model/gltf-binary`、`model/gltf+json`、`model/obj`、`application/x-fbx`；新增 `KindFromFileName` 按扩展名兜底 `.glb/.gltf/.fbx/.obj/.stl/.ply`——这几类文件常报 `application/octet-stream`，只靠 MIME 会落成 `binary`。`service/media/store.go` 加 `MediaKindModel` 别名、`isSupportedMediaAssetKind` 放行 model，并用 `mediaKindOf(mimeType, fileName)`（文件名优先、MIME 兜底）替换三处裸 MIME 判断；扫描同理。

**前端**：`MediaAssetKind` 与 `AssetLibraryKind` 各加 `"model"`；画布素材库、素材库按钮、素材面板的类型徽标与图标补 `模型` / `Box`；四处上传 accept 追加 `.glb,.gltf,.fbx,.obj`；`mediaAssetGenerationAsset` 对 model 返回 `null`（模型不是生成结果），并删掉因此不再被调用的 `mediaAssetSelectionKey`。

**导演台**：`ModelFileKind` 加 `"glb"`，`modelFileKind` 认 `.glb`；`stage/model-loader.ts` 新增 `loadModelFromBufferAsync`（GLB 走 `GLTFLoader.parse` 的 Promise，FBX/OBJ 仍走同步实现），视口统一改用异步入口。`DirectorStageShell` 新增 `libraryModels` 与 `useLibraryModel`（按 URL 取字节 → 写 `AssetBinaryStore` → `addModelAsset` + `addModelProp`，与本机导入同一条落库路径，错误显式提示）；`DirectorModelPanel` 增加「素材库模型 / 放入场景 {name}」；`WorkflowDirectorStage` 用 SWR 拉 `kind: "model"` 的素材传给导演台。

证据：`asset-store.test.ts`（`.glb` 识别为 `glb`、`.stl` 仍返回 null）、`DirectorModelPanel.test.tsx`（素材库模型可放入场景、空列表不显示该段）、`media` 与 `shared` 两个 Go 包测试全绿、`go build ./...` 通过。整域 119 文件 / 953 测试、`oxlint 0/0`、`vite build` 通过。

至此 ①②③④ 四条工作流结合通路全部打通。
### 导演台 UI 收尾项（2026-10-23）

- **顶栏收起/展开**：`DirectorStageShell` 增加 `collapsed` 状态，顶栏右侧 `收起` / `展开` 按钮切换（`aria-pressed`），收起时左侧对象树、右侧属性面板、时间轴一起让位，只留视口与浮动工具条，对应上游 `收起` / `展开`。
- **时间轴拖高**：底边加 `role="separator"` 的 `拖动调整时间轴高度` 把手，指针事件实现，高度夹在 120–420px。
- **六向坐标切换**：`DirectorAxisSwitcher` 六个按钮（`切换到 X/Y/Z 正向|反向视图`），走视口句柄新增的 `setAxisView`，保持当前观察距离、顶/底视自动换 up 向量。
- 角色面板「属性 / 姿势」页签、机位旋转 XYZ、截图查看器（大图/缩放/下载/单张发送/删除/清空）、模型面板「我的模型 / 暂无任何模型 / 重新导入模型」均已完成。

验证：整域 30 文件 / 315 测试，全仓 344 文件 / 2509 测试，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.38s，`go build ./...` 与 `internal/service/{media,shared}` 测试通过。

**余下（按上游清单 1/4/5/7 项）**：视口原生 gizmo（`3D视口原生坐标控件`）、机位面板「截图 / 列表」页签与 `暂无摄像机截图` 空态、模型面板的模型库弹层/统一缩放/颜色 HEX/球形半径、时间轴`自动帧`。这些都需要先确认上游行为再动手，不臆造。
### 道具颜色接管 `setPropColor`（2026-10-23）

`state/project-operations.ts` 里的 `setPropColor` 之前没有任何调用方，属于死代码。新增 `ui/DirectorPropHuePanel.tsx` 在**模型页**（选中道具时）给出 `道具颜色` 取色器 + `道具颜色 HEX` 输入，两个入口写同一个值；只有基础几何体道具出现这一段——导入的模型自带材质，改颜色看不到效果，所以这里直接不渲染，避免给出无效控件。

证据：`DirectorPropHuePanel.test.tsx` 两条（取色器与 HEX 写入同一颜色；导入模型时不渲染）。整域 120 文件 / 955 测试，`oxlint 0/0`，`vite build` 2.40s。
### 机位截图页签 / 模型库弹层 / 时间轴自动帧（2026-10-23）

三处按 `UPSTREAM-UI.md` 补齐：

- **机位面板「截图 / 列表」页签**（上游 `摄像机右侧属性面板` 的两页）：`DirectorCameraPanel` 加 `role="tablist"`，`列表` 页放原有属性，`截图` 页列 `相机截图列表`，空态 `暂无摄像机截图`，带 `清空全部`（无截图时禁用）。截图来自 `DirectorStageShell` 新增的 `captures` 会话态——与 `pendingShots` 分开：预览可以删掉某张，`截图` 页要留住拍下来的那些。
- **模型库弹层**：上游 `模型库` 是 `div.model-library-panel[role=dialog][aria-label="模型库"]`，不是右侧页签。工具条 `模型库` 改为打开 `DirectorModelLibraryDialog`，弹层内容直接复用 `DirectorModelPanel`（我的模型、`暂无任何模型`、`本地导入`、`导入模型`、素材库模型），只有框和 `关闭模型库` 是新的，避免两套列表行为跑偏。条目删除文案对齐为 `删除模型 {name}`。
- **时间轴 `自动帧`**：状态层新增纯函数 `autoKeyframe(previous, next, targetId, time)`——只比较 `animatedProperties` 覆盖的属性，值真变了才 `upsertKeyframe`，因此撤销/重做和无关提交不会塞重复帧；`commit` 在开关打开且有选中对象时把它串在写回之前；UI 是时间轴上的 `role="switch" aria-label="自动帧"`。

证据：`DirectorCameraPanel.test.tsx`（13 条，含页签默认值、空态、清空回调）、`DirectorModelLibraryDialog.test.tsx`（3 条）、`timeline-operations.test.ts` 新增「自动帧」2 条（改过的属性补帧、没改不补；值没变不写帧）。整域 121 文件 / 963 测试，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.35s。

余下仍是：视口原生 gizmo（`视口原生坐标控件`）、`球形半径`。
### 视口原生坐标控件（2026-10-23）

上游 `视口原生坐标控件` 就是 three.js 的 TransformControls。新增 `stage/transform-gizmo.ts`：

- `createTransformGizmo({ camera, domElement, onCommit, onDraggingChange, onChange })` 负责挂载/卸载（`attach(root | null)`）、`setVisible`（截图/录像时隐藏）、`dispose`；r169 起 gizmo 本体不再直接挂场景，改用 `controls.getHelper()` 交给视口。
- `gizmoTransformOf(root)` 把 three 的弧度换算成项目数据的角度制，一次换算收口在一处，视图层不再各算一遍。
- 拖拽期间 `dragging-changed` 关掉轨道相机（否则拖手柄会同时转视角），选中变化时的重挂载会跳过拖拽中（否则手柄会跳回原点）。
- 三处出图路径（单张截图、连拍、录像）都在渲染前 `setVisible(false)`、`finally` 里恢复，gizmo 不会出现在成片里。
- 写回走既有的 `setObjectTransform`，因此和面板滑杆走同一条数据路径，撤销栈也一致。

证据：`stage/transform-gizmo.test.ts` 覆盖弧度→角度换算；整域 122 文件 / 964 测试，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.38s。

至此 `UPSTREAM-FEATURES.md` 缺口汇总里只剩 `球形半径`（语义待确认，不臆造）。

### 素材库模型与全景来源失效（2026-10-23）

- **素材库 3D 模型可放进导演台（目标 ④）**：素材库新增 `model` 资产类型（服务端 `MediaKindModel` + 扩展名判定 `KindFromFileName`，前端 `MediaAssetKind` 增 `"model"`，素材库角标/图标/文案「模型」），上传接受 `.glb/.gltf/.fbx/.obj`。导演台模型面板列出「素材库模型」，点「放入场景」按 URL 取字节写入素材存储再摆进场景（与「导入本机模型」同一条落库路径，不复制文件）。顺带补上 `.glb` 渲染：`loadModelFromBufferAsync` 走 `GLTFLoader.parse`，同步 `loadModelFromBuffer` 仍只管 fbx/obj。
- **全景图来源失效自动清理（目标 ①）**：`lib/director-panorama.ts` 新增 `panoramaSourceMissing(panorama, panoramas)`——工作流来源在全景候选里找不到同 `edgeId` 的入边即失效，本机导入不受影响。`DirectorStageShell` 用 `useEffect` 在失效时 `onChange(setPanorama(project, null))`，至此「画布侧删边 / 上游换图」与「导演台内点断开」两条路都收干净。
- **截图候选与视频输出（目标 ③）** 的业务判断收进 `lib/director-output.ts` 的 `directorOutputPatch`，画布视图只负责调用，符合「视图层不写业务」。
- **出边自动连线（目标 ②）** 的端口挑选与补端口收进 `lib/workflow-canvas-editing.ts` 的 `connectInsertedNode`，`insertAssets` 只留一行调用，并补了 4 条单测（截图走 `capture`、视频走 `video`、旧节点补端口、来源缺失不抛错）。

证据：`lib/director-panorama.test.ts`（8，含失效判定 4 条）、`lib/director-output.test.ts`（4）、`DirectorModelPanel.test.tsx`（8）、`MediaGenerationWorkspace` 类型回归；全仓 348 文件 / 2528 测试通过，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.34s，`go build ./...` 与 `internal/service/{media,shared}` 测试通过。实现细节与事故教训见 [导演台验收记录](../dev/director-stage/ACCEPTANCE.md)。
### 角色模型与右侧面板结构（2026-10-23）

- **角色模型换成上游 UE4 人偶 GLB（本轮修复）**：上游角色是 `models/ue-mannequin-retopology.glb` 网格 + Biped 骨骼，我们的胶囊拼装是自造路径。现按上游落地：模型与许可入库 `apps/workspace/public/director/models/`，`spec/rig-bones.ts` 收口骨骼名/体型缩放/身高/角度上限/位移单位换算，`stage/ue-mannequin.ts` 负责克隆与装配（`snapshotRig`/`applyRigPose`/`alignToGround`），胶囊路径保留为后备并按上游几何重写（补接缝环、五官、手指、脚趾帽，肩髋改全宽）。顺带修掉「角色重建后名字牌永久消失」的存量 bug（`root.clear()` 连标签一起摘）。
- **右侧属性面板结构对齐上游（本轮修复）**：删掉自己加的全局四页签，改为**面板跟着选中对象切换** + 面板自带标题，页签由面板内部维护（角色属性/姿势、摄像机截图/列表）；左右侧栏改成上游悬浮圆角卡片（18px + 阴影 + 半透明），顶栏动作按钮 36×36 / 圆角 10px。
- **仍欠**：时间轴与侧栏折叠联动（上游独立开关）；截图查看器缺大图/缩放/下载/删除/清空；角色面板与上游逐项比对（滑杆分组、预设网格尺寸）留待下一轮。

证据：`spec/rig-bones.test.ts`（16）、`stage/ue-mannequin.test.ts`（9）、`rig/mannequin.test.ts` 与 `rig/skeleton.test.ts` 断言更新；生成域 125 文件 / 1001 测试通过，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.61s 且产物内含模型与许可。实现细节见 [导演台验收记录](../dev/director-stage/ACCEPTANCE.md)。

### 导演台 UI 差异清单与补齐（2026-10-23）

取证：抽上游导演台整包 `index-C2rINwrZ.js` 的全部中文界面文案（去重 304 条）逐条比对实现，
已覆盖 194、疑似缺 110；对疑似缺的再读上游 DOM 结构判定性质。**结论：110 条里真缺的只有 5 项
（3 项结构 + 2 项行为差异）**，其余为文案/aria 写法差异或早已实现。完整清单见
[上游 UI 基准](../dev/director-stage/UPSTREAM-UI.md)。

- **已补（真缺结构）**：视口画幅遮罩（画幅框外压暗，`.ds-aspect-overlay`；**2026-10-23 更正**：先前记的「用 `box-shadow` 大扩散替代上游 `mask-composite`+blur、没有模糊层」已过期——现在按上游做法补齐了 `mask-composite: exclude` 挖洞 + `backdrop-filter: blur(22px)`，洞的位置由组件实测画幅框偏移写入 veil 的 padding，只有不支持遮罩相减的浏览器才退回 `box-shadow`）；时间轴列表列头「场景轨道」；模型库顶部「模型分类」页签（`role=tablist` + 「我的模型」）；对象树里的**群众成员预览**（`<ul aria-label="<名> 成员预览">`，成员带选中）；时间轴与侧栏折叠**解耦**（上游时间轴常驻）。
- **已对齐（文案/aria）**：变换滑杆按对象类型加前缀（角色位置 X / 模型位置 X / 机位位置 X、机位旋转 Y、角色统一缩放、模型统一缩放）；构图线 → 九宫格辅助线；道具颜色 → 模型颜色 / 模型颜色 HEX；行数/列数 → 群众行数/群众列数；视野 → 视野角度 (FOV)；总时长 → 时间轴时长；播放头 → 时间轴播放头；导出视频 → 导出视频到画布 / 正在导出… N%；关键帧 aria → 「X 秒关键帧」；独立滑杆补「滑杆」后缀（场景缩放滑杆 / 地面高度滑杆 / 地面透明度滑杆 / 全景球半径滑杆 / 全景球水平旋转滑杆 / 统一缩放滑杆 / 机位 FOV 滑杆，三轴滑杆不加）。
- **已补（可见结构）**：注视目标从「两个按钮 + 二级下拉」合并成上游的单个 `select`（aria「注视目标模式」，选项「手动坐标」+ 各对象），只有手动模式才显示三轴注视点滑杆。
- **更正旧结论**：第 566 行「截图查看器缺大图/缩放/下载/删除/清空」**不成立**——`DirectorCaptureViewer` 早已有放大/缩小/下载/删除/清空全部/发送到画布；「全景球半径」「全景球水平旋转」也早已在场景面板实现（`scene.panoramaRadius` / `scene.panoramaYaw`）。
- **仍欠（旧结论，已被下表取代）**：模型库列表结构已在 2026-10-23 补齐，见本节末尾「模型库浮层重做」。

证据：导演台 35 文件 / 352 测试通过（新增群众成员预览 1 条），全量生成域 125 文件 / 1002 测试通过，`oxlint 0/0`，`tsc -b` 干净，`vite build` 2.26s（CSS 295.19KB / gzip 47.49KB）。

#### 更正：导演台外面多套了一层弹窗外壳（2026-10-23）

上一批结论说「UI 差异只剩文案」，**不成立**。漏看的是渲染入口：`WorkflowDirectorStage` 用
`GenerationModalShell` 打开导演台，而那个共享外壳统一带标题栏和圆角卡片，于是用户看到两个标题
（弹窗「3D 导演台」+ 导演台顶栏「3D导演台」）、两个关闭按钮、`rounded-lg + border + shadow-2xl`
卡片坐在半透明遮罩上，高度还是 `h-[92vh]`，与「点击就直接全屏」的要求冲突。

已修：`GenerationModalShell` 加 `bare` 选项（整屏 100vw/100dvh、无标题栏、无圆角边框阴影，
`title` 降级为 sr-only 读屏标题），导演台改用 `bare`；退出入口移到导演台顶栏操作区
（新增 `DirectorStageShell.onExit`，上传/导出中不显示）。其他弹窗不传 `bare`，行为不变。
细节见 [导演台验收](../dev/director-stage/ACCEPTANCE.md)。

#### 模型库浮层重做（2026-10-23）

原实现是居中的 420px 卡片，里面嵌 `DirectorModelPanel` 的列表行，与上游结构完全不同。
上游实测结构（`index-BNxBGVsU.css` + `index-C2rINwrZ.js`）：

- 浮层 `.model-library-panel`：500×360、radius 12、`panel/0.9` + `blur(32px)`、z-index 35
- 标题栏 41px（标题「模型库」+ 28×28 关闭按钮，aria「关闭模型库」）
- 页签 40px（`我的模型`，`is-active` 下 28×3 accent 下划线）
- 内容二选一：
  - 有模型 → `.model-library-grid[role=list][aria-label="模型列表"]`，`repeat(6,66px)` + gap 10/20 + padding 20；
    卡片 66px（66×66 缩略图 radius 12 + 名字省略号），点击 aria「添加模型 X」= 加进场景并关浮层，
    悬浮/聚焦时右上角出现 20×20 圆形删除按钮（aria「删除模型 X」），网格最后一张是「本地导入」卡
  - 没模型 → `.model-library-empty-state[role=status][aria-label="暂无任何模型"]`：24×24 图标 +「暂无任何模型」+「本地导入」按钮（88×30 r8）

已按此重写 `DirectorModelLibraryDialog`，并保留我们自己的两点差异（都是必要功能，不是走样）：
「素材库模型」作为第二个页签（画布 3D 素材联动要用，上游没有这个概念）；
缺失素材在缩略图右下角加红点（`missingAssetIds`，上游没有这个提示）。
`DirectorModelPanel` 仍留在右侧属性面板用，未删除。

**仍欠**：上游卡片有真缩略图（`model-library-thumb-image`，`thumbUrl` 有值时才渲染 `<img>`），
我们的 FBX/OBJ 没有缩略图来源，现在统一走 24px 立方体图标占位。要真缩略图得先有模型预览渲染管线。

验证：`oxlint 0/0`、`tsc -b` 干净、`DirectorModelLibraryDialog.test.tsx` 8 项通过、
全量生成域 125 文件 / **1007** 测试通过、`vite build` 2.35s。

#### 两个功能缺陷：添加角色看不见 + 导演台卡（2026-10-23）

用户实测反馈「导演台特别卡，添加角色也没有在上面展示」。两个独立根因：

1. **新对象一律落在原点**：`addCharacter` / `addGeometry` 的默认位置是 `[0,0,0]`，而默认场景的
   主角本来就在原点——对象确实加进 `project.objects` 了，对象树也会多一行，但它和主角**完全重合**，
   视口里看不出任何变化，观感就是「点了没用」。`scene-builder` 的 `createView` 是一直有把新对象
   `world.add` 进场景的，所以问题不在渲染侧。
   修法：`state/project-operations.ts` 新增 `nextFreePosition(project)`——从原点沿 +X 每 1.5m 试位，
   中心距小于 0.6m 视为占用；`addCharacter`、`addGeometry`、`addModelProp` 统一走它（原来是各自
   写 `count * 1.5`）。显式传了 `position` 的调用方不受影响。
   群众锚点**没动**：`crowd.ts` 的「锚点 + 网格偏移」是既有约定，有 4 条测试守着，不在这次收口范围内。

2. **渲染循环每帧无条件重绘**：`DirectorStageViewport` 的 rAF 循环里不管有没有变化都
   `renderFrame()`，等于空转 60fps；再叠加 `preserveDrawingBuffer: true`（使浏览器无法丢弃后台缓冲）、
   `antialias`、`PCFSoftShadowMap`、`pixelRatio` 上限 2 和整屏 100vw×100dvh 画布，导演台必然发烫卡顿。
   修法：改成**按需重绘**——`needsRender` 标志位，只有数据同步、尺寸变化、选中变化、轨道相机真的动了
   （`controls` 的 `change` 事件，含阻尼）才出一帧；播放动画仍由 `animationTime` 变化的 effect 驱动。
   `preserveDrawingBuffer` 改 `false`：截图和录制都是「渲染完立刻取」（同一帧内 `toDataURL` /
   `captureStream(0)` + `requestFrame`），不需要常驻绘制缓冲。

新增 `project-operations.test.ts` 4 条落位测试（新角色不重合、连续加多个互不重合、几何体避开、
显式位置不被覆盖）。验证：`oxlint 0/0`、`tsc -b` 干净、全量生成域 125 文件 / **1011** 测试通过、
`vite build` 2.33s。

#### 交接：导演台 UI 收口转给能看界面的接手方（2026-10-23）

上一手**看不到屏幕、无法读图、没有浏览器自动化**，只能靠上游 CSS 实测值 + DOM 结构 + 单元测试
推断界面，已经在「UI 还是不对」上返工多轮（漏看共享弹窗外壳的标题栏、误判截图查看器与全景球
参数缺失）。剩余工作基本都要「跑起来看」才能收口，故整理交接文档：
[导演台 UI 复刻交接](../dev/handoff-director-stage-ui.md)。

文档内含：用户六条需求与验收状态、上游参考位置与提取方法、代码地图与分层铁律、已完成清单、
P0/P1/P2 待办（逐块肉眼校准清单、模型库缩略图、遮罩模糊层、道具/模型命名、左右镜像、未实测交互）、
验证命令、协作规则与踩坑（含「禁止用 PowerShell 改 UTF-8 源码」）。

#### 播放性能拆分 + 画幅遮罩补模糊（2026-10-23）

接着上一批把两个「不需要看界面也能确认」的问题修掉：

1. **播放时每帧全量 sync 场景**：`DirectorStageViewport` 原来一个 effect 同时依赖
   `project` 和 `animationTime`，于是播放时每帧都跑一次 `stage.sync(project)`——遍历全部对象、
   换材质、刷名字牌，每秒 60 遍。现在拆成两个 effect：`sync` 只依赖 `project`；
   播放头变化只做「采样覆盖」（`applyAnimation` + 出帧），不动场景结构。顺序靠同一组件内
   effects 的声明顺序保证（先同步底稿，再覆盖显示）。
   另外上一批已把 rAF 循环改成按需重绘，两处合起来是「卡」的主要来源。
2. **画幅遮罩补齐上游的模糊层**（更正旧取舍）：`DirectorStageFramingOverlay` 现在量出画幅框
   相对视口的偏移，写成 `.ds-aspect-veil` 的 padding，用
   `mask-clip: content-box, border-box` + `mask-composite: exclude`（`-webkit-` 前缀为
   `mask-clip` + `-webkit-mask-composite: xor`）把画幅那一块挖空，遮罩层本身做
   `backdrop-filter: blur(22px)` + 压暗——与上游观感一致。
   不支持的浏览器由 `@supports not (...)` 退回原来的 `box-shadow: 0 0 0 100vmax` 压暗，
   不会出现「整个视口被盖住」；`getBoundingClientRect` 量不到尺寸时**不挂 veil**，同样退回。
3. 测试：`DirectorStageFramingOverlay.test.tsx` 从 5 条加到 7 条——补「按实测偏移挖洞」
   （stub `getBoundingClientRect`，断言 veil 四边 padding）与「量不出尺寸不挂遮罩」；
   断言从「按位置取第一个子元素」改成按 `.ds-aspect-frame` 类名定位，不再依赖 DOM 顺序。

验证：`oxlint 0/0`、`tsc -b` 干净、全量生成域 125 文件 / **1013** 测试通过、`vite build` 3.16s。

仍未做（都需要看界面，见交接文档 P0/P1）：逐面板肉眼校准、模型库卡片真缩略图
（需模型预览渲染管线）、「道具/模型」命名统一（待定词）、左右镜像（需用户确认）。

### 导演台左栏视觉校准（2026-10-23）

| 功能点 | 上游证据 | 我们现状 | 缺口 | 工作量 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 导演台对象树 | 上游实屏：搜索/对象图标、45px 行高、可见性和锁定图标 | 已据实屏与用户附件修改图标、行高和单一滚动容器，保留删除能力及主题令牌 | 内置浏览器控制工具不可用，修改后外观与主题切换待实测；其余逐块差异见 [对照清单 F 节](../dev/director-stage/UPSTREAM-UI.md#f-实屏复核差异2026-10-23本次先记录后修改) | S | 🟡 |

### 导演台实屏校准续作结论（2026-10-23）

下表更新前述「修改后待实测」状态；逐批证据、误判更正与验证详情只保留在 [上游 UI 对照清单 F 节](../dev/director-stage/UPSTREAM-UI.md#f-实屏复核差异2026-10-23本次先记录后修改)。

| 功能点 | 上游证据 | 我们现状 | 缺口 | 工作量 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 双侧栏与属性控件 | 同尺寸实屏：220/300 侧栏、45px 行、并排 XYZ、滑杆配数字输入、下划线页签 | 搜索/对象图标、滚动、场景/角色/机位/模型属性已校准；名称可编辑，明暗主题通过实测 | 额外工作流入口保留 | S | ✅ |
| 视口生命周期与对象显示 | 实屏角色、名字与变换控件可见 | 修复 UI 操作重建 WebGL 导致对象消失、异步角色重绘、重合机位辅助模型遮挡；取消额外自阴影条纹 | 大群众性能压力验证未做 | S | ✅ |
| 工具条、时间轴与画幅 | 实屏独立开关、38px 工具行、对象轨道、可拖高度、画幅为可用视口留边 | 三种变换模式、比例菜单、独立时间轴、轨道布局与拖拽已验证；16:9/9:16 与窗口缩放通过 | 六方向轴控件外观仍不同于上游三维坐标球 | S | 🟡 |
| 模型库与截图查看器 | 工具条上方 10px 的 500×360 模型库；单图居中、右上查看工具 | 模型库跟随时间轴高度；截图层级与居中查看已修复，保留批量选择/发送确认 | 模型缩略图仍需独立预览管线 | M | 🟡 |
| 当前视角与机位出图 | 上游区分当前视角/当前机位，输出跟随画幅且不含编辑网格 | 已接不同入口；单图/四方位/十二方位真实 WebGL 出图通过，比例正确，编辑辅助物排除，异常后恢复 | 视频录制后的真实播放验证未完成 | S | 🟡 |
| 群众分组交互 | 上游独立群众分组、组级选择、整组变换及添加前参数弹层 | 仍为成员选择与阵列参数编辑，颜色显示已确认正常 | 组选择与整组变换、添加流程需要独立收口；不能以改文案代替 | M | 🟡 |

### 截图导出到画布看不到 + 渲染空转（2026-10-23，Claude）

用户反馈「截屏导出到画布，但没有在画布上展示」「导演台特别卡」，本轮定位并修复三处：

| 功能点 | 根因 | 修法 | 状态 |
| --- | --- | --- | --- |
| 截图导出后画布看不到 | `insertAssets` 里 `if (asset.kind === "text") continue;` 之后直接拼 `` `${asset.kind}Node` ``：`model` 这类素材会拼出不存在的节点类型，`dataType` 还会落到 `AUDIO`，节点建出来画不出来；且整条链路**静默丢弃**，调用方仍弹「已生成 N 张截图节点」的成功提示 | 按白名单映射 image/video/audio → `imageNode`/`videoNode`/`audioNode`；落不下去就 `toast.error` 明说不支持的类型；`insertAssets` 返回新节点 id | ✅ |
| 导出的节点在视野外 | 新节点落在源节点右侧，全屏导演台浮层盖着画布，关掉浮层看到的还是原位置 | `insertAssets` 新增 `focus` 选项，落位后 `setCenter` 到新节点（不用 `fitView(nodes)`：此刻节点还没进 React Flow 内部表，按 id 找会落空）；导演台这条入口传 `focus: true` | ✅ |
| 「截图」端口取不到值 | 能力表声明了 `capture`(IMAGE) / `video`(VIDEO) 两个输出，但 `directorOutputPatch` 只写 `outputs.video`，`capture` 一直是空的——下游连上了也拿不到图 | `directorOutputPatch` 同时写 `outputs.capture`（取最新一张），`video` 行为不变 | ✅ |
| 导演台静止时仍在满帧唤醒 | rAF 循环改成按需重绘后，仍每帧醒来判标志位 | 静止即**完全停帧**：`frame` 不挂 rAF，只有 `invalidate`、阻尼未收敛（`controls.update()` 返回真）、标签页重新可见三种情况才排程 | ✅ |

避免误判的两处核实（结论：不是缺陷）：
- `graphRef.current` 在 `scheduleSave` 里**同步**更新，所以 `insertAssets` 之后的 `update(node.id, patch)` 读到的是含新节点的图，不存在旧快照覆盖；
- 截图查看器传参与外壳 `onCapture` 链路完整，`pendingShots` → `onSave` → `onCapture` 逐段对齐。

验证：`oxlint 0/0`、`tsc -b` 干净、生成域 127 文件 / **1023** 测试通过、`vite build` 2.61s。
仍未实测：真实浏览器里「发送到画布」后节点是否可点、图片是否加载（需要看界面）；素材类型到底是什么值，只有在出现红色错误提示时才能确认。

### 复刻完成度核对 + 补两处真缺口（2026-10-23，DeepSeek，用户提供实屏截图后）

用户给了导演台实屏（对象树 / 右侧属性面板 / 底栏工具 / 时间轴轨道），确认**视觉层已符合预期**，问题集中在功能侧。核对方法：把上游 `index-C2rINwrZ.js` 里的 300 条中文界面文案与 `director-stage/` + `components/canvas/` 全部 `.ts/.tsx/.css` 做差集，再逐条回代码确认。

先排除一批**假缺口**（文案比对命中「缺失」但功能其实有）：

| 看起来缺 | 判定 | 依据 |
| --- | --- | --- |
| 角色/模型/机位 位置・旋转・缩放 的 Y、Z | 假缺口 | 轴名是运行时拼的：`DirectorAxisInput.tsx` 里 `` label={`${ariaLabel} ${axis}`} ``，源码只有 `X` 字面量，`Y`/`Z` 自然搜不到 |
| 六方向轴视图 | 已有 | `DirectorAxisSwitcher.tsx`，`setAxisView(axis, sign)` 接视口 |
| 姿势编辑 | 已有 | 角色面板「属性 / 姿势」双页签 + `poseControlGroups`/`posePresets`；上游那句「暂不支持姿势编辑」是它自己的降级提示 |
| 自动关键帧 | 已有 | `DirectorStageShell.tsx` 播放头相关分支 |
| 全景图（含缩略图卡片、球形半径） | 已有 | `DirectorPanoramaPanel.tsx` + 场景面板「全景球」 |
| 「视频导出尚未准备好」 | 不是功能 | 上游导出器里 `DB()` 抛的内部错误文案 |

本批补的两处真缺口：

| 功能点 | 上游证据 | 我们原来 | 现在 | 状态 |
| --- | --- | --- | --- | --- |
| 模型文件缺失后重新导入 | `local-model-missing-section`：标题「重新导入模型文件」+「模型文件只保存在原导入设备，重新导入后继承之前模型数据」+「重新导入模型」按钮 + 隐藏 input | 卡角只有一个小红点（`title="模型文件缺失"`），用户看到红点却没法把文件补回去 | 模型库「我的模型」页新增缺失区：说明文字 + 逐条「重新导入模型」；`replaceModelAssetFile` 复用原素材 id 只换文件名，场景里已摆好的对象不重摆；`reimportModel` 先写字节、成功后撤掉缺失标记，与 `importModel` 同样「先存文件后登记」的顺序 | ✅ |
| 添加群众阵列的前置参数弹层 | 工具条子菜单「群众 (3x3)」→ 对话框「添加群众阵列」，行列与间距定好才落场景 | 工具条按钮直接按默认值落一队人，想改还得再加一次进面板调 | 新增 `DirectorCrowdAddDialog`（默认 3×3、间距 1.2m，与 `addCrowd` 默认一致），摘要实时显示「群众（3x3） · 共 9 人」，Enter 之外可 Esc 关；参数提交后仍走 `addCrowd` 一处生成 | ✅ |

顺带修掉：模型库文件选择框 `accept` 只写了 `.fbx,.obj`，而 `modelFileKind` 支持 `.glb`，选 `.glb` 会被系统对话框滤掉 —— 两处 input 都改成 `.glb,.fbx,.obj`。

仍缺（真缺口，按优先级）：

| 功能点 | 现状 | 缺口 | 工作量 |
| --- | --- | --- | --- |
| 六方向轴控件外观 | 功能有，外观是我们自己的 | 上游是三维坐标球（可拖的 orientation cube），不是三组箭头按钮 | S |
| 视频导出到画布后持续闪动 | 已定位并修（离屏录制，见下节） | 需真机录一段确认逐帧有内容 | S |

不复制项（有意为之）：上游顶栏「打开 GitHub」按钮指向它自己的仓库（`tigerowo/infinite-canvas`），我们这个项目复制过来没有意义，不补。

验证：`oxlint 0/0`、`tsc -b` 干净、生成域 **128 文件 / 1032 测试**通过（新增 13 条：模型库重新导入 3 条、`replaceModelAssetFile` 2 条、群众添加弹层 4 条、其余为既有用例回归）、`vite build` 2.46s，导演台分块 117.67 kB / gzip 35.13 kB。

### 视频导出后闪动：根因是自研的性能优化，已改成离屏录制（2026-10-23）

现象：导出视频到画布后播放一直闪动。

根因（自己引入的回归，不是上游行为差异）：

| 环节 | 问题 |
| --- | --- |
| 抓帧 | 为降开销把可见渲染器设成 `preserveDrawingBuffer: false`。WebGL 在合成后会**清空绘制缓冲**，而 `canvas.captureStream(0)` 的 `requestFrame()` 抓的是**抓取时刻**的缓冲内容 —— 晚一步就是空帧，录出来自然一闪一闪。 |
| 观感 | 原实现为了固定输出尺寸，把**可见画布**临时 `setSize(1280, 720)` 录完再改回来。导出全程用户看到的是被拉伸重画的画面，本身就在闪。 |

修法（`DirectorStageViewport.recordVideo`）：录制改用**离屏画布 + 独立渲染器**，自己开 `preserveDrawingBuffer: true`，机位相机 `clone()` 一份按导出比例投影，主画布尺寸与内容全程不动；录完 `exportRenderer.dispose()` 释放上下文（浏览器有并发 WebGL 上下文上限），再 `stage.sync(project)` + `renderFrame()` 回到数据当前值。

这样两个层面一起解决：**导出的文件不再有空帧**，**导出过程中可见画面也不再被拉伸重画**。

验证：`oxlint 0/0`、`tsc -b` 干净、`director-stage` 域 38 文件 / 381 测试通过、`vite build` 2.37s。
待实测：真实浏览器里录一段确认逐帧都有内容（离屏上下文与主上下文共享贴图，需要真机跑一次看内存与首帧）。

### 补齐三处：导入状态、模型缩略图、群众整组（2026-10-23）

| 功能点 | 上游依据 | 实现 | 状态 |
| --- | --- | --- | --- |
| 模型导入进度/状态 | `asset-import-item`、`asset-import-status` 列表 | Shell 维护 `ModelImportEntry[]`（`importing`/`done`/`error` + 失败原因）；模型库顶部渲染状态列表；成功后 2.5s 自动消失，失败常驻便于对账；文件选择改 `multiple`，逐个走同一条导入链路 | ✅ |
| 模型库真实缩略图 | 上游卡片是真预览图 | 新增 `stage/model-thumbnail.ts`：复用 `model-loader` 的归一化结果（1.8m、贴地、居中），共享一个离屏渲染器，256×256 透明底 PNG，按 `assetId:fileName` 会话缓存，渲染完 `disposeObject3D` 释放；`ui/DirectorModelThumb.tsx` 无 WebGL / 文件缺失时退回 `Box` 图标 | ✅ |
| 群众整组变换 | 上游群众是可选中、可整组平移的组 | 群众面板新增「整组位置」XYZ，改 `crowd.position` 后走 `resizeCrowd` 整组重排（不逐个改成员，避免位置与成员数不同步） | ✅ |

缩略图的三点工程约束（写下来避免以后踩）：共享单例渲染器（WebGL 上下文有并发上限）、`preserveDrawingBuffer: true`（否则 `toDataURL` 拿到空图）、失败一律降级不抛错。

验证：`oxlint 0/0`、`tsc -b` 干净、生成域 **129 文件 / 1037 测试**通过（新增 5 条：导入状态 1、多文件 1、缩略图降级 2、整组平移 1）、`vite build` 2.97s。
待真机确认：缩略图在真实 WebGL 下的成像角度与模型库导入多条记录时的滚动表现。

### 打包 exe 的兼容性核查（2026-10-23，用户要打包桌面版）

结论先行：**IndexedDB 在打包后的 exe 里可用，不需要换存储方案。** 依据是 `electron/src/main.ts` 生产环境走 `app://localhost/index.html`（真 origin，非 `file://` 不透明源），`electron/src/renderer-protocol.ts` 已有 `protocol.handle` 映射到 dist。

查证后**不是问题**的两项（省得以后重复排查）：

| 曾怀疑 | 结论 |
| --- | --- |
| `ueMannequinUrl = "/director/models/..."` 写死绝对路径，`base: "./"` 下会 404 | `resolveRendererAssetPath` 会 `pathname.replace(/^\/+/, "")` 按 dist 根解析，**app:// 下正常加载** |
| 视频导出依赖 MP4 编码 | Electron 默认 ffmpeg 带 H.264，可录；只有把 `libffmpeg` 换成 chromium 精简版才会失效（打包配置坑，代码已有明确报错） |

修掉的三处（都不动持久化结构）：

| 问题 | 修法 |
| --- | --- |
| `createAssetStore()` 只判断 `typeof indexedDB`，IDB **存在但 `open()` 失败**时每次读写都抛错 → 导入功能整体不可用 | `createAssetStore` 改成第一次失败就**整体切内存**（不能一半 IDB 一半内存，否则刚写的读不出来），`get` 降级后先读内存再回查 IDB；新增 `assetStorageNotice()` 把原因传出去，导入成功记录里显示「本次会话仍可导入，重启后会丢失」 |
| 全仓没有 `navigator.storage.persist()`，Chromium 磁盘紧张时会清理 best-effort 存储 → 用户模型无故消失 | 新增 `requestPersistentStorage()`，导演台挂载时请求一次（已授权不重复问，失败静默） |
| 主视口 `new THREE.WebGLRenderer()` 失败（远程桌面/虚拟机/禁用硬件加速）直接白屏 | 构造包 try/catch，失败渲染「当前设备不支持 WebGL…请开启系统硬件加速」提示（`.ds-graphics-error`），不再白屏 |

还需知道的两个前提（不是 bug）：

- **origin 会变**：开发 `http://localhost:5273` vs 打包 `app://localhost`，两者的 IndexedDB / localStorage **完全隔离**，开发期导入的模型不会出现在打包版。发版无影响，但**不要改 `rendererHost`**，一改等于存量用户数据失联。
- **未打包调试**（`electron .` 且无 `rendererUrl`）走 `loadFile`，是 `file://` 不透明源，IDB 不可用 → 现在会退到内存并在导入记录里标明「重启后会丢失」。

验证：`oxlint 0/0`、`tsc -b` 干净、生成域 **129 文件 / 1039 测试**通过（新增 2 条降级用例：无 `indexedDB`、`indexedDB` 存在但 `open` 失败）、`vite build` 2.77s。
