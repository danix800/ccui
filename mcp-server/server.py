#!/usr/bin/env python3
"""
Claude Code UI MCP Server — Pure Facade Pattern

Exposes a SINGLE `ccui_action` MCP tool that dispatches to 56 internal actions.
This reduces MCP tool-list context from ~11.7K tokens to ~1.5K tokens while
preserving full functionality.

Internal actions are collected from:
  session_tools.py       — Project/session CRUD, messaging (11 tools)
  knowledge_tools.py     — Knowledge store operations (10 tools)
  archaeology_tools.py   — Session archaeology extraction (3 tools)
  code_intelligence_tools.py — Code structure analysis (5 tools)
  harness_tools.py       — Feature list & PGE orchestration (20 tools)
  notebook.py            — Notebook CRUD (5 tools)
  media.py               — Image/video generation (2 tools)
"""

import os
import re
import sys as _sys
import json
import time as _time
import inspect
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


def get_headers():
    """Get headers for API calls"""
    headers = {"Content-Type": "application/json"}
    if AUTH_TOKEN:
        headers["Authorization"] = f"Bearer {AUTH_TOKEN}"
    return headers


def path_to_project_name(project_path: str) -> str:
    """Convert a project path to encoded project name matching backend convention.

    Replaces all of: / \\ : whitespace ~ _ . with hyphens.
    Must stay in sync with the backend regex in server/projects/management.ts.
    """
    return re.sub(r'[\\/:\s~_.]', '-', project_path)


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
# Build _ACTIONS registry from all tool modules
# ============================================================================

# Ensure the mcp-server directory is on sys.path so sub-modules resolve when the
# process is launched from a different working directory (e.g. the project root).
import sys  # noqa: E402
import os as _os  # noqa: E402
_mcp_dir = _os.path.dirname(_os.path.abspath(__file__))
if _mcp_dir not in sys.path:
    sys.path.insert(0, _mcp_dir)

_log("Building _ACTIONS registry...")

_ACTIONS: dict = {}

try:
    import session_tools  # noqa: E402
    _ACTIONS.update(session_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log, FROM_PROJECT_PATH))
    _log(f"  session_tools: {len([k for k in _ACTIONS])} total")
except Exception as _e:
    _log(f"FAILED to load session_tools: {_e}")

try:
    import knowledge_tools  # noqa: E402
    _ACTIONS.update(knowledge_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +knowledge_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load knowledge_tools: {_e}")

try:
    import archaeology_tools  # noqa: E402
    _ACTIONS.update(archaeology_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +archaeology_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load archaeology_tools: {_e}")

try:
    import code_intelligence_tools  # noqa: E402
    _ACTIONS.update(code_intelligence_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +code_intelligence_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load code_intelligence_tools: {_e}")

try:
    import harness_tools  # noqa: E402
    _ACTIONS.update(harness_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +harness_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load harness_tools: {_e}")

try:
    import notebook  # noqa: E402
    _ACTIONS.update(notebook.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +notebook: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load notebook: {_e}")

try:
    import media  # noqa: E402
    _ACTIONS.update(media.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +media: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load media: {_e}")

_log(f"_ACTIONS registry built: {len(_ACTIONS)} actions")


# ============================================================================
# Helper: extract compact signature for an action
# ============================================================================

def _type_display(ann) -> str:
    """Format a type annotation for display."""
    if ann == inspect.Parameter.empty:
        return ""
    # Handle Optional[X] (which is Union[X, None])
    origin = getattr(ann, "__origin__", None)
    args = getattr(ann, "__args__", None)
    if origin is type(None):
        return "None"
    # Union[X, None] → Optional[X]
    if args and type(None) in args:
        non_none = [a for a in args if a is not type(None)]
        if len(non_none) == 1:
            inner = getattr(non_none[0], "__name__", str(non_none[0]))
            return f"Optional[{inner}]"
    # Simple types
    if hasattr(ann, "__name__"):
        return ann.__name__
    return str(ann)


def _action_signature(name: str) -> str:
    """Return 'name(param: type = default, ...)' for an action."""
    fn = _ACTIONS.get(name)
    if not fn:
        return f"{name} — not found"
    sig = inspect.signature(fn)
    parts = []
    for pname, param in sig.parameters.items():
        type_str = _type_display(param.annotation)
        default_str = ""
        if param.default != inspect.Parameter.empty:
            default_str = f" = {param.default!r}"
        if type_str:
            parts.append(f"{pname}: {type_str}{default_str}")
        else:
            parts.append(f"{pname}{default_str}")
    return f"{name}({', '.join(parts)})"


def _action_help(name: str) -> str:
    """Return full signature + docstring for an action."""
    fn = _ACTIONS.get(name)
    if not fn:
        return f"Unknown action '{name}'. Use action='help' for the full list."
    sig_str = _action_signature(name)
    doc = inspect.getdoc(fn) or "(no documentation)"
    return f"{sig_str}\n\n{doc}"


# ============================================================================
# The single facade tool
# ============================================================================

@mcp.tool()
async def ccui_action(action: str, params: dict = {}) -> str:
    """
    Unified Claude Code UI action dispatcher. All CCUI operations go through this tool.

    ## High-frequency actions (full signatures):

    create_session(project_path: str, initial_message: str, model: str = 'claude-sonnet-4-6', provider: str = 'claude', permission_mode: str = 'auto_safe', enable_permission_hook: bool = False, wait_for_session_id: bool = True, parent_session_id: str = None, parent_project_path: str = None)
    send_message(project_path: str, session_id: str, message: str, permission_mode: str = None)
    get_session_messages(project_path: str, session_id: str, limit: int = 10, offset: int = 0, max_chars: int = 1000, direction: str = 'desc', conversation_only: bool = True)
    get_active_sessions()
    list_sessions(project_path: str)
    create_feature_list(session_id: str, name: str, features: list, description: str = None, brief: str = None, scope_files: list = None, project_path: str = None)
    update_feature(feature_id: str, status: str, notes: str = None, session_id: str = None)
    get_feature_list(session_id: str = None, status: str = None, feature_list_id: str = None)
    get_feature_stats(session_id: str = None, feature_list_id: str = None)
    create_generator(feature_list_id: str, task: str, assigned_items: list = None, project_path: str = None, model: str = 'claude-opus-4-6', permission_mode: str = 'bypass_all', parent_session_id: str = None, parent_project_path: str = None)
    create_evaluator(feature_list_id: str, generator_session_id: str, task: str = None, project_path: str = None, model: str = 'claude-opus-4-6', permission_mode: str = 'bypass_all', parent_session_id: str = None, parent_project_path: str = None)
    save_knowledge(title: str, content: str, category: str, scope: str, tags: list = [], confidence: float = 0.7, evidence: list = [], supersedes: list = [], project_id: str = None, branch: str = None, source_type: str = 'session', source_tool: str = None, source_id: str = None)
    query_knowledge(query: str = '', scope: str = None, project_id: str = None, category: str = None, tags: list = [], min_confidence: float = 0.3, limit: int = 20, include_deprecated: bool = False)
    get_knowledge(entry_ids: list)
    code_intelligence_outline(path: str, project_path: str = None, include_private: bool = False, include_body_preview: bool = False)

    ## Other actions by group:

    Sessions: list_projects, get_session_by_request, abort_session, delete_session, delete_project, add_project
    Knowledge: list_knowledge, link_knowledge, link_sessions, reinforce_knowledge, cleanup_knowledge, delete_knowledge, knowledge_metrics
    Archaeology: archaeology_get_pending_sessions, archaeology_get_unprocessed_messages, archaeology_mark_processed
    Code Intelligence: code_intelligence_skeleton, code_intelligence_references, code_intelligence_dependencies, code_intelligence_search
    Harness: submit_completion, submit_evaluation, get_report, query_observability, get_harness_timeline, delete_feature_list, delete_harness_report, delete_harness_session, estimate_scope, set_budget_class, add_dependency, get_dependencies, validate_decomposition, get_pge_summary
    Notebooks: list_notebooks, get_notebook, create_notebook, update_notebook, delete_notebook
    Media: generate_image, generate_video

    ## Usage:
      action="help"                         → list all actions
      action="help", params={"name": "X"}   → full signature + docs for action X
      action="create_session", params={...} → execute action with given params
    """
    # --- Meta: help action ---
    if action == "help":
        name = params.get("name") if params else None
        if name:
            return _action_help(name)
        # Full list grouped
        groups = {
            "Sessions": ["list_projects", "list_sessions", "get_active_sessions",
                         "create_session", "get_session_by_request", "send_message",
                         "abort_session", "get_session_messages", "delete_session",
                         "delete_project", "add_project"],
            "Knowledge": ["save_knowledge", "query_knowledge", "get_knowledge",
                          "list_knowledge", "link_knowledge", "link_sessions",
                          "reinforce_knowledge", "cleanup_knowledge",
                          "delete_knowledge", "knowledge_metrics"],
            "Archaeology": ["archaeology_get_pending_sessions",
                            "archaeology_get_unprocessed_messages",
                            "archaeology_mark_processed"],
            "Code Intelligence": ["code_intelligence_skeleton",
                                  "code_intelligence_outline",
                                  "code_intelligence_references",
                                  "code_intelligence_dependencies",
                                  "code_intelligence_search"],
            "Harness": ["create_feature_list", "update_feature", "get_feature_list",
                        "get_feature_stats", "submit_completion", "submit_evaluation",
                        "get_report", "query_observability", "get_harness_timeline",
                        "delete_feature_list", "delete_harness_report",
                        "delete_harness_session", "estimate_scope", "set_budget_class",
                        "add_dependency", "get_dependencies", "validate_decomposition",
                        "create_generator", "create_evaluator", "get_pge_summary"],
            "Notebooks": ["list_notebooks", "get_notebook", "create_notebook",
                          "update_notebook", "delete_notebook"],
            "Media": ["generate_image", "generate_video"],
        }
        lines = [f"Available actions ({len(_ACTIONS)} total):\n"]
        for group, names in groups.items():
            lines.append(f"\n## {group}")
            for n in names:
                lines.append(f"  {_action_signature(n)}")
        return "\n".join(lines)

    # --- Dispatch ---
    fn = _ACTIONS.get(action)
    if not fn:
        # Suggest similar names
        candidates = [n for n in _ACTIONS if action.lower() in n.lower()]
        hint = f" Did you mean: {', '.join(candidates[:5])}?" if candidates else ""
        return f"Unknown action '{action}'.{hint} Use action='help' for the full list."

    # Bind params to function signature
    try:
        sig = inspect.signature(fn)
        bound = sig.bind(**params) if params else sig.bind()
        bound.apply_defaults()
    except TypeError as e:
        sig_str = _action_signature(action)
        return f"Parameter error for '{action}': {e}\n\nExpected signature:\n  {sig_str}"

    # Execute
    try:
        result = await fn(*bound.args, **bound.kwargs)
        return result
    except Exception as e:
        return f"Error executing '{action}': {type(e).__name__}: {e}"


# ============================================================================
# Startup
# ============================================================================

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
_log("MCP server ready — facade mode (1 tool: ccui_action).")


if __name__ == "__main__":
    _log("Starting MCP server via mcp.run()...")
    mcp.run()
