"""服务的最小回归：工作流图结构、帧率解析、代理绕开和路由契约。"""

from __future__ import annotations

import asyncio
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import httpx
import pytest
from fastapi.testclient import TestClient

from app.comfy import ComfyClient, ComfyError
from app.jobs import _parse_rate, InvalidJobError
from app.main import app, manager
from app.pipelines import image_graph, output_node_id, rtx_graph, video_frame_graph, video_graph


def test_upload_preserves_existing_comfy_input_and_uses_returned_name() -> None:
    async def run() -> None:
        def handle(request: httpx.Request) -> httpx.Response:
            body = request.read()
            assert b'name="overwrite"\r\n\r\nfalse\r\n' in body
            return httpx.Response(200, json={"name": "frame (1).png", "subfolder": "refs"})

        client = ComfyClient("http://comfy.test", 2)

        async def mock_client() -> httpx.AsyncClient:
            return httpx.AsyncClient(base_url="http://comfy.test", transport=httpx.MockTransport(handle))

        client._client = mock_client
        assert await client.upload("frame.png", b"new image", "image/png") == "refs/frame (1).png"

    asyncio.run(run())


def test_cancel_prompt_targets_only_its_own_comfy_task() -> None:
    requests: list[tuple[str, dict]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers["Content-Length"])
            requests.append((self.path, json.loads(self.rfile.read(length))))
            self.send_response(200)
            self.end_headers()

        def log_message(self, *args) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        client = ComfyClient(f"http://127.0.0.1:{server.server_port}", 2)
        asyncio.run(client.cancel_prompt("upscale-123"))
    finally:
        server.shutdown()
        thread.join()
        server.server_close()
    assert requests == [
        ("/queue", {"delete": ["upscale-123"]}),
        ("/interrupt", {"prompt_id": "upscale-123"}),
    ]


def test_cancel_wait_targets_prompt_and_keeps_canceled_status(tmp_path) -> None:
    from app.jobs import JobManager, JobRecord
    from app.settings import Settings

    class Client:
        canceled: list[str] = []

        async def cancel_prompt(self, prompt_id: str) -> None:
            self.canceled.append(prompt_id)

    client = Client()
    worker = JobManager(settings=Settings(), client=client, work_dir=tmp_path)
    job = JobRecord(job_id="job", kind="image", scale=2, source_name="a.png", source=b"a", dtype="fp16")

    async def run() -> None:
        async def wait_for_prompt(_job) -> None:
            job.cancel_requested = True
            await worker._wait(job, "prompt-123")

        worker._run_single = wait_for_prompt
        await worker._run(job)

    asyncio.run(run())
    assert client.canceled == ["prompt-123"]
    assert job.status == "canceled"
    assert job.error is None


def test_timeout_targets_its_prompt(tmp_path) -> None:
    from app.jobs import JobManager, JobRecord
    from app.settings import Settings

    class Client:
        canceled: list[str] = []

        async def cancel_prompt(self, prompt_id: str) -> None:
            self.canceled.append(prompt_id)

    client = Client()
    worker = JobManager(settings=Settings(job_timeout=0), client=client, work_dir=tmp_path)
    job = JobRecord(job_id="job", kind="video", scale=2, source_name="a.mp4", source=b"a", dtype="fp16")
    with pytest.raises(ComfyError, match="timed out"):
        asyncio.run(worker._wait(job, "prompt-timeout"))
    assert client.canceled == ["prompt-timeout"]


def test_video_graph_wires_frames_fps_and_audio() -> None:
    graph = video_graph(
        uploaded="clip.mp4",
        scale=2,
        model="FlashVSR-v1.1",
        mode="tiny-long",
        vae="Wan2.1",
        attention="sparse_sage_attention",
        chunk_size=16,
    )

    assert graph["2"]["inputs"]["video"] == ["1", 0]
    assert graph["3"]["inputs"]["frames"] == ["2", 0]
    assert graph["3"]["inputs"]["scale"] == 2
    assert graph["3"]["inputs"]["mode"] == "tiny-long"
    assert graph["4"]["inputs"] == {"images": ["3", 0], "fps": ["2", 2], "audio": ["2", 1]}
    assert graph["5"]["inputs"]["format"] == "mp4"
    assert output_node_id(graph) == "5"
    # 实测 True 51.8 秒/帧、False 44.7 秒/帧：默认不能再把权重每块搬回 CPU。
    assert graph["3"]["inputs"]["keep_models_on_cpu"] is False


def test_video_frame_graph_is_frame_by_frame() -> None:
    """快速档：逐帧 Real-ESRGAN，没有时序模型，也不碰 FlashVSR。"""
    graph = video_frame_graph(
        uploaded="clip.mp4",
        model_name="RealESRGAN_x2plus.pth",
    )

    assert graph["3"]["class_type"] == "UpscaleModelLoader"
    assert graph["4"]["class_type"] == "ImageUpscaleWithModel"
    assert graph["4"]["inputs"]["image"] == ["2", 0]
    # 原生 2× 权重直接出图，不该多一步缩小。
    assert "5" not in graph
    assert graph["6"]["inputs"]["images"] == ["4", 0]
    assert output_node_id(graph) == "7"

    # 只有 4× 权重时用 downscale 退化成「4× 出图再缩一半」。
    legacy = video_frame_graph(
        uploaded="clip.mp4",
        model_name="RealESRGAN_x4plus.pth",
        downscale=True,
    )
    assert legacy["5"]["inputs"]["scale_by"] == 0.5
    assert legacy["6"]["inputs"]["images"] == ["5", 0]


def test_rtx_video_and_image_use_requested_scale() -> None:
    video = rtx_graph(uploaded="clip.mp4", scale=2, kind="video")
    image = rtx_graph(uploaded="frame.png", scale=4, kind="image")
    assert video["3"]["inputs"]["resize_type.scale"] == 2
    assert video["4"]["inputs"] == {"images": ["9", 0], "fps": ["2", 2], "audio": ["2", 1]}
    assert image["3"]["inputs"]["resize_type.scale"] == 4
    assert output_node_id(video) == output_node_id(image) == "5"


def test_rtx_backend_accepts_canvas_default_image_model(tmp_path) -> None:
    from app.jobs import JobManager, JobRecord
    from app.settings import Settings

    config = Settings(fast_backend="rtx")
    worker = JobManager(settings=config, client=ComfyClient("http://localhost:8188", 1), work_dir=tmp_path)
    job = JobRecord(job_id="test", kind="image", scale=2, source_name="a.png", source=b"a", dtype="fp16", model="realesrgan")
    assert worker._graph(job, "a.png")["3"]["class_type"] == "RTXVideoSuperResolution"
    job.source_width, job.source_height = 752, 560
    assert "9" not in worker._graph(job, "a.png")
    job.source_width = 751
    assert worker._graph(job, "a.png")["9"]["class_type"] == "ImageScale"
    job.model = "realesrgan-anime"
    assert worker._graph(job, "a.png")["3"]["class_type"] == "ImageUpscaleWithModel"


def test_rtx_rejects_single_frame_exceeding_memory_budget(tmp_path) -> None:
    from app.jobs import JobManager, JobRecord
    from app.settings import Settings

    worker = JobManager(
        settings=Settings(fast_backend="rtx", cpu_budget_mb=100),
        client=ComfyClient("http://localhost:8188", 1), work_dir=tmp_path,
    )
    job = JobRecord(job_id="test", kind="video", scale=4, source_name="a.mp4", source=b"a", dtype="fp16")
    job.source_width, job.source_height = 1920, 1080
    with pytest.raises(InvalidJobError, match="单帧超分所需内存超过预算"):
        worker._chunk_frames(job, 1920, 1080, 12)


def test_resolve_frame_model_prefers_native_two_x() -> None:
    """2× 有原生权重就用原生；留空才退回 4× + 缩小。"""
    from app.settings import Settings

    native = Settings()
    assert native.resolve_frame_model(2) == ("RealESRGAN_x2plus.pth", False)
    assert native.resolve_frame_model(4) == ("RealESRGAN_x4plus.pth", False)

    legacy = Settings(video_frame_model_2x="")
    assert legacy.resolve_frame_model(2) == ("RealESRGAN_x4plus.pth", True)


def test_video_mode_defaults_to_fast_and_rejects_unknown() -> None:
    """默认走逐帧，未知档位在提交时就拒掉，不留给执行期。"""
    from app.settings import settings

    assert settings.video_default_mode == "fast"

    with pytest.raises(InvalidJobError):
        asyncio.run(
            manager.submit(
                kind="video",
                scale=2,
                source_name="clip.mp4",
                source=b"x",
                dtype="fp16",
                mode="turbo",
            )
        )


def test_image_graph_uses_native_scale_for_four() -> None:
    graph = image_graph(uploaded="frame.png", model_name="RealESRGAN_x4plus_anime_6B.pth", scale=4)

    assert "4" not in graph
    assert graph["5"]["inputs"]["images"] == ["3", 0]


def test_image_graph_downscales_for_two() -> None:
    graph = image_graph(uploaded="frame.png", model_name="RealESRGAN_x4plus_anime_6B.pth", scale=2)

    assert graph["4"]["class_type"] == "ImageScaleBy"
    assert graph["4"]["inputs"]["scale_by"] == 0.5
    assert graph["5"]["inputs"]["images"] == ["4", 0]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("24/1", 24.0), ("24000/1001", 23.976), ("0/0", 0.0), ("30", 30.0)],
)
def test_parse_rate(raw: str, expected: float) -> None:
    assert _parse_rate(raw) == pytest.approx(expected, rel=1e-3)


def test_health_reports_comfy_vram(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_stats() -> dict:
        return {"devices": [{"vram_total": 8 * 1024**3, "vram_free": 6 * 1024**3}]}

    monkeypatch.setattr(manager.client, "system_stats", fake_stats)

    with TestClient(app) as client:
        payload = client.get("/v1/health").json()

    assert payload["status"] == "ok"
    assert payload["vram_total_mb"] == 8192
    assert payload["version"] == "0.1.0"


def test_health_degrades_when_comfy_unreachable(monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken() -> dict:
        raise RuntimeError("connection refused")

    monkeypatch.setattr(manager.client, "system_stats", broken)

    with TestClient(app) as client:
        payload = client.get("/v1/health").json()

    assert payload["status"] == "unreachable"
    assert payload["vram_total_mb"] == 0


def test_create_job_rejects_unknown_kind() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/v1/jobs",
            files={"file": ("a.png", b"x", "image/png")},
            data={"kind": "audio", "scale": "2"},
        )

    assert response.status_code == 400


def test_submit_validates_scale() -> None:
    import asyncio

    with pytest.raises(InvalidJobError):
        asyncio.run(
            manager.submit(kind="image", scale=3, source_name="a.png", source=b"x", dtype="fp16")
        )


def test_client_ignores_system_proxy(monkeypatch: pytest.MonkeyPatch) -> None:
    """Windows 开着系统代理时，127.0.0.1 也必须直连，否则拿到空 body 的 502。"""
    body = json.dumps({"devices": [{"vram_total": 1, "vram_free": 0}]}).encode()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 - http.server 的命名约定
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    # 指向一个必然连不上的代理：只要客户端仍读环境变量，这个用例就会失败。
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")
    try:
        client = ComfyClient(f"http://127.0.0.1:{server.server_port}", 5)
        stats = asyncio.run(client.system_stats())
    finally:
        server.shutdown()

    assert stats["devices"][0]["vram_total"] == 1


def test_client_reports_http_error(monkeypatch: pytest.MonkeyPatch) -> None:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            self.send_response(502)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        client = ComfyClient(f"http://127.0.0.1:{server.server_port}", 5)
        with pytest.raises(ComfyError, match="502"):
            asyncio.run(client.system_stats())
    finally:
        server.shutdown()


def test_image_model_defaults_to_general_real_esrgan() -> None:
    """写实素材是常态；anime 模型会把毛孔睫毛抹平，只能按需显式指定。"""
    from app.settings import settings

    assert settings.resolve_image_model("") == "RealESRGAN_x4plus.pth"


@pytest.mark.parametrize(
    ("requested", "expected"),
    [
        ("realesrgan", "RealESRGAN_x4plus.pth"),
        ("realesrgan-x4plus", "RealESRGAN_x4plus.pth"),
        ("realesrgan-anime", "RealESRGAN_x4plus_anime_6B.pth"),
        # 未识别的值（含路径穿越）一律退回默认模型，不把文件名透传给 ComfyUI。
        ("../../evil.pth", "RealESRGAN_x4plus.pth"),
    ],
)
def test_resolve_image_model(requested: str, expected: str) -> None:
    from app.settings import settings

    assert settings.resolve_image_model(requested) == expected


def test_image_job_uses_requested_model() -> None:
    """model 字段以前是死的，现在必须真的进到工作流图里。"""
    from app.jobs import JobRecord

    job = JobRecord(
        job_id="x",
        kind="image",
        scale=4,
        source_name="a.png",
        source=b"x",
        dtype="fp16",
        model="realesrgan-anime",
    )
    graph = manager._graph(job, uploaded="a.png")
    loader = next(node for node in graph.values() if node["class_type"] == "UpscaleModelLoader")

    assert loader["inputs"]["model_name"] == "RealESRGAN_x4plus_anime_6B.pth"
