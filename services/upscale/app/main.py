"""超分微服务的 HTTP 入口：只做参数校验和响应组装。"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .comfy import ComfyClient
from .jobs import InvalidJobError, JobFinishedError, JobManager, JobNotFoundError
from .schemas import HealthView, JobView
from .settings import settings

VERSION = "0.1.0"


def _writable(path: Path) -> bool:
    """探测目录能否创建并写入；受限环境里 TEMP 可能不可写。"""
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".write-probe"
        probe.write_text("", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def _work_dir() -> Path:
    """按优先级挑一个可写的产物目录，避免写进仓库或启动即失败。"""
    if settings.work_dir:
        return Path(settings.work_dir).expanduser().resolve()
    candidates = [
        Path(base).resolve() / "framegendev-upscale"
        for base in (os.environ.get("TEMP"), os.environ.get("TMP"), str(Path.home()))
        if base
    ]
    candidates.append(Path.cwd().resolve() / ".cache" / "upscale-work")
    for candidate in candidates:
        if _writable(candidate):
            return candidate
    return Path.cwd().resolve() / ".cache" / "upscale-work"


manager = JobManager(
    settings=settings,
    client=ComfyClient(settings.comfy_base_url, settings.request_timeout),
    work_dir=_work_dir(),
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """启动后台任务消费者，关闭时停止。"""
    await manager.start_worker()
    try:
        yield
    finally:
        await manager.stop_worker()


app = FastAPI(title="framegendev upscale", version=VERSION, lifespan=lifespan)


@app.get(f"{settings.api_prefix}/health", response_model=HealthView)
async def health() -> HealthView:
    """报告服务与 ComfyUI 的连通性、显存和排队情况。"""
    try:
        stats = await manager.client.system_stats()
        device = (stats.get("devices") or [{}])[0]
        total_mb = int(device.get("vram_total", 0)) // (1024 * 1024)
        status = "ok"
    except Exception:  # noqa: BLE001 - 健康检查要吞掉底层异常并降级
        total_mb = 0
        status = "unreachable"
    return HealthView(
        status=status,
        model=settings.video_model,
        dtype=settings.dtype,
        device=settings.device,
        vram_total_mb=total_mb,
        queue_depth=manager.queue_depth,
        version=VERSION,
    )


@app.post(f"{settings.api_prefix}/jobs", response_model=JobView)
async def create_job(
    file: UploadFile = File(...),
    kind: str = Form(...),
    scale: int = Form(2),
    dtype: str = Form(""),
    model: str = Form(""),
    local_range: int = Form(0),
    mode: str = Form(""),
) -> JobView:
    """上传源素材并排队一次超分任务。"""
    content = await file.read()
    try:
        job = await manager.submit(
            kind=kind,
            scale=scale,
            source_name=file.filename or "source",
            source=content,
            dtype=dtype or settings.dtype,
            model=model,
            mode=mode,
        )
    except InvalidJobError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return job.view()


@app.get(f"{settings.api_prefix}/jobs/{{job_id}}", response_model=JobView)
async def get_job(job_id: str) -> JobView:
    """查询任务状态。"""
    try:
        return manager.get(job_id).view()
    except JobNotFoundError as error:
        raise HTTPException(status_code=404, detail="job not found") from error


@app.get(f"{settings.api_prefix}/jobs/{{job_id}}/result")
async def get_result(job_id: str) -> FileResponse:
    """下载任务结果；未成功时返回 409。"""
    try:
        job = manager.get(job_id)
    except JobNotFoundError as error:
        raise HTTPException(status_code=404, detail="job not found") from error
    if job.status != "succeeded" or job.result_path is None or not job.result_path.exists():
        raise HTTPException(status_code=409, detail=f"job is {job.status}")
    return FileResponse(job.result_path, media_type=job.content_type, filename=job.result_path.name)


@app.delete(f"{settings.api_prefix}/jobs/{{job_id}}", status_code=204)
async def cancel_job(job_id: str) -> None:
    """取消任务；已结束的任务返回 409。"""
    try:
        await manager.cancel(job_id)
    except JobNotFoundError as error:
        raise HTTPException(status_code=404, detail="job not found") from error
    except JobFinishedError as error:
        raise HTTPException(status_code=409, detail="job already finished") from error


@app.get("/v1/version")
async def version() -> dict[str, str]:
    """返回服务版本，便于部署核对。"""
    return {"version": VERSION}
