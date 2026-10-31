# P1 缺口实现记录（2026-10-23）

本轮完成 GAP 中 10 个 P1 功能点：episode 5 项、documents 3 项、generation 2 项。

## episode

- 分割：`lib/nle-editing.ts` 的 `splitNLEClip` 校验切点在片段内部，右侧片段按 `sourceIn + 切点偏移 × speed` 续播，保留总时长；工作台按播放头分割。
- 吸附：`snapTimelineTime` / `timelineSnapPoints` 对齐播放头、片段起止和画幅边界；工具栏“吸附”开关控制时间轴点击与分割落点。
- 逐帧：`EpisodeNLEPlayer` 增加上一帧/下一帧按钮（30fps），播放器聚焦时方向键逐帧、空格播放/暂停。
- 预览失败态：视频错误显示覆盖层“预览播放失败”、说明与“重试”；无片段显示“预览播放器尚未准备好”。
- 截帧：新增 `shared/lib/video-frame.ts` 与 `shared/components/media/FrameCaptureDialog.tsx`；工作台按播放头取源时间，保存到素材库。

## documents

- 章节历史：`DocumentSectionHistoryDialog` 从整篇历史快照提取 H2 章节内容，只替换目标区块，其他区块原文不变；恢复走现有 `updateDocumentContent` 保存队列，因此会生成新的整篇历史。没有历史时显示“这个区块还没有历史版本”。
- 正文内查找：`DocumentFindBar` + `WritingEditor` 的 Ctrl/Cmd+F；编辑器句柄按文本节点定位，显示“第 N 个匹配共 M 个”，支持上/下一个、Enter/Shift+Enter、Escape 关闭、无匹配提示。
- 全局文档搜索：`ProjectDocumentSearchDialog` 已存在，本轮补齐多项目并发失败隔离：`Promise.allSettled` 保留成功项目结果，提示“部分项目文档加载失败，已展示其余项目的文档”；标题/正文匹配、当前/所有项目、最近更新、匹配计数由现有搜索逻辑提供。

## generation

- 生成预设：`GenerationPresetPicker` + `generation-presets.ts`，保存当前模型/参数、应用、删除、同名覆盖；不可用路由显示“预设不可用”；按**项目 + image/video** 存服务端 `generation_presets`；旧 localStorage 不再自动导入。
- 截帧：`MediaGenerationHistory` 视频卡片悬浮操作与右键菜单增加“截取画面”，复用 `FrameCaptureDialog` 写入素材库。

## 验证

```powershell
pnpm -C apps/workspace exec vitest run --configLoader native --pool=threads `
  src/domains/episode/lib/nle-editing.test.ts `
  src/domains/episode/components/EpisodeNLEPlayer.test.tsx `
  src/domains/episode/components/EpisodeNLEWorkbench.test.tsx `
  src/shared/components/media/FrameCaptureDialog.test.tsx `
  src/domains/documents/lib/document-section-history.test.ts `
  src/domains/documents/lib/sections.test.ts `
  src/domains/documents/components/DocumentFindBar.test.tsx `
  src/domains/documents/components/DocumentSectionHistoryDialog.test.tsx `
  src/domains/workspace/components/ProjectDocumentSearchDialog.test.tsx `
  src/domains/generation/lib/generation-presets.test.ts `
  src/domains/generation/components/GenerationPresetPicker.test.tsx `
  src/domains/generation/components/MediaGenerationHistory.test.tsx
pnpm -C apps/workspace exec tsc -b
pnpm -C apps/workspace lint
pnpm -C apps/workspace build
```

## 已知边界

- 章节历史当前是“章节全文对比”，未做官方区块内逐行 diff；历史版本按整篇快照提取，尚无独立 section 历史接口。
- 正文查找按文本节点匹配，跨格式节点（如一个词被拆成多个 mark 节点）不会命中。
- 全局搜索仍是前端加载项目文档后检索，未建服务端全文索引；项目很多时首次打开需要等待。
- 生成预设按项目存服务端，不跨项目共享；预设请求失败时保留现有数据并提示。

## 2026-10-28 预设回灌修复

- 根因：旧版本曾在“服务端预设列表为空”时从 localStorage 自动导入，每次打开项目或删掉最后一条都会重新写入；导入的旧路由 ID 已不在模型目录中，所以三个旧预设一直显示“预设不可用”。
- 修复：删除自动导入路径；预设只从服务端读取。路由解析同时支持 `legacyModelId`，并对已重建的自定义供应商按稳定后缀匹配当前选中路由，避免历史预设因连接重建失效。
- 数据：清理前已备份到 `.cache/backups/generation-presets-20261028-221658`；只清理重复的旧记录，保留其他项目的真实预设。
