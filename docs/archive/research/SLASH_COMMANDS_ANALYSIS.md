---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-18
updated: 2026-03-18
archived_from: SLASH_COMMANDS_ANALYSIS.md
---

# CCUI Slash Commands - Comprehensive Analysis Report

## Executive Summary

1. **Two parallel slash command systems exist**: The codebase has TWO independent implementations — an older `useChatInputCommands` hook (used in `ChatInput`) that calls a **non-existent** `/api/projects/:projectName/slash-commands` endpoint, and a newer `useCommandHandling` hook (used in `ChatInterface`) that correctly calls `/api/commands/list`.

2. **The console error is caused by the old hook**: `useChatInputCommands` in `src/features/chat/hooks/useChatInputCommands.ts:48` fetches from `/api/projects/${selectedProject.name}/slash-commands` — a route that **does not exist** on the backend. There is no Express route handler for this path.

3. **The "FetchEvent" error indicates a stale Service Worker**: The app has code in `src/main.tsx:11-23` that unregisters service workers on load, but a previously cached service worker may still intercept requests before being unregistered, causing the "FetchEvent resulted in a network error" message.

4. **Slash commands are NOT provider-specific**: The backend (`/api/commands/list`) does not differentiate by provider. All providers get the same set of CCUI built-in commands + custom file-based commands.

5. **CCUI implements its own 8 built-in commands** (help, clear, model, cost, memory, config, status, rewind) and supports custom `.md` file-based commands from `.claude/commands/` directories. These are CCUI-specific and do NOT map to Claude Code CLI's actual slash commands.

---

## Error Root Cause

### The Error Chain

```
Frontend Console Error:
  FetchEvent for ".../slash-commands" resulted in a network error response
  GET .../slash-commands net::ERR_FAILED
  Stack: authenticatedFetch @ api.ts:25 → loadSlashCommands @ useChatInputCommands.ts:48
```

### Root Cause: Non-existent API Endpoint

**File**: `src/features/chat/hooks/useChatInputCommands.ts:48-49`

```typescript
const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/slash-commands`);
```

This calls `GET /api/projects/:projectName/slash-commands`, but **no such route exists** in the backend:

- `server/index/api-routes.ts:499`: Routes mounted at `/api/projects` go to `server/routes/projects/index.ts` which only has workspace and clone sub-routes.
- `server/index/api-routes.ts:659-675`: The only `/api/projects/:projectName/*` routes are for `sessions`, `sessions/:sessionId/messages`, `sessions/:sessionId/outline`, and a few others — **no `/slash-commands` handler exists**.
- The correct commands endpoint is `POST /api/commands/list` (mounted at `server/index/api-routes.ts:517`).

### Why "FetchEvent" Appears in the Error

The `FetchEvent` prefix in the error message indicates a **Service Worker** intercepted the fetch request. Although `src/main.tsx:11-23` unregisters stale service workers on app load, this cleanup is asynchronous and may not complete before the slash command fetch fires. If a previously cached Vite PWA service worker or development SW is still active, it intercepts the request, fails to handle it, and produces the "FetchEvent resulted in a network error" message.

### Why the Error Doesn't Break the App

`useChatInputCommands.ts:60-62` has a catch handler that silently swallows the error:

```typescript
} catch (_error) {
  // Silently ignore - slash commands are optional
}
```

However, the browser still logs the network error in the console.

---

## Architecture

### How Slash Commands Flow

There are **two independent systems** in the codebase:

#### System 1: Old (Broken) — `useChatInputCommands`

```
ChatInput/index.tsx
  → useChatInputCommands hook (src/features/chat/hooks/useChatInputCommands.ts)
    → authenticatedFetch(`/api/projects/${name}/slash-commands`)  ← BROKEN: route doesn't exist
    → On success: populates SlashCommand[] for autocomplete
    → On failure: silently caught, commands list stays empty
```

- **Used by**: `src/features/chat/components/ChatInput/index.tsx:11,145`
- **What it does**: Only loads command names/descriptions for autocomplete dropdown. Does NOT execute commands.
- **Slash detection**: Regex-based, detects `/` at start of line or after whitespace (`/(^|\s)\/(\S*)$/`)
- **No command execution**: This hook has no execute logic — it only provides autocomplete data.

#### System 2: New (Working) — `useCommandHandling`

```
ChatInterface.tsx
  → useCommandHandling hook (src/hooks/useCommandHandling.ts)
    → authenticatedFetch('POST /api/commands/list')  ← WORKS
    → Backend: server/routes/commands/claude-commands.ts (POST /list handler)
      → Returns builtInCommands[] + scans .claude/commands/ directories
    → On command select: POST /api/commands/execute
      → Built-in: runs handler from builtInHandlers map
      → Custom: reads .md file, processes $ARGUMENTS, returns content
```

- **Used by**: `src/features/chat/components/ChatInterface.tsx:45,469-483`
- **What it does**: Full lifecycle — loads, filters (fuzzy search via Fuse.js), and executes commands.
- **Command execution endpoint**: `POST /api/commands/execute` (`server/routes/commands/system-commands.ts:53`)

#### UI Components

- **`CommandMenu.tsx`** (`src/components/CommandMenu.tsx`): The dropdown UI that renders slash commands. Groups commands by namespace (builtin, project, user, frequent) using `commandGrouper.ts` utility.
- **`builtInCommands.ts`** (`src/utils/builtInCommands.ts`): Frontend handler for built-in command results — processes action types like `clear`, `help`, `model`, `cost`, `status`, `memory`, `config`, `rewind`.

### Backend Architecture

```
server/routes/commands/
├── index.ts           — Router hub, mounts all sub-routers
├── claude-commands.ts — POST /list, builtInCommands[], builtInHandlers{}
├── system-commands.ts — POST /execute (dispatches to handlers or reads .md files)
└── file-commands.ts   — POST /load, scanCommandsDirectory() utility
```

Mounted at: `app.use('/api/commands', authenticateToken, commandsRoutes)` (api-routes.ts:517)

#### Command Sources

1. **Built-in** (8 commands): Hardcoded in `claude-commands.ts:54-103`
2. **Project commands**: Scanned from `{projectPath}/.claude/commands/*.md` (claude-commands.ts:309)
3. **User commands**: Scanned from `~/.claude/commands/*.md` (claude-commands.ts:321)

---

## Provider Slash Command Matrix

### CCUI Built-in Commands (All Providers)

| Command   | Description                | Backend Handler            | Frontend Handler         | Notes                                  |
| --------- | -------------------------- | -------------------------- | ------------------------ | -------------------------------------- |
| `/help`   | Show help documentation    | `claude-commands.ts:110`   | `builtInCommands.ts:199` | Returns markdown help text             |
| `/clear`  | Clear conversation history | `claude-commands.ts:152`   | `builtInCommands.ts:193` | Clears chat + session messages         |
| `/model`  | Switch/view AI model       | `claude-commands.ts:162`   | `builtInCommands.ts:221` | Shows models for claude, cursor, codex |
| `/cost`   | Show token usage & cost    | `claude-commands.ts` (N/A) | `builtInCommands.ts:239` | Uses context.tokenUsage                |
| `/memory` | Open CLAUDE.md             | `claude-commands.ts:225`   | `builtInCommands.ts:275` | Checks if file exists                  |
| `/config` | Open settings              | `claude-commands.ts:263`   | `builtInCommands.ts:308` | Triggers onShowSettings                |
| `/status` | System status info         | `claude-commands.ts:189`   | `builtInCommands.ts:257` | Version, uptime, platform              |
| `/rewind` | Rewind conversation        | `claude-commands.ts:273`   | `builtInCommands.ts:315` | Removes N message pairs                |

### Provider-Specific Handling

**CCUI does NOT have provider-specific slash commands.** The `/api/commands/list` endpoint does not accept or use a `provider` parameter. All providers receive the same built-in + custom commands.

The `/model` command handler (claude-commands.ts:162-187) is the only handler that's provider-aware — it returns available models for all three systems (claude, cursor, codex) from `shared/modelConstants.ts`.

### Claude Code CLI Native Slash Commands (NOT in CCUI)

These are the actual slash commands available in the Claude Code CLI that CCUI does **not** directly expose or proxy:

| CLI Command         | Description                  | CCUI Equivalent                          |
| ------------------- | ---------------------------- | ---------------------------------------- |
| `/help`             | Show CLI help                | `/help` (CCUI's own version)             |
| `/clear`            | Clear conversation           | `/clear` (CCUI's own version)            |
| `/compact`          | Compact conversation context | None                                     |
| `/model`            | Switch model                 | `/model` (CCUI's own version)            |
| `/cost`             | Show token cost              | `/cost` (CCUI's own version)             |
| `/memory`           | Edit CLAUDE.md               | `/memory` (CCUI's own version)           |
| `/config`           | Open config                  | `/config` (CCUI's own version)           |
| `/bug`              | Report a bug                 | None                                     |
| `/review`           | Request code review          | None                                     |
| `/init`             | Initialize project           | None                                     |
| `/login`            | Authenticate                 | None                                     |
| `/logout`           | Sign out                     | None                                     |
| `/permissions`      | View/edit permissions        | None                                     |
| `/listen`           | Listen for voice input       | None                                     |
| `/vim`              | Toggle vim mode              | None                                     |
| `/terminal-setup`   | Setup terminal integration   | None                                     |
| `/doctor`           | Diagnose issues              | None                                     |
| `/statusline-setup` | Setup status line            | None                                     |
| Custom `/commands`  | User-defined .md files       | Supported via .claude/commands/ scanning |

### Cursor Slash Commands

Cursor uses its own internal command system. CCUI does not proxy or expose Cursor-native commands. The Cursor integration (`server/routes/cursor/`) handles sessions and messages but has no slash command support.

### Codex (OpenAI) Slash Commands

Codex CLI has its own commands. CCUI's Codex integration (`server/routes/codex.ts`) handles sessions but has no slash command support.

### OpenCode Slash Commands

OpenCode is supported as a provider in `shared/modelConstants.ts` but has no specific slash command integration.

---

## Recommendations

### 1. Remove or Fix the Broken `useChatInputCommands` Hook (HIGH PRIORITY)

**Problem**: `src/features/chat/hooks/useChatInputCommands.ts` fetches from a non-existent endpoint.

**Options**:

- **Option A (Recommended)**: Remove `useChatInputCommands` entirely. `ChatInput/index.tsx` should use `useCommandHandling` from `src/hooks/useCommandHandling.ts` instead, which already works correctly.
- **Option B**: Update the hook to call `POST /api/commands/list` instead of `GET /api/projects/:name/slash-commands`.

**Files to modify**:

- `src/features/chat/hooks/useChatInputCommands.ts` — Remove or refactor
- `src/features/chat/components/ChatInput/index.tsx:11,145` — Update import

### 2. Ensure Service Worker Cleanup (MEDIUM PRIORITY)

**Problem**: Stale service workers intercept API requests before being unregistered.

**Fix**: The existing cleanup code in `src/main.tsx:11-23` is correct but races with API calls. Consider:

- Moving the SW unregister to happen before React app mount
- Adding a `navigator.serviceWorker.ready` guard before API calls
- Using `Cache-Control: no-cache` headers on API requests

### 3. Consolidate the Two Command Systems (MEDIUM PRIORITY)

Having two separate hooks for slash commands is confusing:

- `useChatInputCommands` (features/chat/hooks/) — only does autocomplete
- `useCommandHandling` (hooks/) — does autocomplete + execution

These should be merged into a single, well-documented hook.

### 4. Add Provider-Aware Command Loading (LOW PRIORITY)

Currently all providers get the same commands. Consider:

- Filtering commands that don't apply to certain providers (e.g., `/memory` is Claude-specific)
- Adding provider-specific commands if needed
- The `/model` handler already returns models per-provider; other commands could follow suit

### 5. Consider CLI Command Proxying (LOW PRIORITY)

CCUI reimplements commands like `/help`, `/model`, `/status` rather than proxying to the actual CLI. For Claude Code CLI sessions, it might be more maintainable to send slash commands directly to the CLI session rather than handling them in CCUI's backend.

---

## File Reference Index

| File                                               | Role                                        |
| -------------------------------------------------- | ------------------------------------------- |
| `src/features/chat/hooks/useChatInputCommands.ts`  | Old hook, calls broken endpoint             |
| `src/features/chat/components/ChatInput/index.tsx` | Uses old hook for autocomplete              |
| `src/hooks/useCommandHandling.ts`                  | New hook, calls working endpoints           |
| `src/features/chat/components/ChatInterface.tsx`   | Uses new hook                               |
| `src/utils/builtInCommands.ts`                     | Frontend command result handlers            |
| `src/utils/commandGrouper.ts`                      | Command grouping/namespace utility          |
| `src/components/CommandMenu.tsx`                   | Dropdown UI component                       |
| `src/utils/api.ts`                                 | authenticatedFetch utility                  |
| `src/main.tsx:11-23`                               | Service worker cleanup                      |
| `server/routes/commands/index.ts`                  | Router hub                                  |
| `server/routes/commands/claude-commands.ts`        | POST /list, built-in definitions + handlers |
| `server/routes/commands/system-commands.ts`        | POST /execute                               |
| `server/routes/commands/file-commands.ts`          | POST /load, directory scanning              |
| `server/index/api-routes.ts:517`                   | Mount point for commands routes             |
| `shared/modelConstants.ts`                         | Model definitions per provider              |
