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
        Create a structured feature list for a session to track implementation progress.

        Each feature becomes a trackable item with status (pending → in_progress → completed).
        Use this before starting a Generator session to define what needs to be built.

        Args:
            session_id: The Planner's own session ID (the creator/owner of this feature list).
                        This is YOUR session ID — NOT the Generator's session ID (which doesn't
                        exist yet at the time you create the feature list).
            features: List of features, each with 'name' (required), 'description', 'acceptance_criteria'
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
        Update the status of a feature item.

        Call this as you complete each feature to track progress.
        IMPORTANT: Do not declare your task complete while any features are still 'pending'.

        Args:
            feature_id: The feature item ID (e.g., 'fl-abc123-1')
            status: New status — one of: pending, in_progress, completed, blocked, skipped
            notes: Optional notes explaining the status change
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
        session_id: str,
        status: Optional[str] = None,
    ) -> str:
        """
        Get the feature list for a session, optionally filtered by status.

        Use this to review what features are defined and their current status.

        Args:
            session_id: The session ID to look up
            status: Optional filter — pending, in_progress, completed, blocked, skipped
        """
        try:
            async with httpx.AsyncClient() as client:
                url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{session_id}"
                response = await client.get(url, headers=get_headers(), timeout=30.0)
                if response.status_code == 404:
                    return f"No feature list found for session {session_id}."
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
        session_id: str,
    ) -> str:
        """
        Get aggregated statistics for a session's feature list.

        Returns counts by status. Use this to quickly check if all features are done
        before declaring your task complete.

        Args:
            session_id: The session ID to look up
        """
        try:
            async with httpx.AsyncClient() as client:
                # First get the list to find its ID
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
        Submit a completion report when you finish your Generator task.

        The payload should include: taskDescription, acceptanceCriteria, status,
        selfEvaluation (eslint/typecheck/test results), outputs, knownIssues.

        Args:
            session_id: Your session ID (the Generator session)
            payload: Completion data as a JSON object
            feature_list_id: Optional feature list ID to associate with
        """
        try:
            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": session_id,
                        "type": "completion",
                        "payload": payload,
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
        Submit an evaluation report after reviewing a Generator's work.

        Args:
            session_id: Your session ID (the Evaluator session)
            related_session_id: The Generator session ID being evaluated
            payload: Evaluation data (phases 1-3, issues, summary)
            recommendation: One of: approve, require_fix, human_review
            feature_list_id: Optional feature list ID that was verified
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
        Get harness reports (completion or evaluation) for a session.

        Args:
            session_id: The session ID to look up reports for
            type: Optional filter — 'completion' or 'evaluation'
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
        Query external observability data (logs, metrics, events).

        Use this to check runtime behavior, error rates, or external service status
        when implementing or reviewing code.

        Args:
            query_type: Type of query — 'logs', 'metrics', or 'events'
            query: Free-form query string
            source: Optional adapter name (e.g., 'stripe', 'github', 'sentry')
            time_range: Optional time range (e.g., '1h', '24h', '7d')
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

    log("Harness tools registered successfully")
