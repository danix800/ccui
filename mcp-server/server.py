#!/usr/bin/env python3
"""
Claude Code UI MCP Server — Entry Point

Initializes the FastMCP server, shared configuration, and registers tool
modules. Each tool group lives in its own module:

  session_tools.py       — Project/session CRUD, messaging (11 tools)
  knowledge_tools.py     — Knowledge store operations (10 tools)
  archaeology_tools.py   — Session archaeology extraction (3 tools)
  code_intelligence_tools.py — Code structure analysis (5 tools)
  harness_tools.py       — Feature list & PGE orchestration (24 tools)
  notebook.py            — Notebook CRUD (5 tools)
  media.py               — Image/video generation (2 tools)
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
# Register tool modules
# ============================================================================

# Ensure the mcp-server directory is on sys.path so sub-modules resolve when the
# process is launched from a different working directory (e.g. the project root).
import sys  # noqa: E402
import os as _os  # noqa: E402
_mcp_dir = _os.path.dirname(_os.path.abspath(__file__))
if _mcp_dir not in sys.path:
    sys.path.insert(0, _mcp_dir)

_log("Registering tool modules...")

try:
    import session_tools  # noqa: E402
    session_tools.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log, FROM_PROJECT_PATH)
except Exception as _e:
    _log(f"FAILED to register session_tools: {_e}")

try:
    import knowledge_tools  # noqa: E402
    knowledge_tools.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register knowledge_tools: {_e}")

try:
    import archaeology_tools  # noqa: E402
    archaeology_tools.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register archaeology_tools: {_e}")

try:
    import code_intelligence_tools  # noqa: E402
    code_intelligence_tools.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register code_intelligence_tools: {_e}")

try:
    import harness_tools  # noqa: E402
    harness_tools.register_harness_tools(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register harness_tools: {_e}")

try:
    import notebook  # noqa: E402
    notebook.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register notebook: {_e}")

try:
    import media  # noqa: E402
    media.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to register media: {_e}")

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


if __name__ == "__main__":
    _log("Starting MCP server via mcp.run()...")
    mcp.run()
