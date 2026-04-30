"""Harness Engineering MCP tools — feature list management and report storage."""

import asyncio
import json
import os
import uuid
from pathlib import Path
from typing import Optional

import httpx


def register_harness_tools(mcp, claude_code_ui_url: str, get_headers, log, should_register_fn=None, register_or_defer_fn=None):
    """Register all harness MCP tools on the given MCP server instance."""

    log("Registering harness tools...")

    def _reg(name: str) -> bool:
        return should_register_fn is None or should_register_fn(name)

    def _tool_if(name: str):
        """Conditional @mcp.tool() — registers, defers, or skips based on role/lazy mode."""
        def decorator(fn):
            if register_or_defer_fn:
                register_or_defer_fn(name, fn)
            elif _reg(name):
                return mcp.tool()(fn)
            return fn
        return decorator

    async def _send_with_retry(
        client: httpx.AsyncClient,
        url: str,
        json_body: dict,
        headers: dict,
        max_attempts: int = 3,
        base_delay: float = 2.0,
    ) -> tuple[bool, str | None]:
        """
        POST with exponential backoff retry.
        Returns (success: bool, error_message: str | None).
        Retries only on 5xx and network errors (TimeoutException, ConnectError).
        2xx/3xx/4xx are not retried.
        """
        last_error: str | None = None
        for attempt in range(max_attempts):
            try:
                resp = await client.post(url, json=json_body, headers=headers, timeout=30.0)
                if resp.status_code < 500:  # 2xx/3xx/4xx — don't retry
                    return True, None
                last_error = f"HTTP {resp.status_code}"
            except (httpx.TimeoutException, httpx.ConnectError) as e:
                last_error = f"{type(e).__name__}: {e}"
            if attempt < max_attempts - 1:
                delay = base_delay * (2**attempt)
                log(f"Callback attempt {attempt + 1} failed ({last_error}), retrying in {delay}s...")
                await asyncio.sleep(delay)
        return False, f"failed after {max_attempts} attempts (last: {last_error})"

    async def _callback_planner(
        client: httpx.AsyncClient,
        feature_list_id: str,
        message: str,
    ) -> str:
        """Attempt to callback Planner via send_message. Returns a status note string."""
        try:
            fl_resp = await client.get(
                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                headers=get_headers(),
                timeout=10.0,
            )
            if fl_resp.status_code != 200:
                return (
                    f"\nWarning: could not look up Planner info (HTTP {fl_resp.status_code}). "
                    "Planner can use get_report() to check status."
                )

            fl_data = fl_resp.json().get("data", {})
            planner_session_id = fl_data.get("sessionId")
            planner_project_path = fl_data.get("projectPath")

            if not planner_session_id or not planner_project_path:
                return (
                    "\nWarning: Planner session info not found in feature list. "
                    "Planner can use get_report() to check status."
                )

            success, err = await _send_with_retry(
                client,
                f"{claude_code_ui_url}/api/internal/sessions/{planner_session_id}/message",
                {
                    "projectPath": planner_project_path,
                    "message": message,
                    "fromProjectPath": os.getcwd(),
                    "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
                },
                get_headers(),
            )
            if success:
                return "\nCallback sent to Planner."
            else:
                return (
                    f"\nWarning: callback to Planner failed ({err}). "
                    "Planner can use get_report() to check status."
                )
        except Exception as e:
            return (
                f"\nWarning: callback to Planner failed ({e}). "
                "Planner can use get_report() to check status."
            )

    @_tool_if("create_feature_list")
    async def create_feature_list(
        session_id: str,
        name: str,
        features: list[dict],
        description: Optional[str] = None,
        brief: Optional[str] = None,
        scope_files: Optional[list[str]] = None,
        project_path: Optional[str] = None,
    ) -> str:
        """
        Create a feature list to track implementation progress.
        Each feature becomes a trackable item (pending → in_progress → completed).

        Args:
            session_id: YOUR (Planner's) session ID, not the Generator's.
            name: A short name for this feature list (required).
            features: List of dicts with 'name' (required), 'description', 'acceptance_criteria', 'brief', 'scope_files', 'assigned_session_id'
            description: Optional longer description of the feature list's purpose.
            brief: Optional FL-level task brief (goal, context, constraints).
            scope_files: Optional FL-level list of relevant file paths.
            project_path: Optional project path for context
        """
        try:
            list_id = f"fl-{uuid.uuid4().hex[:12]}"
            # Convert feature dicts from Python snake_case to JS camelCase
            converted_features = []
            for f in features:
                cf = {"name": f.get("name", "")}
                if f.get("description"):
                    cf["description"] = f["description"]
                if f.get("acceptance_criteria"):
                    cf["acceptanceCriteria"] = f["acceptance_criteria"]
                elif f.get("acceptanceCriteria"):
                    cf["acceptanceCriteria"] = f["acceptanceCriteria"]
                if f.get("brief"):
                    cf["brief"] = f["brief"]
                if f.get("scope_files"):
                    cf["scopeFiles"] = f["scope_files"]
                elif f.get("scopeFiles"):
                    cf["scopeFiles"] = f["scopeFiles"]
                if f.get("assigned_session_id"):
                    cf["assignedSessionId"] = f["assigned_session_id"]
                elif f.get("assignedSessionId"):
                    cf["assignedSessionId"] = f["assignedSessionId"]
                converted_features.append(cf)

            body = {
                "id": list_id,
                "sessionId": session_id,
                "name": name,
                "description": description,
                "projectPath": project_path,
                "features": converted_features,
            }
            if brief is not None:
                body["brief"] = brief
            if scope_files is not None:
                body["scopeFiles"] = scope_files
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    data = response.json().get("data", {})
                    item_count = len(data.get("items", []))
                    return f"Feature list created!\n\nList ID: {list_id}\nName: {name}\nSession: {session_id}\nFeatures: {item_count} items\n\nUse get_feature_list or get_feature_stats to check progress."
                else:
                    return f"Error creating feature list: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("update_feature")
    async def update_feature(
        feature_id: str,
        status: str,
        notes: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Update feature item status. Don't declare task complete while features are 'pending'.

        Args:
            feature_id: Feature item ID (e.g. 'fl-abc123-1')
            status: pending | in_progress | completed | blocked | skipped
            notes: Optional status change explanation
            session_id: Optional session ID for lock conflict detection
        """
        try:
            body: dict = {"status": status, "notes": notes}
            if session_id:
                body["sessionId"] = session_id
            async with httpx.AsyncClient() as client:
                response = await client.put(
                    f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_id}",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Feature {feature_id} updated to '{status}'."
                elif response.status_code == 404:
                    return f"Feature {feature_id} not found."
                elif response.status_code == 409:
                    return f"Conflict: feature {feature_id} is locked by another session. Use get_feature_list to check lock status."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_feature_list")
    async def get_feature_list(
        session_id: Optional[str] = None,
        status: Optional[str] = None,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Get a feature list, optionally filtered by status.

        Args:
            session_id: The Planner session ID that owns the feature list (use this OR feature_list_id)
            status: Optional: pending | in_progress | completed | blocked | skipped
            feature_list_id: Direct feature list ID (e.g. fl-abc123). Prefer this when available.
        """
        if not session_id and not feature_list_id:
            return "Error: provide either session_id (Planner's session ID) or feature_list_id"
        try:
            async with httpx.AsyncClient() as client:
                if feature_list_id:
                    url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}"
                else:
                    url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{session_id}"
                response = await client.get(url, headers=get_headers(), timeout=30.0)
                if response.status_code == 404:
                    lookup = feature_list_id or session_id
                    return f"No feature list found for {lookup}."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})
                items = data.get("items", [])
                if status:
                    items = [i for i in items if i.get("status") == status]

                lines = [f"Feature List: {data.get('id', 'unknown')} ({len(items)} items)"]
                for item in items:
                    marker = {"completed": "✓", "in_progress": "→", "blocked": "✗", "skipped": "−"}.get(
                        item["status"], "○"
                    )
                    lines.append(f"  {marker} [{item['id']}] {item['name']} ({item['status']})")
                    if item.get("notes"):
                        lines.append(f"    Note: {item['notes']}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_feature_stats")
    async def get_feature_stats(
        session_id: Optional[str] = None,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Get feature list stats (counts by status). Check before declaring task complete.

        Args:
            session_id: The Planner session ID that owns the feature list (use this OR feature_list_id)
            feature_list_id: Direct feature list ID (e.g. fl-abc123). Prefer this when available.
        """
        if not session_id and not feature_list_id:
            return "Error: provide either session_id (Planner's session ID) or feature_list_id"
        try:
            async with httpx.AsyncClient() as client:
                list_id = feature_list_id
                if not list_id:
                    # Resolve session → list ID
                    list_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{session_id}"
                    list_resp = await client.get(list_url, headers=get_headers(), timeout=30.0)
                    if list_resp.status_code == 404:
                        return f"No feature list found for session {session_id}."
                    if list_resp.status_code != 200:
                        return f"Error: HTTP {list_resp.status_code}"
                    list_id = list_resp.json().get("data", {}).get("id")
                    if not list_id:
                        return "Error: could not determine feature list ID"

                stats_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/{list_id}/stats"
                stats_resp = await client.get(stats_url, headers=get_headers(), timeout=30.0)
                if stats_resp.status_code != 200:
                    return f"Error: HTTP {stats_resp.status_code}"

                s = stats_resp.json().get("data", {})
                return (
                    f"Feature Stats:\n"
                    f"  Total: {s.get('total', 0)}\n"
                    f"  Completed: {s.get('completed', 0)}\n"
                    f"  In Progress: {s.get('inProgress', 0)}\n"
                    f"  Pending: {s.get('pending', 0)}\n"
                    f"  Blocked: {s.get('blocked', 0)}\n"
                    f"  Skipped: {s.get('skipped', 0)}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("submit_completion")
    async def submit_completion(
        session_id: str,
        payload: dict,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Submit Generator completion report.

        Args:
            session_id: Generator session ID
            payload: {taskDescription, acceptanceCriteria, status, selfEvaluation, outputs, knownIssues}
            feature_list_id: Optional associated feature list ID
        """
        try:
            # Auto-resolve feature_list_id from session if not provided
            if not feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            feature_list_id = session_data.get("featureListId")
                except Exception:
                    pass  # Best-effort; validation below handles the None case

            feature_verification = None
            if feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        stats_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if stats_resp.status_code == 200:
                            s = stats_resp.json().get("data", {})
                            pending = s.get("pending", 0)
                            in_progress = s.get("inProgress", 0)
                            if pending > 0 or in_progress > 0:
                                return (
                                    f"Cannot submit completion: {pending} feature(s) still pending, "
                                    f"{in_progress} still in progress.\n"
                                    f"Use update_feature() to mark each item as completed/blocked/skipped "
                                    f"before calling submit_completion."
                                )
                            feature_verification = "passed"
                        else:
                            feature_verification = f"failed:http_{stats_resp.status_code}"
                except Exception as verify_err:
                    feature_verification = f"failed:{type(verify_err).__name__}"

            submission_payload = dict(payload)
            if feature_verification and feature_verification != "passed":
                submission_payload["_featureVerification"] = feature_verification

            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": session_id,
                        "type": "completion",
                        "payload": submission_payload,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    result_msg = f"Completion submitted!\n\nReport ID: {report_id}\nSession: {session_id}"

                    # Callback to Planner with retry
                    callback_note = ""
                    if feature_list_id:
                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            f"Generator completed work. Report ID: {report_id}. "
                            f"Use get_report(session_id='{session_id}', type='completion') to review.",
                        )

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("submit_evaluation")
    async def submit_evaluation(
        session_id: str,
        related_session_id: str,
        payload: dict,
        recommendation: str,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Submit evaluation report after reviewing Generator's work.

        Args:
            session_id: Evaluator session ID
            related_session_id: Generator session ID being evaluated
            payload: Evaluation data (phases 1-3, issues, summary)
            recommendation: approve | require_fix | human_review
            feature_list_id: Optional feature list ID verified
        """
        try:
            # Auto-resolve feature_list_id from session if not provided
            if not feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            feature_list_id = session_data.get("featureListId")
                except Exception:
                    pass  # Best-effort

            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": session_id,
                        "type": "evaluation",
                        "relatedSessionId": related_session_id,
                        "payload": payload,
                        "recommendation": recommendation,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    result_msg = (
                        f"Evaluation submitted!\n\nReport ID: {report_id}\n"
                        f"Recommendation: {recommendation}\n"
                        f"Generator Session: {related_session_id}"
                    )

                    # Callback to Planner with retry
                    callback_note = ""
                    if feature_list_id:
                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            f"Evaluator completed review. Report ID: {report_id}. "
                            f"Recommendation: {recommendation}. "
                            f"Use get_report(session_id='{session_id}', type='evaluation') to review.",
                        )

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_report")
    async def get_report(
        session_id: str,
        type: Optional[str] = None,
    ) -> str:
        """
        Get harness reports for a session.

        Args:
            session_id: The session ID
            type: Optional: 'completion' or 'evaluation'
        """
        try:
            async with httpx.AsyncClient() as client:
                url = f"{claude_code_ui_url}/api/internal/harness/reports/by-session/{session_id}"
                params = {}
                if type:
                    params["type"] = type
                response = await client.get(
                    url, headers=get_headers(), params=params, timeout=30.0
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                reports = response.json().get("data", [])
                if not reports:
                    return f"No reports found for session {session_id}."

                lines = []
                for rpt in reports:
                    lines.append(f"Report: {rpt['id']} (type={rpt['type']})")
                    if rpt.get("recommendation"):
                        lines.append(f"  Recommendation: {rpt['recommendation']}")
                    lines.append(f"  Created: {rpt.get('createdAt', 'unknown')}")
                    payload_str = json.dumps(rpt.get('payload', {}), ensure_ascii=False)
                    # Cap payload output at 4KB to avoid bloating context
                    if len(payload_str) > 4096:
                        payload_str = payload_str[:4096] + "... [truncated]"
                    lines.append(f"  Payload: {payload_str}")
                    lines.append("")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("query_observability")
    async def query_observability(
        query_type: str,
        query: str,
        source: Optional[str] = None,
        time_range: Optional[str] = None,
    ) -> str:
        """
        Query external observability data.

        Args:
            query_type: 'logs' | 'metrics' | 'events'
            query: Free-form query string
            source: Optional adapter (e.g. 'stripe', 'sentry')
            time_range: Optional range (e.g. '1h', '24h', '7d')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/observability/query",
                    json={
                        "source": source,
                        "queryType": query_type,
                        "query": query,
                        "timeRange": time_range,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json().get("data", {})
                    return f"Observability Result:\n{json.dumps(data, indent=2)}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_harness_timeline")
    async def get_harness_timeline(
        feature_list_id: str,
    ) -> str:
        """
        Get PGE workflow timeline for a feature list.
        Shows all orchestration events (generator_started, completion_submitted, etc.)
        with timestamps, useful for understanding workflow progress and duration.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123def456')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/events/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                events = response.json().get("data", [])
                if not events:
                    return f"No events found for feature list {feature_list_id}."

                lines = [f"PGE Timeline for {feature_list_id} ({len(events)} events):", ""]
                for evt in events:
                    ts = evt.get("createdAt", "unknown")
                    etype = evt.get("eventType", "unknown")
                    sid = evt.get("sessionId", "—")
                    payload = evt.get("payload")
                    payload_str = ""
                    if payload:
                        raw = json.dumps(payload, ensure_ascii=False)
                        # Cap event payload to keep timeline compact
                        if len(raw) > 200:
                            raw = raw[:200] + "..."
                        payload_str = f" | {raw}"
                    lines.append(f"  [{ts}] {etype} (session: {sid}){payload_str}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("delete_feature_list")
    async def delete_feature_list(
        feature_list_id: str,
    ) -> str:
        """
        Soft-delete a feature list and all associated data (items, reports, events, sessions).
        Data is not permanently removed — it is marked as deleted and excluded from queries.

        Args:
            feature_list_id: The feature list ID to delete (e.g. 'fl-abc123def456')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Feature list {feature_list_id} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})
                deleted = data.get("deleted", 0)
                return f"Feature list {feature_list_id} soft-deleted ({deleted} records affected)."
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("delete_harness_report")
    async def delete_harness_report(
        report_id: str,
    ) -> str:
        """
        Soft-delete a harness report.
        Data is not permanently removed — it is marked as deleted and excluded from queries.

        Args:
            report_id: The report ID to delete
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/reports/{report_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Report {report_id} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                return f"Report {report_id} soft-deleted."
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("delete_harness_session")
    async def delete_harness_session(
        session_id: str,
    ) -> str:
        """
        Soft-delete a harness session record.
        Data is not permanently removed — it is marked as deleted and excluded from queries.

        Args:
            session_id: The harness session ID to delete
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Harness session {session_id} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                return f"Harness session {session_id} soft-deleted."
        except Exception as e:
            return f"Error: {str(e)}"

    async def _validate_feature_list(feature_list_id: str) -> str | None:
        """Validate that a feature list exists. Returns error message or None."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 404:
                    return f"Error: feature list '{feature_list_id}' not found."
                if resp.status_code != 200:
                    return f"Error: failed to validate feature list (HTTP {resp.status_code})."
                return None
        except Exception as e:
            return f"Error: failed to validate feature list ({e})."

    async def _get_feature_list_data(feature_list_id: str) -> dict | None:
        """Fetch full feature list data. Returns dict or None on failure."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 200:
                    return resp.json().get("data")
                return None
        except Exception:
            return None

    async def _get_feature_item_data(feature_item_id: str) -> dict | None:
        """Fetch feature item data by finding its parent FL. Returns item dict or None."""
        # Item IDs are formatted as fl-<hex>-<seq>, so the FL ID is everything before the last dash
        parts = feature_item_id.rsplit("-", 1)
        if len(parts) < 2:
            return None
        feature_list_id = parts[0]
        fl_data = await _get_feature_list_data(feature_list_id)
        if not fl_data:
            return None
        for item in fl_data.get("items", []):
            if item.get("id") == feature_item_id:
                return item
        return None

    def _estimate_tokens_from_files(
        file_paths: list[str], project_path: str | None = None
    ) -> dict:
        """
        Estimate token count from a list of file paths (supports glob patterns).
        Returns dict with files, totalBytes, estimatedTokens, budgetClass, suggestions.
        """
        base_dir = Path(project_path) if project_path else Path.cwd()
        resolved_files: list[dict] = []
        total_bytes = 0

        for pattern in file_paths:
            p = Path(pattern)
            if p.is_absolute():
                # Absolute path — use directly or glob
                if "*" in pattern or "?" in pattern or "[" in pattern:
                    for match in Path(p.anchor).glob(str(p.relative_to(p.anchor))):
                        if match.is_file():
                            size = match.stat().st_size
                            resolved_files.append({"path": str(match), "bytes": size})
                            total_bytes += size
                elif p.is_file():
                    size = p.stat().st_size
                    resolved_files.append({"path": str(p), "bytes": size})
                    total_bytes += size
            else:
                # Relative path — resolve against base_dir
                if "*" in pattern or "?" in pattern or "[" in pattern:
                    for match in base_dir.glob(pattern):
                        if match.is_file():
                            size = match.stat().st_size
                            resolved_files.append({"path": str(match), "bytes": size})
                            total_bytes += size
                else:
                    resolved = base_dir / pattern
                    if resolved.is_file():
                        size = resolved.stat().st_size
                        resolved_files.append({"path": str(resolved), "bytes": size})
                        total_bytes += size

        # ~3.5 chars/token, +30K system overhead
        estimated_tokens = int(total_bytes / 3.5) + 30_000

        # T-shirt sizing
        if estimated_tokens < 40_000:
            budget_class = "XS"
            suggestion = "Fits comfortably in a single context window."
        elif estimated_tokens < 80_000:
            budget_class = "S"
            suggestion = "Fits in a single context window with room for reasoning."
        elif estimated_tokens < 150_000:
            budget_class = "M"
            suggestion = "Fills most of a context window. Consider splitting if possible."
        else:
            budget_class = "L"
            suggestion = "Exceeds safe context budget. Must be split into smaller sub-tasks."

        return {
            "files": resolved_files,
            "fileCount": len(resolved_files),
            "totalBytes": total_bytes,
            "estimatedTokens": estimated_tokens,
            "budgetClass": budget_class,
            "suggestion": suggestion,
        }

    @_tool_if("estimate_scope")
    async def estimate_scope(
        file_paths: Optional[list[str]] = None,
        feature_list_id: Optional[str] = None,
        feature_item_id: Optional[str] = None,
        project_path: Optional[str] = None,
    ) -> str:
        """
        Estimate context budget for a set of files, a feature list, or a feature item.
        Helps Planners verify that sub-tasks fit within the target model's context window.

        Args:
            file_paths: Direct list of file paths (supports glob patterns like 'src/**/*.ts').
            feature_list_id: Get scope files from a feature list's scopeFiles field.
            feature_item_id: Get scope files from a feature item's scopeFiles field.
            project_path: Base directory for resolving relative paths. Defaults to cwd.
        """
        resolved_paths: list[str] = []

        if file_paths:
            resolved_paths = file_paths
        elif feature_list_id:
            fl_data = await _get_feature_list_data(feature_list_id)
            if not fl_data:
                return f"Error: feature list '{feature_list_id}' not found."
            scope = fl_data.get("scopeFiles")
            if not scope:
                return f"Feature list '{feature_list_id}' has no scopeFiles defined."
            resolved_paths = scope
        elif feature_item_id:
            item_data = await _get_feature_item_data(feature_item_id)
            if not item_data:
                return f"Error: feature item '{feature_item_id}' not found."
            scope = item_data.get("scopeFiles")
            if not scope:
                return f"Feature item '{feature_item_id}' has no scopeFiles defined."
            resolved_paths = scope
        else:
            return "Error: provide file_paths, feature_list_id, or feature_item_id."

        result = _estimate_tokens_from_files(resolved_paths, project_path)

        lines = [
            f"Scope Estimate ({result['fileCount']} files):",
            f"  Total size: {result['totalBytes']:,} bytes",
            f"  Estimated tokens: {result['estimatedTokens']:,} (incl. 30K system overhead)",
            f"  Budget class: {result['budgetClass']}",
            f"  Suggestion: {result['suggestion']}",
            "",
            "Files:",
        ]
        for f in result["files"][:20]:  # Cap display at 20 files
            lines.append(f"  {f['path']} ({f['bytes']:,} bytes)")
        if result["fileCount"] > 20:
            lines.append(f"  ... and {result['fileCount'] - 20} more")

        return "\n".join(lines)

    @_tool_if("set_budget_class")
    async def set_budget_class(
        budget_class: str,
        feature_list_id: Optional[str] = None,
        feature_item_id: Optional[str] = None,
    ) -> str:
        """
        Set the budget class (context size category) for a feature list or feature item.

        Args:
            budget_class: XS | S | M | L
            feature_list_id: Set on a feature list.
            feature_item_id: Set on a feature item.
        """
        valid = {"XS", "S", "M", "L"}
        if budget_class not in valid:
            return f"Error: budget_class must be one of: {', '.join(sorted(valid))}. Got: '{budget_class}'"

        if not feature_list_id and not feature_item_id:
            return "Error: provide either feature_list_id or feature_item_id."

        try:
            async with httpx.AsyncClient() as client:
                if feature_list_id:
                    resp = await client.patch(
                        f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/budget-class",
                        json={"budgetClass": budget_class},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 404:
                        return f"Error: feature list '{feature_list_id}' not found."
                    if resp.status_code != 200:
                        return f"Error: HTTP {resp.status_code} - {resp.text}"
                    return f"Budget class set to '{budget_class}' for feature list '{feature_list_id}'."

                if feature_item_id:
                    resp = await client.patch(
                        f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_item_id}/budget-class",
                        json={"budgetClass": budget_class},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 404:
                        return f"Error: feature item '{feature_item_id}' not found."
                    if resp.status_code != 200:
                        return f"Error: HTTP {resp.status_code} - {resp.text}"
                    return f"Budget class set to '{budget_class}' for feature item '{feature_item_id}'."

                return "Error: provide either feature_list_id or feature_item_id."
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("add_dependency")
    async def add_dependency(
        source_type: str,
        source_id: str,
        depends_on_type: str,
        depends_on_id: str,
    ) -> str:
        """
        Declare a dependency between two entities (feature lists or feature items).
        The source entity depends on the target entity — it should not start until the target is done.

        Args:
            source_type: 'feature_list' or 'feature_item' — the entity that has the dependency.
            source_id: ID of the source entity (e.g. 'fl-abc123' or 'fl-abc123-1').
            depends_on_type: 'feature_list' or 'feature_item' — the entity being depended upon.
            depends_on_id: ID of the target entity.
        """
        valid_types = {"feature_list", "feature_item"}
        if source_type not in valid_types:
            return f"Error: source_type must be one of: {', '.join(sorted(valid_types))}. Got: '{source_type}'"
        if depends_on_type not in valid_types:
            return f"Error: depends_on_type must be one of: {', '.join(sorted(valid_types))}. Got: '{depends_on_type}'"
        if source_id == depends_on_id:
            return "Error: an entity cannot depend on itself."

        dep_id = f"dep-{uuid.uuid4().hex[:12]}"
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    json={
                        "id": dep_id,
                        "sourceType": source_type,
                        "sourceId": source_id,
                        "dependsOnType": depends_on_type,
                        "dependsOnId": depends_on_id,
                    },
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 201:
                    return (
                        f"Dependency created!\n\n"
                        f"ID: {dep_id}\n"
                        f"{source_type} '{source_id}' depends on {depends_on_type} '{depends_on_id}'\n"
                        f"Status: pending (auto-resolves when target completes)"
                    )
                else:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_dependencies")
    async def get_dependencies(
        source_type: str,
        source_id: str,
    ) -> str:
        """
        Query dependencies for an entity. Shows what it depends on and whether each is resolved.

        Args:
            source_type: 'feature_list' or 'feature_item'
            source_id: ID of the entity to check dependencies for.
        """
        valid_types = {"feature_list", "feature_item"}
        if source_type not in valid_types:
            return f"Error: source_type must be one of: {', '.join(sorted(valid_types))}. Got: '{source_type}'"

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    params={"sourceType": source_type, "sourceId": source_id},
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code != 200:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"

                deps = resp.json().get("data", [])
                if not deps:
                    return f"No dependencies found for {source_type} '{source_id}'."

                pending = [d for d in deps if d.get("status") == "pending"]
                resolved = [d for d in deps if d.get("status") == "resolved"]

                lines = [f"Dependencies for {source_type} '{source_id}' ({len(deps)} total):"]
                for d in deps:
                    marker = "✓" if d["status"] == "resolved" else "○"
                    lines.append(
                        f"  {marker} depends on {d['dependsOnType']} '{d['dependsOnId']}' ({d['status']})"
                    )
                lines.append(f"\nSummary: {len(resolved)} resolved, {len(pending)} pending")
                if pending:
                    lines.append("⚠ Unresolved dependencies exist — blocked from starting.")
                else:
                    lines.append("✓ All dependencies resolved — ready to proceed.")

                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("validate_decomposition")
    async def validate_decomposition(
        feature_list_id: str,
        project_path: Optional[str] = None,
    ) -> str:
        """
        Validate task decomposition quality before dispatching Generators.
        Checks file conflicts, interface contracts, budget fitness, and assignment coverage.

        Args:
            feature_list_id: The feature list ID to validate.
            project_path: Optional project path for context.
        """
        fl_data = await _get_feature_list_data(feature_list_id)
        if not fl_data:
            return f"Error: feature list '{feature_list_id}' not found."

        items = fl_data.get("items", [])
        if not items:
            return f"Feature list '{feature_list_id}' has no items to validate."

        errors: list[str] = []
        warnings: list[str] = []
        infos: list[str] = []

        # Build dependency graph: item_id → set of item_ids it depends on
        dep_map: dict[str, set[str]] = {}
        try:
            async with httpx.AsyncClient() as client:

                async def _fetch_item_deps(item_id: str) -> tuple[str, set[str]]:
                    resp = await client.get(
                        f"{claude_code_ui_url}/api/internal/harness/dependencies",
                        params={"sourceType": "feature_item", "sourceId": item_id},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 200:
                        deps = resp.json().get("data", [])
                        return item_id, {
                            d["dependsOnId"]
                            for d in deps
                            if d.get("dependsOnType") == "feature_item"
                        }
                    return item_id, set()

                results = await asyncio.gather(
                    *[_fetch_item_deps(item["id"]) for item in items]
                )
                dep_map = dict(results)
        except Exception:
            dep_map = {item["id"]: set() for item in items}

        # Build transitive dependency sets for conflict detection
        item_ids = {item["id"] for item in items}

        def has_dependency_relation(a_id: str, b_id: str) -> bool:
            """Check if a depends on b, or b depends on a (direct only)."""
            return b_id in dep_map.get(a_id, set()) or a_id in dep_map.get(b_id, set())

        # 1. File conflict check: parallel items with overlapping scopeFiles
        items_with_scope = [
            (item["id"], item["name"], set(item.get("scopeFiles") or []))
            for item in items
            if item.get("scopeFiles")
        ]
        for i in range(len(items_with_scope)):
            for j in range(i + 1, len(items_with_scope)):
                a_id, a_name, a_files = items_with_scope[i]
                b_id, b_name, b_files = items_with_scope[j]
                # Only check parallel items (no dependency between them)
                if not has_dependency_relation(a_id, b_id):
                    overlap = a_files & b_files
                    if overlap:
                        overlap_str = ", ".join(sorted(overlap)[:5])
                        if len(overlap) > 5:
                            overlap_str += f" (+{len(overlap) - 5} more)"
                        warnings.append(
                            f"File conflict: parallel items '{a_name}' ({a_id}) and '{b_name}' ({b_id}) "
                            f"share scope files: {overlap_str}"
                        )

        # 2. Interface contract completeness: dependent items should have contracts in briefs
        for item in items:
            item_deps = dep_map.get(item["id"], set())
            if item_deps:
                brief = (item.get("brief") or "").lower()
                if "interface contract" not in brief and "接口契约" not in brief:
                    dep_names = []
                    for dep_id in item_deps:
                        dep_item = next((it for it in items if it["id"] == dep_id), None)
                        dep_names.append(dep_item["name"] if dep_item else dep_id)
                    warnings.append(
                        f"Missing interface contract: '{item['name']}' ({item['id']}) depends on "
                        f"{', '.join(dep_names)} but its brief doesn't mention 'Interface Contract'"
                    )

        # 3. Budget fitness: L → error, M → warning
        for item in items:
            bc = item.get("budgetClass")
            if bc == "L":
                errors.append(
                    f"Budget oversize: '{item['name']}' ({item['id']}) has budget_class=L — "
                    f"must be split into smaller sub-tasks"
                )
            elif bc == "M":
                warnings.append(
                    f"Budget caution: '{item['name']}' ({item['id']}) has budget_class=M — "
                    f"consider splitting if context gets tight"
                )

        # 4. Assignment coverage: if any item is assigned, check all are
        assigned = [it for it in items if it.get("assignedSessionId")]
        unassigned = [it for it in items if not it.get("assignedSessionId")]
        if assigned and unassigned:
            unassigned_names = ", ".join(
                f"'{it['name']}' ({it['id']})" for it in unassigned[:5]
            )
            if len(unassigned) > 5:
                unassigned_names += f" (+{len(unassigned) - 5} more)"
            infos.append(
                f"Partial assignment: {len(assigned)} items assigned, "
                f"{len(unassigned)} unassigned: {unassigned_names}"
            )

        # Build result
        lines = [f"Decomposition Validation for '{fl_data.get('name', feature_list_id)}' ({len(items)} items):", ""]

        if errors:
            lines.append(f"ERRORS ({len(errors)}):")
            for e in errors:
                lines.append(f"  ✗ {e}")
            lines.append("")

        if warnings:
            lines.append(f"WARNINGS ({len(warnings)}):")
            for w in warnings:
                lines.append(f"  ⚠ {w}")
            lines.append("")

        if infos:
            lines.append(f"INFO ({len(infos)}):")
            for info in infos:
                lines.append(f"  ℹ {info}")
            lines.append("")

        # Overall verdict
        if errors:
            verdict = "FAIL — fix errors before dispatching Generators"
        elif warnings:
            verdict = "WARN — review warnings; proceed with caution"
        else:
            verdict = "PASS — decomposition looks good"

        lines.append(f"Result: {verdict}")
        return "\n".join(lines)

    async def _poll_session_id(
        client: httpx.AsyncClient, request_id: str, max_wait: int = 90, interval: int = 2
    ) -> str | None:
        """Poll for sessionId after session creation. Returns session_id or None."""
        waited = 0
        while waited < max_wait:
            await asyncio.sleep(interval)
            waited += interval
            try:
                status_response = await client.get(
                    f"{claude_code_ui_url}/api/internal/sessions/request/{request_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if status_response.status_code == 200:
                    status_data = status_response.json()
                    session_id = status_data.get("sessionId")
                    if session_id:
                        return session_id
            except Exception:
                pass  # Keep polling
        return None

    @_tool_if("create_generator")
    async def create_generator(
        feature_list_id: str,
        task: str,
        assigned_items: Optional[list[str]] = None,
        project_path: Optional[str] = None,
        model: str = "claude-opus-4-6",
        permission_mode: str = "bypass_all",
        parent_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
    ) -> str:
        """
        Create a Generator session with automatic role and feature-list injection.
        Wraps create_session — the Generator receives the full role template automatically.

        Args:
            feature_list_id: Required. The feature list ID to bind (e.g. 'fl-abc123').
            task: Required. Plain-text task description for the Generator.
            assigned_items: Optional list of feature item IDs this Generator should work on.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-6.
            permission_mode: Permission mode. Default: bypass_all.
            parent_session_id: Caller's session ID (for callback). From <session-context>.
            parent_project_path: Caller's project path (for callback). From <session-context>.
        """
        # Validate feature_list_id exists
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()

        # Check FL-level and item-level dependencies (soft check — warning only)
        dep_warnings: list[str] = []
        try:
            async with httpx.AsyncClient() as client:
                # Check FL-level dependencies
                fl_deps_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    params={"sourceType": "feature_list", "sourceId": feature_list_id},
                    headers=get_headers(),
                    timeout=10.0,
                )
                if fl_deps_resp.status_code == 200:
                    fl_deps = fl_deps_resp.json().get("data", [])
                    pending_fl = [d for d in fl_deps if d.get("status") == "pending"]
                    if pending_fl:
                        targets = ", ".join(d["dependsOnId"] for d in pending_fl)
                        dep_warnings.append(
                            f"⚠ FL '{feature_list_id}' has {len(pending_fl)} unresolved FL-level dependency(ies): {targets}"
                        )

                # Check item-level dependencies for assigned items
                if assigned_items:
                    for item_id in assigned_items:
                        item_deps_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/dependencies",
                            params={"sourceType": "feature_item", "sourceId": item_id},
                            headers=get_headers(),
                            timeout=10.0,
                        )
                        if item_deps_resp.status_code == 200:
                            item_deps = item_deps_resp.json().get("data", [])
                            pending_items = [d for d in item_deps if d.get("status") == "pending"]
                            if pending_items:
                                targets = ", ".join(d["dependsOnId"] for d in pending_items)
                                dep_warnings.append(
                                    f"⚠ Item '{item_id}' has {len(pending_items)} unresolved dependency(ies): {targets}"
                                )
        except Exception as e:
            log(f"Warning: dependency check failed: {e}")

        # Fetch FL data for brief injection
        fl_brief = ""
        item_briefs = []
        assigned_items_tag = ""
        try:
            async with httpx.AsyncClient() as client:
                fl_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if fl_resp.status_code == 200:
                    fl_data = fl_resp.json().get("data", {})
                    fl_brief = fl_data.get("brief") or ""

                    if assigned_items:
                        for item in fl_data.get("items", []):
                            if item["id"] in assigned_items and item.get("brief"):
                                item_briefs.append(f"### {item['name']}\n{item['brief']}")
        except Exception as e:
            log(f"Warning: failed to fetch FL data for brief injection: {e}")

        # Build brief injection
        combined_brief = fl_brief
        if item_briefs:
            combined_brief += "\n\n## Item-Specific Context\n" + "\n\n".join(item_briefs)

        brief_text = ""
        if combined_brief.strip():
            brief_text = f"\n<task-brief>\n{combined_brief.strip()}\n</task-brief>\n"

        # Build assigned-items tag
        if assigned_items:
            assigned_items_tag = f"\n<assigned-items>{', '.join(assigned_items)}</assigned-items>\n"

        # Construct initial_message with role tags
        initial_message = (
            f"<role>generator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{brief_text}"
            f"{assigned_items_tag}\n"
            f"{task}"
        )

        # Append parent context if provided
        if parent_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_message(project_path=\"{parent_project_path}\", "
                f"session_id=\"{parent_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json={
                        "projectPath": resolved_project_path,
                        "message": initial_message,
                        "model": model,
                        "permissionPolicy": {"mode": permission_mode},
                        "fromProjectPath": os.getcwd(),
                    },
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Generator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                # Poll for session ID if not immediately available
                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                # Assign items to this Generator session (best-effort)
                if session_id and assigned_items:
                    for item_id in assigned_items:
                        try:
                            await client.patch(
                                f"{claude_code_ui_url}/api/internal/harness/feature-items/{item_id}/assign",
                                json={"sessionId": session_id},
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass  # Best-effort assignment

                assigned_info = ""
                if assigned_items:
                    assigned_info = f"\nAssigned Items: {', '.join(assigned_items)}"

                dep_warning_text = ""
                if dep_warnings:
                    dep_warning_text = "\n\nDependency Warnings:\n" + "\n".join(dep_warnings)

                return (
                    f"Generator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}"
                    f"{assigned_info}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                    f"{dep_warning_text}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("create_evaluator")
    async def create_evaluator(
        feature_list_id: str,
        generator_session_id: str,
        task: Optional[str] = None,
        project_path: Optional[str] = None,
        model: str = "claude-opus-4-6",
        permission_mode: str = "bypass_all",
        parent_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
    ) -> str:
        """
        Create an Evaluator session with automatic role, feature-list, and generator-session injection.
        Wraps create_session — the Evaluator receives the full role template automatically.

        Args:
            feature_list_id: Required. The feature list ID to bind (e.g. 'fl-abc123').
            generator_session_id: Required. The Generator session ID to review.
            task: Optional extra review instructions. Defaults to standard review prompt.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-6.
            permission_mode: Permission mode. Default: bypass_all (Evaluator has full access).
            parent_session_id: Caller's session ID (for callback). From <session-context>.
            parent_project_path: Caller's project path (for callback). From <session-context>.
        """
        # Validate feature_list_id exists
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()
        resolved_task = task or "请评审 Generator 的实现。"

        # Construct initial_message with role tags
        initial_message = (
            f"<role>evaluator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"<generator-session>{generator_session_id}</generator-session>\n\n"
            f"{resolved_task}"
        )

        # Append parent context if provided
        if parent_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_message(project_path=\"{parent_project_path}\", "
                f"session_id=\"{parent_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json={
                        "projectPath": resolved_project_path,
                        "message": initial_message,
                        "model": model,
                        "permissionPolicy": {"mode": permission_mode},
                        "fromProjectPath": os.getcwd(),
                    },
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Evaluator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                # Poll for session ID if not immediately available
                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                return (
                    f"Evaluator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}\n"
                    f"Generator: {generator_session_id}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    @_tool_if("get_pge_summary")
    async def get_pge_summary(
        feature_list_id: str,
    ) -> str:
        """
        Get PGE cycle summary: duration, iteration count, outcome, issue distribution.
        Call after evaluation is complete to get a full picture of the PGE cycle.

        Args:
            feature_list_id: The feature list ID (e.g. fl-abc123)
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/summary",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Feature list {feature_list_id} not found."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})

                # Check if cycle is still in progress
                if not data.get("cycleEndedAt"):
                    return "PGE cycle is still in progress."

                # Format duration
                duration_ms = data.get("cycleDurationMs")
                if duration_ms is not None:
                    total_secs = int(duration_ms / 1000)
                    hours, remainder = divmod(total_secs, 3600)
                    minutes, seconds = divmod(remainder, 60)
                    if hours > 0:
                        duration_str = f"{hours}h {minutes}m"
                    elif minutes > 0:
                        duration_str = f"{minutes}m {seconds}s"
                    else:
                        duration_str = f"{seconds}s"
                else:
                    duration_str = "unknown"

                iteration_count = data.get("iterationCount", 0)
                outcome = data.get("outcome", "unknown")
                fs = data.get("featureStats", {})
                ei = data.get("evaluatorIssues", {})

                outcome_icon = {"approve": "✅", "require_fix": "⚠️", "human_review": "👁"}.get(
                    outcome, "—"
                )

                return (
                    f"PGE Cycle Summary ({feature_list_id})\n"
                    f"Duration: {duration_str} ({iteration_count} iteration{'s' if iteration_count != 1 else ''})\n"
                    f"Outcome: {outcome} {outcome_icon}\n"
                    f"Features: {fs.get('completed', 0)}/{fs.get('total', 0)} completed\n"
                    f"Evaluator Issues: {ei.get('high', 0)} high, {ei.get('medium', 0)} medium, {ei.get('low', 0)} low"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    log("Harness tools registered successfully")
