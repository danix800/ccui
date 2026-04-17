"""Harness Engineering MCP tools — feature list management and report storage."""

import json
import uuid
from typing import Optional

import httpx


def register_harness_tools(mcp, claude_code_ui_url: str, get_headers, log):
    """Register all harness MCP tools on the given MCP server instance."""

    log("Registering harness tools...")

    @mcp.tool()
    async def create_feature_list(
        session_id: str,
        features: list[dict],
        project_path: Optional[str] = None,
    ) -> str:
        """
        Create a feature list to track implementation progress.
        Each feature becomes a trackable item (pending → in_progress → completed).

        Args:
            session_id: YOUR (Planner's) session ID, not the Generator's.
            features: List of dicts with 'name' (required), 'description', 'acceptance_criteria'
            project_path: Optional project path for context
        """
        try:
            list_id = f"fl-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists",
                    json={
                        "id": list_id,
                        "sessionId": session_id,
                        "projectPath": project_path,
                        "features": features,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    data = response.json().get("data", {})
                    item_count = len(data.get("items", []))
                    return f"Feature list created!\n\nList ID: {list_id}\nSession: {session_id}\nFeatures: {item_count} items\n\nUse get_feature_list or get_feature_stats to check progress."
                else:
                    return f"Error creating feature list: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def update_feature(
        feature_id: str,
        status: str,
        notes: Optional[str] = None,
    ) -> str:
        """
        Update feature item status. Don't declare task complete while features are 'pending'.

        Args:
            feature_id: Feature item ID (e.g. 'fl-abc123-1')
            status: pending | in_progress | completed | blocked | skipped
            notes: Optional status change explanation
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.put(
                    f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_id}",
                    json={"status": status, "notes": notes},
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Feature {feature_id} updated to '{status}'."
                elif response.status_code == 404:
                    return f"Feature {feature_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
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

    @mcp.tool()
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

    @mcp.tool()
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
                    return f"Completion submitted!\n\nReport ID: {report_id}\nSession: {session_id}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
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
                    return f"Evaluation submitted!\n\nReport ID: {report_id}\nRecommendation: {recommendation}\nGenerator Session: {related_session_id}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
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
                    lines.append(f"  Payload: {json.dumps(rpt.get('payload', {}), indent=2)}")
                    lines.append("")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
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

    @mcp.tool()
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
                    payload_str = f" | {json.dumps(payload)}" if payload else ""
                    lines.append(f"  [{ts}] {etype} (session: {sid}){payload_str}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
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

    @mcp.tool()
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

    @mcp.tool()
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

    log("Harness tools registered successfully")
