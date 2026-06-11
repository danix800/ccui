---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-archaeology-agent-design.md
---

# Knowledge Archaeology Agent — Design

**Date**: 2026-04-10
**Branch**: feature/decentralized-memory
**Priority**: P2 (extraction hooks) + P3 (extraction metrics)

---

## Goal

Design a knowledge extraction system that reviews completed conversation sessions, identifies reusable knowledge, and stores it in the knowledge store with appropriate deduplication and conflict handling.

---

## Key Definitions

### What Is Knowledge Extraction?

Identifying **cross-session reusable information** from conversation records and structuring it into knowledge store entries.

### Two Extraction Modes

| Mode            | Mechanism                                                              | Status          |
| --------------- | ---------------------------------------------------------------------- | --------------- |
| **Realtime**    | Agent proactively calls knowledge store tools during conversation      | Already exists  |
| **Archaeology** | Offline Agent reviews completed sessions, deeply analyzes and extracts | **This design** |

Realtime extraction relies on the Agent's in-context awareness. Archaeology extraction provides systematic, thorough coverage of conversations that the Agent may have missed.

### What To Extract

| Category       | Examples                                                      |
| -------------- | ------------------------------------------------------------- |
| **Gotcha**     | Pitfalls, traps, counter-intuitive behaviors                  |
| **Preference** | User's coding style, tool choices, workflow preferences       |
| **Decision**   | Architectural/technical decisions with rationale              |
| **Pattern**    | Recurring code patterns, workflow patterns                    |
| **Fact**       | Project-specific technical facts, configurations, constraints |

### What NOT To Extract

- Transient content (intermediate debugging state)
- General programming knowledge (Agent already knows)
- Over-specific implementation details (line numbers, temp variable names)
- Content already in **AGENT.md / CLAUDE.md** (project instructions)
- Content already in **MEMORY.md** (auto memory provider)
- Content in **user-maintained notebooks** or other memory providers
- Information other providers already "know" — avoid redundancy across memory sources

### Conflict Resolution Strategy

**Low-confidence coexistence with natural attrition.**

When newly extracted knowledge contradicts an existing entry:

- New knowledge is written with **low initial confidence** (e.g., 0.3-0.5)
- Existing knowledge is **not modified**
- The feedback loop (injection → usage → human/agent feedback) naturally promotes the correct version and demotes the wrong one
- No manual intervention required unless both remain contested

---

## Architecture

### Agent Type

Claude Code session Agent — runs as a regular session, uses MCP tools to access data and write results.

### Trigger

**Phase 1: Manual** — User clicks a button in the UI to trigger archaeology for specific sessions or time ranges.

**Phase 2: AI Master auto-scheduling** — AI Master periodically checks for unprocessed sessions and spawns archaeology sessions.

### Data Flow

```
┌─────────────────┐    MCP Tools    ┌──────────────────────┐
│  Archaeology     │◄──────────────►│  Server API          │
│  Agent           │                │  /archaeology/*      │
│  (Claude Code    │                ├──────────────────────┤
│   Session)       │                │  extraction_progress │
│                  │                │  table               │
│  1. Get pending  │                ├──────────────────────┤
│  2. Read messages│                │  Session messages    │
│  3. Analyze      │                │  (provider-agnostic) │
│  4. Dedup check  │                ├──────────────────────┤
│  5. Write entries│                │  knowledge_entries   │
│  6. Mark done    │                │  knowledge_events    │
└─────────────────┘                └──────────────────────┘
```

### Turn-Based Progress Tracking

Sessions are not one-shot — users can resume at any time. Archaeology tracks progress **per-turn**, not per-session.

- Record `processed_up_to` (message index) for each session
- On re-scan, only process messages after `processed_up_to`
- This allows incremental extraction as sessions grow

### Provider Abstraction

Archaeology Agent accesses session data through **server APIs**, not by reading JSONL files directly. This decouples from the underlying provider implementation (Claude Code CLI, Cursor, Codex, etc.).

---

## Database Schema

### New Table: `extraction_progress`

```sql
CREATE TABLE IF NOT EXISTS extraction_progress (
  session_id TEXT NOT NULL,
  project_name TEXT NOT NULL,
  processed_up_to INTEGER NOT NULL DEFAULT 0,
  total_messages INTEGER DEFAULT 0,
  last_processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  extracted_count INTEGER DEFAULT 0,
  skipped_count INTEGER DEFAULT 0,
  PRIMARY KEY (session_id)
);

CREATE INDEX IF NOT EXISTS idx_ep_project ON extraction_progress(project_name);
CREATE INDEX IF NOT EXISTS idx_ep_last ON extraction_progress(last_processed_at);
```

### Event Recording

Each extraction run records a `knowledge_events` row:

```typescript
recordEvent({
  eventType: 'extraction_archaeology',
  sessionId: targetSessionId,
  extractionMethod: 'archaeology',
  injectedCount: extractedCount,
  metadata: {
    processedUpTo: messageIndex,
    extractedCount: 3,
    skippedCount: 12,
    newEntryIds: ['id1', 'id2', 'id3'],
    dedupMatchCount: 1,
  },
});
```

---

## API Design

### REST Endpoints

```
GET  /api/internal/knowledge/archaeology/pending?projectName=...&limit=20
     → Returns sessions with unprocessed turns

Response:
{
  sessions: [
    {
      sessionId: string,
      projectName: string,
      totalMessages: number,
      processedUpTo: number,
      unprocessedCount: number,
      lastProcessedAt: string | null,   // null = never processed
      lastActivityAt: string,
    }
  ]
}


GET  /api/internal/knowledge/archaeology/sessions/:sessionId/unprocessed?projectName=...
     → Returns unprocessed messages for a session (from processed_up_to onward)

Response:
{
  sessionId: string,
  projectName: string,
  processedUpTo: number,
  messages: [
    {
      index: number,
      role: 'human' | 'assistant',
      content: string,
      timestamp: string,
      toolUse?: [{ tool: string, input: object, output: string }],
    }
  ]
}


POST /api/internal/knowledge/archaeology/sessions/:sessionId/mark-processed
     → Marks extraction progress

Body:
{
  projectName: string,
  processedUpTo: number,
  extractedCount: number,
  skippedCount: number,
}
```

### MCP Tools

```
archaeology_get_pending_sessions(projectName?: string, limit?: number)
  → Wraps GET /archaeology/pending

archaeology_get_unprocessed_messages(sessionId: string, projectName: string)
  → Wraps GET /archaeology/sessions/:id/unprocessed

archaeology_mark_processed(sessionId: string, projectName: string, processedUpTo: number, extractedCount: number)
  → Wraps POST /archaeology/sessions/:id/mark-processed
```

---

## Archaeology Agent Workflow

### Step 1: Get Pending Sessions

```
Call archaeology_get_pending_sessions()
→ Returns list of sessions with unprocessed messages
→ Prioritize: most recent first, or most messages first
```

### Step 2: Process Each Session

For each session:

```
1. Call archaeology_get_unprocessed_messages(sessionId)
2. Analyze messages for extractable knowledge:
   - Scan for gotchas, preferences, decisions, patterns, facts
   - Skip trivial exchanges (greetings, simple confirmations)
   - Focus on: problem-solution pairs, explicit preferences, architectural decisions
3. For each candidate knowledge item:
   a. Search existing knowledge store for duplicates/conflicts
   b. If duplicate → skip, log dedup
   c. If conflict → write with low confidence (0.3-0.5)
   d. If new → write with moderate confidence (0.5-0.7)
4. Call archaeology_mark_processed(sessionId, processedUpTo, extractedCount)
```

### Step 3: Report

After processing all sessions, output a summary:

- Sessions processed: N
- Knowledge extracted: M entries
- Duplicates skipped: K
- Conflicts found: J

---

## Agent Prompt Template

The archaeology session is created with a structured prompt:

```
## Goal
You are a Knowledge Archaeologist. Your job is to review completed conversation
sessions and extract reusable knowledge into the knowledge store.

## Available Tools
- archaeology_get_pending_sessions() — get sessions to process
- archaeology_get_unprocessed_messages(sessionId, projectName) — get unprocessed messages
- archaeology_mark_processed(sessionId, projectName, processedUpTo, extractedCount) — mark progress
- knowledge store tools (search, create) — standard knowledge store operations

## Extraction Guidelines

### What to extract:
- Gotchas: bugs found, traps, counter-intuitive behavior
- Preferences: user's coding style, tool choices, workflow preferences
- Decisions: architectural or technical decisions with rationale
- Patterns: recurring code patterns, workflow patterns
- Facts: project-specific technical facts, configurations

### What NOT to extract:
- Temporary debugging state
- General programming knowledge
- Over-specific details (line numbers, temp variables)
- Content already in AGENT.md, CLAUDE.md, or MEMORY.md
- Content from other memory providers

### Deduplication:
Before creating any entry, search the knowledge store for similar content.
If a match exists, skip it. If it partially overlaps, consider whether the
new content adds value.

### Conflict handling:
If the new knowledge contradicts an existing entry, create the new entry
with low confidence (0.3-0.5). Do NOT modify the existing entry. The
feedback loop will naturally resolve the conflict over time.

### Quality bar:
Only extract knowledge that would genuinely help a future session working
on a similar task. Ask: "Would I want to know this if I were starting a
new session in this project?"

## Process
1. Call archaeology_get_pending_sessions() to find work
2. For each session, get unprocessed messages
3. Analyze and extract knowledge
4. Mark progress after each session
5. Report summary when done
```

---

## UI Integration (Phase 1: Manual Trigger)

Add to FloatingMemory or a dedicated UI element:

- "考古" / "Archaeology" button in the knowledge management UI
- Click → shows pending session count → confirm → creates archaeology session
- Progress visible via session list in the UI

---

## Extraction Quality Metrics (P3)

Once extraction events are being recorded, the observability API extends with:

```typescript
extraction: {
  totalExtracted: number,           // Total entries extracted by archaeology
  dedupHitRate: number,             // % of candidates that matched existing entries
  survivalRate30d: number,          // % of extracted entries still active after 30 days
  citationRate: number,             // % of extracted entries that got injected into sessions
  avgInitialConfidence: number,     // Average confidence at extraction time
  avgCurrentConfidence: number,     // Average confidence now (shows feedback impact)
}
```

These metrics are computed from `knowledge_events` (type `extraction_archaeology`) joined with `knowledge_entries`.

---

## Implementation Priority

| Phase   | Scope                                    | Dependencies    |
| ------- | ---------------------------------------- | --------------- |
| **P2a** | `extraction_progress` table + migration  | P0 (done)       |
| **P2b** | Archaeology REST API endpoints           | P2a             |
| **P2c** | Archaeology MCP tools                    | P2b             |
| **P2d** | Agent prompt template + session creation | P2c             |
| **P2e** | UI trigger button (manual)               | P2d             |
| **P3**  | Extraction metrics in observability API  | P2a + P1 (done) |
