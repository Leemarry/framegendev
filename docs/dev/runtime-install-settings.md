# 运行时安装设置（安装位置与下载源）

## 结论

设置页「安装设置」已从占位页替换为可用的运行时安装配置页，后端提供与官方 0.1.17 对齐的 `source-settings` v3 与 `workspace` 接口。当前完成的是配置层；真正的运行时项目安装、启动、卸载由后续「运行时项目框架」承接。

官方参考：

- `.cache/ref/web/assets/RuntimeSourceSettingsPanel-ClSNuRGs.js`
- `.cache/ref/web/assets/RuntimeWorkspaceAvailability-Cf68szTc.js`
- `.cache/ref/web/assets/settings-CGQNZUS4.js`
- `.cache/ref/web/assets/i18n-C-qwNjMx.js`

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/settings/runtime/source-settings` | 返回 schema v3 下载源配置 |
| PUT | `/api/v1/settings/runtime/source-settings/:sectionId` | 保存某个区块在当前 profile 下的字段值 |
| PATCH | `/api/v1/settings/runtime/source-settings/active-profile` | 切换国内镜像 / 官方源 |
| PATCH | `/api/v1/settings/runtime/source-settings/official-fallback` | 开关「镜像失败时使用官方配置」 |
| POST | `/api/v1/settings/runtime/source-settings/reset` | 恢复默认下载配置 |
| GET | `/api/v1/settings/runtime/workspace` | 返回安装位置、是否自定义、是否可修改及锁定原因 |
| PUT | `/api/v1/settings/runtime/workspace` | 保存安装位置 |
| DELETE | `/api/v1/settings/runtime/workspace` | 恢复默认安装位置 |

数据保存在 `app_settings`，键为 `runtime.source-settings.v3` 与 `runtime.workspace.path`，不新增表、不改已有数据结构。

## 下载源模型

`schemaVersion` 固定为 `3`，结构为：

```text
profiles[]                 国内镜像 / 官方源
sections[]                 comfyui / hyperframes / playwright-mcp / runtime
  groups[]                 区块内分组
  fields[]                 url-list / text / readonly / select / switch
  profileValues[profile]   每个 profile 独立保存字段值
officialFallback           镜像失败时是否回退官方配置
```

字段覆盖 Python、uv、Node、npm、Git、mise、Chromium、FFmpeg、process-compose 等下载地址。默认国内镜像使用清华 PyPI、npmmirror、清华 conda-forge、ghfast 代理等；官方源使用各项目官方地址。官方前端 bundle 不包含后端默认值，当前默认地址是可编辑的合理假设，后续应按真实安装器校验。

## 校验与数据安全

- 只接受 schema v3、已知 section/profile/field、字段类型匹配的值；未知字段和非法 URL 列表返回 400。
- 已持久化的 JSON 解析失败时返回 `ErrInvalidSourceSettings`，不回退为空配置，不覆盖用户数据。
- 安装位置必须是绝对路径，服务会创建目录并做临时写入探测；空路径、相对路径、不可写路径返回 400。
- 修改安装位置前按优先级检查：运行中的操作 → 生成/登录等依赖任务 → 已安装项目。任一存在则返回 409，并带官方锁定原因码：
  - `runtime_operation_active`
  - `runtime_dependents_active`
  - `runtime_projects_installed`
- 恢复默认只重置配置，不删除已安装文件；切换 profile 或恢复默认都只影响下一次安装/更新。

## 前端交互

`RuntimeInstallSettingsPanel` 包含：

- 安装位置：只读路径、选择位置、恢复默认位置、锁定原因和重新检查。
- 下载源：国内镜像/官方源选择；国内镜像下显示官方源备用开关。
- 区块 tab：ComfyUI、HyperFrames、Playwright MCP、Runtime。
- 动态字段：地址列表支持添加、上移、下移、删除；另有文本、只读、下拉、开关。
- 未保存修改：区块与页面有脏标记；切换下载源时弹出「当前配置尚未保存」，可取消、放弃修改并切换、保存后切换。
- 恢复默认需二次确认，明确「已安装服务不受影响；下次安装或更新时生效」。
- 加载失败与安装位置读取失败都有错误提示和重试，不伪造默认值。

## 验证

- `go test ./internal/service/runtimeinstall ./internal/http/handlers ./internal/http/routes ./internal/app`
- `go build ./...`
- `pnpm -C apps/workspace exec tsc -b`
- `RuntimeInstallSettingsPanel.test.tsx`：渲染、保存、profile 脏数据切换、官方源备用、恢复默认、选择安装位置、安装位置锁定。
- `Settings.test.tsx`：安装设置 tab 渲染真实面板，不再显示占位标记。

## 后续

1. 实现「运行时项目框架」：`/settings/runtime/projects`、install/cancel/service/logs 与 1500ms 状态轮询。
2. 让 ComfyUI / HyperFrames 安装器消费本页配置，按 profile 选择镜像并在失败时按开关回退官方源。
3. 用真实下载任务验证默认地址与镜像可用性，再校准默认值。
4. 在浏览器与 Electron 中手工验收安装位置选择、锁定状态和未保存切换流程。
