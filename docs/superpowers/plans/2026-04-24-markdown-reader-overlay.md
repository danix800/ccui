# Markdown Reader Overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a fullscreen Markdown reader overlay triggered from Agent Tool Result areas, providing immersive reading with TOC navigation, font size control, and copy functionality.

**Architecture:** A React context (`MarkdownReaderContext`) manages open/close state globally. Any component can call `openReader(content, title)` to launch the fullscreen overlay. The overlay renders via `createPortal` to `document.body` at `z-[9999]`, reusing the existing `<Markdown>` component for rendering. First trigger point is the Agent Tool Result section in `MessageComponent.tsx`.

**Tech Stack:** React 18, TypeScript, TailwindCSS, createPortal, existing Markdown.tsx + extractHeadings utility.

**Spec:** `docs/superpowers/specs/2026-04-24-markdown-reader-overlay-design.md`

---

## File Structure

| File | Responsibility |
|------|---------------|
| **Create:** `src/contexts/MarkdownReaderContext.tsx` | Context + Provider + `useMarkdownReader` hook |
| **Create:** `src/features/shared/components/MarkdownReaderOverlay.tsx` | Fullscreen overlay (portal, keyboard, animation) |
| **Create:** `src/features/shared/components/ReaderToolbar.tsx` | Top toolbar (title, font size, TOC toggle, copy, close) |
| **Create:** `src/features/shared/components/ReaderTocPanel.tsx` | Left TOC sidebar with scroll-tracking highlight |
| **Modify:** `src/App.tsx` | Wrap with `MarkdownReaderProvider` |
| **Modify:** `src/features/chat/components/MessageComponent.tsx` | Add fullscreen button to Agent Tool Result `<details>` |

---

### Task 1: Context + Hook — `MarkdownReaderContext.tsx`

**Files:**
- Create: `src/contexts/MarkdownReaderContext.tsx`

- [ ] **Step 1: Create the context file**

```typescript
// src/contexts/MarkdownReaderContext.tsx
import React, { createContext, useCallback, useContext, useState } from 'react';

import type { ReactNode } from 'react';

interface MarkdownReaderState {
  isOpen: boolean;
  content: string;
  title: string;
}

interface MarkdownReaderContextValue {
  state: MarkdownReaderState;
  openReader: (content: string, title?: string) => void;
  closeReader: () => void;
}

const INITIAL_STATE: MarkdownReaderState = {
  isOpen: false,
  content: '',
  title: '',
};

const MarkdownReaderContext = createContext<MarkdownReaderContextValue | null>(null);

export function MarkdownReaderProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MarkdownReaderState>(INITIAL_STATE);

  const openReader = useCallback((content: string, title?: string) => {
    setState({ isOpen: true, content, title: title ?? '' });
  }, []);

  const closeReader = useCallback(() => {
    setState(INITIAL_STATE);
  }, []);

  return (
    <MarkdownReaderContext.Provider value={{ state, openReader, closeReader }}>
      {children}
    </MarkdownReaderContext.Provider>
  );
}

export function useMarkdownReader(): MarkdownReaderContextValue {
  const ctx = useContext(MarkdownReaderContext);
  if (!ctx) {
    throw new Error('useMarkdownReader must be used within MarkdownReaderProvider');
  }
  return ctx;
}
```

- [ ] **Step 2: Verify file compiles**

Run: `npx tsc --noEmit src/contexts/MarkdownReaderContext.tsx 2>&1 | head -20`

If `tsc` can't handle single-file check, run full: `npm run check`

---

### Task 2: Wire Provider into App.tsx

**Files:**
- Modify: `src/App.tsx:29,51`

- [ ] **Step 1: Add the import**

At line 29 (after existing context imports), add:

```typescript
import { MarkdownReaderProvider } from '@/contexts/MarkdownReaderContext';
```

- [ ] **Step 2: Wrap inside TTSProvider**

Replace the existing structure at lines 51-68:

```typescript
// BEFORE (line 51):
                <TTSProvider>
                  <ProtectedRoute>
                    <Router ...>
                      ...
                    </Router>
                  </ProtectedRoute>
                </TTSProvider>

// AFTER:
                <TTSProvider>
                  <MarkdownReaderProvider>
                    <ProtectedRoute>
                      <Router ...>
                        ...
                      </Router>
                    </ProtectedRoute>
                  </MarkdownReaderProvider>
                </TTSProvider>
```

The actual edit: wrap `<ProtectedRoute>...</ProtectedRoute>` with `<MarkdownReaderProvider>...</MarkdownReaderProvider>` inside TTSProvider.

- [ ] **Step 3: Commit**

```bash
git add src/contexts/MarkdownReaderContext.tsx src/App.tsx
git commit -m "feat(reader): add MarkdownReaderContext and wire into App"
```

---

### Task 3: ReaderToolbar Component

**Files:**
- Create: `src/features/shared/components/ReaderToolbar.tsx`

- [ ] **Step 1: Create the toolbar component**

```typescript
// src/features/shared/components/ReaderToolbar.tsx
import React from 'react';

export type ReaderFontSize = 'sm' | 'base' | 'lg';

interface ReaderToolbarProps {
  title: string;
  charCount: number;
  fontSize: ReaderFontSize;
  tocVisible: boolean;
  hasToc: boolean;
  onFontSizeChange: (size: ReaderFontSize) => void;
  onTocToggle: () => void;
  onCopy: () => void;
  copyDone: boolean;
  onClose: () => void;
}

const FONT_SIZES: ReaderFontSize[] = ['sm', 'base', 'lg'];

const ReaderToolbar: React.FC<ReaderToolbarProps> = ({
  title,
  charCount,
  fontSize,
  tocVisible,
  hasToc,
  onFontSizeChange,
  onTocToggle,
  onCopy,
  copyDone,
  onClose,
}) => {
  const fontIdx = FONT_SIZES.indexOf(fontSize);

  const decrease = () => {
    if (fontIdx > 0) onFontSizeChange(FONT_SIZES[fontIdx - 1]);
  };
  const increase = () => {
    if (fontIdx < FONT_SIZES.length - 1) onFontSizeChange(FONT_SIZES[fontIdx + 1]);
  };

  return (
    <div className="flex items-center justify-between px-6 py-3 border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-950/80 backdrop-blur-sm">
      {/* Left: title + char count */}
      <div className="flex items-center gap-3 min-w-0">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200 truncate">
          {title || 'Reader'}
        </h2>
        {charCount > 0 && (
          <span className="flex-shrink-0 text-xs text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full">
            {charCount.toLocaleString()} chars
          </span>
        )}
      </div>

      {/* Right: action buttons */}
      <div className="flex items-center gap-1">
        {/* TOC toggle */}
        {hasToc && (
          <button
            type="button"
            onClick={onTocToggle}
            className={`p-2 rounded-md transition-colors ${
              tocVisible
                ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50'
                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            title="Toggle TOC (T)"
          >
            {/* List icon */}
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
          </button>
        )}

        {/* Font decrease */}
        <button
          type="button"
          onClick={decrease}
          disabled={fontIdx === 0}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-30"
          title="Decrease font size (-)"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        {/* Font increase */}
        <button
          type="button"
          onClick={increase}
          disabled={fontIdx === FONT_SIZES.length - 1}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-30"
          title="Increase font size (+)"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        {/* Copy */}
        <button
          type="button"
          onClick={onCopy}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          title="Copy Markdown"
        >
          {copyDone ? (
            <svg className="w-4 h-4 text-green-500" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
          ) : (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
            </svg>
          )}
        </button>

        {/* Divider */}
        <div className="w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1" />

        {/* Close */}
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          title="Close (Esc)"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
};

export default React.memo(ReaderToolbar);
```

- [ ] **Step 2: Commit**

```bash
git add src/features/shared/components/ReaderToolbar.tsx
git commit -m "feat(reader): add ReaderToolbar component"
```

---

### Task 4: ReaderTocPanel Component

**Files:**
- Create: `src/features/shared/components/ReaderTocPanel.tsx`

- [ ] **Step 1: Create the TOC panel component**

Uses `extractHeadings()` from `src/utils/extractHeadings.ts` which returns `HeadingItem[]` with `{ level: number, text: string, id: string }`.

```typescript
// src/features/shared/components/ReaderTocPanel.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { HeadingItem } from '@/utils/extractHeadings';

interface ReaderTocPanelProps {
  headings: HeadingItem[];
  contentRef: React.RefObject<HTMLDivElement | null>;
  visible: boolean;
}

const ReaderTocPanel: React.FC<ReaderTocPanelProps> = ({ headings, contentRef, visible }) => {
  const [activeId, setActiveId] = useState<string>('');
  const rafRef = useRef(0);

  // Scroll-tracking: highlight the heading currently visible at the top
  const handleScroll = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const container = contentRef.current;
      if (!container) return;

      const scrollTop = container.scrollTop;
      let currentId = '';

      for (const h of headings) {
        const el = container.querySelector(`[data-heading-id="${h.id}"]`);
        if (el) {
          const rect = el.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          // Consider a heading "active" if its top is within the top 40% of the container
          if (rect.top - containerRect.top <= containerRect.height * 0.4) {
            currentId = h.id;
          }
        }
      }

      setActiveId(currentId);
    });
  }, [headings, contentRef]);

  useEffect(() => {
    const container = contentRef.current;
    if (!container || !visible) return;

    container.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll(); // Initial check

    return () => {
      container.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(rafRef.current);
    };
  }, [contentRef, visible, handleScroll]);

  const scrollToHeading = (id: string) => {
    const container = contentRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-heading-id="${id}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (!visible) return null;

  return (
    <nav className="w-60 flex-shrink-0 border-r border-gray-200 dark:border-gray-800 overflow-y-auto py-4 px-3">
      <h3 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3 px-2">
        Contents
      </h3>
      <ul className="space-y-0.5">
        {headings.map((h) => (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => scrollToHeading(h.id)}
              className={`w-full text-left text-xs py-1.5 px-2 rounded-md truncate transition-colors ${
                activeId === h.id
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 font-medium'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
              title={h.text}
            >
              {h.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export default React.memo(ReaderTocPanel);
```

- [ ] **Step 2: Commit**

```bash
git add src/features/shared/components/ReaderTocPanel.tsx
git commit -m "feat(reader): add ReaderTocPanel with scroll-tracking highlight"
```

---

### Task 5: MarkdownReaderOverlay Component

**Files:**
- Create: `src/features/shared/components/MarkdownReaderOverlay.tsx`

- [ ] **Step 1: Create the main overlay component**

This is the core component. It uses `createPortal` to render at `document.body`, manages font size / TOC / copy state, and wires up keyboard shortcuts.

```typescript
// src/features/shared/components/MarkdownReaderOverlay.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import Markdown from '@/features/chat/components/Markdown';
import ReaderTocPanel from '@/features/shared/components/ReaderTocPanel';
import ReaderToolbar, { type ReaderFontSize } from '@/features/shared/components/ReaderToolbar';
import { extractHeadings } from '@/utils/extractHeadings';

interface MarkdownReaderOverlayProps {
  content: string;
  title?: string;
  onClose: () => void;
}

const FONT_CLASS: Record<ReaderFontSize, string> = {
  sm: 'prose-sm',
  base: 'prose-base',
  lg: 'prose-lg',
};

const MarkdownReaderOverlay: React.FC<MarkdownReaderOverlayProps> = ({
  content,
  title = '',
  onClose,
}) => {
  const [animateIn, setAnimateIn] = useState(false);
  const [fontSize, setFontSize] = useState<ReaderFontSize>('base');
  const [tocVisible, setTocVisible] = useState(true);
  const [copyDone, setCopyDone] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const headings = React.useMemo(() => extractHeadings(content), [content]);
  const hasToc = headings.length >= 2;

  // If no TOC available, hide it
  useEffect(() => {
    if (!hasToc) setTocVisible(false);
  }, [hasToc]);

  // Entry animation
  useEffect(() => {
    requestAnimationFrame(() => setAnimateIn(true));
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't capture if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch (e.key) {
        case 'Escape':
          onClose();
          break;
        case '+':
        case '=':
          setFontSize((prev) => {
            const sizes: ReaderFontSize[] = ['sm', 'base', 'lg'];
            const idx = sizes.indexOf(prev);
            return idx < sizes.length - 1 ? sizes[idx + 1] : prev;
          });
          break;
        case '-':
          setFontSize((prev) => {
            const sizes: ReaderFontSize[] = ['sm', 'base', 'lg'];
            const idx = sizes.indexOf(prev);
            return idx > 0 ? sizes[idx - 1] : prev;
          });
          break;
        case 't':
        case 'T':
          if (hasToc) setTocVisible((v) => !v);
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, hasToc]);

  // Copy handler
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(content).then(() => {
      setCopyDone(true);
      setTimeout(() => setCopyDone(false), 1500);
    }).catch(() => {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = content;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* empty */ }
      document.body.removeChild(ta);
      setCopyDone(true);
      setTimeout(() => setCopyDone(false), 1500);
    });
  }, [content]);

  const overlay = (
    <div
      className={`fixed inset-0 z-[9999] bg-white dark:bg-gray-950 flex flex-col transition-opacity duration-200 ${
        animateIn ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Toolbar */}
      <ReaderToolbar
        title={title}
        charCount={content.length}
        fontSize={fontSize}
        tocVisible={tocVisible}
        hasToc={hasToc}
        onFontSizeChange={setFontSize}
        onTocToggle={() => setTocVisible((v) => !v)}
        onCopy={handleCopy}
        copyDone={copyDone}
        onClose={onClose}
      />

      {/* Body: TOC sidebar + content */}
      <div className="flex flex-1 min-h-0">
        <ReaderTocPanel headings={headings} contentRef={contentRef} visible={tocVisible} />

        <div
          ref={contentRef}
          className={`flex-1 overflow-y-auto transition-transform duration-200 ${
            animateIn ? 'scale-100' : 'scale-[0.98]'
          }`}
        >
          <div className={`max-w-4xl mx-auto px-8 py-6 prose dark:prose-invert ${FONT_CLASS[fontSize]} max-w-none`}>
            <Markdown>{content}</Markdown>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
};

export default React.memo(MarkdownReaderOverlay);
```

- [ ] **Step 2: Commit**

```bash
git add src/features/shared/components/MarkdownReaderOverlay.tsx
git commit -m "feat(reader): add MarkdownReaderOverlay with portal, keyboard, TOC, font size"
```

---

### Task 6: Render the Overlay from Context

**Files:**
- Modify: `src/contexts/MarkdownReaderContext.tsx`

The `MarkdownReaderProvider` should render the overlay when state is open. This keeps it at the top of the tree.

- [ ] **Step 1: Import and render the overlay inside the provider**

Update `src/contexts/MarkdownReaderContext.tsx` — add import and render in the provider:

```typescript
// Add to imports:
import MarkdownReaderOverlay from '@/features/shared/components/MarkdownReaderOverlay';

// Update the provider's return:
export function MarkdownReaderProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MarkdownReaderState>(INITIAL_STATE);

  const openReader = useCallback((content: string, title?: string) => {
    setState({ isOpen: true, content, title: title ?? '' });
  }, []);

  const closeReader = useCallback(() => {
    setState(INITIAL_STATE);
  }, []);

  return (
    <MarkdownReaderContext.Provider value={{ state, openReader, closeReader }}>
      {children}
      {state.isOpen && (
        <MarkdownReaderOverlay
          content={state.content}
          title={state.title}
          onClose={closeReader}
        />
      )}
    </MarkdownReaderContext.Provider>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/contexts/MarkdownReaderContext.tsx
git commit -m "feat(reader): render MarkdownReaderOverlay from context provider"
```

---

### Task 7: Add Trigger Button to Agent Tool Result

**Files:**
- Modify: `src/features/chat/components/MessageComponent.tsx:1151-1188`

This is the Agent Tool Result `<details>` section where the "Tool Result (N chars)" label is shown. We add a fullscreen button next to the existing copy buttons.

- [ ] **Step 1: Add import for the context hook**

At the top of `MessageComponent.tsx`, add:

```typescript
import { useMarkdownReader } from '@/contexts/MarkdownReaderContext';
```

- [ ] **Step 2: Access the hook inside the component**

Inside the `MessageComponent` function body (near the other hooks), add:

```typescript
const { openReader } = useMarkdownReader();
```

- [ ] **Step 3: Add fullscreen button to the Tool Result summary line**

The target is around line 1153-1167, the `<summary>` of the Agent Tool Result `<details>`. Modify the `<summary>` to include a fullscreen button:

Replace the `<summary>` (lines 1153-1167):

```tsx
<summary className="cursor-pointer text-sm text-green-700 dark:text-green-400 py-1 select-none flex items-center gap-1.5">
  <svg
    className="w-4 h-4 transition-transform details-chevron flex-shrink-0"
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M19 9l-7 7-7-7"
    />
  </svg>
  Tool Result ({resultContent.length} chars)
</summary>
```

With:

```tsx
<summary className="cursor-pointer text-sm text-green-700 dark:text-green-400 py-1 select-none flex items-center gap-1.5">
  <svg
    className="w-4 h-4 transition-transform details-chevron flex-shrink-0"
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M19 9l-7 7-7-7"
    />
  </svg>
  <span className="flex-1">Tool Result ({resultContent.length} chars)</span>
  {/* Fullscreen reader button */}
  <button
    type="button"
    onClick={(e) => {
      e.preventDefault();
      e.stopPropagation();
      openReader(resultContent, 'Tool Result');
    }}
    className="ml-auto p-1 rounded hover:bg-gray-200/60 dark:hover:bg-gray-700/60 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
    title="Open in reader"
  >
    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  </button>
</summary>
```

Key details:
- `e.preventDefault()` + `e.stopPropagation()` prevents the `<details>` from toggling when clicking the button
- The SVG is the `Maximize2` icon pattern (diagonal arrows pointing outward)
- Button is placed at `ml-auto` to push it to the right of the summary line

- [ ] **Step 4: Run type check and lint**

Run: `npm run check`

Expected: All checks pass.

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/MessageComponent.tsx
git commit -m "feat(reader): add fullscreen button to Agent Tool Result summary"
```

---

### Task 8: Heading ID Anchors for TOC Scroll

**Files:**
- Modify: `src/features/shared/components/MarkdownReaderOverlay.tsx`

The TOC needs `data-heading-id` attributes on rendered headings to scroll to them. The existing `Markdown.tsx` uses `CodeBlock` for code but doesn't add heading IDs. We need to pass custom heading components when rendering inside the reader.

- [ ] **Step 1: Create a wrapper that injects heading IDs**

Instead of modifying the shared `Markdown.tsx`, create a small wrapper inside `MarkdownReaderOverlay.tsx` that adds `data-heading-id` to heading elements.

Add a new component above `MarkdownReaderOverlay`:

```typescript
import { slugify } from '@/utils/extractHeadings';

// Heading counter to generate matching IDs (same logic as extractHeadings)
function createHeadingRenderer() {
  const idCounts = new Map<string, number>();

  return function HeadingWithId({
    level,
    children,
  }: {
    level: number;
    children: React.ReactNode;
  }) {
    const text =
      typeof children === 'string'
        ? children
        : Array.isArray(children)
          ? children.map((c) => (typeof c === 'string' ? c : '')).join('')
          : '';

    let id = slugify(text);
    const count = idCounts.get(id) ?? 0;
    if (count > 0) id = `${id}-${count}`;
    idCounts.set(id.replace(/-\d+$/, ''), (idCounts.get(id.replace(/-\d+$/, '')) ?? 0) + 1);

    const Tag = `h${level}` as keyof JSX.IntrinsicElements;
    return <Tag data-heading-id={id}>{children}</Tag>;
  };
}
```

- [ ] **Step 2: Replace `<Markdown>` with inline ReactMarkdown + custom heading components**

In the content area, instead of using the `<Markdown>` wrapper, use `ReactMarkdown` directly with custom heading components that include `data-heading-id`. This avoids modifying the shared component.

Update the content rendering section:

```typescript
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import CodeBlock from '@/features/chat/components/CodeBlock';

// Inside the component:
const headingRenderer = React.useMemo(() => createHeadingRenderer(), [content]);

// In the render, replace <Markdown>{content}</Markdown> with:
<ReactMarkdown
  remarkPlugins={[remarkGfm, remarkMath]}
  rehypePlugins={[[rehypeKatex, { strict: false }]]}
  components={{
    code: CodeBlock as never,
    h1: ({ children }) => headingRenderer({ level: 1, children }),
    h2: ({ children }) => headingRenderer({ level: 2, children }),
    h3: ({ children }) => headingRenderer({ level: 3, children }),
    h4: ({ children }) => headingRenderer({ level: 4, children }),
    h5: ({ children }) => headingRenderer({ level: 5, children }),
    h6: ({ children }) => headingRenderer({ level: 6, children }),
  }}
>
  {content}
</ReactMarkdown>
```

This way the heading IDs match what `extractHeadings()` produces (same `slugify` + counter logic), and the TOC can find elements via `[data-heading-id="..."]`.

- [ ] **Step 3: Run checks**

Run: `npm run check`

- [ ] **Step 4: Commit**

```bash
git add src/features/shared/components/MarkdownReaderOverlay.tsx
git commit -m "feat(reader): add data-heading-id attributes for TOC scroll navigation"
```

---

### Task 9: Manual QA + Polish

**Files:** None new — this is a testing and polish task.

- [ ] **Step 1: Start the dev server if not running**

Run: `npm run dev:status`

If not running: the dev server should already be running (per project rules, never stop it).

- [ ] **Step 2: Test the feature**

Open the CCUI in a browser. Navigate to a session that has Agent tool results (or create one). Steps:

1. Find a message with an Agent tool result (the expandable "Tool Result (N chars)" section)
2. Verify the fullscreen button (expand icon) appears on the summary line
3. Click it — verify the fullscreen overlay opens with the markdown content
4. Verify TOC panel appears on the left (if content has 2+ headings)
5. Click a TOC heading — verify smooth scroll to that section
6. Press `+` / `-` — verify font size changes (sm → base → lg)
7. Press `T` — verify TOC toggles
8. Click Copy button — verify markdown source is copied to clipboard
9. Press `Esc` — verify overlay closes
10. Verify that clicking the button does NOT toggle the `<details>` open/closed

- [ ] **Step 3: Fix any visual or functional issues found during QA**

Common things to check:
- Dark mode rendering
- Code blocks within the markdown render with syntax highlighting
- Long content scrolls properly
- Overlay animation is smooth
- No z-index conflicts with other overlays

- [ ] **Step 4: Final commit if any polish changes were made**

```bash
git add -A
git commit -m "fix(reader): polish from QA"
```

- [ ] **Step 5: Run full quality checks**

Run: `npm run check`

Expected: All checks pass (typecheck + lint + format).
