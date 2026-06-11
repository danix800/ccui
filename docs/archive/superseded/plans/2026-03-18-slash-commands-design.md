---
kind: plan
status: done
owner: dingfei
created: 2026-03-18
updated: 2026-03-18
archived_from: docs/plans/2026-03-18-slash-commands-design.md
---

# Slash Command System Enhancement Design

**Date**: 2026-03-18
**Branch**: feature/analyze-slash-commands
**Approach**: Hybrid (backend command discovery + frontend provider-aware display + passthrough execution)

## Problem Statement

CCUI currently supports only 8 built-in slash commands (/help, /clear, /model, /cost, /memory, /config, /status, /rewind) with no provider differentiation. Claude Code CLI alone has 50+ commands, and other providers (OpenCode, Cursor, Codex) have their own command sets. The command system needs to:

1. Expand the command inventory with high-value commands
2. Support provider-specific command filtering
3. Properly test existing and new command functionality

## Architecture Overview

```
Frontend (CommandMenu)                    Backend (/api/commands)
┌─────────────────────┐                  ┌──────────────────────────┐
│ useCommandHandling  │ ──POST /list──>  │ commands/list handler    │
│   (provider-aware)  │ <── response ──  │   ├─ builtIn (shared)    │
│                     │                  │   ├─ provider (specific)  │
│ CommandMenu         │                  │   └─ custom (.claude/)    │
│   ├─ Shared cmds    │                  └──────────────────────────┘
│   ├─ Provider cmds  │
│   └─ Custom cmds    │                  ┌──────────────────────────┐
│                     │ ──POST /exec──>  │ commands/execute handler  │
│ Execution:          │                  │   ├─ frontend → local     │
│   frontend → local  │                  │   └─ passthrough → CLI    │
│   passthrough → msg │                  └──────────────────────────┘
└─────────────────────┘
```

## Command Classification

### Tier 1: CCUI Native Commands (All Providers)

Commands handled entirely by CCUI frontend/backend, no CLI dependency:

| Command        | Status   | Handler                           |
| -------------- | -------- | --------------------------------- |
| `/help`        | Existing | Frontend: show help markdown      |
| `/clear`       | Existing | Frontend: clear messages          |
| `/cost`        | Existing | Frontend: show token usage        |
| `/config`      | Existing | Frontend: open settings           |
| `/status`      | Existing | Frontend: show system status      |
| `/model`       | Existing | Frontend: model picker            |
| `/memory`      | Existing | Frontend: open CLAUDE.md editor   |
| `/rewind`      | Existing | Frontend: rewind conversation     |
| `/export`      | New      | Frontend: export messages to text |
| `/permissions` | New      | Frontend: open permissions UI     |
| `/fast`        | New      | Frontend: toggle fast mode        |
| `/effort`      | New      | Frontend: adjust effort level     |

### Tier 2: Claude Provider Commands (Passthrough)

Commands sent to Claude CLI for execution, results streamed back:

| Command        | Priority | Description                     |
| -------------- | -------- | ------------------------------- |
| `/compact`     | High     | Compress context to free tokens |
| `/diff`        | Medium   | View uncommitted changes        |
| `/doctor`      | Medium   | Diagnose installation/settings  |
| `/init`        | Medium   | Initialize project CLAUDE.md    |
| `/add-dir`     | Low      | Add working directory           |
| `/pr-comments` | Low      | Fetch PR comments               |

### Tier 3: OpenCode Provider Commands (Passthrough)

| Command    | Priority | Description             |
| ---------- | -------- | ----------------------- |
| `/undo`    | High     | Revert OpenCode changes |
| `/redo`    | High     | Restore undone changes  |
| `/connect` | Medium   | Configure LLM provider  |
| `/init`    | Medium   | Initialize project      |
| `/share`   | Low      | Share conversation link |

### Tier 4: Cursor & Codex Provider Commands

Pending discovery — CLI documentation incomplete. Initial implementation with empty command sets, to be populated as documentation becomes available.

## API Changes

### POST /api/commands/list — Extended

```typescript
// Request
{ projectPath: string, provider?: string }

// Response
{
  builtIn: Command[],      // CCUI native commands (all providers)
  provider: Command[],     // Current provider-specific commands
  custom: Command[],       // Custom commands (.claude/commands/)
  count: number
}
```

### Command Interface Extension

```typescript
interface Command {
  name: string; // e.g., "/compact"
  description: string;
  namespace: 'builtin' | 'provider' | 'project' | 'user';
  metadata: {
    type: 'builtin' | 'provider' | 'custom';
    provider?: string; // Which provider this belongs to
    execution: 'frontend' | 'passthrough';
  };
}
```

### POST /api/commands/execute — Extended

```typescript
// Request
{
  commandName: string,
  args: string[],
  context: {
    projectPath: string,
    sessionId?: string,
    provider?: string       // New: which provider to route to
  }
}
```

For `passthrough` commands: backend sends the command text as a message to the running CLI session via WebSocket handler.

## File Changes

### Backend (New/Modified)

```
server/routes/commands/
├── claude-commands.ts      # Modified: add Claude provider commands
├── opencode-commands.ts    # New: OpenCode command definitions
├── cursor-commands.ts      # New: Cursor command definitions (initially empty)
├── codex-commands.ts       # New: Codex command definitions (initially empty)
├── provider-registry.ts   # New: provider command registry
├── system-commands.ts      # Modified: passthrough execution logic
└── file-commands.ts        # Unchanged
```

### Frontend (Modified)

```
src/hooks/useCommandHandling.ts          # Pass provider to /api/commands/list
src/utils/builtInCommands.ts             # Add new frontend command handlers
src/utils/commandGrouper.ts             # Add 'provider' namespace
src/components/CommandMenu.tsx           # Display provider group
src/features/chat/hooks/useChatInputCommands.ts  # Unchanged
```

## Testing Plan

### Phase 1: Existing 8 Commands (Functional Verification)

Use agent-browser to verify each command:

1. `/help` — help content renders
2. `/clear` — conversation clears
3. `/cost` — cost info displays
4. `/config` — settings dialog opens
5. `/status` — status info displays
6. `/model` — model picker shows
7. `/memory` — CLAUDE.md editor opens
8. `/rewind` — conversation rewinds

### Phase 2: New CCUI Native Commands

Test each new command after implementation:

- `/export` — exports conversation
- `/permissions` — permissions UI opens
- `/fast` — fast mode toggles
- `/effort` — effort level changes

### Phase 3: Provider Commands

Test passthrough commands with active sessions:

- Claude: `/compact`, `/diff`
- OpenCode: `/undo`, `/redo`
- Verify provider-specific commands only show for correct provider

### Phase 4: Provider Switching

Test that CommandMenu correctly filters when switching providers:

- Claude session shows Claude + shared commands
- OpenCode session shows OpenCode + shared commands
- Cursor/Codex sessions show only shared commands (initially)

## Implementation Phases

1. **Phase 1**: Test existing 8 commands, fix any issues found
2. **Phase 2**: Backend — provider command registry + API extension
3. **Phase 3**: Frontend — provider-aware CommandMenu + execution routing
4. **Phase 4**: Implement new CCUI native commands (/export, /permissions, /fast, /effort)
5. **Phase 5**: Implement Claude passthrough commands (/compact, /diff, /doctor)
6. **Phase 6**: Implement OpenCode passthrough commands (/undo, /redo)
7. **Phase 7**: Full integration testing with agent-browser
