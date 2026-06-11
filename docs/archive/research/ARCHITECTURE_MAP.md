---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/ARCHITECTURE_MAP.md
---

# Application Architecture Map

This document tracks the evolving understanding of the Claude Code UI architecture. It will be updated as we explore different modules.

## Current View: High-Level Infrastructure & Communication

```mermaid
graph TD
    %% Styling
    classDef root fill:#f48fb1,stroke:#880e4f,stroke-width:2px,color:#000;
    classDef context fill:#90caf9,stroke:#0d47a1,stroke-width:2px,color:#000;
    classDef layout fill:#ffe082,stroke:#ff6f00,stroke-width:2px,color:#000;
    classDef logic fill:#a5d6a7,stroke:#1b5e20,stroke-width:2px,color:#000;
    classDef backend fill:#ce93d8,stroke:#4a148c,stroke-width:2px,color:#000;

    subgraph "Root Layer - src/App.tsx"
        App["App Component"]:::root
        Providers["Context Providers"]:::context
        Router["React Router"]:::root

        App --> Providers
        Providers --> Router
    end

    subgraph "Contexts"
        WSProvider[WebSocketProvider]:::context
        AuthProvider[AuthProvider]:::context
        ThemeProvider[ThemeProvider]:::context

        Providers -.-> WSProvider
        Providers -.-> AuthProvider
        Providers -.-> ThemeProvider
    end

    subgraph "Layout & Orchestration - src/AppContent.tsx"
        AppContent[AppContent]:::layout
        useURLManagement["useURLManagement (Hooks)"]:::logic

        Router --> AppContent
        Router --"URL Change"--> useURLManagement

        subgraph "State Hooks"
            useProjects[useProjects]:::logic
            useSessions[useSessions]:::logic
            useAppUIState[useAppUIState]:::logic
        end

        AppContent --> useProjects
        AppContent --> useSessions
        AppContent --> useAppUIState
        useURLManagement --"setSelectedSession"--> useSessions

        %% Data Fetching
        useProjects -.->|GET /api/projects| APIClient
        useSessions -.->|GET /api/.../sessions| APIClient

        subgraph "UI Structure"
            subgraph "Sidebar System (src/components/Sidebar.tsx)"
                Sidebar["Sidebar Container"]:::layout
                SidebarModals["SidebarModals"]:::layout
                SidebarHeader["SidebarHeader"]:::layout
                ProjectsList["ProjectsList"]:::layout
                ProjectItem["ProjectItem"]:::layout
                SessionsList["SessionsList"]:::layout
                SessionItem["SessionItem"]:::layout

                Sidebar --> SidebarModals
                Sidebar --> SidebarHeader
                Sidebar --"projects"--> ProjectsList
                ProjectsList --"project"--> ProjectItem
                ProjectItem --"sessions (if expanded)"--> SessionsList
                SessionsList --"session"--> SessionItem

                %% Event Bubbling (User Interactions)
                SessionItem -.->|"onSessionClick"| SessionsList
                SessionsList -.->|"onSessionClick"| ProjectItem
                ProjectItem -.->|"onSessionClick"| ProjectsList
                ProjectsList -.->|"onSessionSelect"| Sidebar
            end

            MainContent["MainContent"]:::layout
            Modals["Global Modals"]:::layout

            subgraph "MainContent Components"
                TabNavigation["TabNavigation"]:::layout
                ContentPanels["ContentPanels"]:::layout
                ModalsAndOverlays["ModalsAndOverlays"]:::layout

                MainContent --> TabNavigation
                MainContent --> ContentPanels
                MainContent --> ModalsAndOverlays

                subgraph "Panels (src/components/ContentPanels.tsx)"
                    ChatPanel["Chat (SplitSessionView)"]:::layout
                    FilesPanel["Files (FileTree)"]:::layout
                    CLIPanel["CLI (StandaloneShell)"]:::layout
                    GitPanel["Git (GitPanel)"]:::layout
                    TasksPanel["Tasks (TaskList)"]:::layout

                    ContentPanels --"activeTab='chat'"--> ChatPanel
                    ContentPanels --"activeTab='files'"--> FilesPanel
                    ContentPanels --"activeTab='cli'"--> CLIPanel
                    ContentPanels --"activeTab='git'"--> GitPanel
                    ContentPanels --"activeTab='tasks'"--> TasksPanel

                    subgraph "Chat Views (SplitSessionView.tsx)"
                        direction TB
                        SingleView["Single View Mode"]:::layout
                        GridView["Grid View Mode"]:::layout

                        ChatPanel --> SingleView
                        ChatPanel --> GridView

                        SingleView --"Render"--> ChatInterface["ChatInterface"]:::layout
                        GridView --"Map Panels"--> SessionPanel["SessionPanel"]:::layout
                        SessionPanel --"Render"--> ChatInterface
                    end
                end
            end
        end

        AppContent --> Sidebar
        AppContent --"selectedSession"--> MainContent
        AppContent --> Modals

        %% Click-to-Render Flow
        Sidebar -.->|"navigate(/session/:id)"| Router
    end

    subgraph "Communication Layer"
        subgraph "Frontend Communication"
            WSClient["WebSocket Client (utils/websocket.ts)"]:::logic
            APIClient["REST API Client (utils/api.ts)"]:::logic
        end

        subgraph "Backend Services"
            WSServer["WebSocket Connection Manager"]:::backend
            ChatHandler["Chat Handler"]:::backend
            ShellHandler["Shell Handler"]:::backend
            RESTRouter["REST API Router (server/index/api-routes.ts)"]:::backend
        end

        WSProvider --> WSClient
        AppContent -.->|Async Data Fetch| APIClient

        WSClient <==>|"Real-time Data (JSON)"| WSServer
        WSServer -->|/ws| ChatHandler
        WSServer -->|/shell| ShellHandler

        APIClient <==>|HTTP Requests| RESTRouter
    end

    %% Links
    click App "../src/App.tsx" "Open App.tsx"
    click AppContent "../src/AppContent.tsx" "Open AppContent.tsx"

    click WSProvider "../src/contexts/WebSocketContext.tsx" "Open WebSocketContext.tsx"
    click AuthProvider "../src/contexts/AuthContext.tsx" "Open AuthContext.tsx"
    click ThemeProvider "../src/contexts/ThemeContext.tsx" "Open ThemeContext.tsx"

    click useProjects "../src/hooks/useProjects.ts" "Open useProjects.ts"
    click useSessions "../src/features/chat/hooks/useSessions.ts" "Open useSessions.ts"
    click useAppUIState "../src/hooks/useAppUIState.ts" "Open useAppUIState.ts"
    click useURLManagement "../src/hooks/useURLManagement.ts" "Open useURLManagement.ts"

    click Sidebar "../src/components/Sidebar.tsx" "Open Sidebar.tsx"
    click SidebarModals "../src/components/sidebar/SidebarModals.tsx" "Open SidebarModals.tsx"
    click ProjectsList "../src/components/sidebar/ProjectsList.tsx" "Open ProjectsList.tsx"
    click ProjectItem "../src/components/sidebar/ProjectItem.tsx" "Open ProjectItem.tsx"
    click SessionsList "../src/components/sidebar/components/SessionsList.tsx" "Open SessionsList.tsx"
    click SessionItem "../src/components/sidebar/components/SessionItem.tsx" "Open SessionItem.tsx"
    click MainContent "../src/components/MainContent.tsx" "Open MainContent.tsx"
    click TabNavigation "../src/components/TabNavigation.tsx" "Open TabNavigation.tsx"
    click ContentPanels "../src/components/ContentPanels.tsx" "Open ContentPanels.tsx"
    click ChatPanel "../src/components/SplitSessionView.tsx" "Open SplitSessionView.tsx"
    click SessionPanel "../src/components/split-view/SessionPanel.tsx" "Open SessionPanel.tsx"
    click ChatInterface "../src/features/chat/components/ChatInterface.tsx" "Open ChatInterface.tsx"

    click FilesPanel "../src/components/FileTree.tsx" "Open FileTree.tsx"
    click CLIPanel "../src/components/StandaloneShell.tsx" "Open StandaloneShell.tsx"
    click GitPanel "../src/features/git/components/GitPanel.tsx" "Open GitPanel.tsx"
    click TasksPanel "../src/features/taskmaster/components/TaskList.tsx" "Open TaskList.tsx"
    click ModalsAndOverlays "../src/components/ModalsAndOverlays.tsx" "Open ModalsAndOverlays.tsx"

    click WSClient "../src/utils/websocket.ts" "Open websocket.ts"
    click WSServer "../server/index/ws-connection-manager.ts" "Open ws-connection-manager.ts"
    click ChatHandler "../server/index/ws-chat-handler.ts" "Open ws-chat-handler.ts"
    click ShellHandler "../server/index/ws-shell-handler.ts" "Open ws-shell-handler.ts"

    click APIClient "../src/utils/api.ts" "Open api.ts"
    click RESTRouter "../server/index/api-routes.ts" "Open api-routes.ts"
```

## Legend

- **Pink**: Root Components
- **Blue**: Context Providers
- **Yellow**: Layout Components
- **Green**: Business Logic / Hooks
- **Purple**: Backend Services
