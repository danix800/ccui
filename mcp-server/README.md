# Claude Code UI MCP Server

MCP (Model Context Protocol) server that enables external agents to interact with Claude Code UI.

## Features

- **list_projects**: List all projects with paths and session counts
- **list_sessions**: List sessions for a specific project
- **get_active_sessions**: Get currently running sessions
- **create_session**: Create a new session and send an initial task
- **send_message**: Send a message to an existing session
- **abort_session**: Stop a running session
- **get_session_messages**: Get recent messages from a session

## Installation

```bash
cd mcp-server
uv venv
uv pip install mcp httpx
```

## Configuration

Add to your Claude Code project's `.mcp.json`:

```json
{
  "mcpServers": {
    "claude-code-ui": {
      "command": "/path/to/mcp-server/.venv/bin/python",
      "args": ["/path/to/mcp-server/server.py"],
      "env": {
        "CLAUDE_CODE_UI_URL": "http://localhost:3001",
        "CLAUDE_CODE_UI_TOKEN": "your-auth-token-if-needed"
      }
    }
  }
}
```

## Usage with AI Master

AI Master uses this MCP server to orchestrate tasks across multiple projects. When configured, AI Master can:

1. List and browse all projects in Claude Code UI
2. Create new sessions in any project
3. Monitor running sessions
4. Send follow-up messages to sessions
5. Abort sessions when needed

## Environment Variables

- `CLAUDE_CODE_UI_URL`: URL of the Claude Code UI backend (default: `http://localhost:3001`)
- `CLAUDE_CODE_UI_TOKEN`: Authentication token for API calls (optional)
