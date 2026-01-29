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
import json
import httpx
from typing import Optional
from mcp.server.fastmcp import FastMCP

# Initialize FastMCP server
mcp = FastMCP("claude-code-ui")

# Claude Code UI backend URL (default to localhost:3001)
CLAUDE_CODE_UI_URL = os.environ.get("CLAUDE_CODE_UI_URL", "http://localhost:3001")

# Auth token for API calls (will be set from environment)
AUTH_TOKEN = os.environ.get("CLAUDE_CODE_UI_TOKEN", "")


def get_headers():
    """Get headers for API calls"""
    headers = {"Content-Type": "application/json"}
    if AUTH_TOKEN:
        headers["Authorization"] = f"Bearer {AUTH_TOKEN}"
    return headers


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
async def list_sessions(project_name: str) -> str:
    """
    List all sessions for a specific project.

    Args:
        project_name: The encoded project name (e.g., "-Users-xxx-project")
    """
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
                sessions = response.json()

                if not sessions:
                    return "No active sessions currently running."

                result = []
                for s in sessions:
                    key = s.get('key', 'Unknown')
                    status = s.get('status', 'Unknown')
                    project = s.get('projectPath', 'Unknown')
                    result.append(f"- **{key}**\n  Status: {status}\n  Project: {project}")

                return f"Active sessions ({len(sessions)}):\n\n" + "\n\n".join(result)
            else:
                return f"Error fetching active sessions: HTTP {response.status_code}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def create_session(
    project_path: str,
    initial_message: str,
    model: Optional[str] = "claude-sonnet-4-20250514",
    permission_mode: Optional[str] = "manual"
) -> str:
    """
    Create a new Claude Code session in a project and send an initial message.

    Args:
        project_path: The full path to the project directory
        initial_message: The initial message/task to send to the session
        model: The model to use (default: claude-sonnet-4-20250514)
        permission_mode: Permission handling mode:
            - 'manual': All permissions require user approval (default)
            - 'auto_safe': Auto-allow read-only operations, auto-deny dangerous patterns
            - 'bypass_all': Skip all permission checks (use with caution)
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/create",
                headers=get_headers(),
                json={
                    "projectPath": project_path,
                    "message": initial_message,
                    "model": model,
                    "permissionPolicy": {"mode": permission_mode}
                },
                timeout=60.0
            )

            if response.status_code == 200:
                data = response.json()
                session_id = data.get('sessionId', 'Unknown')
                return f"Session created successfully!\n\nSession ID: {session_id}\nProject: {project_path}\nInitial message sent: {initial_message[:100]}..."
            else:
                return f"Error creating session: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def send_message(
    project_path: str,
    session_id: str,
    message: str
) -> str:
    """
    Send a message to an existing Claude Code session.

    Args:
        project_path: The full path to the project directory
        session_id: The session ID to send the message to
        message: The message to send
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/{session_id}/message",
                headers=get_headers(),
                json={
                    "projectPath": project_path,
                    "message": message
                },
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
    project_name: str,
    session_id: str,
    limit: int = 10
) -> str:
    """
    Get recent messages from a Claude Code session.

    Args:
        project_name: The encoded project name
        session_id: The session ID
        limit: Maximum number of messages to return (default: 10)
    """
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
async def delete_session(project_name: str, session_id: str) -> str:
    """
    Delete a session from a project.

    Args:
        project_name: The encoded project name (e.g., "-Users-xxx-project")
        session_id: The session ID to delete
    """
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
async def delete_project(project_name: str, force: bool = False) -> str:
    """
    Delete a project from Claude Code UI.

    Args:
        project_name: The encoded project name (e.g., "-Users-xxx-project")
        force: If True, delete project even if it has sessions (default: False)
    """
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
            project_name = project_path.replace('/', '-').replace('~', '')
            if project_name.startswith('-'):
                project_name = project_name  # Keep leading dash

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


if __name__ == "__main__":
    mcp.run()
