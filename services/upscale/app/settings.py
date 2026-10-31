"""超分微服务的运行配置。

所有可调项都从环境变量读取，默认值面向 8G 显存的 4060 Laptop：
视频走 FlashVSR tiny-long + 分块，图片默认走通用 Real-ESRGAN（写实素材）。
"""

from __future__ import annotations

import os
from dataclasses import dataclass


def _env(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value or default


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    """服务配置；ComfyUI 地址与模型名只在这里出现一次。"""

    comfy_base_url: str = _env("UPSCALE_COMFY_URL", "http://127.0.0.1:8188")
    video_model: str = _env("UPSCALE_VIDEO_MODEL", "FlashVSR-v1.1")
    video_mode: str = _env("UPSCALE_VIDEO_MODE", "tiny-long")
    video_vae: str = _env("UPSCALE_VIDEO_VAE", "Wan2.1")
    video_attention: str = _env("UPSCALE_VIDEO_ATTENTION", "sparse_sage_attention")
    video_chunk_size: int = _env_int("UPSCALE_VIDEO_CHUNK", 16)
    image_model: str = _env("UPSCALE_IMAGE_MODEL", "RealESRGAN_x4plus.pth")
    # 视频「快速」模式的逐帧权重：2× 用原生 2 倍模型，4× 用 4 倍模型。
    # 只有 4× 权重时 2× 会退化成「4× 出图再缩一半」，白算 4 倍像素。
    video_frame_model_2x: str = _env("UPSCALE_VIDEO_FRAME_MODEL_2X", "RealESRGAN_x2plus.pth")
    video_frame_model_4x: str = _env("UPSCALE_VIDEO_FRAME_MODEL", "RealESRGAN_x4plus.pth")
    # 视频默认档位：fast（逐帧，秒级/帧）或 quality（FlashVSR，分钟级/帧）。
    video_default_mode: str = _env("UPSCALE_VIDEO_DEFAULT_MODE", "fast")
    # RTX 为显式选择：需要 NVIDIA VFX 节点；未安装时应显示错误而不是偷偷切换。
    fast_backend: str = _env("UPSCALE_FAST_BACKEND", "realesrgan")
    device: str = _env("UPSCALE_DEVICE", "cuda:0")
    dtype: str = _env("UPSCALE_DTYPE", "fp16")
    request_timeout: int = _env_int("UPSCALE_REQUEST_TIMEOUT", 60)
    job_timeout: int = _env_int("UPSCALE_JOB_TIMEOUT", 7200)
    # 逐帧超分要把整批帧一次性落到 CPU（float32 RGB），超过这个预算就分段跑。
    # 241 帧 640×640 的 4× 产物要 18.95 GB 连续内存，32G 机器直接 OOM。
    cpu_budget_mb: int = _env_int("UPSCALE_CPU_BUDGET_MB", 2048)
    work_dir: str = _env("UPSCALE_WORK_DIR", "")

    def __post_init__(self) -> None:
        if self.fast_backend not in {"realesrgan", "rtx"}:
            raise ValueError("UPSCALE_FAST_BACKEND must be realesrgan or rtx")

    @property
    def api_prefix(self) -> str:
        """所有端点共用的前缀。"""
        return "/v1"

    @property
    def cpu_budget_bytes(self) -> int:
        """分段预算（字节）。"""
        return max(0, self.cpu_budget_mb) * 1024 * 1024

    def resolve_image_model(self, requested: str) -> str:
        """把请求里的模型标识映射成 ComfyUI 的权重文件名。

        画布传的是稳定 id（`realesrgan-anime`），不是文件名，这样换权重不用改前端。
        未识别的值一律退回默认模型，避免把任意文件名透传给 ComfyUI。
        """
        key = requested.strip()
        if not key:
            return self.image_model
        return _IMAGE_MODELS.get(key.lower(), self.image_model)

    def resolve_frame_model(self, scale: int) -> tuple[str, bool]:
        """视频逐帧档用哪个权重、要不要在出图后缩小。

        2× 有原生 2 倍权重就直接用；没配（留空）才退回 4× + 缩小。
        """
        if scale == 2:
            return self.video_frame_model_2x or self.video_frame_model_4x, not self.video_frame_model_2x
        return self.video_frame_model_4x, False


# 写实角色用通用照片模型，线稿/立绘用 anime 模型；两者都是 4×。
_IMAGE_MODELS: dict[str, str] = {
    "realesrgan-anime": "RealESRGAN_x4plus_anime_6B.pth",
    "realesrgan": "RealESRGAN_x4plus.pth",
    "realesrgan-x4plus": "RealESRGAN_x4plus.pth",
    "RealESRGAN_x4plus_anime_6B.pth".lower(): "RealESRGAN_x4plus_anime_6B.pth",
    "RealESRGAN_x4plus.pth".lower(): "RealESRGAN_x4plus.pth",
}


settings = Settings()
