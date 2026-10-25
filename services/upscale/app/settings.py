"""超分微服务的运行配置。

所有可调项都从环境变量读取，默认值面向 8G 显存的 4060 Laptop：
视频走 FlashVSR tiny-long + 分块，图片走 Real-ESRGAN Anime。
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
    image_model: str = _env("UPSCALE_IMAGE_MODEL", "RealESRGAN_x4plus_anime_6B.pth")
    device: str = _env("UPSCALE_DEVICE", "cuda:0")
    dtype: str = _env("UPSCALE_DTYPE", "fp16")
    request_timeout: int = _env_int("UPSCALE_REQUEST_TIMEOUT", 60)
    job_timeout: int = _env_int("UPSCALE_JOB_TIMEOUT", 1800)
    work_dir: str = _env("UPSCALE_WORK_DIR", "")

    @property
    def api_prefix(self) -> str:
        """所有端点共用的前缀。"""
        return "/v1"


settings = Settings()
