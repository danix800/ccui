---
kind: plan
status: done
owner: dingfei
created: 2026-03-17
updated: 2026-03-17
archived_from: docs/plans/2026-03-17-session-token-cost.md
---

# Session Token Usage & Cost Tracking

**Date**: 2026-03-17
**Status**: Draft
**Branch**: `feature/session-token-cost`

## Overview

Add per-session token usage tracking and cost estimation to Claude Code UI, with three-level aggregation: session → project → global summary.

---

## 1. Data Acquisition

### Current State

The backend already extracts token usage from SDK `result` messages in `server/claude-sdk/message-handling.ts`:

```typescript
// extractTokenBudget() already extracts:
inputTokens; // cumulative or per-request
outputTokens; // cumulative or per-request
cacheReadTokens; // cumulative or per-request
cacheCreationTokens; // cumulative or per-request
```

The SDK returns `modelUsage` on every `result` message, keyed by model ID (e.g., `claude-sonnet-4-6`). Both cumulative (session-level) and per-request counts are available.

**Current limitation**: `extractTokenBudget()` collapses all token types into a single `used` number and does NOT persist anything to the database. The data is sent as a `token.budget` WebSocket event and only lives in React state.

### Proposed Changes

Modify `extractTokenBudget()` to return a detailed breakdown instead of a single total:

```typescript
interface TokenUsageDetail {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens: number; // sum of above
  model: string; // model ID from modelUsage key
}
```

Extend the `token.budget` WebSocket event to include the breakdown:

```typescript
// Extended WsTokenBudgetEvent
{
  type: 'token.budget',
  used: number,
  limit: number,
  remaining: number,
  // NEW fields:
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number,
  cacheCreationTokens: number,
  model: string,
  costUsd: number,              // computed server-side
  sessionId?: string,
  timestamp?: number,
}
```

---

## 2. Pricing Model

### Token Prices (per 1M tokens, USD)

| Model                                   | Input | Output | Cache Write (5min) | Cache Read |
| --------------------------------------- | ----: | -----: | -----------------: | ---------: |
| Claude Opus 4.6 (`claude-opus-4-6`)     | $5.00 | $25.00 |              $6.25 |      $0.50 |
| Claude Sonnet 4.6 (`claude-sonnet-4-6`) | $3.00 | $15.00 |              $3.75 |      $0.30 |
| Claude Haiku 4.5 (`claude-haiku-4-5-*`) | $1.00 |  $5.00 |              $1.25 |      $0.10 |

### Implementation

Create `shared/config/pricing.ts`:

```typescript
export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cacheWritePerMillion: number;
  cacheReadPerMillion: number;
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-6': {
    inputPerMillion: 5.0,
    outputPerMillion: 25.0,
    cacheWritePerMillion: 6.25,
    cacheReadPerMillion: 0.5,
  },
  'claude-sonnet-4-6': {
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
    cacheWritePerMillion: 3.75,
    cacheReadPerMillion: 0.3,
  },
  'claude-haiku-4-5': {
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
    cacheWritePerMillion: 1.25,
    cacheReadPerMillion: 0.1,
  },
};

// Fallback for unknown models: use Sonnet pricing
export const DEFAULT_PRICING: ModelPricing = MODEL_PRICING['claude-sonnet-4-6'];

export function resolveModelPricing(modelId: string): ModelPricing {
  // Exact match first, then prefix match (for versioned model IDs like claude-haiku-4-5-20251001)
  if (MODEL_PRICING[modelId]) return MODEL_PRICING[modelId];
  const prefix = Object.keys(MODEL_PRICING).find((k) => modelId.startsWith(k));
  return prefix ? MODEL_PRICING[prefix] : DEFAULT_PRICING;
}

export function calculateCost(
  tokens: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  },
  pricing: ModelPricing
): number {
  return (
    (tokens.inputTokens * pricing.inputPerMillion +
      tokens.outputTokens * pricing.outputPerMillion +
      tokens.cacheCreationTokens * pricing.cacheWritePerMillion +
      tokens.cacheReadTokens * pricing.cacheReadPerMillion) /
    1_000_000
  );
}
```

**Note**: Pricing is intentionally hardcoded with a simple structure so users can update values when Anthropic changes pricing. A future enhancement could fetch pricing from an API or allow user overrides in settings.

---

## 3. Database Schema Changes

### New Columns on `app_sessions`

Add token usage columns directly to the existing `app_sessions` table (avoids JOIN overhead):

```sql
ALTER TABLE app_sessions ADD COLUMN input_tokens INTEGER DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN output_tokens INTEGER DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN cache_read_tokens INTEGER DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN total_tokens INTEGER DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN cost_usd REAL DEFAULT 0;
ALTER TABLE app_sessions ADD COLUMN model TEXT;
```

### Migration

Add to `server/database/connection.ts` `runMigrations()`:

```typescript
// Migration: Add token usage columns to app_sessions
const appSessionsCols = db.pragma('table_info(app_sessions)') as { name: string }[];
const appSessionsColNames = appSessionsCols.map((c) => c.name);

if (!appSessionsColNames.includes('input_tokens')) {
  db.exec(`
    ALTER TABLE app_sessions ADD COLUMN input_tokens INTEGER DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN output_tokens INTEGER DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN cache_read_tokens INTEGER DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN total_tokens INTEGER DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN cost_usd REAL DEFAULT 0;
    ALTER TABLE app_sessions ADD COLUMN model TEXT;
  `);
  console.log('[INFO] Migration: added token usage columns to app_sessions');
}
```

Also update `init.sql` to include the new columns for fresh installs.

### Token Columns on `archived_sessions`

The `archived_sessions` table also needs the same token columns so that cost data survives archival:

```sql
ALTER TABLE archived_sessions ADD COLUMN input_tokens INTEGER DEFAULT 0;
ALTER TABLE archived_sessions ADD COLUMN output_tokens INTEGER DEFAULT 0;
ALTER TABLE archived_sessions ADD COLUMN cache_read_tokens INTEGER DEFAULT 0;
ALTER TABLE archived_sessions ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0;
ALTER TABLE archived_sessions ADD COLUMN total_tokens INTEGER DEFAULT 0;
ALTER TABLE archived_sessions ADD COLUMN cost_usd REAL DEFAULT 0;
```

The archive flow (`server/database/archive.ts` or equivalent) must copy token fields when archiving a session.

### Permanent Usage Statistics Table (never deleted)

为了保证 token 统计不因会话/项目删除而丢失，增加一个 **按天+模型聚合的永久统计表**：

```sql
CREATE TABLE IF NOT EXISTS token_usage_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,                    -- YYYY-MM-DD
    model TEXT NOT NULL,                   -- e.g. 'claude-sonnet-4-6'
    project_path TEXT,                     -- nullable, for project-level drill-down
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_creation_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    cost_usd REAL DEFAULT 0,
    request_count INTEGER DEFAULT 0,       -- how many API requests
    UNIQUE(date, model, project_path)
);

CREATE INDEX IF NOT EXISTS idx_token_usage_daily_date ON token_usage_daily(date);
CREATE INDEX IF NOT EXISTS idx_token_usage_daily_project ON token_usage_daily(project_path);
```

**写入策略**：每次 SDK 返回 `result` message 时，除了更新 `app_sessions` 行（用于实时展示），还 **增量写入** `token_usage_daily`：

```sql
INSERT INTO token_usage_daily (date, model, project_path, input_tokens, output_tokens, ...)
VALUES (date('now'), ?, ?, ?, ?, ...)
ON CONFLICT(date, model, project_path) DO UPDATE SET
  input_tokens = input_tokens + excluded.input_tokens,
  output_tokens = output_tokens + excluded.output_tokens,
  cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens,
  cache_creation_tokens = cache_creation_tokens + excluded.cache_creation_tokens,
  total_tokens = total_tokens + excluded.total_tokens,
  cost_usd = cost_usd + excluded.cost_usd,
  request_count = request_count + excluded.request_count;
```

**关键区别**：

- `app_sessions.input_tokens` → **累计快照**（SDK 返回的是会话级别累计值，直接覆盖写入），用于实时展示
- `token_usage_daily.input_tokens` → **增量累加**（每次只加 delta），用于永久统计

因此需要在 message loop 中计算 **delta**（本次值 - 上次值），增量写入 `token_usage_daily`。

**此表不受任何删除操作影响**——删除会话、删除项目、清空归档都不会减少此表的数据。

### Data Lifecycle & Persistence

| Scenario             | `app_sessions`             | `token_usage_daily` |
| -------------------- | -------------------------- | ------------------- |
| Session in progress  | 累计值覆盖更新             | delta 增量累加      |
| Session ended / idle | 保留                       | 保留                |
| Session archived     | 拷贝到 `archived_sessions` | 不受影响            |
| Session deleted      | **行被删除**               | **不受影响**        |
| Project deleted      | 行仍在 DB                  | **不受影响**        |

### Query Examples

```sql
-- 过去 30 天总成本
SELECT SUM(cost_usd) FROM token_usage_daily
WHERE date >= date('now', '-30 days');

-- 按月汇总
SELECT strftime('%Y-%m', date) AS month, SUM(cost_usd), SUM(total_tokens)
FROM token_usage_daily GROUP BY month ORDER BY month;

-- 按模型统计（全部历史）
SELECT model, SUM(cost_usd), SUM(total_tokens)
FROM token_usage_daily GROUP BY model;

-- 按项目统计（指定时间范围）
SELECT project_path, SUM(cost_usd), SUM(total_tokens)
FROM token_usage_daily
WHERE date BETWEEN '2026-01-01' AND '2026-06-30'
GROUP BY project_path;
```

### Database Operations

Add to `server/database/app-sessions.ts`:

```typescript
interface TokenUsageUpdate {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens: number;
  costUsd: number;
  model?: string;
}

updateTokenUsage(appSessionId: string, usage: TokenUsageUpdate): boolean
```

Add a new aggregation query:

```typescript
// Session-level: already covered by getAppSession()

// Project-level aggregation
getTokenUsageByProject(projectPath: string): {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheCreationTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  sessionCount: number;
}
// SQL: SELECT SUM(...) FROM app_sessions WHERE project_path = ?

// Global aggregation (with optional project filter)
getTokenUsageSummary(projectPath?: string): {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheCreationTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  sessionCount: number;
  byProject?: { projectPath: string; totalTokens: number; totalCostUsd: number; sessionCount: number }[];
}
// SQL: SELECT SUM(...), project_path FROM app_sessions [WHERE ...] GROUP BY project_path
```

---

## 4. Backend Changes

### 4.1 Token Persistence in Message Loop

**File**: `server/claude-sdk/message-loop.ts`

Modify `handleTokenBudget()` to:

1. Extract detailed token breakdown (not just total)
2. Calculate cost using pricing module
3. **Compute delta**: Compare current cumulative values with last-known values for this session (kept in memory map), calculate incremental tokens
4. Persist **cumulative** values to `app_sessions` (for real-time display)
5. Persist **delta** to `token_usage_daily` (for permanent statistics)
6. Send extended `token.budget` event to frontend

The key challenge is mapping from `sessionId` (Claude provider session ID) to `appSessionId` (our internal ID). The message loop already has access to `sessionId` which maps via `appSessionDb.getAppSessionByProviderSession()`.

### 4.2 New API Endpoints

**File**: `server/routes/internal/sessions.ts`

#### GET `/api/sessions/:appSessionId/token-usage`

Returns detailed token usage for a single session:

```json
{
  "appSessionId": "app-xxx",
  "inputTokens": 12500,
  "outputTokens": 3400,
  "cacheReadTokens": 8000,
  "cacheCreationTokens": 1200,
  "totalTokens": 25100,
  "costUsd": 0.0423,
  "model": "claude-sonnet-4-6"
}
```

#### GET `/api/token-usage/summary`

Returns aggregated token usage — three levels of granularity:

Query params: `?projectPath=...` (optional, filters to one project)

```json
{
  "totalInputTokens": 450000,
  "totalOutputTokens": 120000,
  "totalCacheReadTokens": 300000,
  "totalCacheCreationTokens": 50000,
  "totalTokens": 920000,
  "totalCostUsd": 2.85,
  "sessionCount": 15,
  "byModel": {
    "claude-sonnet-4-6": { "tokens": 800000, "costUsd": 2.1, "sessions": 12 },
    "claude-opus-4-6": { "tokens": 120000, "costUsd": 0.75, "sessions": 3 }
  },
  "byProject": [
    {
      "projectPath": "/Users/me/project-a",
      "projectName": "project-a",
      "totalTokens": 600000,
      "totalCostUsd": 1.8,
      "sessionCount": 10
    },
    {
      "projectPath": "/Users/me/project-b",
      "projectName": "project-b",
      "totalTokens": 320000,
      "totalCostUsd": 1.05,
      "sessionCount": 5
    }
  ]
}
```

When `projectPath` is provided, `byProject` is omitted (single project context).

**Note**: This endpoint queries `app_sessions` — only shows **currently existing** sessions.

#### GET `/api/token-usage/history`

Queries the **permanent** `token_usage_daily` table. Data survives session/project deletion.

Query params:

- `from=YYYY-MM-DD` (optional, defaults to 30 days ago)
- `to=YYYY-MM-DD` (optional, defaults to today)
- `projectPath=...` (optional)
- `groupBy=day|month` (optional, defaults to `day`)

```json
{
  "from": "2026-01-01",
  "to": "2026-03-17",
  "totalTokens": 5200000,
  "totalCostUsd": 18.42,
  "totalRequests": 340,
  "byModel": {
    "claude-sonnet-4-6": { "tokens": 4000000, "costUsd": 12.0 },
    "claude-opus-4-6": { "tokens": 1200000, "costUsd": 6.42 }
  },
  "byProject": [
    { "projectPath": "/Users/me/project-a", "totalCostUsd": 10.2 },
    { "projectPath": "/Users/me/project-b", "totalCostUsd": 8.22 }
  ],
  "timeline": [
    { "date": "2026-01", "totalTokens": 1800000, "costUsd": 6.1 },
    { "date": "2026-02", "totalTokens": 2000000, "costUsd": 7.02 },
    { "date": "2026-03", "totalTokens": 1400000, "costUsd": 5.3 }
  ]
}
```

### 4.3 Session List Enhancement

Update the session list endpoint (`GET /api/projects/:projectName/sessions`) to include token usage data in the response. The `DbAppSessionRow` interface and the `getAppSessionsByProject()` query already return `SELECT *`, so the new columns will be included automatically. Just update the TypeScript interfaces.

---

## 5. Frontend Changes

### 5.1 Enhanced WebSocket Event Handling

**File**: `src/handlers/messageHandlers/contractEventHandler.ts`

Update `handleTokenBudget()` to store the detailed breakdown:

```typescript
interface DetailedTokenBudget {
  used: number;
  total: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  model: string;
  costUsd: number;
}
```

### 5.2 Session List Token Display

**File**: `src/components/sidebar/components/SessionItem.tsx`

Add a cost badge next to the existing message count badge:

```
┌─────────────────────────────────────┐
│ 🤖 Fix authentication bug      2m  │
│ ⬤ Running  ┃ 💬 12  ┃ $0.04       │
└─────────────────────────────────────┘
```

- Show cost in dollars: `$0.04` for small amounts, `$1.23` for larger
- Only show if `costUsd > 0` (sessions that haven't sent any messages won't show cost)
- Tooltip on hover: "Input: 12.5K, Output: 3.4K, Cache: 8K tokens"

### 5.3 Active Session Status Bar Enhancement

**File**: `src/features/chat/components/StatusBar.tsx`

Enhance the existing `TokenUsagePie` area to show cost alongside token count:

```
[◕ 65%] 25.1K tokens · $0.04
```

- Click to expand a token breakdown popover showing:
  - Input tokens: 12,500
  - Output tokens: 3,400
  - Cache read: 8,000
  - Cache creation: 1,200
  - Estimated cost: $0.0423

### 5.4 Cost Summary Panel (Three-Level Aggregation)

Three levels: **Session** → **Project** → **Global**

Add a new panel accessible from the sidebar header or settings area.

**Location**: New icon button in sidebar header (next to existing controls)

**Panel design** (slides in from right or shows as modal):

```
╔═══════════════════════════════════════╗
║ Token Usage Summary          [Close]  ║
╠═══════════════════════════════════════╣
║                                       ║
║  [Today] [7d] [30d] [All Time]       ║
║                                       ║
║  ── Global ──────────────────────     ║
║  Total Cost:         $2.85            ║
║  Total Tokens:       920K             ║
║                                       ║
║  ── By Model ────────────────────     ║
║  Sonnet 4.6:  $2.10  (800K tok)      ║
║  Opus 4.6:    $0.75  (120K tok)      ║
║                                       ║
║  ── By Project ──────────────────     ║
║  ▸ project-a     $1.80               ║
║  ▸ project-b     $1.05               ║
║                                       ║
║  Expanding "project-a":               ║
║    ├ Fix auth bug      $0.42  45K     ║
║    ├ Add dark mode     $0.38  40K     ║
║    └ ... (8 more)                     ║
║                                       ║
║  ── Breakdown ───────────────────     ║
║  Input:          450K                 ║
║  Output:         120K                 ║
║  Cache Read:     300K                 ║
║  Cache Creation:  50K                 ║
║                                       ║
╚═══════════════════════════════════════╝
```

The panel uses an accordion/tree structure:

- **Global level**: Total cost, tokens, model breakdown (from `token_usage_daily`)
- **Project level**: Expandable list of projects with per-project totals
- **Session level**: Expanding a project reveals its sessions with individual costs (from `app_sessions`)
- **Time filter**: `[Today] [7d] [30d] [All Time]` buttons query `token_usage_daily` with date range

The "All Time" view is **always accurate** even if sessions have been deleted, because it reads from `token_usage_daily`.

---

## 6. File Change Inventory

### New Files

| File                                                     | Description                                            |
| -------------------------------------------------------- | ------------------------------------------------------ |
| `shared/config/pricing.ts`                               | Model pricing config and cost calculation              |
| `server/database/token-usage.ts`                         | `token_usage_daily` table CRUD and aggregation queries |
| `src/components/TokenBreakdownPopover.tsx`               | Token breakdown popover (StatusBar click)              |
| `src/components/sidebar/components/CostSummaryPanel.tsx` | Cross-session cost summary panel                       |

### Modified Files

| File                                                   | Changes                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------- |
| `server/database/init.sql`                             | Add token columns to `app_sessions` CREATE TABLE            |
| `server/database/connection.ts`                        | Add migration for token columns                             |
| `server/database/app-sessions.ts`                      | Add `updateTokenUsage()` and `getTokenUsageSummary()`       |
| `server/claude-sdk/message-handling.ts`                | Return detailed token breakdown from `extractTokenBudget()` |
| `server/claude-sdk/message-loop.ts`                    | Persist tokens to DB, send extended WS event                |
| `server/routes/internal/sessions.ts`                   | Add token usage API endpoints                               |
| `shared/models/ws/events.ts`                           | Extend `WsTokenBudgetEventSchema` with breakdown fields     |
| `src/features/chat/types.ts`                           | Update `TokenBudget` type with breakdown                    |
| `src/handlers/messageHandlers/contractEventHandler.ts` | Handle extended token event                                 |
| `src/features/chat/components/StatusBar.tsx`           | Show cost alongside token pie                               |
| `src/components/sidebar/components/SessionItem.tsx`    | Add cost badge                                              |
| `src/components/TokenUsagePie.tsx`                     | Add cost info to tooltip                                    |

### Type Updates

| File                              | Changes                                         |
| --------------------------------- | ----------------------------------------------- |
| `src/types/messageHandlers.ts`    | Update `TokenBudget` interface                  |
| `server/database/app-sessions.ts` | Extend `DbAppSessionRow` interface              |
| `shared/models/api/session.ts`    | Add token fields to session DTO (if applicable) |

---

## 7. Implementation Phases

### Phase 1: Data Pipeline (Backend)

1. Create `shared/config/pricing.ts`
2. Modify `extractTokenBudget()` for detailed breakdown
3. Add DB migration for both `app_sessions` columns and `token_usage_daily` table, update `init.sql`
4. Create `server/database/token-usage.ts` for `token_usage_daily` CRUD
5. Add `updateTokenUsage()` and `getTokenUsageSummary()` to app-sessions DB
6. Implement delta tracking in message loop (in-memory last-known map)
7. Update message loop to persist to both tables and send extended WS events
8. Add API endpoints (`/token-usage/summary`, `/token-usage/history`)

### Phase 2: Frontend Display

1. Update WS event schema and handler
2. Update `TokenBudget` types
3. Enhance StatusBar with cost display and breakdown popover
4. Add cost badge to SessionItem
5. Build CostSummaryPanel

### Phase 3: Polish

1. Format numbers nicely (e.g., "12.5K tokens", "$0.04")
2. Handle edge cases (unknown models, zero cost, stale data)
3. Add loading states for summary panel

---

## 8. Open Questions / Future Enhancements

- **User-configurable pricing**: Allow overriding prices in settings (useful for enterprise agreements)
- **Export**: CSV export of cost data
- **Budget alerts**: Warn when session cost exceeds threshold
- **Extended thinking**: Extended thinking tokens are billed as output tokens—the current approach handles this correctly since we track output tokens as a whole
- **Batch API pricing**: 50% discount when using batch API—could be a future pricing variant
- **Monthly cost chart**: Render `timeline` data as a bar/line chart in the summary panel
