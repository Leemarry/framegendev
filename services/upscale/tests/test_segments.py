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
    restore_audio,
    split_video,
    video_suffix,
)
from app.jobs import align_video_frames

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


def test_plan_chunk_frames_uses_one_frame_when_budget_is_too_small() -> None:
    """单帧超预算时也不应把多帧一次交给 ComfyUI。"""
    assert plan_chunk_frames(frames=100, width=4096, height=4096, factor=4, budget_bytes=1024) == 1
    assert plan_chunk_frames(frames=1, width=4096, height=4096, factor=4, budget_bytes=1024) == 0


requires_ffmpeg = pytest.mark.skipif(
    shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None,
    reason="ffmpeg/ffprobe 不在 PATH",
)


@requires_ffmpeg
def test_split_concat_restore_audio_preserves_source_sound(tmp_path: Path) -> None:
    """分段不重复音轨，最终合并全部源音轨，画面帧数不变。"""
    src = tmp_path / "with-audio.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x64:rate=10:duration=1",
         "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-f", "lavfi", "-i", "sine=frequency=880:duration=1",
         "-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-shortest", str(src)], check=True,
    )
    parts = split_video(src, tmp_path / "parts", 3)
    dst = tmp_path / "joined.mp4"
    concat_videos(parts, dst)
    restore_audio(dst, src)
    streams = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(dst)],
        capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    assert streams.count("audio") == 2
    assert _count_frames(dst) == _count_frames(src) == 10
    def audio_payload(path: Path, index: int) -> bytes:
        return subprocess.run(
            ["ffmpeg", "-v", "error", "-i", str(path), "-map", f"0:a:{index}",
             "-c:a", "copy", "-f", "adts", "-"], capture_output=True, check=True,
        ).stdout

    for index in (0, 1):
        assert audio_payload(dst, index) == audio_payload(src, index)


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
    restore_audio(out, src)
    assert _count_frames(out) == 10


@requires_ffmpeg
@pytest.mark.parametrize("target_frames", [8, 12])
def test_align_video_frames_preserves_exact_count(tmp_path: Path, target_frames: int) -> None:
    src = tmp_path / "align.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x64:rate=10:duration=1",
         "-pix_fmt", "yuv420p", str(src)], check=True,
    )
    assert align_video_frames(src, target_frames)
    assert _count_frames(src) == target_frames
    assert not align_video_frames(src, target_frames)


def test_alignment_failure_keeps_original_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from app import jobs

    path = tmp_path / "clip.mp4"
    path.write_bytes(b"original")
    monkeypatch.setattr(jobs, "probe_media", lambda _path: (64, 64, 24, 10))
    monkeypatch.setattr(jobs.shutil, "which", lambda _name: "ffmpeg")
    monkeypatch.setattr(
        jobs.subprocess, "run", lambda *_args, **_kwargs: subprocess.CompletedProcess([], 1, "", "encoding failed")
    )
    with pytest.raises(RuntimeError, match="视频帧数对齐失败"):
        align_video_frames(path, 12)
    assert path.read_bytes() == b"original"


@requires_ffmpeg
def test_incompatible_audio_reports_failure_without_replacing_video(tmp_path: Path) -> None:
    video = tmp_path / "video.mp4"
    source = tmp_path / "wavpack.mkv"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x64:rate=10:duration=1",
         "-pix_fmt", "yuv420p", str(video)], check=True,
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
         "-c:a", "wavpack", str(source)], check=True,
    )
    original = video.read_bytes()
    with pytest.raises(RuntimeError, match="ffmpeg audio restore failed"):
        restore_audio(video, source)
    assert video.read_bytes() == original
