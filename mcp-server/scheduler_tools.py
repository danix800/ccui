# mcp-server/scheduler_tools.py
"""Scheduler MCP tools — CRUD for CCUI scheduled jobs."""

import json
from typing import Optional

import httpx


def get_tools(url, headers_fn, log_fn):
    """Return {name: async_fn} for scheduler actions."""

    async def scheduler_create(
        name: str,
        project_path: str,
        prompt: str,
        schedule_type: str,
        cron_expr: Optional[str] = None,
        fire_at: Optional[str] = None,
        execution_mode: str = "new_session",
        target_session_id: Optional[str] = None,
        model: str = "claude-sonnet-4-6",
        permission_mode: str = "auto_safe",
        skip_if_running: bool = True,
        expires_at: Optional[str] = None,
        max_runs: Optional[int] = None,
    ) -> str:
        """Create a scheduled job. Use schedule_type='cron' with cron_expr, or 'one_shot' with fire_at (ISO timestamp)."""
        payload = {
            "name": name,
            "project_path": project_path,
            "prompt": prompt,
            "schedule_type": schedule_type,
            "execution_mode": execution_mode,
            "model": model,
            "permission_mode": permission_mode,
            "skip_if_running": skip_if_running,
        }
        if cron_expr is not None:
            payload["cron_expr"] = cron_expr
        if fire_at is not None:
            payload["fire_at"] = fire_at
        if target_session_id is not None:
            payload["target_session_id"] = target_session_id
        if expires_at is not None:
            payload["expires_at"] = expires_at
        if max_runs is not None:
            payload["max_runs"] = max_runs

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{url}/api/internal/scheduler/jobs",
                    headers=headers_fn(),
                    json=payload,
                    timeout=30.0,
                )
                if resp.status_code == 201:
                    data = resp.json()
                    job = data.get("job", {})
                    return (
                        f"Created scheduled job '{job.get('name', name)}' (id: {job.get('id', '?')})\n"
                        f"  Type: {job.get('schedule_type')}\n"
                        f"  Next fire: {job.get('next_fire_time', '?')}\n"
                        f"  Mode: {job.get('execution_mode')}"
                    )
                else:
                    return f"Failed to create job: {resp.text}"
        except Exception as e:
            return f"Error creating job: {e}"

    async def scheduler_list(
        project_path: Optional[str] = None,
    ) -> str:
        """List all scheduled jobs, optionally filtered by project_path."""
        try:
            params = {}
            if project_path:
                params["project_path"] = project_path

            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{url}/api/internal/scheduler/jobs",
                    headers=headers_fn(),
                    params=params,
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    jobs = data.get("jobs", [])
                    if not jobs:
                        return "No scheduled jobs found."
                    lines = [f"Found {len(jobs)} scheduled job(s):\n"]
                    for j in jobs:
                        status_icon = {"active": ">", "paused": "||", "completed": "ok"}.get(
                            j.get("status", ""), "?"
                        )
                        cron_info = j.get("cron_human") or j.get("cron_expr") or "one-shot"
                        lines.append(
                            f"  {status_icon} [{j['id'][:8]}] {j['name']} -- {cron_info} "
                            f"(runs: {j.get('run_count', 0)}, next: {j.get('next_fire_time', 'N/A')})"
                        )
                    return "\n".join(lines)
                else:
                    return f"Failed to list jobs: {resp.text}"
        except Exception as e:
            return f"Error listing jobs: {e}"

    async def scheduler_get(job_id: str) -> str:
        """Get detailed info about a scheduled job."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{url}/api/internal/scheduler/jobs/{job_id}",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    return json.dumps(data.get("job", {}), indent=2, ensure_ascii=False)
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    return f"Failed to get job: {resp.text}"
        except Exception as e:
            return f"Error getting job: {e}"

    async def scheduler_update(
        job_id: str,
        name: Optional[str] = None,
        prompt: Optional[str] = None,
        cron_expr: Optional[str] = None,
        execution_mode: Optional[str] = None,
        target_session_id: Optional[str] = None,
        model: Optional[str] = None,
        permission_mode: Optional[str] = None,
        skip_if_running: Optional[bool] = None,
        expires_at: Optional[str] = None,
        max_runs: Optional[int] = None,
    ) -> str:
        """Update a scheduled job's configuration."""
        payload = {}
        if name is not None:
            payload["name"] = name
        if prompt is not None:
            payload["prompt"] = prompt
        if cron_expr is not None:
            payload["cron_expr"] = cron_expr
        if execution_mode is not None:
            payload["execution_mode"] = execution_mode
        if target_session_id is not None:
            payload["target_session_id"] = target_session_id
        if model is not None:
            payload["model"] = model
        if permission_mode is not None:
            payload["permission_mode"] = permission_mode
        if skip_if_running is not None:
            payload["skip_if_running"] = skip_if_running
        if expires_at is not None:
            payload["expires_at"] = expires_at
        if max_runs is not None:
            payload["max_runs"] = max_runs

        if not payload:
            return "No fields to update."

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.patch(
                    f"{url}/api/internal/scheduler/jobs/{job_id}",
                    headers=headers_fn(),
                    json=payload,
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    return f"Job {job_id} updated successfully."
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    return f"Failed to update job: {resp.text}"
        except Exception as e:
            return f"Error updating job: {e}"

    async def scheduler_delete(job_id: str) -> str:
        """Delete a scheduled job and all its execution history."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.delete(
                    f"{url}/api/internal/scheduler/jobs/{job_id}",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    return f"Job {job_id} deleted."
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    return f"Failed to delete job: {resp.text}"
        except Exception as e:
            return f"Error deleting job: {e}"

    async def scheduler_pause(job_id: str) -> str:
        """Pause a scheduled job (stops future executions until resumed)."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{url}/api/internal/scheduler/jobs/{job_id}/pause",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    return f"Job {job_id} paused."
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    data = resp.json()
                    return f"Failed to pause: {data.get('error', resp.text)}"
        except Exception as e:
            return f"Error pausing job: {e}"

    async def scheduler_resume(job_id: str) -> str:
        """Resume a paused scheduled job."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{url}/api/internal/scheduler/jobs/{job_id}/resume",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    return f"Job {job_id} resumed."
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    data = resp.json()
                    return f"Failed to resume: {data.get('error', resp.text)}"
        except Exception as e:
            return f"Error resuming job: {e}"

    async def scheduler_trigger(job_id: str) -> str:
        """Manually trigger a scheduled job once (does not affect normal schedule)."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{url}/api/internal/scheduler/jobs/{job_id}/trigger",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    return f"Job {job_id} will trigger on next scheduler tick (within 60s)."
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    return f"Failed to trigger: {resp.text}"
        except Exception as e:
            return f"Error triggering job: {e}"

    async def scheduler_runs(
        job_id: str,
        limit: int = 20,
        offset: int = 0,
    ) -> str:
        """Get execution history for a scheduled job."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{url}/api/internal/scheduler/jobs/{job_id}/runs",
                    headers=headers_fn(),
                    params={"limit": limit, "offset": offset},
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    runs = data.get("runs", [])
                    if not runs:
                        return f"No execution history for job {job_id}."
                    lines = [f"Execution history for job {job_id} ({len(runs)} runs):\n"]
                    for r in runs:
                        status_icon = {
                            "running": "...",
                            "completed": "ok",
                            "failed": "FAIL",
                            "skipped": "skip",
                        }.get(r.get("status", ""), "?")
                        error_info = f" -- {r['error']}" if r.get("error") else ""
                        session_info = f" session={r['session_id']}" if r.get("session_id") else ""
                        lines.append(
                            f"  {status_icon} [{r['id'][:8]}] {r.get('fired_at', '?')}"
                            f" -> {r['status']}{session_info}{error_info}"
                        )
                    return "\n".join(lines)
                elif resp.status_code == 404:
                    return f"Job not found: {job_id}"
                else:
                    return f"Failed to get runs: {resp.text}"
        except Exception as e:
            return f"Error getting runs: {e}"

    return {
        "scheduler_create": scheduler_create,
        "scheduler_list": scheduler_list,
        "scheduler_get": scheduler_get,
        "scheduler_update": scheduler_update,
        "scheduler_delete": scheduler_delete,
        "scheduler_pause": scheduler_pause,
        "scheduler_resume": scheduler_resume,
        "scheduler_trigger": scheduler_trigger,
        "scheduler_runs": scheduler_runs,
    }
