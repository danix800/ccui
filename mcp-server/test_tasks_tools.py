"""Regression tests for tasks_tools.py (S1 Task 2.4)."""

import asyncio
import json
from unittest.mock import AsyncMock, patch

from tasks_tools import get_tools


def make_tools():
    return get_tools(
        url="http://localhost:9999",
        headers_fn=lambda: {"Authorization": "Bearer test"},
        log_fn=lambda *a, **k: None,
    )


class FakeResponse:
    def __init__(self, status_code, data):
        self.status_code = status_code
        self._data = data
        self.text = json.dumps(data)

    def json(self):
        return self._data


def test_tasks_query_is_registered():
    """tasks_query action must be in the get_tools registry."""
    tools = make_tools()
    assert "tasks_query" in tools


def test_tasks_query_returns_origin_breakdown():
    """tasks_query should call GET /api/tasks and summarise the returned tasks."""
    tools = make_tools()
    payload = {
        "tasks": [
            {
                "origin": "pge",
                "id": "fi-1",
                "session_id": "sess-1",
                "project_path": "/p",
                "content": "feat A",
                "status": "in_progress",
                "source_table": "feature_items",
                "created_at": 1,
                "updated_at": 1,
                "raw_ref": {"table": "feature_items", "pk": "fi-1"},
            },
            {
                "origin": "session",
                "id": "st-1",
                "session_id": "sess-1",
                "project_path": "/p",
                "content": "todo A",
                "status": "pending",
                "source_table": "session_tasks",
                "created_at": 2,
                "updated_at": 2,
                "raw_ref": {"table": "session_tasks", "pk": "st-1"},
            },
            {
                "origin": "scheduled",
                "id": "jr-1",
                "session_id": "sess-1",
                "project_path": "/p",
                "content": "scheduled prompt",
                "status": "in_progress",
                "source_table": "job_runs",
                "created_at": 3,
                "updated_at": 3,
                "raw_ref": {"table": "job_runs", "pk": "jr-1"},
            },
        ]
    }
    fake_resp = FakeResponse(200, payload)

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["tasks_query"](project_path="/p")

    result = asyncio.run(_run())
    # Should mention all three origins and the content
    assert "pge" in result
    assert "session" in result
    assert "scheduled" in result
    assert "feat A" in result
    assert "todo A" in result


def test_tasks_query_handles_empty():
    tools = make_tools()
    fake_resp = FakeResponse(200, {"tasks": []})

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["tasks_query"]()

    result = asyncio.run(_run())
    assert "no" in result.lower() or "empty" in result.lower() or "0" in result


def test_tasks_query_handles_error():
    tools = make_tools()
    fake_resp = FakeResponse(500, {"error": "boom"})

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["tasks_query"]()

    result = asyncio.run(_run())
    assert "fail" in result.lower() or "error" in result.lower()
