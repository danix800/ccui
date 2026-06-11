---
kind: plan
status: done
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/plans/2026-04-08-presentation-mode-plan.md
---

# Presentation Mode Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a fullscreen presentation mode overlay to the message panel with smart content filtering, optimized for demos and screen sharing.

**Architecture:** Overlay approach — a new `PresentationOverlay` component renders as a `position: fixed` layer on top of the existing UI. Data flows from ChatInterface's existing `messages` state into the overlay via props. A pure-function content filter controls visibility. Zero modifications to existing message rendering components.

**Tech Stack:** React 18, TailwindCSS, existing Markdown/CodeBlock components

**Design doc:** `docs/plans/2026-04-08-presentation-mode-design.md`

---

### Task 1: Create Feature Directory & Content Filter Engine

**Files:**

- Create: `src/features/presentation/contentFilter.ts`
- Create: `src/features/presentation/types.ts`

**Step 1: Create types file**

```typescript
// src/features/presentation/types.ts
import type { AppChatMessage } from '@/types/ui-message';

export type FilterLevel = 'all' | 'smart' | 'conversation';

export type FontSize = 'normal' | 'large' | 'xlarge';

export interface PresentationState {
  filterLevel: FilterLevel;
  fontSize: FontSize;
}

export interface FilteredMessage {
  message: AppChatMessage;
  /** Whether this tool-use message should render collapsed (summary only) */
  collapsed: boolean;
  /** One-line summary for collapsed tool calls */
  summary: string;
}
```

**Step 2: Create content filter**

```typescript
// src/features/presentation/contentFilter.ts
import type { AppChatMessage } from '@/types/ui-message';
import type { FilterLevel, FilteredMessage } from '@/features/presentation/types';

/** Tools whose calls are always hidden in 'smart' mode */
const HIDDEN_TOOLS = new Set(['TodoWrite', 'TodoRead']);

/** Generate a one-line summary for a tool call */
function getToolSummary(msg: AppChatMessage): string {
  const name = msg.toolName || 'Tool';
  const input = msg.toolInput || '';

  // Try to parse input for well-known tools
  try {
    const parsed = typeof input === 'string' ? JSON.parse(input) : input;

    switch (name) {
      case 'Bash': {
        const cmd = parsed.command || '';
        const short = cmd.length > 60 ? cmd.slice(0, 57) + '...' : cmd;
        return `$ ${short}`;
      }
      case 'Read':
        return `📄 ${parsed.file_path || 'file'}`;
      case 'Edit':
        return `✏️ ${parsed.file_path || 'file'}`;
      case 'Write':
        return `📝 ${parsed.file_path || 'file'}`;
      case 'Grep':
        return `🔍 "${parsed.pattern || ''}"`;
      case 'Glob':
        return `📂 ${parsed.pattern || ''}`;
      case 'Agent':
        return `🤖 ${parsed.description || 'subagent'}`;
      default:
        return name;
    }
  } catch {
    return name;
  }
}

/** Filter and annotate messages for presentation */
export function filterMessages(messages: AppChatMessage[], level: FilterLevel): FilteredMessage[] {
  if (level === 'all') {
    return messages.map((m) => ({ message: m, collapsed: false, summary: '' }));
  }

  if (level === 'conversation') {
    return messages
      .filter((m) => m.type === 'user' || (m.type === 'assistant' && !m.isToolUse && !m.isThinking))
      .map((m) => ({ message: m, collapsed: false, summary: '' }));
  }

  // 'smart' level
  return messages
    .filter((m) => {
      // Hide thinking blocks
      if (m.isThinking) return false;
      // Hide certain tools entirely
      if (m.isToolUse && m.toolName && HIDDEN_TOOLS.has(m.toolName)) return false;
      return true;
    })
    .map((m) => {
      if (m.isToolUse) {
        return { message: m, collapsed: true, summary: getToolSummary(m) };
      }
      return { message: m, collapsed: false, summary: '' };
    });
}
```

**Step 3: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 4: Commit**

```bash
git add src/features/presentation/
git commit -m "feat(presentation): add content filter engine and types"
```

---

### Task 2: Create usePresentationMode Hook

**Files:**

- Create: `src/features/presentation/usePresentationMode.ts`

**Step 1: Create the hook**

```typescript
// src/features/presentation/usePresentationMode.ts
import { useCallback, useEffect, useState } from 'react';

import type { FilterLevel, FontSize, PresentationState } from '@/features/presentation/types';

const FONT_SIZES: FontSize[] = ['normal', 'large', 'xlarge'];
const FILTER_LEVELS: FilterLevel[] = ['all', 'smart', 'conversation'];

export function usePresentationMode() {
  const [isActive, setIsActive] = useState(false);
  const [state, setState] = useState<PresentationState>({
    filterLevel: 'smart',
    fontSize: 'normal',
  });
  const [toolbarVisible, setToolbarVisible] = useState(true);

  // Auto-hide toolbar after 3s of inactivity
  useEffect(() => {
    if (!isActive) return;

    let timer: ReturnType<typeof setTimeout>;

    const showToolbar = () => {
      setToolbarVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setToolbarVisible(false), 3000);
    };

    // Show initially, then start hiding
    showToolbar();

    window.addEventListener('mousemove', showToolbar);
    window.addEventListener('keydown', showToolbar);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', showToolbar);
      window.removeEventListener('keydown', showToolbar);
    };
  }, [isActive]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isActive) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsActive(false);
        return;
      }
      if (e.key === '+' || e.key === '=') {
        setState((s) => {
          const idx = FONT_SIZES.indexOf(s.fontSize);
          const next = FONT_SIZES[Math.min(idx + 1, FONT_SIZES.length - 1)];
          return { ...s, fontSize: next };
        });
        return;
      }
      if (e.key === '-') {
        setState((s) => {
          const idx = FONT_SIZES.indexOf(s.fontSize);
          const next = FONT_SIZES[Math.max(idx - 1, 0)];
          return { ...s, fontSize: next };
        });
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        // Don't capture if user is typing in an input
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        setState((s) => {
          const idx = FILTER_LEVELS.indexOf(s.filterLevel);
          const next = FILTER_LEVELS[(idx + 1) % FILTER_LEVELS.length];
          return { ...s, filterLevel: next };
        });
        return;
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isActive]);

  // Lock body scroll when active
  useEffect(() => {
    if (isActive) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isActive]);

  const enter = useCallback(() => setIsActive(true), []);
  const exit = useCallback(() => setIsActive(false), []);

  const setFilterLevel = useCallback((level: FilterLevel) => {
    setState((s) => ({ ...s, filterLevel: level }));
  }, []);

  const setFontSize = useCallback((size: FontSize) => {
    setState((s) => ({ ...s, fontSize: size }));
  }, []);

  return {
    isActive,
    enter,
    exit,
    filterLevel: state.filterLevel,
    fontSize: state.fontSize,
    toolbarVisible,
    setFilterLevel,
    setFontSize,
  };
}
```

**Step 2: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 3: Commit**

```bash
git add src/features/presentation/usePresentationMode.ts
git commit -m "feat(presentation): add usePresentationMode hook with keyboard shortcuts"
```

---

### Task 3: Create ToolSummaryCard Component

**Files:**

- Create: `src/features/presentation/ToolSummaryCard.tsx`

**Step 1: Create the component**

```tsx
// src/features/presentation/ToolSummaryCard.tsx
import React, { useState } from 'react';

import type { AppChatMessage } from '@/types/ui-message';

interface ToolSummaryCardProps {
  message: AppChatMessage;
  summary: string;
  fontSize: string;
}

const ToolSummaryCard: React.FC<ToolSummaryCardProps> = ({ message, summary, fontSize }) => {
  const [expanded, setExpanded] = useState(false);

  const isError =
    typeof message.toolResult === 'object' &&
    message.toolResult !== null &&
    'isError' in message.toolResult &&
    message.toolResult.isError;

  const resultContent =
    typeof message.toolResult === 'string'
      ? message.toolResult
      : typeof message.toolResult === 'object' && message.toolResult !== null
        ? message.toolResult.content
        : '';

  return (
    <div className="my-1">
      <button
        onClick={() => setExpanded((v) => !v)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors w-full text-left ${fontSize} ${
          isError
            ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800'
            : 'bg-gray-100 dark:bg-gray-800/50 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
        } hover:bg-gray-200 dark:hover:bg-gray-700`}
      >
        <span className="text-xs opacity-60">{expanded ? '▼' : '▶'}</span>
        <span className="font-mono text-xs opacity-50">{message.toolName}</span>
        <span className="truncate flex-1">{summary}</span>
        {isError && <span className="text-xs text-red-500">failed</span>}
      </button>

      {expanded && resultContent && (
        <div className="mt-1 ml-6 p-3 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 overflow-x-auto">
          <pre className="text-xs font-mono whitespace-pre-wrap text-gray-600 dark:text-gray-400 max-h-64 overflow-y-auto">
            {typeof resultContent === 'string' && resultContent.length > 2000
              ? resultContent.slice(0, 2000) + '\n... (truncated)'
              : resultContent}
          </pre>
        </div>
      )}
    </div>
  );
};

export default ToolSummaryCard;
```

**Step 2: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 3: Commit**

```bash
git add src/features/presentation/ToolSummaryCard.tsx
git commit -m "feat(presentation): add ToolSummaryCard for collapsed tool display"
```

---

### Task 4: Create PresentationMessage Component

**Files:**

- Create: `src/features/presentation/PresentationMessage.tsx`

**Step 1: Create the component**

This component renders a single message in presentation style, reusing Markdown and CodeBlock for text content, and ToolSummaryCard for tool calls.

```tsx
// src/features/presentation/PresentationMessage.tsx
import React from 'react';

import Markdown from '@/features/chat/components/Markdown';
import ToolSummaryCard from '@/features/presentation/ToolSummaryCard';
import type { FilteredMessage } from '@/features/presentation/types';
import type { FontSize } from '@/features/presentation/types';

interface PresentationMessageProps {
  item: FilteredMessage;
  fontSize: FontSize;
}

const FONT_CLASS: Record<FontSize, string> = {
  normal: 'text-base',
  large: 'text-lg',
  xlarge: 'text-xl',
};

const PresentationMessage: React.FC<PresentationMessageProps> = ({ item, fontSize }) => {
  const { message, collapsed, summary } = item;
  const fontClass = FONT_CLASS[fontSize];

  // Collapsed tool call → show summary card
  if (collapsed && message.isToolUse) {
    return <ToolSummaryCard message={message} summary={summary} fontSize={fontClass} />;
  }

  // User message
  if (message.type === 'user') {
    return (
      <div className="flex justify-end my-4">
        <div
          className={`max-w-[80%] px-5 py-3 rounded-2xl bg-blue-600 text-white shadow-sm ${fontClass}`}
        >
          <Markdown className="prose-invert">{message.content}</Markdown>
        </div>
      </div>
    );
  }

  // Assistant message
  if (message.type === 'assistant' && !message.isToolUse) {
    return (
      <div className="my-4">
        <div className={`${fontClass} text-gray-100`}>
          <Markdown className="prose prose-invert prose-lg max-w-none">{message.content}</Markdown>
        </div>
      </div>
    );
  }

  // Non-collapsed tool use (in 'all' filter mode)
  if (message.isToolUse) {
    return (
      <div className="my-2">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-mono text-gray-500">{message.toolName}</span>
        </div>
        {message.toolInput && (
          <pre className="text-sm font-mono p-3 rounded-lg bg-gray-800/50 text-gray-300 overflow-x-auto max-h-48 overflow-y-auto border border-gray-700">
            {typeof message.toolInput === 'string' && message.toolInput.length > 1000
              ? message.toolInput.slice(0, 1000) + '\n...'
              : message.toolInput}
          </pre>
        )}
      </div>
    );
  }

  // Fallback: render content if present
  if (message.content) {
    return (
      <div className={`my-2 ${fontClass} text-gray-300`}>
        <Markdown>{message.content}</Markdown>
      </div>
    );
  }

  return null;
};

export default PresentationMessage;
```

**Step 2: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 3: Commit**

```bash
git add src/features/presentation/PresentationMessage.tsx
git commit -m "feat(presentation): add PresentationMessage renderer"
```

---

### Task 5: Create PresentationToolbar Component

**Files:**

- Create: `src/features/presentation/PresentationToolbar.tsx`

**Step 1: Create the component**

```tsx
// src/features/presentation/PresentationToolbar.tsx
import React from 'react';

import type { FilterLevel, FontSize } from '@/features/presentation/types';

interface PresentationToolbarProps {
  visible: boolean;
  filterLevel: FilterLevel;
  fontSize: FontSize;
  onExit: () => void;
  onFilterChange: (level: FilterLevel) => void;
  onFontSizeChange: (size: FontSize) => void;
}

const FILTER_LABELS: Record<FilterLevel, string> = {
  all: 'All',
  smart: 'Smart',
  conversation: 'Chat',
};

const FONT_LABELS: Record<FontSize, string> = {
  normal: 'A',
  large: 'A+',
  xlarge: 'A++',
};

const PresentationToolbar: React.FC<PresentationToolbarProps> = ({
  visible,
  filterLevel,
  fontSize,
  onExit,
  onFilterChange,
  onFontSizeChange,
}) => {
  const filterLevels: FilterLevel[] = ['all', 'smart', 'conversation'];
  const fontSizes: FontSize[] = ['normal', 'large', 'xlarge'];

  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[10000] transition-all duration-300 ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
    >
      <div className="flex items-center gap-4 px-5 py-2.5 rounded-full bg-gray-800/90 backdrop-blur-sm border border-gray-700 shadow-2xl">
        {/* Exit button */}
        <button
          onClick={onExit}
          className="flex items-center gap-1.5 text-gray-400 hover:text-white transition-colors text-sm"
          title="Exit (ESC)"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
          <span>Exit</span>
        </button>

        <div className="w-px h-5 bg-gray-600" />

        {/* Font size */}
        <div className="flex items-center gap-1">
          {fontSizes.map((size) => (
            <button
              key={size}
              onClick={() => onFontSizeChange(size)}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                fontSize === size
                  ? 'bg-blue-500/30 text-blue-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {FONT_LABELS[size]}
            </button>
          ))}
        </div>

        <div className="w-px h-5 bg-gray-600" />

        {/* Filter level */}
        <div className="flex items-center gap-1">
          {filterLevels.map((level) => (
            <button
              key={level}
              onClick={() => onFilterChange(level)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                filterLevel === level
                  ? 'bg-blue-500/30 text-blue-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {FILTER_LABELS[level]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default PresentationToolbar;
```

**Step 2: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 3: Commit**

```bash
git add src/features/presentation/PresentationToolbar.tsx
git commit -m "feat(presentation): add PresentationToolbar with filter and font controls"
```

---

### Task 6: Create PresentationOverlay (Main Container)

**Files:**

- Create: `src/features/presentation/PresentationOverlay.tsx`

**Step 1: Create the component**

```tsx
// src/features/presentation/PresentationOverlay.tsx
import React, { useEffect, useState } from 'react';

import { filterMessages } from '@/features/presentation/contentFilter';
import PresentationMessage from '@/features/presentation/PresentationMessage';
import PresentationToolbar from '@/features/presentation/PresentationToolbar';
import type { FilterLevel, FontSize } from '@/features/presentation/types';
import type { AppChatMessage } from '@/types/ui-message';

interface PresentationOverlayProps {
  messages: AppChatMessage[];
  filterLevel: FilterLevel;
  fontSize: FontSize;
  toolbarVisible: boolean;
  onExit: () => void;
  onFilterChange: (level: FilterLevel) => void;
  onFontSizeChange: (size: FontSize) => void;
}

const PresentationOverlay: React.FC<PresentationOverlayProps> = ({
  messages,
  filterLevel,
  fontSize,
  toolbarVisible,
  onExit,
  onFilterChange,
  onFontSizeChange,
}) => {
  const [animateIn, setAnimateIn] = useState(false);

  useEffect(() => {
    // Trigger enter animation on next frame
    requestAnimationFrame(() => setAnimateIn(true));
  }, []);

  const filtered = filterMessages(messages, filterLevel);

  return (
    <div
      className={`fixed inset-0 z-[9999] bg-gray-950 transition-opacity duration-300 ${
        animateIn ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Scrollable message area */}
      <div className="h-full overflow-y-auto">
        <div
          className={`max-w-4xl mx-auto px-6 py-12 transition-transform duration-300 ${
            animateIn ? 'scale-100' : 'scale-95'
          }`}
        >
          {filtered.length === 0 ? (
            <div className="text-center text-gray-500 mt-20 text-lg">
              No messages to display with current filter.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <PresentationMessage key={item.message.id || idx} item={item} fontSize={fontSize} />
            ))
          )}

          {/* Bottom padding for toolbar */}
          <div className="h-24" />
        </div>
      </div>

      {/* Toolbar */}
      <PresentationToolbar
        visible={toolbarVisible}
        filterLevel={filterLevel}
        fontSize={fontSize}
        onExit={onExit}
        onFilterChange={onFilterChange}
        onFontSizeChange={onFontSizeChange}
      />
    </div>
  );
};

export default PresentationOverlay;
```

**Step 2: Verify**

Run: `npx tsc --noEmit --pretty 2>&1 | grep -E "presentation/" | head -20`

**Step 3: Commit**

```bash
git add src/features/presentation/PresentationOverlay.tsx
git commit -m "feat(presentation): add PresentationOverlay main container"
```

---

### Task 7: Create Feature Index & Integrate into ChatInterface

**Files:**

- Create: `src/features/presentation/index.ts`
- Modify: `src/features/chat/components/ChatInterface.tsx`

**Step 1: Create feature index**

```typescript
// src/features/presentation/index.ts
export { default as PresentationOverlay } from '@/features/presentation/PresentationOverlay';
export { usePresentationMode } from '@/features/presentation/usePresentationMode';
```

**Step 2: Add presentation mode to ChatInterface**

In `ChatInterface.tsx`, make these changes:

1. **Add import** (near top of file, with other imports):

```typescript
import { PresentationOverlay, usePresentationMode } from '@/features/presentation';
```

2. **Add hook call** (near other state declarations, around line ~290):

```typescript
const presentation = usePresentationMode();
```

3. **Add FAB button** (after the Split View button, around line ~1724, before the Debug button):

Insert a new button following the existing pattern:

```tsx
{
  /* Presentation Mode */
}
<button
  onClick={presentation.enter}
  className="flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
  title="Enter presentation mode"
>
  <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">Present</span>
  <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z"
    />
  </svg>
</button>;
```

4. **Render overlay** (just before the closing `</>` of the component's return, at the very end of the JSX):

```tsx
{
  presentation.isActive && (
    <PresentationOverlay
      messages={processedMessages}
      filterLevel={presentation.filterLevel}
      fontSize={presentation.fontSize}
      toolbarVisible={presentation.toolbarVisible}
      onExit={presentation.exit}
      onFilterChange={presentation.setFilterLevel}
      onFontSizeChange={presentation.setFontSize}
    />
  );
}
```

Note: `processedMessages` is the existing array of `AppChatMessage` objects from the message processing pipeline. Check the actual variable name in ChatInterface — it may be called `linearMessages`, `allMessages`, or similar. Use the variable that contains the final flat list of messages passed to the Virtuoso scroller.

**Step 3: Verify build**

Run: `npm run check`

Expected: All checks pass (typecheck + lint + format).

**Step 4: Commit**

```bash
git add src/features/presentation/index.ts src/features/chat/components/ChatInterface.tsx
git commit -m "feat(presentation): integrate presentation mode into ChatInterface"
```

---

### Task 8: Visual Polish & Manual Testing

**Files:**

- Possibly adjust: `src/features/presentation/PresentationMessage.tsx`
- Possibly adjust: `src/features/presentation/PresentationOverlay.tsx`

**Step 1: Start dev server and test**

```bash
npm run dev
```

**Step 2: Manual testing checklist**

Open the app in browser, navigate to a session with messages, then:

1. Click the "Present" FAB button → overlay should appear with fade-in animation
2. Verify messages display correctly (user messages right-aligned, AI left-aligned)
3. Verify tool calls show as collapsed summary cards in "Smart" filter mode
4. Click a collapsed tool card → should expand to show details
5. Switch filter mode: All → Smart → Chat → All (via toolbar or `F` key)
6. Change font size via toolbar buttons or `+`/`-` keys
7. Verify toolbar auto-hides after 3 seconds, reappears on mouse move
8. Press `ESC` → overlay should close
9. Verify the normal UI is intact after exiting

**Step 3: Fix any visual issues found during testing**

Adjust styles, spacing, colors as needed based on actual rendering.

**Step 4: Run full check**

```bash
npm run check
```

**Step 5: Commit any polish fixes**

```bash
git add -A
git commit -m "fix(presentation): visual polish after manual testing"
```

---

## Summary

| Task | Component                                 | Estimated Effort |
| ---- | ----------------------------------------- | ---------------- |
| 1    | Content filter + types                    | Small            |
| 2    | usePresentationMode hook                  | Small            |
| 3    | ToolSummaryCard                           | Small            |
| 4    | PresentationMessage                       | Medium           |
| 5    | PresentationToolbar                       | Small            |
| 6    | PresentationOverlay                       | Medium           |
| 7    | Feature index + ChatInterface integration | Medium           |
| 8    | Visual polish + testing                   | Medium           |

**Total new files:** 8
**Modified files:** 1 (ChatInterface.tsx — 4 small additions)
