"""ComfyUI 的 HTTP 客户端：只做协议转换，不掺业务判断。"""

from __future__ import annotations

from typing import Any

import httpx


class ComfyError(RuntimeError):
    """ComfyUI 返回了错误或不可达。"""


class ComfyClient:
    """封装 ComfyUI 的 /upload /prompt /history /view /queue 接口。"""

    def __init__(self, base_url: str, timeout: float) -> None:
        self._base = base_url.rstrip("/")
        self._timeout = timeout

    async def _client(self) -> httpx.AsyncClient:
        # trust_env=False 很关键：Windows 开了系统代理时（Clash 之类很常见），
        # httpx 默认会读注册表里的 ProxyServer，把 127.0.0.1:8188 也丢给代理，
        # 于是每个请求都拿到空 body 的 502，而 curl 直连却是 200。
        return httpx.AsyncClient(
            base_url=self._base,
            timeout=self._timeout,
            trust_env=False,
        )

    async def system_stats(self) -> dict[str, Any]:
        """读取显存与设备信息。"""
        async with await self._client() as client:
            response = await client.get("/system_stats")
            if response.status_code >= 300:
                raise ComfyError(f"system_stats returned {response.status_code}")
            return response.json()

    async def queue_state(self) -> tuple[int, int]:
        """返回 (运行中数量, 排队数量)。"""
        async with await self._client() as client:
            response = await client.get("/queue")
            if response.status_code >= 300:
                return 0, 0
            payload = response.json()
        return len(payload.get("queue_running") or []), len(payload.get("queue_pending") or [])

    async def upload(self, filename: str, content: bytes, content_type: str) -> str:
        """把源文件放进 ComfyUI 的 input 目录，返回它记录的文件名。"""
        async with await self._client() as client:
            response = await client.post(
                "/upload/image",
                files={"image": (filename, content, content_type or "application/octet-stream")},
                data={"overwrite": "false", "type": "input"},
            )
            if response.status_code >= 300:
                raise ComfyError(f"upload failed: {response.status_code} {response.text[:200]}")
            saved = response.json()
        name = saved.get("name") or filename
        subfolder = saved.get("subfolder") or ""
        return f"{subfolder}/{name}" if subfolder else name

    async def submit(self, graph: dict[str, Any], client_id: str) -> str:
        """提交一张工作流图，返回 prompt_id。"""
        async with await self._client() as client:
            response = await client.post("/prompt", json={"prompt": graph, "client_id": client_id})
            if response.status_code >= 300:
                raise ComfyError(f"prompt rejected: {response.status_code} {response.text[:300]}")
            payload = response.json()
        prompt_id = payload.get("prompt_id")
        if not prompt_id:
            raise ComfyError(f"prompt response missing prompt_id: {payload}")
        return prompt_id

    async def history(self, prompt_id: str) -> dict[str, Any] | None:
        """查询执行历史；未完成时返回 None。"""
        async with await self._client() as client:
            response = await client.get(f"/history/{prompt_id}")
            if response.status_code >= 300:
                return None
            payload = response.json()
        return payload.get(prompt_id)

    async def fetch(self, filename: str, subfolder: str, folder_type: str) -> tuple[bytes, str]:
        """下载一个产物，返回内容和 Content-Type。"""
        async with await self._client() as client:
            response = await client.get(
                "/view",
                params={"filename": filename, "subfolder": subfolder, "type": folder_type},
            )
            if response.status_code >= 300:
                raise ComfyError(f"view failed: {response.status_code}")
            return response.content, response.headers.get("content-type", "application/octet-stream")

    async def cancel_prompt(self, prompt_id: str) -> None:
        """先移除指定排队任务，再仅中断指定的运行中任务。"""
        async with await self._client() as client:
            response = await client.post("/queue", json={"delete": [prompt_id]})
            if response.status_code >= 300:
                raise ComfyError(f"queue deletion failed: {response.status_code}")
            response = await client.post("/interrupt", json={"prompt_id": prompt_id})
            if response.status_code >= 300:
                raise ComfyError(f"targeted interrupt failed: {response.status_code}")
