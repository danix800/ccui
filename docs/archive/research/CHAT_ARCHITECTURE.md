---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-12
updated: 2026-02-12
archived_from: docs/CHAT_ARCHITECTURE.md
---

# Chat Interface Architecture

This document details the internal architecture of the `ChatInterface` component, which is the core of the Claude Code UI application.

## High-Level Overview

`ChatInterface` orchestrates the conversation flow, managing:

1.  **Message History**: Rendering the conversation timeline.
2.  **User Input**: Handling text input, command history, and file/image attachments.
3.  **Tool Interactions**: Visualizing tool usage (file edits, terminal commands) and user approvals.
4.  **Auto-Scrolling**: Smart scrolling behavior based on content updates.

## Component Structure

```mermaid
graph
    %% Styling
    classDef container fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#000;
    classDef core fill:#fff9c4,stroke:#fbc02d,stroke-width:2px,color:#000;
    classDef input fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px,color:#000;
    classDef logic fill:#f3e5f5,stroke:#7b1fa2,stroke-width:2px,color:#000;

    subgraph "ChatInterface Container"
        ChatInterface[ChatInterface]:::container

        %% Layout adjustment: Force logic hooks to the left, UI to the right
        subgraph "Logic Hooks"
            direction TB
            useSessionMessages[useSessionMessages]:::logic
            useChatScroll[useChatScroll]:::logic
            useCommandHandling[useCommandHandling]:::logic
            useMessageProcessor[useMessageProcessor]:::logic
            usePermissionHandling[usePermissionHandling]:::logic
        end

        subgraph "UI Structure"
            direction TB

            subgraph "Message Area (Scrollable)"
                direction TB
                EmptyStateView[EmptyStateView]:::core
                MessageList[Message List Container]:::core
                Thinking[ThinkingIndicator]:::core

                MessageList --"Iterate"--> MessageComponent["MessageComponent"]:::core

                subgraph "MessageComponent Internals"
                    direction TB
                    UserMessage:::core
                    InteractivePrompt:::core
                    ThinkingMessage:::core
                    ToolRenderers[Tool Inputs / Outputs]:::core

                    MessageComponent --> UserMessage
                    MessageComponent --> InteractivePrompt
                    MessageComponent --> ThinkingMessage
                    MessageComponent --"Tool Rendering"--> ToolRenderers
                end
            end

            subgraph "Input Area (Fixed Bottom)"
                direction TB
                ClaudeStatus[ClaudeStatus Bar]:::core
                PermissionBanner[Permission Banner]:::core
                ChatInputContainer["ChatInput (Container)"]:::input

                subgraph "ChatInput Internals"
                    direction TB
                    TextareaWithHighlight:::input
                    InputControls:::input
                    CommandMenu:::input
                    FileDropdown:::input
                    AttachedImagesBar:::input

                    ChatInputContainer --> TextareaWithHighlight
                    ChatInputContainer --> InputControls
                    ChatInputContainer --> CommandMenu
                    ChatInputContainer --> FileDropdown
                    ChatInputContainer --> AttachedImagesBar

                    ChatInputContainer -.-> useChatInputCommands:::logic
                    ChatInputContainer -.-> useFileMentions:::logic
                    ChatInputContainer -.-> useImageAttachments:::logic
                    ChatInputContainer -.-> useMessageSubmit:::logic
                end
            end
        end

        ChatInterface --> useSessionMessages
        ChatInterface --> useChatScroll
        ChatInterface --> useCommandHandling
        ChatInterface --> useMessageProcessor
        ChatInterface --> usePermissionHandling

        ChatInterface --> MessageList
        ChatInterface --> ChatInputContainer
    end
```
