---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-24-file-line-mention-plan.md
---

# File Line Mention Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enable `@file:line` and `@file:startLine-endLine` references in chat input, with both manual typing and CodeEditor gutter click support.

**Architecture:** Extend the existing `@` mention system in three layers: (1) update `useFileMentions` regex/matching to handle `:line` suffixes, (2) update `TextareaWithHighlight` to highlight mentions with line suffixes, (3) add CodeEditor gutter click handler that dispatches a `CustomEvent` consumed by ChatInput.

**Tech Stack:** React hooks, CodeMirror 6 extensions, CustomEvent API

---

### Task 1: Update `useFileMentions` to support line number suffixes

**Files:**

- Modify: `src/hooks/useFileMentions.ts:83-103`

**Step 1: Update `activeFileMentions` to detect paths with optional `:line` suffix**

Currently line 85 uses `input.includes(path)` which works. A mention like `@/path/file.ts:42` still contains the substring `/path/file.ts`, so `activeFileMentions` already works. No change needed here.

**Step 2: Update `fileMentionRegex` to match line suffixes**

Replace lines 94-98 in `src/hooks/useFileMentions.ts`:

```typescript
// Before:
const fileMentionRegex = useMemo<RegExp | null>(() => {
  if (sortedFileMentions.length === 0) return null;
  const pattern = sortedFileMentions.map(escapeRegExp).join('|');
  return new RegExp(`(${pattern})`, 'g');
}, [sortedFileMentions]);

// After:
const fileMentionRegex = useMemo<RegExp | null>(() => {
  if (sortedFileMentions.length === 0) return null;
  const pattern = sortedFileMentions.map((p) => escapeRegExp(p) + '(?::\\d+(?:-\\d+)?)?').join('|');
  return new RegExp(`(${pattern})`, 'g');
}, [sortedFileMentions]);
```

This makes each mention path optionally match a trailing `:42` or `:10-20`.

**Step 3: Run checks**

Run: `npm run check`
Expected: All checks pass

**Step 4: Commit**

```bash
git add src/hooks/useFileMentions.ts
git commit -m "feat(mentions): support :line suffix in file mention regex"
```

---

### Task 2: Update `TextareaWithHighlight` to highlight line-suffixed mentions

**Files:**

- Modify: `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx:25-45`

**Step 1: Change highlight matching from `Set.has()` to regex test**

The `renderInputWithMentions` function at line 34 uses `fileMentionSet?.has(part)` to decide whether to highlight. After Task 1, `fileMentionRegex` splits on patterns that include optional `:line` suffixes, so the split parts may contain `@/path/file.ts:42`. But `fileMentionSet` only contains `/path/file.ts` (without the `:42`). We need to check if the part _starts with_ any mention path.

Replace the `renderInputWithMentions` function in `TextareaWithHighlight.tsx`:

```typescript
function renderInputWithMentions(
  text: string,
  fileMentionRegex: RegExp | null | undefined,
  fileMentionSet: Set<string> | undefined
): React.ReactNode {
  if (!text) return '';
  if (!fileMentionRegex) return text;
  const parts = text.split(fileMentionRegex);
  return parts.map((part, index) => {
    // Check if this part is a mention (exact path or path:line)
    const isMention = fileMentionSet
      ? Array.from(fileMentionSet).some(
          (mentionPath) => part === mentionPath || part.startsWith(mentionPath + ':')
        )
      : false;
    return isMention ? (
      <span
        key={`mention-${index}`}
        className="bg-blue-200/70 -ml-0.5 dark:bg-blue-300/40 px-0.5 rounded-md box-decoration-clone text-transparent"
      >
        {part}
      </span>
    ) : (
      <span key={`text-${index}`}>{part}</span>
    );
  });
}
```

**Step 2: Run checks**

Run: `npm run check`
Expected: All checks pass

**Step 3: Commit**

```bash
git add src/features/chat/components/ChatInput/TextareaWithHighlight.tsx
git commit -m "feat(mentions): highlight file mentions with :line suffixes"
```

---

### Task 3: Add CodeEditor gutter click handler

**Files:**

- Modify: `src/components/CodeEditor.tsx:1-10,202-232`

**Step 1: Create the gutter click extension**

Add a CodeMirror extension that listens for clicks on the line number gutter and dispatches a `file-line-mention` CustomEvent.

At the top of `CodeEditor.tsx`, add imports:

```typescript
import { EditorView } from '@codemirror/view';
```

Inside the `CodeEditor` component, before the `return`, add a `useMemo` for the gutter extension:

```typescript
const gutterClickExtension = useMemo(() => {
  if (!file?.path) return [];
  return [
    EditorView.domEventHandlers({
      click(event: MouseEvent, view: EditorView) {
        const target = event.target as HTMLElement;
        // Check if click is on a line number gutter element
        if (!target.closest('.cm-lineNumbers')) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        const line = view.state.doc.lineAt(pos);
        window.dispatchEvent(
          new CustomEvent('file-line-mention', {
            detail: { path: file.path, line: line.number },
          })
        );
        return false;
      },
    }),
  ];
}, [file?.path]);
```

**Step 2: Add the extension to CodeMirror**

In the `<CodeMirror>` component's `extensions` array (line 206-213), add `...gutterClickExtension`:

```typescript
extensions={[
  ...getLanguageExtension(file?.name ?? ''),
  ...editorToolbarPanel,
  ...getMergeExtensions(),
  ...getWordWrapExtensions(wordWrap),
  ...gutterClickExtension,
]}
```

**Step 3: Run checks**

Run: `npm run check`
Expected: All checks pass

**Step 4: Commit**

```bash
git add src/components/CodeEditor.tsx
git commit -m "feat(editor): dispatch file-line-mention event on gutter click"
```

---

### Task 4: ChatInput listens for `file-line-mention` event

**Files:**

- Modify: `src/features/chat/components/ChatInput/index.tsx:447-463`

**Step 1: Add event listener for `file-line-mention`**

Add a new `useEffect` after the existing debounced input effect (around line 463), inside the `ChatInput` function:

```typescript
useEffect(() => {
  const handleFileLineMention = (e: Event) => {
    const { path, line, endLine } = (e as CustomEvent).detail as {
      path: string;
      line: number;
      endLine?: number;
    };
    const mention = endLine ? `${path}:${line}-${endLine}` : `${path}:${line}`;

    setInput((prev) => {
      const pos = textareaRef.current?.selectionStart ?? prev.length;
      const before = prev.slice(0, pos);
      const after = prev.slice(pos);
      const needsSpace = before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n');
      return (needsSpace ? before + ' ' : before) + mention + ' ' + after;
    });

    setFileMentions((prev) => (prev.includes(path) ? prev : [...prev, path]));

    // Focus the textarea
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  window.addEventListener('file-line-mention', handleFileLineMention);
  return () => window.removeEventListener('file-line-mention', handleFileLineMention);
}, [setInput, setFileMentions, textareaRef]);
```

**Step 2: Run checks**

Run: `npm run check`
Expected: All checks pass

**Step 3: Commit**

```bash
git add src/features/chat/components/ChatInput/index.tsx
git commit -m "feat(chat): insert @file:line reference from editor gutter click"
```

---

### Task 5: Final verification

**Step 1: Run full quality checks**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format)

**Step 2: Manual test plan**

1. Start dev server: `npm run dev`
2. Open a project session, type `@` and select a file → verify highlight works as before
3. Append `:42` after a selected file mention → verify highlight extends to include `:42`
4. Append `:10-20` → verify highlight extends to include `:10-20`
5. Open file browser, click on a file to open CodeEditor
6. Click a line number in the gutter → verify `@path:lineNumber` is inserted into chat input
7. Send a message with `@file:42` → verify Claude receives it correctly
