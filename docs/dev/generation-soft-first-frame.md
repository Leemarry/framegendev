# 参考图首帧衔接（软约束）

2026-10-31。用户要的是：在视频生成弹窗里，把上一镜视频的**尾帧**作为本镜的**首帧**接上，但当前模型不允许把首尾帧字段和普通参考图混在同一个请求里（传了会直接报错）。

## 结论先说

这条链路**只走提示词**，一个请求字段都不新增：

1. 参考条上把那张图标记为「首帧 · 接上一镜尾帧」；
2. 提交时把它排到参考图第 1 位（上游只按数组顺序读图，顺序就是唯一的锚点）；
3. 提示词末尾追加一段说明，点明「第 1 张参考图是上一镜「X」的最后一帧，请当作本镜首帧继续拍摄，其余参考图只做造型参考」。

`referenceMedia[].role` 始终是 `reference`，不会出现 `firstFrame` / `lastFrame`，也不会写 `first_frame` / `last_frame`，所以不存在“混合模式”触发上游报错的问题。

## 前置问题：不带 @ 的参考图会不会发给中转

会。参考图是否上送只看两件事：素材有没有真的进参考列表，以及路由是否支持参考素材，跟有没有 `@` 无关。

- 素材库勾选的图片进 `referenceAssetIds`，直链进 `referenceUrls`，浏览器上传的进 `referenceMedia`；带 `@` 的只是多一条 `referenceBindings`（提到谁、来自哪个文档 section），给上游当角色名用。
- 提交时三者一起进请求体（`useGenerationSubmit.ts` 的 `generationPayload`）。
- 服务端 `resolveGenerationReferences` 把 `referenceUrls` + `referenceAssetIds` 解析成 data URI，`generationRequestFromMessage` 再把 `referenceMedia` 原样带进 `coregeneration.Request`。
- 中转协议层 `custom/media_references.go` 把普通参考写进 `image_urls`（或供应商声明的 `images` 字段），只有 `role` 是首帧/尾帧时才改写 `first_frame` / `last_frame`。

所以不给那张图加 `@` 也能正常上送；软首帧不依赖 `@`，靠的是「排序 + 提示词」这一对。

## 为什么要软约束而不是加字段

- 中转模型（如 token6688 的 `minimax-h3`）只声明 `capabilities.output: ["video"]`，参考能力未验证，参考字段走默认的 `image_urls`；首尾帧字段是 `first_frame` / `last_frame`。
- 同一请求里既有首尾帧字段又有普通参考图，上游按「混合模式」拒绝。硬塞字段等于把原本能跑通的普通参考图生成变成必然失败。
- 用户原话是“软约束告诉他是首帧，是上张视频的尾帧…但不能再传首尾帧那些信息”。

## 两条通道互斥

| 通道 | 触发条件 | 落点 |
| --- | --- | --- |
| 硬首尾帧 | 路由 `params` 里声明了 `videoMode`，且取值是 `startEndRequired` / `endFrameOptional` / `startFrameOptional` | `generation-reference-media.ts` 把有序图片映射成 `firstFrame` / `lastFrame` 角色 |
| 软首帧衔接 | 视频路由 + 支持参考素材 + **没有**声明首尾帧 `videoMode` | 只重排参考顺序 + 追加提示词 |

判定在 `supportsSoftFirstFrame()`（`lib/generation-reference-continuity.ts`）：声明了首尾帧模式的模型根本不显示这个开关，避免两套语义打架。

## 落点

| 层 | 位置 |
| --- | --- |
| 纯逻辑 | `lib/generation-reference-continuity.ts`：`supportsSoftFirstFrame`、`activeSoftFirstFrame`、`applySoftFirstFrame`、`softFirstFramePromptBlock` |
| 持久化 | `lib/soft-first-frame-store.ts`：Zustand persist，键 `generation.soft-first-frame.v1`，按 `sectionId`（无则 `historyScopeId`）存 `{ref, url?, fromShot?}` |
| UI | `ReferencePreviewStrip` 图片左上角 `Flag` 开关：被标记的那张常驻高亮，未标记的图片只在悬停/聚焦时露出；徽标复用参考条的 `referenceBadges` 通道，不新加样式 |
| 组件接线 | `MediaGenerationWorkspace` 读标记 → 合并徽标 → 传给 `useGenerationWorkspace`；`MediaGenerationInputPanel` 透传 |
| 提交 | `useGenerationSubmit` 在构造 `referenceMedia` 之后调用 `applySoftFirstFrame`，再取重排后的数组与提示词 |
| 弹窗取名 | `EpisodeVideoGenerationDialog.previousVideoClipTitle` 按视频轨顺序取前一条片段标题，作为提示词里点名的「上一镜」 |

## 为什么每个分镜只有一个首帧、视频不参与

「首帧」在语义上只能有一张，存储也就按分镜存一条 `{ref, url?, fromShot?}`：点第二张是**改标**，不是追加，所以不存在“每张都标成首帧”。界面一度让每张图片都常驻显示小旗，看起来像全都标了；现在未标记的图片只在悬停/聚焦时露出旗子（`opacity-0 group-hover:opacity-100 focus-visible:opacity-100`），被标记的那张才常驻高亮。

视频参考**不参与首帧**，原因有三条：

1. 软约束的锚点是“参考图第 1 张”，而视频走的是另一个请求字段（`video_urls`），上游不会把它当首帧图读；
2. 首帧必须是静态图，视频要当首帧得先截帧再上传，是另一条链路；
3. 用户选定的语义是“视频只作运动与风格参考”。

所以 `ReferencePreviewStrip` 只给 `asset.kind === "image"` 挂开关，视频磁贴的 `title` 是 `videoReferenceHint`（“视频只作运动与风格参考，不能设为首帧”），提示词里也统一说“其余参考素材仅用于角色与场景造型、以及运动与风格参考”。

## 两个实现要点

**参考条 id 与提交 id 不是同一套。** 参考条上的素材可能来自文档图片（`document-image:doc:1:/x.png`），提交时用的是素材库 id 或直链。所以标记同时存 `ref`（界面 id）和 `url`（同源化后的地址），判定、重排、徽标三处都按「id 或地址」两路匹配。

**提示词不能走空。** 命中软首帧时 `requestPrompt` 必须显式带上提示词 —— 否则会走「由文档 section 兜底解析」的空提示词路径，那段说明直接丢掉。

## 数据安全

- 只写本地偏好存储，不进 `generation_preferences` 表格、不改 `WorkflowNode.data`、不碰文档正文。
- 存储结构是 `{ ref, url?, fromShot? }`，读取时 `normalizeSoftFirstFrameMap` 丢掉形状不对的条目，不因为一条脏记录清空整张表；新字段都是可选的，旧数据照常可读。

## 验证

- `lib/generation-reference-continuity.test.ts`：路由判定、标记失效、重排后首位正确且 `role` 仍为普通参考、id 与地址不同也能对上、提示词点名镜号。
- `lib/soft-first-frame-store.test.ts`：按分镜保存/覆盖/清除、空 scope 不写脏键、读回时过滤脏条目、scope 取值优先级。
- `hooks/useGenerationSubmit.test.ts`：命中时 `referenceAssetIds` 重排、`referenceMedia` 首位正确、无 `firstFrame` 角色、提示词带上镜号。
- `components/ReferencePreviewStrip.test.tsx`：只有图片有开关、标记文案与 `aria-pressed`、未标记图片只在悬停/聚焦时露旗子、未启用时只出徽标。
- `components/MediaGenerationWorkspace.test.tsx`：点开关后写进对应分镜、徽标生效、标记透传给提交层。
- `episode/components/EpisodeVideoGenerationDialog.test.tsx`：`previousVideoClipTitle` 取同轨前一条、第一镜为空、片段不在剧集里为空，`continuityShotLabel` 一路透传到 workspace props。
- `pnpm lint` / `pnpm format` / `pnpm build` 与 `tsc -b` 通过；`vitest src/domains/generation src/domains/episode` 183 文件 / 1446 用例通过。

## 排序与编号（2026-10-31 复查后修复）

复查“标记了到底传了什么”时查出三个会让软约束**静默失效**的缺陷，均已修复：

**1. 标记存的地址和请求里的地址不是同一种写法。** 参考条标记时存的是 `referenceUrlFromGenerationSource(asset.url)`，浏览器里就是同源绝对地址（`http://localhost:5273/api/v1/media-assets/<id>/content`）；而 `buildGenerationReferenceMedia` 塞进 `referenceMedia` 的是素材库原始相对地址（`/api/v1/media-assets/<id>/content`）。旧代码按字符串相等比较，于是 `referenceAssetIds` 被重排了、`referenceMedia` 没动 —— 上游读到的是旧顺序，提示词却声称“第 1 张”。现在统一走 `sameReferenceSource()`：比较前把三种写法（素材库 id / 相对地址 / 同源绝对地址）收敛成素材库 id 或“路径 + 查询串”，复用 `mediaAssetIdFromURL` / `normalizedAssetURL`，不再另写一套地址归一。

**2. “第 1 张”可能根本不是被标记的那张。** `referenceMedia` 是上游唯一读的顺序（`NormalizeReferences` 先排它、再补旧式数组）。标记的素材若还没加载进 `mediaAssets`（`referenceMedia` 里认不出来），旧代码仍会加那段提示词。现在 `applySoftFirstFrame` 会复核：`referenceMedia` 里已经有别的图片、又没有一张能对上是标记的那张时，直接按未标记处理（不改顺序、不加提示词），绝不向模型谎报顺序。

**3. `@图片N` 的编号和实际图序不一致。** 编号原来由 `ReferenceURLs` / `ReferenceAssetIDs` 顺序推出（`generationReferenceSlots`），而模型读的是 `referenceMedia` 顺序。软首帧把标记那张挪到首位后，两套顺序必然分叉，提示词里的 `@图片1` 会指向另一张图。现在 `generationReferenceSlots` 按「`ReferenceMedia` 顺序优先，再用旧式 URL / 素材 id 列表补齐」编号（新增 `generationReferenceSlotFromMedia`；认不出来源的 `data:` 条目照样占一个编号，避免后面的图整体前移），编号与上游实际收到的一致。

另外两处配套：

- **“优化并生成”会整段改写提示词。** 优化器的硬约束清单只保护版面、否定和角色身份，参考图说明不在其列，被删掉或改号就整段失效。现在走优化时把这段说明同时作为 `promptOptimization.instructions`（现成字段，不新增请求字段）——“额外要求”是优化器必须满足且与风格冲突时优先的部分，见 `withSoftFirstFrameOptimization()`。
- **开关状态与徽标用同一套身份。** `firstFrameAssetId` 改为“按 id 或地址回落到的具体素材 id”，点被标记的那张即可取消；此前文档图片 id 与素材库 id 交叉时会出现徽标在、按钮不亮或取消不掉。

验证：`lib/generation-reference-continuity.test.ts` 补了同源绝对地址 vs 相对地址重排、认不出来源时退回普通参考、编号/地址归一、优化额外要求四组用例；`hooks/useGenerationSubmit.test.ts` 补了“标记里存绝对地址”“优化并生成带额外要求”两条；服务端 `generation_prompt_references_test.go` 补了“编号跟随 `ReferenceMedia` 顺序”。全量 `vitest src/domains/generation src/domains/episode` 183 文件 / 1446 用例、`go test ./services/server/internal/service/generation/...`、`gofmt` / `go vet`、`tsc -b` / `pnpm lint` / `pnpm format` / `pnpm build` 全绿。

## 未覆盖

- 没有对真实中转跑端到端：只保证了请求体形状不变、提示词到位，实际出片效果取决于上游是否听提示词。
- 排序只处理「标记的那张往前挪」，不影响其余素材的相对顺序；如果用户希望其余也按镜头顺序重排，需要另说。
- 视频不能当首帧是当前的产品取舍；要让视频的尾帧参与衔接，需要另做「截取尾帧 → 存成图片 → 再标记」的链路。
- 悬停才露旗子依赖 `group-hover`，纯触屏设备上没有 hover，需要点击才能看到；触屏场景是否需要常驻显示尚未验证。
- 编号只保证「我们注入的 `@图片N` 与上游收到的图序一致」；如果某个供应商自己在提示词末尾再追加一套模板编号（`PromptReferenceTemplate`），两套编号仍可能同时出现，需要按具体供应商再看。

## 2026-10-31 追加：分镜优化回填不会冲掉软首帧说明

分镜视频的优化结果现在由服务端只替换 `动作：` 行（见 [优化提示词 2026-10-31](generation-prompt-optimize-instructions.md#2026-10-31-追加视频模板收口分镜只回填动作上一镜参考与原文优化结果落库)）；软首帧追加在提示词末尾的说明、参考图顺序和 `referenceMedia` 都不在动作行内，因此原样保留。优化模型没有返回可用动作时服务端直接返回原文，同样不会丢掉末帧衔接说明。`promptOptimization.instructions` 里的软首帧额外要求仍按原逻辑进入优化 prompt，不需要新增字段。

**2026-10-31 修正**：上段的动作回填已取消，改为助手返回整段优化结果并原样应用。软首帧追加说明仍是提示词的一部分，会按 `VIDEO_PROMPT_OPTIMIZE` 自己的规则一起被润色；参考图顺序和 `referenceMedia` 不由优化文本决定，仍保持原逻辑。若后续需要逐字保留软首帧尾注，应在助手规则之外单独加保护，不能再用「只替换动作」这种改规则的方式实现。
