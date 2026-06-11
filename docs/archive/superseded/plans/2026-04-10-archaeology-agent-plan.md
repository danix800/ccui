---
kind: plan
status: done
owner: dingfei
created: 2026-04-10
updated: 2026-04-10
archived_from: docs/plans/2026-04-10-archaeology-agent-plan.md
---

# Knowledge Archaeology Agent Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the backend infrastructure (DB, API, MCP tools) for the knowledge archaeology agent — an offline session reviewer that extracts reusable knowledge from completed conversations.

**Architecture:** New `extraction_progress` table tracks per-session extraction state (turn-based). Three REST endpoints under `/api/internal/knowledge/archaeology/` expose pending sessions, unprocessed messages, and progress marking. Three MCP tools wrap these endpoints for agent consumption. The message reading uses `MessageService.getMessages()` for provider abstraction.

**Tech Stack:** SQLite (better-sqlite3), Express router, MCP tool definitions, existing knowledge store APIs.

**Design Doc:** `docs/plans/2026-04-10-archaeology-agent-design.md`

---

## Task 1: Database — `extraction_progress` Table

**Files:**

- Modify: `server/database/connection.ts` (add migration in `runMigrations()`)
- Modify: `server/database/knowledge.ts` (add data access methods)

**Step 1: Add table migration to `connection.ts`**

In `runMigrations()`, after the `knowledge_config` table creation block, add:

```typescript
// ── extraction_progress table ──
const hasExtractionProgress = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='extraction_progress'")
  .all();

if (hasExtractionProgress.length === 0) {
  log.info('Running migration: Creating extraction_progress table');
  db.exec(`
    CREATE TABLE IF NOT EXISTS extraction_progress (
      session_id TEXT NOT NULL PRIMARY KEY,
      project_name TEXT NOT NULL,
      processed_up_to INTEGER NOT NULL DEFAULT 0,
      total_messages INTEGER DEFAULT 0,
      last_processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      extracted_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ep_project ON extraction_progress(project_name);
    CREATE INDEX IF NOT EXISTS idx_ep_last ON extraction_progress(last_processed_at);
  `);
}
```

**Step 2: Add data access methods to `knowledge.ts`**

Add a new exported object `extractionProgressDb` at the bottom of the file:

```typescript
// ============================================================================
// Extraction Progress (Archaeology Agent)
// ============================================================================

export const extractionProgressDb = {
  /**
   * Get or create extraction progress for a session.
   */
  getProgress(sessionId: string): ExtractionProgress | null {
    return db
      .prepare('SELECT * FROM extraction_progress WHERE session_id = ?')
      .get(sessionId) as ExtractionProgress | null;
  },

  /**
   * List sessions with unprocessed messages.
   * Joins with available session data to find sessions where
   * total_messages > processed_up_to (or sessions not yet in the table).
   */
  getPendingSessions(projectName: string, limit: number = 20): ExtractionProgress[] {
    return db
      .prepare(
        `SELECT * FROM extraction_progress
         WHERE project_name = ? AND processed_up_to < total_messages
         ORDER BY last_processed_at ASC
         LIMIT ?`
      )
      .all(projectName, limit) as ExtractionProgress[];
  },

  /**
   * Upsert extraction progress for a session.
   */
  upsertProgress(
    sessionId: string,
    projectName: string,
    processedUpTo: number,
    totalMessages: number,
    extractedCount: number,
    skippedCount: number
  ): void {
    db.prepare(
      `INSERT INTO extraction_progress
         (session_id, project_name, processed_up_to, total_messages,
          last_processed_at, extracted_count, skipped_count)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         processed_up_to = excluded.processed_up_to,
         total_messages = excluded.total_messages,
         last_processed_at = CURRENT_TIMESTAMP,
         extracted_count = extraction_progress.extracted_count + excluded.extracted_count,
         skipped_count = extraction_progress.skipped_count + excluded.skipped_count`
    ).run(sessionId, projectName, processedUpTo, totalMessages, extractedCount, skippedCount);
  },

  /**
   * Register a session for archaeology tracking (called when session data is discovered).
   * Only inserts if no row exists yet.
   */
  registerSession(sessionId: string, projectName: string, totalMessages: number): void {
    db.prepare(
      `INSERT OR IGNORE INTO extraction_progress
         (session_id, project_name, processed_up_to, total_messages, extracted_count, skipped_count)
       VALUES (?, ?, 0, ?, 0, 0)`
    ).run(sessionId, projectName, totalMessages);
  },

  /**
   * Update total_messages for a session (when session grows).
   */
  updateTotalMessages(sessionId: string, totalMessages: number): void {
    db.prepare('UPDATE extraction_progress SET total_messages = ? WHERE session_id = ?').run(
      totalMessages,
      sessionId
    );
  },
};
```

And the type near the top of the file (after `KnowledgeEntry` interface):

```typescript
export interface ExtractionProgress {
  session_id: string;
  project_name: string;
  processed_up_to: number;
  total_messages: number;
  last_processed_at: string;
  extracted_count: number;
  skipped_count: number;
}
```

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS (no new type errors from these changes)

**Step 4: Commit**

```bash
git add server/database/connection.ts server/database/knowledge.ts
git commit -m "feat: add extraction_progress table and data access layer"
```

---

## Task 2: REST API — Archaeology Endpoints

**Files:**

- Create: `server/routes/internal/archaeology.ts`
- Modify: `server/routes/internal/index.ts` (mount router)

**Step 1: Create the archaeology route file**

```typescript
import express from 'express';

import { extractionProgressDb } from '@server/database/knowledge';
import { messageService } from '@server/services/message-service';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ArchaeologyDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createArchaeologyRouter(dependencies: ArchaeologyDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();
  const log = createLogger(import.meta.url);

  // ──────────────────────────────────────────────────────────────────────────
  // GET /api/internal/knowledge/archaeology/pending
  // Returns sessions with unprocessed turns for archaeology extraction.
  // ──────────────────────────────────────────────────────────────────────────
  router.get(
    '/knowledge/archaeology/pending',
    localhostOnly,
    (req: Request, res: Response): void => {
      const { projectName, limit } = req.query;

      if (!projectName || typeof projectName !== 'string') {
        res.status(400).json({ error: 'projectName query parameter is required' });
        return;
      }

      try {
        const sessions = extractionProgressDb.getPendingSessions(
          projectName,
          limit ? parseInt(limit as string) : 20
        );

        res.json({
          success: true,
          sessions: sessions.map((s) => ({
            sessionId: s.session_id,
            projectName: s.project_name,
            totalMessages: s.total_messages,
            processedUpTo: s.processed_up_to,
            unprocessedCount: s.total_messages - s.processed_up_to,
            lastProcessedAt: s.last_processed_at,
          })),
        });
      } catch (error) {
        log.error('Archaeology: pending sessions error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // GET /api/internal/knowledge/archaeology/sessions/:sessionId/unprocessed
  // Returns unprocessed messages for a session (from processed_up_to onward).
  // ──────────────────────────────────────────────────────────────────────────
  router.get(
    '/knowledge/archaeology/sessions/:sessionId/unprocessed',
    localhostOnly,
    async (req: Request, res: Response): Promise<void> => {
      const { sessionId } = req.params;
      const { projectName } = req.query;

      if (!projectName || typeof projectName !== 'string') {
        res.status(400).json({ error: 'projectName query parameter is required' });
        return;
      }

      try {
        const progress = extractionProgressDb.getProgress(sessionId);
        const offset = progress?.processed_up_to ?? 0;

        // Use MessageService for provider-agnostic message access
        const result = await messageService.getMessages(sessionId, {
          projectName,
          offset,
          limit: null, // all remaining messages
        });

        res.json({
          success: true,
          sessionId,
          projectName,
          processedUpTo: offset,
          messages: result.messages,
          total: result.total,
        });
      } catch (error) {
        log.error('Archaeology: unprocessed messages error', { err: error, sessionId });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // POST /api/internal/knowledge/archaeology/sessions/:sessionId/mark-processed
  // Marks extraction progress for a session.
  // ──────────────────────────────────────────────────────────────────────────
  router.post(
    '/knowledge/archaeology/sessions/:sessionId/mark-processed',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { sessionId } = req.params;
      const { projectName, processedUpTo, extractedCount, skippedCount } = req.body;

      if (!projectName || processedUpTo === undefined) {
        res.status(400).json({ error: 'projectName and processedUpTo are required' });
        return;
      }

      try {
        // Get total messages to store alongside progress
        const existing = extractionProgressDb.getProgress(sessionId);
        const totalMessages = existing?.total_messages ?? processedUpTo;

        extractionProgressDb.upsertProgress(
          sessionId,
          projectName,
          processedUpTo,
          totalMessages,
          extractedCount ?? 0,
          skippedCount ?? 0
        );

        log.info('Archaeology: marked progress', {
          sessionId,
          processedUpTo,
          extractedCount,
          skippedCount,
        });

        res.json({
          success: true,
          sessionId,
          processedUpTo,
        });
      } catch (error) {
        log.error('Archaeology: mark-processed error', { err: error, sessionId });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // POST /api/internal/knowledge/archaeology/register
  // Register sessions for archaeology tracking (batch).
  // Called when discovering sessions that should be tracked.
  // ──────────────────────────────────────────────────────────────────────────
  router.post(
    '/knowledge/archaeology/register',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { sessions } = req.body;

      if (!Array.isArray(sessions)) {
        res.status(400).json({ error: 'sessions array is required' });
        return;
      }

      try {
        let registered = 0;
        for (const s of sessions) {
          if (s.sessionId && s.projectName) {
            extractionProgressDb.registerSession(s.sessionId, s.projectName, s.totalMessages ?? 0);
            registered++;
          }
        }

        log.info('Archaeology: registered sessions', { count: registered });
        res.json({ success: true, registered });
      } catch (error) {
        log.error('Archaeology: register error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
```

**Step 2: Mount the router in `index.ts`**

In `server/routes/internal/index.ts`, add the import and mount:

```typescript
// Add import:
import createArchaeologyRouter from '@server/routes/internal/archaeology';

// In createInternalApiRouter(), after knowledgeRouter:
const archaeologyRouter = createArchaeologyRouter(extendedDependencies);
router.use('/', archaeologyRouter);
```

**Step 3: Verify `messageService` is exported**

Check `server/services/message-service.ts` — it should export a singleton `messageService`. If it's a class export, use the existing instance.

**Step 4: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 5: Commit**

```bash
git add server/routes/internal/archaeology.ts server/routes/internal/index.ts
git commit -m "feat: add archaeology REST API endpoints"
```

---

## Task 3: MCP Tools — Archaeology Tools

**Files:**

- Determine MCP tool registration pattern (check `server/claude-sdk/` or `server/mcp/`)
- Add archaeology tool definitions

> **Note to implementer:** The MCP tool registration pattern needs investigation. The codebase uses `@anthropic-ai/claude-agent-sdk` with MCP server config in `server/claude-sdk/mcp-config.ts`. Tools may be defined as a separate MCP server or integrated into the existing knowledge MCP tools. Check how existing knowledge tools (`knowledge_search`, `knowledge_create`, etc.) are defined and follow the same pattern.

**Step 1: Find existing knowledge MCP tool definitions**

Search for files containing knowledge tool definitions:

```bash
grep -r "knowledge_search\|knowledge_create\|knowledge_store" server/ --include="*.ts" -l
```

Follow the same registration pattern for three new tools:

```typescript
// Tool 1: archaeology_get_pending_sessions
{
  name: 'archaeology_get_pending_sessions',
  description: 'Get sessions with unprocessed messages for knowledge archaeology extraction. Returns sessions that have new conversation turns not yet analyzed for knowledge extraction.',
  inputSchema: {
    type: 'object',
    properties: {
      projectName: {
        type: 'string',
        description: 'Project name to filter sessions (encoded project path)',
      },
      limit: {
        type: 'number',
        description: 'Maximum number of sessions to return (default: 20)',
      },
    },
  },
  handler: async (input) => {
    const res = await fetch(`${serverUrl}/api/internal/knowledge/archaeology/pending?projectName=${encodeURIComponent(input.projectName)}&limit=${input.limit ?? 20}`);
    return await res.json();
  },
}

// Tool 2: archaeology_get_unprocessed_messages
{
  name: 'archaeology_get_unprocessed_messages',
  description: 'Get unprocessed messages from a session for knowledge extraction. Returns messages from the last processed position onward.',
  inputSchema: {
    type: 'object',
    properties: {
      sessionId: { type: 'string', description: 'Session ID to read messages from' },
      projectName: { type: 'string', description: 'Project name (encoded project path)' },
    },
    required: ['sessionId', 'projectName'],
  },
  handler: async (input) => {
    const res = await fetch(`${serverUrl}/api/internal/knowledge/archaeology/sessions/${input.sessionId}/unprocessed?projectName=${encodeURIComponent(input.projectName)}`);
    return await res.json();
  },
}

// Tool 3: archaeology_mark_processed
{
  name: 'archaeology_mark_processed',
  description: 'Mark extraction progress for a session after processing its messages.',
  inputSchema: {
    type: 'object',
    properties: {
      sessionId: { type: 'string', description: 'Session ID that was processed' },
      projectName: { type: 'string', description: 'Project name (encoded project path)' },
      processedUpTo: { type: 'number', description: 'Message index up to which processing is complete' },
      extractedCount: { type: 'number', description: 'Number of knowledge entries extracted' },
    },
    required: ['sessionId', 'projectName', 'processedUpTo'],
  },
  handler: async (input) => {
    const res = await fetch(`${serverUrl}/api/internal/knowledge/archaeology/sessions/${input.sessionId}/mark-processed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectName: input.projectName,
        processedUpTo: input.processedUpTo,
        extractedCount: input.extractedCount ?? 0,
        skippedCount: 0,
      }),
    });
    return await res.json();
  },
}
```

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add <mcp-tool-files>
git commit -m "feat: add archaeology MCP tools for agent consumption"
```

---

## Task 4: Agent Prompt Template

**Files:**

- Create: `server/templates/archaeology-agent-prompt.md`

> **Note to implementer:** This is a prompt template that will be used when creating archaeology sessions (either manually via UI or automatically via AI Master). It lives alongside the existing `server/templates/ai-master-agent.md`.

**Step 1: Create the prompt template**

```markdown
## Goal

You are a Knowledge Archaeologist. Your job is to review completed conversation sessions and extract reusable knowledge into the knowledge store.

## Available Tools

- `archaeology_get_pending_sessions(projectName?, limit?)` — get sessions with unprocessed messages
- `archaeology_get_unprocessed_messages(sessionId, projectName)` — get unprocessed messages from a session
- `archaeology_mark_processed(sessionId, projectName, processedUpTo, extractedCount)` — mark extraction progress
- `knowledge_search(query)` — search existing knowledge entries (for dedup checking)
- `knowledge_create(content, category, ...)` — create new knowledge entries

## Extraction Guidelines

### What to extract:

| Category       | Examples                                                      |
| -------------- | ------------------------------------------------------------- |
| **gotcha**     | Bugs found, traps, counter-intuitive behavior                 |
| **preference** | User's coding style, tool choices, workflow preferences       |
| **decision**   | Architectural or technical decisions with rationale           |
| **pattern**    | Recurring code patterns, workflow patterns                    |
| **fact**       | Project-specific technical facts, configurations, constraints |

### What NOT to extract:

- Temporary debugging state (intermediate logs, trial-and-error)
- General programming knowledge (you already know this)
- Over-specific details (line numbers, temporary variable names)
- Content already in AGENT.md, CLAUDE.md, or MEMORY.md
- Content from other memory providers or user-maintained notebooks
- Session-specific context that won't help future sessions

### Deduplication:

Before creating any entry, **search the knowledge store** for similar content.

- If a match exists with the same meaning → skip, do not create
- If it partially overlaps → consider whether the new content adds genuine value
- If the existing entry is more specific or more general → skip unless the difference is meaningful

### Conflict handling:

If new knowledge contradicts an existing entry:

- Create the new entry with **low confidence (0.3-0.5)**
- Do NOT modify or deprecate the existing entry
- The feedback loop will naturally resolve conflicts over time

### Quality bar:

Only extract knowledge that would genuinely help a future session working on a similar task. Ask yourself: **"Would I want to know this if I were starting a new session in this project?"**

If the answer is "maybe" — skip it. Only extract clear, actionable knowledge.

## Process

1. Call `archaeology_get_pending_sessions()` to find sessions with unprocessed messages
2. For each session (process up to 5 per run):
   a. Call `archaeology_get_unprocessed_messages(sessionId, projectName)`
   b. Read through messages carefully, looking for extractable knowledge
   c. For each candidate:
   - Search existing knowledge store for duplicates
   - If unique and valuable → create entry with `sourceType: 'extraction'`
   - Set confidence: 0.5-0.7 for clear knowledge, 0.3-0.5 for uncertain
     d. Call `archaeology_mark_processed(sessionId, projectName, processedUpTo, extractedCount)`
3. After processing all sessions, output a summary report

## Summary Report Format
```

## Archaeology Report

**Sessions processed:** N
**Knowledge extracted:** M entries
**Duplicates skipped:** K
**Messages analyzed:** J

### Extracted Entries:

- [category] "brief description" (confidence: X.X)
- ...

```

```

**Step 2: Commit**

```bash
git add server/templates/archaeology-agent-prompt.md
git commit -m "feat: add archaeology agent prompt template"
```

---

## Task 5: Tests — Extraction Progress DB + API

**Files:**

- Modify: `server/__tests__/knowledge.test.ts` (add extraction progress tests)

**Step 1: Add `extraction_progress` table to test schema**

In the test setup's `beforeAll` or the schema creation block, add:

```typescript
db.exec(`
  CREATE TABLE IF NOT EXISTS extraction_progress (
    session_id TEXT NOT NULL PRIMARY KEY,
    project_name TEXT NOT NULL,
    processed_up_to INTEGER NOT NULL DEFAULT 0,
    total_messages INTEGER DEFAULT 0,
    last_processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    extracted_count INTEGER DEFAULT 0,
    skipped_count INTEGER DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_ep_project ON extraction_progress(project_name);
  CREATE INDEX IF NOT EXISTS idx_ep_last ON extraction_progress(last_processed_at);
`);
```

**Step 2: Add test cases for `extractionProgressDb`**

```typescript
describe('Layer 2: Extraction Progress (Archaeology)', () => {
  beforeEach(() => {
    db.exec('DELETE FROM extraction_progress');
  });

  test('EP-01: registerSession creates initial progress row', () => {
    extractionProgressDb.registerSession('session-1', 'test-project', 50);
    const progress = extractionProgressDb.getProgress('session-1');
    expect(progress).not.toBeNull();
    expect(progress!.session_id).toBe('session-1');
    expect(progress!.project_name).toBe('test-project');
    expect(progress!.processed_up_to).toBe(0);
    expect(progress!.total_messages).toBe(50);
    expect(progress!.extracted_count).toBe(0);
  });

  test('EP-02: registerSession is idempotent (INSERT OR IGNORE)', () => {
    extractionProgressDb.registerSession('session-1', 'test-project', 50);
    extractionProgressDb.registerSession('session-1', 'test-project', 100);
    const progress = extractionProgressDb.getProgress('session-1');
    expect(progress!.total_messages).toBe(50); // first insert wins
  });

  test('EP-03: upsertProgress updates existing row with cumulative counts', () => {
    extractionProgressDb.registerSession('session-1', 'test-project', 50);
    extractionProgressDb.upsertProgress('session-1', 'test-project', 20, 50, 3, 15);
    const p1 = extractionProgressDb.getProgress('session-1');
    expect(p1!.processed_up_to).toBe(20);
    expect(p1!.extracted_count).toBe(3);

    // Second upsert — counts should accumulate
    extractionProgressDb.upsertProgress('session-1', 'test-project', 40, 50, 2, 8);
    const p2 = extractionProgressDb.getProgress('session-1');
    expect(p2!.processed_up_to).toBe(40);
    expect(p2!.extracted_count).toBe(5); // 3 + 2
    expect(p2!.skipped_count).toBe(23); // 15 + 8
  });

  test('EP-04: getPendingSessions returns only sessions with unprocessed messages', () => {
    extractionProgressDb.registerSession('s1', 'proj', 50);
    extractionProgressDb.registerSession('s2', 'proj', 30);
    extractionProgressDb.upsertProgress('s1', 'proj', 50, 50, 5, 10); // fully processed

    const pending = extractionProgressDb.getPendingSessions('proj');
    expect(pending).toHaveLength(1);
    expect(pending[0].session_id).toBe('s2');
  });

  test('EP-05: getPendingSessions filters by projectName', () => {
    extractionProgressDb.registerSession('s1', 'proj-a', 50);
    extractionProgressDb.registerSession('s2', 'proj-b', 30);

    const pendingA = extractionProgressDb.getPendingSessions('proj-a');
    expect(pendingA).toHaveLength(1);
    expect(pendingA[0].session_id).toBe('s1');
  });

  test('EP-06: updateTotalMessages updates message count', () => {
    extractionProgressDb.registerSession('s1', 'proj', 50);
    extractionProgressDb.updateTotalMessages('s1', 80);
    const progress = extractionProgressDb.getProgress('s1');
    expect(progress!.total_messages).toBe(80);
  });

  test('EP-07: getProgress returns null for unknown session', () => {
    const progress = extractionProgressDb.getProgress('nonexistent');
    expect(progress).toBeNull();
  });
});
```

**Step 3: Run tests**

Run: `npm test -- --testPathPattern=knowledge`
Expected: All EP-xx tests PASS

**Step 4: Commit**

```bash
git add server/__tests__/knowledge.test.ts
git commit -m "test: add extraction progress unit tests"
```

---

## Task 6: Run Full Quality Check

**Step 1: Run all quality checks**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

**Step 2: Fix any issues found**

If there are lint/format issues in new files, run:

```bash
npm run lint:fix
npm run format
```

**Step 3: Commit fixes if needed**

```bash
git add -A
git commit -m "fix: address lint and format issues in archaeology code"
```

---

## Summary

| Task | Scope                  | Key Files                                                                  |
| ---- | ---------------------- | -------------------------------------------------------------------------- |
| 1    | DB table + data access | `server/database/connection.ts`, `server/database/knowledge.ts`            |
| 2    | REST API (4 endpoints) | `server/routes/internal/archaeology.ts`, `server/routes/internal/index.ts` |
| 3    | MCP tools (3 tools)    | TBD — follow existing knowledge MCP pattern                                |
| 4    | Agent prompt template  | `server/templates/archaeology-agent-prompt.md`                             |
| 5    | Unit tests             | `server/__tests__/knowledge.test.ts`                                       |
| 6    | Quality check          | Full `npm run check`                                                       |

**Out of scope (future tasks):**

- P2e: UI trigger button in FloatingMemory (requires frontend work)
- P3: Extraction quality metrics in observability API
- AI Master auto-scheduling integration
