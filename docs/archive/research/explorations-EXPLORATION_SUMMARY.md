---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-09
updated: 2026-02-09
archived_from: docs/explorations/EXPLORATION_SUMMARY.md
---

# Claude Code UI - Session Management Exploration Summary

## Overview

This exploration provides a comprehensive technical overview of how Claude Code UI manages AI sessions, handles real-time communication, and persists state across server restarts.

**Date**: 2026-02-09
**Worktree**: `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring`
**Branch**: `feature/refactoring`

---

## What Was Explored

### 1. Session Creation & Management
- How users send messages through the UI
- Session lifecycle from creation to archival
- Session resumption and persistence
- Multi-session support with concurrent operations

### 2. Frontend Architecture
- React-based UI with hooks for state management
- WebSocket context for real-time communication
- Message submission pipeline (useMessageSubmit)
- Project and session state management

### 3. Backend Session Processing
- Express server setup with WebSocket support
- Message routing and handling
- Claude SDK integration (direct, no child processes)
- Permission approval workflow

### 4. Database Schema
- SQLite with 5 core tables
- FTS5 full-text search for message discovery
- Session metadata persistence for permissions
- Cross-session coordination tables

### 5. Communication Protocols
- WebSocket for real-time bidirectional communication
- REST APIs for session management
- Message types (claude-command, tool-use, etc.)
- Error handling and recovery

### 6. Permission & Tool Management
- Permission policies (bypass_all, auto_safe, manual)
- Tool approval workflow with UI interaction
- Async permission handling via pendingApprovals map
- Permission persistence across session restarts

### 7. Advanced Features
- AI Master orchestration
- Multi-tab/panel synchronization
- Message indexing for search
- Image handling and storage

---

## Key Findings

### Session Flow (User to AI to DB)

```
User Types in Chat
    ↓
useMessageSubmit prepares message
    ↓
WebSocket sends {type: 'claude-command', command, options}
    ↓
Backend handleChatCommand routes to queryClaudeSDK
    ↓
mapCliOptionsToSDK loads permissions from DB
    ↓
SDK Query instance created and tracked
    ↓
runMessageLoop iterates generator, sends chunks via WebSocket
    ↓
On completion: save to message_index (search), update session_metadata
    ↓
Frontend receives messages, updates UI state
    ↓
All state persisted in SQLite (survives restarts)
```

### Permission Architecture

Permission decisions are persistent:
- Saved in `session_metadata.permission_policy` (JSON)
- Loaded when resuming sessions
- Three modes:
  - `bypass_all`: Auto-approve all tools
  - `auto_safe`: Check tool safety
  - `manual`: Send requests to UI for approval
- Manual approvals pause/resume generator via pendingApprovals map

### Database-First Approach

All session state is persisted:
- Messages indexed for full-text search
- Session settings saved immediately
- Supports session resumption without connection
- Messages queryable and searchable at any time

---

## Documentation Created

### 1. SESSION_FLOW_OVERVIEW.md (651 lines)
Comprehensive 13-section guide covering:
- Session lifecycle
- Database schema
- WebSocket architecture
- Claude SDK integration
- Complete message flow sequence
- REST API endpoints
- AI Master orchestration
- Key files summary
- Session state lifecycle
- Permission policy persistence
- Multi-session support
- Error handling
- Performance optimizations

### 2. ARCHITECTURE_DIAGRAM.txt (296 lines)
Visual representation showing:
- Browser to server data flow
- WebSocket connection layers
- Backend message routing
- Claude SDK pipeline
- Database tables and relationships
- Memory state maps
- REST API endpoints
- Complete message flow example

### 3. TECHNICAL_INDEX.md (300+ lines)
Quick reference containing:
- Documentation file locations
- Key technical concepts with file locations
- File sizes and locations
- Database schema quick reference
- API endpoints summary
- Message flow sequence
- Permission policy flow
- Session state lifecycle
- Key callbacks and hooks
- Performance optimizations
- Testing & debugging guide
- Advanced topics
- Useful commands

### 4. CODE_SNIPPETS_REFERENCE.md (650+ lines)
Working code examples for:
- Frontend message sending
- WebSocket context setup
- WebSocket connection management
- Backend handler setup
- Chat message handling
- Claude SDK invocation
- Options mapping
- Session management
- Message loop processing
- Permission approval
- Database operations
- Search implementation
- API endpoints

---

## Key Files Identified

### Backend Core (Session Management)
- `server/index.ts` - Entry point
- `server/index/api-routes.ts` - Route mounting (29,915 bytes)
- `server/index/ws-connection-manager.ts` - WebSocket lifecycle
- `server/index/ws-chat-handler.ts` - Chat routing (10,481 bytes)
- `server/claude-sdk/core.ts` - Main SDK entry (13,051 bytes)
- `server/claude-sdk/session-management.ts` - Session tracking
- `server/claude-sdk/message-loop.ts` - Streaming (10,155 bytes)
- `server/claude-sdk/permission-approval.ts` - Permissions (9,227 bytes)

### Frontend Core
- `src/contexts/WebSocketContext.tsx` - Context provider
- `src/utils/websocket.ts` - Connection management
- `src/features/chat/components/ChatInterface.tsx` - Main UI
- `src/features/chat/components/ChatInput/useMessageSubmit.ts` - Message prep
- `src/hooks/useProjects.ts` - Project/session state (18,678 bytes)

### Database
- `server/database/init.sql` - Schema (177 lines)
- `server/database/sessions.ts` - Operations (14,195 bytes)
- `server/database/connection.ts` - Connection management

---

## Technical Highlights

### Direct SDK Integration
- No child processes
- Direct generator-based streaming
- In-memory session tracking
- Async/await throughout

### Real-Time Communication
- Authenticated WebSocket with token
- Chunked message delivery
- Backpressure handling
- Automatic reconnection

### Persistent State
- SQLite for durability
- Indexed messages for search
- Permission policies saved
- Session metadata queryable

### Permission System
- Async approval workflow
- UI integration for manual mode
- Timeout handling (5 min auto-deny)
- Policy inheritance for child sessions

### Performance
- Message culling (500 per session, 2000 total)
- Database indexing strategy
- FTS5 virtual tables
- Chunked streaming

---

## How Sessions Persist Across Restarts

1. **In-Memory State**: `activeSessions` map holds current sessions (lost on restart)
2. **Database State**: All metadata saved to SQLite
3. **On Resumption**:
   - User provides sessionId to resume
   - Frontend sends `sessionId` in options
   - `mapCliOptionsToSDK()` loads permission_policy from DB
   - SDK loads previous context from JSONL files
   - New messages appended to existing session

---

## Multi-Session Support

- Each session has unique `sessionId`
- Multiple concurrent sessions tracked in `activeSessions` map
- Each session has own `queryInstance`, writer, and permissions
- Cross-tab communication via WebSocket broadcasts
- External message detection prevents data loss

---

## Permission Approval Flow

```
Tool use detected
    ↓
canUseTool() callback invoked
    ↓
Check permission_policy mode:
    ├─ bypass_all → auto-approve
    ├─ auto_safe → check safety
    └─ manual → need approval
    ↓
If manual:
    ├─ Generate requestId
    ├─ Send tool-use message to UI
    ├─ Store in pendingApprovals map
    ├─ Pause generator (Promise)
    ├─ Wait for UI response
    └─ UI sends claude-permission-response
    ↓
resolveToolApproval() resumes generator
    ↓
Tool executed or denied
```

---

## Database Schema Summary

**5 Core Tables**:
1. `session_metadata` - Settings & permissions
2. `message_index` - Indexed messages
3. `messages_fts` - Full-text search (FTS5)
4. `master_messages` - Cross-session coordination
5. `orchestration_tasks` - AI Master tasks

**Key Features**:
- Foreign keys and indexing
- Triggers to sync FTS tables
- UPSERT patterns for idempotency
- Pagination support

---

## API Endpoints

**WebSocket**:
- `ws://localhost:PORT/ws?token=...` - Real-time communication

**REST Session APIs**:
- `GET /api/projects` - List with sessions
- `GET /api/projects/:name/messages` - Get messages (paginated)
- `DELETE /api/projects/:name/sessions/:id` - Delete session
- `POST /api/search/messages` - Full-text search

**Internal APIs** (localhost only):
- `GET /api/internal/sessions` - Active sessions

---

## Performance Characteristics

**Memory**:
- Max 500 messages per session in WebSocket state
- Max 2000 total messages retained
- `cullMessages()` maintains limits

**Database**:
- Indexed queries for fast lookups
- FTS5 for efficient full-text search
- Prepared statements for prepared queries

**Network**:
- Chunked message delivery
- Backpressure handling
- Temp files for images (not memory)

---

## Advanced Concepts

### AI Master Orchestration
- Separate workspace at `~/.claude-code-ui/ai-master/`
- Auto-approved orchestration tools
- Delegates work to child sessions
- Cross-session coordination via master_messages table

### Session Resumption
- Supported natively by Claude SDK
- Permission policy inherited from DB
- New messages appended to JSONL
- Full context restoration

### Multi-Tab Synchronization
- WebSocket broadcasts project updates
- "projects_updated" message type
- Prevents data loss in inactive tabs
- Detects external session modifications

---

## How to Use This Documentation

1. **Quick Start**: Read EXPLORATION_SUMMARY.md (this file)
2. **Technical Details**: Read SESSION_FLOW_OVERVIEW.md
3. **Visual Understanding**: Check ARCHITECTURE_DIAGRAM.txt
4. **Find Specific Code**: Use TECHNICAL_INDEX.md
5. **See Examples**: Check CODE_SNIPPETS_REFERENCE.md

---

## Key Takeaways

1. **Architecture**: Layered (Frontend → WebSocket → Backend → SDK → DB)
2. **Communication**: Real-time WebSocket with fallback reconnection
3. **State**: Persistent in SQLite, tracked in memory
4. **Permissions**: Async workflow pausing/resuming SDK generator
5. **Scalability**: Supports concurrent sessions with proper indexing
6. **Reliability**: Persists across restarts via database
7. **Search**: FTS5 full-text search on indexed messages
8. **Orchestration**: AI Master can manage multiple child sessions

---

## Files Generated

- `/SESSION_FLOW_OVERVIEW.md` - 651 lines
- `/ARCHITECTURE_DIAGRAM.txt` - 296 lines
- `/TECHNICAL_INDEX.md` - 300+ lines
- `/CODE_SNIPPETS_REFERENCE.md` - 650+ lines
- `/EXPLORATION_SUMMARY.md` - This file

**Total**: ~2,000 lines of documentation

---

## Next Steps for Development

### Understanding the System:
1. Start with SESSION_FLOW_OVERVIEW.md Section 1-5
2. Review ARCHITECTURE_DIAGRAM.txt main flow
3. Check CODE_SNIPPETS_REFERENCE for specific implementation

### Extending Sessions:
1. New session types: Follow handleClaudeCommand pattern
2. New permissions: Extend canUseTool() callback logic
3. New APIs: Add to server/routes/ and mount in api-routes.ts

### Debugging Sessions:
1. Check browser Network tab for WebSocket messages
2. Query database: `sqlite3 server/database/auth.db`
3. Check server logs for [DEBUG] messages
4. Inspect activeSessions map in memory

---

## Contact & References

**Project**: Claude Code UI - Session Management System
**Codebase**: `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring`
**Tech Stack**: React 18, Node.js, Express, SQLite, Claude Agent SDK
**Documentation Date**: 2026-02-09

---

End of Exploration Summary
