# 超分（画布后置增强）

- 日期：2026-10-25
- 状态：前后端与服务均已实现；微服务 `services/upscale`（FastAPI，:8010）已接真实 ComfyUI 并完成实测，数据见 §9。服务不可达时画布仍显示「服务不可达」而不是假成功。
- 事实源：本文件记录设计与接口约定；功能进度只写在 [GAP.md](GAP.md) 的 `newtools` 行。

## 1. 定位

官方 0.1.17 没有超分节点，这是用户 2026-10-25 明确要求新增的能力。落地方式遵守画布节点架构：

- **不新增节点类型**。超分是 `nodeTools.upscale`，由能力表挂到图片/视频素材节点与图片/视频生成节点上。
- 结果用既有 `insertAssets(..., { outputOf: node.id })` 变成普通 `imageNode` / `videoNode`，源节点、候选、连线一个字节都不改。
- 超分不是生成器：`settingsKind` 为空，`isWorkflowGenerator` 返回 false，`workflowRunPlan` 不会把它排进付费步骤。
- 与 DAG 执行链路无关：第一阶段是手动后置动作，`workflow-run-plan.ts`、`workflow-executor.ts` 未改。

## 2. 低显存默认值

目标机器是 4060 8G，按「不吃显存、质量优先」定默认：

| 素材 | 模型 | 精度 | 默认倍数 | 说明 |
|---|---|---|---|---|
| 视频 | FlashVSR（Wan2.1 1.3B 主干） | `fp8` + 分块 | 2×（720P→1080P） | 时序模型读前后帧，抑制闪烁与五官漂移；逐帧 Real-ESRGAN 会闪，禁止 |
| 图片 | Real-ESRGAN Anime | 无（单帧） | 2× | 立绘/三视图/分镜帧，权重小、几乎不占显存 |

**不要照抄的旧数字**：网上「FP8 版约 85MB」是错的；FlashVSR 权重按仓库实际是 5.67GB（主干）+575MB（LQ_proj）+181MB（TCDecoder）+254MB（VAE）。模型外置存放，不随仓库提交。4060 8G 的实际耗时是分钟级，**必须实测后**再写进任何承诺。

## 3. 服务契约（超分微服务，独立进程）

地址只配在 `services/server/configs/server.yaml` 的 `upscale.base_url`，节点不存地址。

```
GET    /v1/health            → {status, model, dtype, device, vram_total_mb, queue_depth, version}
POST   /v1/jobs               multipart: file, kind=video|image, scale=2|4, dtype=fp8|bf16,
                              model, local_range
                              → 200/202 {job_id, status, progress}
GET    /v1/jobs/{id}         → {job_id, status: queued|running|succeeded|failed|canceled,
                                progress, width, height, fps, frames, cost_ms,
                                error: {code, message}}
GET    /v1/jobs/{id}/result  → 二进制（Content-Type 决定入库扩展名）
DELETE /v1/jobs/{id}         → 204；任务已结束时允许 409
```

服务端并发 1（8G 显存只够跑一个任务），其余排队。

## 4. 我方接口（前端只认这层）

```
GET    /api/v1/upscale/health                             → {enabled, reachable, provider, model, dtype, ...}
POST   /api/v1/projects/{projectId}/media-assets/{assetId}/upscale
       {scale, dtype}                                      → {id, status, progress}
GET    /api/v1/projects/{projectId}/upscale-jobs/{jobId}   → {id, status, progress, assetId?, asset?, error?}
DELETE /api/v1/projects/{projectId}/upscale-jobs/{jobId}   → 取消
```

- 源素材必须是该项目的正常素材；结果另存为新 `MediaAsset`（`source=toolbox`），源文件不动。
- `upscale_jobs` 表记录 `remote_job_id`、`status`、`params_json`、`result_asset_id`；结果入库用 `result_asset_id` 幂等，重复轮询返回同一份素材。
- 参数校验在后端：`scale` 只能 2/4，`dtype` 只能 fp8/bf16，模型只取配置值，前端传什么模型名都不透传。

## 5. 开关怎么存

| 层级 | 位置 | 作用 |
|---|---|---|
| 服务级 | `server.yaml` → `upscale.enabled` / `base_url` / `provider` / 默认模型与精度 | 这台机器有没有超分能力；`MEDIAGO_UPSCALE_ENABLED` / `MEDIAGO_UPSCALE_BASE_URL` / `MEDIAGO_UPSCALE_PROVIDER` 可覆盖 |
| 单次动作 | 弹窗里的 `scale` / `dtype` | 只进本次请求体，不落库；取消即 `DELETE` |
| 节点级 | 暂不写入 | 没有需求前不新增可选字段，避免出现没有读取方的死配置 |

## 6. 已实现文件

后端：

- `services/server/internal/domain/upscale_models.go`
- `services/server/internal/repository/upscale_job_repo.go`（表 `upscale_jobs`，随 `EnsureWorkspaceSchema` 迁移）
- `services/server/internal/service/upscale/{client.go,service.go,service_test.go}`
- `services/server/internal/http/handlers/upscale.go`
- `services/server/internal/http/routes/routes.go`（health + 素材超分 + 任务查询/取消）
- `services/server/internal/config/config.go`、`configs/server.yaml`、`cmd/mediago-server/main.go`（YAML + 环境变量）

前端：

- `apps/workspace/src/domains/generation/lib/workflow-node-capabilities.ts`（`nodeTools.upscale`，四类节点挂载）
- `apps/workspace/src/domains/generation/api/upscale.ts`
- `apps/workspace/src/domains/generation/components/canvas/WorkflowUpscaleDialog.tsx`
- `WorkflowNodeView.tsx`（`runTool` 分发 + 结果节点插入）
- `canvasIcons.ts`（`upscale` 图标）

微服务（2026-10-25 新增，按 §3 契约独立进程，默认 `127.0.0.1:8010`）：

- `services/upscale/app/settings.py`（`UPSCALE_*` 环境变量）
- `services/upscale/app/schemas.py`（与 Go 侧 `client.go` 字段同名）
- `services/upscale/app/comfy.py`（ComfyUI HTTP 客户端）
- `services/upscale/app/pipelines.py`（视频/图片两条工作流图构造）
- `services/upscale/app/jobs.py`（单并发队列、轮询、显存采样、ffprobe 元数据）
- `services/upscale/app/main.py`（五个 `/v1` 接口）
- `services/upscale/tests/test_api.py`、`README.md`、`pyproject.toml`

## 7. 测试与联调状态

- 服务层单测：参数补齐/校验、越权素材拒绝、结果只入库一次、远端失败透传、取消、超时收敛、健康检查不可达，见 `service/upscale/service_test.go`。
- 路由级端到端：`internal/app/upscale_api_test.go` 用 httptest 起一个按本契约实现的桩服务，走真实路由「上传素材 → 提交超分 → 轮询 → 结果入库」，断言新素材文件名带 `upscale-2x`、来源项目正确、只上传一次。
- 前端：能力表专项（超分只出现在图片/视频节点、无输出时置灰）、弹窗专项（健康状态、图片无精度选项、缺 assetId 先入库、成功回调、失败保留弹窗、节点默认值、记住与不记住、自动超分判据），见 `WorkflowUpscaleDialog.test.tsx` 与 `lib/workflow-node-upscale.test.ts`（7 个用例）。
- 命名与对齐（2026-10-26）：`resultFilename` 4 个表驱动用例（视频/图片带尺寸、缺尺寸回退、空名字回退素材 ID）；`align_video_frames` 用 40 帧样本验证补齐到源帧数。
- 微服务（2026-10-25）：`services/upscale` 自带 11 个用例，覆盖工作流图结构（视频帧/帧率/音轨连线、图片 2× 走 `ImageScaleBy` 而 4× 直出）、帧率解析、健康检查降级、非法 kind/scale 拒绝，`pytest -q` 全绿。端到端另跑过真实任务，见 §9。

## 8. 未完成 / 联调清单

1. 真实微服务接入：用本项目接口契约起 FastAPI 服务后，验证 720P→1080P 的耗时、显存峰值和音轨直通。当前桩服务只证明链路，不代表模型效果。**（2026-10-25 已完成，服务与实测数据见 §9；音轨直通由 `CreateVideo` 的 audio 输入保证，输出帧数与源一致）**
2. 首帧/尾帧对齐：FlashVSR 输出帧数与源不一致时，需要用 ffmpeg 对齐时长，否则视频生成引用会错位。**（2026-10-26 已完成，见 §10.1）**
3. 结果命名目前是 `原名-upscale-2x.mp4`，未写入分辨率信息。**（2026-10-26 已完成，见 §10.2）**
4. 节点级开关与「生成完自动超分」未做；后者要改运行完成回调，单独评估。**（2026-10-26 已完成，见 §10.3）**

## 9. 实测记录（2026-10-25，RTX 4060 Laptop 8G）

测试机：RTX 4060 Laptop，ComfyUI 报告显存 8187MB；ComfyUI 0.39.0 / torch 2.14.1+cu130；
启动参数沿用 `--lowvram --reserve-vram 1 --cache-none --preview-method none`。
所有数字都从微服务 `GET /v1/jobs/{id}` 读出：`cost_ms` 是提交到出结果的墙钟时间，
峰值显存由服务每 0.5 秒采样 `/system_stats` 取 `vram_total - vram_free` 的最大值。

**测试素材是合成的**：`ffmpeg testsrc2` 生成 1280×720 / 24fps / 2 秒 / 48 帧的
`probe720.mp4`，以及它的第 0 帧 `probe720.png`。合成彩条的运动复杂度低于真实漫剧画面，
所以下面的耗时是**乐观值**，真实素材只会更慢。

### 9.1 视频：FlashVSR v1.1，720P → 1440P（2×）

| 轮次 | 模型档位 | 输入 | 输出 | 耗时 | 显存峰值 |
|---|---|---|---|---|---|
| 冷态（含加载 6.5GB 权重） | tiny-long，chunk 16，tiled VAE+DiT | 1280×720 / 48 帧 / 24fps | 2560×1440 / 48 帧 / 24fps | **1216 秒（约 20 分 16 秒）** | **6144MB** |
| 热态（模型已在显存/内存） | 同上 | 同上 | 同上 | **1210 秒（约 20 分 10 秒）** | **6144MB** |

- 帧数守恒：输入 48 帧、输出 48 帧，帧率 24fps 不变，音轨由 `CreateVideo` 的 `audio` 输入直通。
- 换算：**约 25 秒 / 帧**（1216s ÷ 48 帧），即 1 秒 24fps 成片约 10 分钟。
- 显存峰值 6144MB，占 8187MB 的 75%；`--reserve-vram 1` 下的余量够跑，但没有余量再叠任务，
  这也是服务端并发固定为 1 的原因。
- 日志可见 tiled VAE 解码按 18 个 tile 逐块推进，是主要耗时来源之一；`tiny-long` 已是最省显存的档位。

**关于「720P→1080P」**：FlashVSR 只提供 2×/4× 两档，没有 1.5×。要正好 1080P，需要在
2× 出 1440P 之后再用 ffmpeg 缩到 1920×1080（或改节点换成 `resize_factor`）。
这条链路已用实测产物验证过：把上面 2× 的输出 `scale=1920:1080:flags=lanczos` 转一次，
得到 1920×1080 / 24fps / 48 帧 / 2.000 秒，帧数与时长都不变，缩放本身是秒级。
所以「720P→1080P」的耗时 = 上表 2× 耗时（1216 秒）+ 一次秒级转码，
1080P 直出（省掉 1440P 中间态）属于后续参数项，未实测。

### 9.2 图片：Real-ESRGAN Anime 6B

源图为上面那段视频的第 0 帧（1280×720 PNG）。

| 轮次 | 倍数 | 输出 | 耗时 | 显存峰值 |
|---|---|---|---|---|
| 冷态（含加载模型） | 4× | 5120×2880 | 6.0 秒 | 1345MB |
| 热态 | 4× | 5120×2880 | 4.5 秒 | 1425MB |
| 热态 | 2×（4× 后 `ImageScaleBy` 缩到 0.5） | 2560×1440 | 4.4 秒 | 1193MB |

图片路径几乎不吃显存（峰值 1.2–1.4GB），瓶颈在 CPU 侧的 PNG 编解码与落盘，不在 GPU。

### 9.3 热态复测

同素材、同参数连跑第二轮：**1210 秒 / 6144MB**，与冷态 1216 秒只差 6 秒（0.5%）。
结论：权重加载不是瓶颈，20 分钟基本全是推理与 tiled VAE 解码；这也意味着
「第一次跑会慢」不能作为解释，漫剧一集 3 分钟 24fps 的镜头按此速率约需 30 小时，
必须先在服务层做**按镜头分段 + 只对需要的片段超分**，否则单机不可用。

### 9.4 环境要求（踩过的坑）

- **ComfyUI 必须用 UTF-8 启动**：FlashVSR 节点会打印 emoji，Windows 默认 GBK 控制台直接抛
  `'gbk' codec can't encode character '\U0001f50d'` 并让整个任务失败。启动前设
  `PYTHONUTF8=1`（或 `PYTHONIOENCODING=utf-8`），否则任何视频超分都会秒失败。
- **权重目录**：`E:\AI\ComfyUI\models\FlashVSR-v1.1`，实际 5 个文件共 6.47GB
  （主干 5413.1MB、LQ_proj_in 549.0MB、Wan2.1_VAE 484.1MB、TCDecoder 180.3MB、两个 json）。
  §2 里写的「5.67GB + 575MB + 181MB + 254MB」是仓库标称值，以本节实测文件大小为准。
- **FlashVSR 节点硬依赖 triton**（`from .sparse_sage.core import sparse_sageattn`），
  Windows 上装 `triton-windows 3.6.0` 才 import 得通。
- 图片模型：`models/upscale_models/RealESRGAN_x4plus_anime_6B.pth`（17.11MB），原生 4×，
  2× 是 4× 后缩放，不是原生 2×。
- **系统代理会让整条链路 502**（2026-10-26 实际踩到）：机器上开着系统代理
  （注册表 `Internet Settings` 的 `ProxyEnable=1`、`ProxyServer=127.0.0.1:7990`）时，
  httpx 默认读这些设置，把 `127.0.0.1:8188` 也丢给代理，结果每个请求都返回**空 body 的 502**
  而 `curl` 直连却是 200——现象上像 ComfyUI 挂了，实际是客户端走了代理。
  `ComfyClient` 因此固定 `trust_env=False`，并有 `test_client_ignores_system_proxy` 守住这条。
  排查提示：`curl` 通、Python 不通，先看 `ProxyEnable`。

## 10. §8 三项的落地（2026-10-26）

### 10.1 首尾帧对齐

微服务收完结果后，如果是视频就先探源素材帧数，再探产物帧数：

- 帧数相同：不动文件；
- 产物多了：`ffmpeg -frames:v <源帧数>` 裁掉多余帧；
- 产物少了：先 `tpad=stop_mode=clone` 克隆末帧补齐，再按源帧数截断；
- 音轨一律 `-c:a copy` 直通，不重新编码。

实现是 `services/upscale/app/jobs.py` 的 `align_video_frames()`，跑在结果落盘之后、
`probe_media` 之前，所以对外回报的 `frames` 已经是校准后的值。
用 40 帧样本验证过：对齐后 `probe_media` 读到 48 帧，与源一致。
没有 ffmpeg 的机器上该函数直接返回 false，不阻断任务（宁可帧数不齐，也不让超分失败）。

### 10.2 结果命名带分辨率

`resultFilename()` 现在按 `原名-upscale-<倍数>x-<宽>x<高>.<扩展名>` 命名，例如
`开场-upscale-2x-2560x1440.mp4`。尺寸来自微服务回报的 `width`/`height`，落库在
`upscale_jobs.width` / `upscale_jobs.height`（两列是新增的可空列，旧记录为 0）。

- 微服务没回报尺寸（老版本服务、或图片解码失败）时退回 `原名-upscale-2x.mp4`，
  **不编造分辨率**。
- 源名字为空时仍用素材 ID 兜底，行为和之前一致。
- 表结构只增不改，`result_asset_id` 的幂等语义不变。

### 10.3 节点级开关与生成后自动超分

节点数据新增可选字段（只增不改，旧文档没有这个字段照常加载）：

```ts
data.upscale?: { scale: 2 | 4; dtype?: "fp8" | "bf16"; auto?: boolean }
```

入口都在超分弹窗里，不新开面板：

- **记住这组参数**：勾了才写回节点，下次这个节点打开弹窗就是这组值；不勾保持一次性。
- **该节点生成成功后自动超分**：写 `auto: true`。触发条件是
  「本次会话里该节点从 `generating` 变成 `succeeded`」+ 已有 `assetId` + 开关为真，
  三者缺一不可；本次会话按 `节点:素材` 去重，刷新页面重放历史状态不会重复提交。
  判据抽在 `lib/workflow-node-upscale.ts` 的 `resolveAutoUpscale()`，有 7 个用例覆盖。
- 自动跑出来的结果同样走 `insertAssets(..., { outputOf: node.id })`，源节点不动；
  成功 toast「自动超分完成」，失败 toast「自动超分失败」并带原因。

轮询逻辑抽成 `hooks/useUpscaleRun.ts`，弹窗和自动触发共用一份，避免取消/失败/成功
三条路径在两个地方走岔。

**刻意没做的**：默认值仍是关闭。8G 卡上一条 2 秒镜头要 20 分钟，批量分镜默认自动跑会把
队列排到几小时，属于要用户按项目自己决定的事，所以只提供开关不默认开启。

## 11. 真实素材复测（2026-10-26，项目「媳妇之我养全家十年」）

§9 的基准用的是 `ffmpeg testsrc2` 合成素材，只能证明链路通、数字好看。本节换成项目真实资产，
结论和合成素材差别很大，**下面这组数才是给用户排工期用的**。

素材来源（只读，未修改；用 ffprobe 确认过规格）：

| 用途 | 文件 | 规格 |
| --- | --- | --- |
| 视频 | `projects/project-7f55e414f7c0aa9f/library/2026-10-24/asset-987e55ed066fb82b.5s｜房本拍上桌` | h264 1280×720 / 24fps / 97 帧 / 4.05s |
| 图片 | `projects/project-7f55e414f7c0aa9f/library/2026-10-24/asset-12501f88f8ef79d4.jfif` | mjpeg 1536×1024（写实角色三视图） |

### 11.1 视频（FlashVSR tiny-long ×2）

| 项 | 实测 |
| --- | --- |
| 输入 | 1280×720 / 24fps / 97 帧 |
| 输出 | 2560×1440 / 24fps / 97 帧（帧数一致，4.04s） |
| 耗时 | **3377.46s（56 分 17 秒）**，0.03 FPS |
| 峰值显存 | **5.78 GB** |
| 单帧成本 | ≈ **34.8 秒/帧** |

换算给用户看：1 秒 24fps 的成品镜头 ≈ 14 分钟；一集 3 分钟的成片 ≈ 42 小时。
**8G 显存不适合整片超分**，只适合挑关键镜头（贴脸、关键道具、片头片尾）做精品化。

同时暴露两个真问题，都已修：

- **任务超时太短**：微服务默认 `job_timeout` 原来是 1800 秒，97 帧任务在 30 分钟被判定超时，
  而此时 ComfyUI 还在继续烧 GPU，服务已经把任务标记失败、结果拿不回来。
  现在默认改成 7200 秒（Go 侧 `job_timeout_seconds` 同步由 900 改成 7200），
  并且**超时后调用 `/interrupt` 让 ComfyUI 停手**，不再留下空转。
- **系统代理导致全链路 502**：见 §9.4 最后一条，`ComfyClient` 固定 `trust_env=False`。

### 11.2 图片：写实角色必须用通用模型，anime 模型会毁细节

用户反馈「2K 角色细节丢失、面部纹理丢了」，复现并定位到根因：**模型和画风不匹配**。
`RealESRGAN_x4plus_anime_6B` 是线稿/二次元模型，作用在写实角色图上会把皮肤、毛发「画风化」。

同一张 1536×1024 写实角色图、同样 4×、裁同一块眼睛区域对比：

| 模型 | 耗时 | 峰值显存 | 输出 | 观感 |
| --- | --- | --- | --- | --- |
| `realesrgan-anime`（原默认） | 7.9s | 3224MB | 6144×4096 | 皮肤磨成蜡像、毛孔消失、睫毛变成粗线、眼白反光糊掉，还有可见拼接缝 |
| `realesrgan`（新默认） | 18.3s | **2247MB** | 6144×4096 | 毛孔、单根睫毛、眉毛绒毛、眼神光全部保留，只是更锐 |

通用模型慢一倍，但**显存反而更低**（2.2G vs 3.2G），质量差距肉眼可见，所以：

- `services/server/internal/config/config.go` 的 `ImageModel` 默认改为 `realesrgan`；
- `configs/server.yaml` 注释同步，并写明线稿/二次元才用 `realesrgan-anime`；
- 微服务新增 `settings.resolve_image_model()`，`model` 字段从死参数变成真实生效：
  画布传稳定 id（`realesrgan` / `realesrgan-anime`）→ 映射到权重文件名，
  未识别的值（含 `../` 之类路径穿越）一律退回默认模型，不透传文件名给 ComfyUI。

图片 2× 参考值（1536×1024 → 3072×2048）：10.3s / 3224MB（anime 模型）。

### 11.3 加速：三个方向都试了，当前默认已经是最快的

固定用同一段真实 720P / 12 帧片段做 A/B（同一台机器、独占 GPU）：

| 配置 | 耗时 | 峰值显存 | 结论 |
| --- | --- | --- | --- |
| `tiny-long` + `sparse_sage_attention`（当前默认） | **527.8s** | 6470MB | 最快 |
| `tiny` + `sparse_sage_attention` | 587.0s | 6187MB | 慢 11%，且 tiny 分辨率更低，弃 |
| `tiny-long` + `sdpa` | 684.6s | 6144MB | 慢 30%，弃 |

结论：**FlashVSR 在 4060 8G 上没有免费加速档**，显存换速度的余量也已经用尽
（`--lowvram` + 分块 + sparse sage 已经是这套硬件上的最优组合）。
要真的提速只有三条路，都不是调参能解决的：

1. **少跑帧**：只对关键镜头超分，或先剪出需要的片段再超分；
2. **换硬件**：显存越大，`tiled_dit` 可以关、chunk 可以拉长，单帧成本才降得下来；
3. **只做图片、视频靠生成模型直接出高分辨率**：写实角色图超分 4× 只要 18 秒，
   和视频的 34.8 秒/帧完全不是一个量级。

后续如果用户要更快的视频路线，建议的方向是先测 FlashVSR 的 `full` 档是否在 8G 上能跑
（当前没用，因为它大概率 OOM），以及评估别的时序超分（如 2 阶段：单帧超分 + 时序一致性后处理），
而不是继续在这三个参数上找余量。

## 12. 交互改成「一键派生节点」（2026-10-26，用户要求）

### 12.1 这是一次方向变更，先记清楚

§10.3 定的是「超分是工具，不新增节点类型」，弹窗里选参数、跑完把结果插回画布。
用户 2026-10-26 明确要求改成：**点一下超分就派生一个新节点，像「图片生成视频」那样显示「生成中」**，
并且要有 2×/4× 可选。本节按新要求落地，§10.3 的弹窗与自动超分入口作废。

不变的部分：**仍然不新增节点类型**。派生出来的是普通 `imageNode` / `videoNode`，
所以它天然能接下游、能被逐步运行当素材用、能保存到素材库——这正好也是最初「不新加节点类型」的理由。

### 12.2 现在的行为

1. 视频/图片节点工具栏的「超分」变成下拉，两档：`2× 超分` / `4× 超分`，
   有媒体尺寸时直接显示目标像素（例如 `2560×1440`），不让用户猜。
2. 选中后立刻在源节点右侧派生一个素材节点、连线到源节点输出、状态置「生成中…」（复用画布既有渲染）。
3. 提交 → 轮询 → 成功把结果写进派生节点（输出 + 一条候选 + `params.assetId`），失败写 `failed` 并带原因。
   派生节点一律保留，不删、不伪造结果。
4. 视频点之前会按实测成本给一句预估（`约 N 帧，2× 超分预计约 X 分钟`），超过 5 分钟要确认一次，
   避免一次误点排出一小时的队。
5. 刷新页面不会永远转圈：派生节点上记 `data.upscaleJobId`，加载时 `pollUpscaleJob()` 接着等。

代码边界（逻辑在 lib，视图只做胶水）：

| 文件 | 职责 |
| --- | --- |
| `lib/upscale-run.ts` | `runUpscaleJob` / `pollUpscaleJob` / `isSettled` / 耗时估算 |
| `lib/workflow-upscale-node.ts` | `planUpscaleNode`（建什么节点、置什么状态）/ `settleUpscaleNode`（结果怎么写回） |
| `lib/workflow-media-probe.ts` | 只读元数据的时长探测，供耗时预估用 |
| `components/canvas/WorkflowCanvasEditor.tsx` | 落位、连线（复用 `connectionToNewNode`）、提交与回写 |
| `components/canvas/WorkflowNodeView.tsx` | 下拉与确认 |

删掉的：`WorkflowUpscaleDialog`、`hooks/useUpscaleRun.ts`、`lib/workflow-node-upscale.ts`
（自动超分判定）。`data.upscale` 字段保留可读，旧文档照常加载，只是不再有自动触发入口——
链路本身已经能用「连线 + 逐步运行」表达，留着两套反而会打架。

### 12.3 设置页「画布节点」

`设置 → 生成配置 → 画布节点`：列出画布工具（超分、标记、截帧、历史记录…），逐个开关。
**平台默认节点（文本/图片/视频/音频/各类生成/导演台）不在列表里**，它们是画布基础，
禁掉只会让用户丢入口。

- 清单从 `nodeTools` 注册表派生（`listManageableNodeTools()`），不手抄，新增工具自动出现。
- 禁用只让工具按钮不出现（`resolveNodeCapabilities({disabledTools})`），**已有节点的数据、输出、连线一律不动**。
- 存储走 app settings：`GET/PUT /api/v1/settings/canvas-nodes`，body `{ "disabled": ["upscale"] }`，
  键 `canvasnodes.disabled`。读不出来时报错而不是当空——否则被关掉的能力会悄悄复活。
- 前端 `lib/canvas-capability-settings.ts`（zustand）缓存这份状态，画布挂载时取一次，
  设置页保存后立刻生效，不用刷新。

### 12.4 本次复测（同机、同一批真实素材）

| 用例 | 输入 | 实测输出 | 结论 |
| --- | --- | --- | --- |
| 图片 2× | `asset-12501f88f8ef79d4` 1536×1024 | `王姐 设定合成板-upscale-2x-3072x2048.png` | ✅ 正好 2 倍 |
| 图片 4× | 同上 | `王姐 设定合成板-upscale-4x-6144x4096.png` | ✅ 正好 4 倍 |
| 视频 4× | 12 帧 1280×720 片段（`scale: 4` 确实进了 FlashVSRNode） | 见下 | 4× 在 8G 上代价极高 |

命名里的分辨率来自微服务回报的真实 `width`/`height`，所以「下载下来不是 2K」这类问题
可以直接看文件名核对，不用猜。

**排查提示**：如果点了超分毫无反应，先确认三个进程都在监听——`8090`（后端）、`8010`（超分微服务）、
`8188`（ComfyUI）。2026-10-26 就出现过后端和前端在跑、微服务与 ComfyUI 都没起的情况，
此时点任何超分都不会有产物；`GET /api/v1/upscale/health` 的 `reachable:false` 会直接说出原因。

### 12.5 「看不出效果、下载下来不是 2K」的根因

用户报「点了超分看不出效果、下载下来不是 2K」，分两个原因，都已修：

1. **微服务与 ComfyUI 没起**（见上）。没有产物，界面自然只剩原素材。
2. **派生节点被当成纯中转，解析回上游原素材**——这是真 bug，也是「下载不是 2K」的直接原因：
   `imageNode` / `videoNode` 的能力表里是 `dropMedia: true`（素材中转），
   `resolveWorkflowOutput()` 对中转节点一律沿输入边回溯上游。超分派生节点恰好「有输入连线 + 有自己的产物」，
   于是节点上预览、下载、以及下游引用拿到的都是**源素材**，看起来就像超分没生效。

   修法：中转节点只有在**自己还没有产物**时才透传上游（`lib/workflow-node-output.ts`），
   一旦有选中候选就以自己为准。空壳中转（拖素材之前、刚连线时）行为不变，
   断开连线仍会回到空，不会留一份陈旧副本。
   「图片生成视频」之所以没这个毛病，是因为它派生的是 `imageGeneration`（非中转节点）；
   超分派生素材节点更合适（结果就是素材），所以修解析层而不是换节点类型。

回归用例：`lib/workflow-node-output.test.ts` 的「results a relay produced itself win over the upstream」
与 `lib/workflow-upscale-node.test.ts`（9 项）一起钉住这两条。

自查口径：派生节点跑完后，节点上显示的分辨率、`outputs[handle].value`、素材库里新资产的尺寸三者必须一致，
文件名里的 `<宽>x<高>` 就是核对凭据。

### 12.6 「一直显示生成中、4K 出不来」的根因与实测（2026-10-26 晚）

用户第二次反馈：「没有看出来超分的效果呀，现在下载下来不是 2K，其次是 4K 没有实现」，
补充说明是「`E:\AI\ComfyUI\output\upscale` 里面没有 4K 图片，一直显示生成中」。
查到两个独立问题，都不是超分算法本身的问题。

**（1）任务推进绑在前端轮询上（这才是「一直生成中」的主因）。**

`Service.Get()` 是唯一的推进路径：查远端状态、写回进度、下载并入库结果。
而 `Get()` 只在前端每 2 秒轮询时被调用。于是——

- 用户刷新页面、切走标签、关掉浏览器 → 没人再调 `Get()`，任务永远停在最后一次写下的状态；
- 后端重启也会打断（本次 20:07:50 就重启过一次，正是任务停在 20:07 的时刻）。

实测证据：Go 侧 `upscale-031fa48f8e41a953` 停在 `status=queued, progress=0`，
而微服务侧同一个 `remote_job_id` 早已 `succeeded`（5248×4796，`cost_ms` 41048）。
也就是说**图早就算完了，只是没人去取**，`output/upscale` 里的 `image_00019_.png`（20:21:26）就是那张图。

修法：服务端自己推进。`Service.ResumeUnfinished()` + `repository.ListUnfinishedUpscaleJobs()`
按周期把未完成任务推一轮（`app/upscale_worker.go`，每 10 秒，随进程启停），前端在不在都能收敛到终态。
推进路径复用 `Get()`，串行化、超时判定、结果入库仍然只有一份实现。
验证：加了推进器的后端一启动，上述卡住的任务立刻变成 `succeeded` 并入库
`周正娟 设定合成板-upscale-4x-5248x4796.png`（5248×4796，24.3MB）。

**（2）进度封顶 0.85，长任务看起来像卡死。**

`jobs.py` 的 `_wait()` 在等 ComfyUI 时每秒 +1%，**封顶 0.85**。
12 帧视频实测：`0.84 → 0.85` 之后又停了 ~11 分钟才完成，界面上就是一个不动的数字。
改成到顶后显示「生成中 · 已用 X 分钟」，排队阶段单独显示「排队中…」。

**（3）4K 是否真的实现——有产物为证。**

| 任务 | 类型 | 倍数 | 源尺寸 | 结果尺寸 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `upscale-031fa48f8e41a953` | 图片 | 4× | 1312×1199 | **5248×4796** | 用户自己那次点击，服务端推进后自动入库 |
| `upscale-47b3c327d12543a7` | 图片 | 4× | 1536×1024 | **6144×4096** | 4× 常规模型 |
| `upscale-2b47380b6b0c2646` | 图片 | 2× | 1536×1024 | **3072×2048** | 2× 基线 |
| `upscale-b4c791778aff8119` | 视频 | 2× | 1280×720 | **2560×1440** | 12 帧，走完整产品链路（Go → 微服务 → ComfyUI → 入库），耗时约 12 分钟 |

文件名形如 `<源名>-upscale-<倍数>-<宽>x<高>.<ext>`，尺寸直接写在名字里，不需要再猜。

**（4）swagger 生成器同时修好。** `task swagger` 的 `--parseInternal` 解析不到跨包类型
`media.ProcessRequest`，长期失败并复用旧缓存，新增路由永远进不了 `openapi.json`
（`TestDevelopmentDocsRoutes` 因此红）。加 `--parseDependency` 后恢复正常。

尚未验证的部分要写明白：视频 4× 实测跑不完，也不可控。

1280×720 只放 2 帧、`scale=4`（输出应为 5120×2880）：42 分钟仍未出结果，GPU 全程 100%，
`peak_vram_mb` 7606。更糟的是**停不下来**：

- 微服务的 `DELETE /v1/jobs/{id}` 只改自己的状态，不清 ComfyUI 队列（`queue_running` 仍在）；
- `POST /interrupt` 连续调用 4 次无效，FlashVSR 的 4× 循环不检查中断标志；
- 最后只能重启 ComfyUI（原样参数）才把显卡放开。

所以这一档不是「慢」而是「跑不完且停不下来」。处置：能力表按输出种类收口
（`choicesByKind`），视频只给 2×（2560×1440 实测正常），图片保留 2×/4×。
等换卡或模型支持再放开，届时删掉 `choicesByKind.video` 即可。

## 13. 真正的视频加速：换成逐帧路线（2026-10-26 深夜，用户要求）

用户反馈「也没有做加速优化，尤其视频超分」。§11.3 的结论是「FlashVSR 在 8G 上没有免费加速档」，
那次只调了 `mode` 和 `attention_mode`，没跳出 FlashVSR。这次把范围放大到「换实现」，结论变了。

### 13.1 先把 FlashVSR 的参数挖到底（源码级）

读 `ComfyUI-FlashVSR_Stable/nodes.py` 与 `src/pipelines/flashvsr_tiny_long.py`，找到两个此前没人注意的点：

- `FlashVSRNode` 的 `keep_models_on_cpu` 被原样当成 `force_offload` 传下去，
  `flashvsr_tiny_long.py:579` 在**每个分块结束时** `offload_model()`。我们一直填 `true`，
  等于每块把 DiT 权重搬到 CPU 再搬回来。
- `sparse_ratio` / `kv_ratio` / `local_range` / `tile_size` 在简单节点里是写死的，
  只有 `FlashVSRNodeAdv` 暴露；`LightVAE` / `TAE` 权重本机没有，需要额外下载。

### 13.2 实测（8 帧 1280×720 → 2560×1440，独占 GPU，同一个 ComfyUI 实例）

| 配置 | 耗时 | 单帧 | 对比 |
| --- | --- | --- | --- |
| FlashVSR，单块，`keep_models_on_cpu=true`（旧默认） | 414.8s | 51.8s | — |
| FlashVSR，单块，`keep_models_on_cpu=false` | **357.6s** | **44.7s** | 快 13.7% |
| FlashVSR，单块，`tiled_dit=false` | 477.5s | 59.7s | 慢 33% |
| **逐帧 Real-ESRGAN x4plus（2× → 先 4× 再 lanczos 缩）** | **74.1s** | **9.3s** | **快 5.6×** |
| **逐帧 Real-ESRGAN anime 6B** | **28.0s** | **3.5s** | **快 14.8×** |

`tiled_dit=false` 反而更慢（大 tile 炸显存后节点自动回退重跑），确认 §11.3「分块已经是本机最优」
在 FlashVSR 内部成立——**但换掉整个实现，量级完全不同**。

另外记一笔：这轮 8 帧基准里发现「分块 + 每块搬权重」对短片段是灾难——最早按
`frame_chunk_size=4` 跑的基线 24 分钟没跑完，改成单块才把变量隔离开。生产用的
`frame_chunk_size=16` 对长片段没问题（97 帧只有 6 块），但短片段要注意这个固定开销。

### 13.3 落地的两档（不再让用户猜）

视频超分拆成两档，由能力表声明，前端下拉直接给：

| 档位 | 实现 | 实测单帧 | 适用 |
| --- | --- | --- | --- |
| 快速（默认） | `ImageUpscaleWithModel` 逐帧 | 3.5–9.3s | 漫剧这类低运动、线稿素材 |
| 高质量 | FlashVSR 时序超分 | 44.7s | 需要时序稳定、真人实拍 |

快速档的取舍必须说清楚：逐帧放大**没有时序建模**，相邻帧独立处理，明显运动处可能闪烁。
换来的是一个数量级的差距，而且进程可中断（不再出现 4× 停不下来的问题），
所以视频 4× 也重新放开——只在快速档上放开，高质量档仍然只给 2×。

**4× 快速档实测（顺手补的，结论反直觉）**：8 帧 1280×720 → **5120×2880，69.4 秒，
8.7 秒/帧**，和 2× 的 9.1 秒/帧基本同价。原因是权重本来就是 4×，
2× 只是在出图后多接一个 `ImageScaleBy 0.5`；所以「4× 更贵」在这条链路上不成立。
也就是说旧结论「视频 4× 不可用」完全是 FlashVSR 的问题，不是 4× 本身的问题。

改动位置：

- `services/upscale/app/pipelines.py`：新增 `video_frame_graph()`；`video_graph()` 的
  `keep_models_on_cpu` 默认改为 `false`（实测省 13.7%）。
- `services/upscale/app/settings.py`：`UPSCALE_VIDEO_FRAME_MODEL`、`UPSCALE_VIDEO_DEFAULT_MODE=fast`。
- `services/upscale/app/jobs.py`：`JobRecord.mode` + `_video_mode()` 选图；非法档位在 `submit()` 就拒。
- Go：`domain.UpscaleParams.Mode`、`service/upscale.StartRequest.Mode`、`UpscaleStartRequest.Mode`
  （`binding:"omitempty,oneof=fast quality"`）、`remoteParams.Mode`；服务端默认 `fast`。
- 前端：`NodeToolChoice.mode`、`choicesByKind.video` 三档、`estimateUpscale(duration, scale, mode)`
  按档给预估，只有高质量档弹长任务确认。

### 13.4 端到端复测（走完整产品链路：微服务 HTTP → ComfyUI → 回传）

同一段真实素材 `clip12.mp4`（1280×720、12 帧）：

| 档位 | 墙钟 | 单帧 | 输出 |
| --- | --- | --- | --- |
| 快速 2×（新默认） | **106.4s**（12 帧）/ 72.4s（8 帧） | **8.9–9.1s** | 2560×1440 |
| 快速 4× | **69.4s**（8 帧） | **8.7s** | 5120×2880，8 帧，1.27MB |
| 高质量 2×（`keep_models_on_cpu=false`） | **364.8s** | **30.4s** | 2560×1440，12 帧，0.89MB |

对比 §12.6 里同素材走 FlashVSR 的「约 12 分钟」：

- 快速档 **6.8× 提速**（106.4s vs ~720s）；
- 高质量档也有约 **2×**（364.8s vs ~720s）。

这两个数字都包含上传、排队、ComfyUI 推理、回传下载的完整链路，不是纯推理时间。
注意 8 帧基准里含模型冷启动（约 2 分钟摊到 8 帧就是 15 秒/帧），所以基准表的「单帧」
比端到端偏高；同一张表内横比才有意义，跨表不要直接相减。

默认值本身也验了一次：**不带 `mode` 字段**直接打微服务，8 帧 72.4 秒（9.1 秒/帧），
说明默认确实落在快速档（走 FlashVSR 时同素材要 360 秒上下）。

### 13.5 还没做的

- `LightVAE_W2.1` / `TAE_W2.2` 权重本机没有，没测；理论上能再省一点 VAE 解码时间和显存。
- `FlashVSRNodeAdv` 的 `sparse_ratio=1.5` 未测（简单节点写死 2.0）。
- 快速档的时序闪烁没有量化指标，只有肉眼判断；如果要上实拍素材，建议先跑一段对比。
- ComfyUI 启动参数（`--lowvram`、`--cache-none`）没动：改这些要重启用户的 ComfyUI，超出本次范围。

## 14. 二次加速：原生 2× 权重、启动参数实测、闪烁量化（2026-10-27）

### 14.1 结论速览

| 项 | 改动前 | 改动后 | 变化 |
| --- | --- | --- | --- |
| 2× 快速单帧（720P→1440P） | 9.1–9.5 秒 | **1.8–1.9 秒** | 约 5× |
| 12 帧端到端 | 106.4 秒 | **21.3 秒** | 5× |
| 97 帧（4 秒片）预估 | 15 分钟 | **3 分钟** | 5× |
| 快速档闪烁（归一化纹理游动） | 源片 1.00 | 1.04–1.07 | 未引入 |
| `--cache-none` | 有 | 去掉 | 无差异，可留可去 |
| `--lowvram` | 有 | 保留 | 快速档无差异，质量档需要 |

### 14.2 原生 2× 权重

之前只有 4× 权重，2× 的实现是「4× 出图 + lanczos 缩一半」，白算 4 倍像素——这就是为什么 4× 8.7 秒/帧、2× 反而 9.1 秒/帧，两档几乎同价。

- 权重：`RealESRGAN_x2plus.pth`（63.95MB，官方 v0.2.1 release），放到 `E:\AI\ComfyUI\models\upscale_models\`。
- ComfyUI 的 `UpscaleModelLoader` **不用重启**就能列到新权重（每次请求重新扫目录），实测 `object_info` 立刻出现三项。
- 代码：`Settings.video_frame_model_2x`（`UPSCALE_VIDEO_FRAME_MODEL_2X`，默认 `RealESRGAN_x2plus.pth`）、`video_frame_model_4x`（原 `UPSCALE_VIDEO_FRAME_MODEL`）；`Settings.resolve_frame_model(scale)` 决定用哪个权重、要不要再缩小；`video_frame_graph(downscale=...)` 只在没有 2× 权重时才插 `ImageScaleBy`。
- 回退：把 `UPSCALE_VIDEO_FRAME_MODEL_2X` 设为空字符串，就退回「4× + 缩小」的老路径。

实测（8G 卡，含上传/排队/回传的完整链路）：

| 素材 | 档位 | 耗时 | 单帧 | 输出 |
| --- | --- | --- | --- | --- |
| bench8（8 帧 720P） | 2× 快速 | 15.6 / 15.3 秒 | 1.9 秒 | 2560×1440 |
| clip12（12 帧 720P） | 2× 快速 | 21.3 秒 | 1.8 秒 | 2560×1440 |
| real_12f（12 帧真实素材） | 2× 快速 | 21.3 秒 | 1.8 秒 | 2560×1440 |
| bench8 | 4× 快速 | 69.4 秒 | 8.7 秒 | 5120×2880 |

### 14.3 启动参数实测

去掉 `--cache-none`（保留 `--lowvram`）：

| 场景 | 有 `--cache-none` | 无 `--cache-none` |
| --- | --- | --- |
| 快速 2× 8 帧 | 15.6 / 15.3 秒 | 15.1 / 15.3 秒 |
| 质量 2 帧 第一单 | — | 373.5 秒（186.7 秒/帧） |
| 质量 2 帧 第二单（紧接着） | — | 379.2 秒（189.6 秒/帧） |

两档都没有可测收益。快速档权重只有 64MB；质量档的大头是**每次约 6 分钟的流水线固定初始化**——同样 2 帧要 373 秒（186.7 秒/帧），而 12 帧只要 364.8 秒（30.4 秒/帧），差额就是固定成本，换缓存策略省不掉。

产品含义：质量档对小片段极不划算。30 帧以下的片段走质量档，要按「6 分钟固定开销 + 30 秒/帧」预期。

去掉 `--lowvram`（同时也不带 `--cache-none`）：

| 场景 | 有 `--lowvram` | 无 `--lowvram` |
| --- | --- | --- |
| 快速 2× 12 帧 | 21.3 秒 | 21.3 / 21.3 秒 |

快速档完全不敏感（跑完显存回落到 1061 MiB）。保留 `--lowvram`：质量档靠它压显存，而对快速档没有代价。

### 14.4 闪烁量化

指标：抽帧 → 统一缩回源尺寸 → 逐帧高频能量 `E_t = mean(|Laplacian|)` → 闪烁指数 `std(E_t)/mean(E_t)`；另加「纹理游动」＝相邻帧高频差，并除以各自高频能量做归一化，避免「画面更锐」被误判成闪烁。脚本 `.cache/upscale-verify/flicker.py`（未入库）。

| 素材 | 源片闪烁指数 | 快速档 | FlashVSR |
| --- | --- | --- | --- |
| clip12（12 帧） | 2.03% | 0.75%（-63%） | 1.31%（-36%） |
| real_12f（12 帧，有运动） | 4.36% | 3.81%（-13%） | 未测 |
| 归一化纹理游动 | 1.00 | 1.04–1.07 | 1.02 |
| 高频能量均值 | 4.06 | 4.94 | 6.89 |

结论：**逐帧路线没有引入可测闪烁**（判定阈值 1.2，实测 1.04–1.07），两段素材都比源片更稳；FlashVSR 的细节更多（高频能量 6.89 vs 4.94），但时间稳定性并没有比逐帧更好。

局限：样本只有 12 帧；指标是全局高频统计，抓不到局部小区域的结构跳变；只覆盖低—中运动素材，整集长片和强运动镜头没测。

### 14.5 ComfyUI 有没有可用的加速节点

本机 973 个节点，自定义节点只有 `ComfyUI-FlashVSR_Stable` 一个。与「加速」沾边的节点逐个看过：

| 节点 | 类型 | 能不能用 |
| --- | --- | --- |
| `TorchCompileModel` | experimental，吃 MODEL | 不能，两条链路都没有可 patch 的 MODEL 输入 |
| `BlockSparseAttention` | model/patch | 同上 |
| `EasyCache` / `LazyCache` / `FluxKVCache` / `QwenImage21Cache` / `WanAnimate2Cache` | 各模型族的缓存 | 绑定 Flux/Qwen/Wan，不认 Real-ESRGAN 和 FlashVSR |
| `WavespeedFlashVSRNode` / `WavespeedImageUpscaleNode` | `api_node: true`，云端付费 | 会把用户素材传到第三方，不作为默认 |

另核过：FlashVSR 的 `sparse_sage_attention` 用的是节点自带的 Triton 实现（`src/models/sparse_sage/core.py`），不依赖 `sageattention` 包；本机 `sageattention` 未安装，但默认档位本来就走自带内核，装了也不会改这条路径。

结论：**本机没有能进一步加速这两条链路的节点**，唯一还能动的只有权重选择和模型本身的算法。

### 14.6 还没做

- 质量档的 6 分钟固定初始化没优化：要么常驻一个只跑 FlashVSR 的实例，要么接受它。
- 闪烁只测了两段 12 帧素材，没上整集长片。
- 2× 快速档的 1.8 秒/帧已经是这张卡的天花板（GPU 利用率 100%、功耗贴 88W 上限），再快只能换硬件或换算法。

## 15. 长片 OOM：按 CPU 预算分段（2026-10-27）

### 15.1 现象

用户上传一段 640×640、241 帧（10.5 秒 @24fps）的片子点 4×，节点上直接红字：

```
[enforce fail at alloc_cpu.cpp:117] data. DefaultCPUAllocator: not enough memory:
you tried to allocate 18953011200 bytes.
```

不是显存，是内存。

### 15.2 根因

`comfy_extras/nodes_upscale_model.py` 的 `execute` 里，超分结果整批搬一次：

```python
s = torch.clamp(s.movedim(-3, -1), min=0, max=1.0).to(intermediate_device())
```

`--lowvram` 下 `intermediate_device()` 是 CPU，`movedim` + `clamp` 会新开一整块连续 float32：

`241 帧 × 2560 × 2560 × 3 通道 × 4 字节 = 18,953,011,200`（和报错数字一分不差）

机器 31.7 GB 总内存、当时可用 15.8 GB，于是失败。8 帧 720P 只要 1.4 GB，所以此前所有测试都没暴露这条上限。

### 15.3 修法：分段跑

新增 `services/upscale/app/segments.py`：

- `frame_bytes` / `plan_chunk_frames`：按 `宽×倍数 × 高×倍数 × 3 × 4` 算单帧字节，用预算（`UPSCALE_CPU_BUDGET_MB`，默认 2048）算出每段帧数；算不出分辨率/帧数或单帧就超预算时返回 0，仍走原来的单次路径（不瞎切）。
- `split_video`：ffmpeg `select=between(n,a,b)` + `setpts` 帧精确切段，每段重编码 CRF 12。
- `concat_videos`：`-f concat -c copy` 拼回整片。
- `jobs.py`：`_run` 先探源片尺寸帧数 → `_chunk_frames` 决定要不要切 → `_run_segmented` 逐段提交、逐段拉结果、拼回、再按源帧数 `align_video_frames`。进度按段推进。

质量档（FlashVSR）不切：它每段要重付约 6 分钟初始化，切了反而更慢；而且它有自己的分块解码。

### 15.4 顺带修掉的两个 bug

1. **后缀误判**：文件名 `段01 10.5s｜餐桌·房本拍上桌` 没有扩展名，`Path(name).suffix` 会把 `10.5s` 里的点当成分隔符，得到 `.5s｜餐桌…`，ffmpeg 认不出容器格式直接失败。新增 `video_suffix()` 白名单（`.mp4/.mov/.mkv/.webm/.avi/.m4v`），其余一律按 `.mp4`；分段产物固定 `.mp4` 并显式 `-f mp4`。
2. **ffmpeg 输出解码崩溃**：`text=True` 默认按 GBK 解码，ffmpeg 的 UTF-8 stderr 抛 `UnicodeDecodeError` 后 `stderr` 变成 `None`，随后 `.strip()` 抛 `'NoneType' object has no attribute 'strip'`。所有 ffmpeg/ffprobe 调用改成 `encoding="utf-8", errors="replace"`。

### 15.5 实测（同一段 640×640 / 241 帧 / 24fps 素材）

| 档位 | 分段 | 耗时 | 单帧 | 输出 | 帧数核对 |
| --- | --- | --- | --- | --- | --- |
| 2× 快速 | 3 段（109/109/23） | 214.1 秒 | 0.9 秒 | 1280×1280 | 241 ✓ |
| 4× 快速 | 9 段（27×8 + 25） | 1085.0 秒 | 4.5 秒 | 2560×2560 | 241 ✓ |

改之前 4× 是直接 OOM 失败，现在完整出片。

### 15.6 局限

- 分段会在输入端重编码一次（CRF 12，视觉无损）；要完全不重编码只能整段一次跑，而那条路在长片上必然 OOM。
- 逐帧链路本来就不保留音轨，分段也不处理音频。
- 分段数取决于预算：720P 的 4× 单帧 168.8 MB，2 GB 预算只能切 12 帧一段，长片会切成很多段、每段一次 ComfyUI 提交；想少切就把 `UPSCALE_CPU_BUDGET_MB` 调大（前提是内存够）。
- **质量档（FlashVSR）长片仍可能撞同一面墙**：它不参与分段，10 秒 720P 的 2× 理论上要 10 GB 级 CPU 内存，未实测过这么长的质量档任务。

## 16. 快速超分候选试验（2026-10-30）

- 视频生成现有 H3 使用 4 步 Turbo LoRA；本机已有 608×352、约 4 秒生成约 65 秒的记录，详见 [本地 H3 接入](local-minimax-h3-comfyui.md)。其他视频模型未作同条件实测，不能判定更快或画质更好。
- 在不改原模型和工作流的情况下，下载 `2xNomosUni_span_multijpg.safetensors`，用同一 720P/12 帧素材走原 ComfyUI 逐帧工作流：Real-ESRGAN 2× 19.81 秒，SPAN 2× 8.42 秒，均生成 2560×1440 视频。第二次复用输入解码缓存，时间非严格同条件；仅检查 SPAN 首帧，尚未验证长片和运动画面稳定性。
- NVIDIA VFX 依赖通过 NVIDIA 包源安装至 `.cache/upscale-vfx-probe` 隔离目录，未修改 ComfyUI 环境。独立 Python 调用 `nvidia-vfx 0.2.0.0` 的 HIGH 模式，对同素材的 12 帧 720P→1440P 处理耗时 1.84 秒，包含效果初始化和帧 CPU/GPU 传输，不包含解码、编码和项目链路。输出视频已生成；画质、音频、长片、端到端速度和稳定性尚未验证。
- 候选工作流与节点要求见 [ComfyUI Nvidia VFX Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)。现有运行中的 ComfyUI 未安装该节点、项目未接入该路线；本试验不是产品验收。
- 补充图片试跑：同一 1280×720 视频首帧分别使用原生 2× Real-ESRGAN 和 SPAN，经 ComfyUI 得到 2560×1440 图片，耗时 4.09 秒和 1.52 秒；后者复用输入缓存，不能视为公平基准，也不等于当前图片默认的 4× 模型。人脸局部对照图位于 `.cache/upscale-verify/face-comparison.png`（依次 Real-ESRGAN、SPAN、RTX；RTX 是视频编码后抽帧，存在压缩差异）。仅一张图，尚不足判断细节保留或闪烁，不能据此更换默认。

## 17. RTX 可选后端及分段音轨（2026-10-31）

共用 ComfyUI 的取消安全修正：取消或超时时先按 prompt ID 删除排队任务，再请求按同一 ID 中断运行中的任务，避免原先无条件全局中断；取消状态也不再被覆盖为失败。此功能依赖 ComfyUI 支持带 `prompt_id` 的 `/interrupt`；本机源码支持，但其检查运行任务和设置中断并非原子操作，任务切换瞬间仍有竞态，不能保证绝对隔离。接口及状态已由自动测试覆盖，运行中的超分服务需重启后生效。

超分上传改为不覆盖 ComfyUI 输入目录中的同名文件，使用服务返回的实际文件名建立工作流，避免覆盖已有素材；该修正尚需启动更新后的超分服务才会生效。

此前 §16 的临时对照文件和 SPAN 模型已按用户要求清理。新增 `UPSCALE_FAST_BACKEND=rtx`，由超分微服务生成 NVIDIA VFX 图，缺节点时直接报错；默认仍为 Real-ESRGAN。视频分段只编码画面，输出时从原视频无损复制全部音轨，避免丢失、重复和二次压缩；音轨不能封装进 MP4 时明确报错。画布默认图片模型 ID `realesrgan` 改走 RTX，其他显式模型保持原样。RTX 节点输出四舍五入到 8 的倍数，服务随后以 Lanczos 恢复精确的目标倍数。

4060 Laptop 8GB 实测：用户钟表匠截帧 752×560 → 1504×1120，RTX 2× HTTP 约 4.2 秒，RTX 4× → 3008×2240 约 5.3 秒；原生 Real-ESRGAN 2× 约 5.4 秒，4× 后缩小约 6.5 秒（单次、缓存不同，仅供参考）。局部观察 RTX 更锐，数字和纹理会改变，不能称无损。

H3 768×1344、107 帧成片经 RTX 独立流处理到 1536×2688 用 12.1 秒，107 帧和音轨保留；微服务通过真实 ComfyUI 节点处理 12 帧约 6 秒；人为降低预算强制分段的 12 帧带音轨任务约 24 秒。默认 2GB 分段预算下，完整 107 帧经进程内 HTTP 调用微服务并通过真实 ComfyUI 成片约 30 秒，输出帧数和音轨均保留。不同链路和编码设置不能直接算加速比。

同一素材的 12 帧片段 RTX 4× 经微服务输出 3072×5376，约 15.9 秒，12 帧与音轨保留；整段 4×、强运动闪烁及项目完整端到端仍未验证。启动独立微服务和重启现有 ComfyUI 的命令被执行环境策略拦截；这两项实测使用进程内 HTTP 客户端和独立 ComfyUI 实例，项目端尚未启用 RTX。

边界补测：751×559 图片经 RTX 2× 输出 1502×1118；人工构造的双音轨 12 帧素材分别走分段和不分段路径，均保留 12 帧及两条音轨。RTX 质量/速度数据来自不同工作流，不可视为逐项公平基准。

音轨恢复改为直接复制所有源音轨，并通过双音轨 AAC 负载逐字节比较；源音轨无法无损封装进 MP4 时任务报错且保留原始视频。帧数对齐在无法读取、编码失败或对齐后帧数不符时明确失败，不再把未验证的结果标为成功；测试覆盖裁帧、补帧及失败时原文件保留。

额外验证：768p 107 帧样片的 RTX 超分输出按源尺寸缩回后，归一化相邻帧高频差与源片的比值为 1.01（用 `.cache/upscale-verify/flicker.py`），全局高频能量波动率源片 14.11%、结果 13.28%。这只是单个低运动样片上的全局统计，不排除局部闪烁和高速动作的瑕疵。对已经恰好满足目标尺寸的输入，工作流不再经过重采样；需要尺寸修正时按额外内存开销减少每段帧数。RTX 无法获取源视频尺寸或帧数、单帧预计超过预算时直接报错；其他快速档单帧超预算时按单帧分段，避免整段内存分配。

同素材同微服务链路比较：用户的 640×640 真实视频截取 48 帧，2× 输出 1280×1280；RTX 约 9.6 秒，Real-ESRGAN 原生 2× 约 43.8 秒，均保留 48 帧。按源尺寸计算的归一化纹理游动比值两者均约 1.00；全局高频能量波动率源片 7.19%、RTX 6.33%、Real-ESRGAN 4.26%。缓存、编码和素材仍会影响时间与质量，48 帧与全局指标不足以排除局部闪烁、强运动问题或细节变化。

整段 4× 补测：横屏 H3 8 步样片 1344×768、107 帧经进程内 HTTP 调用微服务并由独立 ComfyUI 处理，约 68 秒输出 5376×3072、107 帧、24fps；音轨 AAC 编码负载 SHA-256 与源片一致。显存峰值采样约 2135 MiB、温度最高采样 56°C，提交内存余量最低采样约 11.5 GiB。钟表局部对照见 `.cache/rtx-4full-detail-compare.png`：表盘和衣料的部分边缘更明显，但纹理和细线有所变化，不能称为无损；这是同一首尾图样片，不能证明高速运动或动漫线条的时序稳定。项目正式服务链路尚未验证。

运动素材 4× 补测：真实视频的 640×640、48 帧片段经同一进程内 HTTP/独立 ComfyUI 链路约 15.9 秒输出 2560×2560、48 帧、24fps，AAC 音轨负载 SHA-256 与输入一致。GPU 温度最高采样 57°C、显存峰值约 1554 MiB。缩回源尺寸后的归一化相邻帧高频差比值约 1.01；这项全画面统计不能排除局部闪烁。`.cache/rtx-4x-motion-face-compare.png` 的中帧局部显示五官与发丝更清晰，但有锐化和纹理变化；该片为真人风格，仅 2 秒，不等于动漫或高速动作验收。

同一运动素材整段 2×：用户文件 `段01 10.5s｜餐桌·房本拍上桌.mp4` 实际 640×640、241 帧、10.08 秒，进程内 HTTP/独立 ComfyUI RTX 约 34.6 秒输出 1280×1280、241 帧、10.08 秒，AAC 负载 SHA-256 一致；显存峰值采样约 1369 MiB、温度最高采样 50°C。全片缩回源尺寸后的归一化相邻帧高频差比值约 1.02，此全局统计无法排除局部闪烁；片段为真人风格，不能外推到动漫线条。之前 Real-ESRGAN 2× 整段记录约 214 秒，但缓存及运行环境不完全一致，时间对照仅供参考。

用户动漫角色设定图补测：`灰色针织衫女孩角色设定表.png` 原图 1536×1024，RTX 4× 和 Real-ESRGAN 通用 `x4plus` 均输出 6144×4096 PNG；进程内 HTTP 耗时分别约 10.2 秒和 25.4 秒，显存峰值采样约 2639 MiB 和 3249 MiB，温度最高采样约 53°C 和 68°C。缓存和权重加载不同，不能视为严格冷启动速度对照。眼部对照 `.cache/anime-4x-face-compare.png` 显示 RTX 保留更多原图皮肤纹理，Real-ESRGAN 线条更锐且皮肤更平滑；两者都会改变纹理，主观效果不能由单张图概括。此次使用通用模型，不是 `anime_6B`，不代表动漫专用模型的表现。

同一角色图的 `RealESRGAN_x4plus_anime_6B` 补测输出 6144×4096，进程内 HTTP 约 9.6 秒，显存峰值采样约 3202 MiB、温度最高采样 64°C；与 RTX 的时间因缓存状态不同，不能断言严格速度排序。四栏对照 `.cache/anime-4x-three-methods.png` 显示，在这张半写实设定图上 anime_6B 使皮肤明显更平滑、针织纹理重绘更强；RTX 更接近原图的细小纹理。若该类素材以保留原图细节为优先，当前样本更适合 RTX；纯线稿或其他动漫风格仍应另测，不据此删除 anime_6B 选项。

正式服务联调：用户重启 ComfyUI 8188 并启动 RTX 超分服务 8010 后，项目后端健康检查可达，独立测试项目的图片 2× 约 4.6 秒入库，输出 1504×1120；视频 2× 约 6.7 秒入库，输出 1280×1280、48 帧、24fps，AAC 负载 SHA-256 与源片一致。ComfyUI 历史确认两次均执行 `RTXVideoSuperResolution`，这是后端项目素材链路测试，并非浏览器画布点击验收。另一个 E 盘测试项目暴露跨盘符问题：C 盘工作区根与 E 盘项目素材比较时 `filepath.Rel` 返回错误，未继续检查项目根；已在素材路径判断中将不同卷视为不匹配而继续检查，保留项目根之外的拒绝规则。Windows 跨盘项目素材与封面测试、race 和服务端构建通过；运行中的 8090 后端需重启后生效，E 盘项目真实链路尚待复测。




