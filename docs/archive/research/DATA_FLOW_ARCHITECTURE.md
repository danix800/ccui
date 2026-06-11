---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/DATA_FLOW_ARCHITECTURE.md
---

# Data Flow & Business Logic Architecture

This document describes the complete data flow and business logic from the project/session management layer down to the integration with external AI tools (Claude Agent SDK, Cursor CLI, OpenAI Codex).

## 1. High-Level Overview

The system operates on a project-centric model where:

1.  **Projects** act as containers for working directories.
2.  **Sessions** act as persistent conversation threads within a project.
3.  **Providers** (Claude, Cursor, Codex) execute the actual intelligence and file operations.

## 2. Project Discovery & Management Flow

### Data Sources

The backend aggregates project data from multiple sources:

1.  **File System**: Scans `~/.claude/projects/` for existing Claude Code project folders.
2.  **Configuration**: Reads `server/projects/config.ts` for manually added projects.
3.  **Heuristics**: Analyzes directory contents (e.g., `package.json`, `.taskmaster/`) to enrich metadata.

### Project Loading Sequence (`server/projects/discovery.ts`)

```mermaid
sequenceDiagram
    participant API as API Endpoint (GET /api/projects)
    participant Discovery as Projects Discovery
    participant FS as File System
    participant Config as Project Config
    participant Sessions as Session Modules

    API->>Discovery: getProjects()

    par Load Directory-based Projects
        Discovery->>FS: readdir ~/.claude/projects
        loop For each folder
            Discovery->>Sessions: extractProjectDirectory()
            Discovery->>Config: Check for display name overrides
            Discovery->>Sessions: getSessions() (Load recent sessions)
        end
    and Load Manual Projects
        Discovery->>Config: loadProjectConfig()
        loop For each manual entry
            Discovery->>FS: Validate path existence
        end
    end

    Discovery->>Discovery: Deduplicate projects by path
    Discovery-->>API: Return ProjectData[]
```

## 3. Session Management Flow

Sessions are the core unit of interaction. The backend supports three distinct session types, each with its own storage and lifecycle logic.

### A. Claude Code Sessions (`server/projects/claude-sessions.ts`)

- **Storage**: JSONL files in `~/.claude/projects/<project-name>/<session-id>.jsonl`.
- **Discovery**: Scans the project directory for `.jsonl` files.
- **Parsing**: Reads files line-by-line to reconstruct conversation history (`parseJsonlSessions`).
- **Grouping**: Logic to group related sessions based on `uuid` and `parentUuid` relationships (simulating branches or continued conversations).

### B. Cursor Sessions (`server/projects/cursor-sessions.ts`)

- **Storage**: SQLite database (typically) or specific state files managed by Cursor.
- **Discovery**: Queries local Cursor state to find recent interaction history associated with the project path.

### C. Codex Sessions (`server/projects/codex-sessions.ts`)

- **Storage**: Custom JSON/JSONL format in `~/.codex/sessions/`.
- **Discovery**: Scans the specific Codex storage directory for files matching the project context.

## 4. Real-Time Chat Execution Flow

This section details how a user message travels from the API/WebSocket to the external AI tool and back.

### Step 1: Request Initiation

- **Frontend**: Sends a WebSocket message (`claude-command`, `cursor-command`, etc.) to `/ws`.
- **WS Handler**: `server/index/ws-chat-handler.ts` receives the message and identifies the target provider.

### Step 2: Provider Execution

#### Scenario A: Claude Agent SDK

```mermaid
graph LR
    WS[WS Handler] -->|queryClaudeSDK| SDKWrapper["server/claude-sdk.ts"]
    SDKWrapper -->|calls| AnthropicSDK["@anthropic-ai/claude-agent-sdk"]
    AnthropicSDK -->|HTTP Request| AnthropicAPI[Anthropic API]
    AnthropicAPI -->|Stream Events| AnthropicSDK

    subgraph "Permission Loop"
        AnthropicSDK -->|Permission Request| SDKWrapper
        SDKWrapper -->|WS Event: claude-permission-request| Frontend
        Frontend -->|WS Event: claude-permission-response| SDKWrapper
        SDKWrapper -->|Resolve Promise| AnthropicSDK
    end

    AnthropicSDK -->|Content Deltas| SDKWrapper
    SDKWrapper -->|WS Event: claude-response| Frontend
```

#### Scenario B: Cursor CLI

```mermaid
graph LR
    WS[WS Handler] -->|spawnCursor| CursorWrapper["server/cursor-cli.ts"]
    CursorWrapper -->|spawn| ChildProcess["cursor-agent process"]

    ChildProcess -->|"stdout (JSONL)"| CursorWrapper
    CursorWrapper -->|Parse & Normalize| Transformer[Data Transformer]
    Transformer -->|WS Event: claude-response| Frontend

    WS -->|abortCursorSession| CursorWrapper
    CursorWrapper -->|SIGTERM| ChildProcess
```

#### Scenario C: OpenAI Codex

```mermaid
graph LR
    WS[WS Handler] -->|queryCodex| CodexWrapper["server/openai-codex.ts"]
    CodexWrapper -->|Codex.startThread| CodexSDK["@openai/codex-sdk"]
    CodexSDK -->|HTTP Request| OpenAIAPI

    OpenAIAPI -->|Stream Events| CodexSDK
    CodexSDK -->|Events| CodexWrapper
    CodexWrapper -->|Normalize Token Usage| CodexWrapper
    CodexWrapper -->|WS Event: codex-response| Frontend
```

### Step 3: Response Normalization

Regardless of the provider (Claude, Cursor, Codex), the backend normalizes the output into a standard WebSocket event structure before sending it to the frontend. This ensures the UI component (`ChatInterface`) doesn't need to know which provider is active.

**Standard Output Format:**

```json
{
  "type": "claude-response", // or 'cursor-response', 'codex-response' (mapped to same UI handler)
  "sessionId": "...",
  "data": {
    "type": "content_block_delta",
    "delta": { "text": "..." }
  }
}
```

## 5. File System & Tool Execution

When the AI agents need to perform actions (read files, write code, run commands):

1.  **Claude SDK**: Uses its internal tool definitions. When it decides to use a tool (e.g., `edit_file`), the SDK pauses. The backend intercepts this, sends a `claude-permission-request` to the user via WebSocket. Upon approval, the SDK executes the file operation directly on the host file system.
2.  **Cursor CLI**: The `cursor-agent` process runs with the user's permissions in the shell. It executes commands and file edits directly. The backend captures the `stdout`/`stderr` of these operations to stream back to the UI.
3.  **Codex**: Similar to Claude, but tool execution logic is handled by the `@openai/codex-sdk`'s sandbox or execution policy.

## 6. Data Persistence

- **Chat History**:
  - **Claude**: Automatically persisted by the SDK/CLI into `.jsonl` files in `~/.claude/projects/`. The backend reads these for history display but does _not_ write to them directly (except for deletion).
  - **Cursor/Codex**: Persistence is managed by their respective CLI tools/SDKs. The backend only tracks active in-memory sessions for the duration of the server runtime.
