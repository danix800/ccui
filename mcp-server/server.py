#!/usr/bin/env python3
"""
Claude Code UI MCP Server

Provides tools for external agents (like AI Master) to interact with Claude Code UI:
- List projects and sessions
- Create and manage sessions
- Send messages to sessions
- Monitor execution status via Resources
"""

import os
import re
import sys as _sys
import json
import time as _time
import httpx
from typing import Optional, Union
from mcp.server.fastmcp import FastMCP


def _log(msg: str):
    ts = _time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] [MCP] {msg}"
    print(line, file=_sys.stderr, flush=True)


_log(f"server.py loading (pid={os.getpid()})...")
_log(f"  python: {_sys.executable}")
_log(f"  cwd:    {os.getcwd()}")

# Caller identity: the project path of whoever started this MCP server.
# Used by the backend to determine sender type (master vs session) automatically.
FROM_PROJECT_PATH = os.getcwd()

# Initialize FastMCP server
mcp = FastMCP("claude-code-ui")

# Claude Code UI backend URL (default to localhost:3001)
CLAUDE_CODE_UI_URL = os.environ.get("CLAUDE_CODE_UI_URL", "http://localhost:3001")
_log(f"  CLAUDE_CODE_UI_URL: {CLAUDE_CODE_UI_URL}")

# Auth token for API calls (will be set from environment)
AUTH_TOKEN = os.environ.get("CLAUDE_CODE_UI_TOKEN", "")
_log(f"  AUTH_TOKEN: {'set (' + str(len(AUTH_TOKEN)) + ' chars)' if AUTH_TOKEN else 'NOT SET'}")


def get_headers():
    """Get headers for API calls"""
    headers = {"Content-Type": "application/json"}
    if AUTH_TOKEN:
        headers["Authorization"] = f"Bearer {AUTH_TOKEN}"
    return headers


async def _write_session_refs(session_id: str, entry_ids: list[str], ref_type: str) -> None:
    """Write session knowledge refs to the backend (best-effort)."""
    if not session_id or not entry_ids:
        return
    try:
        async with httpx.AsyncClient() as client:
            await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/session-refs",
                headers=get_headers(),
                json={
                    "sessionId": session_id,
                    "entryIds": entry_ids,
                    "refType": ref_type,
                },
                timeout=10.0,
            )
    except Exception:
        pass  # Best-effort, don't block tool response


def path_to_project_name(project_path: str) -> str:
    """Convert a project path to encoded project name matching backend convention.

    Replaces all of: / \\ : whitespace ~ _ . with hyphens.
    Must stay in sync with the backend regex in server/projects/management.ts.
    """
    return re.sub(r'[\\/:\s~_.]', '-', project_path)


@mcp.tool()
async def list_projects() -> str:
    """
    List all projects available in Claude Code UI.
    Returns project names, paths, and session counts.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                projects = response.json()
                # Format output
                result = []
                for p in projects:
                    name = p.get('displayName') or p.get('name', 'Unknown')
                    path = p.get('fullPath') or p.get('path', '')
                    session_count = len(p.get('sessions', []))
                    encoded_name = p.get('name', '')
                    result.append(f"- **{name}**\n  Path: {path}\n  Encoded Name: {encoded_name}\n  Sessions: {session_count}")

                if result:
                    return f"Found {len(projects)} projects:\n\n" + "\n\n".join(result)
                else:
                    return "No projects found."
            else:
                return f"Error fetching projects: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def list_sessions(project_path: str) -> str:
    """
    List all sessions for a specific project.

    Args:
        project_path: The full path to the project directory
    """
    project_name = path_to_project_name(project_path)
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}/sessions",
                headers=get_headers(),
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
                    # Return full session ID for use in other operations
                    result.append(f"- **ID**: `{session_id}`\n  Summary: {summary}\n  Created: {created}")

                if result:
                    return f"Found {len(sessions)} sessions:\n\n" + "\n\n".join(result)
                else:
                    return f"No sessions found for project {project_name}."
            else:
                return f"Error fetching sessions: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_active_sessions() -> str:
    """
    Get all currently active Claude Code sessions across all projects.
    Shows running sessions and their status.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/active-sessions",
                headers=get_headers(),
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
                    result.append(f"- **{key}**\n  Session ID: {session_id}\n  Status: {status}\n  Project: {project}")

                return f"Active sessions ({len(sessions)}):\n\n" + "\n\n".join(result)
            else:
                return f"Error fetching active sessions: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def create_session(
    project_path: str,
    initial_message: str,
    model: Optional[str] = "claude-sonnet-4-6",
    provider: Optional[str] = "claude",
    permission_mode: Optional[str] = "auto_safe",
    enable_permission_hook: Optional[bool] = False,
    wait_for_session_id: Optional[bool] = True,
    parent_session_id: Optional[str] = None,
    parent_project_path: Optional[str] = None
) -> str:
    """
    Create a new Claude Code session in a project and send an initial message.

    Supports a **parent session callback** pattern: pass `parent_session_id` and
    `parent_project_path` (your own identity from `<session-context>`) so the child
    session receives instructions on how to reply back to you via `send_message`.

    Args:
        project_path: The full path to the project directory
        initial_message: The initial message/task to send to the session
        model: The model to use (default: claude-sonnet-4-6)
        provider: The AI provider to use (default: claude). Options:
            - 'claude': Claude Code CLI (default)
            - 'cursor': Cursor AI
            - 'codex': OpenAI Codex
            - 'opencode': OpenCode
        permission_mode: Permission handling mode:
            - 'auto_safe': Auto-allow read-only operations, auto-deny dangerous (default, recommended)
            - 'manual': All permissions require user approval in UI
            - 'bypass_all': Skip all permission checks (dangerous, not recommended)
        enable_permission_hook: If True, setup PermissionRequest hook for AI Master
            to approve/deny permissions (default: False, not recommended as LLMs can't monitor)
        wait_for_session_id: If True, poll until sessionId is available (default: True)
        parent_session_id: Optional session ID of the parent (caller) session.
            Pass your own app-session-id from <session-context> so the child session
            can send messages back to you via send_message.
        parent_project_path: Optional project path of the parent (caller) session.
            Pass your own project-path from <session-context> so the child session
            knows where to reach you.

    Example (callback pattern)::

        # Parent session spawns a child and expects a reply
        result = await create_session(
            project_path="/path/to/child/project",
            initial_message="Analyze the logs and report findings.",
            parent_session_id="app-<your-session-id>",   # from your <session-context>
            parent_project_path="/path/to/parent/project",
        )
        # The child will call send_message() to reply. The backend automatically
        # determines sender type based on the caller's project path.
    """
    import asyncio

    try:
        # Append parent session context and reply instructions to initial_message
        final_message = initial_message
        if parent_session_id and parent_project_path:
            # Validate parent_session_id: must start with "app-" followed by alphanumeric/hyphen chars
            # Accepts multiple ID formats: app-{uuid}, app-{timestamp}-{random}, app-{hex}
            if not re.match(
                r'^app-[a-z0-9-]+$',
                parent_session_id,
            ) or len(parent_session_id) < 10 or len(parent_session_id) > 80:
                raise ValueError(
                    f"Invalid parent_session_id format: {parent_session_id}. Expected: app-<identifier>"
                )

            # Sanitize parent_project_path: strip newlines, reject markdown/HTML injection
            parent_project_path = parent_project_path.strip().replace('\n', '').replace('\r', '')
            if any(c in parent_project_path for c in ['`', '<', '>', '#', '*']):
                raise ValueError(
                    f"Invalid parent_project_path: contains disallowed characters"
                )

            parent_context = (
                "\n\n<!-- session-identity:parent-start -->\n"
                "\n"
                "---\n"
                "\n"
                "# PARENT SESSION IDENTITY\n"
                "\n"
                "The following is the identity of the parent session (who created this session):\n"
                "\n"
                f"- `parent-session-id`: `{parent_session_id}`\n"
                f"- `parent-project-path`: `{parent_project_path}`\n"
                "\n"
                "When your task is complete, reply to the parent session using the `send_message` MCP tool with these parameters:\n"
                "\n"
                "- `project_path`: use `parent-project-path` above\n"
                "- `session_id`: use `parent-session-id` above\n"
                "- `message`: your result summary\n"
                "\n"
                "Note: Your sender identity is automatically attached by the system.\n"
                "\n"
                "<!-- session-identity:parent-end -->\n"
            )
            final_message = initial_message + parent_context

        async with httpx.AsyncClient() as client:
            # Step 1: Start session creation (returns immediately with requestId)
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/create",
                headers=get_headers(),
                json={
                    "projectPath": project_path,
                    "message": final_message,
                    "model": model,
                    "provider": provider,
                    "permissionPolicy": {"mode": permission_mode},
                    "enablePermissionHook": enable_permission_hook,
                    "fromProjectPath": FROM_PROJECT_PATH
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
                    f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/request/{request_id}",
                    headers=get_headers(),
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


@mcp.tool()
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
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/request/{request_id}",
                headers=get_headers(),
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


@mcp.tool()
async def send_message(
    project_path: str,
    session_id: str,
    message: str,
    permission_mode: Optional[str] = None
) -> str:
    """
    Send a message to an existing Claude Code session.

    Args:
        project_path: The full path to the project directory
        session_id: The session ID to send the message to
        message: The message to send
        permission_mode: Optional permission mode to use for this message (auto_safe, manual, bypass_all).
                        If not provided, uses the stored permission policy from session creation.
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "projectPath": project_path,
                "message": message,
                "fromProjectPath": FROM_PROJECT_PATH
            }
            if permission_mode:
                payload["permissionMode"] = permission_mode

            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/{session_id}/message",
                headers=get_headers(),
                json=payload,
                timeout=60.0
            )

            if response.status_code == 200:
                return f"Message sent to session {session_id[:12]}..."
            else:
                return f"Error sending message: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def abort_session(session_id: str) -> str:
    """
    Abort a running Claude Code session.

    Args:
        session_id: The session ID to abort
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/{session_id}/abort",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                if data.get('success'):
                    return f"Session {session_id[:12]}... aborted successfully."
                else:
                    return f"Session {session_id[:12]}... not found or already completed."
            else:
                return f"Error aborting session: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_session_messages(
    project_path: str,
    session_id: str,
    limit: int = 10
) -> str:
    """
    Get recent messages from a Claude Code session.

    Args:
        project_path: The full path to the project directory
        session_id: The session ID
        limit: Maximum number of messages to return (default: 10)
    """
    project_name = path_to_project_name(project_path)
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}/sessions/{session_id}/messages",
                headers=get_headers(),
                params={"limit": limit},
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                messages = data.get('messages', [])

                result = []
                for m in messages[-limit:]:
                    msg_type = m.get('type', 'unknown')
                    content = m.get('message', {}).get('content', '')
                    if isinstance(content, list):
                        content = ' '.join([c.get('text', '') for c in content if c.get('type') == 'text'])

                    # Truncate long messages
                    if len(content) > 200:
                        content = content[:200] + "..."

                    result.append(f"**{msg_type}**: {content}")

                if result:
                    return f"Recent messages ({len(messages)} total):\n\n" + "\n\n".join(result)
                else:
                    return "No messages found."
            else:
                return f"Error fetching messages: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def delete_session(project_path: str, session_id: str) -> str:
    """
    Delete a session from a project.

    Args:
        project_path: The full path to the project directory
        session_id: The session ID to delete
    """
    project_name = path_to_project_name(project_path)
    try:
        async with httpx.AsyncClient() as client:
            response = await client.delete(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}/sessions/{session_id}",
                headers=get_headers(),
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


@mcp.tool()
async def delete_project(project_path: str, force: bool = False) -> str:
    """
    Delete a project from Claude Code UI.

    Args:
        project_path: The full path to the project directory
        force: If True, delete project even if it has sessions (default: False)
    """
    project_name = path_to_project_name(project_path)
    try:
        async with httpx.AsyncClient() as client:
            response = await client.delete(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}",
                headers=get_headers(),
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


@mcp.tool()
async def add_project(project_path: str) -> str:
    """
    Add a new project to Claude Code UI by its path.

    Args:
        project_path: The full path to the project directory (e.g., "/Users/xxx/my-project")
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/add",
                headers=get_headers(),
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


# ============================================================================
# MCP Resources - For monitoring session status
# ============================================================================

@mcp.resource("sessions://active")
async def get_active_sessions_resource() -> str:
    """
    Resource: Currently active Claude Code sessions.

    This resource provides real-time status of all running sessions.
    Clients can read this resource to monitor session states.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/active-sessions",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                sessions = response.json()
                return json.dumps(sessions, indent=2)
            else:
                return json.dumps({"error": f"HTTP {response.status_code}"})
    except Exception as e:
        return json.dumps({"error": str(e)})


@mcp.resource("sessions://{session_id}/status")
async def get_session_status_resource(session_id: str) -> str:
    """
    Resource: Status of a specific session.

    Returns the current status of the specified session including:
    - status: running, waiting_input, completed, failed
    - projectPath: the project this session belongs to
    - lastActivity: timestamp of last activity
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/active-sessions",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                sessions = response.json()
                # Find the specific session
                for s in sessions:
                    if s.get('sessionId') == session_id or s.get('key', '').endswith(session_id):
                        return json.dumps(s, indent=2)
                return json.dumps({"status": "not_found", "sessionId": session_id})
            else:
                return json.dumps({"error": f"HTTP {response.status_code}"})
    except Exception as e:
        return json.dumps({"error": str(e)})


@mcp.resource("sessions://{session_id}/messages")
async def get_session_messages_resource(session_id: str) -> str:
    """
    Resource: Messages from a specific session.

    Returns the recent messages from the session.
    Useful for monitoring what Claude is doing.
    """
    try:
        # We need to find which project this session belongs to
        async with httpx.AsyncClient() as client:
            # First get active sessions to find project
            active_response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/active-sessions",
                headers=get_headers(),
                timeout=30.0
            )

            project_path = None
            if active_response.status_code == 200:
                sessions = active_response.json()
                for s in sessions:
                    if s.get('sessionId') == session_id:
                        project_path = s.get('projectPath')
                        break

            if not project_path:
                return json.dumps({"error": "Session not found or not active"})

            # Convert project path to encoded name
            project_name = path_to_project_name(project_path)

            # Get messages
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}/sessions/{session_id}/messages",
                headers=get_headers(),
                params={"limit": 20},
                timeout=30.0
            )

            if response.status_code == 200:
                return json.dumps(response.json(), indent=2)
            else:
                return json.dumps({"error": f"HTTP {response.status_code}"})
    except Exception as e:
        return json.dumps({"error": str(e)})


# ============================================================================
# Permission Management Tools - For AI Master to approve/deny permissions
# ============================================================================

def get_ai_master_workspace() -> str:
    """Get the AI Master workspace directory."""
    # Try environment variable first
    workspace = os.environ.get("AI_MASTER_WORKSPACE")
    if workspace:
        return workspace

    # Try to derive from CLAUDE_CODE_UI_URL base path
    # Default to a standard location
    return os.path.expanduser("~/.claude-code-ui/ai-master")


@mcp.tool()
async def get_pending_permissions() -> str:
    """
    Get all pending permission requests waiting for approval.

    Returns a list of permission requests that sessions are waiting for.
    Each request includes:
    - request_id: Unique ID to use when responding
    - session_id: The session that made the request
    - tool_name: The tool requesting permission
    - tool_input: The parameters for the tool
    - timestamp: When the request was made
    """
    try:
        workspace = get_ai_master_workspace()
        pending_dir = os.path.join(workspace, "permissions", "pending")

        if not os.path.exists(pending_dir):
            return "No pending permissions. The permissions directory does not exist yet."

        pending_files = [f for f in os.listdir(pending_dir) if f.endswith('.json')]

        if not pending_files:
            return "No pending permission requests."

        requests = []
        for filename in pending_files:
            filepath = os.path.join(pending_dir, filename)
            try:
                with open(filepath, 'r') as f:
                    request = json.load(f)
                    requests.append(request)
            except (json.JSONDecodeError, IOError):
                continue

        # Sort by timestamp (oldest first)
        requests.sort(key=lambda x: x.get('timestamp', 0))

        result = [f"Found {len(requests)} pending permission request(s):\n"]
        for req in requests:
            request_id = req.get('request_id', 'unknown')
            session_id = req.get('session_id', 'unknown')
            tool_name = req.get('tool_name', 'unknown')
            tool_input = req.get('tool_input', {})
            timestamp_iso = req.get('timestamp_iso', 'unknown')

            # Format tool input for display
            if tool_name == 'Bash':
                input_summary = tool_input.get('command', '')[:100]
            elif tool_name in ('Write', 'Edit', 'Read'):
                input_summary = tool_input.get('file_path', '')
            else:
                input_summary = json.dumps(tool_input)[:100]

            result.append(f"""
**Request ID**: `{request_id}`
- Session: `{session_id[:16]}...`
- Tool: `{tool_name}`
- Input: `{input_summary}`
- Time: {timestamp_iso}
""")

        return "\n".join(result)

    except Exception as e:
        return f"Error reading pending permissions: {str(e)}"


@mcp.tool()
async def respond_to_permission(
    request_id: str,
    behavior: str,
    message: Optional[str] = None
) -> str:
    """
    Respond to a pending permission request.

    Args:
        request_id: The unique ID of the permission request (from get_pending_permissions)
        behavior: 'allow' to approve, 'deny' to reject
        message: Optional message explaining the decision (shown to session if denied)
    """
    import time

    if behavior not in ('allow', 'deny'):
        return f"Error: behavior must be 'allow' or 'deny', got '{behavior}'"

    try:
        workspace = get_ai_master_workspace()
        decisions_dir = os.path.join(workspace, "permissions", "decisions")
        os.makedirs(decisions_dir, exist_ok=True)

        decision_file = os.path.join(decisions_dir, f"{request_id}.json")

        decision = {
            "request_id": request_id,
            "behavior": behavior,
            "timestamp": time.time(),
            "timestamp_iso": time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        }

        if message:
            decision["message"] = message

        with open(decision_file, 'w') as f:
            json.dump(decision, f, indent=2)

        action = "approved" if behavior == "allow" else "denied"
        return f"Permission request `{request_id}` has been **{action}**." + (f"\nReason: {message}" if message else "")

    except Exception as e:
        return f"Error writing decision: {str(e)}"


@mcp.resource("permissions://pending")
async def get_pending_permissions_resource() -> str:
    """
    Resource: Pending permission requests.

    This resource provides real-time list of pending permission requests.
    AI Master can monitor this resource to detect when sessions need approval.
    """
    try:
        workspace = get_ai_master_workspace()
        pending_dir = os.path.join(workspace, "permissions", "pending")

        if not os.path.exists(pending_dir):
            return json.dumps({"pending": [], "count": 0})

        pending_files = [f for f in os.listdir(pending_dir) if f.endswith('.json')]

        requests = []
        for filename in pending_files:
            filepath = os.path.join(pending_dir, filename)
            try:
                with open(filepath, 'r') as f:
                    request = json.load(f)
                    requests.append(request)
            except (json.JSONDecodeError, IOError):
                continue

        # Sort by timestamp (oldest first)
        requests.sort(key=lambda x: x.get('timestamp', 0))

        return json.dumps({
            "pending": requests,
            "count": len(requests)
        }, indent=2)

    except Exception as e:
        return json.dumps({"error": str(e)})


@mcp.resource("permissions://latest")
async def get_latest_permission_resource() -> str:
    """
    Resource: Latest pending permission request.

    Quick access to the most recent permission request.
    Useful for monitoring when a new request arrives.
    """
    try:
        workspace = get_ai_master_workspace()
        latest_file = os.path.join(workspace, "permissions", "latest-pending.json")

        if not os.path.exists(latest_file):
            return json.dumps({"latest": None})

        with open(latest_file, 'r') as f:
            request = json.load(f)
            return json.dumps({"latest": request}, indent=2)

    except Exception as e:
        return json.dumps({"error": str(e)})


# ============================================================================
# Cross-Session Coordination - Master Messages
# ============================================================================

@mcp.tool()
async def report_to_master(
    from_session_id: str,
    from_project_path: str,
    type: str,
    summary: str,
    priority: Optional[str] = "normal",
    details: Optional[Union[str, dict]] = None,
    suggested_target: Optional[str] = None,
    progress: Optional[float] = None,
    current_step: Optional[str] = None,
    blockers: Optional[list[str]] = None,
    task_id: Optional[str] = None
) -> str:
    """
    **[DEPRECATED]** Use `send_message` with parent session info instead.
    Child sessions can reply directly to parent sessions via `send_message`
    when created with `parent_session_id` and `parent_project_path`.

    ---

    Report an issue or request coordination from AI Master.
    Use this tool when a child session discovers a problem that needs
    to be handled by another session or requires AI Master's coordination.

    Args:
        from_session_id: The session ID of the reporting session
        from_project_path: The project path of the reporting session
        type: Message type - one of:
            - 'issue_found': Found a bug or problem
            - 'help_needed': Need assistance or guidance
            - 'task_completed': Completed an assigned task
            - 'progress': Progress update with percentage
            - 'status_update': General progress update
            - 'coordination_request': Need coordination with other sessions
        summary: Brief summary of the issue/request (1-2 sentences)
        priority: Priority level - 'low', 'normal', 'high', or 'urgent' (default: 'normal')
        details: Optional additional details - can be a dict or JSON string
        suggested_target: Optional suggested worktree/session to handle this
        progress: Progress percentage as float 0.0 to 1.0 (e.g., 0.5 = 50%)
        current_step: Description of current step being executed
        blockers: List of blockers preventing progress
        task_id: Optional orchestration task ID this report relates to
    """
    try:
        # Parse details if provided - accept both dict and string
        details_obj = {}
        if details:
            if isinstance(details, dict):
                details_obj = details.copy()
            elif isinstance(details, str):
                try:
                    details_obj = json.loads(details)
                except json.JSONDecodeError:
                    details_obj = {"raw": details}
            else:
                details_obj = {"raw": str(details)}

        # Add structured progress fields to details
        if progress is not None:
            details_obj["progress"] = progress
            details_obj["progress_percent"] = f"{int(progress * 100)}%"
        if current_step:
            details_obj["current_step"] = current_step
        if blockers:
            details_obj["blockers"] = blockers
        if task_id:
            details_obj["task_id"] = task_id

        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/master/messages",
                headers=get_headers(),
                json={
                    "fromSessionId": from_session_id,
                    "fromProjectPath": from_project_path,
                    "type": type,
                    "summary": summary,
                    "priority": priority,
                    "details": details_obj if details_obj else None,
                    "suggestedTarget": suggested_target
                },
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                result = f"Message sent to AI Master queue.\n\nMessage ID: {data.get('messageId')}\nType: {type}\nPriority: {priority}\nSummary: {summary}"
                if progress is not None:
                    result += f"\nProgress: {int(progress * 100)}%"
                if current_step:
                    result += f"\nCurrent Step: {current_step}"
                return result
            else:
                return f"Error sending message: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def send_to_ai_master(
    from_session_id: str,
    message: str,
    from_project_path: Optional[str] = None,
    create_if_not_exists: bool = True
) -> str:
    """
    **[DEPRECATED]** Use `send_message` to communicate directly with any session.
    Sessions now have self-awareness and can use `send_message` to reach
    any session by its `app-session-id`.

    ---

    Send a message directly to AI Master for immediate processing.

    Use this when you need AI Master to respond immediately (e.g., asking questions,
    requesting coordination). For status updates that don't need immediate response,
    use report_to_master instead.

    Behavior:
    - If AI Master has an active session: sends message to that session
    - If no active session and create_if_not_exists=True: creates a new AI Master session
    - If no active session and create_if_not_exists=False: returns error

    Args:
        from_session_id: Your session ID (so AI Master knows who sent the message)
        message: The message to send to AI Master
        from_project_path: Your project path (optional, for context)
        create_if_not_exists: Whether to create a new AI Master session if none exists (default: True)

    Returns:
        Status of the message delivery (sent to existing session, created new session, or failed)
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/ai-master/send",
                headers=get_headers(),
                json={
                    "fromSessionId": from_session_id,
                    "fromProjectPath": from_project_path,
                    "message": message,
                    "createIfNotExists": create_if_not_exists
                },
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                action = data.get('action', 'unknown')

                if action == 'sent_to_existing':
                    session_id = data.get('sessionId', 'unknown')
                    return f"Message sent to active AI Master session ({session_id}).\n\nAI Master will process your message and may respond."
                elif action == 'created_new':
                    return f"Created new AI Master session with your message.\n\nAI Master will process your message and may respond."
                elif action == 'no_session':
                    return "No active AI Master session found. Set create_if_not_exists=True to create one."
                else:
                    return f"Message processed: {data.get('message', 'Unknown status')}"
            else:
                return f"Error: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_pending_reports(
    limit: Optional[int] = 50,
    priority: Optional[str] = None,
    type: Optional[str] = None
) -> str:
    """
    **[DEPRECATED]** With the callback pattern, child sessions reply directly
    via `send_message`. Polling is no longer needed.

    ---

    Get pending messages from child sessions (for AI Master to poll).
    AI Master should call this periodically to check for new reports.

    Args:
        limit: Maximum number of messages to return (default: 50)
        priority: Filter by priority ('low', 'normal', 'high', 'urgent')
        type: Filter by message type
    """
    try:
        params = {"limit": limit}
        if priority:
            params["priority"] = priority
        if type:
            params["type"] = type

        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/master/messages/pending",
                headers=get_headers(),
                params=params,
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                count = data.get('count', 0)

                if count == 0:
                    return "No pending messages from child sessions."

                result = f"Found {count} pending message(s):\n\n"
                for msg in data.get('messages', []):
                    result += f"---\n"
                    result += f"ID: {msg['id']}\n"
                    result += f"From: {msg['from_project_path']}\n"
                    result += f"Type: {msg['type']} | Priority: {msg['priority']}\n"
                    result += f"Summary: {msg['summary']}\n"
                    if msg.get('suggested_target'):
                        result += f"Suggested Target: {msg['suggested_target']}\n"
                    result += f"Created: {msg['created_at']}\n"

                return result
            else:
                return f"Error getting messages: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def mark_report_handled(
    message_id: int,
    handled_by: str,
    status: Optional[str] = "handled",
    response: Optional[str] = None
) -> str:
    """
    **[DEPRECATED]** With the callback pattern, message handling is implicit.

    ---

    Mark a message as processed by AI Master.

    Args:
        message_id: The ID of the message to update
        handled_by: The session ID of the handler (AI Master)
        status: New status - 'processing', 'handled', or 'dismissed' (default: 'handled')
        response: Optional response/notes about how this was handled
    """
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.patch(
                f"{CLAUDE_CODE_UI_URL}/api/internal/master/messages/{message_id}",
                headers=get_headers(),
                json={
                    "status": status,
                    "handledBy": handled_by,
                    "response": response
                },
                timeout=30.0
            )

            if resp.status_code == 200:
                return f"Message {message_id} marked as '{status}'."
            elif resp.status_code == 404:
                return f"Message {message_id} not found or already processed."
            else:
                return f"Error updating message: HTTP {resp.status_code} - {resp.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_message_stats() -> str:
    """
    **[DEPRECATED]** With the callback pattern, the message queue is no longer
    the primary communication mechanism.

    ---

    Get statistics about master messages.
    Useful for AI Master to understand the current queue state.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/master/messages/stats",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                stats = data.get('stats', {})

                result = "Message Statistics:\n\n"

                result += "By Status:\n"
                for item in stats.get('byStatus', []):
                    result += f"  - {item['status']}: {item['count']}\n"

                result += "\nPending by Priority:\n"
                for item in stats.get('pendingByPriority', []):
                    result += f"  - {item['priority']}: {item['count']}\n"

                return result
            else:
                return f"Error getting stats: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


# =============================================================================
# Orchestration Task Tools (for AI Master task tracking)
# =============================================================================

@mcp.tool()
async def create_orchestration_task(
    task_id: str,
    title: str,
    description: str = None,
    parent_id: str = None,
    priority: str = "normal",
    phase: int = 1,
    depends_on: list[str] = None,
    project_path: str = None
) -> str:
    """
    Create a new orchestration task for tracking.
    Used by AI Master to decompose and track complex tasks.

    Args:
        task_id: Unique ID for the task (UUID recommended)
        title: Task title
        description: Detailed description
        parent_id: Parent task ID (for subtasks)
        priority: low, normal, high, urgent
        phase: Execution phase number (for parallel planning)
        depends_on: List of task IDs this task depends on
        project_path: Project path where this task will be executed
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "id": task_id,
                "title": title,
                "description": description,
                "parentId": parent_id,
                "priority": priority,
                "phase": phase,
                "dependsOn": depends_on or [],
                "assignedProjectPath": project_path
            }
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/tasks",
                json=payload,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 201:
                return f"Task created: {task_id} - {title}"
            else:
                return f"Error creating task: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def update_orchestration_task(
    task_id: str,
    status: str,
    session_id: str = None,
    result: dict = None,
    error: str = None
) -> str:
    """
    Update an orchestration task's status.

    Args:
        task_id: Task ID to update
        status: New status (pending, in_progress, completed, failed, cancelled)
        session_id: Session ID executing this task (for in_progress)
        result: JSON result data (for completed)
        error: Error message (for failed)
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "status": status,
                "sessionId": session_id,
                "result": result,
                "error": error
            }
            response = await client.put(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/tasks/{task_id}",
                json=payload,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                return f"Task {task_id} updated to: {status}"
            else:
                return f"Error updating task: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def list_orchestration_tasks(
    parent_id: str = None,
    status: str = None,
    phase: int = None,
    top_level_only: bool = False
) -> str:
    """
    List orchestration tasks with optional filters.

    Args:
        parent_id: Filter by parent task ID
        status: Filter by status
        phase: Filter by execution phase
        top_level_only: Only show top-level tasks (no subtasks)
    """
    try:
        async with httpx.AsyncClient() as client:
            params = {}
            if parent_id:
                params["parentId"] = parent_id
            if status:
                params["status"] = status
            if phase is not None:
                params["phase"] = phase
            if top_level_only:
                params["topLevelOnly"] = "true"

            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/tasks",
                params=params,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                tasks = data.get('tasks', [])

                if not tasks:
                    return "No tasks found."

                result = f"Orchestration Tasks ({len(tasks)}):\n\n"
                for task in tasks:
                    status_icon = {
                        'pending': '⏳',
                        'in_progress': '🔄',
                        'completed': '✅',
                        'failed': '❌',
                        'cancelled': '🚫'
                    }.get(task.get('status'), '❓')

                    result += f"{status_icon} [{task['id'][:8]}] {task['title']}\n"
                    result += f"   Phase: {task.get('phase', 1)} | Priority: {task.get('priority', 'normal')} | Status: {task.get('status')}\n"
                    if task.get('assigned_session_id'):
                        result += f"   Session: {task['assigned_session_id'][:8]}...\n"
                    if task.get('depends_on') and len(task['depends_on']) > 0:
                        result += f"   Depends on: {', '.join([d[:8] for d in task['depends_on']])}\n"
                    result += "\n"

                return result
            else:
                return f"Error listing tasks: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_ready_tasks(phase: int = None) -> str:
    """
    Get tasks that are ready to execute (pending with all dependencies met).

    Args:
        phase: Optional phase number to filter by
    """
    try:
        async with httpx.AsyncClient() as client:
            params = {}
            if phase is not None:
                params["phase"] = phase

            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/tasks/ready",
                params=params,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                tasks = data.get('tasks', [])

                if not tasks:
                    return "No tasks ready to execute."

                result = f"Ready Tasks ({len(tasks)}):\n\n"
                for task in tasks:
                    result += f"⏳ [{task['id'][:8]}] {task['title']}\n"
                    result += f"   Phase: {task.get('phase', 1)} | Priority: {task.get('priority', 'normal')}\n"
                    if task.get('assigned_project_path'):
                        result += f"   Project: {task['assigned_project_path']}\n"
                    result += "\n"

                return result
            else:
                return f"Error getting ready tasks: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_orchestration_stats() -> str:
    """
    Get statistics about orchestration tasks.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/stats",
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                stats = data.get('stats', {})

                result = "Orchestration Task Statistics:\n\n"

                result += "By Status:\n"
                for item in stats.get('byStatus', []):
                    status_icon = {
                        'pending': '⏳',
                        'in_progress': '🔄',
                        'completed': '✅',
                        'failed': '❌',
                        'cancelled': '🚫'
                    }.get(item['status'], '❓')
                    result += f"  {status_icon} {item['status']}: {item['count']}\n"

                result += "\nBy Phase and Status:\n"
                current_phase = None
                for item in stats.get('byPhaseAndStatus', []):
                    if item['phase'] != current_phase:
                        current_phase = item['phase']
                        result += f"\n  Phase {current_phase}:\n"
                    result += f"    - {item['status']}: {item['count']}\n"

                return result
            else:
                return f"Error getting stats: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


# =============================================================================
# Session Summary Tool
# =============================================================================

@mcp.tool()
async def set_session_summary(
    session_id: str,
    summary: str
) -> str:
    """
    Set a summary for the current session.
    Call this when completing a task to provide a brief summary of what was accomplished.
    This helps AI Master understand what the session did without reading all messages.

    Args:
        session_id: The session ID to set summary for
        summary: Brief summary of what was accomplished (2-5 sentences)
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/{session_id}/summary",
                json={"summary": summary},
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                return f"Summary set for session {session_id[:8]}..."
            else:
                return f"Error setting summary: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


# ============================================================================
# Archive Tools
# ============================================================================

@mcp.tool()
async def list_archived_sessions(
    project_path: str | None = None,
    page: int = 1,
    limit: int = 20,
) -> str:
    """List archived sessions with optional project filter.

    Args:
        project_path: Filter by project path (optional)
        page: Page number (default: 1)
        limit: Items per page (default: 20)
    """
    offset = (page - 1) * limit
    params = {"limit": str(limit), "offset": str(offset)}
    if project_path:
        params["project_path"] = project_path

    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions",
                headers=get_headers(),
                params=params,
                timeout=30.0,
            )
            if response.status_code != 200:
                return f"Error: {response.status_code} - {response.text}"

            data = response.json()
            sessions = data.get("sessions", [])
            total = data.get("total", 0)

            if not sessions:
                return "No archived sessions found."

            lines = [f"Archived sessions ({total} total, page {page}):\n"]
            for s in sessions:
                title = s.get("title") or "Untitled"
                project = s.get("project_name") or "Unknown"
                branch = s.get("branch_name") or ""
                archived_at = (s.get("archived_at") or "")[:10]
                branch_info = f" [{branch}]" if branch else ""
                lines.append(f"- **{title}** (ID: {s['original_session_id']})")
                lines.append(f"  Project: {project}{branch_info} | Archived: {archived_at}")
                lines.append(f"  Messages: {s.get('message_count', 0)}")
            return "\n".join(lines)
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_archived_session(
    session_id: str,
    page: int = 1,
    limit: int = 50,
) -> str:
    """Get archived session details with messages.

    Args:
        session_id: The original session ID
        page: Message page (default: 1)
        limit: Messages per page (default: 50)
    """
    offset = (page - 1) * limit
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions/{session_id}",
                headers=get_headers(),
                params={"limit": str(limit), "offset": str(offset)},
                timeout=30.0,
            )
            if response.status_code == 404:
                return "Archived session not found."
            if response.status_code != 200:
                return f"Error: {response.status_code} - {response.text}"

            data = response.json()
            session = data["session"]
            messages = data.get("messages", [])

            lines = [
                f"# {session.get('title') or 'Untitled Session'}",
                f"Project: {session.get('project_name')} | Branch: {session.get('branch_name') or 'N/A'}",
                f"Model: {session.get('model') or 'N/A'} | Messages: {data.get('total', 0)}",
                f"Created: {(session.get('created_at') or '')[:19]} | Archived: {(session.get('archived_at') or '')[:19]}",
                f"\n---\n",
            ]

            for msg in messages:
                role = msg.get("role", "unknown")
                content = msg.get("content") or ""
                if content and len(content) > 500:
                    content = content[:500] + "..."
                lines.append(f"**{role}**: {content}\n")

            if data.get("hasMore"):
                lines.append(f"\n(Page {page}, more messages available)")

            return "\n".join(lines)
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def search_archives(
    query: str,
    project_path: str | None = None,
    limit: int = 20,
) -> str:
    """Full-text search across archived session messages.

    Args:
        query: Search query
        project_path: Optional project filter
        limit: Max results (default: 20)
    """
    params = {"q": query, "limit": str(limit)}
    if project_path:
        params["project_path"] = project_path

    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/archives/search",
                headers=get_headers(),
                params=params,
                timeout=30.0,
            )
            if response.status_code != 200:
                return f"Error: {response.status_code} - {response.text}"

            data = response.json()
            results = data.get("results", [])

            if not results:
                return f"No archived messages matching '{query}'."

            lines = [f"Search results for '{query}' ({len(results)} matches):\n"]
            for r in results:
                session_title = r.get("session_title") or "Untitled"
                lines.append(f"- **{session_title}** (session: {r['session_id']})")
                lines.append(f"  {r.get('snippet') or (r.get('content') or '')[:100]}")
                lines.append(f"  Archived: {(r.get('archived_at') or '')[:10]}")
            return "\n".join(lines)
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def delete_archived_session(session_id: str) -> str:
    """Permanently delete an archived session and all its messages.

    Args:
        session_id: The original session ID to delete from archives
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.delete(
                f"{CLAUDE_CODE_UI_URL}/api/internal/archives/sessions/{session_id}",
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 404:
                return "Archived session not found."
            if response.status_code != 200:
                return f"Error: {response.status_code} - {response.text}"
            return f"Archived session {session_id} permanently deleted."
    except Exception as e:
        return f"Error: {str(e)}"


# Import sub-modules that register additional tools on the shared mcp instance.
# Ensure the mcp-server directory is on sys.path so sub-modules resolve when the
# process is launched from a different working directory (e.g. the project root).
import sys  # noqa: E402
import os as _os  # noqa: E402
_mcp_dir = _os.path.dirname(_os.path.abspath(__file__))
if _mcp_dir not in sys.path:
    sys.path.insert(0, _mcp_dir)

_log("Importing notebook module...")
try:
    import notebook  # noqa: F401, E402
    notebook.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to import/register notebook: {_e}")

_log("Importing media module...")
try:
    import media  # noqa: F401, E402
    media.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to import/register media: {_e}")

_log("Importing harness_tools module...")
try:
    import harness_tools  # noqa: F401, E402
    harness_tools.register_harness_tools(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to import/register harness_tools: {_e}")

# List all registered tools
try:
    _tool_names = [t.name for t in mcp._tool_manager.list_tools()]
    _log(f"Registered {len(_tool_names)} tools: {_tool_names}")
except Exception as _e:
    _log(f"Could not list tools: {_e}")


def _startup_health_check():
    """Synchronous health check — hit the backend to confirm connectivity."""
    import urllib.request
    import urllib.error

    url = f"{CLAUDE_CODE_UI_URL}/health"
    _log(f"Health check -> {url}")
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = resp.read().decode()
            _log(f"Health check OK: {resp.status} {body[:200]}")
    except urllib.error.URLError as e:
        _log(f"Health check FAILED (URLError): {e.reason}")
    except Exception as e:
        _log(f"Health check FAILED: {e}")


_startup_health_check()
_log("MCP server ready.")


# ============================================================================
# Knowledge Store Tools
# ============================================================================


def _fmt_knowledge_entry(e: dict) -> dict:
    """Format a knowledge entry dict for structured JSON tool responses."""
    return {
        "id": e.get("id", ""),
        "title": e.get("title") or "",
        "content": e.get("content", ""),
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "status": e.get("status", ""),
        "updatedAt": (e.get("updatedAt") or "")[:10],
        "useCount": e.get("useCount", 0),
        "evidence": e.get("evidence", []),
    }


def _fmt_knowledge_catalog_entry(e: dict) -> dict:
    """Format a knowledge entry as catalog summary (title + ID only, no content)."""
    return {
        "id": e.get("id", "")[:8],
        "title": e.get("title") or "",
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "updatedAt": (e.get("updatedAt") or "")[:10],
    }


@mcp.tool()
async def save_knowledge(
    title: str,
    content: str,
    category: str,
    scope: str,
    tags: list[str] = [],
    confidence: float = 0.7,
    evidence: list[str] = [],
    supersedes: list[str] = [],
    project_id: Optional[str] = None,
    branch: Optional[str] = None,
    source_type: str = "session",
    source_tool: Optional[str] = None,
    source_id: Optional[str] = None,
) -> str:
    """
    Save a knowledge entry to the shared CCUI knowledge store.

    Knowledge entries capture insights that are worth persisting across sessions.
    Choose the category carefully:

      - 'pattern': Recurring code/architecture patterns observed in the project.
        Example: "All backend modules use createLogger(import.meta.url) for logging"
        Use when: you notice a convention that repeats across multiple files or modules.
        vs preference: pattern is observed from code; preference is explicitly stated by the user.

      - 'decision': Architecture or design decisions WITH rationale (why, not just what).
        Example: "Chose SQLite over Postgres for zero-ops single-machine deployment"
        Use when: recording WHY a technical choice was made, not just what the choice is.
        vs fact: decision includes rationale; fact is just an objective datum.

      - 'gotcha': Non-obvious pitfalls, footguns, things that caused or could cause bugs.
        Example: "git rebase on shared files can silently drop code — always diff-verify before merge"
        Use when: something surprised you or caused a bug due to non-intuitive behavior.
        vs pattern: gotcha is a negative lesson (what NOT to do); pattern is a positive convention.

      - 'preference': Explicit user or team preferences for tools, style, or conventions.
        Example: "User requires diagnostic logging before any code fix — no guess-and-fix"
        Use when: the user or team explicitly states how they want things done.
        vs pattern: preference is a stated instruction; pattern is an observed practice.

      - 'fact': Objective project facts — URLs, ports, API limits, credentials structure.
        Example: "Test credentials: test/test1234; dev server port read from .dev-server.json"
        Use when: recording a concrete, verifiable piece of information with no rationale needed.

    The system checks for similar entries and returns warnings if found.
    A new entry is always created — review the warnings and use
    link_knowledge(action='supersede') to replace older entries if appropriate.

    Args:
        title: A concise, self-contained summary (10-50 chars recommended).
            Shown as a one-line catalog index — too short loses precision,
            too long bloats the injected system prompt.
            Do NOT repeat the category in the title (catalog already shows [category] title).
        content: The full knowledge entry (200-800 chars recommended).
            Must be understandable without reading the original session.
            Include: what, why, and how-to-avoid/how-to-use.
            Avoid: verbose prose, full code listings, session-specific context.
        category: One of: pattern | decision | gotcha | preference | fact
        scope: REQUIRED. One of 'global', 'project:<project_id>', or 'branch:<branch_name>'.
            Most knowledge is project-specific — use 'project:<project_id>' unless
            the insight genuinely applies to any project (e.g. general git tips,
            universal CLI patterns, language-agnostic debugging techniques).
            When scope is 'project:...', you MUST also set the project_id parameter.
        tags: Optional list of tags for filtering (e.g. ["websocket", "auth"])
        confidence: How confident you are (0.0-1.0, default 0.7)
        evidence: File:line references supporting this knowledge (e.g. ["src/ws.ts:42"])
        supersedes: List of entry IDs this entry replaces
        project_id: Project identifier (normalized git remote, e.g. "github.com/user/repo").
            Required when scope is 'project:...'. Derive from `git remote get-url origin`
            and normalize to 'github.com/user/repo' format (strip protocol and .git suffix).
        branch: Branch name (used when scope is 'branch:<name>')
        source_type: How this entry was created. Default 'session'.
            - 'session': Saved by an agent during a live conversation (default)
            - 'extraction': Mined from archived/historical sessions by archaeology jobs
            - 'human': Manually added by a user
        source_tool: Which tool/client created this entry.
            'claude-code' | 'codex' | 'opencode' | 'manual'
        source_id: Session ID or identifier of the session saving this knowledge
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "title": title,
                "content": content,
                "category": category,
                "scope": scope,
                "tags": tags,
                "confidence": confidence,
                "evidence": evidence,
                "supersedes": supersedes,
                "sourceType": source_type,
            }
            if project_id:
                payload["projectId"] = project_id
            if branch:
                payload["branch"] = branch
            if source_tool:
                payload["sourceTool"] = source_tool
            if source_id:
                payload["sourceId"] = source_id

            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge",
                headers=get_headers(),
                json=payload,
                timeout=30.0,
            )

            if response.status_code in (200, 201):
                data = response.json()
                entry = data.get("entry", {})
                payload: dict = {"id": entry.get("id")}
                similar = data.get("similarEntries", [])
                if similar:
                    lines = []
                    for s in similar:
                        e = s.get("entry", {})
                        sim = s.get("similarity", 0)
                        matched = s.get("matchedBy", "content")
                        sim_pct = f"{sim * 100:.0f}%"
                        lines.append(
                            f'- [{e.get("id","")[:8]}] [{e.get("category","")}] '
                            f'"{e.get("title","")}" (similarity: {sim_pct}, matched by: {matched})'
                        )
                    payload["similar_entries_warning"] = (
                        "Similar entries already exist in the knowledge store:\n"
                        + "\n".join(lines)
                        + "\nReview with query_knowledge(entry_ids=[...]) and use "
                        "link_knowledge(action='supersede') to replace if appropriate."
                    )
                return json.dumps(payload)
            else:
                return f"Error saving knowledge: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def query_knowledge(
    query: str = "",
    scope: Optional[str] = None,
    project_id: Optional[str] = None,
    category: Optional[str] = None,
    tags: list[str] = [],
    min_confidence: float = 0.3,
    limit: int = 20,
    include_deprecated: bool = False,
) -> str:
    """
    Query the shared CCUI knowledge store for relevant entries.

    Returns catalog summaries (title, category, tags) — NOT full content.
    To read full content of specific entries, use get_knowledge(entry_ids=[...]).

    Supports full-text search (when query is provided) and structured filtering.
    Use this to retrieve cross-session, cross-project knowledge accumulated by
    any agent (Claude Code, Codex, OpenCode, or human-entered).

    When retrieving knowledge, increment use_count is applied automatically.
    Prefer project-scoped queries when working in a known project.

    Args:
        query: Full-text search query (leave empty to list all matching filters)
        scope: Filter by scope: 'global', 'project:<id>', or 'branch:<name>'
        project_id: Filter by project identifier (e.g. "github.com/user/repo")
        category: Filter: pattern | decision | gotcha | preference | fact
        tags: Filter entries that have any of these tags
        min_confidence: Minimum confidence threshold (default 0.3)
        limit: Maximum entries to return (default 20)
        include_deprecated: Include deprecated entries (default False)
    """
    try:
        async with httpx.AsyncClient() as client:
            params: dict = {
                "minConfidence": str(min_confidence),
                "limit": str(limit),
            }
            if query:
                params["q"] = query
            if scope:
                params["scope"] = scope
            if project_id:
                params["projectId"] = project_id
            if category:
                params["category"] = category
            if tags:
                params["tags"] = ",".join(tags)
            if include_deprecated:
                params["includeDeprecated"] = "true"

            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge",
                headers=get_headers(),
                params=params,
                timeout=30.0,
            )

            if response.status_code == 200:
                data = response.json()
                entries = data.get("entries", [])
                if not entries:
                    return json.dumps({"count": 0, "entries": []})

                # Track refs (best-effort)
                entry_ids = [e.get("id") for e in entries if e.get("id")]
                if entry_ids:
                    session_id = os.environ.get("APP_SESSION_ID", "")
                    await _write_session_refs(session_id, entry_ids, "tool_query")

                return json.dumps({
                    "count": len(entries),
                    "entries": [_fmt_knowledge_catalog_entry(e) for e in entries],
                    "hint": "Use get_knowledge(entry_ids=[...]) to read full content of entries above.",
                })
            else:
                return f"Error querying knowledge: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_knowledge(
    entry_ids: list[str],
) -> str:
    """
    Get full content of specific knowledge entries by ID.

    Use this after reviewing the knowledge catalog injected in your context.
    Pass the 8-character ID prefixes shown in the catalog to read full details.

    Args:
        entry_ids: List of entry IDs or ID prefixes (e.g. ["3530c40b", "a1b2c3d4"])
    """
    if not entry_ids:
        return "Error: entry_ids must be a non-empty list."

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/batch-get",
                headers=get_headers(),
                json={"ids": entry_ids},
                timeout=30.0,
            )
            if response.status_code != 200:
                return f"Error: batch-get returned {response.status_code}: {response.text}"
            data = response.json()
            entries = data.get("entries", [])

        if not entries:
            return json.dumps({"count": 0, "entries": []})

        # Track refs (best-effort)
        found_ids = [e.get("id") for e in entries if e.get("id")]
        if found_ids:
            session_id = os.environ.get("APP_SESSION_ID", "")
            await _write_session_refs(session_id, found_ids, "tool_query")

        return json.dumps({"count": len(entries), "entries": [_fmt_knowledge_entry(e) for e in entries]})
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def list_knowledge(
    scope: Optional[str] = None,
    category: Optional[str] = None,
    sort_by: str = "updated_at",
    limit: int = 20,
    offset: int = 0,
) -> str:
    """
    List knowledge entries with pagination for browsing.

    Unlike query_knowledge (which does FTS search), this returns entries in
    sorted order without a text search. Use for reviewing what's stored.

    Args:
        scope: Filter by scope ('global', 'project:<id>', 'branch:<name>')
        category: Filter: pattern | decision | gotcha | preference | fact
        sort_by: Sort order: updated_at | confidence | use_count (default: updated_at)
        limit: Entries per page (default 20)
        offset: Pagination offset (default 0)
    """
    try:
        async with httpx.AsyncClient() as client:
            params: dict = {
                "limit": str(limit),
                "offset": str(offset),
                "sortBy": sort_by,
            }
            if scope:
                params["scope"] = scope
            if category:
                params["category"] = category

            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge",
                headers=get_headers(),
                params=params,
                timeout=30.0,
            )

            if response.status_code == 200:
                data = response.json()
                entries = data.get("entries", [])
                total = data.get("totalCount", len(entries))
                if not entries:
                    return json.dumps({"count": 0, "total": total, "entries": []})
                return json.dumps({
                    "count": len(entries),
                    "total": total,
                    "offset": offset,
                    "entries": [_fmt_knowledge_entry(e) for e in entries],
                })
            else:
                return f"Error listing knowledge: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def link_knowledge(
    entry_id: str,
    action: str,
    target_id: Optional[str] = None,
    reason: str = "",
) -> str:
    """
    Create relationships between knowledge entries or update their status.

    Use this to manage knowledge lifecycle:
      - 'supersede': entry_id supersedes target_id (target becomes deprecated,
        entry_id records that it replaces target_id). Use when you have better info.
      - 'deprecate': mark an entry as deprecated (no longer accurate/relevant).
        If target_id is provided, deprecates target_id; otherwise deprecates entry_id.
      - 'contest': mark an entry as contested (uncertain, contradicted by other info).
        entry_id contests target_id.

    Args:
        entry_id: The ID of the knowledge entry performing the action
        action: 'supersede' | 'deprecate' | 'contest'
        target_id: The ID of the entry being superseded/deprecated/contested
        reason: Human-readable reason for the action (for audit trail)
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "action": action,
                "reason": reason,
            }
            if target_id:
                payload["targetId"] = target_id

            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/{entry_id}/link",
                headers=get_headers(),
                json=payload,
                timeout=30.0,
            )

            if response.status_code == 200:
                data = response.json()
                entry = data.get("entry", {})
                target = data.get("target", {})

                lines = [f"Knowledge link action '{action}' completed:"]
                if entry:
                    lines.append(
                        f"  Entry [{entry.get('id', '')[:8]}]: "
                        f"status={entry.get('status')} — {entry.get('content', '')[:80]}"
                    )
                if target:
                    lines.append(
                        f"  Target [{target.get('id', '')[:8]}]: "
                        f"status={target.get('status')} — {target.get('content', '')[:80]}"
                    )
                if reason:
                    lines.append(f"  Reason: {reason}")
                return "\n".join(lines)
            elif response.status_code == 404:
                return f"Error: Knowledge entry '{entry_id}' not found."
            elif response.status_code == 400:
                return f"Error: {response.json().get('error', 'Bad request')}"
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def reinforce_knowledge(
    entry_id: str,
    confidence: Optional[float] = None,
) -> str:
    """
    Reinforce a knowledge entry's confidence score.

    Call this when you verify that a knowledge entry is still accurate,
    or when you cite/use knowledge from the store in your work.

    Args:
        entry_id: The ID of the knowledge entry to reinforce
        confidence: Optional absolute confidence (0-1). If provided, sets the confidence
            directly (e.g., 0.95 for human-confirmed). If omitted, bumps by +0.05.
    """
    try:
        async with httpx.AsyncClient() as client:
            payload: dict = {}
            if confidence is not None:
                payload["confidence"] = confidence
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/{entry_id}/reinforce",
                headers=get_headers(),
                json=payload,
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                # Track ref (best-effort)
                session_id = os.environ.get("APP_SESSION_ID", "")
                await _write_session_refs(session_id, [entry_id], "tool_reinforce")
                return f"Reinforced entry {entry_id}. New confidence: {data.get('confidence', 'unknown')}"
            elif response.status_code == 404:
                return f"Entry {entry_id} not found."
            else:
                return f"Error: HTTP {response.status_code} — {response.text}"
    except Exception as e:
        return f"Error reinforcing knowledge: {str(e)}"


@mcp.tool()
async def cleanup_knowledge() -> str:
    """
    Run knowledge store cleanup: decay stale entries, deprecate low-confidence ones,
    resolve contested entries, purge old deprecated entries.

    This performs four operations:
    1. Decay: Entries idle 14+ days lose 0.01 confidence/day (floor 0.1)
    2. Deprecate: Entries with confidence < 0.3 and idle 14+ days → deprecated
    3. Resolve: Contested entries with confidence gap > 0.3 after 7+ days → winner stays, loser deprecated
    4. Purge: Deprecated entries older than 90 days → permanently deleted

    Safe to run anytime. Idempotent.
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/cleanup",
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                return (
                    f"Knowledge cleanup complete:\n"
                    f"  - Decayed: {data.get('decayed', 0)} entries (confidence reduced)\n"
                    f"  - Deprecated: {data.get('deprecated', 0)} entries (marked deprecated)\n"
                    f"  - Resolved: {data.get('resolved', 0)} contested entries (winner kept)\n"
                    f"  - Deleted: {data.get('deleted', 0)} entries (permanently removed)"
                )
            else:
                return f"Error: HTTP {response.status_code} — {response.text}"
    except Exception as e:
        return f"Error running cleanup: {str(e)}"


@mcp.tool()
async def delete_knowledge(entry_id: str) -> str:
    """
    Soft-delete a knowledge entry by ID.

    Marks the entry as 'deleted'. It will no longer appear in queries or
    injections, but session refs are preserved. A background cleanup job
    will hard-delete it after 30 days if no active sessions reference it.

    Use link_knowledge(action='deprecate') instead if the knowledge is
    outdated but still has reference value.

    Args:
        entry_id: The ID of the knowledge entry to delete
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.delete(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/{entry_id}",
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                return f"Knowledge entry {entry_id} marked as deleted (soft-delete). It will be permanently removed after 30 days."
            elif response.status_code == 404:
                return f"Entry {entry_id} not found."
            else:
                return f"Error: HTTP {response.status_code} — {response.text}"
    except Exception as e:
        return f"Error deleting knowledge entry: {str(e)}"


@mcp.tool()
async def knowledge_metrics(days: int = 7) -> str:
    """
    Get detailed knowledge store metrics for observability.

    Returns inventory (totals, confidence distribution, source types),
    activity (recent creates/updates/uses, top entries, stale count),
    and lifecycle metrics (avg confidence, contested/auto-extracted counts).

    Args:
        days: Time window for activity metrics (default 7)
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/metrics",
                params={"days": str(days)},
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                d = response.json()
                inv = d.get("inventory", {})
                act = d.get("activity", {})
                lc = d.get("lifecycle", {})

                lines = [f"# Knowledge Store Metrics (last {days} days)\n"]

                # Inventory
                lines.append(f"## Inventory: {inv.get('total', 0)} total entries")
                lines.append(f"  Status: {inv.get('byStatus', {})}")
                lines.append(f"  Categories: {inv.get('byCategory', {})}")
                lines.append(f"  Sources: {inv.get('bySourceType', {})}")
                conf = inv.get("confidenceHistogram", {})
                if conf:
                    bars = " | ".join(f"{k}: {v}" for k, v in sorted(conf.items()))
                    lines.append(f"  Confidence: {bars}")

                # Activity
                lines.append(f"\n## Activity (last {days} days)")
                lines.append(f"  Created: {act.get('recentCreated', 0)}")
                lines.append(f"  Updated: {act.get('recentUpdated', 0)}")
                lines.append(f"  Used: {act.get('recentUsed', 0)}")
                lines.append(f"  Stale (>30d unused): {act.get('staleCount', 0)}")
                top = act.get("topEntries", [])
                if top:
                    lines.append(f"\n  Top {len(top)} most-used:")
                    for e in top:
                        lines.append(
                            f"    [{e['id'][:8]}] used={e['useCount']}x "
                            f"conf={e['confidence']:.2f} — {e['content'][:80]}"
                        )

                # Lifecycle
                lines.append(f"\n## Lifecycle")
                lines.append(f"  Avg confidence (active): {lc.get('avgConfidence', 0):.3f}")
                lines.append(f"  Contested: {lc.get('contestedCount', 0)}")
                lines.append(f"  Auto-extracted: {lc.get('autoExtractedCount', 0)}")
                lines.append(f"  Manual saves: {lc.get('manualCount', 0)}")

                return "\n".join(lines)
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error fetching metrics: {str(e)}"


# ============================================================================
# Knowledge Archaeology Tools
# ============================================================================


@mcp.tool()
async def archaeology_get_pending_sessions(
    project_path: str,
    limit: int = 20,
) -> str:
    """
    Get sessions with unprocessed messages for knowledge archaeology extraction.

    Returns sessions that have new conversation turns not yet analyzed for
    knowledge extraction. Use this as the first step in an archaeology run.

    Args:
        project_path: The full path to the project directory
        limit: Maximum number of sessions to return (default: 20)
    """
    try:
        project_name = path_to_project_name(project_path)
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/archaeology/pending",
                params={"projectName": project_name, "limit": str(limit)},
                headers=get_headers(),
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


@mcp.tool()
async def archaeology_get_unprocessed_messages(
    session_id: str,
    project_path: str,
    limit: int | None = None,
    offset: int | None = None,
) -> str:
    """
    Get unprocessed messages from a session for knowledge extraction.

    Returns filtered conversation messages (empty messages excluded) from the
    last processed position onward. Each message includes a cursor value for
    incremental progress tracking.

    Args:
        session_id: Session ID to read messages from
        project_path: The full path to the project directory
        limit: Maximum number of messages to return (default: all)
        offset: Skip this many filtered messages before returning (default: 0)
    """
    try:
        project_name = path_to_project_name(project_path)
        params: dict[str, str] = {"projectName": project_name}
        if limit is not None:
            params["limit"] = str(limit)
        if offset is not None:
            params["offset"] = str(offset)

        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/archaeology/sessions/{session_id}/unprocessed",
                params=params,
                headers=get_headers(),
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
                    if isinstance(content, str) and len(content) > 2000:
                        content = content[:2000] + "... [truncated]"
                    lines.append(f"[cursor:{cursor}][{role}]: {content}\n")

                return "\n".join(lines)
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error fetching unprocessed messages: {str(e)}"


@mcp.tool()
async def archaeology_mark_processed(
    session_id: str,
    project_path: str,
    cursor: int,
    extracted_count: int = 0,
    skipped_count: int = 0,
) -> str:
    """
    Mark extraction progress for a session after processing its messages.

    Call this after analyzing a session's messages and extracting any knowledge.
    Pass the cursor value from the last processed message to record progress.

    Args:
        session_id: Session ID that was processed
        project_path: The full path to the project directory
        cursor: Cursor value from the last processed message
        extracted_count: Number of knowledge entries extracted in this batch
        skipped_count: Number of candidates reviewed but not extracted
    """
    try:
        project_name = path_to_project_name(project_path)
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/archaeology/sessions/{session_id}/mark-processed",
                json={
                    "projectName": project_name,
                    "cursor": cursor,
                    "extractedCount": extracted_count,
                    "skippedCount": skipped_count,
                },
                headers=get_headers(),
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


if __name__ == "__main__":
    _log("Starting MCP server via mcp.run()...")
    mcp.run()
