---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-28
updated: 2026-04-28
archived_from: docs/context-metrics-adaptation.md
---

# Context Metrics Adaptation Plan

How to evolve the existing metrics system to measure, compare, and validate context optimizations.

---

## Current Metrics System Inventory

The existing system tracks context efficiency through:

### Database Tables

- **`compaction_events`** — per-segment compaction lifecycle (trigger_type, pre_tokens, segment stats, cumulative tokens)
- **`turn_metrics`** — per-turn granular data (input/output/cache tokens, tool_call_count, has_file_read, has_agent_call)
- **`token_usage_daily`** — permanent daily cost aggregation

### Collection Layer (`server/services/context-tracking.ts`)

- In-memory state machine: SegmentState, PendingCompaction, TurnToolState
- Two-phase compaction capture (start snapshot → end finalize)
- Resume-safe index recovery from DB

### API Layer (`server/routes/internal/context-efficiency.ts`)

- GET `/trends` — daily timeline with degradation signals
- GET `/sessions` — top sessions by compaction frequency
- GET `/segments/:sessionId` — per-segment attribution breakdown

### Frontend (`src/components/debug/ContextTab.tsx`)

- Overview cards (6 metrics), trend chart (3 lines), degradation warnings, session table with expandable segments

---

## Gaps Identified for Context Optimization

| Gap                                  | Why It Matters                           | Required Change                                        |
| ------------------------------------ | ---------------------------------------- | ------------------------------------------------------ |
| No tool result size tracking         | Can't measure optimization impact        | Add `tool_result_bytes` to turn_metrics                |
| No per-tool-type token attribution   | Can't isolate Read vs Bash vs MCP cost   | Add `tool_type_breakdown` JSON column                  |
| No `clear_tool_uses` event tracking  | Can't measure API-native clearing impact | Track `context_management.applied_edits` from response |
| No before/after comparison framework | Can't A/B test optimizations             | Add `optimization_config` column to sessions           |
| No Read file size distribution       | Can't identify heavy-hitter patterns     | Log file sizes in tool_call events                     |
| Boolean `has_file_read` insufficient | Need count + cumulative size             | Change to `file_read_count` + `file_read_total_bytes`  |
| No hook execution tracking           | Can't measure PostToolUse hook impact    | Log hook transformations                               |

---

## Metrics Adaptation Plan

### Phase 1: Measurement Foundation (Before Any Optimization)

1. **Extend `turn_metrics` table**:
   - Add `tool_result_total_bytes INTEGER DEFAULT 0` — sum of all tool result sizes in turn
   - Add `largest_tool_result_bytes INTEGER DEFAULT 0` — single largest result
   - Add `file_read_count INTEGER DEFAULT 0` — number of Read calls (not just boolean)
   - Add `mcp_result_bytes INTEGER DEFAULT 0` — MCP-specific result sizes

2. **Extend `context-tracking.ts` TurnToolState**:
   - Track `toolResultBytes` per tool invocation
   - Track `largestResultBytes`
   - Track per-tool-type byte counts

3. **Add `context_management_events` table**:

   ```sql
   CREATE TABLE IF NOT EXISTS context_management_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     session_id TEXT NOT NULL,
     turn_index INTEGER NOT NULL,
     timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
     edit_type TEXT NOT NULL,       -- 'clear_tool_uses_20250919' | 'compact_20260112'
     tokens_cleared INTEGER,        -- from applied_edits response
     tool_uses_cleared INTEGER,     -- count of cleared results
     trigger_tokens INTEGER         -- input_tokens at trigger time
   );
   ```

4. **Add baseline snapshot script**:
   - Run before enabling any optimization
   - Captures 7-day baseline of: avg tool_result_bytes/turn, Read size P50/P90/P99, compaction frequency
   - Stores as named baseline in DB for comparison

### Phase 2: Comparison Framework

5. **Add `optimization_experiments` table**:

   ```sql
   CREATE TABLE IF NOT EXISTS optimization_experiments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     description TEXT,
     config_json TEXT NOT NULL,     -- serialized optimization config
     started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     ended_at DATETIME,
     status TEXT DEFAULT 'active'   -- active | completed | aborted
   );
   ```

6. **Link sessions to experiments**:
   - Add `experiment_id INTEGER` column to session tracking
   - Allow A/B comparison: sessions with vs without optimization

7. **API endpoint: GET `/context-efficiency/comparison`**:
   - Compare metrics between baseline and experiment period
   - Report: tool_result_bytes reduction %, compaction frequency change, cache hit rate impact

### Phase 3: Dashboard Enhancement

8. **New chart: Tool Result Size Distribution**:
   - Histogram: result sizes by tool type (Read/Bash/MCP)
   - Time series: avg/P90 result size over days

9. **New metric card: Context Management Events**:
   - cleared_tokens/day, clear frequency, most-cleared tools

10. **Optimization impact panel**:
    - Before/after comparison visualization
    - Experiment selector dropdown
    - Key metrics delta (compaction rate, avg turn size, cache hit rate)
