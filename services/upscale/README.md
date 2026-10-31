# framegendev 超分微服务

按 [UPSCALE.md §3](../../docs/parity/UPSCALE.md) 的契约实现，把 ComfyUI 的 FlashVSR（视频）和
Real-ESRGAN（图片）包装成独立 HTTP 服务。Go 后端通过 `server.yaml` 的 `upscale.base_url`
访问它，节点不保存地址也不保存单次参数。

## 运行

```powershell
cd services/upscale
uv venv --python E:\uv-python\cpython-3.12-windows-x86_64-none\python.exe .venv
uv pip install --python .venv\Scripts\python.exe -e ".[test]"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

前置条件：ComfyUI 跑在 `127.0.0.1:8188`，已装 `ComfyUI-FlashVSR_Stable` 节点与
`models/FlashVSR-v1.1` 权重，`models/upscale_models` 里有 `RealESRGAN_x4plus.pth`（写实，默认）
与 `RealESRGAN_x4plus_anime_6B.pth`（线稿/二次元）。
ComfyUI 必须用 UTF-8 启动（`PYTHONUTF8=1`）：FlashVSR 会打印 emoji，GBK 控制台会让任务直接失败，
仓库外的 `E:\AI\ComfyUI\startComfyUi.cmd` 已加上这两行环境变量。

## 配置

全部走环境变量，默认值面向 8G 显存：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `UPSCALE_COMFY_URL` | `http://127.0.0.1:8188` | ComfyUI 地址 |
| `UPSCALE_VIDEO_MODEL` | `FlashVSR-v1.1` | 视频模型目录名 |
| `UPSCALE_VIDEO_MODE` | `tiny-long` | FlashVSR 模式，8G 推荐 tiny-long |
| `UPSCALE_VIDEO_VAE` | `Wan2.1` | VAE 选择 |
| `UPSCALE_VIDEO_ATTENTION` | `sparse_sage_attention` | 注意力后端 |
| `UPSCALE_VIDEO_CHUNK` | `16` | 帧分块大小 |
| `UPSCALE_IMAGE_MODEL` | `RealESRGAN_x4plus.pth` | 图片放大模型（写实默认；线稿用 `anime_6B`） |
| `UPSCALE_FAST_BACKEND` | `realesrgan` | 设为 `rtx` 使用 ComfyUI Nvidia VFX 节点处理默认图片和视频快速档；需安装该节点与 `nvidia-vfx`，缺少时任务报错 |
| `UPSCALE_DTYPE` | `fp16` | 对外声明的精度 |
| `UPSCALE_JOB_TIMEOUT` | `7200` | 单任务超时（秒）；真实 720P 97 帧要 56 分钟 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/health` | 服务与 ComfyUI 状态、显存总量、排队数 |
| POST | `/v1/jobs` | multipart：`file` + `kind`(video/image) + `scale`(2/4) |
| GET | `/v1/jobs/{id}` | 任务状态、耗时、显存峰值、输出尺寸 |
| GET | `/v1/jobs/{id}/result` | 成功后下载结果，未成功返回 409 |
| DELETE | `/v1/jobs/{id}` | 取消任务，已结束返回 409 |

任务串行执行：同一时刻只跑一个，避免 8G 显存被两个任务同时占满。任务状态只在内存里，
进程重启即丢失；持久化由 Go 后端负责。

RTX 选项需要 [ComfyUI Nvidia VFX Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)，
按节点说明安装后重启 ComfyUI。RTX 节点输出尺寸会四舍五入到 8 的倍数；服务随后用 Lanczos
恢复精确的目标倍数。画布默认图片模型 ID `realesrgan` 改走 RTX，其他显式图片模型仍按所选模型执行。
视频输出从原视频无损复制全部音轨；分段中间文件只处理画面。源音轨无法封装进 MP4 时任务会明确报错。

在 ComfyUI 加载 RTX 节点后，可在 PowerShell 启动已安装依赖的超分服务：

```powershell
cd E:\AI\framegendev\services\upscale
$env:UPSCALE_FAST_BACKEND = "rtx"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

运行窗口需要保持打开。超分和 H3 生成都交给同一个 8188 ComfyUI 实例排队，避免两个独立
ComfyUI 实例同时占用显存。缺少 RTX 节点时任务会显示错误，不会悄悄换模型。

## 测试

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```
