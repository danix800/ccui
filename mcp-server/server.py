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


_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_LOG_DIR = os.path.join(_PROJECT_ROOT, ".claude-code-ui")
_LOG_FILE = os.path.join(_LOG_DIR, "mcp-server.log")
os.makedirs(_LOG_DIR, exist_ok=True)
_log_fh = open(_LOG_FILE, "a", encoding="utf-8")


def _log(msg: str):
    ts = _time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] [MCP] {msg}\n"
    _log_fh.write(line)
    _log_fh.flush()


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

# Dynamic top-N configuration for docstring generation
CCUI_MCP_TOOLS_TOP_N = int(os.environ.get("CCUI_MCP_TOOLS_TOP_N", "15"))
_log(f"  CCUI_MCP_TOOLS_TOP_N: {CCUI_MCP_TOOLS_TOP_N}")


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

try:
    import notification_tools  # noqa: E402
    _ACTIONS.update(notification_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +notification_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load notification_tools: {_e}")

try:
    import markdown_tools  # noqa: E402
    _tools = markdown_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log)
    _ACTIONS.update(_tools)
    _log(f"  +markdown_tools: {list(_tools.keys())}")
except Exception as _e:
    _log(f"FAILED to load markdown_tools: {_e}")

try:
    import scheduler_tools  # noqa: E402
    _ACTIONS.update(scheduler_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +scheduler_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load scheduler_tools: {_e}")

try:
    import tasks_tools  # noqa: E402
    _ACTIONS.update(tasks_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +tasks_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load tasks_tools: {_e}")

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
# Usage tracking — per-call buffer flushed to backend periodically
# ============================================================================

_usage_buffer: list[dict] = []
_usage_total_calls: int = 0


def _flush_usage_buffer():
    """POST buffered call records to backend and reset. Best-effort."""
    global _usage_buffer, _usage_total_calls
    if not _usage_buffer:
        return
    import urllib.request
    import urllib.error

    batch = _usage_buffer[:]
    _usage_buffer = []
    _usage_total_calls = 0

    url = f"{CLAUDE_CODE_UI_URL}/api/internal/action-usage/record"
    body = json.dumps({"batch": batch}).encode("utf-8")
    try:
        req = urllib.request.Request(url, data=body, method="POST", headers={
            "Content-Type": "application/json",
            **({("Authorization"): f"Bearer {AUTH_TOKEN}"} if AUTH_TOKEN else {}),
        })
        with urllib.request.urlopen(req, timeout=5) as resp:
            resp.read()
        _log(f"Flushed {len(batch)} action call records to backend")
    except Exception as e:
        _log(f"Failed to flush usage buffer: {e}")
        # Put them back so we don't lose data
        _usage_buffer = batch + _usage_buffer


def _load_top_actions(n: int) -> list[str]:
    """Load top-N action names from backend. Returns [] on failure."""
    import urllib.request
    import urllib.error

    url = f"{CLAUDE_CODE_UI_URL}/api/internal/action-usage/top?n={n}&days=30"
    try:
        req = urllib.request.Request(url, method="GET", headers={
            **({("Authorization"): f"Bearer {AUTH_TOKEN}"} if AUTH_TOKEN else {}),
        })
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            actions = [item["name"] for item in data.get("actions", []) if item["name"] in _ACTIONS]
            _log(f"Loaded top-{n} actions from backend: {actions}")
            return actions
    except Exception as e:
        _log(f"Failed to load top actions: {e}")
        return []


# ============================================================================
# Action grouping & docstring generation
# ============================================================================

# Module → group name mapping (order determines display order)
_MODULE_GROUPS: list[tuple[str, str]] = [
    ("session_tools", "Sessions"),
    ("knowledge_tools", "Knowledge"),
    ("archaeology_tools", "Archaeology"),
    ("code_intelligence_tools", "Code Intelligence"),
    ("markdown_tools", "Code Intelligence"),
    ("harness_tools", "Harness"),
    ("notebook", "Notebooks"),
    ("media", "Media"),
    ("notification_tools", "Notifications"),
    ("scheduler_tools", "Scheduler"),
    ("tasks_tools", "Tasks"),
]


def _derive_action_groups() -> dict[str, list[str]]:
    """Derive {group_name: [action_names]} from loaded modules."""
    groups: dict[str, list[str]] = {}

    # Assign each action to its group by checking which module defined it
    assigned: set[str] = set()
    for mod_name, group_name in _MODULE_GROUPS:
        mod = sys.modules.get(mod_name)
        if not mod or not hasattr(mod, "get_tools"):
            groups.setdefault(group_name, [])
            continue
        # Get the set of action names this module provides
        try:
            if mod_name == "session_tools":
                keys = set(mod.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log, FROM_PROJECT_PATH).keys())
            else:
                keys = set(mod.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log).keys())
        except Exception:
            keys = set()
        # Only include actions that are actually in _ACTIONS
        module_actions = [k for k in keys if k in _ACTIONS and k not in assigned]
        groups.setdefault(group_name, []).extend(sorted(module_actions))
        assigned.update(module_actions)

    # Any unassigned actions go into an "Other" group
    unassigned = sorted(set(_ACTIONS.keys()) - assigned)
    if unassigned:
        groups["Other"] = unassigned

    return groups


# Cache the group mapping (computed once at module load)
_ACTION_GROUPS: dict[str, list[str]] = _derive_action_groups()

# De-duplicated group names in display order (multiple modules may share one group)
_GROUP_ORDER: list[str] = list(dict.fromkeys(g for _, g in _MODULE_GROUPS))


def _action_brief(name: str) -> str:
    """Return the first non-empty line of an action's docstring, or ''."""
    fn = _ACTIONS.get(name)
    if not fn:
        return ""
    doc = inspect.getdoc(fn)
    if not doc:
        return ""
    for line in doc.splitlines():
        stripped = line.strip()
        if stripped:
            return stripped
    return ""


def _build_docstring(high_freq: list[str]) -> str:
    """Generate ccui_action docstring. Pure function — no side effects."""
    high_freq_set = set(high_freq)

    lines = [
        "Unified Claude Code UI action dispatcher. All CCUI operations go through this tool.",
        "",
    ]

    # Full signatures + one-line description for high-frequency actions, grouped
    if high_freq_set:
        # Build reverse lookup: action_name → group_name
        action_to_group: dict[str, str] = {}
        for gname in _GROUP_ORDER:
            for aname in _ACTION_GROUPS.get(gname, []):
                action_to_group[aname] = gname

        # Group high-freq actions by their module group (preserve group order)
        hf_by_group: dict[str, list[str]] = {}
        for name in high_freq:
            if name in _ACTIONS:
                g = action_to_group.get(name, "Other")
                hf_by_group.setdefault(g, []).append(name)

        lines.append("## Top actions (full signatures):")
        lines.append("")
        for gname in _GROUP_ORDER:
            group_hf = hf_by_group.get(gname)
            if not group_hf:
                continue
            lines.append(f"### {gname}")
            lines.append("")
            for name in group_hf:
                brief = _action_brief(name)
                sig = _action_signature(name)
                if brief:
                    lines.append(f"  {sig}")
                    lines.append(f"    {brief}")
                else:
                    lines.append(sig)
            lines.append("")
        # "Other" group if any
        if "Other" in hf_by_group:
            lines.append("### Other")
            for name in hf_by_group["Other"]:
                brief = _action_brief(name)
                sig = _action_signature(name)
                lines.append(f"  {sig}")
                if brief:
                    lines.append(f"     {brief}")
        lines.append("")

    # Grouped actions with brief descriptions
    lines.append("## All actions by group:")
    lines.append("")
    for group_name in _GROUP_ORDER:
        names = _ACTION_GROUPS.get(group_name, [])
        other_names = [n for n in names if n not in high_freq_set]
        if other_names:
            lines.append(f"### {group_name}")
            lines.append("")
            for n in other_names:
                brief = _action_brief(n)
                if brief:
                    lines.append(f"  {n} — {brief}")
                else:
                    lines.append(f"  {n}")
            lines.append("")

    # Usage
    lines.append("## Usage:")
    lines.append('  action="help", params={"name": "X"}   → full docs for action X')
    lines.append('  action="new_session", params={...}    → execute action with given params')

    return "\n".join(lines)

# ============================================================================
# The single facade tool
# ============================================================================

@mcp.tool()
async def ccui_action(action: str, params: dict = {}) -> str:
    """Placeholder — replaced dynamically below."""
    # --- Meta: help action (also accepts "list_actions" as alias) ---
    if action in ("help", "list_actions"):
        name = params.get("name") if params else None
        if name:
            return _action_help(name)
        # Full list grouped (uses cached _ACTION_GROUPS)
        lines = [f"Available actions ({len(_ACTIONS)} total):\n"]
        for group_name in _GROUP_ORDER:
            names = _ACTION_GROUPS.get(group_name, [])
            if not names:
                continue
            lines.append(f"\n## {group_name}")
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
        # Measure response bytes
        response_bytes = 0
        if result is not None:
            try:
                response_bytes = len(json.dumps(result, ensure_ascii=False).encode("utf-8"))
            except (TypeError, ValueError):
                response_bytes = len(str(result).encode("utf-8"))
        # Track usage (best-effort, flush every call for real-time visibility)
        global _usage_total_calls
        _usage_buffer.append({"action": action, "bytes": response_bytes, "error": False})
        _usage_total_calls += 1
        _flush_usage_buffer()
        return result
    except Exception as e:
        # Track error call
        _usage_buffer.append({
            "action": action,
            "bytes": 0,
            "error": True,
            "error_message": f"{type(e).__name__}: {e}",
        })
        _usage_total_calls += 1
        _flush_usage_buffer()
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

# Generate docstring: load top-N from backend, fall back to empty (groups only)
_top_actions = _load_top_actions(CCUI_MCP_TOOLS_TOP_N)
ccui_action.__doc__ = _build_docstring(_top_actions)
# FastMCP snapshots the docstring at @mcp.tool() decoration time, so we must
# also update the registered Tool object's description for it to take effect.
mcp._tool_manager._tools["ccui_action"].description = ccui_action.__doc__
_docstring = ccui_action.__doc__
_log(f"=== ccui_action docstring started ===\n{_docstring}\n=== ccui_action docstring ended ===")
_log(f"ccui_action docstring: {len(_docstring)} chars (~ {len(_docstring) // 4} tokens), "
     f"top-{len(_top_actions)} from {'backend' if _top_actions else 'fallback (empty)'}")

_log("MCP server ready — facade mode (1 tool: ccui_action).")

if __name__ == "__main__":
    _log("Starting MCP server via mcp.run()...")
    _log("===")
    mcp.run()
