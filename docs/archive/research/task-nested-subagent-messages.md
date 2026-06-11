---
kind: spec
status: accepted
owner: dingfei
created: 2026-03-11
updated: 2026-03-11
archived_from: docs/task-nested-subagent-messages.md
---

# Task: Nested Subagent Message Display

## Objective

When Claude uses the **Task** tool (subagent), all child messages (text, tool calls, tool results) from the subagent are currently **mixed into the main message stream** indistinguishably from the main agent's messages. This task implements proper nesting: subagent messages should be collected and displayed **inside** the Task tool card, not in the main chat flow.

## Background & Problem

### Current Behavior

1. Main agent calls `Task` tool -> a blue "Task" card appears (same generic card as all other tools).
2. The Task subagent runs internally, producing its own text, tool calls, and tool results.
3. **All subagent messages appear in the main message list** as if the main agent produced them.
4. When the Task completes, its `tool_result` is attached to the Task card.

Users see a confusing flat stream where subagent activity is indistinguishable from main agent activity.

### Desired Behavior

```
┌─ Task Card ─────────────────────────────────────────────┐
│  ⚙️  Task                                               │
│                                                          │
│  ▸ View input parameters                                 │
│                                                          │
│  ┌─ Subagent Messages (expanded while running) ────────┐ │
│  │  🤖 Searching for relevant files...                  │ │
│  │  ┌─ Grep ────────────────────────────┐               │ │
│  │  │  pattern: "handleTask"            │               │ │
│  │  │  ✅ Tool Result (320 chars)       │               │ │
│  │  └───────────────────────────────────┘               │ │
│  │  🤖 Found 3 files, reading...                        │ │
│  │  ┌─ Read ────────────────────────────┐               │ │
│  │  │  file: src/task.ts                │               │ │
│  │  │  ✅ Tool Result                   │               │ │
│  │  └───────────────────────────────────┘               │ │
│  └──────────────────────────────────────────────────────┘ │
│                                                          │
│  ┌─ ✅ Tool Result ─────────────────────────────────────┐ │
│  │  View full output (6500 chars)                        │ │
│  └───────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

- **While running**: subagent message area is **expanded** (user can watch progress).
- **After completion**: subagent message area **collapses**, final Tool Result shown below.

---

## Root Cause Analysis

### The SDK Already Provides the Data

The Claude Agent SDK marks every message with `parent_tool_use_id`:

```typescript
// node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts

// Line 277-281
export type SDKAssistantMessage = SDKMessageBase & {
  type: 'assistant';
  message: APIAssistantMessage;
  parent_tool_use_id: string | null; // null = main agent, non-null = subagent
};

// Line 256-265
type SDKUserMessageContent = {
  type: 'user';
  message: APIUserMessage;
  parent_tool_use_id: string | null;
};

// Line 337-341
export type SDKPartialAssistantMessage = SDKMessageBase & {
  type: 'stream_event';
  event: RawMessageStreamEvent;
  parent_tool_use_id: string | null; // Available on streaming events too
};
```

When `parent_tool_use_id === null`, the message is from the **main agent**.
When `parent_tool_use_id === "toolu_xxx"`, the message is from a **subagent** spawned by that tool call.

### Where the Data Is Lost

The backend **drops** `parent_tool_use_id` at two points:

**Point 1 — Message Loop** (`server/claude-sdk/message-loop.ts:118-129`):

```typescript
function sendTransformedMessage(ws, message, sessionId) {
  const transformedMessage = transformMessage(message); // pass-through (returns sdkMessage as-is)
  ws.send?.({
    type: 'claude-response',
    data: transformedMessage, // SDK message WITH parent_tool_use_id is inside here
    sessionId: sessionId || null,
  });
}
```

The raw SDK message (including `parent_tool_use_id`) is sent as `event.data`. So far so good.

**Point 2 — WebSocket Adapter** (`server/ws/adapters/index.ts:30-98`):

The adapter reads `event.data` and creates WsEvent objects, but **never extracts `parent_tool_use_id`**:

```typescript
case 'claude-response': {
  const data = isPlainRecord(event.data) ? event.data : null;

  // For streaming deltas: checks data.type === 'content_block_delta'
  // BUT for SDKPartialAssistantMessage, data.type === 'stream_event'
  // and the actual content_block_delta is inside data.event
  // parent_tool_use_id is at data.parent_tool_use_id (top-level of SDK message)

  if (data && data.type === 'tool_use') {
    events.push({
      type: 'chat.tool_call',
      toolCallId: data.id,
      toolName: data.name,
      input: data.input,
      sessionId,
      timestamp,
      // ❌ parent_tool_use_id is NOT included
    });
  }
  // Same omission for chat.delta, chat.tool_result, chat.message
}
```

**Important architectural detail about the adapter**:

The adapter currently handles these SDK message data shapes:

- `data.type === 'content_block_delta'` — stream text/json deltas
- `data.type === 'content_block_start'` — start of text block
- `data.type === 'tool_use'` — complete tool call
- `data.type === 'tool_result'` — tool result

For `SDKPartialAssistantMessage` (type `'stream_event'`), the SDK message structure is:

```
{
  type: 'stream_event',
  event: { type: 'content_block_delta', delta: { ... } },  // inner Anthropic stream event
  parent_tool_use_id: string | null,
  uuid: string,
  session_id: string
}
```

The adapter currently accesses the inner event fields **directly on `data`**, which means for `SDKPartialAssistantMessage`, it checks `data.type === 'content_block_delta'` but finds `data.type === 'stream_event'` instead. This needs investigation — the adapter may be receiving **unwrapped** inner events in some code path, or there may be a pre-processing step. **Verify this during implementation by adding debug logging.**

For `SDKAssistantMessage` (type `'assistant'`), the content blocks (including `tool_use`) are inside `data.message.content[]`. The adapter checks `data.type === 'tool_use'`, which suggests these content blocks may be sent individually rather than as a complete message. **Verify this as well.**

### Data Also Lost in History Loading

**Point 3 — JSONL History** (`server/index/api-routes.ts:278-335`):

When loading historical messages from JSONL files, `toSessionMessageDto()` does not extract `parent_tool_use_id`:

```typescript
// server/index/api-routes.ts:324-334
return {
  id,
  timestamp,
  type,
  message,
  toolName: typeof obj.toolName === 'string' ? obj.toolName : undefined,
  toolInput: obj.toolInput,
  toolCallId: typeof obj.toolCallId === 'string' ? obj.toolCallId : undefined,
  output: typeof obj.output === 'string' ? obj.output : undefined,
  toolUseResult: obj.toolUseResult,
  // ❌ No parent_tool_use_id
};
```

The JSONL files written by Claude Code CLI **do** contain `parent_tool_use_id` in the raw JSON entries (it's part of the SDK message format). But the `SessionMessageDtoSchema` (`shared/models/api/messages.ts:62-74`) uses `.strict()`, which means any unrecognized field is **stripped** during validation.

---

## Implementation Plan

### Phase 1: Backend — Propagate `parentToolUseId`

#### Step 1.1: Add `parentToolUseId` to WsEvent schemas

**File**: `shared/models/ws/events.ts`

Add optional `parentToolUseId` to the four chat event schemas:

```typescript
export const WsChatDeltaEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.delta'),
  kind: z.enum(['message', 'thinking']),
  delta: z.string(),
  parentToolUseId: z.string().optional(), // NEW
});

export const WsChatMessageEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.message'),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  clientMessageId: z.string().optional(),
  parentToolUseId: z.string().optional(), // NEW
});

export const WsChatToolCallEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_call'),
  toolCallId: z.string(),
  toolName: z.string(),
  input: z.unknown(),
  parentToolUseId: z.string().optional(), // NEW
});

export const WsChatToolResultEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_result'),
  toolCallId: z.string(),
  output: z.unknown(),
  isError: z.boolean(),
  parentToolUseId: z.string().optional(), // NEW
});
```

#### Step 1.2: Extract `parentToolUseId` in the WebSocket adapter

**File**: `server/ws/adapters/index.ts`

In the `toWsEventFromClaude` function, within the `'claude-response'` case:

1. **Before** the inner `if/else` chain, extract `parentToolUseId` from the SDK message:

```typescript
case 'claude-response': {
  const data = isPlainRecord(event.data) ? event.data : null;

  // NEW: Extract parent_tool_use_id from SDK message envelope
  const parentToolUseId =
    data && typeof data.parent_tool_use_id === 'string'
      ? data.parent_tool_use_id
      : undefined;

  // ... existing if/else chain, but add parentToolUseId to every events.push() call
}
```

2. **Add** `parentToolUseId` to every `events.push({...})` inside this case block. Example for tool calls:

```typescript
} else if (data && data.type === 'tool_use') {
  events.push({
    type: 'chat.tool_call',
    toolCallId: typeof data.id === 'string' ? data.id : '',
    toolName: typeof data.name === 'string' ? data.name : 'UnknownTool',
    input: data.input ?? null,
    parentToolUseId,  // NEW
    sessionId,
    timestamp,
  });
}
```

Do the same for `chat.delta`, `chat.message`, and `chat.tool_result` events.

**IMPORTANT — Debugging step**: Before implementing, add temporary `console.log` to dump the raw `event.data` for a Task-using session. Verify:

- What `data.type` value appears for streaming subagent text (is it `'stream_event'` or `'content_block_delta'`?)
- Where `parent_tool_use_id` lives in the object (top-level of `data`? or nested?)
- Whether the adapter's existing content_block_delta matching works for subagent messages

#### Step 1.3: Add `parentToolUseId` to history message DTO

**File**: `shared/models/api/messages.ts`

```typescript
export const SessionMessageDtoSchema = z
  .object({
    id: z.string().optional(),
    timestamp: z.string().optional(),
    type: z.string().optional(),
    message: SessionMessageInnerSchema.optional(),
    toolName: z.string().optional(),
    toolInput: z.unknown().optional(),
    toolCallId: z.string().optional(),
    output: z.string().optional(),
    toolUseResult: z.unknown().optional(),
    parentToolUseId: z.string().optional(), // NEW
  })
  .strict();
```

**File**: `server/index/api-routes.ts` — `toSessionMessageDto()` function (line 278):

Add extraction of `parent_tool_use_id`:

```typescript
return {
  id,
  timestamp,
  type,
  message,
  toolName: ...,
  toolInput: ...,
  toolCallId: ...,
  output: ...,
  toolUseResult: ...,
  parentToolUseId:                                      // NEW
    typeof obj.parent_tool_use_id === 'string'          // NEW
      ? obj.parent_tool_use_id                          // NEW
      : undefined,                                      // NEW
};
```

Also update the JSONL entry interface (`server/projects/claude-sessions.ts:20-31`) to include the field for type safety:

```typescript
interface ClaudeProviderSessionEntry {
  sessionId?: string;
  uuid?: string;
  parentUuid?: string | null;
  leafUuid?: string;
  type?: string;
  summary?: string;
  timestamp?: string;
  cwd?: string;
  message?: SessionMessage;
  isApiErrorMessage?: boolean;
  parent_tool_use_id?: string | null; // NEW
}
```

---

### Phase 2: Frontend — Collect Subagent Messages into Task Card

#### Step 2.1: Add `childMessages` and `parentToolUseId` to message types

**File**: `src/features/chat/components/MessageComponent.tsx` — `MessageType` interface (line 49):

```typescript
interface MessageType {
  // ... existing fields ...
  parentToolUseId?: string; // NEW: non-null means this is a subagent message
  childMessages?: MessageType[]; // NEW: subagent messages nested under a Task tool card
  childStreaming?: string; // NEW: streaming text buffer for child subagent
}
```

**File**: `src/utils/messageConverter.ts` — `ConvertedMessage` interface (line 77):

```typescript
export interface ConvertedMessage {
  // ... existing fields ...
  parentToolUseId?: string;
  childMessages?: ConvertedMessage[];
}
```

#### Step 2.2: Modify the real-time event handler to route subagent messages

**File**: `src/handlers/messageHandlers/contractEventHandler.ts`

This is the most complex change. The core idea: when an event has `parentToolUseId`, instead of adding it to the main message list, **nest it** inside the corresponding Task card's `childMessages` array.

**Helper function** (add near the top of the file):

```typescript
/**
 * Append a child message to the Task card that owns it (matched by toolId === parentToolUseId).
 * Returns a new messages array with the update applied, or null if no matching parent was found.
 */
function appendChildMessage(
  messages: MessageType[],
  parentToolUseId: string,
  child: MessageType
): MessageType[] | null {
  const idx = messages.findIndex((msg) => msg.isToolUse && msg.toolId === parentToolUseId);
  if (idx === -1) return null;

  const updated = [...messages];
  const parent = { ...updated[idx] };
  parent.childMessages = [...(parent.childMessages || []), child];
  updated[idx] = parent;
  return updated;
}
```

**Modify `handleChatDelta`** (line 98):

```typescript
function handleChatDelta(event: WsEvent & { type: 'chat.delta' }, deps: MessageHandlerDeps): void {
  const { setChatMessages, setStreamingMessage, setStreamingThinking } = deps;

  if (event.kind === 'thinking') {
    setStreamingThinking(event.delta);
    return;
  }

  // NEW: If this delta belongs to a subagent, route it into the parent Task's childMessages
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const parentIdx = prev.findIndex(
        (msg) => msg.isToolUse && msg.toolId === event.parentToolUseId
      );
      if (parentIdx === -1) return prev; // Parent not found, skip

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      const children = [...(parentMsg.childMessages || [])];

      // Append to last streaming child message, or create a new one
      const lastChild = children[children.length - 1];
      if (
        lastChild &&
        lastChild.type === 'assistant' &&
        lastChild.isStreaming &&
        !lastChild.isToolUse
      ) {
        children[children.length - 1] = {
          ...lastChild,
          content: (lastChild.content || '') + event.delta,
        };
      } else {
        children.push({
          type: 'assistant',
          content: event.delta,
          timestamp: new Date(),
          isStreaming: true,
        });
      }

      parentMsg.childMessages = children;
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return; // Do NOT add to main stream
  }

  // ... existing logic for main agent deltas (unchanged) ...
}
```

**Modify `handleToolCall`** (line 257):

```typescript
function handleToolCall(
  event: WsEvent & { type: 'chat.tool_call' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages } = deps;

  // NEW: If this tool call belongs to a subagent, nest it
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const child = {
        type: 'assistant' as const,
        content: '',
        timestamp: new Date(),
        isToolUse: true,
        toolName: event.toolName,
        toolInput:
          typeof event.input === 'string' ? event.input : JSON.stringify(event.input, null, 2),
        toolId: event.toolCallId,
        toolResult: null,
      };
      return appendChildMessage(prev, event.parentToolUseId!, child) || prev;
    });
    return;
  }

  // ... existing logic (unchanged) ...
}
```

**Modify `handleToolResult`** (line 293):

```typescript
function handleToolResult(
  event: WsEvent & { type: 'chat.tool_result' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages } = deps;

  // NEW: If this result belongs to a subagent tool, update it inside the parent's childMessages
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const parentIdx = prev.findIndex(
        (msg) => msg.isToolUse && msg.toolId === event.parentToolUseId
      );
      if (parentIdx === -1) return prev;

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      parentMsg.childMessages = (parentMsg.childMessages || []).map((child) => {
        if (child.isToolUse && child.toolId === event.toolCallId) {
          return {
            ...child,
            toolResult:
              typeof event.output === 'string' ? event.output : JSON.stringify(event.output),
          };
        }
        return child;
      });
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return;
  }

  // ... existing logic (unchanged) ...
}
```

**Modify `handleChatMessage`** (line 140):

```typescript
function handleChatMessage(
  event: WsEvent & { type: 'chat.message' },
  deps: MessageHandlerDeps
): void {
  // NEW: If this message belongs to a subagent, nest it
  if (event.parentToolUseId) {
    const { setChatMessages } = deps;
    setChatMessages((prev) => {
      const parentIdx = prev.findIndex(
        (msg) => msg.isToolUse && msg.toolId === event.parentToolUseId
      );
      if (parentIdx === -1) return prev;

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      const children = [...(parentMsg.childMessages || [])];

      // Finalize any streaming child
      const lastChild = children[children.length - 1];
      if (
        lastChild &&
        lastChild.type === event.role &&
        lastChild.isStreaming &&
        !lastChild.isToolUse
      ) {
        children[children.length - 1] = {
          ...lastChild,
          content: event.content,
          isStreaming: false,
        };
      } else {
        children.push({
          type:
            event.role === 'assistant' ? 'assistant' : event.role === 'user' ? 'user' : 'system',
          content: event.content,
          timestamp: new Date(),
          isStreaming: false,
        });
      }

      parentMsg.childMessages = children;
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return;
  }

  // ... existing logic (unchanged) ...
}
```

#### Step 2.3: Modify the history message converter

**File**: `src/utils/messageConverter.ts` — `convertSessionMessages()` function (line 141):

After the existing 2-pass algorithm, add a **3rd pass** to nest child messages:

```typescript
// Third pass: group child messages under their parent Task tool calls
const grouped: ConvertedMessage[] = [];
const childMap = new Map<string, ConvertedMessage[]>(); // parentToolUseId -> children

// Separate children from top-level messages
for (const msg of converted) {
  if (msg.parentToolUseId) {
    const existing = childMap.get(msg.parentToolUseId) || [];
    existing.push(msg);
    childMap.set(msg.parentToolUseId, existing);
  } else {
    grouped.push(msg);
  }
}

// Attach children to their parent Task cards
for (const msg of grouped) {
  if (msg.isToolUse && msg.toolId) {
    const children = childMap.get(msg.toolId);
    if (children && children.length > 0) {
      msg.childMessages = children;
    }
  }
}

return grouped; // Instead of returning `converted`
```

Also, when processing messages in the second pass, extract `parentToolUseId` from the raw message data. The exact field location depends on how the JSONL stores it — it could be:

- `msg.parent_tool_use_id` (top-level SDK field)
- Inside `msg.message.content[]` for tool_use/tool_result blocks

Add `parentToolUseId` when creating `ConvertedMessage` objects for tool calls:

```typescript
// In the second pass, when creating tool use messages:
converted.push({
  type: 'assistant',
  content: '',
  timestamp: msg.timestamp || new Date().toISOString(),
  isToolUse: true,
  toolName: part.name,
  toolInput: stringifyUnknown(part.input),
  toolCallId: part.id,
  toolId: part.id,
  toolResult: toolResult ? { ... } : null,
  parentToolUseId: typeof msg.parent_tool_use_id === 'string'
    ? msg.parent_tool_use_id
    : undefined,
});
```

---

### Phase 3: Frontend — Render Nested Messages Inside Task Card

#### Step 3.1: Create `TaskSubagentMessages` component

Create a new component (or add inline to MessageComponent) that renders the child messages inside a Task card.

**Recommended location**: `src/features/chat/components/TaskSubagentMessages.tsx`

```tsx
interface TaskSubagentMessagesProps {
  childMessages: MessageType[];
  isRunning: boolean; // true when Task has no toolResult yet
  autoExpandTools: boolean;
  // Pass through any props needed to render child tool cards
}
```

The component should:

1. Wrap in a `<details>` element:
   - `open={isRunning}` — expanded while Task is running, collapsed after completion
   - Summary text: e.g. "Subagent activity (N steps)" or "Agent messages"
2. Render each child message using a **simplified** version of MessageComponent rendering:
   - Assistant text messages: render as markdown
   - Tool calls: render using the existing tool card rendering (can reuse `renderToolOutput`)
   - User messages: typically skip (synthetic tool results)
3. Apply left indentation or a subtle left border to visually distinguish nesting
4. For streaming child messages (`isStreaming: true`), show a typing indicator

#### Step 3.2: Integrate into the Task card rendering

**File**: `src/features/chat/components/MessageComponent.tsx`

In the `renderToolOutput` function, add a **special case** for the Task tool **before** the generic fallback (around line 629):

```typescript
// Special case: Task tool — render with nested subagent messages
if (toolNameStr === 'Task') {
  const isRunning = !toolResultObj; // No result yet = still running
  return (
    <div className="group relative bg-gradient-to-br from-purple-50/50 to-indigo-50/50 dark:from-purple-950/20 dark:to-indigo-950/20 border border-purple-100/30 dark:border-purple-800/30 rounded-lg p-3 mb-2">
      {/* Task header — reuse or adapt the existing tool header */}
      {/* ... icon + "Task" title + optional description from input ... */}

      {/* Input parameters (collapsible) */}
      {renderToolContent(toolNameStr, input, toolResultObj, toolId ?? '', toolInputStr)}

      {/* NEW: Subagent messages area */}
      {message.childMessages && message.childMessages.length > 0 && (
        <TaskSubagentMessages
          childMessages={message.childMessages}
          isRunning={isRunning}
          autoExpandTools={autoExpandTools ?? false}
        />
      )}

      {/* Tool result (shown after completion) */}
      {toolResultObj && !shouldHideSuccessResult &&
        renderToolResultCard(toolResultObj, toolId ?? '', permissionSuggestion)}
    </div>
  );
}

// ... existing generic tool card code continues below ...
```

#### Step 3.3: Style considerations

- Use a **distinct color** for Task cards (e.g. purple gradient instead of blue) to differentiate from regular tool cards at a glance.
- The nested messages area should have:
  - A subtle left border (e.g. `border-l-2 border-purple-200`)
  - Slight left padding/margin to indicate nesting
  - A collapsible summary showing step count
- Child tool cards inside the nested area should be **compact** (smaller padding, smaller font) to avoid excessive visual weight.
- Consider showing the Task's `description` field from its input in the card header for quick identification.

---

## Files to Modify (Summary)

### Backend (4 files)

| File                            | Change                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `shared/models/ws/events.ts`    | Add `parentToolUseId: z.string().optional()` to 4 chat event schemas           |
| `server/ws/adapters/index.ts`   | Extract `parent_tool_use_id` from SDK message, include in all emitted WsEvents |
| `shared/models/api/messages.ts` | Add `parentToolUseId` to `SessionMessageDtoSchema`                             |
| `server/index/api-routes.ts`    | Extract `parent_tool_use_id` in `toSessionMessageDto()`                        |

### Frontend (4 files)

| File                                                    | Change                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `src/handlers/messageHandlers/contractEventHandler.ts`  | Route events with `parentToolUseId` into parent's `childMessages` instead of main list     |
| `src/utils/messageConverter.ts`                         | Add 3rd pass to group child messages; add `parentToolUseId` to `ConvertedMessage`          |
| `src/features/chat/components/MessageComponent.tsx`     | Add `childMessages`/`parentToolUseId` to `MessageType`; add Task-specific rendering branch |
| `src/features/chat/components/TaskSubagentMessages.tsx` | **NEW FILE** — component to render nested subagent messages                                |

### Optional (type safety)

| File                                 | Change                                                             |
| ------------------------------------ | ------------------------------------------------------------------ |
| `server/projects/claude-sessions.ts` | Add `parent_tool_use_id` to `ClaudeProviderSessionEntry` interface |

---

## Implementation Order

1. **Start with backend** — add `parentToolUseId` to schemas and adapter. This is low-risk and backwards-compatible (field is optional).
2. **Add debug logging** — temporarily log `event.data` in the adapter to verify the SDK message structure for subagent events. Run a session that uses Task and inspect the logs.
3. **Frontend data layer** — modify `contractEventHandler.ts` to route child messages. Test that main agent messages still work correctly and subagent messages are captured.
4. **Frontend rendering** — create `TaskSubagentMessages` component and integrate into the Task card.
5. **History support** — modify `messageConverter.ts` and `toSessionMessageDto()` for JSONL history loading.
6. **Run `npm run check`** — ensure no type errors, lint issues, or formatting problems.

---

## Testing Strategy

### Manual Testing

1. Open a session and send a prompt that triggers Task tool usage (e.g., complex code exploration tasks).
2. Verify:
   - Subagent messages do NOT appear in the main chat stream.
   - Subagent messages appear inside the Task card.
   - While running: nested area is expanded with live streaming.
   - After completion: nested area collapses, Tool Result appears.
3. Reload the page — verify history messages are also properly nested (JSONL path).
4. Test a session that does NOT use Task — verify no regression in normal message display.

### Edge Cases

- **Task with no child messages** (fast completion): should render normally, just Input + Result.
- **Nested Task** (Task calling Task): support one level for now; deeper nesting can show as flat inside the first Task's child area.
- **Task that errors**: error result should still appear correctly.
- **Multiple concurrent Tasks**: rare but possible; each should collect its own children by `toolId` matching.
- **Streaming interruption** (user aborts): partial child messages should be preserved.

---

## Scope Limitations (First Iteration)

- **One level of nesting only**: If a subagent calls another Task, the inner Task's children will appear flat inside the outer Task's child area. Recursive nesting can be added later.
- **No special rendering for subagent text**: Subagent text messages use the same markdown renderer as main agent messages. Custom styling can be refined later.
- **Cursor/Codex providers**: Only the Claude adapter needs this change. Other providers don't use the Task tool.
