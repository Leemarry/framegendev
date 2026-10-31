# SRT 字幕导入导出

日期：2026-10-28

## 范围

剪辑工作台字幕区新增两个客户端操作：

- **导入 SRT**：选择 `.srt` 文件，解析后把每条 cue 追加到字幕轨，保留 SRT 的绝对时间和多行文本；不覆盖已有字幕，避免静默丢失用户内容。
- **导出 SRT**：把当前字幕轨中非空、起止时间有效的片段按开始时间排序导出为 UTF-8 `.srt`，文件名为当前剧集标题。

字幕时间/文本仍使用现有的 `TimelineClip`：`start`、`end`、`content`、`status`；样式新增可选 `captionStyle`，旧数据没有该字段时保持默认。导入的 cue 走 `addNLEClip`，因此自动保存、撤销/重做、时间轴显示和成片导出都复用现有链路。

## 解析规则

`apps/workspace/src/domains/episode/lib/srt-captions.ts`：

- 接受 UTF-8 BOM、LF/CRLF、可选数字序号、逗号或点作为毫秒分隔符。
- 时间格式 `HH:MM:SS,mmm --> HH:MM:SS,mmm`，小时允许 1–3 位。
- cue 文本可多行；序号和计时行之外的全部内容保留。
- 空文件、时间行缺失、内容为空、结束不晚于开始都会抛出带序号的错误，不写入时间轴。
- 导入文件上限 2MB；解析后按 `frameTime` 对齐到 30fps。

## 交互实现

`EpisodeNLEWorkbench.tsx` 字幕 tab：

- “导入 SRT”触发隐藏 `<input type="file" accept=".srt,text/plain">`；`file.text()` 读取后解析并逐条 `addNLEClip`。
- 导入成功后切到字幕分类并选中第一条新 cue；失败在字幕区显示 `role="alert"`，不改变原时间轴。
- “导出 SRT”在字幕轨没有有效 cue 时禁用；导出 Blob 后通过临时 `<a download>` 触发下载，并释放 object URL。
- 导出使用当前内存中的时间线（包括未保存编辑），与成片导出语义一致。

## 重叠字幕排布

`apps/workspace/src/domains/episode/lib/caption-layout.ts` 的 `captionLaneMap` 按开始时间排序，重叠的 cue 分配到第一条已结束的 lane；时间轴字幕轨按 lane 增加行高，每条字幕显示为 24px 行距内的 22px 条块。非重叠字幕仍复用同一 lane，不额外占高。该排布只作用于工作台时间轴，不改变 cue 的 `start/end`，也不新增持久化字段。

## 字幕样式

字幕检查器新增两个可选样式字段：

- **字幕字号**：12–120，默认展示 38；按输出高度从 1080 基准缩放，720P 输出会自动缩小。
- **字幕颜色**：颜色选择器输出 `#rrggbb`；服务端只接受合法六位十六进制，非法值回退白色。
- **字幕位置**：顶部 / 居中 / 底部，默认底部；可选 `position`，预览用容器类切换，成片用 `drawtext y` 表达式。
- **字幕字体**：系统默认 / 微软雅黑 / 宋体 / 黑体；可选 `fontFamily`，预览映射 CSS 字体，成片映射本机字体文件，缺失时回退系统默认 CJK 字体。
- **字幕描边**：粗细 2–10，默认 2；颜色默认黑色；可选 `strokeWidth` / `strokeColor`，预览用 `-webkit-text-stroke`，成片映射 `drawtext borderw/bordercolor`。
- **字幕背景**：背景色默认黑色、不透明度 0–100 默认 0（透明）；可选 `backgroundColor` / `backgroundOpacity`，预览用 `rgba()`，成片映射 `drawtext box/boxcolor/boxborderw`。

前端把样式写在可选 `TimelineClip.captionStyle`（`fontSize` / `color` / `position` / `fontFamily` / `strokeWidth` / `strokeColor` / `backgroundColor` / `backgroundOpacity`），旧数据没有该字段时保持默认渲染；预览播放器的字幕段落直接应用字号、颜色、字体、描边和半透明背景，并按位置切换顶部/居中/底部的容器类。服务端 `TimelineClipRecord` 增加同形状的可选 `captionStyle`，`episodeexport` 把它映射到 `EpisodeRenderCaption`，FFmpeg `drawtext` 使用 `fontcolor`、缩放后的 `fontsize`、`y`（顶部/居中/底部）、字体文件（缺失回退默认）、描边参数和背景 box。

## 多字幕轨与语言标记

- 字幕区支持“新建字幕轨”，`addCaptionTrack` 按现有字幕轨数量生成 `字幕 N` 和去重后的 `track-caption-N`，不复制或移动已有字幕。
- 字幕区支持“复制字幕轨”，`duplicateCaptionTrack` 复制当前轨的全部 cue、时间、文本、状态、样式和语言标记，插入到源轨后并生成独立 `track-caption-N` 与新 cue id；复制后自动选中新轨，适合做双语/不同语言版本，不会把两条轨绑定在一起。
- 字幕区支持“翻译字幕”：选择目标语言后调用已配置的文本模型，生成独立目标语言轨道；实现和限制见 [字幕自动翻译](episode-caption-translation.md)。
- 字幕区支持“应用到同语言字幕轨”：按当前字幕轨的语言，把检查器样式批量写入所有同语言字幕轨，保留文字/时间并进入撤销栈；实现和限制见 [字幕按语言批量样式](episode-caption-language-style.md)。
- 字幕可在字幕区用“移动片段”选择器或直接上下拖拽跨字幕轨搬移（`moveNLEClipToTrack`），保持时间、内容和样式；跨轨不会改写视频轨。
- 每条字幕轨有可选语言标记，保存到轨道元数据；用于区分中/英/双语字幕，不自动翻译文本。
- 字幕片段支持两侧原地裁剪（`trimNLEClip`），不 ripple 视频轨；时间仍按 30fps 对齐。

## 同位置预览堆叠（2026-10-28 续作）

- 播放器仍按 `captionStyle.position` 把当前字幕分到顶/中/底三个容器；同一位置的多条字幕现在由 `.nle-player-captions` 的 `display:flex; flex-direction:column; gap:4px` 统一纵向堆叠，顺序沿用轨道顺序，不再依赖 `p` 的默认块级排版。
- 这是预览渲染策略，不读取时间轴 lane，也不把偏移写回 `captionStyle` 或 episode；单条字幕的定位和样式不变。
- 目前不支持“只显示当前轨”或按轨道自定义错开；如果后续需要，应先定义布局函数再改多个组件，避免预览/时间轴各写一套偏移。
- 回归：`EpisodeNLEPlayer.test.tsx` 新增两条同位置底部字幕用例，断言它们进入同一个容器且都可见。

## 限制

- 导入是追加，不做同名/重叠字幕去重，也不根据视频轨裁剪自动偏移；需要调整时用字幕检查器逐条改时间。
- 支持多字幕轨、语言标记、整轨复制、自动翻译、按语言批量套用样式和字幕轨默认样式；新增/导入字幕会优先使用轨道默认样式，无默认时继承同轨最近一条字幕样式。
- 复制字幕轨保留源轨语言标记和默认样式；做目标语言版本时需在复制后手动改语言并逐条改文本，或使用“翻译字幕”。
- 预设字体在本机缺失时回退默认 CJK 字体；背景不透明度为 0 时不输出背景 box。导入 SRT 不携带逐条样式；目标轨有默认样式时，新 cue 会写入该 `captionStyle`，用户之后仍可逐条修改。
- 重叠字幕只在工作台时间轴分行显示，预览播放器的字幕叠加样式仍由播放器统一渲染，不读取 lane。
- SRT 文本按原样写入，不解析 `<i>`/`<b>` 等 HTML 标签为样式。
- 仅支持 UTF-8 文本；非 UTF-8 文件需用户先转码。

## 验证

- `srt-captions.test.ts`：3 条通过，覆盖 BOM/CRLF/可选序号/点毫秒/多行、错误输入和排序序列化。
- `caption-layout.test.ts`：3 条通过，覆盖同 lane 复用、重叠 lane 分配和输入顺序无关。
- `nle-editing.test.ts`：18 条通过，包含字幕轨新建、整轨复制、跨字幕轨搬移、字幕原地裁剪、淡入淡出和恢复原始时长；新增按语言批量套用字幕样式、轨道默认样式和新增字幕继承。
- `caption-translation.test.ts`：4 条通过，覆盖翻译提示词和严格 JSON 解析。
- `EpisodeNLECaptionInspector.test.tsx`：2 条通过，覆盖字幕字号/颜色/位置随字幕一起应用，以及字幕样式预设。
- `EpisodeNLEPlayer.test.tsx`：7 条通过；覆盖预览字幕位置类、颜色和字号样式断言，以及两条同位置底部字幕进入同一容器并纵向堆叠。
- `EpisodeNLEWorkbench.test.tsx`：36 条通过；新增“复制字幕轨”和“翻译字幕”保存后检查新轨语言、译文、cue id 独立、源轨不变；新建字幕轨用例设置默认样式后添加字幕，检查轨道和片段样式落盘；原有覆盖导入 SRT、重叠字幕 lane、新建第二条字幕轨、跨字幕轨移动、语言标记和字幕原地裁剪。
- 后端：`go test ./internal/http/handlers` 通过，覆盖文本补全端点成功、空 prompt 和模型失败；`go test ./services/server/internal/service/media ./services/server/internal/service/episodeexport` 通过，覆盖字幕样式映射。
- Edge headless 实际页面：`DOM.setFileInputFiles` 导入两条 cue 后字幕轨显示 `Hello SRT第二行字幕`，导出按钮可用；拦截 `URL.createObjectURL` 读取导出 Blob，内容为编号 SRT，第二段结束时间按 30fps 对齐为 `00:00:04,267`。截图：`.cache/debug/nle-srt-after.png`。
- `pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过；episode 域全量 31 个文件 / 197 条测试通过。

## 相关文件

- `apps/workspace/src/domains/episode/lib/srt-captions.ts`
- `apps/workspace/src/domains/episode/lib/srt-captions.test.ts`
- `apps/workspace/src/domains/episode/lib/caption-layout.ts`
- `apps/workspace/src/domains/episode/lib/caption-layout.test.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLECaptionInspector.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLECaptionInspector.test.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEPlayer.test.tsx`
- `services/server/internal/service/model/workspace.go`
- `services/server/internal/service/media/episode_render.go`
- `services/server/internal/service/episodeexport/export.go`
- `docs/parity/GAP.md`
