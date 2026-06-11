---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/WEBSOCKET_CHAT_ARCHITECTURE.md
---

# WebSocket Chat Architecture

This document details the WebSocket-based architecture for handling chat sessions (Claude, Cursor, Codex) in the backend.

## Overview

The chat system uses a dedicated WebSocket endpoint (`/ws`) to manage real-time, bi-directional communication between the frontend client and various AI providers.

## Connection Flow

```mermaid
sequenceDiagram
    participant Client as Frontend Client
    participant WSS as WebSocket Server
    participant Handler as ws-chat-handler
    participant Manager as ws-connection-manager
    participant SDK as AI SDK (Claude/Cursor/Codex)

    Client->>WSS: Connect to /ws?token=...
    WSS->>Manager: verifyClient()
    Manager-->>WSS: Authenticated
    WSS->>Handler: handleChatConnection(ws)
    Handler->>Client: Connection Established

    Note over Client, SDK: Command Execution Flow

    Client->>Handler: JSON Message (type: "claude-command")
    Handler->>SDK: queryClaudeSDK(command, options)

    loop Streaming Response
        SDK->>Manager: WebSocketWriter.send(chunk)
        Manager->>Client: Broadcast JSON (type: "claude-response")
    end

    SDK->>Manager: WebSocketWriter.send(complete)
    Manager->>Client: Broadcast JSON (type: "claude-complete")
```

## Core Components

### 1. WebSocket Connection Manager (`server/index/ws-connection-manager.ts`)

This module is responsible for the lifecycle of WebSocket connections.

- **`createWebSocketServer`**: Initializes the `ws.Server` attached to the HTTP server.
- **Authentication**: Uses `verifyClient` hook to validate JWT tokens before connection acceptance.
- **Routing**: Routes connections based on URL path:
  - `/ws` -> Chat Handler (`ws-chat-handler.ts`)
  - `/shell` -> Shell Handler (`ws-shell-handler.ts`)
- **`WebSocketWriter`**: A wrapper class that standardizes message sending.
  - **Broadcasting**: Critically, it implements _broadcasting_ for specific message types (`session-created`, `claude-response`, etc.). This ensures that if a user has multiple tabs or windows open, all of them receive the AI's response in real-time, keeping the UI synchronized.

### 2. Chat Handler (`server/index/ws-chat-handler.ts`)

The central controller for chat interactions. It listens for incoming WebSocket messages and dispatches them to the appropriate provider SDK.

- **Message Types Handled**:
  - `claude-command`: Standard Claude Code prompt execution.
  - `cursor-command`: Execution via Cursor CLI agent.
  - `codex-command`: Execution via OpenAI Codex SDK.
  - `abort-session`: Signal to terminate a running AI task.
  - `claude-permission-response`: Handling user approval/denial for tool execution.
  - `check-session-status`: Polling for session state.

- **Broadcasting User Messages**: When a user sends a command, `handleChatConnection` immediately broadcasts a `user-message` event to all connected clients. This ensures that the user's own input appears instantly in all their open panels/windows.

### 3. AI SDK Integrations

The handler interfaces with three distinct AI provider modules:

#### A. Claude SDK (`server/claude-sdk.ts`)

- **Wrapper**: Modular hub re-exporting from `server/claude-sdk/`.
- **Functionality**: Direct integration with `@anthropic-ai/claude-agent-sdk`.
- **Streaming**: Pushes content block deltas (text chunks) to the `WebSocketWriter`.
- **Tool Use**: Handles permission requests by pausing execution and sending a `claude-permission-request` to the client.

#### B. Cursor CLI (`server/cursor-cli.ts`)

- **Process Management**: Spawns `cursor-agent` as a child process.
- **Protocol**: Parses line-delimited JSON from `stdout`.
- **Translation**: Converts Cursor's internal message format into Claude-compatible format (`claude-response`) so the frontend can use a unified rendering logic.
- **Session**: Tracks process IDs for abort capability.

#### C. OpenAI Codex (`server/openai-codex.ts`)

- **SDK**: Uses `@openai/codex-sdk`.
- **State**: Manages `Codex` threads and session status.
- **Transformation**: Transforms Codex events into uniform response objects using `transformCodexEvent`.
- **Token Usage**: Normalizes token usage data to match Claude's format.

## Data Protocol

The WebSocket communication relies on a typed JSON message protocol.

### Client -> Server

```json
{
  "type": "claude-command",
  "command": "Create a React component...",
  "options": {
    "sessionId": "sess_123",
    "projectPath": "/path/to/project"
  }
}
```

### Server -> Client (Streaming)

```json
{
  "type": "claude-response",
  "sessionId": "sess_123",
  "data": {
    "type": "content_block_delta",
    "delta": {
      "type": "text_delta",
      "text": "Here is the code..."
    }
  }
}
```

### Server -> Client (Permission Request)

```json
{
  "type": "claude-permission-request",
  "requestId": "req_abc",
  "message": "Claude wants to edit src/App.tsx",
  "tool": "edit_file"
}
```

## Key Mechanisms

1.  **Multi-Window Sync**: The `WebSocketWriter` automatically broadcasts key events to all connected clients. If a user starts a task in Tab A, Tab B will immediately see the session created, the user's message, and the streaming AI response.
2.  **Unified Response Format**: Regardless of whether the backend uses Claude SDK, Cursor CLI, or Codex, the frontend receives normalized `claude-response` messages (or similar compatible structures), simplifying the UI rendering logic.
3.  **Permission Interruption**: The system supports "human-in-the-loop" flows. The SDK pauses, sends a request to the UI, and the UI sends back a `claude-permission-response`. The backend uses a promise-resolution mechanism to resume the SDK execution with the user's decision.
