"""服务的最小回归：工作流图结构、帧率解析和路由契约。"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.jobs import _parse_rate, InvalidJobError
from app.main import app, manager
from app.pipelines import image_graph, output_node_id, video_graph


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
