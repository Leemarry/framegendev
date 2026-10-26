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

## 测试

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```
