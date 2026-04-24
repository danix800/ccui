# Context Efficiency Observability 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 context compaction 事件和 per-turn token 指标构建持久化可观测性系统，在 Debug 面板中提供跨 session 历史趋势分析和深度归因。

**Architecture:** 两张新 SQLite 表（`compaction_events`、`turn_metrics`），内存中维护 segment 状态（`context-tracking.ts`），在 WS adapter 层采集 turn 完成和 compaction 事件，通过 3 个 REST API 端点暴露聚合数据，前端以 Debug 面板新 tab "上下文" 展示趋势图表和 session 级归因。

**Tech Stack:** TypeScript, better-sqlite3, Express, React 18, recharts, i18next

**设计文档:** `docs/superpowers/specs/2026-04-24-context-efficiency-observability-design.md`

---

## Context for the Implementer

### 关键参考文件

| 文件                                                     | 参考用途                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `server/database/connection.ts:774-960`                  | Migration 模式：`CREATE TABLE IF NOT EXISTS` + indexes，在 `runMigrations()` 函数内       |
| `server/database/token-usage.ts`                         | DB access layer 模式：导出 `const xxxDb = { ... }` 对象，方法内直接调用 `db.prepare()`    |
| `server/routes/internal/token-usage.ts`                  | Route 模式：`createXxxRouter(dependencies)` 工厂函数，`localhostOnly` 中间件              |
| `server/routes/internal/index.ts`                        | Route 注册模式：import → create → `router.use('/', xxxRouter)`                            |
| `server/ws/adapters/index.ts`                            | WS 事件转换：`toWsEventFromClaude()` 函数，处理 `claude-response` 和 `session.compacting` |
| `shared/models/ws/events.ts`                             | WsEvent schema 定义：Zod discriminated union                                              |
| `src/hooks/useObservability.ts`                          | Hook 模式：60s auto-refresh、`authenticatedFetch`、countdown ticker                       |
| `src/components/debug/CostsTab.tsx`                      | Tab 模式：time range selector、内联样式、`useTheme` + `useTranslation('chat')`            |
| `src/components/debug/CostTrendChart.tsx`                | Chart 模式：recharts `<AreaChart>` + `<ResponsiveContainer>`                              |
| `src/components/debug/MemoryDebugWindow.tsx:20,26,67-74` | Tab 注册：`TabId` union、`TAB_IDS` 数组、`tabLabels` record                               |

### 依赖关系

```
Task 1 (DB tables)
  └→ Task 2 (DB access layer)
       └→ Task 3 (segment state service)
            └→ Task 4 (WS adapter 数据采集)
                 └→ Task 5 (API endpoints)
                      └→ Task 6 (frontend hook)
                           └→ Task 7 (frontend UI — ContextTab)
                                └→ Task 8 (i18n)
                                     └→ Task 9 (tab 注册)
Task 2 → Task 10 (backfill script) — 可与 Task 5+ 并行
```

---

## Task 1: 数据库 Migration — 创建 compaction_events 和 turn_metrics 表

**Files:**

- Modify: `server/database/connection.ts` (在 `runMigrations()` 末尾、`knowledge_config` migration 之后添加)

### 关键约束

- 使用项目既有模式：先检查表是否存在，不存在才创建
- 使用 `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`
- 不使用外键（项目习惯如此，避免 FK 约束在 archive/delete 时造成问题）

- [ ] **Step 1: 添加 compaction_events 表 migration**

在 `connection.ts` 的 `runMigrations()` 函数内、最后一个 migration block 之后（`knowledge_config` migration 之后），添加新 migration block：

```typescript
// Migration: Create compaction_events table for context efficiency observability
{
  const compactionTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='compaction_events'")
    .all() as TableInfo[];
  if (compactionTables.length === 0) {
    log.info('Running migration: Creating compaction_events table');
    db.exec(`
      CREATE TABLE IF NOT EXISTS compaction_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        segment_index INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        trigger_type TEXT,
        pre_tokens INTEGER,
        segment_message_count INTEGER,
        segment_turn_count INTEGER,
        segment_duration_sec REAL,
        cumulative_input_tokens INTEGER,
        cumulative_output_tokens INTEGER,
        cumulative_cache_read_tokens INTEGER,
        cumulative_cache_creation_tokens INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_ce_session ON compaction_events(session_id);
      CREATE INDEX IF NOT EXISTS idx_ce_timestamp ON compaction_events(timestamp);
    `);
  }
}
```

注意：设计文档中 `trigger` 列重命名为 `trigger_type`，避免与 SQL 保留字冲突。

- [ ] **Step 2: 添加 turn_metrics 表 migration**

紧接 compaction_events migration 之后：

```typescript
// Migration: Create turn_metrics table for context efficiency observability
{
  const turnTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='turn_metrics'")
    .all() as TableInfo[];
  if (turnTables.length === 0) {
    log.info('Running migration: Creating turn_metrics table');
    db.exec(`
      CREATE TABLE IF NOT EXISTS turn_metrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        segment_index INTEGER DEFAULT 0,
        turn_index INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cache_read_tokens INTEGER,
        cache_creation_tokens INTEGER,
        tool_call_count INTEGER DEFAULT 0,
        has_file_read INTEGER DEFAULT 0,
        has_agent_call INTEGER DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_tm_session_segment ON turn_metrics(session_id, segment_index);
      CREATE INDEX IF NOT EXISTS idx_tm_session_turn ON turn_metrics(session_id, turn_index);
    `);
  }
}
```

- [ ] **Step 3: 验证 migration**

运行 dev server，检查日志确认两张表创建成功：

```bash
npm run dev:status  # 确认 server 已在运行
# 检查日志输出应包含：
# "Running migration: Creating compaction_events table"
# "Running migration: Creating turn_metrics table"
```

- [ ] **Step 4: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat(context-efficiency): add compaction_events and turn_metrics table migrations"
```

---

## Task 2: DB Access Layer — context-efficiency.ts

**Files:**

- Create: `server/database/context-efficiency.ts`

### 参考模式

仿照 `server/database/token-usage.ts`：导出 `const contextEfficiencyDb = { ... }` 对象，方法直接调用 `db.prepare()`。

- [ ] **Step 1: 创建 DB access layer 文件**

```typescript
/**
 * Context Efficiency DB — compaction_events + turn_metrics
 *
 * Provides data access for the context efficiency observability system.
 */

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── Types ──────────────────────────────────────────────────────────────────

export interface CompactionEventInsert {
  sessionId: string;
  segmentIndex: number;
  triggerType: 'auto' | 'manual';
  preTokens?: number | null;
  segmentMessageCount: number;
  segmentTurnCount: number;
  segmentDurationSec: number;
  cumulativeInputTokens: number;
  cumulativeOutputTokens: number;
  cumulativeCacheReadTokens: number;
  cumulativeCacheCreationTokens: number;
}

export interface TurnMetricInsert {
  sessionId: string;
  segmentIndex: number;
  turnIndex: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  toolCallCount: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
}

// ── Row types (DB query results) ───────────────────────────────────────────

interface CompactionRow {
  id: number;
  session_id: string;
  segment_index: number;
  timestamp: string;
  trigger_type: string;
  pre_tokens: number | null;
  segment_message_count: number;
  segment_turn_count: number;
  segment_duration_sec: number;
  cumulative_input_tokens: number;
  cumulative_output_tokens: number;
  cumulative_cache_read_tokens: number;
  cumulative_cache_creation_tokens: number;
}

interface TurnRow {
  id: number;
  session_id: string;
  segment_index: number;
  turn_index: number;
  timestamp: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  tool_call_count: number;
  has_file_read: number;
  has_agent_call: number;
}

interface DayTrendRow {
  date: string;
  session_count: number;
  compaction_count: number;
  avg_messages_per_segment: number;
  avg_turns_per_segment: number;
  avg_segment_duration_sec: number;
  avg_input_tokens_per_turn: number;
  avg_output_tokens_per_turn: number;
  total_cache_read: number;
  total_input: number;
  avg_pre_tokens: number;
}

interface SessionOverviewRow {
  session_id: string;
  project_path: string | null;
  created_at: string;
  compaction_count: number;
  total_turns: number;
  avg_messages_per_segment: number;
  avg_input_tokens_per_turn: number;
  total_cache_read: number;
  total_input: number;
  total_duration_sec: number;
}

// ── DB Access ──────────────────────────────────────────────────────────────

export const contextEfficiencyDb = {
  /**
   * Insert a compaction event.
   */
  insertCompactionEvent(event: CompactionEventInsert): void {
    try {
      db.prepare(
        `INSERT INTO compaction_events
         (session_id, segment_index, trigger_type, pre_tokens,
          segment_message_count, segment_turn_count, segment_duration_sec,
          cumulative_input_tokens, cumulative_output_tokens,
          cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        event.sessionId,
        event.segmentIndex,
        event.triggerType,
        event.preTokens ?? null,
        event.segmentMessageCount,
        event.segmentTurnCount,
        event.segmentDurationSec,
        event.cumulativeInputTokens,
        event.cumulativeOutputTokens,
        event.cumulativeCacheReadTokens,
        event.cumulativeCacheCreationTokens
      );
    } catch (err) {
      log.error('Failed to insert compaction event', { err, sessionId: event.sessionId });
    }
  },

  /**
   * Insert a turn metric.
   */
  insertTurnMetric(metric: TurnMetricInsert): void {
    try {
      db.prepare(
        `INSERT INTO turn_metrics
         (session_id, segment_index, turn_index,
          input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
          tool_call_count, has_file_read, has_agent_call)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        metric.sessionId,
        metric.segmentIndex,
        metric.turnIndex,
        metric.inputTokens,
        metric.outputTokens,
        metric.cacheReadTokens,
        metric.cacheCreationTokens,
        metric.toolCallCount,
        metric.hasFileRead ? 1 : 0,
        metric.hasAgentCall ? 1 : 0
      );
    } catch (err) {
      log.error('Failed to insert turn metric', { err, sessionId: metric.sessionId });
    }
  },

  /**
   * Get daily aggregated trends for the given number of days.
   */
  getTrends(days: number): DayTrendRow[] {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString();

    // Trends from compaction_events joined with turn_metrics aggregates
    return db
      .prepare(
        `SELECT
           DATE(ce.timestamp) as date,
           COUNT(DISTINCT ce.session_id) as session_count,
           COUNT(ce.id) as compaction_count,
           AVG(ce.segment_message_count) as avg_messages_per_segment,
           AVG(ce.segment_turn_count) as avg_turns_per_segment,
           AVG(ce.segment_duration_sec) as avg_segment_duration_sec,
           COALESCE(tm_agg.avg_input, 0) as avg_input_tokens_per_turn,
           COALESCE(tm_agg.avg_output, 0) as avg_output_tokens_per_turn,
           COALESCE(tm_agg.total_cache_read, 0) as total_cache_read,
           COALESCE(tm_agg.total_input, 0) as total_input,
           AVG(ce.pre_tokens) as avg_pre_tokens
         FROM compaction_events ce
         LEFT JOIN (
           SELECT DATE(timestamp) as date,
                  AVG(input_tokens) as avg_input,
                  AVG(output_tokens) as avg_output,
                  SUM(cache_read_tokens) as total_cache_read,
                  SUM(input_tokens) as total_input
           FROM turn_metrics
           WHERE timestamp >= ?
           GROUP BY DATE(timestamp)
         ) tm_agg ON DATE(ce.timestamp) = tm_agg.date
         WHERE ce.timestamp >= ?
         GROUP BY DATE(ce.timestamp)
         ORDER BY date ASC`
      )
      .all(cutoffStr, cutoffStr) as DayTrendRow[];
  },

  /**
   * Get per-session overview, sorted by compaction frequency.
   */
  getSessions(days: number, limit: number): SessionOverviewRow[] {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString();

    return db
      .prepare(
        `SELECT
           ce.session_id,
           a.project_path,
           a.created_at,
           COUNT(ce.id) as compaction_count,
           COALESCE(tm_agg.total_turns, 0) as total_turns,
           AVG(ce.segment_message_count) as avg_messages_per_segment,
           COALESCE(tm_agg.avg_input, 0) as avg_input_tokens_per_turn,
           COALESCE(tm_agg.total_cache_read, 0) as total_cache_read,
           COALESCE(tm_agg.total_input, 0) as total_input,
           COALESCE(SUM(ce.segment_duration_sec), 0) as total_duration_sec
         FROM compaction_events ce
         LEFT JOIN app_sessions a ON ce.session_id = a.app_session_id
         LEFT JOIN (
           SELECT session_id,
                  COUNT(*) as total_turns,
                  AVG(input_tokens) as avg_input,
                  SUM(cache_read_tokens) as total_cache_read,
                  SUM(input_tokens) as total_input
           FROM turn_metrics
           WHERE timestamp >= ?
           GROUP BY session_id
         ) tm_agg ON ce.session_id = tm_agg.session_id
         WHERE ce.timestamp >= ?
         GROUP BY ce.session_id
         ORDER BY compaction_count DESC
         LIMIT ?`
      )
      .all(cutoffStr, cutoffStr, limit) as SessionOverviewRow[];
  },

  /**
   * Get segment-level detail for a specific session.
   */
  getSegments(sessionId: string): { compactions: CompactionRow[]; turns: TurnRow[] } {
    const compactions = db
      .prepare(
        `SELECT * FROM compaction_events
         WHERE session_id = ?
         ORDER BY segment_index ASC`
      )
      .all(sessionId) as CompactionRow[];

    const turns = db
      .prepare(
        `SELECT * FROM turn_metrics
         WHERE session_id = ?
         ORDER BY turn_index ASC`
      )
      .all(sessionId) as TurnRow[];

    return { compactions, turns };
  },

  /**
   * Delete metrics for a session (called on session archive/delete).
   */
  deleteSession(sessionId: string): void {
    db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(sessionId);
  },

  /**
   * Batch insert compaction events (for backfill script).
   */
  insertCompactionEventBatch(events: CompactionEventInsert[]): void {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO compaction_events
       (session_id, segment_index, timestamp, trigger_type, pre_tokens,
        segment_message_count, segment_turn_count, segment_duration_sec,
        cumulative_input_tokens, cumulative_output_tokens,
        cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
       VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMany = db.transaction((items: CompactionEventInsert[]) => {
      for (const e of items) {
        stmt.run(
          e.sessionId,
          e.segmentIndex,
          e.triggerType,
          e.preTokens ?? null,
          e.segmentMessageCount,
          e.segmentTurnCount,
          e.segmentDurationSec,
          e.cumulativeInputTokens,
          e.cumulativeOutputTokens,
          e.cumulativeCacheReadTokens,
          e.cumulativeCacheCreationTokens
        );
      }
    });
    insertMany(events);
  },

  /**
   * Batch insert turn metrics (for backfill script).
   */
  insertTurnMetricBatch(metrics: TurnMetricInsert[]): void {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO turn_metrics
       (session_id, segment_index, turn_index,
        input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
        tool_call_count, has_file_read, has_agent_call)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMany = db.transaction((items: TurnMetricInsert[]) => {
      for (const m of items) {
        stmt.run(
          m.sessionId,
          m.segmentIndex,
          m.turnIndex,
          m.inputTokens,
          m.outputTokens,
          m.cacheReadTokens,
          m.cacheCreationTokens,
          m.toolCallCount,
          m.hasFileRead ? 1 : 0,
          m.hasAgentCall ? 1 : 0
        );
      }
    });
    insertMany(metrics);
  },
};
```

- [ ] **Step 2: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add server/database/context-efficiency.ts
git commit -m "feat(context-efficiency): add DB access layer for compaction_events and turn_metrics"
```

---

## Task 3: Segment State Service — context-tracking.ts

**Files:**

- Create: `server/services/context-tracking.ts`

### 说明

内存中维护每个 session 的 segment 状态：segment 索引、turn 计数器、segment 起始时间。compaction 时持久化 compaction_events 并重置 segment 计数器。Turn 完成时持久化 turn_metrics 并递增 turn 计数器。

- [ ] **Step 1: 创建 context-tracking service**

```typescript
/**
 * Context Tracking Service
 *
 * Maintains in-memory per-session segment state for context efficiency observability.
 * Bridges real-time WS events to persistent DB records.
 */

import {
  contextEfficiencyDb,
  type CompactionEventInsert,
  type TurnMetricInsert,
} from '@server/database/context-efficiency';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── In-memory state ────────────────────────────────────────────────────────

interface SegmentState {
  segmentIndex: number;
  turnIndex: number;
  segmentStartTime: number; // epoch ms
  segmentMessageCount: number;
  segmentTurnCount: number;
}

const sessionSegmentState = new Map<string, SegmentState>();

// ── Pending compaction (two-phase capture) ─────────────────────────────────

interface PendingCompaction {
  segmentState: SegmentState;
  cumulativeInputTokens: number;
  cumulativeOutputTokens: number;
  cumulativeCacheReadTokens: number;
  cumulativeCacheCreationTokens: number;
  startTime: number; // when compaction started
}

const pendingCompactions = new Map<string, PendingCompaction>();

// ── Turn tool tracking ─────────────────────────────────────────────────────

interface TurnToolState {
  toolCallCount: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
}

const currentTurnTools = new Map<string, TurnToolState>();

// ── Public API ─────────────────────────────────────────────────────────────

function getOrCreateState(sessionId: string): SegmentState {
  let state = sessionSegmentState.get(sessionId);
  if (!state) {
    state = {
      segmentIndex: 0,
      turnIndex: 0,
      segmentStartTime: Date.now(),
      segmentMessageCount: 0,
      segmentTurnCount: 0,
    };
    sessionSegmentState.set(sessionId, state);
    log.debug('Initialized segment state', { sessionId });
  }
  return state;
}

/**
 * Record a tool call in the current turn.
 * Called from WS adapter when a tool_call event is detected.
 */
export function recordToolCall(sessionId: string, toolName: string): void {
  let tools = currentTurnTools.get(sessionId);
  if (!tools) {
    tools = { toolCallCount: 0, hasFileRead: false, hasAgentCall: false };
    currentTurnTools.set(sessionId, tools);
  }
  tools.toolCallCount++;

  // Classify tool types
  const fileReadTools = ['Read', 'Glob', 'Grep'];
  if (fileReadTools.includes(toolName)) {
    tools.hasFileRead = true;
  }
  if (toolName === 'Agent') {
    tools.hasAgentCall = true;
  }
}

/**
 * Increment the session message count (called for each user/assistant message).
 */
export function recordMessage(sessionId: string): void {
  const state = getOrCreateState(sessionId);
  state.segmentMessageCount++;
}

/**
 * Record a turn completion. Writes to turn_metrics DB and increments counters.
 */
export function recordTurnComplete(
  sessionId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  }
): void {
  const state = getOrCreateState(sessionId);
  const tools = currentTurnTools.get(sessionId) || {
    toolCallCount: 0,
    hasFileRead: false,
    hasAgentCall: false,
  };

  const metric: TurnMetricInsert = {
    sessionId,
    segmentIndex: state.segmentIndex,
    turnIndex: state.turnIndex,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheCreationTokens: usage.cacheCreationTokens,
    toolCallCount: tools.toolCallCount,
    hasFileRead: tools.hasFileRead,
    hasAgentCall: tools.hasAgentCall,
  };

  contextEfficiencyDb.insertTurnMetric(metric);
  log.debug('Turn metric recorded', {
    sessionId,
    turnIndex: state.turnIndex,
    segmentIndex: state.segmentIndex,
    inputTokens: usage.inputTokens,
  });

  // Increment counters
  state.turnIndex++;
  state.segmentTurnCount++;

  // Reset turn-level tool tracking
  currentTurnTools.delete(sessionId);
}

/**
 * Phase 1 of compaction capture: snapshot current segment state.
 * Called when isCompacting becomes true.
 */
export function onCompactionStart(
  sessionId: string,
  cumulativeTokens: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  }
): void {
  const state = getOrCreateState(sessionId);

  pendingCompactions.set(sessionId, {
    segmentState: { ...state },
    cumulativeInputTokens: cumulativeTokens.inputTokens,
    cumulativeOutputTokens: cumulativeTokens.outputTokens,
    cumulativeCacheReadTokens: cumulativeTokens.cacheReadTokens,
    cumulativeCacheCreationTokens: cumulativeTokens.cacheCreationTokens,
    startTime: Date.now(),
  });

  log.debug('Compaction start captured', {
    sessionId,
    segmentIndex: state.segmentIndex,
  });
}

/**
 * Phase 2 of compaction capture: write compaction_events row, reset segment.
 * Called when isCompacting becomes false.
 */
export function onCompactionEnd(sessionId: string, preTokens?: number | null): void {
  const pending = pendingCompactions.get(sessionId);
  if (!pending) {
    log.warn('Compaction end without pending start', { sessionId });
    return;
  }

  const segState = pending.segmentState;
  const now = Date.now();
  const durationSec = (now - segState.segmentStartTime) / 1000;

  const event: CompactionEventInsert = {
    sessionId,
    segmentIndex: segState.segmentIndex,
    triggerType: 'auto',
    preTokens: preTokens ?? null,
    segmentMessageCount: segState.segmentMessageCount,
    segmentTurnCount: segState.segmentTurnCount,
    segmentDurationSec: durationSec,
    cumulativeInputTokens: pending.cumulativeInputTokens,
    cumulativeOutputTokens: pending.cumulativeOutputTokens,
    cumulativeCacheReadTokens: pending.cumulativeCacheReadTokens,
    cumulativeCacheCreationTokens: pending.cumulativeCacheCreationTokens,
  };

  contextEfficiencyDb.insertCompactionEvent(event);
  log.info('Compaction event recorded', {
    sessionId,
    segmentIndex: segState.segmentIndex,
    segmentTurnCount: segState.segmentTurnCount,
    durationSec: Math.round(durationSec),
  });

  // Reset segment state for next segment
  const state = getOrCreateState(sessionId);
  state.segmentIndex++;
  state.segmentStartTime = now;
  state.segmentMessageCount = 0;
  state.segmentTurnCount = 0;

  pendingCompactions.delete(sessionId);
}

/**
 * Clean up session state (called on session end/archive).
 */
export function cleanupSession(sessionId: string): void {
  sessionSegmentState.delete(sessionId);
  pendingCompactions.delete(sessionId);
  currentTurnTools.delete(sessionId);
  log.debug('Session context tracking cleaned up', { sessionId });
}

/**
 * Get current segment state for a session (for diagnostics).
 */
export function getSessionState(sessionId: string): SegmentState | undefined {
  return sessionSegmentState.get(sessionId);
}
```

- [ ] **Step 2: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add server/services/context-tracking.ts
git commit -m "feat(context-efficiency): add in-memory segment state service"
```

---

## Task 4: WS Adapter 数据采集 — 增强 toWsEventFromClaude

**Files:**

- Modify: `server/ws/adapters/index.ts`
- Modify: `shared/models/ws/events.ts`

### 说明

需要在 adapter 层做两件事：

1. 在 `session.compacting` 事件生成处调用 `onCompactionStart`/`onCompactionEnd`
2. 在 assistant 消息完成时（`type === 'assistant'` 且有 `message.usage`）调用 `recordTurnComplete`
3. 在 tool_call 事件时调用 `recordToolCall`

### 关键设计决策

- **不新增 WsEvent 类型**：设计文档提到 `session.turn_complete` 事件，但实际上前端不需要消费该事件。数据采集完全在后端 adapter 层完成，直接写 DB，不通过 WS 广播。这简化了实现，避免修改 WsEvent schema。
- 数据采集是 fire-and-forget，不能阻塞 WS 事件处理。

- [ ] **Step 1: 添加导入和 compaction 两阶段状态跟踪**

在 `server/ws/adapters/index.ts` 顶部添加导入：

```typescript
import {
  onCompactionStart,
  onCompactionEnd,
  recordToolCall,
  recordTurnComplete,
  recordMessage,
} from '@server/services/context-tracking';
```

- [ ] **Step 2: 增强 compaction 检测**

找到现有的 compaction 检测代码（约第 55-63 行），从：

```typescript
if (data && data.type === 'system' && data.subtype === 'status') {
  const isCompacting = data.status === 'compacting';
  events.push({
    type: 'session.compacting',
    isCompacting,
    sessionId,
    timestamp,
  });
}
```

替换为：

```typescript
if (data && data.type === 'system' && data.subtype === 'status') {
  const isCompacting = data.status === 'compacting';
  events.push({
    type: 'session.compacting',
    isCompacting,
    sessionId,
    timestamp,
  });

  // Context efficiency: two-phase compaction capture
  if (sessionId) {
    if (isCompacting) {
      // Phase 1: snapshot current state at compaction start
      // Cumulative tokens are passed as 0 here; they will be enriched
      // from the session's accumulated usage when available.
      onCompactionStart(sessionId, {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
      });
    } else {
      // Phase 2: compaction ended, write event
      const preTokens = typeof data.preTokens === 'number' ? data.preTokens : undefined;
      onCompactionEnd(sessionId, preTokens);
    }
  }
}
```

注意：cumulative tokens 初始传 0。后续如果 `token.budget` 事件可用，可以从 session state 获取。这是可接受的 MVP 行为，backfill 脚本会补齐历史数据。

- [ ] **Step 3: 添加 turn completion 检测**

在处理 `assistantMessage`（SDKAssistantMessage，约第 206 行的 `if (assistantMessage && Array.isArray(assistantMessage.content))` block）末尾、`textParts` emit 之后，添加 turn metric 记录：

```typescript
// Context efficiency: record turn completion with usage data
if (sessionId && data && isPlainRecord(data.message)) {
  const usage = isPlainRecord(data.message.usage) ? data.message.usage : null;
  if (usage) {
    recordTurnComplete(sessionId, {
      inputTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : 0,
      outputTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens : 0,
      cacheReadTokens:
        typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0,
      cacheCreationTokens:
        typeof usage.cache_creation_input_tokens === 'number'
          ? usage.cache_creation_input_tokens
          : 0,
    });
    recordMessage(sessionId);
  }
}
```

- [ ] **Step 4: 添加 tool call 跟踪**

在处理 `tool_use` block 的代码中（约第 177 行和第 221 行各有一处），在每次 push `chat.tool_call` 事件后，添加：

```typescript
// Context efficiency: track tool calls for turn attribution
if (sessionId) {
  recordToolCall(sessionId, typeof effective.name === 'string' ? effective.name : 'UnknownTool');
}
```

同样在 `assistantMessage.content` 循环中处理 `tool_use` block 的位置（约第 221 行）：

```typescript
// Context efficiency: track tool calls for turn attribution
if (sessionId) {
  recordToolCall(sessionId, typeof block.name === 'string' ? block.name : 'UnknownTool');
}
```

- [ ] **Step 5: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 6: Commit**

```bash
git add server/ws/adapters/index.ts
git commit -m "feat(context-efficiency): instrument WS adapter for turn/compaction data collection"
```

---

## Task 5: API Endpoints — context-efficiency routes

**Files:**

- Create: `server/routes/internal/context-efficiency.ts`
- Modify: `server/routes/internal/index.ts`

### 参考模式

仿照 `server/routes/internal/token-usage.ts`。

- [ ] **Step 1: 创建路由文件**

```typescript
/**
 * Context Efficiency API Routes
 *
 * Mounted at /api/internal/context-efficiency/
 */

import express from 'express';

import { contextEfficiencyDb } from '@server/database/context-efficiency';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ContextEfficiencyDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

const log = createLogger(import.meta.url);

// ── Trend judgment algorithm ───────────────────────────────────────────────

interface DayMetric {
  avgMessagesPerSegment: number;
  compactionsPerDay: number;
  cacheHitRate: number;
  avgInputTokensPerTurn: number;
}

function mean(arr: DayMetric[], key: keyof DayMetric): number {
  if (arr.length === 0) return 0;
  return arr.reduce((sum, item) => sum + item[key], 0) / arr.length;
}

function computeTrend(timeline: DayMetric[]): 'improving' | 'stable' | 'degrading' {
  if (timeline.length < 4) return 'stable';

  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);

  const avgFirst = mean(firstHalf, 'avgMessagesPerSegment');
  const avgSecond = mean(secondHalf, 'avgMessagesPerSegment');

  if (avgFirst === 0) return 'stable';
  const changeRate = (avgSecond - avgFirst) / avgFirst;

  if (changeRate < -0.15) return 'degrading';
  if (changeRate > 0.15) return 'improving';
  return 'stable';
}

interface DegradationSignal {
  metric: string;
  direction: 'up' | 'down';
  changePercent: number;
}

function computeDegradationSignals(timeline: DayMetric[]): DegradationSignal[] {
  if (timeline.length < 4) return [];

  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);

  const signals: DegradationSignal[] = [];

  // Input tokens per turn increase > 15%
  const avgInputFirst = mean(firstHalf, 'avgInputTokensPerTurn');
  const avgInputSecond = mean(secondHalf, 'avgInputTokensPerTurn');
  if (avgInputFirst > 0) {
    const change = (avgInputSecond - avgInputFirst) / avgInputFirst;
    if (change > 0.15) {
      signals.push({
        metric: 'inputTokensPerTurn',
        direction: 'up',
        changePercent: Math.round(change * 100),
      });
    }
  }

  // Cache hit rate decrease > 5 percentage points
  const cacheFirst = mean(firstHalf, 'cacheHitRate');
  const cacheSecond = mean(secondHalf, 'cacheHitRate');
  const cacheDiff = cacheFirst - cacheSecond;
  if (cacheDiff > 0.05) {
    signals.push({
      metric: 'cacheHitRate',
      direction: 'down',
      changePercent: Math.round(cacheDiff * 100),
    });
  }

  // Compactions per day increase > 20%
  const compFirst = mean(firstHalf, 'compactionsPerDay');
  const compSecond = mean(secondHalf, 'compactionsPerDay');
  if (compFirst > 0) {
    const change = (compSecond - compFirst) / compFirst;
    if (change > 0.2) {
      signals.push({
        metric: 'compactionsPerDay',
        direction: 'up',
        changePercent: Math.round(change * 100),
      });
    }
  }

  return signals;
}

// ── Router ─────────────────────────────────────────────────────────────────

export default function createContextEfficiencyRouter(
  dependencies: ContextEfficiencyDependencies
): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // GET /api/internal/context-efficiency/trends?days=7
  router.get('/context-efficiency/trends', localhostOnly, (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      const rows = contextEfficiencyDb.getTrends(days);

      const timeline = rows.map((row) => {
        const cacheHitRate =
          row.total_input > 0 ? row.total_cache_read / (row.total_cache_read + row.total_input) : 0;
        return {
          date: row.date,
          sessionCount: row.session_count,
          compactionCount: row.compaction_count,
          avgMessagesPerSegment: Math.round(row.avg_messages_per_segment * 10) / 10,
          avgTurnsPerSegment: Math.round(row.avg_turns_per_segment * 10) / 10,
          avgSegmentDurationSec: Math.round(row.avg_segment_duration_sec),
          avgInputTokensPerTurn: Math.round(row.avg_input_tokens_per_turn),
          avgOutputTokensPerTurn: Math.round(row.avg_output_tokens_per_turn),
          cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
          avgPreTokens: Math.round(row.avg_pre_tokens || 0),
        };
      });

      // Compute summary
      const totalSessions = new Set(rows.map((r) => r.session_count)).size
        ? rows.reduce((sum, r) => sum + r.session_count, 0)
        : 0;
      const totalCompactions = rows.reduce((sum, r) => sum + r.compaction_count, 0);
      const avgMessagesPerSegment =
        rows.length > 0
          ? rows.reduce((sum, r) => sum + r.avg_messages_per_segment, 0) / rows.length
          : 0;

      const totalCacheRead = rows.reduce((sum, r) => sum + r.total_cache_read, 0);
      const totalInput = rows.reduce((sum, r) => sum + r.total_input, 0);
      const avgCacheHitRate = totalInput > 0 ? totalCacheRead / (totalCacheRead + totalInput) : 0;

      // Prepare DayMetric array for trend judgment
      const dayMetrics: DayMetric[] = timeline.map((t) => ({
        avgMessagesPerSegment: t.avgMessagesPerSegment,
        compactionsPerDay: t.compactionCount,
        cacheHitRate: t.cacheHitRate,
        avgInputTokensPerTurn: t.avgInputTokensPerTurn,
      }));

      const trend = computeTrend(dayMetrics);
      const degradationSignals =
        trend === 'degrading' ? computeDegradationSignals(dayMetrics) : undefined;

      res.json({
        timeline,
        summary: {
          totalSessions,
          totalCompactions,
          avgMessagesPerSegment: Math.round(avgMessagesPerSegment * 10) / 10,
          avgCacheHitRate: Math.round(avgCacheHitRate * 1000) / 1000,
          trend,
          degradationSignals,
        },
      });
    } catch (err) {
      log.error('Failed to get context efficiency trends', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/context-efficiency/sessions?days=7&limit=20
  router.get('/context-efficiency/sessions', localhostOnly, (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      const limit = parseInt(req.query.limit as string) || 20;
      const rows = contextEfficiencyDb.getSessions(days, limit);

      const sessions = rows.map((row) => {
        const cacheHitRate =
          row.total_input > 0 ? row.total_cache_read / (row.total_cache_read + row.total_input) : 0;
        return {
          sessionId: row.session_id,
          projectPath: row.project_path || '',
          createdAt: row.created_at || '',
          compactionCount: row.compaction_count,
          totalTurns: row.total_turns,
          avgMessagesPerSegment: Math.round(row.avg_messages_per_segment * 10) / 10,
          avgInputTokensPerTurn: Math.round(row.avg_input_tokens_per_turn),
          cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
          totalDurationSec: Math.round(row.total_duration_sec),
        };
      });

      res.json({ sessions });
    } catch (err) {
      log.error('Failed to get context efficiency sessions', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/context-efficiency/segments/:sessionId
  router.get(
    '/context-efficiency/segments/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        const { compactions, turns } = contextEfficiencyDb.getSegments(sessionId);

        // Group turns by segment
        const turnsBySegment = new Map<number, typeof turns>();
        for (const turn of turns) {
          const seg = turn.segment_index;
          if (!turnsBySegment.has(seg)) turnsBySegment.set(seg, []);
          turnsBySegment.get(seg)!.push(turn);
        }

        const segments = compactions.map((c) => {
          const segTurns = turnsBySegment.get(c.segment_index) || [];

          // Attribution
          const fileReadTurns = segTurns.filter((t) => t.has_file_read === 1);
          const agentCallTurns = segTurns.filter((t) => t.has_agent_call === 1);
          const otherTurns = segTurns.filter(
            (t) => t.has_file_read === 0 && t.has_agent_call === 0
          );

          const sumInput = (arr: typeof segTurns) => arr.reduce((s, t) => s + t.input_tokens, 0);

          const totalInputTokens = sumInput(segTurns);
          const totalOutputTokens = segTurns.reduce((s, t) => s + t.output_tokens, 0);
          const totalCacheRead = segTurns.reduce((s, t) => s + t.cache_read_tokens, 0);

          const cacheHitRate =
            totalInputTokens > 0 ? totalCacheRead / (totalCacheRead + totalInputTokens) : 0;

          // Top 3 turns by input tokens
          const topTurns = [...segTurns]
            .sort((a, b) => b.input_tokens - a.input_tokens)
            .slice(0, 3)
            .map((t) => ({
              turnIndex: t.turn_index,
              inputTokens: t.input_tokens,
              outputTokens: t.output_tokens,
              hasFileRead: t.has_file_read === 1,
              hasAgentCall: t.has_agent_call === 1,
              toolCallCount: t.tool_call_count,
            }));

          // Find segment end time from turns or use next compaction time
          const lastTurn = segTurns[segTurns.length - 1];
          const endTime = lastTurn ? lastTurn.timestamp : c.timestamp;

          return {
            segmentIndex: c.segment_index,
            startTime: segTurns[0]?.timestamp || c.timestamp,
            endTime,
            trigger: c.trigger_type,
            preTokens: c.pre_tokens,
            messageCount: c.segment_message_count,
            turnCount: c.segment_turn_count,
            durationSec: Math.round(c.segment_duration_sec),
            totalInputTokens,
            totalOutputTokens,
            cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
            attribution: {
              fileReadTurns: fileReadTurns.length,
              fileReadTokens: sumInput(fileReadTurns),
              agentCallTurns: agentCallTurns.length,
              agentCallTokens: sumInput(agentCallTurns),
              otherTurns: otherTurns.length,
              otherTokens: sumInput(otherTurns),
            },
            topTurns,
          };
        });

        res.json({ segments });
      } catch (err) {
        log.error('Failed to get context efficiency segments', { err });
        res.status(500).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}
```

- [ ] **Step 2: 注册路由**

在 `server/routes/internal/index.ts` 中添加导入和注册。

在文件顶部 import 区添加：

```typescript
import createContextEfficiencyRouter from '@server/routes/internal/context-efficiency';
```

在 `createInternalApiRouter` 函数内，其他 router 创建语句之后添加：

```typescript
const contextEfficiencyRouter = createContextEfficiencyRouter(authDeps);
```

在 `router.use` 调用之后添加：

```typescript
router.use('/', contextEfficiencyRouter);
```

- [ ] **Step 3: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 4: Commit**

```bash
git add server/routes/internal/context-efficiency.ts server/routes/internal/index.ts
git commit -m "feat(context-efficiency): add API endpoints for trends, sessions, and segments"
```

---

## Task 6: Frontend Hook — useContextEfficiency

**Files:**

- Create: `src/hooks/useContextEfficiency.ts`

### 参考模式

仿照 `src/hooks/useObservability.ts`：60 秒 auto-refresh + countdown。

- [ ] **Step 1: 创建 hook 文件**

```typescript
import { useCallback, useEffect, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useContextEfficiency');

// ── Types ──────────────────────────────────────────────────────────────────

export interface TrendsTimeline {
  date: string;
  sessionCount: number;
  compactionCount: number;
  avgMessagesPerSegment: number;
  avgTurnsPerSegment: number;
  avgSegmentDurationSec: number;
  avgInputTokensPerTurn: number;
  avgOutputTokensPerTurn: number;
  cacheHitRate: number;
  avgPreTokens: number;
}

export interface DegradationSignal {
  metric: string;
  direction: 'up' | 'down';
  changePercent: number;
}

export interface TrendsSummary {
  totalSessions: number;
  totalCompactions: number;
  avgMessagesPerSegment: number;
  avgCacheHitRate: number;
  trend: 'improving' | 'stable' | 'degrading';
  degradationSignals?: DegradationSignal[];
}

export interface TrendsResponse {
  timeline: TrendsTimeline[];
  summary: TrendsSummary;
}

export interface SessionOverview {
  sessionId: string;
  projectPath: string;
  createdAt: string;
  compactionCount: number;
  totalTurns: number;
  avgMessagesPerSegment: number;
  avgInputTokensPerTurn: number;
  cacheHitRate: number;
  totalDurationSec: number;
}

export interface SessionsResponse {
  sessions: SessionOverview[];
}

export interface SegmentAttribution {
  fileReadTurns: number;
  fileReadTokens: number;
  agentCallTurns: number;
  agentCallTokens: number;
  otherTurns: number;
  otherTokens: number;
}

export interface SegmentTopTurn {
  turnIndex: number;
  inputTokens: number;
  outputTokens: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
  toolCallCount: number;
}

export interface SegmentDetail {
  segmentIndex: number;
  startTime: string;
  endTime: string;
  trigger: 'auto' | 'manual';
  preTokens: number | null;
  messageCount: number;
  turnCount: number;
  durationSec: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  cacheHitRate: number;
  attribution: SegmentAttribution;
  topTurns: SegmentTopTurn[];
}

export interface SegmentsResponse {
  segments: SegmentDetail[];
}

// ── Hook ───────────────────────────────────────────────────────────────────

const REFRESH_INTERVAL_S = 60;

export function useContextEfficiency(
  days: number,
  enabled: boolean
): {
  trends: TrendsResponse | null;
  sessions: SessionsResponse | null;
  isLoading: boolean;
  error: string | null;
  nextRefreshIn: number;
  refresh: () => Promise<void>;
  fetchSegments: (sessionId: string) => Promise<SegmentsResponse | null>;
} {
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [sessions, setSessions] = useState<SessionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState(0);
  const [nextRefreshIn, setNextRefreshIn] = useState(REFRESH_INTERVAL_S);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [trendsRes, sessionsRes] = await Promise.all([
        authenticatedFetch(`/api/internal/context-efficiency/trends?days=${days}`),
        authenticatedFetch(`/api/internal/context-efficiency/sessions?days=${days}&limit=20`),
      ]);

      if (!trendsRes.ok || !sessionsRes.ok) {
        throw new Error(`HTTP ${trendsRes.status}/${sessionsRes.status}`);
      }

      const trendsJson = (await trendsRes.json()) as TrendsResponse;
      const sessionsJson = (await sessionsRes.json()) as SessionsResponse;

      setTrends(trendsJson);
      setSessions(sessionsJson);
      setLastFetchedAt(Date.now());
      setNextRefreshIn(REFRESH_INTERVAL_S);
      log.debug('Context efficiency data fetched', {
        days,
        compactions: trendsJson.summary.totalCompactions,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      log.error('Failed to fetch context efficiency data', { err: msg });
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  const fetchSegments = useCallback(async (sessionId: string): Promise<SegmentsResponse | null> => {
    try {
      const res = await authenticatedFetch(
        `/api/internal/context-efficiency/segments/${sessionId}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as SegmentsResponse;
    } catch (err) {
      log.error('Failed to fetch segments', { err, sessionId });
      return null;
    }
  }, []);

  // Fetch on mount and when days/enabled changes
  useEffect(() => {
    if (!enabled) return;
    fetchData();
  }, [enabled, fetchData]);

  // Auto-refresh
  useEffect(() => {
    if (!enabled) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setInterval(fetchData, REFRESH_INTERVAL_S * 1000);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, fetchData]);

  // Countdown ticker
  useEffect(() => {
    if (!enabled || !lastFetchedAt) return;
    countdownRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - lastFetchedAt) / 1000);
      setNextRefreshIn(Math.max(0, REFRESH_INTERVAL_S - elapsed));
    }, 1000);
    return () => {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
  }, [enabled, lastFetchedAt]);

  return { trends, sessions, isLoading, error, nextRefreshIn, refresh: fetchData, fetchSegments };
}
```

- [ ] **Step 2: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useContextEfficiency.ts
git commit -m "feat(context-efficiency): add frontend data hook with auto-refresh"
```

---

## Task 7: Frontend UI — ContextTab 组件

**Files:**

- Create: `src/components/debug/ContextTab.tsx`

### 说明

这是最大的前端任务。组件结构为：

1. Time range selector（与 CostsTab 相同模式）
2. 6 个 metric cards（2 行 × 3 列）
3. Trend chart（recharts 双 Y 轴折线图）
4. Degradation diagnosis panel（条件渲染）
5. Session 表格（可点击展开 segment 归因）

- [ ] **Step 1: 创建 ContextTab 组件**

```typescript
import React, { useCallback, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';

import { useContextEfficiency } from '@/hooks/useContextEfficiency';
import { useTheme } from '@/contexts/useTheme';
import { createLogger } from '@/utils/logger';

import type {
  SegmentDetail,
  SegmentsResponse,
  SessionOverview,
} from '@/hooks/useContextEfficiency';

const log = createLogger('ContextTab');

// ── Types ──────────────────────────────────────────────────────────────────

type TimeRange = '1d' | '7d' | '30d' | 'all';

function rangeToDays(range: TimeRange): number {
  switch (range) {
    case '1d': return 1;
    case '7d': return 7;
    case '30d': return 30;
    case 'all': return 365;
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function truncateId(id: string): string {
  if (id.length <= 16) return id;
  return id.slice(0, 8) + '…' + id.slice(-4);
}

// ── Component ──────────────────────────────────────────────────────────────

const ContextTab: React.FC = () => {
  const [range, setRange] = useState<TimeRange>('7d');
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [segmentData, setSegmentData] = useState<SegmentsResponse | null>(null);
  const [segmentLoading, setSegmentLoading] = useState(false);
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  const days = rangeToDays(range);
  const { trends, sessions, isLoading, error, nextRefreshIn, refresh, fetchSegments } =
    useContextEfficiency(days, true);

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        cardBg: '#1f2937',
        red: '#ef4444',
        orange: '#f97316',
        green: '#22c55e',
        blue: '#569cd6',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        cardBg: '#f8f9fa',
        red: '#dc2626',
        orange: '#ea580c',
        green: '#16a34a',
        blue: '#2563eb',
      };

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.context.ranges.1d'), value: '1d' },
    { label: t('debug.context.ranges.7d'), value: '7d' },
    { label: t('debug.context.ranges.30d'), value: '30d' },
    { label: t('debug.context.ranges.all'), value: 'all' },
  ];

  const handleSessionClick = useCallback(
    async (sessionId: string) => {
      if (expandedSession === sessionId) {
        setExpandedSession(null);
        setSegmentData(null);
        return;
      }
      setExpandedSession(sessionId);
      setSegmentLoading(true);
      const data = await fetchSegments(sessionId);
      setSegmentData(data);
      setSegmentLoading(false);
    },
    [expandedSession, fetchSegments]
  );

  const trendColor = (trend: string) => {
    if (trend === 'degrading') return colors.red;
    if (trend === 'improving') return colors.green;
    return colors.textSecondary;
  };

  const sectionTitle: React.CSSProperties = {
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: 6,
    marginTop: 14,
  };

  const cardStyle: React.CSSProperties = {
    background: colors.cardBg,
    borderRadius: 4,
    padding: '8px 10px',
    flex: 1,
    minWidth: 0,
  };

  const summary = trends?.summary;

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Time range selector */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '6px 10px',
          borderBottom: `1px solid ${colors.border}`,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 0 }}>
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              style={{
                padding: '3px 10px',
                background: range === r.value ? '#007acc' : 'transparent',
                color: range === r.value ? '#fff' : colors.textSecondary,
                border: 'none',
                borderRadius: 2,
                cursor: 'pointer',
                fontSize: 11,
                fontFamily: 'inherit',
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
        {!isLoading && (
          <div
            style={{ marginLeft: 'auto', fontSize: 10, color: colors.textSecondary, display: 'flex', alignItems: 'center', gap: 8 }}
          >
            <span>{t('debug.context.refreshIn', { seconds: nextRefreshIn })}</span>
            <button
              onClick={refresh}
              style={{
                background: 'transparent',
                border: 'none',
                color: colors.blue,
                cursor: 'pointer',
                fontSize: 10,
                fontFamily: 'inherit',
              }}
            >
              {t('debug.context.refresh')}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '6px 10px', minHeight: 0 }}>
        {isLoading && !trends ? (
          <div style={{ color: colors.textSecondary, fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            {t('debug.context.loading')}
          </div>
        ) : error ? (
          <div style={{ color: colors.red, fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            {error}
          </div>
        ) : !summary ? (
          <div style={{ color: colors.textSecondary, fontSize: 11, padding: '20px 0', textAlign: 'center' }}>
            {t('debug.context.noData')}
          </div>
        ) : (
          <>
            {/* Metric Cards — 2 rows × 3 columns */}
            <div style={sectionTitle}>{t('debug.context.overview')}</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.msgsPerSegment')}</div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.avgMessagesPerSegment}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.compactionsTotal')}</div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.totalCompactions}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.cacheHitRate')}</div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {pct(summary.avgCacheHitRate)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.sessions')}</div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {summary.totalSessions}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.avgInputPerTurn')}</div>
                <div style={{ fontSize: 14, color: colors.text, fontWeight: 600 }}>
                  {trends?.timeline.length
                    ? fmt(
                        trends.timeline.reduce((s, t) => s + t.avgInputTokensPerTurn, 0) /
                          trends.timeline.length
                      )
                    : '0'}
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: 9, color: colors.textSecondary }}>{t('debug.context.trend')}</div>
                <div style={{ fontSize: 14, color: trendColor(summary.trend), fontWeight: 600 }}>
                  {t(`debug.context.trendValue.${summary.trend}`)}
                </div>
              </div>
            </div>

            {/* Trend Chart */}
            {trends?.timeline && trends.timeline.length >= 2 && (
              <>
                <div style={sectionTitle}>{t('debug.context.trendChart')}</div>
                <ResponsiveContainer width="100%" height={140}>
                  <LineChart
                    data={trends.timeline}
                    margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDarkMode ? '#374151' : '#e5e7eb'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 9, fill: isDarkMode ? '#6b7280' : '#9ca3af' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v: number) => pct(v)}
                      width={44}
                    />
                    <Tooltip
                      contentStyle={{
                        background: isDarkMode ? '#1f2937' : '#ffffff',
                        border: `1px solid ${isDarkMode ? '#374151' : '#d0d0d0'}`,
                        borderRadius: 4,
                        fontSize: 11,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avgMessagesPerSegment"
                      name={t('debug.context.msgsPerSegment')}
                      stroke="#569cd6"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cacheHitRate"
                      name={t('debug.context.cacheHitRate')}
                      stroke="#4ec9b0"
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avgInputTokensPerTurn"
                      name={t('debug.context.avgInputPerTurn')}
                      stroke="#ce9178"
                      strokeWidth={1}
                      strokeDasharray="4 2"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </>
            )}

            {/* Diagnosis Panel */}
            {summary.trend === 'degrading' && summary.degradationSignals && (
              <div
                style={{
                  marginTop: 12,
                  padding: '8px 10px',
                  background: isDarkMode ? '#422006' : '#fef3c7',
                  border: `1px solid ${isDarkMode ? '#92400e' : '#f59e0b'}`,
                  borderRadius: 4,
                  fontSize: 11,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4, color: colors.orange }}>
                  {t('debug.context.degradationWarning')}
                </div>
                <ul style={{ margin: 0, paddingLeft: 16 }}>
                  {summary.degradationSignals.map((sig, i) => (
                    <li key={i} style={{ color: colors.text, marginBottom: 2 }}>
                      {t(`debug.context.signal.${sig.metric}`, {
                        direction: sig.direction,
                        change: sig.changePercent,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Session Table */}
            {sessions && sessions.sessions.length > 0 && (
              <>
                <div style={sectionTitle}>{t('debug.context.sessionTable')}</div>
                <div
                  style={{
                    background: colors.cardBg,
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  {/* Header */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr',
                      padding: '4px 8px',
                      fontSize: 9,
                      color: colors.textSecondary,
                      borderBottom: `1px solid ${colors.border}`,
                    }}
                  >
                    <span>{t('debug.context.colSession')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colCompactions')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colMsgsPerSeg')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colInputPerTurn')}</span>
                    <span style={{ textAlign: 'right' }}>{t('debug.context.colCacheHit')}</span>
                  </div>
                  {/* Rows */}
                  {sessions.sessions.map((s: SessionOverview) => (
                    <React.Fragment key={s.sessionId}>
                      <div
                        onClick={() => handleSessionClick(s.sessionId)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr',
                          padding: '4px 8px',
                          fontSize: 11,
                          cursor: 'pointer',
                          borderBottom:
                            expandedSession === s.sessionId
                              ? 'none'
                              : `1px solid ${colors.border}`,
                          background:
                            expandedSession === s.sessionId
                              ? isDarkMode
                                ? '#374151'
                                : '#e5e7eb'
                              : 'transparent',
                        }}
                      >
                        <span style={{ color: colors.blue, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {truncateId(s.sessionId)}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {s.compactionCount}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {s.avgMessagesPerSegment}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {fmt(s.avgInputTokensPerTurn)}
                        </span>
                        <span style={{ textAlign: 'right', color: colors.text }}>
                          {pct(s.cacheHitRate)}
                        </span>
                      </div>
                      {/* Expanded segment detail */}
                      {expandedSession === s.sessionId && (
                        <div
                          style={{
                            padding: '6px 12px 8px',
                            borderBottom: `1px solid ${colors.border}`,
                            background: isDarkMode ? '#374151' : '#e5e7eb',
                          }}
                        >
                          {segmentLoading ? (
                            <div style={{ fontSize: 10, color: colors.textSecondary }}>
                              {t('debug.context.loading')}
                            </div>
                          ) : segmentData?.segments.length === 0 ? (
                            <div style={{ fontSize: 10, color: colors.textSecondary }}>
                              {t('debug.context.noSegments')}
                            </div>
                          ) : (
                            segmentData?.segments.map((seg: SegmentDetail) => (
                              <div
                                key={seg.segmentIndex}
                                style={{
                                  marginBottom: 6,
                                  fontSize: 10,
                                  color: colors.text,
                                }}
                              >
                                <div style={{ fontWeight: 600, marginBottom: 2 }}>
                                  Segment #{seg.segmentIndex}: {seg.turnCount} turns, {seg.messageCount} messages
                                </div>
                                <div style={{ paddingLeft: 12, color: colors.textSecondary }}>
                                  {t('debug.context.fileRead')}: {seg.attribution.fileReadTurns} turns
                                  ({seg.attribution.fileReadTokens > 0 && seg.totalInputTokens > 0
                                    ? Math.round(
                                        (seg.attribution.fileReadTokens / seg.totalInputTokens) * 100
                                      )
                                    : 0}
                                  % tokens)
                                </div>
                                <div style={{ paddingLeft: 12, color: colors.textSecondary }}>
                                  {t('debug.context.agentCall')}: {seg.attribution.agentCallTurns} turns
                                  ({seg.attribution.agentCallTokens > 0 && seg.totalInputTokens > 0
                                    ? Math.round(
                                        (seg.attribution.agentCallTokens / seg.totalInputTokens) * 100
                                      )
                                    : 0}
                                  % tokens)
                                </div>
                                {seg.topTurns.length > 0 && (
                                  <div style={{ paddingLeft: 12, color: colors.textSecondary, marginTop: 2 }}>
                                    Top turn: #{seg.topTurns[0].turnIndex} — {fmt(seg.topTurns[0].inputTokens)} input
                                    {seg.topTurns[0].hasFileRead ? ' (file read)' : ''}
                                    {seg.topTurns[0].hasAgentCall ? ' (agent)' : ''}
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ContextTab;
```

- [ ] **Step 2: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add src/components/debug/ContextTab.tsx
git commit -m "feat(context-efficiency): add ContextTab component with trend chart and session attribution"
```

---

## Task 8: i18n — 添加中英文翻译键

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

- [ ] **Step 1: 添加英文翻译**

在 `src/i18n/locales/en/chat.json` 的 `debug` 对象内（`tabs` 旁边），添加 `context` 键对应 Tab 标签的翻译。首先在 `debug.tabs` 对象中添加：

```json
"context": "Context"
```

然后在 `debug` 对象下添加 `context` 子对象（与 `memory`, `costs` 等同级）：

```json
"context": {
  "ranges": {
    "1d": "Today",
    "7d": "7 Days",
    "30d": "30 Days",
    "all": "All"
  },
  "refreshIn": "Refresh in {{seconds}}s",
  "refresh": "Refresh",
  "loading": "Loading...",
  "noData": "No compaction data yet",
  "overview": "OVERVIEW",
  "msgsPerSegment": "Msgs/Segment",
  "compactionsTotal": "Compactions",
  "cacheHitRate": "Cache Hit Rate",
  "sessions": "Sessions",
  "avgInputPerTurn": "Input/Turn",
  "trend": "Trend",
  "trendValue": {
    "improving": "Improving",
    "stable": "Stable",
    "degrading": "Degrading"
  },
  "trendChart": "TREND",
  "degradationWarning": "Context efficiency is declining. Possible causes:",
  "signal": {
    "inputTokensPerTurn": "Avg input tokens/turn {{direction}} {{change}}%",
    "cacheHitRate": "Cache hit rate {{direction}} {{change}} pp",
    "compactionsPerDay": "Compactions/day {{direction}} {{change}}%"
  },
  "sessionTable": "SESSIONS BY COMPACTION FREQUENCY",
  "colSession": "Session",
  "colCompactions": "Compactions",
  "colMsgsPerSeg": "Msgs/Seg",
  "colInputPerTurn": "Input/Turn",
  "colCacheHit": "Cache Hit",
  "noSegments": "No segment data",
  "fileRead": "File Read",
  "agentCall": "Agent Call"
}
```

- [ ] **Step 2: 添加中文翻译**

在 `src/i18n/locales/zh-CN/chat.json` 对应位置添加。首先在 `debug.tabs` 中添加：

```json
"context": "上下文"
```

然后添加 `debug.context` 子对象：

```json
"context": {
  "ranges": {
    "1d": "今天",
    "7d": "7天",
    "30d": "30天",
    "all": "全部"
  },
  "refreshIn": "{{seconds}}秒后刷新",
  "refresh": "刷新",
  "loading": "加载中...",
  "noData": "暂无压缩数据",
  "overview": "概览",
  "msgsPerSegment": "消息/段",
  "compactionsTotal": "压缩次数",
  "cacheHitRate": "缓存命中率",
  "sessions": "会话数",
  "avgInputPerTurn": "输入/轮",
  "trend": "趋势",
  "trendValue": {
    "improving": "改善中",
    "stable": "稳定",
    "degrading": "下降中"
  },
  "trendChart": "趋势",
  "degradationWarning": "上下文效率近期下降，可能原因：",
  "signal": {
    "inputTokensPerTurn": "平均每轮 input tokens {{direction}} {{change}}%",
    "cacheHitRate": "缓存命中率 {{direction}} {{change}} 个百分点",
    "compactionsPerDay": "每日压缩次数 {{direction}} {{change}}%"
  },
  "sessionTable": "按压缩频率排序的会话",
  "colSession": "会话",
  "colCompactions": "压缩",
  "colMsgsPerSeg": "消息/段",
  "colInputPerTurn": "输入/轮",
  "colCacheHit": "缓存命中",
  "noSegments": "无段数据",
  "fileRead": "文件读取",
  "agentCall": "Agent 调用"
}
```

- [ ] **Step 3: 验证 JSON 格式**

```bash
node -e "JSON.parse(require('fs').readFileSync('src/i18n/locales/en/chat.json', 'utf8'))" && echo "EN OK"
node -e "JSON.parse(require('fs').readFileSync('src/i18n/locales/zh-CN/chat.json', 'utf8'))" && echo "ZH OK"
```

- [ ] **Step 4: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat(context-efficiency): add i18n keys for Context tab (en + zh-CN)"
```

---

## Task 9: Tab 注册 — 在 MemoryDebugWindow 中注册 Context Tab

**Files:**

- Modify: `src/components/debug/MemoryDebugWindow.tsx`

- [ ] **Step 1: 添加导入**

在文件顶部 import 区（约第 6 行，`CostsTab` 导入之后）添加：

```typescript
import ContextTab from '@/components/debug/ContextTab';
```

- [ ] **Step 2: 扩展 TabId 类型**

将第 20 行的 TabId 类型定义从：

```typescript
type TabId = 'memory' | 'gc' | 'listeners' | 'stress' | 'dev' | 'costs';
```

改为：

```typescript
type TabId = 'memory' | 'gc' | 'listeners' | 'stress' | 'dev' | 'costs' | 'context';
```

- [ ] **Step 3: 添加到 TAB_IDS 数组**

将第 26 行的 TAB_IDS 从：

```typescript
const TAB_IDS: TabId[] = ['dev', 'memory', 'gc', 'listeners', 'stress', 'costs'];
```

改为：

```typescript
const TAB_IDS: TabId[] = ['dev', 'memory', 'gc', 'listeners', 'stress', 'costs', 'context'];
```

- [ ] **Step 4: 添加 tab label**

在第 73 行的 `tabLabels` record 中添加：

```typescript
    context: t('debug.tabs.context'),
```

- [ ] **Step 5: 渲染 ContextTab 组件**

在 `{tab === 'costs' && <CostsTab />}` 行（约第 390 行）之后添加：

```typescript
          {tab === 'context' && <ContextTab />}
```

- [ ] **Step 6: 运行类型检查和 lint**

```bash
npm run check
```

- [ ] **Step 7: Commit**

```bash
git add src/components/debug/MemoryDebugWindow.tsx
git commit -m "feat(context-efficiency): register Context tab in Debug panel"
```

---

## Task 10: 历史回填脚本

**Files:**

- Create: `scripts/backfill-context-metrics.ts`

### 说明

一次性脚本，解析现有 session 的 JSONL 文件，从 `compact_boundary` 条目和 assistant 消息的 `usage` 对象中提取数据，写入 `compaction_events` 和 `turn_metrics` 表。

此任务可与 Task 5-9 并行实现，只依赖 Task 1（表结构）和 Task 2（DB access layer）。

- [ ] **Step 1: 创建回填脚本**

```typescript
#!/usr/bin/env npx tsx
/**
 * Backfill Context Metrics
 *
 * One-time script to populate compaction_events and turn_metrics tables
 * from historical session JSONL files.
 *
 * Usage: npx tsx scripts/backfill-context-metrics.ts
 *
 * NOTE: Run with dev server stopped, or rely on SQLite WAL mode for concurrent access.
 */

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import os from 'os';

import { contextEfficiencyDb } from '../server/database/context-efficiency';
import type {
  CompactionEventInsert,
  TurnMetricInsert,
} from '../server/database/context-efficiency';

// ── Helpers ────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function findSessionDirs(): string[] {
  const claudeDir = path.join(os.homedir(), '.claude', 'projects');
  const dirs: string[] = [];

  if (!fs.existsSync(claudeDir)) {
    console.log(`No .claude/projects directory found at ${claudeDir}`);
    return dirs;
  }

  // Walk project directories to find session JSONL files
  const projects = fs.readdirSync(claudeDir, { withFileTypes: true });
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const sessionsDir = path.join(claudeDir, project.name, 'sessions');
    if (!fs.existsSync(sessionsDir)) continue;

    const sessions = fs.readdirSync(sessionsDir, { withFileTypes: true });
    for (const session of sessions) {
      if (!session.isDirectory()) continue;
      const jsonlPath = path.join(sessionsDir, session.name);
      dirs.push(jsonlPath);
    }
  }

  return dirs;
}

interface ParsedSession {
  sessionId: string;
  compactions: CompactionEventInsert[];
  turns: TurnMetricInsert[];
}

async function parseSessionJsonl(sessionDir: string): Promise<ParsedSession | null> {
  const mainJsonl = path.join(sessionDir, 'main.jsonl');
  if (!fs.existsSync(mainJsonl)) return null;

  const sessionId = path.basename(sessionDir);
  const compactions: CompactionEventInsert[] = [];
  const turns: TurnMetricInsert[] = [];

  let segmentIndex = 0;
  let turnIndex = 0;
  let segmentStartTime = 0;
  let segmentMessageCount = 0;
  let segmentTurnCount = 0;
  let cumulativeInput = 0;
  let cumulativeOutput = 0;
  let cumulativeCacheRead = 0;
  let cumulativeCacheCreation = 0;

  const rl = readline.createInterface({
    input: fs.createReadStream(mainJsonl),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;

    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }

    if (!isRecord(entry)) continue;

    const entryType = entry.type;
    const timestamp =
      typeof entry.timestamp === 'string' ? new Date(entry.timestamp).getTime() : Date.now();

    if (segmentStartTime === 0) segmentStartTime = timestamp;

    // Detect compact_boundary
    if (entryType === 'summary' && entry.isCompactSummary === true) {
      const preTokens =
        isRecord(entry.compactMetadata) && typeof entry.compactMetadata.preTokens === 'number'
          ? entry.compactMetadata.preTokens
          : null;

      const durationSec = (timestamp - segmentStartTime) / 1000;

      compactions.push({
        sessionId,
        segmentIndex,
        triggerType: 'auto',
        preTokens,
        segmentMessageCount,
        segmentTurnCount,
        segmentDurationSec: durationSec > 0 ? durationSec : 0,
        cumulativeInputTokens: cumulativeInput,
        cumulativeOutputTokens: cumulativeOutput,
        cumulativeCacheReadTokens: cumulativeCacheRead,
        cumulativeCacheCreationTokens: cumulativeCacheCreation,
      });

      segmentIndex++;
      segmentStartTime = timestamp;
      segmentMessageCount = 0;
      segmentTurnCount = 0;
    }

    // Detect assistant messages with usage
    if (entryType === 'assistant') {
      segmentMessageCount++;

      const message = isRecord(entry.message) ? entry.message : null;
      const usage = message && isRecord(message.usage) ? message.usage : null;

      if (usage) {
        const inputTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens : 0;
        const outputTokens = typeof usage.output_tokens === 'number' ? usage.output_tokens : 0;
        const cacheReadTokens =
          typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0;
        const cacheCreationTokens =
          typeof usage.cache_creation_input_tokens === 'number'
            ? usage.cache_creation_input_tokens
            : 0;

        // Check for file-read and agent tool uses in content blocks
        let hasFileRead = false;
        let hasAgentCall = false;
        let toolCallCount = 0;

        if (Array.isArray(message?.content)) {
          for (const block of message.content as unknown[]) {
            if (isRecord(block) && block.type === 'tool_use') {
              toolCallCount++;
              const toolName = typeof block.name === 'string' ? block.name : '';
              if (['Read', 'Glob', 'Grep'].includes(toolName)) hasFileRead = true;
              if (toolName === 'Agent') hasAgentCall = true;
            }
          }
        }

        cumulativeInput += inputTokens;
        cumulativeOutput += outputTokens;
        cumulativeCacheRead += cacheReadTokens;
        cumulativeCacheCreation += cacheCreationTokens;

        turns.push({
          sessionId,
          segmentIndex,
          turnIndex,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheCreationTokens,
          toolCallCount,
          hasFileRead,
          hasAgentCall,
        });

        turnIndex++;
        segmentTurnCount++;
      }
    }

    // Count user messages
    if (entryType === 'human' || entryType === 'user') {
      segmentMessageCount++;
    }
  }

  if (compactions.length === 0 && turns.length === 0) return null;

  return { sessionId, compactions, turns };
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('Backfill Context Metrics — Starting');

  const sessionDirs = findSessionDirs();
  console.log(`Found ${sessionDirs.length} session directories`);

  let totalCompactions = 0;
  let totalTurns = 0;
  let processedSessions = 0;

  for (const dir of sessionDirs) {
    const result = await parseSessionJsonl(dir);
    if (!result) continue;

    if (result.compactions.length > 0) {
      contextEfficiencyDb.insertCompactionEventBatch(result.compactions);
      totalCompactions += result.compactions.length;
    }

    if (result.turns.length > 0) {
      contextEfficiencyDb.insertTurnMetricBatch(result.turns);
      totalTurns += result.turns.length;
    }

    processedSessions++;
    if (processedSessions % 50 === 0) {
      console.log(`  Processed ${processedSessions}/${sessionDirs.length} sessions...`);
    }
  }

  console.log(`\nBackfill complete:`);
  console.log(`  Sessions processed: ${processedSessions}`);
  console.log(`  Compaction events: ${totalCompactions}`);
  console.log(`  Turn metrics: ${totalTurns}`);
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
```

- [ ] **Step 2: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add scripts/backfill-context-metrics.ts
git commit -m "feat(context-efficiency): add historical backfill script for JSONL parsing"
```

---

## Task 11: 数据清理集成 — Session 删除时级联清理

**Files:**

- Modify: `server/index/api-routes.ts`（session 删除路由中）

### 说明

当 session 被删除时，需要清理对应的 `compaction_events` 和 `turn_metrics` 记录。

- [ ] **Step 1: 添加导入**

在 `server/index/api-routes.ts` 顶部添加：

```typescript
import { contextEfficiencyDb } from '@server/database/context-efficiency';
```

- [ ] **Step 2: 在 session 删除逻辑中添加清理**

在 session 删除路由的 app-session 清理部分（约在 `messageIndexDb.deleteSessionIndex(sessionId!)` 行之后、knowledge 清理 try block 之前），添加：

```typescript
// Clean up context efficiency metrics
try {
  contextEfficiencyDb.deleteSession(sessionId!);
} catch (cleanupErr) {
  log.warn('[API] Failed to clean up context efficiency metrics:', { err: cleanupErr });
}
```

- [ ] **Step 3: 验证 TypeScript 编译**

```bash
npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 4: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(context-efficiency): cascade delete metrics on session removal"
```

---

## Task 12: 最终验证

- [ ] **Step 1: 全量类型检查和 lint**

```bash
npm run check
```

修复所有报错。

- [ ] **Step 2: 在浏览器中测试**

1. 打开 Debug 面板（底部工具栏）
2. 点击 "Context"（或 "上下文"）tab
3. 确认看到 time range selector 和 "暂无压缩数据" 占位符（如果没有历史数据）
4. 如果有历史数据（运行过 backfill），确认 metric cards、趋势图和 session 表格正确渲染
5. 点击 session 行，确认展开显示 segment 归因
6. 切换中英文，确认所有文案正确

- [ ] **Step 3: 最终 commit**

```bash
git add -A
git commit -m "feat(context-efficiency): final verification and cleanup"
```
