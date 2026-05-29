"""Regression tests for scheduler_tools.py"""

import json
import asyncio
from unittest.mock import AsyncMock, patch

from scheduler_tools import get_tools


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


FULL_UUID = "774a7fdb-aaaa-bbbb-cccc-dddddddddddd"

SAMPLE_JOB = {
    "id": FULL_UUID,
    "name": "weekly-digest",
    "status": "active",
    "cron_expr": "0 9 * * 1",
    "cron_human": "Every Monday at 9am",
    "run_count": 3,
    "next_fire_time": "2026-06-02T09:00:00Z",
}


def test_sched_list_returns_full_uuid():
    """sched_list must include the full UUID so callers can use it with other sched_* APIs."""
    tools = make_tools()
    fake_resp = FakeResponse(200, {"jobs": [SAMPLE_JOB]})

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["sched_list"]()

    result = asyncio.run(_run())

    assert f"[{FULL_UUID}]" in result, f"Expected [{FULL_UUID}] in output:\n{result}"


def test_sched_list_no_jobs():
    tools = make_tools()
    fake_resp = FakeResponse(200, {"jobs": []})

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["sched_list"]()

    result = asyncio.run(_run())

    assert result == "No scheduled jobs found."
