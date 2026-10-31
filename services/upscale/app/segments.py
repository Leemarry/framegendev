"""视频分段：把长片切成「一次能塞进内存」的小段。

ComfyUI 的 `ImageUpscaleWithModel` 会把整批帧一次性搬到 CPU（float32 RGB），
241 帧 640×640 的 4× 产物要 18.95 GB 连续内存，32G 机器直接 OOM。
这里按内存预算算出每段帧数，用 ffmpeg 切段、超分完再拼回去。
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

# 单帧张量字节数：高 × 宽 × 3 通道 × 4 字节（float32）。
_BYTES_PER_CHANNEL = 4
_CHANNELS = 3

# 认得出的视频容器；其余一律按 mp4 处理。
_VIDEO_SUFFIXES = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}


def video_suffix(name: str) -> str:
    """从文件名里挑一个可信的视频扩展名，挑不到就按 .mp4 处理。

    不能直接用 `Path(name).suffix`：像「段01 10.5s｜餐桌」这种名字，
    后缀会被识别成 `.5s｜餐桌`，ffmpeg 认不出容器格式直接失败。
    """
    suffix = Path(name).suffix.lower()
    return suffix if suffix in _VIDEO_SUFFIXES else ".mp4"


def frame_bytes(width: int, height: int, factor: int) -> int:
    """一张输出帧在 CPU 上占多少字节。"""
    return width * factor * height * factor * _CHANNELS * _BYTES_PER_CHANNEL


def plan_chunk_frames(
    *, frames: int, width: int, height: int, factor: int, budget_bytes: int
) -> int:
    """返回每段帧数；0 表示不用切，整段一次跑得下。

    算不出来（探不到分辨率/帧数）时也返回 0——宁可走原路径失败，
    也不要在信息不全时乱切。
    """
    if frames <= 0 or width <= 0 or height <= 0 or budget_bytes <= 0:
        return 0
    per_frame = frame_bytes(width, height, factor)
    if per_frame >= budget_bytes:
        # 单帧超预算时仍应把多帧切成单帧，避免一次分配整段。
        return 1 if frames > 1 else 0
    per_chunk = budget_bytes // per_frame
    if per_chunk >= frames:
        return 0
    return max(1, per_chunk)


def split_video(src: Path, out_dir: Path, chunk_frames: int) -> list[Path]:
    """按帧数把视频切成等长片段（帧精确，重编码以保证每段帧数可控）。

    中间片段只含画面，拼接后从原文件恢复音轨，避免音频在每段重复。
    """
    binary = shutil.which("ffmpeg")
    if binary is None:
        raise RuntimeError("ffmpeg not found in PATH")
    out_dir.mkdir(parents=True, exist_ok=True)
    parts: list[Path] = []
    index = 0
    start = 0
    while True:
        part = out_dir / f"part{index:03d}.mp4"
        selector = (
            f"select='between(n\\,{start}\\,{start + chunk_frames - 1})',"
            "setpts=N/FRAME_RATE/TB"
        )
        result = subprocess.run(
            [
                binary, "-y", "-v", "error", "-i", str(src),
                "-vf", selector, "-vsync", "0",
                "-an", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p",
                "-f", "mp4",
                str(part),
            ],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=3600,
        )
        if result.returncode != 0:
            raise RuntimeError(f"ffmpeg split failed: {result.stderr.strip()[:300]}")
        # 到片尾时 select 会产出 0 帧，别把它当成一段
        if not part.exists() or _count_frames(part) == 0:
            part.unlink(missing_ok=True)
            break
        parts.append(part)
        index += 1
        start += chunk_frames
    if not parts:
        raise RuntimeError("ffmpeg produced no segment")
    return parts


def _count_frames(path: Path) -> int:
    """数一段视频有多少帧；ffprobe 不可用时按「有帧」处理。"""
    binary = shutil.which("ffprobe")
    if binary is None:
        return 1 if path.stat().st_size > 0 else 0
    result = subprocess.run(
        [
            binary, "-v", "error", "-select_streams", "v:0",
            "-count_frames", "-show_entries", "stream=nb_read_frames",
            "-of", "csv=p=0", str(path),
        ],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=600,
    )
    raw = result.stdout.strip().splitlines()
    try:
        return int(raw[0]) if raw else 0
    except ValueError:
        return 0


def concat_videos(parts: list[Path], dst: Path) -> None:
    """把分段产物无损拼回整片（各段编码参数一致，可以直接 copy）。"""
    binary = shutil.which("ffmpeg")
    if binary is None:
        raise RuntimeError("ffmpeg not found in PATH")
    listing = dst.with_name(f"{dst.stem}.concat.txt")
    listing.write_text(
        "\n".join(f"file '{part.as_posix()}'" for part in parts), encoding="utf-8"
    )
    try:
        result = subprocess.run(
            [
                binary, "-y", "-v", "error", "-f", "concat", "-safe", "0",
                "-i", str(listing), "-c", "copy", "-f", "mp4", str(dst),
            ],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=3600,
        )
        if result.returncode != 0 or not dst.exists():
            raise RuntimeError(f"ffmpeg concat failed: {result.stderr.strip()[:300]}")
    finally:
        listing.unlink(missing_ok=True)


def restore_audio(video: Path, source: Path) -> None:
    """将全部源音轨无损封装到视频；格式不兼容时显式失败。"""
    binary = shutil.which("ffmpeg")
    if binary is None:
        raise RuntimeError("ffmpeg not found in PATH")
    target = video.with_name(f"{video.stem}.with-audio.mp4")
    try:
        result = subprocess.run(
            [binary, "-y", "-v", "error", "-i", str(video), "-i", str(source),
             "-map", "0:v:0", "-map", "1:a?", "-c:v", "copy", "-c:a", "copy", str(target)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=3600,
        )
        if result.returncode != 0 or not target.exists():
            raise RuntimeError(f"ffmpeg audio restore failed: {result.stderr.strip()[:300]}")
        target.replace(video)
    finally:
        target.unlink(missing_ok=True)
