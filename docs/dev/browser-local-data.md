# 浏览器本地数据与工作台

本批实现官方 0.1.17 内嵌浏览器的**本地数据层与页面结构**：收藏夹、浏览器设置、下载记录/入库，以及 `/embedded-browser/*` 子窗口入口。真实网页渲染、Profile 隔离和下载事件仍由桌面端 `WebContentsView` / IPC 提供，网页端不伪造这些能力。

## 分层与存储

- 服务：`services/server/internal/service/browserdata/`
  - `service.go`：设置读取/保存、JSON 状态读写、错误定义。
  - `bookmarks.go`：收藏夹 CRUD 与完整 ID 列表排序。
  - `downloads.go`：下载记录、目标选择、素材库导入。
- HTTP：`services/server/internal/http/handlers/browser.go`，路由注册在 `routes.go`。
- 存储：复用 `app_settings`，不新增表/迁移：
  - `browser.settings.v1`
  - `browser.bookmarks.v1`
  - `browser.downloads.v1`
- 解析失败返回 `ErrInvalidStoredData`，不会用空数据覆盖用户原有 JSON。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/v1/browser-bookmarks` | 列表 / 新增收藏；所有项目共享 |
| PATCH/DELETE | `/api/v1/browser-bookmarks/:id` | 只改标题 / 删除 |
| PUT | `/api/v1/browser-bookmarks/order` | 按完整 `ids` 列表排序 |
| GET/POST | `/api/v1/browser-downloads` | 列表 / 桌面壳上报下载事件 |
| PUT | `/api/v1/browser-downloads/:id` | `{projectId,target}` 选择项目与素材库文件夹 |
| POST | `/api/v1/browser-downloads/:id/import` | 复制本地文件到素材库并返回导入记录 |
| DELETE | `/api/v1/browser-downloads/:id` | 删记录，不删已导入资产 |
| GET/PUT | `/api/v1/settings/browser` | 默认搜索引擎与自定义引擎 |

下载导入通过 `browserAssetImporter` 调用 `MediaAssets.SaveFileWithOptions`，来源标记为 `imported`；`SourcePath` 为空返回 409，未配置导入器返回 501。

## 前端

- `/settings` 的「浏览器设置」：`BrowserSettingsPanel.tsx`，默认引擎、自定义引擎增删改、`%s` 校验、保存到本地；Profile 区域明确标【待接入】。
- `/browser`：`BrowserWorkspace`，收藏夹、下载、Profile、子窗口四个页签；收藏夹支持添加/重命名/删除/上下移，下载页支持导入/删除。
- `/embedded-browser/:window`：7 个子窗口结构：
  - `import`、`upload`、`prompt`、`download` 为桌面能力占位；
  - `bookmark` 可新增收藏；
  - `downloads` 可查看并导入；
  - `profiles` 为 Profile 占位。

## 桌面端边界

网页端不实现：真实页面渲染/导航、标签页桥接、截图框选、文件选择器、提示词注入、Profile Cookie/缓存隔离、浏览器下载事件上报。以上统一显示【待接入】或禁用状态，避免把本地 UI 误报为可用浏览器。

## 验证

- `go test ./internal/service/browserdata ./internal/http/handlers ./internal/app`
- `pnpm -C apps/workspace exec vitest run --configLoader native --pool=threads src/pages/Settings.test.tsx src/pages/Browser.test.tsx src/domains/settings/components/BrowserSettingsPanel.test.tsx`
- `pnpm -C apps/workspace exec tsc -b`
- 真实 HTTP 冒烟（本机 8090）：收藏夹创建/列表/重命名/排序/删除与浏览器设置保存/恢复通过。
- Swagger 由 `services/server/Taskfile.yml` 的 `swagger` 任务生成到 `.cache/server-swagger/swagger.json`。

限制：尚未在真实 Electron 窗口中验证网页渲染；收藏夹 UI 用上下移按钮替代拖拽排序；下载目标选择 UI 目前只写全局素材库，API 已支持项目/文件夹。
