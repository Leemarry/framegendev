"""对外响应模型：字段名必须与 Go 侧 upscale/client.go 的解析结构一致。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

JobStatus = Literal["queued", "running", "succeeded", "failed", "canceled"]


class JobError(BaseModel):
    """失败原因；code 供调用方分流，message 直接展示给用户。"""

    code: str
    message: str


class JobView(BaseModel):
    """一次超分任务的状态快照。"""

    job_id: str
    status: JobStatus
    progress: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 0.0
    frames: int = 0
    cost_ms: int = 0
    peak_vram_mb: int = 0
    error: JobError | None = None


class HealthView(BaseModel):
    """健康检查结果；status 为 ok 表示 ComfyUI 可达且模型就绪。"""

    status: str
    model: str
    dtype: str
    device: str
    vram_total_mb: int
    queue_depth: int
    version: str
