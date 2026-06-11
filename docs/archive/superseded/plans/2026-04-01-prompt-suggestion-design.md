---
kind: plan
status: done
owner: dingfei
created: 2026-04-01
updated: 2026-04-01
archived_from: docs/plans/2026-04-01-prompt-suggestion-design.md
---

# Prompt Suggestion Feature Design

**Date**: 2026-04-01
**Status**: Approved

## Overview

After a conversation turn completes, the chat input box displays a gray placeholder text suggesting what the user might want to do next. Pressing Tab auto-fills the input with the suggestion. This mirrors Claude Code TUI's behavior, adapted for the web UI.

## Approach

**Backend Agent SDK generation** — after each turn completes, the backend forks a lightweight API call using the same conversation context with a specialized suggestion prompt. The suggestion is streamed to the frontend via WebSocket.

## Architecture

```
Turn completes (end_turn / result)
  → server/claude-sdk/suggestion.ts: generateSuggestion()
    → Fork lightweight Agent SDK call with SUGGESTION_PROMPT
    → shouldFilterSuggestion() — ~10 filter rules
    → WS push: suggestion.result event
  → Frontend: usePromptSuggestion hook receives event
    → ChatInput renders gray placeholder
    → Tab / Right Arrow → fills input
    → User typing → clears suggestion
```

## Backend

### Suggestion Generator (`server/claude-sdk/suggestion.ts`)

New module responsible for:

1. **Generating suggestions** — uses Agent SDK with the current conversation context + a specialized system prompt that predicts what the user would naturally type next
2. **Filtering** — applies ~10 rules ported from Claude Code TUI:
   - Too short (< 2 words, except whitelist: "yes", "push", "commit", etc.)
   - Too long (> 12 words)
   - Meta-text ("done", "nothing found", "stay silent", etc.)
   - Claude-voice ("Let me...", "I'll...", "Here's...")
   - Evaluative language ("looks good", "thanks")
   - Wrapped meta-reasoning: `(silence — ...)`, `[no suggestion]`
   - Error messages

### Suggestion Prompt (adapted from Claude Code TUI)

Core requirements for the prompt:

- Predict what the USER would naturally type, not what Claude thinks they should do
- Examples: "run the tests", "try it out", "yes", "commit this"
- Forbidden: evaluative phrases, questions, Claude-voice outputs, new ideas
- Format: 2-12 words, matching user's conversational style

### Trigger Point (`server/claude-sdk/message-loop.ts`)

When a turn completes (detected via `stop_reason: 'end_turn'` or `type: 'result'`), call `generateSuggestion()` asynchronously. This does NOT block the completion signal — the `session.status` event fires immediately, and the suggestion arrives later.

## WebSocket Protocol

### New Event Type

```typescript
// shared/models/ws/events.ts
{
  type: 'suggestion.result',
  sessionId: string,
  suggestion: string,
  timestamp: number
}
```

No new command types needed — suggestions are backend-initiated.

## Frontend

### State Hook (`src/hooks/usePromptSuggestion.ts`)

```typescript
interface PromptSuggestionState {
  text: string | null; // suggestion text
  sessionId: string | null; // which session it belongs to
}
```

Responsibilities:

- Listen to `suggestion.result` WebSocket events
- Clear suggestion when user starts typing or sends a message
- Clear suggestion when a new turn begins
- Only show suggestion for the active session

### ChatInput Changes

**Placeholder rendering**:

- When input is empty and suggestion exists: show suggestion as placeholder with gray/dim styling
- CSS approach: use a transparent textarea overlaid on a styled div, or use `::placeholder` pseudo-element

**Tab key behavior change** (`useKeyboardHandlers.ts`):

- Current: Tab cycles permission modes
- New: If input is empty AND suggestion exists → fill suggestion into input
- Fallback: If no suggestion or input is non-empty → original Tab behavior (cycle modes)

**Right Arrow**: also accepts suggestion when input is empty (consistent with Claude Code TUI)

### Interaction Matrix

| State                        | Tab             | Right Arrow     | Typing                     |
| ---------------------------- | --------------- | --------------- | -------------------------- |
| Empty input + suggestion     | Fill suggestion | Fill suggestion | Clear suggestion           |
| Empty input + no suggestion  | Cycle mode      | No-op           | Normal input               |
| Non-empty input + suggestion | Cycle mode      | Normal cursor   | Suggestion already cleared |

## File Changes

| File                                                            | Action | Description                                |
| --------------------------------------------------------------- | ------ | ------------------------------------------ |
| `server/claude-sdk/suggestion.ts`                               | Create | Suggestion generation + filtering          |
| `server/claude-sdk/message-loop.ts`                             | Modify | Trigger suggestion on turn complete        |
| `shared/models/ws/events.ts`                                    | Modify | Add `suggestion.result` event schema       |
| `src/hooks/usePromptSuggestion.ts`                              | Create | Frontend suggestion state management       |
| `src/features/chat/components/ChatInput/index.tsx`              | Modify | Accept suggestion prop, render placeholder |
| `src/features/chat/components/ChatInput/useKeyboardHandlers.ts` | Modify | Tab priority for suggestion acceptance     |
| `src/features/chat/components/ChatInterface.tsx`                | Modify | Integrate usePromptSuggestion hook         |

## Non-Goals

- Analytics/telemetry for suggestion acceptance (can add later)
- User settings toggle for enabling/disabling (can add later)
- Suggestion caching or pre-generation
