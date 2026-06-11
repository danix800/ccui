---
kind: plan
status: done
owner: dingfei
created: 2026-03-13
updated: 2026-03-13
archived_from: docs/plans/2026-03-13-session-outline.md
---

# Session Outline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a Session Outline panel that shows a navigable table-of-contents for chat sessions, with configurable detail levels, powered by a backend API.

**Architecture:** Backend `/outline` API reads JSONL files and extracts message summaries at 4 detail levels. Frontend `useSessionOutline` hook fetches outline data and appends new entries in real-time via WebSocket. A right-side floating `SessionOutlinePanel` renders the outline with click-to-scroll navigation.

**Tech Stack:** Express route + JSONL parsing (backend), React hook + floating panel component (frontend), Zod DTOs (shared)

---

## Task 1: Shared Types — Outline DTOs

**Files:**

- Modify: `shared/models/api/messages.ts` (add after line ~92, after existing DTOs)

**Step 1: Add OutlineEntry and OutlineResponse Zod schemas**

Add at the end of `shared/models/api/messages.ts`, before any final exports:

```typescript
// === Session Outline ===

export const OutlineDetailSchema = z.enum(['user_only', 'with_reply', 'with_all_text', 'full']);
export type OutlineDetail = z.infer<typeof OutlineDetailSchema>;

export const OutlineEntryDtoSchema = z.object({
  id: z.string(),
  content: z.string(),
  role: z.enum(['user', 'assistant']),
  timestamp: z.string(),
  globalIndex: z.number(),
  messageType: z.enum(['text', 'tool_use', 'tool_result', 'thinking']),
  toolName: z.string().optional(),
  // tree extension (reserved)
  parentId: z.string().optional(),
  branchId: z.string().optional(),
  depth: z.number().optional(),
});
export type OutlineEntryDto = z.infer<typeof OutlineEntryDtoSchema>;

export const OutlineResponseDtoSchema = z.object({
  entries: z.array(OutlineEntryDtoSchema),
  totalMessages: z.number(),
  totalUserMessages: z.number(),
  sessionId: z.string(),
  detail: OutlineDetailSchema,
});
export type OutlineResponseDto = z.infer<typeof OutlineResponseDtoSchema>;
```

**Step 2: Verify types compile**

Run: `npm run typecheck`
Expected: No new errors introduced.

**Step 3: Commit**

```
feat(outline): add shared DTO types for session outline API
```

---

## Task 2: Backend — Outline Extraction Logic

**Files:**

- Modify: `server/projects/claude-sessions.ts` (add `getSessionOutline()` function)

**Step 1: Add the `getSessionOutline()` function**

Add near the existing `getSessionMessages()` function (around line 413). The function should:

1. Resolve session to JSONL file path (reuse `getSessionJSONLPath()` or similar pattern from `getSessionMessages`)
2. Read and parse all JSONL entries (reuse existing JSONL parsing)
3. Filter entries based on `detail` level
4. Extract first sentence from content (truncate at first `.`/`。`/`\n` or 80 chars)
5. Return `OutlineResponseDto`

Key implementation notes:

- The existing `getSessionMessages()` at line 413 shows the pattern: resolve project → find JSONL → parse entries → return
- User message filtering logic from `messageConverter.ts` lines 349-364 must be replicated server-side:
  - Skip messages starting with `<command-name>`, `<command-message>`, `<command-args>`, `<local-command-stdout>`, `<system-reminder>`
  - Skip messages starting with `Caveat:`, `This session is being continued from a previous`, `[Request interrupted`
  - Skip messages matching `/^\[Image: original \d+x\d+/`
  - Skip `Continue from where you left off.`
- For `detail` levels:
  - `user_only`: only `role === 'user'` text messages
  - `with_reply`: user messages + last assistant text message before next user message
  - `with_all_text`: user messages + all assistant text messages (not tool_use/thinking)
  - `full`: all user + assistant messages including tool_use, tool_result, thinking
- Message type detection from JSONL entry:
  - `entry.type === 'tool_use'` → messageType `'tool_use'`, toolName from `entry.message?.content` block
  - `entry.type === 'tool_result'` → messageType `'tool_result'`
  - `entry.type === 'thinking'` → messageType `'thinking'`
  - Otherwise → messageType `'text'`
- Content extraction:
  - For text messages: `entry.message?.content` (string or first text block's text)
  - For tool_use: tool name as content
  - For thinking: first sentence of thinking text
- ID generation: `${entry.timestamp || idx}-${idx}` (matches `messageConverter.ts` line 294 pattern)

```typescript
export async function getSessionOutline(
  projectName: string,
  sessionId: string,
  detail: OutlineDetail = 'user_only'
): Promise<OutlineResponseDto> {
  // Implementation here — follow getSessionMessages pattern
}
```

**Step 2: Add a helper `truncateToFirstSentence(text: string, maxLen = 80): string`**

```typescript
function truncateToFirstSentence(text: string, maxLen = 80): string {
  const cleaned = text.replace(/\n+/g, ' ').trim();
  const sentenceEnd = cleaned.search(/[.。!！?？\n]/);
  const end = sentenceEnd > 0 && sentenceEnd < maxLen ? sentenceEnd + 1 : maxLen;
  const truncated = cleaned.slice(0, end);
  return truncated.length < cleaned.length ? truncated.trimEnd() + '…' : truncated;
}
```

**Step 3: Verify types compile**

Run: `npm run typecheck`

**Step 4: Commit**

```
feat(outline): add getSessionOutline() backend function
```

---

## Task 3: Backend — Register `/outline` Route

**Files:**

- Modify: `server/routes/internal/projects.ts` (add route after existing messages route at ~line 87)

**Step 1: Add the outline route**

Add after the existing `GET messages` route (line 87). Follow the exact same pattern:

```typescript
router.get(
  '/projects/:projectName/sessions/:sessionId/outline',
  localhostOnly,
  async (req: Request, res: Response) => {
    const { projectName, sessionId: rawSessionId } = req.params;
    const detail = (req.query.detail as string) || 'user_only';
    const sessionId = await resolveToProviderSessionId(rawSessionId);
    const outline = await getSessionOutline(projectName, sessionId, detail as OutlineDetail);
    res.json(outline);
  }
);
```

- Import `getSessionOutline` from `@server/projects` (add to existing import on line ~6)
- Import `OutlineDetail` from `@shared/models/api/messages`

**Step 2: Verify types compile**

Run: `npm run typecheck`

**Step 3: Manual test**

Start dev server, pick a session ID from the UI, and test:

```bash
curl "http://localhost:<port>/api/projects/<projectName>/sessions/<sessionId>/outline?detail=user_only"
```

Expected: JSON response with `entries` array, each entry having `id`, `content`, `role`, `timestamp`, `globalIndex`, `messageType`.

**Step 4: Commit**

```
feat(outline): register GET /outline API route
```

---

## Task 4: Frontend — API Method

**Files:**

- Modify: `src/utils/api.ts` (add `sessionOutline` method near `sessionMessages` at ~line 131)

**Step 1: Add `sessionOutline()` API method**

Add after the existing `sessionMessages` method:

```typescript
sessionOutline: (
  projectName: string,
  sessionId: string,
  detail: string = 'user_only'
): Promise<Response> => {
  const params = new URLSearchParams();
  if (detail) params.set('detail', detail);
  // Handle app-session IDs (same routing as sessionMessages)
  if (sessionId.startsWith('app-')) {
    return authenticatedFetch(
      `/api/sessions/${sessionId}/outline?${params.toString()}`
    );
  }
  return authenticatedFetch(
    `/api/projects/${projectName}/sessions/${sessionId}/outline?${params.toString()}`
  );
},
```

Note: Check if the unified session endpoint also needs an outline route. If `app-*` session IDs go through a different router, a corresponding route may be needed there too. For MVP, support the standard Claude provider path first.

**Step 2: Verify types compile**

Run: `npm run typecheck`

**Step 3: Commit**

```
feat(outline): add sessionOutline frontend API method
```

---

## Task 5: Frontend — Message DOM IDs

**Files:**

- Modify: `src/features/chat/components/MessageComponent.tsx` (~lines 874-878 and 927-931)

**Step 1: Add `id` attribute to message root elements**

Find the two `<div ref={messageRef} data-role={...}>` elements:

- User message wrapper (~line 874): Add `id={`msg-${message.id || index}`}`
- Assistant/system message wrapper (~line 927): Add `id={`msg-${message.id || index}`}`

The component already receives `message.id` (from ConvertedMessage). Use it as the DOM id with `msg-` prefix to avoid conflicts.

Note: Check the component props — `index` may need to be passed if not already available. If the `key` is `message.id || \`msg-${index}\``, use the same value.

**Step 2: Verify types compile**

Run: `npm run typecheck`

**Step 3: Commit**

```
feat(outline): add stable DOM id to message elements
```

---

## Task 6: Frontend — `scrollToMessage()` in useChatScroll

**Files:**

- Modify: `src/features/chat/hooks/useChatScroll.ts` (add function, update return object at ~line 424)

**Step 1: Add `scrollToMessage()` function**

Add before the return statement (~line 420):

```typescript
const scrollToMessage = useCallback((messageId: string) => {
  if (!scrollContainerRef.current) return;
  const element = scrollContainerRef.current.querySelector(`#msg-${CSS.escape(messageId)}`);
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // Optional: brief highlight animation
    element.classList.add('outline-highlight');
    setTimeout(() => element.classList.remove('outline-highlight'), 2000);
  }
}, []);
```

Use `CSS.escape()` to safely handle IDs containing special characters.

**Step 2: Add to return object**

Update the return object (~line 424) to include `scrollToMessage`:

```typescript
return {
  scrollContainerRef,
  scrollToBottom,
  isNearBottom,
  navigateUserMessages,
  handleScroll,
  loadingTargetSessionIdRef,
  scrollPositionRef,
  scrollToMessage, // NEW
};
```

**Step 3: Add highlight CSS**

Add to the appropriate CSS/Tailwind location (or inline in the component):

```css
@keyframes outline-highlight {
  0% {
    background-color: rgba(59, 130, 246, 0.2);
  }
  100% {
    background-color: transparent;
  }
}
.outline-highlight {
  animation: outline-highlight 2s ease-out;
}
```

**Step 4: Verify types compile**

Run: `npm run typecheck`

**Step 5: Commit**

```
feat(outline): add scrollToMessage() to useChatScroll
```

---

## Task 7: Frontend — `useSessionOutline` Hook

**Files:**

- Create: `src/features/chat/hooks/useSessionOutline.ts`

**Step 1: Create the hook**

```typescript
import { useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '@/utils/api';
import type {
  OutlineEntryDto,
  OutlineDetail,
  OutlineResponseDto,
} from '@shared/models/api/messages';
import type { ConvertedMessage } from '@/utils/messageConverter';

interface UseSessionOutlineOptions {
  projectName: string;
  sessionId: string | null;
  convertedMessages: ConvertedMessage[];
  enabled?: boolean;
}

export function useSessionOutline({
  projectName,
  sessionId,
  convertedMessages,
  enabled = false,
}: UseSessionOutlineOptions) {
  const [entries, setEntries] = useState<OutlineEntryDto[]>([]);
  const [detail, setDetail] = useState<OutlineDetail>('user_only');
  const [isLoading, setIsLoading] = useState(false);
  const [lastFetchedMessageCount, setLastFetchedMessageCount] = useState(0);

  // Fetch outline from backend when session changes or detail level changes
  const fetchOutline = useCallback(async () => {
    if (!sessionId || !projectName || !enabled) return;
    setIsLoading(true);
    try {
      const response = await api.sessionOutline(projectName, sessionId, detail);
      if (response.ok) {
        const data: OutlineResponseDto = await response.json();
        setEntries(data.entries);
        setLastFetchedMessageCount(convertedMessages.length);
      }
    } catch (err) {
      console.error('[outline] Failed to fetch outline:', err);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId, projectName, detail, enabled, convertedMessages.length]);

  useEffect(() => {
    fetchOutline();
  }, [fetchOutline]);

  // Append new entries from real-time messages (messages beyond what was fetched)
  const allEntries = useMemo(() => {
    if (!enabled) return [];
    // New messages added since last fetch
    const newMessages = convertedMessages.slice(lastFetchedMessageCount);
    const newEntries = buildEntriesFromMessages(newMessages, detail, lastFetchedMessageCount);
    return [...entries, ...newEntries];
  }, [entries, convertedMessages, lastFetchedMessageCount, detail, enabled]);

  return {
    entries: allEntries,
    detail,
    setDetail,
    isLoading,
    refetch: fetchOutline,
  };
}

// Build outline entries from ConvertedMessage array for real-time append
function buildEntriesFromMessages(
  messages: ConvertedMessage[],
  detail: OutlineDetail,
  baseIndex: number
): OutlineEntryDto[] {
  const result: OutlineEntryDto[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const globalIndex = baseIndex + i;

    if (msg.type === 'user') {
      result.push({
        id: msg.id || `msg-${globalIndex}`,
        content: truncateFirstSentence(msg.content),
        role: 'user',
        timestamp: msg.timestamp || '',
        globalIndex,
        messageType: 'text',
      });
    } else if (msg.type === 'assistant') {
      // Include based on detail level
      if (detail === 'user_only') continue;
      const messageType = msg.isToolUse ? 'tool_use' : msg.isThinking ? 'thinking' : 'text';
      if (detail === 'with_all_text' && messageType !== 'text') continue;
      // with_reply: only last assistant text before next user — simplified for real-time
      result.push({
        id: msg.id || `msg-${globalIndex}`,
        content: msg.isToolUse ? msg.toolName || 'tool' : truncateFirstSentence(msg.content),
        role: 'assistant',
        timestamp: msg.timestamp || '',
        globalIndex,
        messageType,
        toolName: msg.isToolUse ? msg.toolName : undefined,
      });
    }
  }
  return result;
}

function truncateFirstSentence(text: string, maxLen = 80): string {
  const cleaned = text.replace(/\n+/g, ' ').trim();
  const sentenceEnd = cleaned.search(/[.。!！?？\n]/);
  const end = sentenceEnd > 0 && sentenceEnd < maxLen ? sentenceEnd + 1 : maxLen;
  const truncated = cleaned.slice(0, end);
  return truncated.length < cleaned.length ? truncated.trimEnd() + '…' : truncated;
}
```

**Step 2: Verify types compile**

Run: `npm run typecheck`

**Step 3: Commit**

```
feat(outline): add useSessionOutline hook
```

---

## Task 8: Frontend — SessionOutlinePanel Component

**Files:**

- Create: `src/features/chat/components/SessionOutlinePanel.tsx`

**Step 1: Create the floating panel component**

Follow the `FloatingTerminal` toggle pattern (visible prop → return null if hidden).

Key UI elements:

- Panel positioned on the right side of ChatInterface, overlaying the message area
- Header with title "Outline" + detail level dropdown + close button
- Scrollable entry list
- Each entry: role icon/color + truncated content + timestamp + tool badge
- Click handler calls `onNavigate(entry.id)`
- Active/current entry highlighted

```typescript
import React from 'react';
import type { OutlineEntryDto, OutlineDetail } from '@shared/models/api/messages';

interface SessionOutlinePanelProps {
  visible: boolean;
  entries: OutlineEntryDto[];
  detail: OutlineDetail;
  onDetailChange: (detail: OutlineDetail) => void;
  onNavigate: (messageId: string) => void;
  onClose: () => void;
  isLoading?: boolean;
}

const DETAIL_OPTIONS: { value: OutlineDetail; label: string }[] = [
  { value: 'user_only', label: 'User messages' },
  { value: 'with_reply', label: '+ Last reply' },
  { value: 'with_all_text', label: '+ All text' },
  { value: 'full', label: 'Full (incl. tools)' },
];

export const SessionOutlinePanel: React.FC<SessionOutlinePanelProps> = ({
  visible,
  entries,
  detail,
  onDetailChange,
  onNavigate,
  onClose,
  isLoading,
}) => {
  if (!visible) return null;

  return (
    <div className="absolute right-0 top-0 bottom-0 w-72 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 shadow-lg z-20 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Outline</span>
        <div className="flex items-center gap-2">
          <select
            value={detail}
            onChange={(e) => onDetailChange(e.target.value as OutlineDetail)}
            className="text-xs bg-transparent border border-gray-300 dark:border-gray-600 rounded px-1 py-0.5"
          >
            {DETAIL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            ✕
          </button>
        </div>
      </div>

      {/* Entry list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="p-4 text-center text-sm text-gray-400">Loading…</div>
        ) : entries.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-400">No entries</div>
        ) : (
          entries.map((entry) => (
            <button
              key={entry.id}
              onClick={() => onNavigate(entry.id)}
              className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 transition-colors"
            >
              <div className="flex items-center gap-1.5 mb-0.5">
                <span className={`text-xs font-medium ${entry.role === 'user' ? 'text-blue-600 dark:text-blue-400' : 'text-green-600 dark:text-green-400'}`}>
                  {entry.role === 'user' ? 'U' : 'A'}
                </span>
                {entry.messageType === 'tool_use' && (
                  <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300">
                    {entry.toolName || 'tool'}
                  </span>
                )}
                {entry.messageType === 'thinking' && (
                  <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300">
                    thinking
                  </span>
                )}
                <span className="text-[10px] text-gray-400 ml-auto">
                  {formatTime(entry.timestamp)}
                </span>
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
                {entry.content}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

function formatTime(timestamp: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
```

**Step 2: Verify types compile**

Run: `npm run typecheck`

**Step 3: Commit**

```
feat(outline): add SessionOutlinePanel floating component
```

---

## Task 9: Frontend — Integrate into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

**Step 1: Add outline state and hook**

Near existing hook calls (~line 290), add:

```typescript
const [showOutline, setShowOutline] = useState(false);
```

Wire up `useSessionOutline`:

```typescript
const {
  entries: outlineEntries,
  detail: outlineDetail,
  setDetail: setOutlineDetail,
  isLoading: isOutlineLoading,
} = useSessionOutline({
  projectName: currentProject?.name || '',
  sessionId: currentSessionId,
  convertedMessages,
  enabled: showOutline,
});
```

**Step 2: Add toggle button**

Find the chat header area or toolbar. Add an outline toggle button near other action buttons:

```tsx
<button
  onClick={() => setShowOutline((v) => !v)}
  className="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500"
  title="Toggle outline (⌘⇧O)"
>
  {/* List/outline icon - use existing icon library or simple SVG */}
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="8" y1="6" x2="21" y2="6" />
    <line x1="8" y1="12" x2="21" y2="12" />
    <line x1="8" y1="18" x2="21" y2="18" />
    <line x1="3" y1="6" x2="3.01" y2="6" />
    <line x1="3" y1="12" x2="3.01" y2="12" />
    <line x1="3" y1="18" x2="3.01" y2="18" />
  </svg>
</button>
```

**Step 3: Add the panel to the render tree**

Inside the scroll container's parent (the `relative` div wrapping the message area), add:

```tsx
<SessionOutlinePanel
  visible={showOutline}
  entries={outlineEntries}
  detail={outlineDetail}
  onDetailChange={setOutlineDetail}
  onNavigate={(id) => scrollToMessage(id)}
  onClose={() => setShowOutline(false)}
  isLoading={isOutlineLoading}
/>
```

The panel needs to be inside a `relative` positioned container so it can use `absolute` positioning.

**Step 4: Add keyboard shortcut**

Add a `useEffect` for `Cmd+Shift+O`:

```typescript
useEffect(() => {
  const handler = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'o') {
      e.preventDefault();
      setShowOutline((v) => !v);
    }
  };
  window.addEventListener('keydown', handler);
  return () => window.removeEventListener('keydown', handler);
}, []);
```

**Step 5: Verify types compile**

Run: `npm run typecheck`

**Step 6: Commit**

```
feat(outline): integrate outline panel into ChatInterface
```

---

## Task 10: Quality Check and Final Commit

**Step 1: Run full quality check**

Run: `npm run check`
Expected: No new errors.

**Step 2: Fix any lint/format issues**

Run: `npm run lint:fix && npm run format`

**Step 3: Manual test**

1. Start dev server: `npm run dev`
2. Open a session with some messages
3. Click the outline button → panel should appear on the right
4. Verify entries show user messages with timestamps
5. Switch detail level → entries should update
6. Click an entry → should smooth scroll to that message
7. Send a new message → outline should update in real-time
8. Press `Cmd+Shift+O` → toggle panel

**Step 4: Final commit if any fixes**

```
fix(outline): address lint and formatting issues
```
