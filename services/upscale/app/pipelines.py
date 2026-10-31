"""把超分参数翻译成 ComfyUI 的工作流图。

两张图都已在真机上验证过节点连线（不依赖模型权重即可跑通 IO 部分）：
视频 LoadVideo → GetVideoComponents → FlashVSRNode → CreateVideo → SaveVideo
图片 LoadImage → UpscaleModelLoader → ImageUpscaleWithModel →（可选缩放到目标倍数）→ SaveImage
"""

from __future__ import annotations

from typing import Any

Graph = dict[str, Any]


def video_graph(
    *,
    uploaded: str,
    scale: int,
    model: str,
    mode: str,
    vae: str,
    attention: str,
    chunk_size: int,
    keep_models_on_cpu: bool = False,
    prefix: str = "upscale/video",
) -> Graph:
    """视频超分图（高质量档）：输入是 ComfyUI input 目录里的文件名。

    `keep_models_on_cpu` 会被节点当成 `force_offload` 传下去：True 表示每个分块
    结束都把 DiT 搬回 CPU，下一块再搬回来。实测（8 帧 720P→1440P，单块）
    True 51.8 秒/帧、False 44.7 秒/帧，所以默认关掉；8G 显存下仍有余量，
    真 OOM 时节点自己会把 tiled_vae / tiled_dit 打开兜底。
    """
    return {
        "1": {"class_type": "LoadVideo", "inputs": {"file": uploaded}},
        "2": {"class_type": "GetVideoComponents", "inputs": {"video": ["1", 0]}},
        "3": {
            "class_type": "FlashVSRNode",
            "inputs": {
                "frames": ["2", 0],
                "model": model,
                "mode": mode,
                "vae_model": vae,
                "scale": scale,
                "tiled_vae": True,
                "tiled_dit": True,
                "unload_dit": False,
                "seed": 0,
                "frame_chunk_size": chunk_size,
                "attention_mode": attention,
                "enable_debug": False,
                "keep_models_on_cpu": keep_models_on_cpu,
                "resize_factor": 1.0,
            },
        },
        "4": {
            "class_type": "CreateVideo",
            "inputs": {"images": ["3", 0], "fps": ["2", 2], "audio": ["2", 1]},
        },
        "5": {
            "class_type": "SaveVideo",
            "inputs": {
                "video": ["4", 0],
                "filename_prefix": prefix,
                "format": "mp4",
                "codec": "h264",
            },
        },
    }


def image_graph(
    *,
    uploaded: str,
    model_name: str,
    scale: int,
    prefix: str = "upscale/image",
) -> Graph:
    """图片超分图；Real-ESRGAN 固定 4 倍，2 倍需求在出图后做一次等比缩小。"""
    graph: Graph = {
        "1": {"class_type": "LoadImage", "inputs": {"image": uploaded}},
        "2": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": model_name}},
        "3": {
            "class_type": "ImageUpscaleWithModel",
            "inputs": {"upscale_model": ["2", 0], "image": ["1", 0]},
        },
    }
    if scale == 4:
        graph["5"] = {
            "class_type": "SaveImage",
            "inputs": {"images": ["3", 0], "filename_prefix": prefix},
        }
        return graph
    graph["4"] = {
        "class_type": "ImageScaleBy",
        "inputs": {"image": ["3", 0], "upscale_method": "lanczos", "scale_by": 0.5},
    }
    graph["5"] = {
        "class_type": "SaveImage",
        "inputs": {"images": ["4", 0], "filename_prefix": prefix},
    }
    return graph


def video_frame_graph(
    *,
    uploaded: str,
    model_name: str,
    downscale: bool = False,
    prefix: str = "upscale/video-frame",
) -> Graph:
    """逐帧放大：快，但没有时序建模。

    模型倍数由 `model_name` 决定：装了 `RealESRGAN_x2plus.pth` 时 2× 直接出图；
    只有 4× 权重时用 `downscale=True` 让它出 4× 再缩一半——那条路白算 4 倍像素，
    实测 2× 9.1 秒/帧、4× 8.7 秒/帧，几乎同价，就是因为这个。
    """
    graph: Graph = {
        "1": {"class_type": "LoadVideo", "inputs": {"file": uploaded}},
        "2": {"class_type": "GetVideoComponents", "inputs": {"video": ["1", 0]}},
        "3": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": model_name}},
        "4": {
            "class_type": "ImageUpscaleWithModel",
            "inputs": {"upscale_model": ["3", 0], "image": ["2", 0]},
        },
    }
    tail = "4"
    if downscale:
        # 4× 权重出 4×，再等比缩到 2×；lanczos 比 area 更锐利。
        graph["5"] = {
            "class_type": "ImageScaleBy",
            "inputs": {"image": ["4", 0], "upscale_method": "lanczos", "scale_by": 0.5},
        }
        tail = "5"
    graph["6"] = {
        "class_type": "CreateVideo",
        "inputs": {"images": [tail, 0], "fps": ["2", 2], "audio": ["2", 1]},
    }
    graph["7"] = {
        "class_type": "SaveVideo",
        "inputs": {
            "video": ["6", 0],
            "filename_prefix": prefix,
            "format": "mp4",
            "codec": "h264",
        },
    }
    return graph


def rtx_graph(
    *, uploaded: str, scale: int, kind: str, normalize: bool = True, prefix: str = "upscale/rtx"
) -> Graph:
    """使用 NVIDIA VFX 节点放大图片或视频，视频沿用原帧率与音轨。"""
    if kind not in {"image", "video"}:
        raise ValueError("RTX graph requires image or video")
    graph: Graph = {}
    if kind == "video":
        graph["1"] = {"class_type": "LoadVideo", "inputs": {"file": uploaded}}
        graph["2"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["1", 0]}}
        source = ["2", 0]
    else:
        graph["1"] = {"class_type": "LoadImage", "inputs": {"image": uploaded}}
        source = ["1", 0]
    graph["3"] = {
        "class_type": "RTXVideoSuperResolution",
        "inputs": {
            "images": source, "resize_type": "scale by multiplier", "resize_type.scale": scale,
            "quality": "HIGH", "strength": 1.0, "image_encoding": "8-bit RGB",
        },
    }
    tail = ["3", 0]
    if normalize:
        # NVIDIA 节点将尺寸舍入到 8 的倍数；只在需要时恢复精确倍数。
        graph["6"] = {"class_type": "GetImageSize", "inputs": {"image": source}}
        graph["7"] = {
            "class_type": "ComfyMathExpression", "inputs": {"expression": f"a * {scale}", "values.a": ["6", 0]},
        }
        graph["8"] = {
            "class_type": "ComfyMathExpression", "inputs": {"expression": f"a * {scale}", "values.a": ["6", 1]},
        }
        graph["9"] = {
            "class_type": "ImageScale",
            "inputs": {"image": tail, "upscale_method": "lanczos", "width": ["7", 1], "height": ["8", 1], "crop": "disabled"},
        }
        tail = ["9", 0]
    if kind == "video":
        graph["4"] = {
            "class_type": "CreateVideo", "inputs": {"images": tail, "fps": ["2", 2], "audio": ["2", 1]},
        }
        graph["5"] = {
            "class_type": "SaveVideo",
            "inputs": {"video": ["4", 0], "filename_prefix": prefix, "format": "mp4", "codec": "h264"},
        }
    else:
        graph["5"] = {"class_type": "SaveImage", "inputs": {"images": tail, "filename_prefix": prefix}}
    return graph


def output_node_id(graph: Graph) -> str:
    """保存节点是图里唯一带 images 输出的节点，用它取产物。"""
    for node_id, node in graph.items():
        if node["class_type"] in {"SaveVideo", "SaveImage"}:
            return node_id
    raise ValueError("graph has no save node")
