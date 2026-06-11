---
kind: plan
status: done
owner: dingfei
created: 2026-04-01
updated: 2026-04-01
archived_from: docs/plans/2026-04-01-prompt-suggestion-plan.md
---

# Prompt Suggestion Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** After a conversation turn completes, show a gray placeholder suggestion in the chat input that users can accept with Tab.

**Architecture:** Backend generates suggestions via a lightweight Agent SDK call after each turn, sends the result via WebSocket `suggestion.result` event. Frontend receives it in a `usePromptSuggestion` hook, renders it as a styled placeholder in the textarea, and handles Tab/Right-Arrow acceptance.

**Tech Stack:** Agent SDK (`@anthropic-ai/claude-agent-sdk`), Zod schemas, React hooks, TailwindCSS

---

### Task 1: Add `suggestion.result` WebSocket Event Schema

**Files:**

- Modify: `shared/models/ws/events.ts`

**Step 1: Add the schema and type export**

In `shared/models/ws/events.ts`, after the `WsSystemProgressEventSchema` block (around line 188) and before the `PERMISSION EVENTS` section, add:

```typescript
// ============================================================================
// SUGGESTION EVENTS
// ============================================================================

export const WsSuggestionResultEventSchema = WsBaseEventSchema.extend({
  type: z.literal('suggestion.result'),
  suggestion: z.string(),
});
```

Then add it to the `WsEventSchema` discriminated union (line 228):

```typescript
export const WsEventSchema = z.discriminatedUnion('type', [
  // ... existing entries ...
  WsSuggestionResultEventSchema, // ADD THIS
]);
```

And add the type export at the bottom:

```typescript
export type WsSuggestionResultEvent = z.infer<typeof WsSuggestionResultEventSchema>;
```

**Step 2: Verify**

Run: `npm run typecheck`
Expected: No new type errors related to suggestion events.

**Step 3: Commit**

```bash
git add shared/models/ws/events.ts
git commit -m "feat: add suggestion.result WebSocket event schema"
```

---

### Task 2: Create Suggestion Generator Backend Module

**Files:**

- Create: `server/claude-sdk/suggestion.ts`

**Step 1: Create the suggestion module**

Create `server/claude-sdk/suggestion.ts` with the suggestion prompt, filter logic, and generation function:

```typescript
/**
 * Prompt Suggestion Generator
 * Generates "next step" suggestions after a conversation turn completes.
 * Uses a lightweight Agent SDK call with the same conversation context.
 */

import { Query } from '@anthropic-ai/claude-agent-sdk';

import type { MessageWriter } from '@server/claude-sdk/core';
import type { PersistentQueryWrapper } from '@server/claude-sdk/persistent-queries';
import type { WebSocket } from 'ws';

// ---------------------------------------------------------------------------
// Suggestion Prompt (adapted from Claude Code TUI)
// ---------------------------------------------------------------------------

const SUGGESTION_PROMPT = `[SUGGESTION MODE: Suggest what the user might naturally type next into Claude Code.]

FIRST: Look at the user's recent messages and original request.

Your job is to predict what THEY would type - not what you think they should do.

THE TEST: Would they think "I was just about to type that"?

EXAMPLES:
User asked "fix the bug and run tests", bug is fixed → "run the tests"
After code written → "try it out"
Claude offers options → suggest the one the user would likely pick, based on conversation
Claude asks to continue → "yes" or "go ahead"
Task complete, obvious follow-up → "commit this" or "push it"
After error or misunderstanding → silence (let them assess/correct)

Be specific: "run the tests" beats "continue".

NEVER SUGGEST:
- Evaluative ("looks good", "thanks")
- Questions ("what about...?")
- Claude-voice ("Let me...", "I'll...", "Here's...")
- New ideas they didn't ask about
- Multiple sentences

Stay silent if the next step isn't obvious from what the user said.

Format: 2-12 words, match the user's style. Or nothing.

Reply with ONLY the suggestion, no quotes or explanation.`;

// ---------------------------------------------------------------------------
// Filter Logic
// ---------------------------------------------------------------------------

/** Single-word inputs that are valid as suggestions */
const ALLOWED_SINGLE_WORDS = new Set([
  'yes',
  'yeah',
  'yep',
  'yea',
  'yup',
  'sure',
  'ok',
  'okay',
  'push',
  'commit',
  'deploy',
  'stop',
  'continue',
  'check',
  'exit',
  'quit',
  'no',
]);

/**
 * Returns true if the suggestion should be filtered out (not shown to user).
 */
export function shouldFilterSuggestion(suggestion: string | null): boolean {
  if (!suggestion) return true;

  const lower = suggestion.toLowerCase();
  const wordCount = suggestion.trim().split(/\s+/).length;

  // Meta-text
  if (
    lower === 'done' ||
    lower === 'nothing found' ||
    lower === 'nothing found.' ||
    lower.startsWith('nothing to suggest') ||
    lower.startsWith('no suggestion') ||
    /\bsilence is\b|\bstay(s|ing)? silent\b/.test(lower) ||
    /^\W*silence\W*$/.test(lower)
  )
    return true;

  // Wrapped meta-reasoning: (silence — ...), [no suggestion]
  if (/^\(.*\)$|^\[.*\]$/.test(suggestion)) return true;

  // Error messages
  if (
    lower.startsWith('api error:') ||
    lower.startsWith('prompt is too long') ||
    lower.startsWith('request timed out') ||
    lower.startsWith('invalid api key')
  )
    return true;

  // Prefixed label pattern: "Label: something"
  if (/^\w+:\s/.test(suggestion)) return true;

  // Too few words (unless whitelisted)
  if (wordCount < 2 && !suggestion.startsWith('/') && !ALLOWED_SINGLE_WORDS.has(lower)) return true;

  // Too many words or too long
  if (wordCount > 12) return true;
  if (suggestion.length >= 100) return true;

  // Multiple sentences
  if (/[.!?]\s+[A-Z]/.test(suggestion)) return true;

  // Has formatting (newlines, markdown)
  if (/[\n*]|\*\*/.test(suggestion)) return true;

  // Evaluative language
  if (
    /thanks|thank you|looks good|sounds good|that works|that worked|that's all|nice|great|perfect|makes sense|awesome|excellent/.test(
      lower
    )
  )
    return true;

  // Claude-voice
  if (
    /^(let me|i'll|i've|i'm|i can|i would|i think|i notice|here's|here is|here are|that's|this is|this will|you can|you should|you could|sure,|of course|certainly)/i.test(
      suggestion
    )
  )
    return true;

  return false;
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

// Track in-flight suggestion per session to avoid duplicates
const inflightSuggestions = new Map<string, AbortController>();

/**
 * Generate a prompt suggestion for the given session.
 * Uses the same persistent Query to fork a lightweight request.
 *
 * @param sessionId - The provider session ID
 * @param persistentWrapper - The persistent query wrapper containing the Query instance
 * @param ws - WebSocket writer to send the suggestion event
 */
export async function generateSuggestion(
  sessionId: string,
  persistentWrapper: PersistentQueryWrapper,
  ws: { send?: (data: unknown) => void }
): Promise<void> {
  // Abort any in-flight suggestion for this session
  const existing = inflightSuggestions.get(sessionId);
  if (existing) {
    existing.abort();
  }

  const abortController = new AbortController();
  inflightSuggestions.set(sessionId, abortController);

  try {
    // Use the persistent Query to create a lightweight suggestion request.
    // We push a user message with the suggestion prompt into the input stream
    // of a NEW short-lived Query that shares the same session context.
    const suggestionQuery = new Query({
      ...persistentWrapper.options,
      model: 'claude-haiku-4-5-20251001', // Use fast, cheap model for suggestions
      abortController,
    });

    // Push the suggestion prompt as a user message
    const messages = [{ role: 'user' as const, content: SUGGESTION_PROMPT }];

    let suggestionText: string | null = null;

    for await (const message of suggestionQuery.sendMessages(messages)) {
      if (abortController.signal.aborted) break;

      const msg = message as {
        type?: string;
        message?: { content?: Array<{ type: string; text?: string }> };
      };
      if (msg.type === 'assistant' && msg.message?.content) {
        const textBlock = msg.message.content.find((b: { type: string }) => b.type === 'text');
        if (textBlock && 'text' in textBlock) {
          suggestionText = (textBlock.text as string).trim();
          break;
        }
      }
    }

    // Clean up
    inflightSuggestions.delete(sessionId);

    // Filter and send
    if (!shouldFilterSuggestion(suggestionText) && suggestionText) {
      ws.send?.({
        type: 'suggestion.result',
        sessionId,
        suggestion: suggestionText,
        timestamp: Date.now(),
      });
      console.log(`[Suggestion] Generated for session ${sessionId}: "${suggestionText}"`);
    } else {
      console.log(`[Suggestion] Filtered for session ${sessionId}: "${suggestionText}"`);
    }
  } catch (error: unknown) {
    inflightSuggestions.delete(sessionId);
    // Don't propagate — suggestion failure should never affect the main flow
    if (!(error instanceof Error && error.name === 'AbortError')) {
      console.warn(`[Suggestion] Generation failed for session ${sessionId}:`, error);
    }
  }
}

/**
 * Abort any in-flight suggestion for a session.
 */
export function abortSuggestion(sessionId: string): void {
  const controller = inflightSuggestions.get(sessionId);
  if (controller) {
    controller.abort();
    inflightSuggestions.delete(sessionId);
  }
}
```

> **IMPORTANT NOTE:** The `Query` usage above is a starting point. The actual SDK API may differ — the implementer should check how `Query` and `sendMessages` work in `@anthropic-ai/claude-agent-sdk`. If `sendMessages` doesn't exist, use the SDK's conversation resume/fork mechanism instead. The key idea is: create a short-lived query using the same session context, push the suggestion prompt, and read the response.
>
> If the SDK doesn't support forking easily, a simpler alternative is to use the Anthropic Messages API directly (via `@anthropic-ai/sdk`) with the last few messages from the conversation as context. This avoids SDK complexity. The implementer should choose whichever approach works with the available SDK version.

**Step 2: Verify**

Run: `npm run typecheck`
Expected: No type errors (or only pre-existing ones).

**Step 3: Commit**

```bash
git add server/claude-sdk/suggestion.ts
git commit -m "feat: add prompt suggestion generation and filter logic"
```

---

### Task 3: Trigger Suggestion Generation on Turn Complete

**Files:**

- Modify: `server/claude-sdk/message-loop.ts`

**Step 1: Import suggestion module**

At the top of `server/claude-sdk/message-loop.ts`, add:

```typescript
import { generateSuggestion, abortSuggestion } from '@server/claude-sdk/suggestion';
```

**Step 2: Add persistent wrapper to message loop params**

The `PersistentMessageLoopParams` interface already has `persistentWrapper: unknown`. We need the typed version. Update the import and the `processMessage` function to pass it through.

Add `persistentWrapper` to the `ProcessMessageParams` interface:

```typescript
export interface ProcessMessageParams {
  // ... existing fields ...
  isPersistent: boolean;
  persistentWrapper?: PersistentQueryWrapper | null;
}
```

Import the type:

```typescript
import type { PersistentQueryWrapper } from '@server/claude-sdk/persistent-queries';
```

**Step 3: Trigger suggestion on turn completion**

In the `processMessage` function, after the early completion detection block (around line 399-410 where `stop_reason === 'end_turn'` is handled), add suggestion generation:

```typescript
if (isPersistent && msg.type === 'assistant') {
  const assistantMsg = msg as { message?: { stop_reason?: string } };
  if (assistantMsg.message?.stop_reason === 'end_turn' && currentSessionId) {
    updateSessionStatus(currentSessionId, 'completed');
    const maybeSender = ws as { send?: (data: unknown) => void };
    maybeSender.send?.({
      type: 'claude-complete',
      sessionId: currentSessionId,
      exitCode: 0,
      isNewSession: false,
    });

    // --- Generate prompt suggestion asynchronously ---
    if (persistentWrapper) {
      generateSuggestion(
        currentSessionId,
        persistentWrapper as PersistentQueryWrapper,
        maybeSender
      ).catch(() => {
        // Silently ignore — suggestions are best-effort
      });
    }
  }
}
```

Also add it in the `result` message handler block (around line 422-436) as a fallback:

```typescript
if (isPersistent && currentSessionId) {
  const session = getSession(currentSessionId);
  if (session?.status === 'running') {
    updateSessionStatus(currentSessionId, 'completed');
    const maybeSender = ws as { send?: (data: unknown) => void };
    maybeSender.send?.({
      type: 'claude-complete',
      sessionId: currentSessionId,
      exitCode: 0,
      isNewSession: false,
    });

    // --- Generate prompt suggestion asynchronously (fallback) ---
    if (persistentWrapper) {
      generateSuggestion(
        currentSessionId,
        persistentWrapper as PersistentQueryWrapper,
        maybeSender
      ).catch(() => {});
    }
  }
}
```

**Step 4: Pass persistentWrapper through the call chain**

In `runPersistentMessageLoop`, pass `persistentWrapper` to `processMessage`:

```typescript
const result = processMessage({
  // ... existing params ...
  isPersistent: true,
  persistentWrapper: persistentWrapper as PersistentQueryWrapper | null,
});
```

**Step 5: Abort suggestion when new message starts**

In the `processMessage` function, at the very beginning (before session capture), abort any in-flight suggestion when a new user message comes in:

```typescript
// Abort any in-flight suggestion when session starts processing again
if (isPersistent && msg.type === 'user' && currentSessionId) {
  abortSuggestion(currentSessionId);
}
```

**Step 6: Verify**

Run: `npm run typecheck`
Expected: No new type errors.

**Step 7: Commit**

```bash
git add server/claude-sdk/message-loop.ts
git commit -m "feat: trigger suggestion generation on turn complete"
```

---

### Task 4: Create Frontend `usePromptSuggestion` Hook

**Files:**

- Create: `src/hooks/usePromptSuggestion.ts`

**Step 1: Create the hook**

```typescript
import { useState, useCallback, useEffect, useRef } from 'react';

import type { InboundWsEventWithMeta } from '@/utils/websocket';

interface PromptSuggestionState {
  text: string | null;
  sessionId: string | null;
}

interface UsePromptSuggestionReturn {
  /** The current suggestion text, or null if none */
  suggestion: string | null;
  /** Clear the current suggestion */
  clearSuggestion: () => void;
  /** Accept the suggestion — returns the text and clears state */
  acceptSuggestion: () => string | null;
}

/**
 * Hook to manage prompt suggestion state.
 * Listens to WebSocket messages for `suggestion.result` events
 * and provides the current suggestion text for the input placeholder.
 */
export function usePromptSuggestion(
  messages: InboundWsEventWithMeta[],
  currentSessionId: string | null,
  isLoading: boolean
): UsePromptSuggestionReturn {
  const [state, setState] = useState<PromptSuggestionState>({
    text: null,
    sessionId: null,
  });
  const lastProcessedIndexRef = useRef(0);

  // Process new WebSocket messages for suggestion events
  useEffect(() => {
    if (messages.length <= lastProcessedIndexRef.current) return;

    for (let i = lastProcessedIndexRef.current; i < messages.length; i++) {
      const msg = messages[i];
      // Check for suggestion.result events using the raw data
      // since the event may not be in the typed WsEvent union yet
      const data = msg as unknown as {
        type?: string;
        suggestion?: string;
        sessionId?: string;
      };

      if (
        data.type === 'suggestion.result' &&
        data.suggestion &&
        data.sessionId === currentSessionId
      ) {
        setState({
          text: data.suggestion,
          sessionId: data.sessionId,
        });
      }
    }
    lastProcessedIndexRef.current = messages.length;
  }, [messages, currentSessionId]);

  // Clear suggestion when loading starts (new turn begins)
  useEffect(() => {
    if (isLoading) {
      setState({ text: null, sessionId: null });
    }
  }, [isLoading]);

  // Clear suggestion when session changes
  useEffect(() => {
    setState({ text: null, sessionId: null });
    lastProcessedIndexRef.current = 0;
  }, [currentSessionId]);

  const clearSuggestion = useCallback(() => {
    setState({ text: null, sessionId: null });
  }, []);

  const acceptSuggestion = useCallback((): string | null => {
    const text = state.text;
    setState({ text: null, sessionId: null });
    return text;
  }, [state.text]);

  // Only return suggestion for the active session and when not loading
  const suggestion = !isLoading && state.sessionId === currentSessionId ? state.text : null;

  return { suggestion, clearSuggestion, acceptSuggestion };
}
```

**Step 2: Verify**

Run: `npm run typecheck`
Expected: No type errors.

**Step 3: Commit**

```bash
git add src/hooks/usePromptSuggestion.ts
git commit -m "feat: add usePromptSuggestion frontend hook"
```

---

### Task 5: Integrate Suggestion into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

**Step 1: Import the hook**

Add near the top imports:

```typescript
import { usePromptSuggestion } from '@/hooks/usePromptSuggestion';
```

**Step 2: Call the hook in the component**

Inside the `ChatInterface` component function, after the existing hooks (near the `useMessageProcessor` call), add:

```typescript
const {
  suggestion: promptSuggestion,
  clearSuggestion,
  acceptSuggestion,
} = usePromptSuggestion(messages, currentSessionId, isLoading);
```

**Step 3: Pass suggestion props to ChatInput**

Find where `<ChatInput>` is rendered and add these new props:

```typescript
<ChatInput
  // ... existing props ...
  promptSuggestion={promptSuggestion}
  onClearSuggestion={clearSuggestion}
  onAcceptSuggestion={acceptSuggestion}
/>
```

**Step 4: Verify**

Run: `npm run typecheck`
Expected: Type errors about missing props on ChatInput (expected — we add them in the next task).

**Step 5: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat: integrate usePromptSuggestion into ChatInterface"
```

---

### Task 6: Update ChatInput to Display Suggestion and Handle Tab

**Files:**

- Modify: `src/features/chat/components/ChatInput/index.tsx`
- Modify: `src/features/chat/components/ChatInput/useKeyboardHandlers.ts`
- Modify: `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx`

**Step 1: Add suggestion props to ChatInput interface**

In `index.tsx`, add to the `ChatInputProps` interface:

```typescript
/** Prompt suggestion text to display as gray placeholder */
promptSuggestion?: string | null;
/** Called when suggestion should be cleared (user starts typing) */
onClearSuggestion?: () => void;
/** Called when user accepts suggestion (Tab/Right Arrow) — returns text */
onAcceptSuggestion?: () => string | null;
```

**Step 2: Destructure new props in the component**

Add to the destructuring:

```typescript
function ChatInput({
  // ... existing props ...
  promptSuggestion,
  onClearSuggestion,
  onAcceptSuggestion,
}: ChatInputProps) {
```

**Step 3: Clear suggestion on input change**

In the `handleInputChange` callback, add at the end:

```typescript
const handleInputChange = useCallback(
  (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    // ... existing logic ...
    // Clear suggestion when user starts typing
    if (e.target.value && onClearSuggestion) {
      onClearSuggestion();
    }
  },
  [setInput, setIsTextareaExpanded, detectCommand, onClearSuggestion]
);
```

**Step 4: Pass suggestion props to useKeyboardHandlers**

```typescript
const { handleKeyDown } = useKeyboardHandlers({
  // ... existing params ...
  promptSuggestion,
  onAcceptSuggestion,
  input,
  setInput,
});
```

**Step 5: Pass suggestion to TextareaWithHighlight as placeholder**

Update the `TextareaWithHighlight` component to accept and use the suggestion:

```typescript
<TextareaWithHighlight
  ref={textareaRef}
  input={input}
  promptSuggestion={!input && promptSuggestion ? promptSuggestion : undefined}
  // ... rest of existing props ...
>
```

**Step 6: Update useKeyboardHandlers to accept suggestion**

In `useKeyboardHandlers.ts`, add to the params interface:

```typescript
interface UseKeyboardHandlersParams {
  // ... existing params ...
  promptSuggestion?: string | null;
  onAcceptSuggestion?: () => string | null;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
}
```

Add to the function destructuring and the Tab key handler. **Replace** the existing Tab block (lines 100-116) with:

```typescript
// Handle Tab key — suggestion acceptance takes priority over mode switching
if (e.key === 'Tab' && !showFileDropdown && !showCommandMenu) {
  e.preventDefault();
  // If input is empty and we have a suggestion, accept it
  if (!input.trim() && promptSuggestion && onAcceptSuggestion) {
    const text = onAcceptSuggestion();
    if (text) {
      setInput(text);
      return;
    }
  }
  // Fallback: cycle permission modes
  const modes =
    provider === 'codex' || provider === 'opencode'
      ? ['default', 'acceptEdits', 'bypassPermissions']
      : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
  const currentIndex = modes.indexOf(permissionMode);
  const nextIndex = (currentIndex + 1) % modes.length;
  const newMode = modes[nextIndex];
  setPermissionMode(newMode);

  if (selectedSession?.id) {
    localStorage.setItem(`permissionMode-${selectedSession.id}`, newMode);
  }
  return;
}
```

Also add Right Arrow suggestion acceptance **before** the Enter key handler:

```typescript
// Handle Right Arrow — accept suggestion when input is empty
if (e.key === 'ArrowRight' && !input.trim() && promptSuggestion && onAcceptSuggestion) {
  const text = onAcceptSuggestion();
  if (text) {
    e.preventDefault();
    setInput(text);
    return;
  }
}
```

Add `promptSuggestion`, `onAcceptSuggestion`, `input`, `setInput` to the `useCallback` dependency array.

**Step 7: Update TextareaWithHighlight for suggestion placeholder**

In `TextareaWithHighlight.tsx`, add the prop:

```typescript
interface TextareaWithHighlightProps {
  // ... existing props ...
  promptSuggestion?: string;
}
```

Destructure it and use it as the textarea placeholder when present:

```typescript
const TextareaWithHighlight = forwardRef<HTMLTextAreaElement, TextareaWithHighlightProps>(
  function TextareaWithHighlight({
    // ... existing props ...
    promptSuggestion,
  }, ref) {
```

In the `<textarea>` element, update the placeholder:

```typescript
placeholder={
  promptSuggestion ||
  t('input.placeholder', {
    provider: /* ... existing provider logic ... */
  })
}
```

And add a CSS class to style the suggestion placeholder differently. Add to the textarea's `className`:

```
${promptSuggestion ? 'placeholder-suggestion' : ''}
```

**Step 8: Add CSS for suggestion placeholder**

In the project's global CSS (find the main CSS file, likely `src/index.css` or similar), add:

```css
/* Prompt suggestion placeholder — slightly more visible than default */
.placeholder-suggestion::placeholder {
  color: rgb(156 163 175) !important; /* gray-400 */
  opacity: 0.8;
  font-style: italic;
}

.dark .placeholder-suggestion::placeholder {
  color: rgb(156 163 175) !important; /* gray-400 in dark mode too */
  opacity: 0.6;
}
```

**Step 9: Verify**

Run: `npm run typecheck && npm run lint`
Expected: No errors.

**Step 10: Commit**

```bash
git add src/features/chat/components/ChatInput/index.tsx \
        src/features/chat/components/ChatInput/useKeyboardHandlers.ts \
        src/features/chat/components/ChatInput/TextareaWithHighlight.tsx \
        src/index.css
git commit -m "feat: display prompt suggestion in ChatInput with Tab acceptance"
```

---

### Task 7: Handle `suggestion.result` in Contract Event Handler

**Files:**

- Modify: `src/handlers/messageHandlers/contractEventHandler.ts`

**Step 1: Add case for suggestion.result**

The `suggestion.result` event doesn't need special handling in the contract handler since `usePromptSuggestion` reads directly from the messages array. But we should add a case to prevent the "unknown event type" warning:

In the `handleWsEvent` switch statement (around line 59), add:

```typescript
case 'suggestion.result':
  // Handled by usePromptSuggestion hook directly from messages array
  break;
```

Add this before the `default` case or after the `'system.progress'` case.

**Step 2: Verify**

Run: `npm run typecheck`
Expected: No errors.

**Step 3: Commit**

```bash
git add src/handlers/messageHandlers/contractEventHandler.ts
git commit -m "feat: handle suggestion.result event in contract handler"
```

---

### Task 8: Verify End-to-End & Fix Issues

**Step 1: Run full quality check**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format).

**Step 2: Fix any issues found**

If there are type errors or lint warnings, fix them. Common issues:

- Missing dependency array entries in `useCallback`/`useEffect`
- Unused imports
- Type narrowing needed for the WsEvent union

**Step 3: Start dev server and test manually**

Run: `npm run dev`

Test flow:

1. Open a chat session
2. Send a message and wait for the assistant to complete
3. Observe: gray italic placeholder text should appear in the input box
4. Press Tab → input should fill with the suggestion text
5. Or press Right Arrow → same behavior
6. Or start typing → suggestion disappears
7. Send another message → old suggestion clears, new one generates after response

**Step 4: Final commit**

```bash
git add -A
git commit -m "feat: prompt suggestion end-to-end verification and fixes"
```

---

## Summary of All File Changes

| File                                                               | Action | Task |
| ------------------------------------------------------------------ | ------ | ---- |
| `shared/models/ws/events.ts`                                       | Modify | 1    |
| `server/claude-sdk/suggestion.ts`                                  | Create | 2    |
| `server/claude-sdk/message-loop.ts`                                | Modify | 3    |
| `src/hooks/usePromptSuggestion.ts`                                 | Create | 4    |
| `src/features/chat/components/ChatInterface.tsx`                   | Modify | 5    |
| `src/features/chat/components/ChatInput/index.tsx`                 | Modify | 6    |
| `src/features/chat/components/ChatInput/useKeyboardHandlers.ts`    | Modify | 6    |
| `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx` | Modify | 6    |
| `src/index.css` (or equivalent)                                    | Modify | 6    |
| `src/handlers/messageHandlers/contractEventHandler.ts`             | Modify | 7    |
