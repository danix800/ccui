"""
Session Management MCP Tools

Provides tools for managing Claude Code UI projects and sessions:
- List/add/delete projects
- List/create/delete sessions
- Send messages, abort sessions, get messages
- Check session creation status

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import os
import re
import json
import asyncio
import httpx
from typing import Optional


def _path_to_project_name(project_path: str) -> str:
    """Convert a project path to encoded project name matching backend convention.

    Replaces all of: / \\ : whitespace ~ _ . with hyphens.
    Must stay in sync with the backend regex in server/projects/management.ts.
    """
    return re.sub(r'[\\/:\s~_.]', '-', project_path)


def get_tools(url, headers_fn, log_fn, from_project_path: str) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def list_projects() -> str:
        """
        List all projects available in Claude Code UI.

        Returns project names, paths, and session counts.
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/projects",
                    headers=headers_fn(),
                    timeout=30.0
                )

                if response.status_code == 200:
                    projects = response.json()
                    # Format output — compact one-line per project
                    result = []
                    for p in projects:
                        name = p.get('displayName') or p.get('name', 'Unknown')
                        path = p.get('fullPath') or p.get('path', '')
                        session_count = len(p.get('sessions', []))
                        result.append(f"- {name} ({path}) [{session_count} sessions]")

                    if result:
                        return f"Found {len(projects)} projects:\n" + "\n".join(result)
                    else:
                        return "No projects found."
                else:
                    return f"Error fetching projects: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def list_sessions(project_path: str) -> str:
        """
        List all sessions for a specific project.

        Args:
            project_path: The full path to the project directory
        """
        project_name = _path_to_project_name(project_path)
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/projects/{project_name}/sessions",
                    headers=headers_fn(),
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    sessions = data.get('sessions', [])

                    result = []
                    for s in sessions:
                        session_id = s.get('id', 'Unknown')
                        summary = s.get('summary', 'No summary')
                        created = s.get('createdAt', 'Unknown')
                        # Compact one-line format
                        result.append(f"- `{session_id}` — {summary} ({created})")

                    if result:
                        return f"Found {len(sessions)} sessions:\n" + "\n".join(result)
                    else:
                        return f"No sessions found for project {project_name}."
                else:
                    return f"Error fetching sessions: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_active_sessions() -> str:
        """
        Get all currently active sessions across all projects.

        Shows running sessions and their status.
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/active-sessions",
                    headers=headers_fn(),
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    # Support both old array format and new object format
                    if isinstance(data, list):
                        sessions = data
                    else:
                        sessions = data.get('sessions', [])

                    if not sessions:
                        return "No active sessions currently running."

                    result = []
                    for s in sessions:
                        key = s.get('key', 'Unknown')
                        session_id = s.get('sessionId', '')
                        status = s.get('status', 'Unknown')
                        project = s.get('projectPath', 'Unknown')
                        # Compact one-line format
                        result.append(f"- [{status}] `{session_id}` ({key}) — {project}")

                    return f"Active sessions ({len(sessions)}):\n" + "\n".join(result)
                else:
                    return f"Error fetching active sessions: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def create_session(
        project_path: str,
        initial_message: str,
        model: Optional[str] = "claude-sonnet-4-6",
        provider: Optional[str] = "claude",
        permission_mode: Optional[str] = "auto_safe",
        enable_permission_hook: Optional[bool] = False,
        wait_for_session_id: Optional[bool] = True,
        parent_app_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
        linked_session_ids: Optional[list] = None,
    ) -> str:
        """
        Create a new session and send an initial message.

        IMPORTANT — parent-child callback: to let the child session reply back
        via send_msg, you MUST pass parent_app_session_id and parent_project_path.
        Get YOUR values from <session-context> in your system prompt:
          parent_app_session_id  <- <app-session-id>
          parent_project_path <- <project-path>

        Args:
            project_path: Full path to the project directory for the NEW session
            initial_message: The task/message to send to the session
            model: Model to use (default: claude-sonnet-4-6)
            provider: 'claude' (default) | 'cursor' | 'codex' | 'opencode'
            permission_mode: 'auto_safe' (default) | 'manual' | 'bypass_all'
            enable_permission_hook: Enable PermissionRequest hook (default: False)
            wait_for_session_id: Poll until sessionId is available (default: True)
            parent_app_session_id: YOUR app-session-id (from <session-context>). Required for child to reply.
            parent_project_path: YOUR project-path (from <session-context>). Required for child to reply.
            linked_session_ids: Optional list of app-session-ids to link for cross-session
                knowledge sharing. The new session's first turn will have access to
                session-scoped knowledge from these sessions. Bidirectional links are created.
        """
        try:
            # Append parent session context and reply instructions to initial_message
            final_message = initial_message
            if parent_app_session_id and parent_project_path:
                # Validate parent_app_session_id: must start with "app-" followed by alphanumeric/hyphen chars
                # Accepts multiple ID formats: app-{uuid}, app-{timestamp}-{random}, app-{hex}
                if not re.match(
                    r'^app-[a-z0-9-]+$',
                    parent_app_session_id,
                ) or len(parent_app_session_id) < 10 or len(parent_app_session_id) > 80:
                    raise ValueError(
                        f"Invalid parent_app_session_id format: {parent_app_session_id}. Expected: app-<identifier>"
                    )

                # Sanitize parent_project_path: strip newlines, reject markdown/HTML injection
                parent_project_path = parent_project_path.strip().replace('\n', '').replace('\r', '')
                if any(c in parent_project_path for c in ['`', '<', '>', '#', '*']):
                    raise ValueError(
                        f"Invalid parent_project_path: contains disallowed characters"
                    )

                parent_context = (
                    "\n<system-reminder>\n"
                    f"<!-- session-identity:parent session={parent_app_session_id} project={parent_project_path} -->\n"
                    f"When done, reply via send_msg(project_path=\"{parent_project_path}\", app_session_id=\"{parent_app_session_id}\", message=<summary>).\n"
                    "</system-reminder>"
                )
                final_message = initial_message + parent_context

            async with httpx.AsyncClient() as client:
                # Step 1: Start session creation (returns immediately with requestId)
                response = await client.post(
                    f"{url}/api/internal/sessions/create",
                    headers=headers_fn(),
                    json={
                        "projectPath": project_path,
                        "message": final_message,
                        "model": model,
                        "provider": provider,
                        "permissionPolicy": {"mode": permission_mode},
                        "enablePermissionHook": enable_permission_hook,
                        "fromProjectPath": from_project_path,
                        "parentSessionId": parent_app_session_id or None,
                        "fromSessionId": os.environ.get("APP_SESSION_ID", "") or None,
                        "linkedSessionIds": linked_session_ids or None,
                    },
                    timeout=30.0
                )

                if response.status_code != 200:
                    return f"Error creating session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get('requestId')
                session_id = data.get('sessionId')  # May be set if resuming

                if not request_id:
                    return f"Error: No requestId returned from server"

                hook_note = "\nPermission Hook: Enabled (use get_pending_permissions to monitor)" if enable_permission_hook else ""

                # If we already have a sessionId (resuming) or don't want to wait
                if session_id or not wait_for_session_id:
                    return f"Session creation started!\n\nRequest ID: {request_id}\nSession ID: {session_id or 'pending'}\nProject: {project_path}{hook_note}\nInitial message sent: {initial_message[:100]}..."

                # Step 2: Poll for sessionId (max 90 seconds, check every 2 seconds)
                max_wait = 90
                interval = 2
                waited = 0

                while waited < max_wait:
                    await asyncio.sleep(interval)
                    waited += interval

                    # Check request status
                    status_response = await client.get(
                        f"{url}/api/internal/sessions/request/{request_id}",
                        headers=headers_fn(),
                        timeout=10.0
                    )

                    if status_response.status_code == 200:
                        status_data = status_response.json()
                        session_id = status_data.get('sessionId')
                        status = status_data.get('status')
                        error = status_data.get('error')

                        if error:
                            return f"Session creation failed!\n\nRequest ID: {request_id}\nError: {error}\nProject: {project_path}"

                        if session_id:
                            return f"Session created successfully!\n\nSession ID: {session_id}\nRequest ID: {request_id}\nProject: {project_path}{hook_note}\nStatus: {status}\nInitial message sent: {initial_message[:100]}..."

            # Timeout - return with pending status
            return f"Session creation in progress (timeout waiting for sessionId).\n\nRequest ID: {request_id}\nProject: {project_path}{hook_note}\nUse get_session_by_request to check status later.\nInitial message sent: {initial_message[:100]}..."

        except Exception as e:
            return f"Error: {str(e)}"

    async def get_session_by_request(request_id: str) -> str:
        """
        Get session information by request ID.

        Use this to check the status of a session creation request.

        Args:
            request_id: The request ID returned from create_session
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/sessions/request/{request_id}",
                    headers=headers_fn(),
                    timeout=10.0
                )

                if response.status_code == 200:
                    data = response.json()
                    session_id = data.get('sessionId', 'pending')
                    status = data.get('status', 'unknown')
                    project_path = data.get('projectPath', 'unknown')
                    error = data.get('error')

                    result = f"Request ID: {request_id}\nSession ID: {session_id}\nStatus: {status}\nProject: {project_path}"
                    if error:
                        result += f"\nError: {error}"
                    return result
                elif response.status_code == 404:
                    return f"Request {request_id} not found or expired."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def send_message(
        project_path: str,
        app_session_id: str,
        message: str,
        permission_mode: Optional[str] = None
    ) -> str:
        """
        Send a message to an existing session.

        Common use: child sessions reply to their parent using the app_session_id
        and project_path from the parent identity injected in the initial message.

        Args:
            project_path: Target session's project path
            app_session_id: Target session's app-session-id
            message: The message to send
            permission_mode: Optional override: auto_safe | manual | bypass_all
        """
        try:
            async with httpx.AsyncClient() as client:
                payload = {
                    "projectPath": project_path,
                    "message": message,
                    "fromProjectPath": from_project_path,
                    "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
                }
                if permission_mode:
                    payload["permissionMode"] = permission_mode

                response = await client.post(
                    f"{url}/api/internal/sessions/{app_session_id}/message",
                    headers=headers_fn(),
                    json=payload,
                    timeout=60.0
                )

                if response.status_code == 200:
                    return f"Message sent to session {app_session_id[:12]}..."
                else:
                    return f"Error sending message: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def abort_session(app_session_id: str) -> str:
        """
        Abort a running session.

        Args:
            app_session_id: The app session ID to abort
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/sessions/{app_session_id}/abort",
                    headers=headers_fn(),
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    if data.get('success'):
                        return f"Session {app_session_id[:12]}... aborted successfully."
                    else:
                        return f"Session {app_session_id[:12]}... not found or already completed."
                else:
                    return f"Error aborting session: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_session_messages(
        project_path: str,
        app_session_id: str,
        limit: int = 10,
        offset: int = 0,
        max_chars: int = 1000,
        direction: str = "desc",
        conversation_only: bool = True
    ) -> str:
        """
        Get recent messages from a session.

        Args:
            project_path: The full path to the project directory
            app_session_id: The app session ID
            limit: Maximum number of messages to return (default: 10)
            offset: Number of messages to skip from the end (default: 0, most recent)
            max_chars: Maximum characters per message (default: 1000, 0 for no truncation)
            direction: Page direction - "desc" (default) fetches from the newest end, "asc" fetches from the oldest end. Messages within a page are always in chronological order.
            conversation_only: If True (default), only return user/assistant messages. Set False to include internal messages (queue-operation, last-prompt, etc.)
        """
        project_name = _path_to_project_name(project_path)
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/projects/{project_name}/sessions/{app_session_id}/messages",
                    headers=headers_fn(),
                    params={"limit": limit, "offset": offset, "direction": direction, "conversationOnly": str(conversation_only).lower()},
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    messages = data.get('messages', [])
                    total = data.get('total', len(messages))
                    has_more = data.get('hasMore', False)

                    result = []
                    for m in messages:
                        content = m.get('message', {}).get('content', '')
                        role = m.get('message', {}).get('role', 'unknown')
                        if isinstance(content, list):
                            parts = []
                            # For tool results, use a smaller limit (1/5 of max_chars, min 200)
                            tool_result_limit = max(200, max_chars // 5) if max_chars > 0 else 0
                            for c in content:
                                if c.get('type') == 'text':
                                    parts.append(c.get('text', ''))
                                elif c.get('type') == 'tool_use':
                                    parts.append(f"[Tool: {c.get('name', '?')}]")
                                elif c.get('type') == 'tool_result':
                                    tool_content = c.get('content', '')
                                    if isinstance(tool_content, list):
                                        tool_content = ' '.join(
                                            t.get('text', '') for t in tool_content if t.get('type') == 'text'
                                        )
                                    if tool_result_limit > 0 and len(str(tool_content)) > tool_result_limit:
                                        tool_content = str(tool_content)[:tool_result_limit] + "..."
                                    parts.append(f"[Result: {tool_content}]")
                            content = ' '.join(parts)

                        # Truncate long messages (0 = no truncation)
                        if max_chars > 0 and len(content) > max_chars:
                            content = content[:max_chars] + "..."

                        result.append(f"**{role}**: {content}")

                    if result:
                        header = f"Messages ({total} total"
                        if has_more:
                            header += f", offset={offset}"
                        header += "):"
                        return header + "\n\n" + "\n\n".join(result)
                    else:
                        return "No messages found."
                else:
                    return f"Error fetching messages: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def delete_session(project_path: str, session_id: str) -> str:
        """
        Delete a session from a project.

        Args:
            project_path: The full path to the project directory
            session_id: The session ID to delete
        """
        project_name = _path_to_project_name(project_path)
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{url}/api/internal/projects/{project_name}/sessions/{session_id}",
                    headers=headers_fn(),
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    if data.get('success'):
                        return f"Session {session_id[:12]}... deleted successfully."
                    else:
                        return f"Failed to delete session: {data.get('message', 'Unknown error')}"
                else:
                    return f"Error deleting session: HTTP {response.status_code}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def delete_project(project_path: str, force: bool = False) -> str:
        """
        Delete a project from Claude Code UI.

        Args:
            project_path: The full path to the project directory
            force: If True, delete project even if it has sessions (default: False)
        """
        project_name = _path_to_project_name(project_path)
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{url}/api/internal/projects/{project_name}",
                    headers=headers_fn(),
                    params={"force": "true" if force else "false"},
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    if data.get('success'):
                        return f"Project {project_name} deleted successfully."
                    else:
                        return f"Failed to delete project: {data.get('message', 'Unknown error')}"
                else:
                    error_msg = response.json().get('error', response.text) if response.text else f"HTTP {response.status_code}"
                    return f"Error deleting project: {error_msg}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def add_project(project_path: str) -> str:
        """
        Add a new project to Claude Code UI by its path.

        Args:
            project_path: The full path to the project directory (e.g., "/Users/xxx/my-project")
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/projects/add",
                    headers=headers_fn(),
                    json={"path": project_path},
                    timeout=30.0
                )

                if response.status_code == 200:
                    data = response.json()
                    if data.get('success'):
                        project_name = data.get('projectName', 'Unknown')
                        return f"Project added successfully!\n\nPath: {project_path}\nEncoded Name: {project_name}"
                    else:
                        return f"Failed to add project: {data.get('message', 'Unknown error')}"
                else:
                    error_msg = response.json().get('error', response.text) if response.text else f"HTTP {response.status_code}"
                    return f"Error adding project: {error_msg}"
        except Exception as e:
            return f"Error: {str(e)}"

    return {
        "list_projs": list_projects,
        "sessions": list_sessions,
        "active_sessions": get_active_sessions,
        "new_session": create_session,
        "session_by_req": get_session_by_request,
        "send_msg": send_message,
        "abort": abort_session,
        "session_msgs": get_session_messages,
        "del_session": delete_session,
        "del_proj": delete_project,
        "add_proj": add_project,
    }


def register(mcp_instance, url, headers_fn, log_fn, from_project_path: str):
    """Backward compat: register tools with MCP."""
    log_fn("session_tools.py registering session management tools...")
    tools = get_tools(url, headers_fn, log_fn, from_project_path)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("session_tools.py done — 11 session management tools registered")
