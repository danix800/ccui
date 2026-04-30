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
from typing import Optional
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

# ---------------------------------------------------------------------------
# Role-based tool filtering (Track A P0 — context optimization)
#
# When CCUI_SESSION_ROLE is set (e.g. "generator" or "evaluator"), only tools
# in the corresponding inclusion set are registered. This saves ~8K tokens
# of tool schema per deterministic session.
# ---------------------------------------------------------------------------
_SESSION_ROLE = os.environ.get("CCUI_SESSION_ROLE", "")
_log(f"  CCUI_SESSION_ROLE: {_SESSION_ROLE or '(not set — all tools)'}")

# Inclusion sets per role. Tools not listed here are only available in "all" (default) mode.
_GENERATOR_TOOLS = frozenset({
    # CORE
    "save_knowledge", "query_knowledge", "get_knowledge", "reinforce_knowledge", "send_message",
    # DEV
    "code_intelligence_skeleton", "code_intelligence_outline",
    "code_intelligence_references", "code_intelligence_dependencies", "code_intelligence_search",
    # GENERATOR-specific
    "update_feature", "submit_completion", "get_feature_list", "get_feature_stats",
})

_EVALUATOR_TOOLS = frozenset({
    # CORE
    "save_knowledge", "query_knowledge", "get_knowledge", "reinforce_knowledge", "send_message",
    # DEV
    "code_intelligence_skeleton", "code_intelligence_outline",
    "code_intelligence_references", "code_intelligence_dependencies", "code_intelligence_search",
    # EVALUATOR-specific
    "submit_evaluation", "get_report", "get_feature_list", "get_feature_stats",
})

_ROLE_TOOLS: dict[str, frozenset[str] | None] = {
    "generator": _GENERATOR_TOOLS,
    "evaluator": _EVALUATOR_TOOLS,
    # No role / unknown role → None → handled by lazy mode below
}

# ---------------------------------------------------------------------------
# Track A P1 — Lazy tool registration for regular sessions
#
# When no CCUI_SESSION_ROLE is set, we start with only CORE + DEV + ccui_action
# facade tool (11 tools). Other tools are registered on-demand when the model
# calls ccui_action(), which triggers dynamic expansion + tools/list_changed.
# ---------------------------------------------------------------------------
_CORE_TOOLS = frozenset({
    "save_knowledge", "query_knowledge", "get_knowledge", "reinforce_knowledge", "send_message",
})

_DEV_TOOLS = frozenset({
    "code_intelligence_skeleton", "code_intelligence_outline",
    "code_intelligence_references", "code_intelligence_dependencies", "code_intelligence_search",
})

_PLANNER_TOOLS = frozenset({
    # Session management
    "list_projects", "list_sessions", "get_active_sessions", "create_session",
    "get_session_by_request", "abort_session", "get_session_messages", "add_project",
    # Harness / Feature list
    "create_feature_list", "update_feature", "get_feature_list", "get_feature_stats",
    "submit_completion", "submit_evaluation", "get_report",
    # PGE orchestration
    "create_generator", "create_evaluator", "get_pge_summary", "get_harness_timeline",
    "estimate_scope", "set_budget_class", "add_dependency", "get_dependencies",
    "validate_decomposition",
    # Knowledge & notebook admin (planner-level)
    "list_knowledge", "link_knowledge", "link_sessions",
    # Notebook
    "list_notebooks", "get_notebook", "create_notebook", "update_notebook", "delete_notebook",
    # Media
    "generate_image", "generate_video",
})

_ADMIN_TOOLS = frozenset({
    "cleanup_knowledge", "delete_knowledge", "knowledge_metrics",
    "archaeology_get_pending_sessions", "archaeology_get_unprocessed_messages",
    "archaeology_mark_processed",
    "delete_session", "delete_project",
    "delete_feature_list", "delete_harness_report", "delete_harness_session",
    "query_observability",
})

# Map action names → group name for facade lookup
_ACTION_TO_GROUP: dict[str, str] = {}
for _name in _PLANNER_TOOLS:
    _ACTION_TO_GROUP[_name] = "planner"
for _name in _ADMIN_TOOLS:
    _ACTION_TO_GROUP[_name] = "admin"

# In lazy mode, only CORE + DEV + facade are registered at startup.
# Tools in PLANNER/ADMIN are stored here and registered on first use of their group.
_LAZY_MODE = not _SESSION_ROLE  # True when no role is set (regular dev sessions)
_LAZY_STARTUP_TOOLS = _CORE_TOOLS | _DEV_TOOLS | frozenset({"ccui_action"})

# Registry of deferred tool functions (populated during module load, used by facade)
_DEFERRED_TOOLS: dict[str, object] = {}  # tool_name → async function
_EXPANDED_GROUPS: set[str] = set()  # groups that have been expanded

_log(f"  LAZY_MODE: {_LAZY_MODE}")

_ACTIVE_TOOL_SET: frozenset[str] | None = _ROLE_TOOLS.get(_SESSION_ROLE)


def should_register(tool_name: str) -> bool:
    """Return True if the given tool should be registered for the current session role."""
    if _ACTIVE_TOOL_SET is not None:
        # P0 path: deterministic roles (generator/evaluator)
        return tool_name in _ACTIVE_TOOL_SET
    if _LAZY_MODE:
        # P1 path: regular sessions — only register startup tools initially
        return tool_name in _LAZY_STARTUP_TOOLS
    # Fallback: register everything
    return True


def role_tool():
    """Conditional tool registration with lazy-mode support.

    In lazy mode (no CCUI_SESSION_ROLE), tools outside CORE+DEV are NOT registered
    at startup but their functions are stored in _DEFERRED_TOOLS for on-demand
    expansion via the ccui_action facade.

    Usage:
        @role_tool()
        async def my_tool(...):
            ...
    """
    def decorator(fn):
        tool_name = fn.__name__
        if should_register(tool_name):
            return mcp.tool()(fn)
        elif _LAZY_MODE and tool_name in _ACTION_TO_GROUP:
            # Store for later dynamic registration
            _DEFERRED_TOOLS[tool_name] = fn
            _log(f"  Deferred tool: {tool_name} (group={_ACTION_TO_GROUP[tool_name]})")
        return fn
    return decorator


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


# ---------------------------------------------------------------------------
# ccui_action — Facade tool for dynamic tool expansion (Track A P1)
# ---------------------------------------------------------------------------

async def _expand_group(group: str) -> int:
    """Register all deferred tools in a group. Returns number of tools registered."""
    if group in _EXPANDED_GROUPS:
        return 0
    _EXPANDED_GROUPS.add(group)
    group_tools = _PLANNER_TOOLS if group == "planner" else _ADMIN_TOOLS
    registered = 0
    for tool_name in group_tools:
        fn = _DEFERRED_TOOLS.get(tool_name)
        if fn is not None:
            mcp.add_tool(fn)
            registered += 1
            _log(f"  Expanded tool: {tool_name}")
    _log(f"  Group '{group}' expanded: {registered} tools registered")
    return registered


if _LAZY_MODE:
    @mcp.tool()
    async def ccui_action(action: str, params: dict = {}) -> str:  # noqa: B006
        """Execute a CCUI action not in the current tool set.
On first use of a group, full native tools are dynamically registered
so subsequent calls use typed tool signatures.

Available action groups:
  planner: create_session, abort_session, get_session_messages, list_sessions,
           list_projects, get_active_sessions, get_session_by_request, add_project,
           create_feature_list, update_feature, get_feature_list, get_feature_stats,
           submit_completion, submit_evaluation, get_report,
           create_generator, create_evaluator, get_pge_summary, get_harness_timeline,
           estimate_scope, set_budget_class, add_dependency, get_dependencies,
           validate_decomposition, list_knowledge, link_knowledge, link_sessions,
           list_notebooks, get_notebook, create_notebook, update_notebook, delete_notebook,
           generate_image, generate_video
  admin:   cleanup_knowledge, delete_knowledge, knowledge_metrics,
           archaeology_get_pending_sessions, archaeology_get_unprocessed_messages,
           archaeology_mark_processed, delete_session, delete_project,
           delete_feature_list, delete_harness_report, delete_harness_session,
           query_observability

Call with action name and params dict. Example:
  ccui_action(action="create_session", params={"project_path": "/...", "initial_message": "..."})
"""
        import inspect

        # Validate action
        group = _ACTION_TO_GROUP.get(action)
        if not group:
            return json.dumps({"error": f"Unknown action: '{action}'. Check available actions in the tool description."})

        # Find the function (either deferred or already registered)
        fn = _DEFERRED_TOOLS.get(action)
        if fn is None:
            return json.dumps({"error": f"Action '{action}' function not found. It may already be registered as a native tool."})

        # Execute the action
        try:
            # Bind params to the function signature
            sig = inspect.signature(fn)
            bound = sig.bind(**params)
            bound.apply_defaults()
            result = await fn(*bound.args, **bound.kwargs)
        except TypeError as e:
            return json.dumps({"error": f"Invalid params for '{action}': {e}"})
        except Exception as e:
            return json.dumps({"error": f"Action '{action}' failed: {e}"})

        # Expand the group (register native tools + send list_changed notification)
        expanded = await _expand_group(group)
        if expanded > 0:
            # Send tools/list_changed notification to SDK
            try:
                session = mcp._mcp_server.request_context.session
                await session.send_tool_list_changed()
                _log(f"  Sent tools/list_changed notification (group={group})")
            except Exception as e:
                _log(f"  WARNING: Failed to send tools/list_changed: {e}")

        return result


@role_tool()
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


@role_tool()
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


@role_tool()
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
                    # Compact one-line format
                    result.append(f"- [{status}] `{session_id}` ({key}) — {project}")

                return f"Active sessions ({len(sessions)}):\n" + "\n".join(result)
            else:
                return f"Error fetching active sessions: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@role_tool()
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
    Create a new Claude Code session and send an initial message.

    IMPORTANT — parent-child callback: to let the child session reply back
    via send_message, you MUST pass parent_session_id and parent_project_path.
    Get YOUR values from <session-context> in your system prompt:
      parent_session_id  ← <app-session-id>
      parent_project_path ← <project-path>

    Args:
        project_path: Full path to the project directory for the NEW session
        initial_message: The task/message to send to the session
        model: Model to use (default: claude-sonnet-4-6)
        provider: 'claude' (default) | 'cursor' | 'codex' | 'opencode'
        permission_mode: 'auto_safe' (default) | 'manual' | 'bypass_all'
        enable_permission_hook: Enable PermissionRequest hook (default: False)
        wait_for_session_id: Poll until sessionId is available (default: True)
        parent_session_id: YOUR app-session-id (from <session-context>). Required for child to reply.
        parent_project_path: YOUR project-path (from <session-context>). Required for child to reply.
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
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_message(project_path=\"{parent_project_path}\", session_id=\"{parent_session_id}\", message=<summary>).\n"
                "</system-reminder>"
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
                    "fromProjectPath": FROM_PROJECT_PATH,
                    "parentSessionId": parent_session_id or None,
                    "fromSessionId": os.environ.get("APP_SESSION_ID", "") or None,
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


@role_tool()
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


@role_tool()
async def send_message(
    project_path: str,
    session_id: str,
    message: str,
    permission_mode: Optional[str] = None
) -> str:
    """
    Send a message to an existing session.

    Common use: child sessions reply to their parent using the session_id
    and project_path from the parent identity injected in the initial message.

    Args:
        project_path: Target session's project path
        session_id: Target session's app-session-id
        message: The message to send
        permission_mode: Optional override: auto_safe | manual | bypass_all
    """
    try:
        async with httpx.AsyncClient() as client:
            payload = {
                "projectPath": project_path,
                "message": message,
                "fromProjectPath": FROM_PROJECT_PATH,
                "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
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


@role_tool()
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


@role_tool()
async def get_session_messages(
    project_path: str,
    session_id: str,
    limit: int = 10,
    offset: int = 0,
    max_chars: int = 1000,
    direction: str = "desc",
    conversation_only: bool = True
) -> str:
    """
    Get recent messages from a Claude Code session.

    Args:
        project_path: The full path to the project directory
        session_id: The session ID
        limit: Maximum number of messages to return (default: 10)
        offset: Number of messages to skip from the end (default: 0, most recent)
        max_chars: Maximum characters per message (default: 1000, 0 for no truncation)
        direction: Page direction - "desc" (default) fetches from the newest end, "asc" fetches from the oldest end. Messages within a page are always in chronological order.
        conversation_only: If True (default), only return user/assistant messages. Set False to include internal messages (queue-operation, last-prompt, etc.)
    """
    project_name = path_to_project_name(project_path)
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/projects/{project_name}/sessions/{session_id}/messages",
                headers=get_headers(),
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


@role_tool()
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


@role_tool()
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


@role_tool()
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



# Import sub-modules that register additional tools on the shared mcp instance.
# Ensure the mcp-server directory is on sys.path so sub-modules resolve when the
# process is launched from a different working directory (e.g. the project root).
import sys  # noqa: E402
import os as _os  # noqa: E402
_mcp_dir = _os.path.dirname(_os.path.abspath(__file__))
if _mcp_dir not in sys.path:
    sys.path.insert(0, _mcp_dir)


def _make_register_or_defer(should_register_fn):
    """Create a register-or-defer callback for sub-modules.

    In lazy mode, tools that fail should_register are stored in _DEFERRED_TOOLS
    instead of being silently skipped. This enables the ccui_action facade to
    find and execute them later.
    """
    def register_or_defer(name: str, fn):
        """Register tool immediately if allowed, otherwise defer it."""
        if should_register_fn(name):
            mcp.tool()(fn)
            return True
        elif _LAZY_MODE and name in _ACTION_TO_GROUP:
            _DEFERRED_TOOLS[name] = fn
            _log(f"  Deferred tool: {name} (group={_ACTION_TO_GROUP[name]})")
            return False
        return False
    return register_or_defer


_register_or_defer = _make_register_or_defer(should_register)

_log("Importing notebook module...")
try:
    import notebook  # noqa: F401, E402
    notebook.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log, should_register, _register_or_defer)
except Exception as _e:
    _log(f"FAILED to import/register notebook: {_e}")

_log("Importing media module...")
try:
    import media  # noqa: F401, E402
    media.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log, should_register, _register_or_defer)
except Exception as _e:
    _log(f"FAILED to import/register media: {_e}")

_log("Importing harness_tools module...")
try:
    import harness_tools  # noqa: F401, E402
    harness_tools.register_harness_tools(mcp, CLAUDE_CODE_UI_URL, get_headers, _log, should_register, _register_or_defer)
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
    result = {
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
    }
    # Only include evidence if non-empty
    evidence = e.get("evidence", [])
    if evidence:
        result["evidence"] = evidence
    return result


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


@role_tool()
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

    Categories (choose carefully):
      - pattern: Recurring code/architecture conventions observed in code
      - decision: Architecture/design choices WITH rationale (why, not just what)
      - gotcha: Non-obvious pitfalls or footguns that caused/could cause bugs
      - preference: Explicit user/team preferences for tools, style, conventions
      - fact: Objective project facts (URLs, ports, credentials, limits)

    Returns warnings if similar entries exist. Use link_knowledge(action='supersede')
    to replace older entries when appropriate.

    Args:
        title: Concise summary (10-50 chars). Shown as catalog index line.
            Don't repeat category in title.
        content: Full entry (200-800 chars). Self-contained, no session context.
        category: pattern | decision | gotcha | preference | fact
        scope: 'global', 'project:<project_id>', 'branch:<branch_name>', or 'session:<app-session-id>'.
            Most knowledge is project-specific. Set project_id when using 'project:...'.
            Use 'session:...' for per-session context that survives compaction.
        tags: Optional filtering tags (e.g. ["websocket", "auth"])
        confidence: 0.0-1.0 (default 0.7)
        evidence: File:line references (e.g. ["src/ws.ts:42"])
        supersedes: Entry IDs this replaces
        project_id: Normalized git remote (e.g. "github.com/user/repo").
            Required when scope is 'project:...'.
        branch: Branch name (for scope 'branch:...')
        source_type: 'session' (default) | 'extraction' | 'human'
        source_tool: 'claude-code' | 'codex' | 'opencode' | 'manual'
        source_id: Session ID of the saving session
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


@role_tool()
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
    Query the knowledge store. Returns catalog summaries (title, category, tags),
    NOT full content. Use get_knowledge(entry_ids=[...]) for full details.

    Args:
        query: Full-text search query (empty = list all matching filters)
        scope: 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'
        project_id: Filter by project (e.g. "github.com/user/repo")
        category: pattern | decision | gotcha | preference | fact
        tags: Filter entries having any of these tags
        min_confidence: Minimum confidence (default 0.3)
        limit: Max entries to return (default 20)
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


@role_tool()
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


@role_tool()
async def list_knowledge(
    scope: Optional[str] = None,
    category: Optional[str] = None,
    sort_by: str = "updated_at",
    limit: int = 20,
    offset: int = 0,
) -> str:
    """
    Browse knowledge entries with pagination (no text search).

    Args:
        scope: 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'
        category: pattern | decision | gotcha | preference | fact
        sort_by: updated_at (default) | confidence | use_count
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
                    "entries": [_fmt_knowledge_catalog_entry(e) for e in entries],
                    "hint": "Use get_knowledge(entry_ids=[...]) to read full content.",
                })
            else:
                return f"Error listing knowledge: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@role_tool()
async def link_knowledge(
    entry_id: str,
    action: str,
    target_id: Optional[str] = None,
    reason: str = "",
) -> str:
    """
    Manage knowledge entry lifecycle.

    Actions:
      - 'supersede': entry_id replaces target_id (target deprecated)
      - 'deprecate': mark entry as no longer accurate (deprecates target_id if given, else entry_id)
      - 'contest': mark target_id as contested by entry_id

    Args:
        entry_id: The acting knowledge entry ID
        action: 'supersede' | 'deprecate' | 'contest'
        target_id: The entry being acted upon
        reason: Explanation for audit trail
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


@role_tool()
async def link_sessions(
    source_session_id: str,
    target_session_id: str,
    bidirectional: bool = True,
) -> str:
    """
    Create a session link for cross-session knowledge sharing.
    Linked sessions can access each other's session-scoped knowledge entries.

    Args:
        source_session_id: The session whose knowledge will be shared (knowledge source)
        target_session_id: The session that will receive the knowledge (knowledge consumer)
        bidirectional: If True (default), create links in both directions
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/session-links",
                headers=get_headers(),
                json={
                    "sourceSessionId": source_session_id,
                    "targetSessionId": target_session_id,
                    "bidirectional": bidirectional,
                },
                timeout=30.0,
            )

            if response.status_code == 200:
                direction = "bidirectional" if bidirectional else "unidirectional"
                return (
                    f"Session link created ({direction}):\n"
                    f"  Source: {source_session_id}\n"
                    f"  Target: {target_session_id}\n"
                    f"Knowledge from the source session will now be visible to the target session."
                )
            elif response.status_code == 400:
                return f"Error: {response.json().get('error', 'Bad request')}"
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"


@role_tool()
async def reinforce_knowledge(
    entry_id: str,
    confidence: Optional[float] = None,
) -> str:
    """
    Reinforce a knowledge entry's confidence. Call when verifying accuracy
    or citing knowledge in your work.

    Args:
        entry_id: The knowledge entry ID
        confidence: Absolute confidence 0-1 (e.g. 0.95). If omitted, bumps +0.05.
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


@role_tool()
async def cleanup_knowledge() -> str:
    """
    Run knowledge store cleanup (safe, idempotent):
    1. Decay: not used in 24h → -0.01 confidence/day (floor 0.1)
    2. Deprecate: confidence < 0.3 → auto-deprecated
    3. Resolve: contested entries with gap > 0.3 after 7+ days
    4. Purge: deprecated 90+ days → permanently deleted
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


@role_tool()
async def delete_knowledge(entry_id: str) -> str:
    """
    Soft-delete a knowledge entry. No longer appears in queries.
    Hard-deleted after 30 days. Use link_knowledge(action='deprecate')
    if the entry is outdated but still has reference value.

    Args:
        entry_id: The knowledge entry ID to delete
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


@role_tool()
async def knowledge_metrics(days: int = 7) -> str:
    """
    Get knowledge store metrics: inventory, activity, and lifecycle stats.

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


@role_tool()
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


@role_tool()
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
                    if isinstance(content, str) and len(content) > 1000:
                        content = content[:1000] + "... [truncated]"
                    lines.append(f"[cursor:{cursor}][{role}]: {content}\n")

                return "\n".join(lines)
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error fetching unprocessed messages: {str(e)}"


@role_tool()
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


# ============================================================================
# Code Intelligence Tools
# ============================================================================


@role_tool()
async def code_intelligence_skeleton(
    project_path: Optional[str] = None,
    token_budget: int = 2000,
    format: str = "compact",
) -> str:
    """
    Get a high-level structural overview of the entire project: top-level symbols ranked by
    importance (PageRank over reference graph). Use this FIRST when exploring an unfamiliar
    codebase — much cheaper than reading files one by one.

    Args:
        project_path: Project root path (defaults to caller's project)
        token_budget: Max tokens for the skeleton output (default 2000)
        format: Output format: "compact" or "detailed" (default "compact")
    """
    path = project_path or FROM_PROJECT_PATH
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/code-intelligence/skeleton",
                params={
                    "project_path": path,
                    "token_budget": str(token_budget),
                    "format": format,
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "fresh" and data.get("data"):
                    return data["data"]["content"]
                return data.get("hint", "Code intelligence index not available. Use Glob to explore the project structure.")
            elif response.status_code == 503:
                return "Code intelligence service is initializing. Try again in a few seconds, or use Glob/Read to explore."
            else:
                return f"Error: HTTP {response.status_code}"
    except Exception as e:
        return f"Code intelligence unavailable: {str(e)}. Use Glob to explore the project structure."


@role_tool()
async def code_intelligence_outline(
    path: str,
    project_path: Optional[str] = None,
    include_private: bool = False,
    include_body_preview: bool = False,
) -> str:
    """
    Get the structural outline of a file: exported symbols, classes, functions, types with
    signatures and line numbers. Much cheaper than reading the full file.

    Args:
        path: File path (relative to project root)
        project_path: Project root path (defaults to caller's project)
        include_private: Include non-exported symbols (default false)
        include_body_preview: Include first few lines of function/method bodies (default false)
    """
    proj = project_path or FROM_PROJECT_PATH
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/code-intelligence/outline",
                params={
                    "project_path": proj,
                    "path": path,
                    "include_private": str(include_private).lower(),
                    "include_body_preview": str(include_body_preview).lower(),
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("formatted"):
                    return data["formatted"]
                if data.get("status") == "fresh" and data.get("data"):
                    # Fallback: format the data ourselves
                    symbols = data["data"]
                    lines = [f"{path} ({len(symbols)} symbols)", ""]
                    for s in symbols:
                        export_tag = "export " if s.get("exported") else ""
                        line_range = f"L{s['lineStart']}" if s['lineStart'] == s['lineEnd'] else f"L{s['lineStart']}-L{s['lineEnd']}"
                        read_hint = f"[read: offset={s['lineStart']}, limit={s['lineEnd'] - s['lineStart'] + 1}]"
                        indent = "  " if s.get("parentName") else ""
                        sig = s.get("signature") or f"{s['kind']} {s['name']}"
                        lines.append(f"{indent}{export_tag}{sig}  // {line_range}  {read_hint}")
                    return "\n".join(lines)
                return data.get("hint", "File not indexed yet. Use Read tool to view the file.")
            elif response.status_code == 503:
                return "Code intelligence service is initializing. Use Read tool to view the file."
            else:
                return f"Error: HTTP {response.status_code}"
    except Exception as e:
        return f"Code intelligence unavailable: {str(e)}. Use Read tool to view the file."


@role_tool()
async def code_intelligence_references(
    symbol: str,
    project_path: Optional[str] = None,
    kind: str = "all",
    limit: int = 20,
) -> str:
    """
    Find all references to a symbol: who calls this function, who imports this type,
    who extends this class.

    Args:
        symbol: Symbol name to find references for
        project_path: Project root path (defaults to caller's project)
        kind: Filter by reference kind: "all", "call", "import", "type_ref", "extends", "instantiate", "assignment", "write" (default "all")
        limit: Maximum number of results (default 20)
    """
    proj = project_path or FROM_PROJECT_PATH
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/code-intelligence/references",
                params={
                    "project_path": proj,
                    "symbol": symbol,
                    "kind": kind,
                    "limit": str(limit),
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "fresh" and data.get("data"):
                    refs = data["data"]
                    if not refs:
                        return f"No references found for '{symbol}'."
                    lines = [f"References to '{symbol}' ({len(refs)} found):", ""]
                    for r in refs:
                        lines.append(f"  {r['fromFile']}:{r['fromLine']}  ({r['refKind']})")
                    return "\n".join(lines)
                return data.get("hint", f"No references found for '{symbol}'. Use Grep to search.")
            elif response.status_code == 503:
                return "Code intelligence service is initializing. Use Grep to search for references."
            else:
                return f"Error: HTTP {response.status_code}"
    except Exception as e:
        return f"Code intelligence unavailable: {str(e)}. Use Grep to search for references."


@role_tool()
async def code_intelligence_dependencies(
    path: str,
    project_path: Optional[str] = None,
    direction: str = "both",
) -> str:
    """
    Get the import/dependency graph for a file: what it imports and what imports it.

    Args:
        path: File path (relative to project root)
        project_path: Project root path (defaults to caller's project)
        direction: "imports", "imported_by", or "both" (default "both")
    """
    proj = project_path or FROM_PROJECT_PATH
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/code-intelligence/dependencies",
                params={
                    "project_path": proj,
                    "path": path,
                    "direction": direction,
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "fresh" and data.get("data"):
                    deps = data["data"]
                    lines = [f"Dependencies for {path}:", ""]
                    if deps.get("imports"):
                        lines.append(f"Imports ({len(deps['imports'])}):")
                        for f in deps["imports"]:
                            lines.append(f"  → {f}")
                    if deps.get("importedBy"):
                        lines.append(f"\nImported by ({len(deps['importedBy'])}):")
                        for f in deps["importedBy"]:
                            lines.append(f"  ← {f}")
                    if not deps.get("imports") and not deps.get("importedBy"):
                        lines.append("  No dependencies found.")
                    return "\n".join(lines)
                return data.get("hint", "File not indexed. Use Grep to search for imports.")
            elif response.status_code == 503:
                return "Code intelligence service is initializing. Use Grep to search for imports."
            else:
                return f"Error: HTTP {response.status_code}"
    except Exception as e:
        return f"Code intelligence unavailable: {str(e)}. Use Grep to search for imports."


@role_tool()
async def code_intelligence_search(
    query: str,
    project_path: Optional[str] = None,
    kind: str = "all",
    exported_only: bool = False,
    limit: int = 20,
) -> str:
    """
    Search symbols by name pattern. Faster than grep for finding function/class definitions.
    Supports * wildcard (e.g. "create*Service").

    Args:
        query: Symbol name or pattern (supports * wildcard)
        project_path: Project root path (defaults to caller's project)
        kind: Filter by kind: "all", "function", "class", "interface", "type", "method" (default "all")
        exported_only: Only return exported symbols (default false)
        limit: Maximum number of results (default 20)
    """
    proj = project_path or FROM_PROJECT_PATH
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/code-intelligence/search",
                params={
                    "project_path": proj,
                    "query": query,
                    "kind": kind,
                    "exported_only": str(exported_only).lower(),
                    "limit": str(limit),
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("status") == "fresh" and data.get("data"):
                    results = data["data"]
                    if not results:
                        return f"No symbols matching '{query}' found."
                    lines = [f"Symbols matching '{query}' ({len(results)} found):", ""]
                    for r in results:
                        export_tag = "export " if r.get("exported") else ""
                        sig = r.get("signature") or f"{r['kind']} {r['name']}"
                        read_hint = f"[read: offset={r['lineStart']}, limit={r['lineEnd'] - r['lineStart'] + 1}]"
                        lines.append(f"  {r['file']}:{r['lineStart']}  {export_tag}{sig}  {read_hint}")
                    return "\n".join(lines)
                return data.get("hint", f"No results for '{query}'. Use Grep to search.")
            elif response.status_code == 503:
                return "Code intelligence service is initializing. Use Grep to search for symbols."
            else:
                return f"Error: HTTP {response.status_code}"
    except Exception as e:
        return f"Code intelligence unavailable: {str(e)}. Use Grep to search for symbols."


if __name__ == "__main__":
    _log("Starting MCP server via mcp.run()...")
    if _LAZY_MODE:
        # Override stdio startup to declare tools.listChanged = true
        # so the SDK respects our tools/list_changed notifications.
        import anyio
        from mcp.server.stdio import stdio_server
        from mcp.server.lowlevel.server import NotificationOptions

        async def _run_with_list_changed():
            async with stdio_server() as (read_stream, write_stream):
                init_options = mcp._mcp_server.create_initialization_options(
                    notification_options=NotificationOptions(tools_changed=True),
                )
                await mcp._mcp_server.run(read_stream, write_stream, init_options)

        _log("  Using custom stdio startup with tools.listChanged=true")
        anyio.run(_run_with_list_changed)
    else:
        mcp.run()
