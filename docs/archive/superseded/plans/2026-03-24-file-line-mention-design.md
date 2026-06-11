---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-24-file-line-mention-design.md
---

# File Line Mention Design

## Summary

Extend the existing `@file` mention system to support `@file:line` and `@file:startLine-endLine` references, enabling fine-grained code location referencing in chat messages. Users can type line numbers manually after selecting a file, or click line numbers in the CodeEditor gutter to auto-insert references.

## Current Architecture

- **Backend**: `GET /api/projects/:projectName/files` returns nested file tree, flattened by ChatInput before filtering
- **Frontend**: `useFileMentions` hook handles `@` detection, filtering, highlighting
- **Mention format**: `@/absolute/path/to/file.ts` embedded in message text, sent as-is to Claude CLI
- **Claude CLI**: Natively understands `@file:line` syntax

## Design

### Part 1: Highlight Regex Support for Line Suffixes

**File**: `src/hooks/useFileMentions.ts`

Current `fileMentionRegex` matches exact paths from `fileMentions[]`. When user appends `:42` or `:10-20`, the highlight breaks.

**Changes**:

1. `fileMentionRegex`: Append optional `(:\d+(-\d+)?)?` after each escaped path
2. `renderInputWithMentions` in `TextareaWithHighlight.tsx`: Match check needs to use regex test instead of `Set.has()` since mentions now have optional suffixes
3. `activeFileMentions`: Detection logic must handle paths with `:line` suffix in input text

### Part 2: CodeEditor Gutter Click to Insert Reference

**Event protocol** (CustomEvent on `window`):

```typescript
interface FileLineMentionDetail {
  path: string; // absolute file path
  line: number; // clicked line number
  endLine?: number; // end line for range selections
}

// Single line click
window.dispatchEvent(
  new CustomEvent('file-line-mention', {
    detail: { path: '/path/to/file.ts', line: 42 },
  })
);

// Range selection
window.dispatchEvent(
  new CustomEvent('file-line-mention', {
    detail: { path: '/path/to/file.ts', line: 10, endLine: 20 },
  })
);
```

**CodeEditor changes** (`src/components/CodeEditor.tsx`):

- Add a CodeMirror gutter click extension via `EditorView.domEventHandlers` or `gutter` API
- On line number click: dispatch `file-line-mention` event with `file.path` and line number
- File path available from existing `file.path` prop

**ChatInput changes** (`src/features/chat/components/ChatInput/index.tsx`):

- Add `useEffect` to listen for `file-line-mention` on `window`
- On event: insert `@path:line` (or `@path:startLine-endLine`) at current cursor position
- Add the path to `fileMentions` for highlighting

## Files Changed

| File                                                               | Change                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------- |
| `src/hooks/useFileMentions.ts`                                     | Regex supports `:line` suffix; `activeFileMentions` detection |
| `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx` | Highlight matching uses regex instead of `Set.has()`          |
| `src/components/CodeEditor.tsx`                                    | Gutter click handler dispatches `file-line-mention` event     |
| `src/features/chat/components/ChatInput/index.tsx`                 | Listens for `file-line-mention` event, inserts reference      |

## What Does NOT Change

- Backend API (no new endpoints)
- File dropdown UI (no line number picker in dropdown)
- Message submission format (still plain text with embedded mentions)
- Claude CLI compatibility (already understands `@file:line`)
