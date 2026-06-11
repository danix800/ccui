---
kind: plan
status: done
owner: dingfei
created: 2026-04-02
updated: 2026-04-02
archived_from: docs/plans/2026-04-01-opencode-outline-design.md
---

# OpenCode Outline Support Design

**Date**: 2026-04-01
**Status**: Approved

## Problem

The Session Outline Panel currently only supports Claude Code CLI sessions (JSONL-based). OpenCode sessions store data in SQLite (`message` + `part` tables), so the existing outline generation functions (`getSessionOutline`, `getSessionOutlineTree`, `getSessionRawEntries`) cannot process them.

## Solution: Provider-Aware API Routing

Route outline requests to provider-specific implementations based on the session's provider type.

### Architecture

```
API Endpoint (/outline)
  ├── resolve app-session-id → provider session id + provider type
  ├── provider === 'claude' → getSessionOutline() (existing)
  └── provider === 'opencode' → getOpencodeSessionOutline() (new)
```

### Backend Changes

#### 1. API Routes (`server/index/api-routes.ts`)

Add provider detection to all three outline endpoints:

- `GET /outline` — linear outline
- `GET /outline/tree` — tree/forest view
- `GET /outline/raw` — raw data debugging view

After resolving `app-session-id`, query `app_sessions` table for the `provider` field:

- `provider === 'claude'` → existing `getSessionOutline()` / `getSessionOutlineTree()` / `getSessionRawEntries()`
- `provider === 'opencode'` → new `getOpencodeSessionOutline()` / `getOpencodeSessionOutlineTree()` / `getOpencodeSessionRawEntries()`

#### 2. New Module: `server/projects/opencode-outline.ts`

Three functions mirroring the Claude Code outline interface:

**`getOpencodeSessionOutline(sessionId, detail)`**

- Read messages + parts from OpenCode SQLite database
- Map OpenCode part types to outline messageTypes:
  - `text` → `'text'`
  - `reasoning` → `'thinking'`
  - `tool` → `'tool_use'` (+ synthesized `'tool_result'`)
  - `compaction` → `'compact_boundary'`
- Apply detail-level filtering (user_only, with_reply, with_all_text, full)
- Return `OutlineResponseDto`

**`getOpencodeSessionOutlineTree(sessionId, detail)`**

- Build simple linear tree (no branching — OpenCode has flat structure)
- Split into segments at `compaction` boundaries
- Return `OutlineForestResponse` with linear chains per segment

**`getOpencodeSessionRawEntries(sessionId, options)`**

- Read raw message + part records from SQLite
- Return `RawOutlineResponse` with SQLite entries as raw data
- Support pagination (offset/limit)

#### 3. Message Type Mapping

| OpenCode Part Type | Outline messageType        | Notes                      |
| ------------------ | -------------------------- | -------------------------- |
| `text`             | `text`                     | Assistant text output      |
| `reasoning`        | `thinking`                 | Thinking/reasoning content |
| `tool`             | `tool_use` + `tool_result` | Split into two entries     |
| `compaction`       | `compact_boundary`         | Segment divider            |
| `step-start`       | (skip)                     | Internal marker            |
| `step-finish`      | (skip)                     | Internal marker            |
| `patch`            | (skip or `tool_result`)    | File modification          |
| `file`             | (skip)                     | File attachment            |

### Frontend Changes

**None required.** The frontend only consumes `OutlineResponseDto`, `OutlineForestResponse`, and `RawOutlineResponse` — all provider-agnostic types. The ID remapping logic in `useSessionOutline` matches by `timestamp|role`, which works for any provider.

### View Mode Support

| Mode       | Support Level | Notes                                               |
| ---------- | ------------- | --------------------------------------------------- |
| Linear (L) | Full          | All 4 detail levels supported                       |
| Tree (T)   | Simplified    | Linear chains, segmented by compaction, no branches |
| Raw (R)    | Adapted       | Shows SQLite message+part records instead of JSONL  |

## Files to Create/Modify

- **Create**: `server/projects/opencode-outline.ts`
- **Modify**: `server/index/api-routes.ts` (add provider routing in 3 endpoints)

## Non-Goals

- Adding branch/fork support to OpenCode outline (OpenCode has flat structure)
- Modifying existing Claude Code outline logic
- Any frontend changes
