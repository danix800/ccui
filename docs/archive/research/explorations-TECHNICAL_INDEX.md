---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-09
updated: 2026-02-12
archived_from: docs/explorations/TECHNICAL_INDEX.md
---

# Claude Code UI - Technical Index

## Quick Navigation

This index provides quick access to key technical documentation and code locations for understanding Claude Code UI's session management system.

---

## Documentation Files

**Main Overview:**

- `/SESSION_FLOW_OVERVIEW.md` - Comprehensive technical guide (13 sections)
- `/ARCHITECTURE_DIAGRAM.txt` - Visual architecture with data flows

---

## Key Technical Concepts

### 1. Session Lifecycle

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 1 & 9
- **Files**:
  - `server/claude-sdk/session-management.ts` - Session tracking
  - `server/database/sessions.ts` - Database operations
  - `src/hooks/useProjects.ts` - Frontend state management

### 2. WebSocket Communication

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 3
- **Files**:
  - `src/utils/websocket.ts` - Frontend WebSocket hook
  - `src/contexts/WebSocketContext.tsx` - Context provider
  - `server/index/ws-connection-manager.ts` - Server connection handling
  - `server/index/ws-chat-handler.ts` - Chat message routing

### 3. Claude SDK Integration

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 4
- **Files**:
  - `server/claude-sdk/core.ts` - Main queryClaudeSDK function
  - `server/claude-sdk/message-loop.ts` - Message streaming
  - `server/claude-sdk/permission-approval.ts` - Permission handling
  - `server/claude-sdk/tool-executor.ts` - Tool execution

### 4. Database Layer

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 2
- **Files**:
  - `server/database/init.sql` - Database schema
  - `server/database/sessions.ts` - Session metadata & message indexing
  - `server/database/connection.ts` - Database connection

### 5. Permission System

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 4.2, 10
- **Files**:
  - `server/claude-sdk/permission-approval.ts` (9,227 bytes)
  - `server/database/sessions.ts` (lines 126-205) - sessionMetadataDb
  - `server/permission-evaluator.ts` - Permission rules

### 6. AI Master Orchestration

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 7
- **Files**:
  - `server/index/ai-master.ts` - AI Master setup
  - `server/database/orchestration.ts` - Task tracking

### 7. Frontend Message Sending

- **Location**: SESSION_FLOW_OVERVIEW.md - Section 5
- **Files**:
  - `src/features/chat/components/ChatInput/useMessageSubmit.ts` - Message prep
  - `src/features/chat/components/ChatInterface.tsx` - Chat UI
  - `src/hooks/useCommandHandling.ts` - Command execution

---

## File Sizes (Quick Reference)

### Backend

```
server/index/api-routes.ts              29,915 bytes
server/database/sessions.ts             14,195 bytes
server/claude-sdk/core.ts               13,051 bytes
server/claude-sdk/message-loop.ts       10,155 bytes
server/index/ws-chat-handler.ts         10,481 bytes
server/claude-sdk/permission-approval.ts 9,227 bytes
server/permission-evaluator.ts          11,609 bytes
```

### Frontend

```
src/hooks/useProjects.ts                18,678 bytes
src/hooks/useCommandHandling.ts          9,649 bytes
src/utils/websocket.ts                   200+ lines
```

### Database

```
server/database/init.sql                177 lines (5 major tables)
```

---

## Database Schema Quick Reference

### Core Tables

1. **session_metadata** - Session settings & permissions
2. **message_index** - Indexed messages (for search)
3. **messages_fts** - FTS5 full-text search table
4. **master_messages** - Cross-session coordination
5. **orchestration_tasks** - AI Master task tracking

**Key Query Patterns:**

- Load permission policy: `sessionMetadataDb.getPermissionPolicy(sessionId)`
- Search messages: `/api/search/messages` (POST)
- Get session messages: `/api/projects/:name/messages?sessionId=...`

---

## API Endpoints Summary

### WebSocket (Real-time)

- **Protocol**: `ws://localhost:PORT/ws?token=...`
- **Message Types**: `claude-command`, `cursor-command`, `shell-command`, `claude-permission-response`

### REST (Session Management)

- `GET /api/projects` - List projects with sessions
- `GET /api/projects/:name/messages` - Get session messages
- `POST /api/search/messages` - Full-text search

### Internal APIs (localhost only)

- `GET /api/internal/sessions` - Active sessions (for AI Master)

---

## Message Flow Sequence

```
User Input
  ↓ (ChatInput/useMessageSubmit)
WebSocket Send
  ↓ (Network)
Backend Handler (handleChatCommand)
  ↓
queryClaudeSDK()
  ↓
mapCliOptionsToSDK()
  ├─ Load permissionPolicy from DB
  ├─ Load MCP servers
  └─ Create canUseTool callback
  ↓
Create Query Instance
  ↓
addSession() - Track in activeSessions map
  ↓
runMessageLoop()
  ├─ for await (chunk of generator)
  ├─ Send content via WebSocket
  ├─ Handle tool use:
  │  ├─ canUseTool() checks permission_policy
  │  ├─ If manual: wait for UI approval
  │  └─ Execute tool, resume
  └─ Save to DB on completion
  ↓
Frontend Updates (useAppWebSocket)
  ↓
React State Updates (ChatMessages)
  ↓
UI Re-renders
```

---

## Permission Policy Flow

```
1. Permission policy saved in DB:
   session_metadata.permission_policy = JSON

2. When resuming session:
   getPermissionPolicy(sessionId) → retrieve from DB

3. Pass to SDK:
   mapCliOptionsToSDK() → includes in SDK options

4. Permission checking:
   canUseTool() callback checks mode:
   - "bypass_all" → auto-approve
   - "auto_safe" → check tool safety
   - "manual" → send to UI for approval

5. Manual approval flow:
   - Tool pending → send tool-use message
   - Store requestId in pendingApprovals map
   - Wait for UI response
   - UI sends claude-permission-response
   - resolveToolApproval(requestId) → resume generator
```

---

## Session State Lifecycle

```
CREATED
  ↓ (User sends message)
ACTIVE
  ├─ NEW (no resumption)
  └─ RESUMED (with sessionId)
  ↓ (Streaming messages)
TOOL_PENDING (if manual permissions)
  ├─ Wait for user approval
  └─ Resume generator
  ↓
COMPLETED
  ├─ Save session_metadata
  ├─ Index messages in DB
  └─ Schedule cleanup
  ↓
ARCHIVED
  ├─ Queryable via API
  └─ Full-text searchable
```

---

## Key Callbacks & Hooks

### Frontend

- `useWebSocket()` - WebSocket connection management
- `useProjects()` - Project/session state
- `useMessageSubmit()` - Message preparation & sending
- `useCommandHandling()` - Slash command execution
- `useAppWebSocket()` - WebSocket message handling

### Backend

- `queryClaudeSDK()` - Main SDK entry point
- `canUseTool()` - Permission checking callback
- `handleChatCommand()` - Message routing
- `addSession()` - Session tracking

---

## Performance Optimizations

### Message Memory Management

- `MAX_MESSAGES_PER_SESSION = 500`
- `MAX_TOTAL_MESSAGES = 2000`
- `cullMessages()` function in `src/utils/websocket.ts`

### Database Indexing

```sql
idx_session_metadata_project
idx_message_index_session
idx_message_index_created
idx_master_messages_status
idx_orchestration_tasks_phase
```

### Message Streaming

- Chunked delivery (WebSocketWriter)
- Backpressure handling
- Temp files for images (not memory)

---

## Error Handling & Recovery

### WebSocket

- Automatic reconnection with exponential backoff
- Re-authentication with token
- Message replay

### Session Management

- `abortClaudeSDKSession()` - Cancel in-flight query
- Timeout handling for permission requests
- Graceful degradation

---

## Testing & Debugging

### Key Debug Points

1. **WebSocket Messages**: Check Network tab in browser DevTools
2. **Session Creation**: Look for "session-created" message
3. **Permission Requests**: Search for "tool-use" message type
4. **Database**: Query `session_metadata` and `message_index` tables
5. **Active Sessions**: Check `activeSessions` map in memory (server-side)

### Log Patterns

- `[DEBUG]` - Detailed tracing
- `[INFO]` - General information
- `[OK]` - Success messages
- `[WARN]` - Warnings
- `[ERROR]` - Errors

---

## Advanced Topics

### Multi-Session Support

- Each session has unique `sessionId`
- `activeSessions` map tracks concurrent sessions
- Cross-tab communication via WebSocket broadcasts

### AI Master Orchestration

- Auto-permissions for orchestration tools
- Task decomposition with phases
- Cross-session coordination via `master_messages` table

### Session Resumption

- Supported via `sessionId` in options
- SDK loads previous context from JSONL
- New messages appended to existing session
- Permission policy inherited from saved state

---

## Useful Commands

### Inspect Database

```bash
# List sessions
sqlite3 server/database/auth.db "SELECT * FROM session_metadata;"

# Search messages
sqlite3 server/database/auth.db "SELECT * FROM message_index WHERE role='assistant' LIMIT 5;"

# Full-text search
sqlite3 server/database/auth.db "SELECT * FROM messages_fts WHERE messages_fts MATCH 'react' LIMIT 5;"
```

### Monitor WebSocket

```javascript
// In browser console
const ws = new WebSocket('ws://localhost:PORT/ws?token=...');
ws.onmessage = (e) => console.log('Received:', JSON.parse(e.data));
ws.send(JSON.stringify({ type: 'claude-command', command: 'test', options: {} }));
```

---

## Related Files Not Directly in Session Management

- `server/routes/` - REST API endpoints
- `server/services/` - Service layer
- `server/utils/` - Utility functions
- `src/components/` - React components
- `shared/` - Shared types/constants

---

## How to Use This Index

1. **For understanding flow**: Read SESSION_FLOW_OVERVIEW.md
2. **For architecture**: Look at ARCHITECTURE_DIAGRAM.txt
3. **For specific feature**: Use the file locations in this index
4. **For quick reference**: Use the summary tables above
5. **For debugging**: Use the testing & debugging section

---

Last Updated: 2026-02-09
