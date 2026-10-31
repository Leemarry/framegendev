# 素材视图与筛选

日期：2026-10-28

## 范围

剪辑工作台素材区在原有分类 tab + 搜索之上，补多层视图和筛选控制：

- **网格/列表视图**：`素材视图` 容器内的“网格视图 / 列表视图”按钮，切换素材区的排布；列表视图保持缩略图和标题，适合快速浏览长素材名。
- **使用状态筛选**：素材/音频 tab 显示“筛选素材”下拉，可选 `全部素材`、`已使用`、`未使用`。判断依据是当前 `Episode` 所有轨道片段的 `videoUrl`、`audioUrl`、`posterUrl`、`thumbnailUrl` 中解析出的平台媒体资产 id；不读取后端额外字段。
- **类型/来源筛选**：素材 tab 再补“全部类型/视频/图片”和“全部来源/本地导入/AI 生成/其他来源”。
- **评分/收藏筛选**：支持“≥3 星/≥4 星/5 星”和“仅看收藏”。
- **文件夹筛选**：支持“全部文件夹/未归档/具体文件夹”，文件夹列表来自当前项目 `getLibraryFolders`；跨项目时使用 `getLibraryFolders()` 和各项目文件夹，按 `folderId` 精确过滤，并在“全部项目”选项前加项目名；跨项目文件夹请求用 `Promise.allSettled` 合并成功结果，失败请求不阻断其它项目，并在筛选栏显示“部分文件夹未加载（N）”。
- **项目筛选**：素材/音频 tab 支持“当前项目/全部项目/指定项目”；打开工作台时并行加载全局素材、项目名和各项目文件夹，默认仍只显示当前项目，避免素材范围突变。

所有筛选状态都是工作台本地 UI 状态，不写入 timeline，不改变自动保存快照。

## 实现

`EpisodeNLEWorkbench.tsx`：

- `assetView: "grid" | "list"` 控制 `.nle-bin-items` 是否附加 `.nle-bin-list`。
- `assetUsage: "all" | "used" | "unused"` 只过滤 `matchingAssets`；`matchingClips` 不受影响。
- 使用 `mediaAssetIdFromContentURL` 从片段 URL 提取 id，和媒体资产库的 `asset.id` 对齐；解析失败的 URL 不会误判为已使用。
- 类型按素材 `kind`（视频/图片），来源按 `source`（本地导入/AI 生成/其他），评分按 `rating`，收藏按 `favorite` 过滤。
- `assetFolderFilter` 为 `all` / `root` / 具体 `folderId`；当前项目用 `folders`，跨项目用 `allFolders`（全局 scope + 各项目 scope）过滤；未归档只保留没有 `folderId` 的素材。
- `assetProjectFilter` 为 `current` / `all` / 具体 `projectId`。工作台通过 `getMediaAssets()` 加载全局素材、通过 `getProjects()` 加载项目名；`EpisodeTimelineView` 在打开工作台时用 `Promise.allSettled` 并行拉取全局和全部项目文件夹，合并成功请求为 `allFolders`，失败请求只增加提示数量，不丢弃其它项目文件夹；切换到非当前项目后按 `asset.projectId` 过滤。
- 跨项目文件夹选项按 `folder.projectId` 分组；“全部项目”下带项目名前缀，切换项目时仍重置 `assetFolderFilter`，避免把项目甲文件夹 id 套到项目乙素材。
- 筛选项只在 `素材` / `音频` tab 显示；分镜/字幕仍使用原有搜索和列表。

## 跨项目文件夹失败与重试（2026-10-28 续作）

- `lib/asset-folder-load.ts` 的 `summarizeAssetFolderLoads(scopes, results)` 统一合并 `Promise.allSettled` 结果：成功请求的文件夹进入 `allFolders`，失败请求保留 `{ projectId, projectName }`，不伪造该项目的文件夹选项。
- `EpisodeTimelineView` 为每个请求建立 scope（跨项目汇总 + 各非当前项目），失败时把项目名一起传给工作台，并通过 SWR `mutate` 提供重试入口。
- 工作台筛选栏显示“部分文件夹未加载（N）：项目名”和“重试”按钮；失败项目的项目筛选仍可用，重试成功后成功请求的文件夹会补齐并清除对应提示。
- 空文件夹、已删除文件夹和历史 `folderId` 的过滤行为不变。

`episode-nle.css`：

- `.nle-bin-list` 将两列网格改为单列，`.nle-media` 改为横向缩略图 + 标题行。
- 文件夹/评分等筛选控件沿用现有 `.nle-bin-filter` 布局，小屏自动换行。

## 限制

- 视图只有网格/列表两种；官方可能还有来源/项目等筛选维度，当前按可用字段补齐，未凭空造数据。
- 使用状态基于工作台当前内存中的 episode（包括未保存编辑），与成片预览的“当前时间线”语义一致。
- 筛选状态不持久化，重新打开工作台恢复为默认视图和“全部素材”。
- 跨项目文件夹列表需要逐项目请求；某个请求失败时，该请求的文件夹选项仍会暂缺，但成功请求的文件夹会保留，并显示“部分文件夹未加载（N）：项目名”；可点“重试”重新拉取；已删除文件夹的历史 `folderId` 不显示，但可保留在“全部文件夹”。
- “仅显示未生成分镜”未做；分类 tab 已承担基础类型筛选。

## 验证

- `EpisodeNLEWorkbench.test.tsx`：36 条通过；覆盖列表视图、已使用/未使用、类型/来源、≥4 星、仅看收藏、具体文件夹、未归档、跨项目文件夹筛选及失败项目名/重试入口。
- `asset-folder-load.test.ts`：2 条通过；覆盖成功合并、失败 scope 保留和多余结果忽略。
- episode 域全量：31 个文件 / 197 条测试通过。
- `pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过。

## 相关文件

- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeTimelineView.tsx`
- `apps/workspace/src/domains/episode/components/episode-nle.css`
- `apps/workspace/src/domains/episode/lib/asset-folder-load.ts`
- `apps/workspace/src/domains/episode/lib/asset-folder-load.test.ts`
- `apps/workspace/src/domains/workspace/api/library-folders.ts`
- `apps/workspace/src/domains/workspace/lib/library-folders.ts`
- `docs/parity/GAP.md`
