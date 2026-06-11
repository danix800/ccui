---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-24-markdown-preview-design.md
---

# Markdown Preview in File Editor

## Summary

Add a toggle button to the CodeEditor header that switches between source editing (CodeMirror) and rendered markdown preview for `.md` / `.markdown` / `.mdx` files. Reuses the existing `Markdown` component from chat features.

## Decisions

- **Interaction**: Toggle mode (not split-pane), similar to GitHub's edit/preview tabs
- **Default view**: Edit mode (CodeMirror), user clicks to switch to preview
- **Button visibility**: Only shown for markdown files

## Architecture

```
CodeEditor
├── state: previewMode (boolean, default false)
├── isMarkdownFile = /\.(md|markdown|mdx)$/i.test(file.name)
│
├── CodeEditorHeader
│   └── props: isMarkdownFile, previewMode, onTogglePreview
│   └── Eye/Code toggle button (only when isMarkdownFile)
│
├── previewMode && isMarkdownFile ?
│   └── Scrollable container with Markdown component
│   :   CodeMirror (unchanged)
│
└── CodeEditorFooter (unchanged)
```

## Files to Modify

| File                                             | Change                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `src/components/CodeEditor.tsx`                  | Add `previewMode` state, conditional render Markdown vs CodeMirror |
| `src/components/CodeEditor/CodeEditorHeader.tsx` | Add preview toggle button for markdown files                       |

## Details

- Preview container: `overflow-y-auto p-6 prose dark:prose-invert` with full height
- Save button hidden in preview mode (read-only view)
- Content state preserved when toggling between modes
- No new dependencies needed (`react-markdown`, `remark-gfm`, `rehype-katex` already installed)
- Uses `Eye` / `Code` icons from lucide-react for toggle
