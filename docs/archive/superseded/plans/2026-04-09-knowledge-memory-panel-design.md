---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-knowledge-memory-panel-design.md
---

# Knowledge Memory Panel Design

## Context

The current "记忆" (Memory) floating panel displays MEMORY.md files from the project directory — a read-only markdown viewer with limited utility. The CKS (Knowledge Store) now has 50+ entries, metrics API, and full CRUD via REST endpoints. This redesign replaces the MEMORY.md viewer with a CKS knowledge browser providing observability metrics, entry browsing/search, and manual entry creation.

## Layout: Top-Down Split

```
┌─ 记忆 ──────────────────────────────── ─ □ ✕ ┐
│ 🔄 刷新   [category ▾] [status ▾] [搜索...]  │
│                                      [+ 添加] │
├───────────────────────────────────────────────┤
│ ▸ Metrics 概览                    (可折叠)    │
│  ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐        │
│  │ 53   │ │ 37   │ │ 0.68 │ │ 12   │        │
│  │ 总数  │ │ 活跃  │ │ 平均置信│ │ 近7天新增│  │
│  └──────┘ └──────┘ └──────┘ └──────┘        │
│  来源: session 40 | extraction 10 | human 3  │
│  置信度: ▁▂▃▅▇ (0.0→1.0 直方图)              │
├───────────────────────────────────────────────┤
│ Knowledge Entries (37 active)                 │
│                                               │
│ ┌ [pattern] ─────────────── conf: 0.85 ────┐ │
│ │ Express middleware: auth before rate-limit│ │
│ │ 🏷 api, express  📊 used 12x  📅 Apr 08 │ │
│ │                          [废弃] [删除]   │ │
│ └──────────────────────────────────────────┘ │
│ ┌ [decision] ────────────── conf: 0.70 ────┐ │
│ │ Use SQLite WAL mode for knowledge store  │ │
│ │ 🏷 database  📊 used 5x  📅 Apr 06      │ │
│ └──────────────────────────────────────────┘ │
│ ┌ [gotcha] ──── ⚠ contested ─ conf: 0.45 ─┐ │
│ │ TypeScript strict mode causes issues...  │ │
│ │ 🏷 typescript  📊 used 2x  📅 Apr 05    │ │
│ └──────────────────────────────────────────┘ │
│                                               │
│ ◀ 1 / 3 ▶                         20 per page│
└───────────────────────────────────────────────┘
```

**Add Entry Inline Form (expanded on click):**

```
┌─ 添加知识条目 ────────────────────────────────┐
│ 内容: [________________________________]      │
│ 分类: [pattern ▾]  标签: [tag1, tag2]         │
│                        [取消]  [保存]         │
└───────────────────────────────────────────────┘
```

## Components

### Files to modify

| File                                | Action                             | Description                                             |
| ----------------------------------- | ---------------------------------- | ------------------------------------------------------- |
| `src/components/FloatingMemory.tsx` | **Rewrite**                        | Replace MEMORY.md viewer with CKS browser               |
| `src/hooks/useMemory.ts`            | **Replace** with `useKnowledge.ts` | New hook for `/knowledge` and `/knowledge/metrics` APIs |
| `src/i18n/locales/en/chat.json`     | **Update**                         | Add knowledge panel translation keys                    |
| `src/i18n/locales/zh-CN/chat.json`  | **Update**                         | Add Chinese translations                                |

### No new component files

All UI is inline within FloatingMemory.tsx. Subcomponents (MetricsBar, EntryCard, AddForm) are defined as local components within the file. YAGNI — extract only if the file exceeds ~400 lines.

## Data Flow

```mermaid
graph LR
    A[FloatingMemory] -->|GET /knowledge/metrics?days=7| B[Metrics API]
    A -->|GET /knowledge?limit=20&offset=0&...| C[List/Search API]
    A -->|POST /knowledge| D[Save API]
    A -->|DELETE /knowledge/:id| E[Delete API]
    A -->|POST /knowledge/:id/link| F[Deprecate API]
    B --> G[Metrics Overview]
    C --> H[Entry List]
```

## Feature Details

### Metrics Overview (collapsible)

- 4 stat cards: total, active, avg confidence, recent created (last N days)
- Source distribution: `session` / `extraction` / `human` counts
- Confidence histogram: 5 CSS bars for buckets 0-0.2, 0.2-0.4, ..., 0.8-1.0
- Data from `GET /api/internal/knowledge/metrics?days=7`
- Collapsed by default on small screens, expanded by default otherwise

### Entry List

- Each card shows: category badge, content (truncated 120 chars), confidence value, status badge (contested/deprecated highlighted), tags, use_count, updated_at
- Click to expand: full content + evidence list + source_id + created_at
- Filters: category dropdown, status dropdown, search input (FTS via `q` param)
- Pagination: 20 per page, offset-based
- Visual distinction: contested entries have amber border, deprecated entries have muted text

### Add Entry Form

- Inline form toggled by "+" button in toolbar
- Fields: content (textarea), category (dropdown: pattern/decision/gotcha/preference/fact), tags (comma-separated input)
- Defaults: scope=global, confidence=0.7, source_type=human
- POST to `/api/internal/knowledge`
- On success: collapse form, refresh list

### Entry Actions

- **Deprecate**: POST `/api/internal/knowledge/:id/link` with `{action: 'deprecate'}`
- **Delete**: DELETE `/api/internal/knowledge/:id` (with confirmation)
- Both refresh the list on success

## API Endpoints Used

| Operation   | Method | Endpoint                                                                  |
| ----------- | ------ | ------------------------------------------------------------------------- |
| Metrics     | GET    | `/api/internal/knowledge/metrics?days=7`                                  |
| List/Search | GET    | `/api/internal/knowledge?limit=20&offset=0&category=...&status=...&q=...` |
| Save        | POST   | `/api/internal/knowledge`                                                 |
| Delete      | DELETE | `/api/internal/knowledge/:id`                                             |
| Deprecate   | POST   | `/api/internal/knowledge/:id/link`                                        |

## State Management

- Local component state (useState) for: filters, pagination, expanded entries, add form visibility
- `useKnowledge` hook manages: entries list, metrics data, loading states, CRUD operations
- No global state needed — panel is self-contained

## Styling

- Tailwind CSS utility classes (consistent with existing panels)
- Dark theme compatible (uses existing color tokens)
- Category badges: colored by type (pattern=blue, decision=purple, gotcha=amber, preference=green, fact=gray)
- Confidence values: color-coded (green >0.7, yellow 0.4-0.7, red <0.4)

## i18n Keys (new)

```json
{
  "memory": {
    "title": "记忆",
    "metrics": {
      "total": "总数",
      "active": "活跃",
      "avgConfidence": "平均置信度",
      "recentCreated": "近7天新增",
      "sources": "来源分布",
      "confidence": "置信度分布",
      "collapse": "收起概览",
      "expand": "展开概览"
    },
    "entries": {
      "title": "知识条目",
      "empty": "暂无知识条目",
      "expand": "展开详情",
      "collapse": "收起",
      "deprecate": "废弃",
      "delete": "删除",
      "confirmDelete": "确认删除此条目？",
      "used": "使用 {count} 次",
      "search": "搜索知识...",
      "allCategories": "所有分类",
      "allStatuses": "所有状态"
    },
    "add": {
      "button": "添加",
      "title": "添加知识条目",
      "content": "内容",
      "category": "分类",
      "tags": "标签",
      "tagsPlaceholder": "逗号分隔",
      "save": "保存",
      "cancel": "取消"
    },
    "pagination": {
      "prev": "上一页",
      "next": "下一页",
      "page": "第 {current} / {total} 页"
    }
  }
}
```
