---
kind: plan
status: done
owner: dingfei
created: 2026-03-12
updated: 2026-03-12
archived_from: docs/plans/2026-03-12-session-context-menu-design.md
---

# Session Context Menu Design

## Goal

Replace hover-based edit/delete buttons on desktop sidebar session items with a right-click context menu. Add copy session ID actions.

## Approach

Self-contained in `SessionItem.tsx` — local state, portal-rendered menu, no parent component changes.

## Menu Items

1. **Rename** (`Edit2` icon) — triggers `onStartEditingSession`. Hidden for Codex sessions.
2. **Delete** (`Trash2` icon) — triggers `onDeleteSession`. Red text.
3. Separator
4. **Copy App ID** (`Copy` icon) — copies `session.id` to clipboard.
5. **Copy Raw ID** (`Copy` icon) — copies `session.provider_session_id`. Disabled if null.

## Key Decisions

- **Desktop only** — mobile layout unchanged.
- **Local state** — `useState<{x, y} | null>` per SessionItem. Click-outside ensures single menu.
- **Portal rendering** — `ReactDOM.createPortal` to `document.body` (matches ProjectContextMenu pattern).
- **Copy feedback** — inline text change to "Copied!" for 1.5s, then menu auto-closes.
- **Inline edit mode preserved** — the edit overlay (input + check/cancel) still appears when editing, triggered via context menu "Rename" instead of hover button.

## Files Changed

1. `src/components/sidebar/components/SessionItem.tsx` — remove hover buttons, add context menu
2. `src/i18n/locales/en/sidebar.json` — add session context menu translations
3. `src/i18n/locales/zh-CN/sidebar.json` — add Chinese translations
