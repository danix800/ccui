---
kind: plan
status: done
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/plans/2026-04-08-presentation-mode-design.md
---

# Presentation Mode Design

**Date**: 2026-04-08
**Status**: Approved

## Overview

Add a presentation mode (演示模式) to the message display panel that provides a fullscreen, immersive viewing experience for AI conversations. Designed for demos, screen sharing, meetings, and content creation.

## Goals (MVP)

1. **Fullscreen immersive display** — hide sidebar, toolbar, and other UI chrome
2. **Smart content filtering** — intelligently collapse/hide tool calls to focus on key content
3. **Visual optimization** — larger fonts, higher contrast, clean layout for screen projection

## Architecture: Overlay Approach

Render a fullscreen `position: fixed` overlay on top of the existing UI. This approach:

- Has zero invasiveness to existing components
- Matches the existing EditorPanel fullscreen pattern
- Preserves original state on exit
- Provides maximum styling freedom

### Component Hierarchy

```
PresentationOverlay (fixed fullscreen container)
├── PresentationMessageList (filtered, scrollable message list)
│   └── PresentationMessage (per-message renderer)
│       ├── Markdown (reused from chat)
│       ├── CodeBlock (reused from chat)
│       └── ToolSummaryCard (new, compact tool display)
└── PresentationToolbar (bottom floating toolbar)
```

## Smart Content Filtering

Three visibility levels:

| Level              | Content                                                    | Default   |
| ------------------ | ---------------------------------------------------------- | --------- |
| **Always show**    | User messages, AI text replies, final summaries            | Visible   |
| **Smart collapse** | Tool calls — show tool name + one-line summary, expandable | Collapsed |
| **Hidden**         | Thinking blocks, TodoWrite, repetitive intermediate steps  | Hidden    |

### Filter Modes (toolbar toggle)

- **All content** — show everything as-is
- **Smart filter** (default) — apply the strategy above
- **Conversation only** — user questions + AI final replies only

### Tool Call Summaries (collapsed state)

| Tool  | Summary Example                            |
| ----- | ------------------------------------------ |
| Bash  | `$ npm run build` → success/failure        |
| Read  | `📄 src/components/App.tsx`                |
| Edit  | `✏️ src/utils/logger.ts (3 lines changed)` |
| Write | `📝 Created docs/plan.md`                  |
| Grep  | `🔍 "useState" → 12 files`                 |
| Agent | `🤖 Explore agent → completed`             |

## Visual Design

### Fullscreen Container

- `position: fixed; inset: 0; z-index: 9999`
- Dark background `bg-gray-950`
- Content area `max-w-4xl` centered

### Typography & Spacing

- Default font size `text-lg` (~18px)
- Three font size options: Normal / Large / Extra Large
- Increased message spacing with clear separators
- Code blocks scale proportionally

### Message Layout

- User messages: right-aligned, light card background
- AI replies: left-aligned, minimal background, wide display
- Tool calls (collapsed): gray mini-cards, subdued
- Higher contrast than normal mode

### Toolbar

```
┌─────────────────────────────────────────────────┐
│  [✕ Exit]    [A- A A+]    [All|Smart●|Chat]     │
└─────────────────────────────────────────────────┘
```

- Semi-transparent floating bar, bottom center
- Auto-hides after 3 seconds of mouse inactivity
- Reappears on mouse movement

### Keyboard Shortcuts

| Key       | Action                        |
| --------- | ----------------------------- |
| `ESC`     | Exit presentation mode        |
| `+` / `-` | Increase / decrease font size |
| `F`       | Cycle filter mode             |

### Enter Animation

- Background fade-in + content scale `0.95 → 1.0`, ~300ms

## Data Flow

```
ChatInterface messages[] → PresentationOverlay
  → ContentFilter(messages, filterLevel) → filtered messages[]
    → PresentationMessageList
      → PresentationMessage (reuses Markdown, CodeBlock)
```

Key decisions:

- Data source: pass `messages` from ChatInterface state directly, no JSONL reload
- Filter engine: pure frontend function, no mutation of original data
- Scrolling: standard `overflow-y: auto` (filtered list is small enough)
- Component reuse: Markdown and CodeBlock reused via className props; ToolInputCard/ToolResultCard NOT reused (new ToolSummaryCard instead)

## New Files

```
src/features/presentation/
├── PresentationOverlay.tsx      # Fullscreen container + state
├── PresentationMessageList.tsx  # Message list
├── PresentationMessage.tsx      # Per-message renderer
├── PresentationToolbar.tsx      # Bottom toolbar
├── ToolSummaryCard.tsx          # Tool call summary card
├── contentFilter.ts             # Filter engine (pure functions)
└── usePresentationMode.ts       # Hook: font/filter/animation state
```

## Modified Files

- `ChatInterface.tsx` — add `isPresentationMode` state + entry button + render `<PresentationOverlay>`
- FAB menu or toolbar — add presentation mode entry point

## NOT Modified

- `MessageComponent.tsx` — no conditional branches added
- `Markdown.tsx` / `CodeBlock.tsx` — adapted only via props/className, no internal changes

## Future Extensions (not in MVP)

- Step-by-step replay (PPT-like page-by-page navigation)
- Export to shareable static page / screenshot
- Custom themes for presentation
- Presenter notes
