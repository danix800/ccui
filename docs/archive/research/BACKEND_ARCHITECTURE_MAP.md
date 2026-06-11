---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/BACKEND_ARCHITECTURE_MAP.md
---

# Backend Architecture Map

This document outlines the architecture of the Claude Code UI backend server. It complements the frontend architecture described in `ARCHITECTURE_MAP.md`.

## Backend Structure

The backend is an Express.js server with WebSocket support, designed to handle API requests, manage AI sessions, and facilitate real-time communication.

```mermaid
graph LR
    %% Styling
    classDef entry fill:#f48fb1,stroke:#880e4f,stroke-width:2px,color:#000;
    classDef core fill:#90caf9,stroke:#0d47a1,stroke-width:2px,color:#000;
    classDef api fill:#ffe082,stroke:#ff6f00,stroke-width:2px,color:#000;
    classDef ws fill:#a5d6a7,stroke:#1b5e20,stroke-width:2px,color:#000;
    classDef service fill:#ce93d8,stroke:#4a148c,stroke-width:2px,color:#000;
    classDef external fill:#b0bec5,stroke:#37474f,stroke-width:2px,color:#000;

    subgraph "Server Core - server/index.ts"
        Entry["Entry Point (index.ts)"]:::entry
        Config["Config (config.ts)"]:::core
        SharedState["Shared State (shared-state.ts)"]:::core
        Middleware["Middleware (middleware.ts)"]:::core
        ServerLifecycle["Lifecycle (server-lifecycle.ts)"]:::core

        Entry --> Config
        Entry --> SharedState
        Entry --> Middleware
        Entry --> ServerLifecycle
    end

    subgraph "API Layer"
        APIRoutes["API Routes (api-routes.ts)"]:::api

        subgraph "Route Controllers"
            AuthRoutes["Auth Routes (routes/auth.ts)"]:::api
            ProjectRoutes["Project Routes (routes/projects.ts)"]:::api
            AgentRoutes["Agent Routes (routes/agent.ts)"]:::api
            GitRoutes["Git Routes (routes/git.ts)"]:::api
            MCPRoutes["MCP Routes (routes/mcp.ts)"]:::api
            TaskMasterRoutes["TaskMaster Routes (routes/taskmaster.ts)"]:::api
            FileOps["File Operations (file-operations.ts)"]:::api
            InternalAPI["Internal API (routes/internal-api.ts)"]:::api

            %% Additional Routes
            CodexRoutes["Codex Routes (routes/codex.ts)"]:::api
            CommandRoutes["Command Routes (routes/commands.ts)"]:::api
            CursorRoutes["Cursor Routes (routes/cursor.ts)"]:::api
            SearchRoutes["Search Routes (routes/search.ts)"]:::api
            SettingsRoutes["Settings Routes (routes/settings.ts)"]:::api
            UserRoutes["User Routes (routes/user.ts)"]:::api
            SystemRoutes["System Routes (routes/system.ts)"]:::api
            CLIAuthRoutes["CLI Auth Routes (routes/cli-auth.ts)"]:::api
        end

        Middleware --> APIRoutes
        APIRoutes --> AuthRoutes
        APIRoutes --> ProjectRoutes
        APIRoutes --> AgentRoutes
        APIRoutes --> GitRoutes
        APIRoutes --> MCPRoutes
        APIRoutes --> TaskMasterRoutes
        APIRoutes --> InternalAPI
        APIRoutes --> CodexRoutes
        APIRoutes --> CommandRoutes
        APIRoutes --> CursorRoutes
        APIRoutes --> SearchRoutes
        APIRoutes --> SettingsRoutes
        APIRoutes --> UserRoutes
        APIRoutes --> SystemRoutes
        APIRoutes --> CLIAuthRoutes
        Entry --> FileOps
    end

    subgraph "WebSocket Layer"
        WSHandler["WebSocket Handler (websocket-handler.ts)"]:::ws
        WSConnManager["Connection Manager (ws-connection-manager.ts)"]:::ws
        WSChat["Chat Handler (ws-chat-handler.ts)"]:::ws
        WSShell["Shell Handler (ws-shell-handler.ts)"]:::ws

        Entry --> WSHandler
        WSHandler --> WSConnManager
        WSHandler --> WSChat
        WSHandler --> WSShell
    end

    subgraph "Core Services & Logic"
        ProjectsWatcher["Projects Watcher (projects-watcher.ts)"]:::service
        AIMaster["AI Master (ai-master.ts)"]:::service
        FileTree["File Tree (file-tree.ts)"]:::service
        ProjectsService["Projects Service (projects.ts)"]:::service

        Entry --> ProjectsWatcher
        Entry --> AIMaster
        APIRoutes --> FileTree
        APIRoutes --> ProjectsService
        ProjectsWatcher --> ProjectsService

        subgraph "Integrations"
            ClaudeSDK["Claude SDK (claude-sdk.ts)"]:::external
            CursorCLI["Cursor CLI (cursor-cli.ts)"]:::external
            CodexSDK["OpenAI Codex (openai-codex.ts)"]:::external

            WSChat --> ClaudeSDK
            WSChat --> CursorCLI
            WSChat --> CodexSDK
            AgentRoutes --> ClaudeSDK
        end

        subgraph "Shell Services"
            NodePty["node-pty"]:::external
            ShellUtils["Shell Utils (ws-shell-utils.ts)"]:::service

            WSShell --> NodePty
            WSShell --> ShellUtils
        end
    end
```

## Component Descriptions

### Server Core

- **Entry Point (`index.ts`)**: Initializes the Express app, HTTP server, and WebSocket server. It orchestrates the startup sequence using other core modules.
- **Config (`config.ts`)**: Loads environment variables and defines system-wide constants (e.g., `SESSION_STATUS`, `AI_MASTER_WORKSPACE`).
- **Shared State (`shared-state.ts`)**: Manages global state like the active Express app instance, WebSocket server instance, and active PTY sessions map to avoid circular dependencies.
- **Middleware (`middleware.ts`)**: Configures Express middleware, including CORS, JSON body parsing, and static file serving.
- **Server Lifecycle (`server-lifecycle.ts`)**: Handles server startup and graceful shutdown procedures.

### API Layer

- **API Routes (`api-routes.ts`)**: The main router that mounts all API endpoints.
- **Route Controllers**: Specialized modules handling specific domains (Auth, Projects, Git, MCP, etc.).
- **File Operations (`file-operations.ts`)**: Handles file-specific operations like audio transcription and image uploads.

### WebSocket Layer

- **WebSocket Handler (`websocket-handler.ts`)**: Entry point for WebSocket logic.
- **Chat Handler (`ws-chat-handler.ts`)**: Manages real-time communication for AI chat sessions (Claude, Cursor, Codex). Handles command execution and session control.
- **Shell Handler (`ws-shell-handler.ts`)**: Manages terminal sessions using `node-pty`. Supports interactive shell and CLI command execution.

### Core Services

- **Projects Watcher (`projects-watcher.ts`)**: Uses `chokidar` to monitor the file system for project changes and broadcasts updates to clients.
- **AI Master (`ai-master.ts`)**: Manages the "AI Master" workspace and permission hooks for Claude Code.
- **Projects Service (`projects.ts`)**: Core logic for listing, creating, and managing projects and sessions.
- **Integrations**: Interfaces with external AI tools/SDKS (Claude Agent SDK, Cursor CLI, OpenAI Codex).
