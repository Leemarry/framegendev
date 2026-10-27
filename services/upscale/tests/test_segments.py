"""分段策略：内存预算 → 每段帧数，以及 ffmpeg 切分/拼接。"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from app.segments import (
    concat_videos,
    frame_bytes,
    plan_chunk_frames,
    split_video,
    video_suffix,
)

BUDGET_2G = 2 * 1024 * 1024 * 1024


def test_video_suffix_ignores_dots_in_the_name() -> None:
    """「段01 10.5s｜餐桌」的后缀会被 Path 认成 `.5s｜餐桌`，必须兜回 mp4。"""
    assert video_suffix("段01 10.5s｜餐桌·房本拍上桌") == ".mp4"
    assert video_suffix("clip.MP4") == ".mp4"
    assert video_suffix("a.mov") == ".mov"


def test_frame_bytes_matches_the_failed_job() -> None:
    """640×640 的 4× 单帧 78,643,200 字节；241 帧正是那次 18.95 GB 的 OOM。"""
    assert frame_bytes(640, 640, 4) == 78_643_200
    assert frame_bytes(640, 640, 4) * 241 == 18_953_011_200


def test_plan_chunk_frames_splits_the_failed_job() -> None:
    chunk = plan_chunk_frames(
        frames=241, width=640, height=640, factor=4, budget_bytes=BUDGET_2G
    )
    assert chunk == 27


def test_plan_chunk_frames_keeps_short_clips_whole() -> None:
    """8 帧 720P 的 2× 只有 8 × 44 MB，远低于预算，不该被切。"""
    assert (
        plan_chunk_frames(frames=8, width=1280, height=720, factor=2, budget_bytes=BUDGET_2G)
        == 0
    )


def test_plan_chunk_frames_bails_out_when_inputs_unknown() -> None:
    """探不到帧数/分辨率时宁可走原路径，也不要在信息不全时乱切。"""
    assert plan_chunk_frames(frames=0, width=1280, height=720, factor=2, budget_bytes=BUDGET_2G) == 0
    assert plan_chunk_frames(frames=100, width=0, height=0, factor=2, budget_bytes=BUDGET_2G) == 0
    assert plan_chunk_frames(frames=100, width=1280, height=720, factor=2, budget_bytes=0) == 0


def test_plan_chunk_frames_gives_up_when_one_frame_exceeds_budget() -> None:
    """单帧就超预算，切了也没用，交给 ComfyUI 自己报错。"""
    assert plan_chunk_frames(frames=100, width=4096, height=4096, factor=4, budget_bytes=1024) == 0


requires_ffmpeg = pytest.mark.skipif(
    shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None,
    reason="ffmpeg/ffprobe 不在 PATH",
)


def _count_frames(path: Path) -> int:
    out = subprocess.run(
        [
            shutil.which("ffprobe") or "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-count_frames", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0",
            str(path),
        ],
        capture_output=True, text=True, check=True,
    )
    return int(out.stdout.strip().splitlines()[0])


@requires_ffmpeg
def test_split_and_concat_preserve_every_frame(tmp_path: Path) -> None:
    """10 帧按 3 帧切 → 4 段（3+3+3+1），拼回来还是 10 帧。"""
    src = tmp_path / "in.mp4"
    subprocess.run(
        [
            shutil.which("ffmpeg") or "ffmpeg", "-y", "-v", "error",
            "-f", "lavfi", "-i", "testsrc=size=64x64:rate=10:duration=1",
            "-pix_fmt", "yuv420p", str(src),
        ],
        check=True,
    )
    assert _count_frames(src) == 10

    parts = split_video(src, tmp_path / "parts", 3)
    assert len(parts) == 4

    out = tmp_path / "out.mp4"
    concat_videos(parts, out)
    assert _count_frames(out) == 10
