---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-09
updated: 2026-02-12
archived_from: docs/explorations/SESSION_FLOW_OVERVIEW.md
---

# Claude Code UI - Session Management Technical Flow

## Architecture Overview

Claude Code UI is a full-stack web application that manages multiple AI sessions (Claude, Cursor, Codex) with real-time WebSocket communication, persistent storage, and orchestration capabilities.

### Tech Stack

- **Frontend**: React 18 + Vite + TailwindCSS
- **Backend**: Node.js + Express + WebSocket (ws)
- **Database**: SQLite (better-sqlite3) with FTS5 for full-text search
- **AI Integration**: @anthropic-ai/claude-agent-sdk (direct SDK integration, no child processes)

---

## 1. SESSION LIFECYCLE

### 1.1 Session Creation Flow

**Frontend (User sends message):**

```
User Input (ChatInput.tsx)
  ↓
useMessageSubmit.handleSubmit()
  ↓
Prepare message with options:
  - projectPath, cwd
  - sessionId (if resuming) or new
  - provider (claude/cursor/codex)
  - model, permissionMode, images
  ↓
sendMessage({
  type: 'claude-command',
  command: userMessage,
  options: {...}
})
  ↓
WebSocketContext.sendMessage()
  ↓
WebSocket.send(JSON.stringify(message))
```

**Backend (Receives message on /ws):**

```
WebSocket connection (ws-connection-manager.ts)
  ↓
handleChatConnection() - registers new WebSocket
  ↓
ws.on('message') → handleChatCommand(data, writer)
  ↓
queryClaudeSDK(command, options, writer)
  ↓
mapCliOptionsToSDK(options) - converts UI format to SDK format
  ↓
Check for AI Master session
Load MCP configuration
Process images (if any)
Create canUseTool callback for permissions
  ↓
Create Query instance:
  - createPersistentQuerySession() (for browser MCPs)
  - createRegularQuery() (for regular MCPs)
  ↓
addSession(sessionId, queryInstance, ...) - track in session map
  ↓
Run message loop:
  - runPersistentMessageLoop() or runRegularMessageLoop()
  - Iterate through response generator
  - Send WebSocket messages back to client
```

### 1.2 Session Resumption

When a user wants to continue an existing session:

- Frontend passes `sessionId` in options
- `mapCliOptionsToSDK()` sets `resume: sessionId`
- SDK loads previous conversation state
- New messages are appended to existing session

---

## 2. DATABASE SCHEMA & SESSION STORAGE

### 2.1 Core Tables

**session_metadata** - Persists session settings:

```sql
- session_id (PK): Claude Code session ID
- project_path: Associated project directory
- permission_policy: JSON - permission settings (e.g., {"mode":"bypass_all"})
- model: Model used for session
- created_at, updated_at: Timestamps
```

**message_index** - Indexes all session messages for search:

```sql
- id (PK): Auto-increment
- session_id: Session ID
- project_path: Project path
- message_id: Message ID from JSONL
- role: 'user', 'assistant', 'system'
- content: Message text
- tool_calls: JSON tool invocations
- created_at: Message timestamp
```

**messages_fts** - FTS5 virtual table for full-text search:

- Porter stemming tokenizer
- Synced with message_index via triggers
- Enables: `/api/search` endpoint

**master_messages** - Cross-session coordination:

```sql
- from_session_id: Originating session
- type: 'issue_found', 'help_needed', 'task_completed', etc.
- priority: low/normal/high/urgent
- status: pending/processing/handled/dismissed
- response: Notes from handler
```

**orchestration_tasks** - AI Master task tracking:

```sql
- id: UUID
- parent_id: For subtasks
- assigned_session_id: Session executing task
- phase: For parallel execution planning
- status: pending/in_progress/completed/failed/cancelled
- result: JSON output
```

### 2.2 Session Metadata Operations

From `server/database/sessions.ts`:

```typescript
sessionMetadataDb.saveSessionMetadata(sessionId, projectPath, {
  permissionPolicy?: PermissionPolicy,
  model?: string
})

sessionMetadataDb.getSessionMetadata(sessionId)
  → Returns full metadata with parsed permission_policy

sessionMetadataDb.getPermissionPolicy(sessionId)
  → Returns just the permission policy (used in SDK)

sessionMetadataDb.deleteSessionMetadata(sessionId)
  → Cleanup when session ends
```

---

## 3. WEBSOCKET ARCHITECTURE

### 3.1 WebSocket Connection Flow

**Frontend Connection (websocket.ts):**

```typescript
// useWebSocket() hook
wsUrl = `ws://localhost:5173/ws?token=${authToken}`

new WebSocket(wsUrl)
  ↓
ws.onopen → setIsConnected(true)
ws.onmessage → Parse JSON, add _receivedAt timestamp
ws.onerror → Reject promise, trigger reconnect
```

**Backend Connection (ws-connection-manager.ts):**

```typescript
app.get('/ws', authenticateToken, (req, res) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    // Check message type:
    // - 'claude-command' → handleChatConnection()
    // - 'shell-command' → handleShellConnection()
    // - etc.
  });
});
```

### 3.2 WebSocket Message Types

**From Frontend:**

```json
{
  "type": "claude-command",
  "command": "user message text",
  "options": {
    "projectPath": "/path/to/project",
    "sessionId": "session-123",
    "permissionMode": "auto_safe",
    "model": "claude-3-5-sonnet"
  }
}
```

**To Frontend (streaming):**

```json
{
  "type": "message",
  "role": "assistant",
  "content": "partial response...",
  "sessionId": "session-123"
}

{
  "type": "session-created",
  "sessionId": "session-123",
  "projectPath": "/path/to/project"
}

{
  "type": "tool-use",
  "toolName": "read_file",
  "input": {...},
  "requestId": "tool-req-123"
}

{
  "type": "completion",
  "stopReason": "end_turn"
}
```

### 3.3 Message Flow via Writer Pattern

**WebSocketWriter** (ws-connection-manager.ts):

- Wraps raw WebSocket for consistent interface
- Automatically chunks large messages
- Implements backpressure handling
- Used by all stream handlers (Claude SDK, tools, etc.)

---

## 4. CLAUDE SDK INTEGRATION

### 4.1 SDK Session Management

From `server/claude-sdk/session-management.ts`:

```typescript
// Track active sessions
const activeSessions = new Map<string, {
  queryInstance: any,      // SDK Query object
  imagePaths: string[],    // Temp images
  imageDir: string,        // Temp directory
  cwd: string,             // Working directory
  lastInput: string,       // Last user input
  permissionPolicy: any    // Saved permissions
}>()

addSession(sessionId, queryInstance, ...)
  → Stores in activeSessions map

getSession(sessionId)
  → Retrieves for resumption

scheduleSessionRemoval(sessionId, delayMs)
  → Cleanup with delay (allows message delivery)

abortClaudeSDKSession(sessionId)
  → Cancels in-flight query
```

### 4.2 Permission Handling

From `server/claude-sdk/permission-approval.ts`:

**Permission Policy Storage:**

```typescript
// Saved in session_metadata.permission_policy
{
  "mode": "bypass_all" | "auto_safe" | "manual",
  "allowList": ["tool1", "tool2"],
  "denyList": ["dangerous_tool"]
}
```

**Tool Approval Flow:**

```
SDK encounters tool use
  ↓
canUseTool() callback (from tool-executor.ts)
  ↓
Check permissionPolicy.mode:
  - "bypass_all" → Auto-approve
  - "auto_safe" → Check tool safety
  - "manual" → Send to UI for approval
  ↓
If manual approval needed:
  - Send tool-use message via WebSocket
  - Store requestId in pendingApprovals map
  - Wait for UI response
  ↓
UI sends claude-permission-response
  ↓
resolveToolApproval(requestId, response)
  → Resume generator with approval
```

### 4.3 Message Loop Processing

From `server/claude-sdk/message-loop.ts`:

**Regular Message Loop:**

```
for await (const chunk of queryGenerator):
  Process chunk:
  - content_block_start
  - content_block_delta
  - message_delta
  - message_stop
  ↓
  Send via WebSocket:
  - Accumulate deltas
  - Send when thresholds reached (time/size)
  ↓
  Handle tool use:
  - Extract tool input
  - Wait for tool result
  - Continue generator with result
  ↓
  Completion:
  - Save session metadata
  - Update message index
  - Cleanup temp files
  - Send completion event
```

---

## 5. MESSAGE FLOW SEQUENCE

### Complete message flow example:

```
1. USER ACTION (Frontend)
   ChatInput receives text "Build a React component"

2. SUBMISSION (ChatInterface)
   useMessageSubmit.handleSubmit()
   - Creates ChatMessage { type: 'user', content: '...' }
   - Sends WebSocket message

3. WEBSOCKET TRANSMISSION
   ws.send(JSON.stringify({
     type: 'claude-command',
     command: 'Build a React component',
     options: {
       projectPath: '/home/user/project',
       sessionId: 'session-123' (or new),
       model: 'claude-3-5-sonnet',
       permissionMode: 'auto_safe'
     }
   }))

4. BACKEND RECEPTION
   WebSocket message handler:
   handleChatCommand(data, writer)

5. CLAUDE SDK INVOCATION
   queryClaudeSDK('Build a React component', {
     projectPath: '/home/user/project',
     sessionId: 'session-123',
     model: 'claude-3-5-sonnet',
     permissionMode: 'auto_safe'
   }, writer)

6. OPTIONS MAPPING
   mapCliOptionsToSDK(options):
   - Sets cwd, permissionMode, allowedTools, model
   - Loads MCP servers from project
   - Configures system prompt (claude_code preset)
   - Creates canUseTool callback

7. QUERY CREATION
   queryInstance = Query({
     messages: [{ role: 'user', content: 'Build...' }],
     model: 'claude-3-5-sonnet',
     ...mappedOptions
   })

8. SESSION TRACKING
   addSession('session-123', queryInstance, [], null, cwd, command, permissionPolicy)

9. MESSAGE LOOP ITERATION
   for await (const chunk of queryInstance):
     - Handle content_block_start
     - Accumulate content_block_delta
     - Send partial message to WebSocket:
       { type: 'message', role: 'assistant', content: 'partial...', sessionId: 'session-123' }

10. TOOL INVOCATION (if Claude uses tools)
    Tool use detected:
    - Send tool-use message to WebSocket
    - canUseTool() checks permission
    - If manual: wait for UI approval (WebSocket message)
    - Execute tool
    - Continue generator with result
    - Resume streaming

11. COMPLETION
    message_stop event:
    - Send completion event
    - Save to message_index
    - Update session_metadata
    - Schedule session cleanup

12. FRONTEND UPDATES
    WebSocket messages received:
    { type: 'session-created', sessionId: 'session-123' }
    { type: 'message', role: 'assistant', content: '...' }
    { type: 'completion', stopReason: 'end_turn' }

    Update ChatMessages state → Render in UI
```

---

## 6. REST API ENDPOINTS FOR SESSIONS

### Project & Session APIs

**GET /api/projects**

- Returns all projects with sessions metadata
- Each project includes: sessions[], sessionMeta, cursorSessions[]

**GET /api/projects/:projectName/messages**

- Query: ?sessionId=&limit=&offset=
- Returns messages for a session (pagination supported)

**DELETE /api/projects/:projectName/sessions/:sessionId**

- Deletes specific session

**DELETE /api/projects/:projectName/sessions?force=true**

- Deletes all sessions for project

**POST /api/projects/:projectName/sessions/:sessionId/rename**

- Body: { newName: string }
- Renames session

### Search APIs

**POST /api/search/messages**

- Body: { query: string, projectPath?, sessionId?, limit?, offset? }
- Returns full-text search results with snippets

### Internal APIs (localhost only, no auth)

**GET /api/internal/sessions**

- Returns active PTY/SDK sessions
- Used by AI Master for orchestration

---

## 7. AI MASTER ORCHESTRATION

### AI Master Workspace

```
${USER_HOME}/.claude-code-ui/ai-master/
  ├── CLAUDE.md        (dynamically generated)
  ├── .config/mcp.json (MCP server config)
  └── sessions/        (session JSONL files)
```

### Orchestration Flow

```
AI Master session (auto-permissions enabled)
  ↓
Detects work via master_messages table
  ↓
Creates orchestration_tasks with phases
  ↓
Delegates to child sessions via MCP create_session tool
  ↓
Child sessions report back via master_messages
  ↓
AI Master aggregates results
```

---

## 8. KEY FILES SUMMARY

### Backend Core

- **server/index.ts** - Server entry point, imports modular components
- **server/index/api-routes.ts** - Route mounting (29,915 bytes)
- **server/index/websocket-handler.ts** - Creates WebSocket server
- **server/index/ws-connection-manager.ts** - WebSocket lifecycle management
- **server/index/ws-chat-handler.ts** - Chat message routing (10,481 bytes)
- **server/database/sessions.ts** - Session metadata & message indexing (14,195 bytes)
- **server/claude-sdk/core.ts** - Main queryClaudeSDK function (13,051 bytes)
- **server/claude-sdk/message-loop.ts** - Message iteration & tool handling (10,155 bytes)
- **server/claude-sdk/permission-approval.ts** - Permission request handling (9,227 bytes)

### Frontend Core

- **src/contexts/WebSocketContext.tsx** - WebSocket context provider
- **src/utils/websocket.ts** - WebSocket connection management (200+ lines)
- **src/features/chat/components/ChatInterface.tsx** - Main chat component
- **src/features/chat/components/ChatInput/useMessageSubmit.ts** - Message sending logic
- **src/hooks/useProjects.ts** - Project/session state management (18,678 bytes)
- **src/hooks/useCommandHandling.ts** - Slash command execution

### Database

- **server/database/init.sql** - Schema (177 lines)
  - session_metadata
  - message_index + messages_fts (FTS5)
  - master_messages
  - orchestration_tasks

---

## 9. SESSION STATE LIFECYCLE

```
1. CREATED
   - New sessionId generated
   - session_metadata record created
   - Session tracked in activeSessions map

2. ACTIVE
   - User sending/receiving messages
   - queryInstance in memory
   - Messages streamed via WebSocket

3. TOOL_PENDING (if manual permissions)
   - Waiting for user approval
   - requestId stored in pendingApprovals map
   - Generator paused

4. RESUMED
   - User can resume with same sessionId
   - sdkOptions.resume = sessionId
   - Previous messages loaded from JSONL
   - New messages appended

5. COMPLETED
   - message_stop event received
   - Session metadata saved
   - queryInstance removed after delay
   - Messages indexed in database

6. ARCHIVED
   - Old sessions moved to history
   - Still queryable via /api/projects/:name/messages
   - Full-text searchable via /api/search/messages
```

---

## 10. PERMISSION POLICY PERSISTENCE

**Problem Solved:**

- Permission decisions need to survive memory restarts
- Child sessions need to inherit parent permission settings

**Solution:**

```
1. Permission policy saved in session_metadata.permission_policy:
   { "mode": "bypass_all|auto_safe|manual", ... }

2. When resuming session:
   getPermissionPolicy(sessionId) → retrieve from DB
   Pass to mapCliOptionsToSDK() → included in SDK options

3. AI Master sessions auto-granted certain tools:
   getAIMasterOrchestrationTools() → includes in allowedTools

4. Child sessions inherit parent policy via MCP create_session:
   Pass permission_policy in options → saved in child session_metadata
```

---

## 11. MULTI-SESSION SUPPORT

### Simultaneous Sessions

- Each session has unique sessionId
- activeSessions map tracks multiple concurrent queries
- Each has own queryInstance, writer, permissions

### Cross-Tab Communication

- WebSocket broadcasts project updates to all connected clients
- "projects_updated" message notifies split-view panels
- External message detection prevents data loss when viewing inactive sessions

### Session Message Merging

- Multiple chat panels can view same session
- Messages loaded from JSONL for consistency
- New messages streamed to all listeners

---

## 12. ERROR HANDLING & RECOVERY

**WebSocket Reconnection:**

- Automatic reconnect with exponential backoff
- Re-authenticates with token
- Replays pending messages

**Session Abort:**

- User clicks Stop/Abort button
- abortClaudeSDKSession(sessionId) cancels generator
- Sends abort-session message to frontend
- Cleans up resources

**Permission Request Timeout:**

- Tool approval pending for >5 min
- Auto-deny or timeout
- Graceful degradation

---

## 13. PERFORMANCE OPTIMIZATIONS

### Message Memory Management

```typescript
MAX_MESSAGES_PER_SESSION = 500
MAX_TOTAL_MESSAGES = 2000

cullMessages(messages) - keeps most recent, per-session limits
```

### Database Indexing

```sql
idx_session_metadata_project
idx_message_index_session
idx_message_index_created
idx_master_messages_status
idx_orchestration_tasks_phase
```

### Message Streaming

- Chunked delivery to prevent large payloads
- Backpressure handling via writer pattern
- Temp files for images instead of memory storage

---

## Summary

The session system is a sophisticated pipeline:

1. **Frontend** sends messages via authenticated WebSocket
2. **Backend** receives, maps to SDK format, loads permissions from DB
3. **SDK** streams responses, requesting tool permissions as needed
4. **Permission approval** pauses/resumes generator
5. **Messages** indexed in database for search and history
6. **Session metadata** persists across restarts
7. **AI Master** orchestrates cross-session coordination
8. **Multi-session** support with real-time synchronization across tabs/panels

All session state (messages, permissions, settings) is persistent via SQLite, allowing sessions to survive server restarts and be resumed at any time.
