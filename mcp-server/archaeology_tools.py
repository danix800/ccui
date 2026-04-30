"""
Archaeology MCP Tools

Provides tools for knowledge extraction from historical sessions:
- Get pending sessions with unprocessed messages
- Fetch unprocessed messages from a session
- Mark extraction progress

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import re
import json
import httpx
from typing import Optional


def _path_to_project_name(project_path: str) -> str:
    """Convert a project path to encoded project name matching backend convention.

    Replaces all of: / \\ : whitespace ~ _ . with hyphens.
    Must stay in sync with the backend regex in server/projects/management.ts.
    """
    return re.sub(r'[\\/:\s~_.]', '-', project_path)


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def archaeology_get_pending_sessions(
        project_path: str,
        limit: int = 20,
    ) -> str:
        """
        Get sessions with unprocessed messages for knowledge extraction.

        Args:
            project_path: Full path to the project directory
            limit: Max sessions to return (default 20)
        """
        try:
            project_name = _path_to_project_name(project_path)
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/knowledge/archaeology/pending",
                    params={"projectName": project_name, "limit": str(limit)},
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    sessions = data.get("sessions", [])
                    if not sessions:
                        return "No pending sessions found for archaeology extraction."

                    lines = [f"Found {len(sessions)} pending sessions:\n"]
                    for s in sessions:
                        topic = s.get("topic")
                        topic_line = f"\n  Topic: {topic}" if topic else ""
                        lines.append(
                            f"- Session {s['sessionId']}: "
                            f"{s['unprocessedCount']} unprocessed messages "
                            f"(total: {s['totalMessages']}, processed: {s['processedUpTo']})"
                            f"{topic_line}"
                        )
                    return "\n".join(lines)
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error fetching pending sessions: {str(e)}"

    async def archaeology_get_unprocessed_messages(
        session_id: str,
        project_path: str,
        limit: int | None = 20,
        offset: int | None = None,
    ) -> str:
        """
        Get unprocessed messages from a session for knowledge extraction.
        Each message includes a cursor for incremental progress tracking.

        Args:
            session_id: Session ID to read from
            project_path: Full path to the project directory
            limit: Max messages to return (default: all)
            offset: Skip N messages before returning (default: 0)
        """
        try:
            project_name = _path_to_project_name(project_path)
            params: dict[str, str] = {"projectName": project_name}
            if limit is not None:
                params["limit"] = str(limit)
            if offset is not None:
                params["offset"] = str(offset)

            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/knowledge/archaeology/sessions/{session_id}/unprocessed",
                    params=params,
                    headers=headers_fn(),
                    timeout=60.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    messages = data.get("messages", [])
                    stats = data.get("stats", {})
                    filtered_total = data.get("filteredTotal", 0)
                    returned_count = data.get("returnedCount", 0)
                    has_more = data.get("hasMore", False)

                    if not messages:
                        return f"No unprocessed messages for session {session_id}."

                    lines = [
                        f"Session {session_id}: {filtered_total} filtered messages "
                        f"(raw total: {data.get('total', 0)})",
                        f"Stats: {stats.get('userCount', 0)} user, "
                        f"{stats.get('assistantCount', 0)} assistant, "
                        f"{stats.get('totalChars', 0)} chars, "
                        f"avg {stats.get('avgLength', 0)} chars/msg",
                        f"Showing {returned_count} of {filtered_total} (hasMore: {has_more})\n",
                    ]

                    for msg in messages:
                        role = msg.get("role", "unknown")
                        content = msg.get("content", "")
                        cursor = msg.get("cursor", "")
                        # Truncate very long messages for readability
                        if isinstance(content, str) and len(content) > 1000:
                            content = content[:1000] + "... [truncated]"
                        lines.append(f"[cursor:{cursor}][{role}]: {content}\n")

                    return "\n".join(lines)
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error fetching unprocessed messages: {str(e)}"

    async def archaeology_mark_processed(
        session_id: str,
        project_path: str,
        cursor: int,
        extracted_count: int = 0,
        skipped_count: int = 0,
    ) -> str:
        """
        Mark extraction progress for a session. Pass cursor from the last processed message.

        Args:
            session_id: Session ID that was processed
            project_path: Full path to the project directory
            cursor: Cursor from the last processed message
            extracted_count: Number of entries extracted this batch
            skipped_count: Number of candidates skipped
        """
        try:
            project_name = _path_to_project_name(project_path)
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/knowledge/archaeology/sessions/{session_id}/mark-processed",
                    json={
                        "projectName": project_name,
                        "cursor": cursor,
                        "extractedCount": extracted_count,
                        "skippedCount": skipped_count,
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return (
                        f"Marked session {session_id} progress at cursor {cursor}. "
                        f"Extracted: {extracted_count}, Skipped: {skipped_count}."
                    )
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error marking progress: {str(e)}"

    return {
        "archaeology_get_pending_sessions": archaeology_get_pending_sessions,
        "archaeology_get_unprocessed_messages": archaeology_get_unprocessed_messages,
        "archaeology_mark_processed": archaeology_mark_processed,
    }


def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("archaeology_tools.py registering archaeology tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("archaeology_tools.py done — 3 archaeology tools registered")
