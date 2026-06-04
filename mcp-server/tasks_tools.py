# mcp-server/tasks_tools.py
"""Unified Task Layer MCP tools (S1 Task 2.4).

Wraps GET /api/tasks and exposes a single `tasks_query` action that returns
a human-readable summary of UnifiedTask rows aggregated across feature_items,
session_tasks, and job_runs.
"""

from typing import Optional

import httpx


def get_tools(url, headers_fn, log_fn):
    """Return {name: async_fn} for unified task actions."""

    async def tasks_query(
        project_path: Optional[str] = None,
        session_id: Optional[str] = None,
        feature_list_id: Optional[str] = None,
        status: Optional[str] = None,
        since: Optional[int] = None,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> str:
        """Query the unified task layer across feature_items, session_tasks, and job_runs.

        Filter by any combination of project_path, session_id, feature_list_id, status.
        status ∈ {pending, in_progress, completed, abandoned, failed}.
        Returns a grouped, human-readable summary.
        """
        params = {}
        if project_path is not None:
            params["project_path"] = project_path
        if session_id is not None:
            params["session_id"] = session_id
        if feature_list_id is not None:
            params["feature_list_id"] = feature_list_id
        if status is not None:
            params["status"] = status
        if since is not None:
            params["since"] = str(since)
        if limit is not None:
            params["limit"] = str(limit)
        if offset is not None:
            params["offset"] = str(offset)

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{url}/api/tasks",
                    headers=headers_fn(),
                    params=params,
                    timeout=30.0,
                )
                if resp.status_code != 200:
                    return f"Failed to query tasks: HTTP {resp.status_code} {resp.text}"
                data = resp.json()
                tasks = data.get("tasks", [])
                if not tasks:
                    return "No tasks match the given filters."

                by_origin = {"pge": [], "session": [], "scheduled": []}
                for t in tasks:
                    o = t.get("origin", "?")
                    by_origin.setdefault(o, []).append(t)

                lines = [f"Found {len(tasks)} task(s) across sources:"]
                for origin in ("pge", "session", "scheduled"):
                    bucket = by_origin.get(origin, [])
                    if not bucket:
                        continue
                    lines.append(f"\n[{origin}] {len(bucket)} task(s):")
                    for t in bucket:
                        content = (t.get("content") or "")[:80]
                        lines.append(
                            f"  {_status_icon(t.get('status', '?'))} [{(t.get('id') or '')[:8]}]"
                            f" {t.get('status', '?')} — {content}"
                            f" (session={t.get('session_id', '?')})"
                        )
                return "\n".join(lines)
        except Exception as e:
            return f"Error querying tasks: {e}"

    return {"tasks_query": tasks_query}


def _status_icon(status: str) -> str:
    return {
        "pending": "○",
        "in_progress": "◐",
        "completed": "●",
        "abandoned": "✗",
        "failed": "✗",
    }.get(status, "?")
