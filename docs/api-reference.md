# Claude Code UI API Reference

## Overview

Claude Code UI provides a REST API for web application functionality and WebSocket endpoints for real-time communication. The API is organized into different categories based on authentication requirements and access patterns.

## Base URL

```
http://localhost:<PORT>
```

Default port is 3001, but the application will automatically find an available port in the range 3001-3100.

## Authentication

Most API endpoints require JWT authentication. Include the token in the `Authorization` header:

```
Authorization: Bearer <jwt_token>
```

### Authentication States

- **Public**: No authentication required
- **JWT Required**: Requires valid JWT token in Authorization header
- **Localhost Only**: Only accessible from localhost (127.0.0.1)

## API Categories

### Health Check

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` | Public | Health check endpoint |

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-02-05T10:30:00.000Z"
}
```

### Authentication APIs

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/auth/status` | Public | Check auth status and setup requirements |
| POST | `/api/auth/register` | Public | User registration (only if no users exist) |
| POST | `/api/auth/login` | Public | User login |
| GET | `/api/auth/user` | JWT | Get current user info |
| POST | `/api/auth/logout` | JWT | Logout (token removal) |

#### Auth Status Response
```json
{
  "needsSetup": false,
  "isAuthenticated": false
}
```

#### Login/Register Request
```json
{
  "username": "string (min 3 chars)",
  "password": "string (min 6 chars)"
}
```

#### Login/Register Response
```json
{
  "success": true,
  "user": {
    "id": 1,
    "username": "string"
  },
  "token": "jwt_token_string"
}
```

### Internal APIs (Localhost Only)

These endpoints are restricted to localhost and are primarily used by the AI Master MCP server.

#### Project Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/internal/projects` | List all projects |
| GET | `/api/internal/projects/:projectName/sessions` | Get sessions for a project |
| GET | `/api/internal/projects/:projectName/sessions/:sessionId/messages` | Get session messages |
| DELETE | `/api/internal/projects/:projectName/sessions/:sessionId` | Delete a session |
| DELETE | `/api/internal/projects/:projectName` | Delete a project |
| POST | `/api/internal/projects/add` | Add a new project |

#### Session Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/internal/active-sessions` | Get all active sessions |
| POST | `/api/internal/sessions/create` | Create session and send initial message |
| GET | `/api/internal/sessions/request/:requestId` | Get session info by request ID |
| POST | `/api/internal/sessions/:sessionId/message` | Send message to existing session |
| POST | `/api/internal/sessions/:sessionId/abort` | Abort a running session |
| POST | `/api/internal/sessions/:sessionId/summary` | Set session summary |

#### Master Messages (Cross-session coordination)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/internal/master/messages` | Create message to AI Master |
| GET | `/api/internal/master/messages/pending` | Get pending messages for AI Master |
| GET | `/api/internal/master/messages/stats` | Get message queue statistics |
| GET | `/api/internal/master/messages/recent` | Get recent messages |
| GET | `/api/internal/master/messages/:messageId` | Get specific message |
| PATCH | `/api/internal/master/messages/:messageId` | Update message status |

#### Orchestration Tasks

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/internal/orchestration/tasks` | Create orchestration task |
| GET | `/api/internal/orchestration/tasks` | List orchestration tasks |
| GET | `/api/internal/orchestration/tasks/ready` | Get ready tasks |
| GET | `/api/internal/orchestration/stats` | Get orchestration statistics |
| GET | `/api/internal/orchestration/tasks/:taskId` | Get task by ID |
| PUT | `/api/internal/orchestration/tasks/:taskId` | Update task status |
| DELETE | `/api/internal/orchestration/tasks/:taskId` | Delete task |

#### AI Master Communication

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/internal/ai-master/send` | Send message directly to AI Master |

### User APIs (JWT Required)

#### Project Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/projects` | List all projects |
| GET | `/api/projects/:projectName/sessions` | Get sessions for a project |
| GET | `/api/projects/:projectName/sessions/:sessionId/messages` | Get messages for a session |
| PUT | `/api/projects/:projectName/rename` | Rename a project |
| DELETE | `/api/projects/:projectName/sessions/:sessionId` | Delete a session |
| DELETE | `/api/projects/:projectName/sessions` | Delete all sessions from project |
| DELETE | `/api/projects/:projectName` | Delete a project |
| POST | `/api/projects/create` | Create a new project |

#### File Management

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/projects/:projectName/files` | Get file tree for project |
| GET | `/api/projects/:projectName/file` | Read file content |
| PUT | `/api/projects/:projectName/file` | Save file content |
| GET | `/api/projects/:projectName/files/content` | Serve binary file content |

#### Filesystem Browsing

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/browse-filesystem` | Browse filesystem for project creation |
| POST | `/api/create-folder` | Create a new folder |

#### Session Utilities

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/active-sessions` | Get all active sessions |
| POST | `/api/sessions/:sessionId/acknowledge` | Acknowledge completed session |
| GET | `/api/projects/:projectName/sessions/:sessionId/token-usage` | Get token usage for session |

#### AI Master Integration

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/ai-master/workspace` | Get AI Master workspace info |

#### Media & Transcription

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/transcribe` | Audio transcription with OpenAI Whisper |
| POST | `/api/projects/:projectName/upload-images` | Upload and process images |

#### System Management

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/system/update` | Update system (git pull + npm install) |

#### Route Groups

The following route groups are mounted under `/api/`:

- `/api/git` - Git operations (JWT required)
- `/api/mcp` - MCP (Model Context Protocol) operations (JWT required)
- `/api/cursor` - Cursor AI integration (JWT required)
- `/api/taskmaster` - Task management (JWT required)
- `/api/mcp-utils` - MCP utilities (JWT required)
- `/api/commands` - Custom commands (JWT required)
- `/api/settings` - User settings (JWT required)
- `/api/cli` - CLI authentication (JWT required)
- `/api/user` - User management (JWT required)
- `/api/codex` - OpenAI Codex integration (JWT required)
- `/api/agent` - Agent operations (API key auth)

## WebSocket APIs

The application provides two WebSocket endpoints for real-time communication:

### Chat WebSocket (`/ws`)

Handles AI chat sessions with Claude, Cursor, and Codex.

**Connection:**
```javascript
const ws = new WebSocket('ws://localhost:3001/ws?token=<jwt_token>');
```

#### Client → Server Messages

##### Claude Command
```json
{
  "type": "claude-command",
  "command": "string", // User message/command
  "options": {
    "projectPath": "string",
    "sessionId": "string", // Optional for resume
    "model": "string",
    "permissionPolicy": {
      "mode": "auto_safe|manual|bypass_all"
    }
  }
}
```

##### Cursor Command
```json
{
  "type": "cursor-command",
  "command": "string",
  "options": {
    "cwd": "string",
    "sessionId": "string", // Optional
    "model": "string"
  }
}
```

##### Codex Command
```json
{
  "type": "codex-command",
  "command": "string",
  "options": {
    "projectPath": "string",
    "sessionId": "string", // Optional
    "model": "string"
  }
}
```

##### Abort Session
```json
{
  "type": "abort-session",
  "sessionId": "string",
  "provider": "claude|cursor|codex" // Optional, defaults to claude
}
```

##### Permission Response
```json
{
  "type": "claude-permission-response",
  "requestId": "string",
  "allow": boolean,
  "updatedInput": "string", // Optional
  "message": "string", // Optional
  "rememberEntry": "object" // Optional
}
```

##### Check Session Status
```json
{
  "type": "check-session-status",
  "sessionId": "string",
  "provider": "claude|cursor|codex"
}
```

##### Get Active Sessions
```json
{
  "type": "get-active-sessions"
}
```

#### Server → Client Messages

##### Session Created
```json
{
  "type": "session-created",
  "sessionId": "string",
  "projectPath": "string"
}
```

##### Claude Response
```json
{
  "type": "claude-response",
  "sessionId": "string",
  "content": "string",
  "timestamp": "number"
}
```

##### Claude Complete
```json
{
  "type": "claude-complete",
  "sessionId": "string"
}
```

##### Claude Error
```json
{
  "type": "claude-error",
  "error": "string",
  "sessionId": "string"
}
```

##### Permission Request
```json
{
  "type": "claude-permission-request",
  "requestId": "string",
  "toolName": "string",
  "toolInput": "object",
  "sessionId": "string"
}
```

##### Token Budget
```json
{
  "type": "token-budget",
  "used": "number",
  "total": "number",
  "sessionId": "string"
}
```

##### Session Status
```json
{
  "type": "session-status",
  "sessionId": "string",
  "provider": "string",
  "isProcessing": "boolean"
}
```

##### Active Sessions
```json
{
  "type": "active-sessions",
  "sessions": {
    "claude": "array",
    "cursor": "array",
    "codex": "array"
  }
}
```

##### User Message (Broadcast)
```json
{
  "type": "user-message",
  "sessionId": "string",
  "content": "string",
  "timestamp": "number"
}
```

##### Session Aborted
```json
{
  "type": "session-aborted",
  "sessionId": "string",
  "provider": "string",
  "success": "boolean"
}
```

##### Projects Updated
```json
{
  "type": "projects_updated",
  "projects": "array",
  "timestamp": "string",
  "changeType": "string",
  "changedFile": "string"
}
```

##### Loading Progress
```json
{
  "type": "loading_progress",
  "progress": "number",
  "status": "string"
}
```

### Shell WebSocket (`/shell`)

Handles terminal/shell sessions for running commands.

**Connection:**
```javascript
const ws = new WebSocket('ws://localhost:3001/shell?token=<jwt_token>');
```

#### Client → Server Messages

##### Initialize Shell
```json
{
  "type": "init",
  "projectPath": "string",
  "sessionId": "string", // Optional
  "hasSession": "boolean",
  "provider": "claude|cursor|plain-shell",
  "initialCommand": "string", // Optional
  "isPlainShell": "boolean",
  "cols": "number", // Terminal width
  "rows": "number"  // Terminal height
}
```

##### Input
```json
{
  "type": "input",
  "data": "string" // Raw input data to send to shell
}
```

##### Resize Terminal
```json
{
  "type": "resize",
  "cols": "number",
  "rows": "number"
}
```

#### Server → Client Messages

##### Output
```json
{
  "type": "output",
  "data": "string" // Raw terminal output
}
```

##### URL Open
```json
{
  "type": "url_open",
  "url": "string" // URL that should be opened in browser
}
```

## Data Models

### Project
```json
{
  "name": "string",
  "displayName": "string",
  "fullPath": "string",
  "sessionCount": "number",
  "lastActivity": "string"
}
```

### Session
```json
{
  "id": "string",
  "timestamp": "string",
  "messageCount": "number",
  "preview": "string"
}
```

### Message
```json
{
  "id": "string",
  "type": "user|assistant",
  "content": "string",
  "timestamp": "string",
  "tokens": {
    "input": "number",
    "output": "number"
  }
}
```

### User
```json
{
  "id": "number",
  "username": "string"
}
```

### File Tree Item
```json
{
  "name": "string",
  "path": "string",
  "type": "file|directory",
  "size": "number",
  "modified": "string",
  "permissions": "string",
  "permissionsRwx": "string",
  "children": "array" // For directories
}
```

## Error Responses

All API endpoints return errors in this format:

```json
{
  "error": "Error message description"
}
```

Common HTTP status codes:
- `400` - Bad Request (invalid parameters)
- `401` - Unauthorized (invalid or missing token)
- `403` - Forbidden (insufficient permissions)
- `404` - Not Found (resource doesn't exist)
- `409` - Conflict (resource already exists)
- `500` - Internal Server Error

## Rate Limiting

Currently, no rate limiting is implemented, but this may be added in future versions.

## WebSocket Authentication

WebSocket connections require authentication via:
1. Query parameter: `?token=<jwt_token>`
2. Authorization header: `Authorization: Bearer <jwt_token>`

Platform mode (VITE_IS_PLATFORM=true) bypasses authentication and uses the first user in the database.

## Session Status Constants

```javascript
const SESSION_STATUS = {
  RUNNING: 'running',          // Task is actively running
  WAITING_INPUT: 'waiting_input', // Waiting for user input
  COMPLETED: 'completed',      // Task completed successfully
  FAILED: 'failed',            // Task failed
  IDLE: 'idle'                 // Session exists but idle
};
```

## Permission Modes

- `auto_safe`: Auto-allow safe operations, show writes in UI, auto-deny dangerous
- `manual`: All operations require UI approval
- `bypass_all`: Skip all permission checks (not recommended)