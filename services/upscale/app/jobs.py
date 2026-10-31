"""任务队列：同一时刻只跑一个超分任务，串行使用 ComfyUI 与显存。

任务状态只在内存里，进程重启即丢失；持久化由调用方（Go 后端）负责，
这里只保证一次请求内的状态自洽和结果可重复下载。
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import tempfile
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .comfy import ComfyClient, ComfyError
from .pipelines import image_graph, output_node_id, rtx_graph, video_frame_graph, video_graph
from .schemas import JobError, JobView
from .segments import concat_videos, frame_bytes, plan_chunk_frames, restore_audio, split_video, video_suffix
from .settings import Settings


@dataclass
class JobRecord:
    """一次任务的全部运行时状态。"""

    job_id: str
    kind: str
    scale: int
    source_name: str
    source: bytes
    dtype: str
    model: str = ""
    # 视频档位：fast = 逐帧 Real-ESRGAN，quality = FlashVSR 时序超分。
    mode: str = ""
    status: str = "queued"
    progress: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 0.0
    frames: int = 0
    source_frames: int = 0
    source_width: int = 0
    source_height: int = 0
    cost_ms: int = 0
    peak_vram_mb: int = 0
    error: JobError | None = None
    result_path: Path | None = None
    content_type: str = "application/octet-stream"
    cancel_requested: bool = False
    started_at: float = 0.0
    finished_at: float = 0.0

    def view(self) -> JobView:
        """转成对外响应体。"""
        return JobView(
            job_id=self.job_id,
            status=self.status,  # type: ignore[arg-type]
            progress=self.progress,
            width=self.width,
            height=self.height,
            fps=self.fps,
            frames=self.frames,
            cost_ms=self.cost_ms,
            peak_vram_mb=self.peak_vram_mb,
            error=self.error,
        )


class InvalidJobError(ValueError):
    """请求参数不合法。"""


class JobNotFoundError(KeyError):
    """任务不存在。"""


class JobFinishedError(RuntimeError):
    """任务已结束，不能再取消。"""


class JobCanceledError(RuntimeError):
    """任务已按请求取消。"""


@dataclass
class JobManager:
    """串行执行超分任务，并在执行期间采样显存峰值。"""

    settings: Settings
    client: ComfyClient
    work_dir: Path
    _jobs: dict[str, JobRecord] = field(default_factory=dict)
    _queue: asyncio.Queue[str] = field(default_factory=asyncio.Queue)
    _worker: asyncio.Task[None] | None = None

    async def start_worker(self) -> None:
        """随应用启动后台消费者。"""
        self.work_dir.mkdir(parents=True, exist_ok=True)
        if self._worker is None:
            self._worker = asyncio.create_task(self._consume())

    async def stop_worker(self) -> None:
        """应用关闭时停掉消费者。"""
        if self._worker is not None:
            self._worker.cancel()
            self._worker = None

    @property
    def queue_depth(self) -> int:
        """排队中的任务数。"""
        return sum(1 for job in self._jobs.values() if job.status == "queued")

    def get(self, job_id: str) -> JobRecord:
        """按 id 取任务。"""
        job = self._jobs.get(job_id)
        if job is None:
            raise JobNotFoundError(job_id)
        return job

    async def submit(
        self,
        *,
        kind: str,
        scale: int,
        source_name: str,
        source: bytes,
        dtype: str,
        model: str = "",
        mode: str = "",
    ) -> JobRecord:
        """登记任务并排进队列。"""
        if kind not in {"video", "image"}:
            raise InvalidJobError("kind must be video or image")
        if scale not in {2, 4}:
            raise InvalidJobError("scale must be 2 or 4")
        if mode and mode not in {"fast", "quality"}:
            raise InvalidJobError("mode must be fast or quality")
        if not source:
            raise InvalidJobError("uploaded file is empty")
        job = JobRecord(
            job_id=uuid.uuid4().hex,
            kind=kind,
            scale=scale,
            source_name=source_name,
            source=source,
            dtype=dtype,
            model=model,
            mode=mode,
        )
        self._jobs[job.job_id] = job
        await self._queue.put(job.job_id)
        return job

    async def cancel(self, job_id: str) -> None:
        """取消任务；已结束的任务返回 409 语义。"""
        job = self.get(job_id)
        if job.status in {"succeeded", "failed", "canceled"}:
            raise JobFinishedError(job_id)
        job.cancel_requested = True
        if job.status == "queued":
            job.status = "canceled"
            job.finished_at = time.time()
            return
        # 由 _wait 在取得 prompt_id 后执行定向取消；不能中断别人的 ComfyUI 任务。

    async def _consume(self) -> None:
        while True:
            job_id = await self._queue.get()
            job = self._jobs.get(job_id)
            if job is None or job.status == "canceled":
                continue
            await self._run(job)

    async def _run(self, job: JobRecord) -> None:
        job.status = "running"
        job.started_at = time.time()
        job.progress = 0.1
        sampler = asyncio.create_task(self._sample_vram(job))
        try:
            chunk_frames = 0
            if job.kind in {"video", "image"}:
                width, height, _, frames = probe_media_bytes(job.source, job.source_name)
                job.source_width, job.source_height = width, height
                if job.kind == "video":
                    if self._video_mode(job) == "fast" and self.settings.fast_backend == "rtx" and (
                        width <= 0 or height <= 0 or frames <= 0
                    ):
                        raise InvalidJobError("无法读取视频尺寸或帧数，不能安全规划 RTX 超分分段")
                    job.source_frames = frames
                    chunk_frames = self._chunk_frames(job, width, height, frames)
            if chunk_frames:
                await self._run_segmented(job, chunk_frames)
            else:
                await self._run_single(job)
            job.status = "succeeded"
            job.progress = 1.0
        except JobCanceledError:
            job.status = "canceled"
        except ComfyError as error:
            job.status = "failed"
            job.error = JobError(code="comfy_error", message=str(error))
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - 任何失败都要落成任务状态
            job.status = "failed"
            job.error = JobError(code="internal_error", message=str(error))
        finally:
            sampler.cancel()
            job.finished_at = time.time()
            job.cost_ms = int((job.finished_at - job.started_at) * 1000)
            job.source = b""

    def _chunk_frames(self, job: JobRecord, width: int, height: int, frames: int) -> int:
        """超过 CPU 预算就返回每段帧数；质量档不切（每段要重付 6 分钟初始化）。"""
        if self._video_mode(job) != "fast":
            return 0
        budget = self.settings.cpu_budget_bytes
        if self.settings.fast_backend == "rtx" and self._rtx_needs_resize(job):
            # Lanczos 缩放会同时持有输入与输出张量，并产生中间图像。
            budget //= 3
        if self.settings.fast_backend == "rtx" and width > 0 and height > 0 and (
            budget <= 0 or frame_bytes(width, height, job.scale) > budget
        ):
            raise InvalidJobError("单帧超分所需内存超过预算，请降低倍数或输入分辨率")
        return plan_chunk_frames(
            frames=frames,
            width=width,
            height=height,
            factor=job.scale,
            budget_bytes=budget,
        )

    async def _run_single(self, job: JobRecord) -> None:
        """一次提交跑完整片。"""
        uploaded = await self.client.upload(
            job.source_name, job.source, "application/octet-stream"
        )
        job.progress = 0.2
        graph = self._graph(job, uploaded)
        prompt_id = await self.client.submit(graph, job.job_id)
        entry = await self._wait(job, prompt_id)
        job.progress = 0.9
        await self._collect(job, graph, entry)

    async def _run_segmented(self, job: JobRecord, chunk_frames: int) -> None:
        """切成小段逐段超分，再拼回整片。

        ComfyUI 的 ImageUpscaleWithModel 会把整批帧一次性搬到 CPU float32，
        长片会直接把内存打爆（241 帧 640×640 的 4× = 18.95 GB），所以按预算分段。
        """
        suffix = video_suffix(job.source_name)
        source = self.work_dir / f"{job.job_id}.src{suffix}"
        source.write_bytes(job.source)
        parts_dir = self.work_dir / f"{job.job_id}-parts"
        outputs: list[Path] = []
        try:
            parts = await asyncio.to_thread(split_video, source, parts_dir, chunk_frames)
            total = len(parts)
            for index, part in enumerate(parts):
                uploaded = await self.client.upload(
                    part.name, part.read_bytes(), "application/octet-stream"
                )
                graph = self._graph(job, uploaded)
                prompt_id = await self.client.submit(graph, job.job_id)
                job.progress = 0.2 + 0.7 * index / total
                entry = await self._wait(
                    job, prompt_id, ceiling=0.2 + 0.7 * (index + 1) / total
                )
                target = self.work_dir / f"{job.job_id}-out{index:03d}.mp4"
                await self._download(graph, entry, target)
                outputs.append(target)
                job.progress = 0.2 + 0.7 * (index + 1) / total
            final = self.work_dir / f"{job.job_id}.mp4"
            await asyncio.to_thread(concat_videos, outputs, final)
            if job.source_frames > 0:
                await asyncio.to_thread(align_video_frames, final, job.source_frames)
            await asyncio.to_thread(restore_audio, final, source)
            job.result_path = final
            job.content_type = "video/mp4"
            job.width, job.height, job.fps, job.frames = probe_media(final)
        finally:
            source.unlink(missing_ok=True)
            for path in outputs:
                path.unlink(missing_ok=True)
            shutil.rmtree(parts_dir, ignore_errors=True)

    def _graph(self, job: JobRecord, uploaded: str) -> dict[str, Any]:
        if job.kind == "video":
            if self._video_mode(job) == "fast":
                if self.settings.fast_backend == "rtx":
                    return rtx_graph(uploaded=uploaded, scale=job.scale, kind="video", normalize=self._rtx_needs_resize(job))
                model_name, downscale = self.settings.resolve_frame_model(job.scale)
                return video_frame_graph(
                    uploaded=uploaded,
                    model_name=model_name,
                    downscale=downscale,
                )
            return video_graph(
                uploaded=uploaded,
                scale=job.scale,
                model=self.settings.video_model,
                mode=self.settings.video_mode,
                vae=self.settings.video_vae,
                attention=self.settings.video_attention,
                chunk_size=self.settings.video_chunk_size,
            )
        # Go 后端为画布默认图片请求填入稳定 ID「realesrgan」。
        if self.settings.fast_backend == "rtx" and job.model.strip().lower() in {"", "realesrgan"}:
            return rtx_graph(uploaded=uploaded, scale=job.scale, kind="image", normalize=self._rtx_needs_resize(job))
        return image_graph(
            uploaded=uploaded,
            model_name=self.settings.resolve_image_model(job.model),
            scale=job.scale,
        )

    def _video_mode(self, job: JobRecord) -> str:
        """视频档位：请求没指定就用服务端默认，非法值在 submit 里已被拒。"""
        return job.mode or self.settings.video_default_mode

    @staticmethod
    def _rtx_needs_resize(job: JobRecord) -> bool:
        """未知尺寸或目标尺寸不是 8 的倍数时需要修正。"""
        return not job.source_width or not job.source_height or any(
            value * job.scale % 8 for value in (job.source_width, job.source_height)
        )

    async def _wait(
        self, job: JobRecord, prompt_id: str, *, ceiling: float = 0.85
    ) -> dict[str, Any]:
        """等 ComfyUI 出结果；分段跑时用 ceiling 把进度限制在本段窗口内。"""
        deadline = time.time() + self.settings.job_timeout
        while time.time() < deadline:
            if job.cancel_requested:
                await self.client.cancel_prompt(prompt_id)
                raise JobCanceledError("job canceled")
            entry = await self.client.history(prompt_id)
            if entry is not None:
                status = entry.get("status", {})
                if status.get("status_str") == "error":
                    raise ComfyError(_error_message(status))
                return entry
            job.progress = min(ceiling, job.progress + 0.01)
            await asyncio.sleep(1)
        # 超时必须让 ComfyUI 停手，否则服务已经放弃、GPU 还在空烧几十分钟。
        await self.client.cancel_prompt(prompt_id)
        raise ComfyError(f"job timed out after {self.settings.job_timeout}s")

    async def _download(
        self, graph: dict[str, Any], entry: dict[str, Any], target: Path
    ) -> str:
        """把 ComfyUI 的产物拉回本地，返回 content-type。"""
        first = _first_output(graph, entry)
        content, content_type = await self.client.fetch(
            first["filename"], first.get("subfolder", ""), first.get("type", "output")
        )
        target.write_bytes(content)
        return content_type

    async def _collect(self, job: JobRecord, graph: dict[str, Any], entry: dict[str, Any]) -> None:
        first = _first_output(graph, entry)
        suffix = Path(first["filename"]).suffix or (".mp4" if job.kind == "video" else ".png")
        target = self.work_dir / f"{job.job_id}{suffix}"
        job.content_type = await self._download(graph, entry, target)
        if job.kind == "video":
            if job.source_frames > 0:
                await asyncio.to_thread(align_video_frames, target, job.source_frames)
            source = self.work_dir / f"{job.job_id}.audio-source{video_suffix(job.source_name)}"
            try:
                source.write_bytes(job.source)
                await asyncio.to_thread(restore_audio, target, source)
            finally:
                source.unlink(missing_ok=True)
        job.result_path = target
        job.width, job.height, job.fps, job.frames = probe_media(target)

    async def _sample_vram(self, job: JobRecord) -> None:
        while True:
            try:
                stats = await self.client.system_stats()
                device = (stats.get("devices") or [{}])[0]
                used = int(device.get("vram_total", 0)) - int(device.get("vram_free", 0))
                job.peak_vram_mb = max(job.peak_vram_mb, used // (1024 * 1024))
            except Exception:  # noqa: BLE001 - 采样失败不能影响主流程
                pass
            await asyncio.sleep(0.5)


def probe_media(path: Path) -> tuple[int, int, float, int]:
    """用 ffprobe 读产物尺寸、帧率和帧数；没有 ffprobe 时返回全零。"""
    binary = shutil.which("ffprobe")
    if binary is None:
        return 0, 0, 0.0, 0
    result = subprocess.run(
        [
            binary, "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height,r_frame_rate,nb_frames",
            "-show_entries", "format=duration",
            "-of", "json",
            str(path),
        ],
        capture_output=True,
        text=True,
        timeout=30,
    )
    if result.returncode != 0:
        return 0, 0, 0.0, 0
    try:
        payload = json.loads(result.stdout)
        stream = (payload.get("streams") or [{}])[0]
        width = int(stream.get("width") or 0)
        height = int(stream.get("height") or 0)
        fps = _parse_rate(stream.get("r_frame_rate") or "0/0")
        frames = int(stream.get("nb_frames") or 0)
        if frames == 0:
            duration = float((payload.get("format") or {}).get("duration") or 0)
            frames = int(round(duration * fps)) if fps else 0
        return width, height, round(fps, 3), frames
    except (ValueError, KeyError, json.JSONDecodeError):
        return 0, 0, 0.0, 0


def probe_media_bytes(data: bytes, name: str) -> tuple[int, int, float, int]:
    """把上传的源素材临时落盘再探测，探完即删。

    返回 (宽, 高, 帧率, 帧数)；探测失败全为 0，调用方按「不知道」处理。
    """
    suffix = video_suffix(name)
    handle, raw = tempfile.mkstemp(suffix=suffix)
    os.close(handle)
    path = Path(raw)
    try:
        path.write_bytes(data)
        return probe_media(path)
    finally:
        path.unlink(missing_ok=True)


def _first_output(graph: dict[str, Any], entry: dict[str, Any]) -> dict[str, Any]:
    """取产物节点里的第一个文件描述。"""
    node_id = output_node_id(graph)
    images = (entry.get("outputs", {}).get(node_id) or {}).get("images") or []
    if not images:
        raise ComfyError("comfyui returned no output file")
    return images[0]


def align_video_frames(path: Path, target_frames: int) -> bool:
    """把视频帧数对齐到源素材的帧数，返回是否真的改写。

    FlashVSR 的分块解码在片尾可能多吐或少吐几帧，帧数不一致会让后续
    「引用首帧/尾帧」错位，所以这里用 ffmpeg 收敛到源帧数：多的裁掉、
    少的复制末帧补齐，音轨原样 copy。
    """
    if target_frames <= 0:
        raise ValueError("目标帧数必须大于零")
    _, _, _, frames = probe_media(path)
    if frames <= 0:
        raise RuntimeError("无法读取超分视频的帧数，不能确认结果完整")
    if frames == target_frames:
        return False
    binary = shutil.which("ffmpeg")
    if binary is None:
        raise RuntimeError("ffmpeg not found in PATH; cannot align video frames")
    aligned = path.with_name(f"{path.stem}.aligned{path.suffix}")
    args = [binary, "-y", "-v", "error", "-i", str(path)]
    if frames < target_frames:
        args += ["-vf", "tpad=stop_mode=clone:stop_duration=600"]
    args += [
        "-frames:v", str(target_frames),
        "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
        "-c:a", "copy",
        str(aligned),
    ]
    try:
        result = subprocess.run(
            args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800
        )
        if result.returncode != 0 or not aligned.exists():
            raise RuntimeError(f"视频帧数对齐失败: {result.stderr.strip()[:300]}")
        _, _, _, aligned_frames = probe_media(aligned)
        if aligned_frames != target_frames:
            raise RuntimeError(f"视频帧数对齐后为 {aligned_frames}，预期 {target_frames}")
        aligned.replace(path)
    finally:
        aligned.unlink(missing_ok=True)
    return True


def _parse_rate(raw: str) -> float:
    """把 ffprobe 的 "24000/1001" 形式转成浮点帧率。"""
    if "/" not in raw:
        try:
            return float(raw)
        except ValueError:
            return 0.0
    numerator, _, denominator = raw.partition("/")
    try:
        value = float(numerator) / float(denominator or 1)
    except (ValueError, ZeroDivisionError):
        return 0.0
    return value


def _error_message(status: dict[str, Any]) -> str:
    """从 ComfyUI 的 status.messages 里抽出可读错误。"""
    for kind, payload in status.get("messages") or []:
        if kind == "execution_error":
            text = payload.get("exception_message") or payload.get("exception_type")
            if text:
                return str(text)
    return "comfyui execution failed"


def cleanup(work_dir: Path) -> None:
    """删除历史产物文件。"""
    if work_dir.exists():
        shutil.rmtree(work_dir, ignore_errors=True)
