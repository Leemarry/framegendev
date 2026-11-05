# 自定义供应商 · ComfyUI 工作流协议

本地 ComfyUI（含 MiniMax H3 这类私有工作流）不是 OpenAI 形状：它没有请求 schema，**工作流 JSON 本身就是请求**，传输是 `/upload/image` → `/prompt` → `/history/{prompt_id}` → `/view`。所以它作为自定义供应商的第三种异步形状接入，仍复用版本化定义、密钥隔离、路由与轮询，不引入独立存储。

相关：[自定义供应商视频/音频协议](custom-provider-video-protocol.md)（OpenAI 形状的异步中转）。

本机 MiniMax H3 的已安装 ToonFlow 适配器与实测使用步骤见[本地 MiniMax H3 接入记录](local-minimax-h3-comfyui.md)。该适配器位于独立的 `toonflowLocal` 项目，不是下方 `framegendev` 通用自定义供应商配置的预设。

## 为什么不复用 asyncmedia

`asyncmedia.go` 假设「字段名可枚举 + 一个 prompt + 一组参考图」。ComfyUI 的工作流是任意节点图（`toonflowH3.ts` 是 15 节点、首帧/尾帧走 `LoadImage` 入参），字段名和语义都由用户的工作流决定。硬套只会变成一堆 `if` 分支，因此按「占位符替换」实现：把用户声明的槽位填上值，其余原样提交。

也没有采用 toonflowLocal 的「粘贴一份 TS」方案：那要求用户写可执行代码，门槛高于粘贴一份官方「保存（API 格式）」导出的 JSON，且与 AGENTS.md「注册表 → 声明式 → 可执行包」三步走冲突。

## 配置

- 实例地址填在定义的**基础地址**（如 `http://127.0.0.1:8188`，可带反向代理子路径）。
- 每个模型声明：`kind`（图片或视频，决定取哪个输出节点）、`maxReferenceImages`、`workflow`（API 格式 JSON）。
- **不需要密钥**。`Definition.NeedsAPIKey()` 对纯 ComfyUI 定义返回 false，`Route` 因此不声明 `AuthKeys`，`ResolveCustomRoute` 不会用 `ErrAPIKeyRequired` 挡住它；`ListCustomProviders` 也不再把这种定义标成「未配置密钥」。`Request` 只在 key 非空时才加 `Authorization`，不会发一个空 Bearer。

## 占位符

替换是**文本替换**，规则只有一条：按 JSON 想要的最终写法写占位符。

- 文本槽位写在引号内：`"text": "{{prompt}}"`，值会按 JSON 转义后填入。
- 数字槽位单独写：`"seed": {{seed}}`，值按纯数字填入。

支持的槽位：`{{prompt}}`、`{{negative_prompt}}`、`{{seed}}`、`{{width}}`、`{{height}}`、`{{length}}`，以及参考图 `{{image}}`（第一张，简写）与 `{{image_1}}`…`{{image_N}}`（按顺序对应上传结果）。

- `seed` 取参数值，`-1` 或缺省时随机。
- `width` / `height` / `length` 未给值就**不替换**：尺寸归工作流所有，不替用户编一个模型可能不接受的值；留下未替换的占位符会直接报错，而不是把一个字符串塞进数字节点。
- 参考图先用 `adapterutil.ReadImageReference` 读字节（data URI 与 HTTP 都支持），multipart 上传到 `/upload/image`（`overwrite=true`），再用返回的 `name`（有 `subfolder` 时拼成 `subfolder/name`）填进 `LoadImage` 的 widget 值。

## 提交与查询

- 提交：把替换后的工作流塞进 `{"prompt": <workflow>, "client_id": "framegendev"}` POST 到 `/prompt`。返回 `node_errors` 非空时报错并带上节点 id——这是工作流被拒绝的真实原因，比笼统「提交失败」有用。
- 查询：GET `/history/{prompt_id}`。**没有条目就表示还在排队/执行**（ComfyUI 只在跑完后写 history），因此返回 `running` 而不是失败。
- `status.status_str == "error"` 时把 `messages` 原文（截断、脱敏后）报出来。
- `completed` 但没有输出 → 报「请确认工作流包含预览或保存节点」。
- 输出按 `kind` 决定优先级：视频取 `videos` → `gifs` → `images`（视频工作流常把 mp4 放在 `gifs` 里），图片取 `images` → `gifs` → `videos`。
- 产物地址拼成 `{baseURL}/view?filename=...&subfolder=...&type=...`，即 ComfyUI 自己提供的下载入口，不需要额外配置下载路径。

## 保存时校验

带占位符的工作流**本身不是合法 JSON**，所以 `comfyUIProblem` 先把所有已知占位符替换成替身（`{{seed}}`→`0`、`{{width}}`→`1`、`{{image_N}}`→`reference.png`，`{{image_1}}`…`{{image_30}}` 全覆盖），再解析：

- 无法识别的占位符 → 「工作流里有无法识别的占位符 …」
- 解析失败 → 「工作流不是有效的 API 格式 JSON」（能抓住导出被截断、少逗号这类真实错误）
- 空对象 → 「工作流不能为空」

`kind` 必须是图片或视频，`streaming` / `tools` / `vision` / `editing` 必须为 false，`maxReferenceImages` 在 0–30。

## 异步生命周期

`Route.Async` 为真，`Generate` 立刻返回 `prompt_id`，由后台轮询 `Get` 收获产物。为了让**图片**产物也走这条路，`IsAsyncMediaRoute` 改成只看 `Route.Async`：异步传输都返回任务 id、都由轮询器收尾，与产物是图片、视频还是音频无关。

`TestCustomProvider` 对 ComfyUI 允许带参考素材的 `generate`（参考图是工作流输入，不是「改图」操作），结果只提示「任务已提交，生成结果需在对话中查看」。

## 改动清单

- `packages/core/pkg/generation/custom/comfyui.go`：`ComfyUIProvider`（`Generate` 上传+替换+提交、`Get` 单次查询、`viewURL`、占位符替换与替身）
- `packages/core/pkg/generation/custom/definition.go`：`ComfyUI` 常量与 `ProtocolValues`、`Model.Workflow`、`IsAsyncProtocol`、`Definition.NeedsAPIKey`、`comfyUIProblem`、`Route` 的 `AuthKeys` 与 `routeParams`（宽/高/帧数/种子）
- `packages/core/pkg/generation/custom/text.go`：`Request` 无 key 时不发空 Bearer
- `services/server/internal/service/generation/custom_providers.go`：按协议先于 Kind 分派到 `ComfyUIProvider`
- `services/server/internal/service/generation/generation_helpers.go`：`IsAsyncMediaRoute` 收敛为 `route.Async`
- `services/server/internal/service/settings/custom_providers.go`：`ResolveCustomRoute` 与 `ListCustomProviders` 按 `NeedsAPIKey` 判定
- `apps/workspace/.../api/custom-providers.ts`、`CustomProviderDialog.tsx`：协议加「ComfyUI 工作流（本地实例）」，模型卡片加 `ComfyUIFields`（产物类型、参考素材数量、工作流粘贴 + `.json` 导入、占位符说明）

## 验证状态（诚实记录）

- 结构：`packages/core` 与 `services/server` `go build` 通过，`go vet` 通过，`gofmt` 无差异；`go test ./pkg/generation/...` 全绿；`settings` 包测试通过；`TestGenerationBackgroundRouting` 7/7 通过（含新增「asynchronous image submits in server background」）
- 新增测试：`custom/comfyui_test.go` 覆盖 11 行校验表 + `Validate` 接线、Route 形状（`Async`、无 `AuthKeys`、四个数字参数、`NeedsAPIKey`）、占位符替换（含引号转义、负数 seed 随机、负向提示、数字类型）、参考图 multipart 上传与 `subfolder/name`、空 prompt / 模型不一致 / 超上限 / 未替换占位符 / `node_errors`、history 的 running/completed/error/无输出四种状态、按 kind 挑输出
- 前端：`pnpm build`、`lint`、`format` 通过；`CustomProviderDialog.test.tsx` 新增 ComfyUI 用例（切协议后无「文生图/提交路径」、保存后协议/类型/工作流正确），该文件 11 项、模型接入目录 70 项全过
- **已实测（10/20，本机 ComfyUI 0.39.0，RTX 4060 Laptop 8GB）**：用 `ComfyUIProvider` 本体对运行中的 `127.0.0.1:8188` 跑通两条真实链路，不是 curl 手搓：
  - 文生视频（608×352 / 107 帧）：提交 12ms，轮询 1m15s 后 `completed`，产物 `http://127.0.0.1:8188/view?filename=framegendevH3_00001_.mp4&subfolder=video&type=output`，下载 652872 字节；ffprobe 确认 h264 608×352 + aac 音轨、4.458s。
  - 首帧图生视频（参考图走 `/upload/image`）：图片被写入 `input/framegendev-1.png`（202800 字节），任务完成后产出 `framegendevH3_00002_.mp4`（424757 字节），同样 h264 608×352 + aac、4.458s。
  - 顺带验证：`Route.Async=true`、`AuthKeys` 为空、`NeedsAPIKey()=false`，无密钥直接提交成功；history 的 `outputs["15"].images[0]` 被正确识别成视频资产。
- **实测暴露并修掉的缺陷**：Windows 编辑器（PowerShell `Set-Content`、记事本）写出的 JSON 带 UTF-8 BOM，`json.Unmarshal` 直接失败，表现为「工作流不是有效的 API 格式 JSON」。现由 `comfyCleanWorkflow` 在解析前剥掉 BOM，并加了对应测试行。用户从文件导入工作流时这一条很常见。
- 已知未做：没有把「首帧/尾帧」语义映射成两个具名占位符（当前靠 `{{image_1}}` / `{{image_2}}` 顺序，语义由用户工作流自己定义）；没有代理 ComfyUI 的 `/progress` 实时进度；`length` 等参数未做按工作流节点的白名单校验。
- 仍未实测：OpenAI 形状的视频/音频中转（KOKO 余额 0、`minimaxh3` 平台侧维护），见 [视频/音频协议](custom-provider-video-protocol.md)。

## 现成预设（本机）

`E:\AI\ComfyUI\tools\framegendev\` 下有三份可直接粘贴的 API 格式工作流，尺寸/帧数已按 0.2MP 低显存预设写死（608×352 / 107 帧 ≈ 4.46s），只保留 `{{prompt}}`、`{{seed}}` 与参考图占位符：

| 文件 | 参考素材数量 | 用途 |
| --- | --- | --- |
| `h3-text2video.json` | 0 | 文生视频 |
| `h3-first-frame.json` | 1 | 首帧图生视频 |
| `h3-first-last-frame.json` | 2 | 首尾帧 |

要改分辨率或时长，把 JSON 里 `width`/`height`/`length` 换成 `{{width}}`/`{{height}}`/`{{length}}` 占位符，再从生成面板的宽度/高度/帧数里填——帧数按 `ceil((秒 × 24 − 5) / 17) × 17 + 5` 取整（4s→107，5s→124，10s→243）。

## 追加（10/20）：能力声明化，取代上面的三文件预设

上面「现成预设（本机）」一节的三份工作流已删除，被一份工作流加一份导入定义取代。原因不是文件放错，是**架构缺口**：ComfyUI 分支此前无视模型声明，一律只给「宽度/高度/帧数/种子」四个数字，界面拿不到时长、分辨率、比例选项；参考素材被 `maxReferenceImages: 0` 与固定尺寸一起锁死。这正是用户看到的三个现象——挂图报「当前模型不支持引用素材」、没有时长与分辨率下拉、比例显示 16:9 却对工作流无效。

### 声明放在哪一层

沿用项目已有的「按模型声明生成参数」机制，只补两个通用声明，`Model` 上新增：

- `frameGrid {fps, step, offset}`：秒数 → 帧数，`frames = ceil((秒 × fps − offset) / step) × step + offset`
- `pixels {分辨率: {比例: [宽, 高]}}`：预设名 → 具体像素

两者都是**每个模型各自声明**的数据，不是 H3 专属代码：换一个本地工作流只改配置。`Pixels` 与既有的图片 `Sizes []string` 是两回事，所以字段名分开。

### 请求怎么走

`routeParams` 不再给 ComfyUI 提前返回四个数字：`durations`/`ratios`/`resolutions` 有声明的，走与视频中转完全相同的 select 参数生成逻辑，再补一个 seed；三者都没声明时退回 `comfyRawParams()`（宽/高/帧数/种子），让手工写死尺寸的工作流仍可用。

提交时 `resolveSize` 按 `pixels[resolution][aspectRatio]` 取宽高，`resolveLength` 按 `frameGrid` 把秒数换成帧数；显式给了 `width`/`height`/`length` 的仍以显式值为准，方便特殊工作流手工驱动。占位符没有取值时，报错直接指向缺哪个声明（`comfyMissingHint`），不再只说「没有对应取值」。

### 一个模型三种模式

参考图槽位从「文本替换」改成「结构化绑定」：`comfyBindReferences` 只认同一个形状——节点的 `inputs.image` 恰好是 `{{image_N}}`。有对应上传的填文件名；没有的**把整个节点删掉，并删除所有指向它的连线**（如 `first_frame: ["16",0]`）。于是同一个模型：

| 挂几张图 | 实际模式 |
| --- | --- |
| 0 张 | 文生视频（LoadImage 节点被裁掉） |
| 1 张 | 首帧 |
| 2 张 | 首尾帧 |

这与 `toonflowH3.ts` 第 89–93 行的行为一致——它也是只在有图时才往图里加 LoadImage 节点并接线，区别只是我们把它做成通用的节点裁剪，而不是每加一个模型写一遍。

顺带把占位符检测从「固定 key 列表」改成正则：不认识的占位符（例如有人写 `{{duration}}`）现在会明确报「无法识别的占位符」，而不是留到 JSON 解析失败才暴露。绑定后仍有 `{{image_N}}` 残留说明它被用在了非 LoadImage 输入上，也直接报错，不会把占位符当文件名发上去。

### 保存时校验

- `frameGrid` 需 fps > 0、step > 0、offset ≥ 0；`pixels` 的每组像素需为正
- 声明了 `durations` 且工作流用了 `{{length}}` → 必须给 `frameGrid`
- 声明了 `resolutions` 且工作流用了 `{{width}}`/`{{height}}` → 必须给 `pixels`

规则只约束「声明了却换算不出来」的组合，不禁止手工写死尺寸的老工作流。

### 前端

`CustomModel` 增加 `frameGrid` 与 `pixels`；`ComfyUIFields` 增加时长/比例/分辨率三个逗号列表、帧数网格三个数字、像素表 JSON 文本框（JSON 非法时提示并保留旧值）。列表拆分收敛成一个 `splitList`，异步媒体分支也改用它，顺带修掉尾随逗号产生空选项的老问题。

### 实测（ComfyUI 0.39.0 / RTX 4060 Laptop 8GB）

把 `E:\AI\ComfyUI\tools\framegendev\local-minimax-h3.provider.json` 原样导入后跑：

- 校验通过，路由参数为 `duration[4..10]`、`aspectRatio[16:9,9:16,1:1]`、`resolution[0.2MP,768p]`、`seed`
- 请求 `duration=5, resolution=0.2MP, aspectRatio=9:16` 加 1 张首帧参考：67ms 提交，1m15s 完成
- 产物 `352×608`、`124 帧`、`5.166 秒`、h264 加 aac，507740 字节

9:16 来自像素表、124 帧来自帧数网格，说明声明真的贯通到了工作流，而不只是下拉框好看。加上此前两条（文生 608×352/4s、首帧 608×352/4s），三条链路都是真实出片。

### 仍未做

- 音轨开关（`toonflowH3.ts` 支持 `generateAudio: false` 时去掉 `audio` 连线）还没做成声明
- `pixels` 在界面上是 JSON 文本框，没有表格式编辑器
- 时长与分辨率的**组合**限制（例如长时长不许高分辨率）仍是各自独立的列表；`toonflowH3.ts` 的 `durationResolutionMap` 能表达这种约束，我们还没有


## 2026-10-21：模型能力与工作流绑定

本节更新前文通用宽高/帧数和按序图片槽位说明。模型参数由自定义供应商 JSON 保存，服务端派生 `params` / `paramCombos`，画布展示、默认值修正与提交使用同一份数据；前端不按模型名称写特殊分支。不声明的模式/时长/分辨率/比例不提供通用候选。切换模型时重置旧参数，旧保存值不合法时使用当前声明的有效默认值。

| 配置字段 | 作用 |
| --- | --- |
| `videoModes` | 明确支持的输入语义：`text`、`singleImage`、`mixed`（多图）、`endFrameOptional`、`startFrameOptional`、`startEndRequired`。首尾帧模式目前由 ComfyUI 协议执行，其他协议不能仅声明却不实现。 |
| `durations` | 秒数字符串选项，第一项为默认值。 |
| `resolutions`、`ratios` | 云端模型的分辨率/比例选项；本地工作流可留空，从 `pixels` 的键派生，减少重复维护。 |
| `pixels` | 分辨率 → 比例 → `[width,height]`，同时派生允许的分辨率/比例组合。 |
| `frameGrid` | `{fps,step,offset}`，帧数 = `ceil((秒 × fps − offset) / step) × step + offset`。 |
| `paramCombos` | 复用现有路由组合契约，例如 `[{"params":["duration","resolution"],"allowed":[["5","720p"],["5","1080p"],["10","720p"]]}]`。前端按时长→分辨率→比例联动，服务端再次校验。 |
| `workflow` | API 格式工作流，文本槽位在引号内，数字槽位不加引号。 |

命名槽位 `{{first_frame}}` / `{{last_frame}}` 放在 `LoadImage.inputs.image`。提交时保留模式，单图「首帧可选」只绑定尾帧；未使用的图片加载节点及其直接连线会移除。首尾帧必填要求两张。既有 `{{image}}` / `{{image_N}}` 仍用于按序的普通图片引用。

尺寸/时长声明必须同时具备 `pixels` / `frameGrid` 及工作流中的 `{{width}}`、`{{height}}`、`{{length}}` 绑定，避免菜单可选却不影响生成。`{{fps}}` 从 `frameGrid.fps` 读取。模型没有这些声明时，仅展示工作流实际使用的原始数字槽位；写死尺寸的工作流不再出现无效宽高选项。

供应商编辑表单提供模式、参数组合 JSON、像素表、帧数网格和工作流编辑。JSON 语法错误会阻止保存。数据的修改路径是导出/编辑→校验→保存，能力来自供应商文档、适配实现与实测；不是从模型名称自动推断。

边界：框架不会自动补全尚未声明的云端模型能力；内置模型继续使用 `packages/core/pkg/generation/catalog_*.go` 中的结构化定义。普通异步视频协议仍按既有 `image_urls` 提交普通图片引用，不因增加模式配置就获得新的供应商首尾帧协议。H3 实际配置和硬件范围见 [本地 H3 记录](local-minimax-h3-comfyui.md)。

质量记录（2026-10-21）：前端 lint/format/build、核心 generation/custom 测试、服务端 settings/generation 测试及构建通过。完整 Go 质量门仍受已有 lint/格式问题及本机缺少 CGO 编译器影响；server Swagger 另有既存 `media.ProcessRequest` 类型解析问题。不得把针对性验证描述成完整质量门通过。

## 2026-11-05：FreeVideo 参考图配置

[FreeVideo 供应商定义](local-freevideo.provider.json) 使用 `FreeVideoMedia` 的四个可选参考图输入，保持输入顺序，供本机 8188 实例使用；图片是参考素材，不是首尾帧。用户界面可选择 4–12 秒、0.2MP/768p 和画幅，实际时长由 FreeVideo 按帧网格对齐。默认两阶段 8+3 步，参考能力为 FreeVideo 标记的实验性功能；此配置不支持参考音频。新占位符 `{{duration}}` 直接传秒数；需要帧数的工作流仍使用 `{{length}}` 和 `frameGrid`。

ComfyUI 图片上传使用随机文件名并关闭覆盖，避免并发任务互相替换和覆盖先前的 `framegendev-1.png`。自动测试覆盖 1–4 张参考图、时长/像素绑定、不同上传文件名和禁止覆盖。本机已导入配置并能从模型目录读取；FreeVideo 的项目端真实出片和回收尚未验证。测试期间系统曾发生内存初始化失败，空闲后端已恢复；尚不能确定触发源。配置依赖本机 FreeVideo 安装和模型，导入其他设备不代表依赖自动可用。

首次项目实测发现 `-1` 自动随机种子可能超过 FreeVideo 的 53 位上限，提交被 ComfyUI 拒绝；现将自动种子限制在 0–2^53−1，显式非负种子保持原值，并增加范围回归。两个多图参考供应商将 `mixed` 设为默认，以免四张图落入单图模式；已有失败任务不会自动重试。此修复仍须通过新的实际生成验证。
