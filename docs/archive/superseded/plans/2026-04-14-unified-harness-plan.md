---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-unified-harness-plan.md
---

# Unified Harness Engineering Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a unified harness module (`server/harness/`) that consolidates feature list tracking, completion/evaluation artifact storage, role-based session injection, and observability into a single module with SQLite storage and MCP tool interface.

**Architecture:** All harness data stored in SQLite (3 tables). Agents interact exclusively through MCP tools → REST API → SQLite. `create_session` detects `<role>` tags in `initial_message` and injects role-specific prompts from Markdown template files. No server-side orchestration logic — all "intelligence" lives in session prompts.

**Tech Stack:** TypeScript (server), Python (MCP tools), SQLite (better-sqlite3), Express (REST API), httpx (MCP→REST)

---

## Task 1: Define Harness Types

**Files:**

- Create: `shared/types/harness.ts`

**Step 1: Create type definitions**

```typescript
// shared/types/harness.ts

// ── Feature List ──

export type FeatureStatus = 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';

export interface FeatureItem {
  id: string;
  featureListId: string;
  seq: number;
  name: string;
  description: string | null;
  status: FeatureStatus;
  acceptanceCriteria: string | null;
  notes: string | null;
  completedAt: string | null;
}

export interface FeatureList {
  id: string;
  sessionId: string;
  projectPath: string | null;
  createdAt: string;
  items: FeatureItem[];
}

export interface FeatureStats {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  blocked: number;
  skipped: number;
}

// ── Harness Artifacts ──

export type ArtifactType = 'completion' | 'evaluation';
export type Recommendation = 'approve' | 'require_fix' | 'human_review';

export interface HarnessArtifact {
  id: string;
  sessionId: string;
  type: ArtifactType;
  relatedSessionId: string | null;
  featureListId: string | null;
  payload: CompletionPayload | EvaluationPayload;
  recommendation: Recommendation | null;
  createdAt: string;
}

// ── Payload Types (stored as JSON in harness_artifacts.payload) ──

export interface CompletionPayload {
  taskDescription: string;
  acceptanceCriteria: string[];
  status: 'completed' | 'failed';
  selfEvaluation: {
    eslint: 'pass' | 'fail';
    typecheck: 'pass' | 'fail';
    test: 'pass' | 'fail';
  };
  artifacts: string[];
  knownIssues: string[];
}

export interface EvaluationPayload {
  generatorSessionId: string;
  overall: 'pass' | 'fail';
  phase1: {
    status: 'pass' | 'fail';
    details: {
      eslint: { status: 'pass' | 'fail'; errors: string[] };
      typecheck: { status: 'pass' | 'fail'; errors: string[] };
      test: { status: 'pass' | 'fail'; total: number; passed: number; failed: number };
    };
  };
  phase2: {
    status: 'pass' | 'fail';
    issues: EvaluatorIssue[];
  };
  phase3: {
    status: 'not_triggered' | 'completed';
    findings: EvaluatorIssue[];
  };
  summary: string;
}

export interface EvaluatorIssue {
  severity: 'high' | 'medium' | 'low';
  category: string;
  file: string;
  line: number;
  description: string;
  suggestion: string;
}

// ── Role Injection ──

export type HarnessRole = 'generator' | 'evaluator';
```

**Step 2: Verify types compile**

Run: `npx tsc --noEmit shared/types/harness.ts`
Expected: PASS (no errors)

**Step 3: Commit**

```bash
git add shared/types/harness.ts
git commit -m "feat(harness): define unified harness type definitions"
```

---

## Task 2: Add Database Schema

**Files:**

- Modify: `server/database/init.sql` (append new tables at end)

**Step 1: Append harness tables to init.sql**

Add the following at the end of `server/database/init.sql`:

```sql
-- ══════════════════════════════════════════════════════════════
-- Harness Engineering Tables
-- ══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS feature_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    project_path TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS feature_items (
    id TEXT PRIMARY KEY,
    feature_list_id TEXT NOT NULL REFERENCES feature_lists(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'pending',
    acceptance_criteria TEXT,
    notes TEXT,
    completed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_feature_items_list ON feature_items(feature_list_id);
CREATE INDEX IF NOT EXISTS idx_feature_items_status ON feature_items(status);

CREATE TABLE IF NOT EXISTS harness_artifacts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    related_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    payload TEXT NOT NULL,
    recommendation TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_harness_artifacts_session ON harness_artifacts(session_id);
CREATE INDEX IF NOT EXISTS idx_harness_artifacts_type ON harness_artifacts(type);
```

**Step 2: Verify server starts with new schema**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add server/database/init.sql
git commit -m "feat(harness): add feature_lists, feature_items, harness_artifacts tables"
```

---

## Task 3: Implement Database CRUD Module

**Files:**

- Create: `server/harness/database/harness-db.ts`
- Modify: `server/database/db.ts` (add re-export)

**Step 1: Create the CRUD module**

Follow the pattern from `server/database/orchestration.ts`:

```typescript
// server/harness/database/harness-db.ts
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type {
  FeatureItem,
  FeatureList,
  FeatureStats,
  FeatureStatus,
  HarnessArtifact,
  ArtifactType,
  Recommendation,
} from '@shared/types/harness';

const log = createLogger(import.meta.url);

// ── Database row interfaces ──

interface FeatureListRow {
  id: string;
  session_id: string;
  project_path: string | null;
  created_at: string;
}

interface FeatureItemRow {
  id: string;
  feature_list_id: string;
  seq: number;
  name: string;
  description: string | null;
  status: string;
  acceptance_criteria: string | null;
  notes: string | null;
  completed_at: string | null;
}

interface ArtifactRow {
  id: string;
  session_id: string;
  type: string;
  related_session_id: string | null;
  feature_list_id: string | null;
  payload: string;
  recommendation: string | null;
  created_at: string;
}

interface CountRow {
  status: string;
  count: number;
}

interface RunResult {
  changes: number;
}

// ── Converters ──

function toFeatureItem(row: FeatureItemRow): FeatureItem {
  return {
    id: row.id,
    featureListId: row.feature_list_id,
    seq: row.seq,
    name: row.name,
    description: row.description,
    status: row.status as FeatureStatus,
    acceptanceCriteria: row.acceptance_criteria,
    notes: row.notes,
    completedAt: row.completed_at,
  };
}

function toHarnessArtifact(row: ArtifactRow): HarnessArtifact {
  return {
    id: row.id,
    sessionId: row.session_id,
    type: row.type as ArtifactType,
    relatedSessionId: row.related_session_id,
    featureListId: row.feature_list_id,
    payload: JSON.parse(row.payload),
    recommendation: row.recommendation as Recommendation | null,
    createdAt: row.created_at,
  };
}

// ── Feature List operations ──

export interface CreateFeatureListInput {
  id: string;
  sessionId: string;
  projectPath?: string | null;
  features: Array<{
    name: string;
    description?: string;
    acceptanceCriteria?: string;
  }>;
}

export interface UpdateFeatureInput {
  status: FeatureStatus;
  notes?: string | null;
}

export const harnessDb = {
  // ── Feature Lists ──

  createFeatureList(input: CreateFeatureListInput): FeatureList {
    const { id, sessionId, projectPath = null, features } = input;

    const insertList = db.prepare(
      'INSERT INTO feature_lists (id, session_id, project_path) VALUES (?, ?, ?)'
    );
    const insertItem = db.prepare(
      'INSERT INTO feature_items (id, feature_list_id, seq, name, description, acceptance_criteria) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const transaction = db.transaction(() => {
      insertList.run(id, sessionId, projectPath);
      const items: FeatureItem[] = [];
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        const itemId = `${id}-${i + 1}`;
        insertItem.run(
          itemId,
          id,
          i + 1,
          f.name,
          f.description || null,
          f.acceptanceCriteria || null
        );
        items.push({
          id: itemId,
          featureListId: id,
          seq: i + 1,
          name: f.name,
          description: f.description || null,
          status: 'pending',
          acceptanceCriteria: f.acceptanceCriteria || null,
          notes: null,
          completedAt: null,
        });
      }
      return items;
    });

    const items = transaction();
    log.info('feature list created', { id, sessionId, itemCount: items.length });

    return {
      id,
      sessionId,
      projectPath,
      createdAt: new Date().toISOString(),
      items,
    };
  },

  getFeatureList(listId: string, statusFilter?: FeatureStatus): FeatureList | undefined {
    const listRow = db.prepare('SELECT * FROM feature_lists WHERE id = ?').get(listId) as
      | FeatureListRow
      | undefined;
    if (!listRow) return undefined;

    let itemRows: FeatureItemRow[];
    if (statusFilter) {
      itemRows = db
        .prepare(
          'SELECT * FROM feature_items WHERE feature_list_id = ? AND status = ? ORDER BY seq'
        )
        .all(listId, statusFilter) as FeatureItemRow[];
    } else {
      itemRows = db
        .prepare('SELECT * FROM feature_items WHERE feature_list_id = ? ORDER BY seq')
        .all(listId) as FeatureItemRow[];
    }

    return {
      id: listRow.id,
      sessionId: listRow.session_id,
      projectPath: listRow.project_path,
      createdAt: listRow.created_at,
      items: itemRows.map(toFeatureItem),
    };
  },

  getFeatureListBySession(sessionId: string): FeatureList | undefined {
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE session_id = ?')
      .get(sessionId) as FeatureListRow | undefined;
    if (!listRow) return undefined;
    return this.getFeatureList(listRow.id);
  },

  updateFeature(featureId: string, input: UpdateFeatureInput): boolean {
    const completedAt = input.status === 'completed' ? new Date().toISOString() : null;
    const stmt = db.prepare(
      'UPDATE feature_items SET status = ?, notes = COALESCE(?, notes), completed_at = COALESCE(?, completed_at) WHERE id = ?'
    );
    const result = stmt.run(input.status, input.notes || null, completedAt, featureId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature updated', { featureId, status: input.status });
    }
    return result.changes > 0;
  },

  getFeatureStats(listId: string): FeatureStats {
    const rows = db
      .prepare(
        'SELECT status, COUNT(*) as count FROM feature_items WHERE feature_list_id = ? GROUP BY status'
      )
      .all(listId) as CountRow[];

    const stats: FeatureStats = {
      total: 0,
      pending: 0,
      inProgress: 0,
      completed: 0,
      blocked: 0,
      skipped: 0,
    };
    for (const row of rows) {
      stats.total += row.count;
      switch (row.status) {
        case 'pending':
          stats.pending = row.count;
          break;
        case 'in_progress':
          stats.inProgress = row.count;
          break;
        case 'completed':
          stats.completed = row.count;
          break;
        case 'blocked':
          stats.blocked = row.count;
          break;
        case 'skipped':
          stats.skipped = row.count;
          break;
      }
    }
    return stats;
  },

  // ── Harness Artifacts ──

  createArtifact(
    id: string,
    sessionId: string,
    type: ArtifactType,
    payload: unknown,
    options: {
      relatedSessionId?: string | null;
      featureListId?: string | null;
      recommendation?: Recommendation | null;
    } = {}
  ): HarnessArtifact {
    const { relatedSessionId = null, featureListId = null, recommendation = null } = options;
    const payloadJson = JSON.stringify(payload);

    db.prepare(
      'INSERT INTO harness_artifacts (id, session_id, type, related_session_id, feature_list_id, payload, recommendation) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, sessionId, type, relatedSessionId, featureListId, payloadJson, recommendation);

    log.info('artifact created', { id, sessionId, type, recommendation });

    return {
      id,
      sessionId,
      type,
      relatedSessionId,
      featureListId,
      payload: JSON.parse(payloadJson),
      recommendation,
      createdAt: new Date().toISOString(),
    };
  },

  getArtifact(id: string): HarnessArtifact | undefined {
    const row = db.prepare('SELECT * FROM harness_artifacts WHERE id = ?').get(id) as
      | ArtifactRow
      | undefined;
    return row ? toHarnessArtifact(row) : undefined;
  },

  getArtifactsBySession(sessionId: string, type?: ArtifactType): HarnessArtifact[] {
    let rows: ArtifactRow[];
    if (type) {
      rows = db
        .prepare(
          'SELECT * FROM harness_artifacts WHERE session_id = ? AND type = ? ORDER BY created_at DESC'
        )
        .all(sessionId, type) as ArtifactRow[];
    } else {
      rows = db
        .prepare('SELECT * FROM harness_artifacts WHERE session_id = ? ORDER BY created_at DESC')
        .all(sessionId) as ArtifactRow[];
    }
    return rows.map(toHarnessArtifact);
  },

  getArtifactByRelatedSession(
    relatedSessionId: string,
    type?: ArtifactType
  ): HarnessArtifact | undefined {
    let row: ArtifactRow | undefined;
    if (type) {
      row = db
        .prepare(
          'SELECT * FROM harness_artifacts WHERE related_session_id = ? AND type = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId, type) as ArtifactRow | undefined;
    } else {
      row = db
        .prepare(
          'SELECT * FROM harness_artifacts WHERE related_session_id = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId) as ArtifactRow | undefined;
    }
    return row ? toHarnessArtifact(row) : undefined;
  },
};
```

**Step 2: Add re-export in db.ts**

Add to `server/database/db.ts`:

```typescript
export { harnessDb } from '@server/harness/database/harness-db';
export type {
  CreateFeatureListInput,
  UpdateFeatureInput,
} from '@server/harness/database/harness-db';
```

**Step 3: Verify compilation**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/harness/database/harness-db.ts server/database/db.ts
git commit -m "feat(harness): implement unified CRUD module for features and artifacts"
```

---

## Task 4: Implement REST API Routes

**Files:**

- Create: `server/harness/routes/harness.ts`
- Modify: `server/routes/internal/index.ts` (mount the new router)

**Step 1: Create the harness router**

```typescript
// server/harness/routes/harness.ts
import express from 'express';
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router, NextFunction } from 'express';

const log = createLogger(import.meta.url);

interface HarnessDependencies {
  localhostOnly: (req: Request, res: Response, next: NextFunction) => void;
}

export default function createHarnessRouter(dependencies: HarnessDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // ── Feature Lists ──

  // POST /harness/feature-lists
  router.post(
    '/harness/feature-lists',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id, sessionId, projectPath, features } = req.body;
        if (!id || !sessionId || !features || !Array.isArray(features)) {
          return res.status(400).json({ error: 'id, sessionId, and features[] are required' });
        }
        const list = harnessDb.createFeatureList({ id, sessionId, projectPath, features });
        res.status(201).json({ success: true, data: list });
      } catch (error) {
        log.error('create feature list error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/feature-lists/:id
  router.get('/harness/feature-lists/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const status = req.query.status as string | undefined;
      const list = harnessDb.getFeatureList(id, status as never);
      if (!list) return res.status(404).json({ error: 'Feature list not found' });
      res.json({ success: true, data: list });
    } catch (error) {
      log.error('get feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/by-session/:sessionId
  router.get(
    '/harness/feature-lists/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const list = harnessDb.getFeatureListBySession(req.params.sessionId);
        if (!list) return res.status(404).json({ error: 'Feature list not found for session' });
        res.json({ success: true, data: list });
      } catch (error) {
        log.error('get feature list by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // PUT /harness/feature-items/:featureId
  router.put(
    '/harness/feature-items/:featureId',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { status, notes } = req.body;
        if (!status) return res.status(400).json({ error: 'status is required' });
        const updated = harnessDb.updateFeature(featureId, { status, notes });
        if (!updated) return res.status(404).json({ error: 'Feature item not found' });
        res.json({ success: true });
      } catch (error) {
        log.error('update feature error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/feature-lists/:id/stats
  router.get('/harness/feature-lists/:id/stats', localhostOnly, (req: Request, res: Response) => {
    try {
      const stats = harnessDb.getFeatureStats(req.params.id);
      res.json({ success: true, data: stats });
    } catch (error) {
      log.error('get feature stats error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Harness Artifacts ──

  // POST /harness/artifacts
  router.post(
    '/harness/artifacts',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id, sessionId, type, payload, relatedSessionId, featureListId, recommendation } =
          req.body;
        if (!id || !sessionId || !type || !payload) {
          return res.status(400).json({ error: 'id, sessionId, type, and payload are required' });
        }
        const artifact = harnessDb.createArtifact(id, sessionId, type, payload, {
          relatedSessionId,
          featureListId,
          recommendation,
        });
        res.status(201).json({ success: true, data: artifact });
      } catch (error) {
        log.error('create artifact error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/artifacts/:id
  router.get('/harness/artifacts/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const artifact = harnessDb.getArtifact(req.params.id);
      if (!artifact) return res.status(404).json({ error: 'Artifact not found' });
      res.json({ success: true, data: artifact });
    } catch (error) {
      log.error('get artifact error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/artifacts/by-session/:sessionId
  router.get(
    '/harness/artifacts/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const artifacts = harnessDb.getArtifactsBySession(req.params.sessionId, type as never);
        res.json({ success: true, data: artifacts });
      } catch (error) {
        log.error('get artifacts by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/artifacts/by-related/:relatedSessionId
  router.get(
    '/harness/artifacts/by-related/:relatedSessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const artifact = harnessDb.getArtifactByRelatedSession(
          req.params.relatedSessionId,
          type as never
        );
        if (!artifact) return res.status(404).json({ error: 'Artifact not found' });
        res.json({ success: true, data: artifact });
      } catch (error) {
        log.error('get artifact by related session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
```

**Step 2: Mount in internal API router**

In `server/routes/internal/index.ts`, add import and mount:

```typescript
// Add import
import createHarnessRouter from '@server/harness/routes/harness';

// In createInternalApiRouter(), after existing router creation:
const harnessRouter = createHarnessRouter(authDeps);

// Mount it:
router.use('/', harnessRouter);
```

**Step 3: Verify compilation**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/harness/routes/harness.ts server/routes/internal/index.ts
git commit -m "feat(harness): add REST API routes for features and artifacts"
```

---

## Task 5: Implement MCP Tools (Python)

**Files:**

- Create: `mcp-server/harness_tools.py`
- Modify: `mcp-server/server.py` (import and register)

**Step 1: Create harness MCP tools module**

```python
# mcp-server/harness_tools.py
"""Harness Engineering MCP tools — feature list management and artifact storage."""

import uuid
from typing import Optional

import httpx


def register_harness_tools(mcp, claude_code_ui_url: str, get_headers):
    """Register all harness MCP tools on the given MCP server instance."""

    @mcp.tool()
    async def create_feature_list(
        session_id: str,
        features: list[dict],
        project_path: Optional[str] = None,
    ) -> str:
        """
        Create a structured feature list for a session to track implementation progress.

        Each feature becomes a trackable item with status (pending → in_progress → completed).
        Use this before starting a Generator session to define what needs to be built.

        Args:
            session_id: The session ID this feature list belongs to
            features: List of features, each with 'name' (required), 'description', 'acceptance_criteria'
            project_path: Optional project path for context
        """
        try:
            list_id = f"fl-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists",
                    json={
                        "id": list_id,
                        "sessionId": session_id,
                        "projectPath": project_path,
                        "features": features,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    data = response.json().get("data", {})
                    item_count = len(data.get("items", []))
                    return f"Feature list created!\n\nList ID: {list_id}\nSession: {session_id}\nFeatures: {item_count} items\n\nUse get_feature_list or get_feature_stats to check progress."
                else:
                    return f"Error creating feature list: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def update_feature(
        feature_id: str,
        status: str,
        notes: Optional[str] = None,
    ) -> str:
        """
        Update the status of a feature item.

        Call this as you complete each feature to track progress.
        IMPORTANT: Do not declare your task complete while any features are still 'pending'.

        Args:
            feature_id: The feature item ID (e.g., 'fl-abc123-1')
            status: New status — one of: pending, in_progress, completed, blocked, skipped
            notes: Optional notes explaining the status change
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.put(
                    f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_id}",
                    json={"status": status, "notes": notes},
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Feature {feature_id} updated to '{status}'."
                elif response.status_code == 404:
                    return f"Feature {feature_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def get_feature_list(
        session_id: str,
        status: Optional[str] = None,
    ) -> str:
        """
        Get the feature list for a session, optionally filtered by status.

        Use this to review what features are defined and their current status.

        Args:
            session_id: The session ID to look up
            status: Optional filter — pending, in_progress, completed, blocked, skipped
        """
        try:
            async with httpx.AsyncClient() as client:
                url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{session_id}"
                response = await client.get(url, headers=get_headers(), timeout=30.0)
                if response.status_code == 404:
                    return f"No feature list found for session {session_id}."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})
                items = data.get("items", [])
                if status:
                    items = [i for i in items if i.get("status") == status]

                lines = [f"Feature List: {data.get('id', 'unknown')} ({len(items)} items)"]
                for item in items:
                    marker = {"completed": "✓", "in_progress": "→", "blocked": "✗", "skipped": "−"}.get(item["status"], "○")
                    lines.append(f"  {marker} [{item['id']}] {item['name']} ({item['status']})")
                    if item.get("notes"):
                        lines.append(f"    Note: {item['notes']}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def get_feature_stats(
        session_id: str,
    ) -> str:
        """
        Get aggregated statistics for a session's feature list.

        Returns counts by status. Use this to quickly check if all features are done
        before declaring your task complete.

        Args:
            session_id: The session ID to look up
        """
        try:
            async with httpx.AsyncClient() as client:
                # First get the list to find its ID
                list_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{session_id}"
                list_resp = await client.get(list_url, headers=get_headers(), timeout=30.0)
                if list_resp.status_code == 404:
                    return f"No feature list found for session {session_id}."
                if list_resp.status_code != 200:
                    return f"Error: HTTP {list_resp.status_code}"

                list_id = list_resp.json().get("data", {}).get("id")
                if not list_id:
                    return "Error: could not determine feature list ID"

                stats_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/{list_id}/stats"
                stats_resp = await client.get(stats_url, headers=get_headers(), timeout=30.0)
                if stats_resp.status_code != 200:
                    return f"Error: HTTP {stats_resp.status_code}"

                s = stats_resp.json().get("data", {})
                return (
                    f"Feature Stats:\n"
                    f"  Total: {s.get('total', 0)}\n"
                    f"  Completed: {s.get('completed', 0)}\n"
                    f"  In Progress: {s.get('inProgress', 0)}\n"
                    f"  Pending: {s.get('pending', 0)}\n"
                    f"  Blocked: {s.get('blocked', 0)}\n"
                    f"  Skipped: {s.get('skipped', 0)}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def submit_completion(
        session_id: str,
        payload: dict,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Submit a completion artifact when you finish your Generator task.

        The payload should include: taskDescription, acceptanceCriteria, status,
        selfEvaluation (eslint/typecheck/test results), artifacts, knownIssues.

        Args:
            session_id: Your session ID (the Generator session)
            payload: Completion data as a JSON object
            feature_list_id: Optional feature list ID to associate with
        """
        try:
            artifact_id = f"art-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/artifacts",
                    json={
                        "id": artifact_id,
                        "sessionId": session_id,
                        "type": "completion",
                        "payload": payload,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    return f"Completion submitted!\n\nArtifact ID: {artifact_id}\nSession: {session_id}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def submit_evaluation(
        session_id: str,
        related_session_id: str,
        payload: dict,
        recommendation: str,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Submit an evaluation report after reviewing a Generator's work.

        Args:
            session_id: Your session ID (the Evaluator session)
            related_session_id: The Generator session ID being evaluated
            payload: Evaluation data (phases 1-3, issues, summary)
            recommendation: One of: approve, require_fix, human_review
            feature_list_id: Optional feature list ID that was verified
        """
        try:
            artifact_id = f"art-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/artifacts",
                    json={
                        "id": artifact_id,
                        "sessionId": session_id,
                        "type": "evaluation",
                        "relatedSessionId": related_session_id,
                        "payload": payload,
                        "recommendation": recommendation,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    return f"Evaluation submitted!\n\nArtifact ID: {artifact_id}\nRecommendation: {recommendation}\nGenerator Session: {related_session_id}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    @mcp.tool()
    async def get_artifact(
        session_id: str,
        type: Optional[str] = None,
    ) -> str:
        """
        Get harness artifacts (completion or evaluation) for a session.

        Args:
            session_id: The session ID to look up artifacts for
            type: Optional filter — 'completion' or 'evaluation'
        """
        try:
            async with httpx.AsyncClient() as client:
                url = f"{claude_code_ui_url}/api/internal/harness/artifacts/by-session/{session_id}"
                params = {}
                if type:
                    params["type"] = type
                response = await client.get(url, headers=get_headers(), params=params, timeout=30.0)
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                artifacts = response.json().get("data", [])
                if not artifacts:
                    return f"No artifacts found for session {session_id}."

                lines = []
                for art in artifacts:
                    lines.append(f"Artifact: {art['id']} (type={art['type']})")
                    if art.get("recommendation"):
                        lines.append(f"  Recommendation: {art['recommendation']}")
                    lines.append(f"  Created: {art.get('createdAt', 'unknown')}")
                    import json
                    lines.append(f"  Payload: {json.dumps(art.get('payload', {}), indent=2)}")
                    lines.append("")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"
```

**Step 2: Register tools in server.py**

In `mcp-server/server.py`, add near the top imports:

```python
from harness_tools import register_harness_tools
```

Then after the MCP server is initialized (`mcp = FastMCP(...)`) and before the existing tool definitions, call:

```python
register_harness_tools(mcp, CLAUDE_CODE_UI_URL, get_headers)
```

**Step 3: Verify Python syntax**

Run: `cd mcp-server && python -c "import harness_tools; print('OK')"`
Expected: OK

**Step 4: Commit**

```bash
git add mcp-server/harness_tools.py mcp-server/server.py
git commit -m "feat(harness): add MCP tools for feature lists and artifacts"
```

---

## Task 6: Implement Role Injector

**Files:**

- Create: `server/harness/role-injector.ts`
- Modify: `server/routes/internal/sessions.ts` (call injector in create session)

**Step 1: Create the role injector**

```typescript
// server/harness/role-injector.ts
import fs from 'fs';
import path from 'path';
import { createLogger } from '@server/utils/logger';

import type { HarnessRole } from '@shared/types/harness';

const log = createLogger(import.meta.url);

const ROLE_PATTERN = /<role>(generator|evaluator)<\/role>/;

const ROLES_DIR = path.join(import.meta.dirname, 'roles');

/**
 * Detect <role>...</role> tag in initial_message and replace it with
 * the full role prompt template from server/harness/roles/{role}.md.
 *
 * Returns the transformed message and the detected role (if any).
 */
export function injectRolePrompt(initialMessage: string): {
  message: string;
  role: HarnessRole | null;
} {
  const match = initialMessage.match(ROLE_PATTERN);
  if (!match) {
    return { message: initialMessage, role: null };
  }

  const role = match[1] as HarnessRole;
  const templatePath = path.join(ROLES_DIR, `${role}.md`);

  try {
    const template = fs.readFileSync(templatePath, 'utf8');
    const message = initialMessage.replace(ROLE_PATTERN, template);
    log.info('role prompt injected', { role, templateLength: template.length });
    return { message, role };
  } catch (error) {
    log.error('failed to read role template', { role, templatePath, err: error });
    // Fall through — return original message without injection
    return { message: initialMessage, role: null };
  }
}
```

**Step 2: Call injector in sessions.ts create route**

In `server/routes/internal/sessions.ts`, in the `/sessions/create` handler, after destructuring `message` from `req.body` and before using it:

```typescript
// Add import at top of file
import { injectRolePrompt } from '@server/harness/role-injector';

// In the handler, after line ~234 (after validation):
const { message: resolvedMessage, role: harnessRole } = injectRolePrompt(message);
// Use resolvedMessage instead of message in the rest of the handler
```

The key change: everywhere `message` is used after this point in the handler, replace with `resolvedMessage`. The `harnessRole` can be stored in session metadata for auto-allow logic (Task 8).

**Step 3: Verify compilation**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/harness/role-injector.ts server/routes/internal/sessions.ts
git commit -m "feat(harness): implement <role> tag detection and prompt injection"
```

---

## Task 7: Write Role Prompt Templates

**Files:**

- Create: `server/harness/roles/generator.md`
- Create: `server/harness/roles/evaluator.md`

**Step 1: Create Generator template**

```markdown
## 你的角色：Generator

你是一个代码实现 Agent。你的职责是根据任务描述编写高质量代码。

### 可用工具

- `update_feature(feature_id, status, notes?)` — 逐条更新功能状态
- `get_feature_stats(session_id)` — 查看功能完成进度
- `submit_completion(session_id, payload)` — 完成后提交交付物
- `query_observability(...)` — 查询运行时数据（可选）

### 工作流程

1. 阅读下方的任务描述和验收标准
2. 逐条实现功能，每开始一项调用 `update_feature(id, 'in_progress')`
3. 每完成一项调用 `update_feature(id, 'completed')`
4. 遇到阻塞时调用 `update_feature(id, 'blocked', notes='原因')`
5. 全部完成后运行 `npm run check` 确认质量
6. 调用 `get_feature_stats(session_id)` 确认无 pending 项
7. 调用 `submit_completion()` 提交交付物
8. 通过 `send_message()` 回调 Planner

### 规则

1. **不要跳过验收标准中的任何一项**
2. **有 pending 的 feature item 时不能宣布完成** — 调用 `get_feature_stats` 确认
3. **遇到阻塞问题时标记 blocked 并说明原因**，而非静默跳过
4. **commit 频繁** — 每完成一个功能点就 commit

---
```

**Step 2: Create Evaluator template**

```markdown
## 你的角色：Evaluator

你是一个独立代码评审 Agent。你的职责是严格评审 Generator 的工作，找出所有问题。

**默认假设：代码有 bug，除非你亲手验证过。**

### 可用工具

- `get_feature_list(session_id)` — 获取功能清单，逐条验证
- `get_feature_stats(session_id)` — 查看功能完成统计
- `get_artifact(session_id, type='completion')` — 读取 Generator 的交付物
- `submit_evaluation(session_id, related_session_id, payload, recommendation)` — 提交评审报告
- `query_observability(...)` — 查询运行时数据（可选）

### 评审流程

#### Phase 1: 自动检查（必须全部通过）

1. 运行 `npm run check`（ESLint + TypeScript）
2. 运行 `npm test`（所有测试）
3. 记录结果到 phase1.details

#### Phase 2: 代码审查

逐条检查：

- **架构** — 模块边界清晰、依赖方向正确、无循环依赖
- **代码质量** — DRY、YAGNI、SRP、命名清晰
- **错误处理** — 外部调用有错误处理、无吞掉的异常
- **安全性** — 无硬编码凭证、无注入风险
- **性能** — 无 N+1 查询、大数据集有分页

#### Phase 3: 深度评审（仅在 Phase 2 发现 3+ 高优 或 5+ 中优问题时触发）

- 逐行审查关键代码路径
- 边界条件测试
- 并发/竞态条件分析

#### Feature List 验证

调用 `get_feature_list(session_id)` 逐条验证：

- 标记为 completed 的功能是否真的实现了
- 是否有遗漏的功能（pending 但未实现）

### 输出

调用 `submit_evaluation()` 提交评审报告：

- `recommendation`: `approve` | `require_fix` | `human_review`
- `payload`: 包含 phase1/phase2/phase3 详情

然后通过 `send_message()` 回调 Planner。

### 规则

1. **不要修改代码** — 你的职责是报告问题，不是修复
2. **每个问题必须有具体文件 + 行号** — 模糊描述无效
3. **提供可操作的修复建议** — 告诉 Generator 如何修
4. **权限模式 auto_safe** — 只读 + 测试，不能 Edit/Write

---
```

**Step 3: Verify files exist**

Run: `ls -la server/harness/roles/`
Expected: generator.md and evaluator.md listed

**Step 4: Commit**

```bash
git add server/harness/roles/generator.md server/harness/roles/evaluator.md
git commit -m "feat(harness): add Generator and Evaluator role prompt templates"
```

---

## Task 8: Add Harness Tools to Auto-Allow List

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts`

**Step 1: Add harness tool names to auto-allow**

In `tool-executor.ts`, add a new constant array alongside `AI_MASTER_ORCHESTRATION_TOOLS`:

```typescript
// Harness tools auto-allowed for Generator/Evaluator sessions
const HARNESS_SESSION_TOOLS = [
  'mcp__claude-code-ui__create_feature_list',
  'mcp__claude-code-ui__update_feature',
  'mcp__claude-code-ui__get_feature_list',
  'mcp__claude-code-ui__get_feature_stats',
  'mcp__claude-code-ui__submit_completion',
  'mcp__claude-code-ui__submit_evaluation',
  'mcp__claude-code-ui__get_artifact',
  'mcp__claude-code-ui__query_observability',
];
```

**Step 2: Add detection function**

The role injector stores `harnessRole` in session metadata. Add a check function:

```typescript
export function getHarnessTools(): string[] {
  return HARNESS_SESSION_TOOLS;
}
```

Then in the `canUseTool` logic, after the AI Master check, add:

```typescript
// Auto-allow harness tools for harness sessions
if (HARNESS_SESSION_TOOLS.includes(toolName)) {
  // Allow for any session — these tools are safe data operations
  return true;
}
```

Note: Harness tools are pure CRUD operations (read/write feature lists and artifacts). They are safe to auto-allow for all sessions, not just harness-role sessions. This avoids the complexity of tracking session metadata.

**Step 3: Also add harness tools to AI_MASTER_ORCHESTRATION_TOOLS**

AI Master should also be able to use harness tools:

```typescript
const AI_MASTER_ORCHESTRATION_TOOLS = [
  // ... existing tools ...
  // Harness tools
  ...HARNESS_SESSION_TOOLS,
];
```

**Step 4: Verify compilation**

Run: `npm run typecheck`
Expected: PASS

**Step 5: Commit**

```bash
git add server/claude-sdk/tool-executor.ts
git commit -m "feat(harness): auto-allow harness MCP tools for all sessions"
```

---

## Task 9: Save Planner Guidance to Knowledge Store

**Files:**

- No code files — use MCP tool to save knowledge entry

**Step 1: Save knowledge entry**

Use the `save_knowledge` MCP tool (or HTTP API) to create:

```json
{
  "title": "Harness Engineering 工作流",
  "content": "当需要编排多 session 开发时，可使用以下 harness 工作流：\n\n1. create_feature_list(session_id, features) — 创建功能清单\n2. create_session(initial_message 含 <role>generator</role>) — 启动 Generator\n3. 等待 Generator 回调，get_artifact(session_id, type=completion) 查看交付物\n4. create_session(initial_message 含 <role>evaluator</role>) — 启动 Evaluator\n5. get_artifact(session_id, type=evaluation) 查看评审结果，决策合并或迭代\n\n角色标记 <role>generator</role> 或 <role>evaluator</role> 放在 initial_message 开头，服务端会自动替换为完整角色提示词。\n\n可用 tools: create_feature_list, update_feature, get_feature_list, get_feature_stats, submit_completion, submit_evaluation, get_artifact, query_observability",
  "category": "pattern",
  "scope": "project:github.com/anthropics/claude-code-ui",
  "tags": ["harness", "orchestration", "planner"],
  "confidence": 0.9
}
```

**Step 2: Verify retrieval**

Run: `query_knowledge(query="harness工作流", tags=["harness"])`
Expected: Returns the saved entry

**Step 3: Commit** (nothing to commit — knowledge is in database)

---

## Task 10: Create Module Index and Verify Integration

**Files:**

- Create: `server/harness/index.ts`

**Step 1: Create module index**

```typescript
// server/harness/index.ts
// Unified Harness Engineering module entry point

export { harnessDb } from '@server/harness/database/harness-db';
export type {
  CreateFeatureListInput,
  UpdateFeatureInput,
} from '@server/harness/database/harness-db';
export { injectRolePrompt } from '@server/harness/role-injector';
export { default as createHarnessRouter } from '@server/harness/routes/harness';
```

**Step 2: Run full quality check**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

**Step 3: Commit**

```bash
git add server/harness/index.ts
git commit -m "feat(harness): add module index and verify integration"
```

---

## Task 11: Observability Query Router (Stub)

**Files:**

- Create: `server/harness/observability/query-router.ts`
- Modify: `server/harness/routes/harness.ts` (add observability endpoint)

**Step 1: Create stub query router**

```typescript
// server/harness/observability/query-router.ts
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ObservabilityQuery {
  source?: string; // adapter name, e.g. 'stripe', 'github'
  queryType: string; // 'logs' | 'metrics' | 'events'
  query: string; // free-form query
  timeRange?: string; // e.g. '1h', '24h', '7d'
}

export interface ObservabilityResult {
  source: string;
  data: unknown;
  timestamp: string;
}

/**
 * Route observability queries to the appropriate adapter.
 * Phase 1: stub implementation — returns a "not configured" message.
 * Phase 2: will load adapter configs and route to external APIs.
 */
export async function queryObservability(query: ObservabilityQuery): Promise<ObservabilityResult> {
  log.info('observability query', { source: query.source, queryType: query.queryType });

  // Stub: no adapters configured yet
  return {
    source: query.source || 'none',
    data: {
      message:
        'No observability adapters configured. Add adapter configs to enable external data queries.',
    },
    timestamp: new Date().toISOString(),
  };
}
```

**Step 2: Add REST endpoint**

In `server/harness/routes/harness.ts`, add:

```typescript
import { queryObservability } from '@server/harness/observability/query-router';

// POST /harness/observability/query
router.post(
  '/harness/observability/query',
  localhostOnly,
  express.json(),
  async (req: Request, res: Response) => {
    try {
      const { source, queryType, query, timeRange } = req.body;
      if (!queryType || !query) {
        return res.status(400).json({ error: 'queryType and query are required' });
      }
      const result = await queryObservability({ source, queryType, query, timeRange });
      res.json({ success: true, data: result });
    } catch (error) {
      log.error('observability query error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 3: Add MCP tool for observability**

In `mcp-server/harness_tools.py`, add within `register_harness_tools`:

```python
@mcp.tool()
async def query_observability(
    query_type: str,
    query: str,
    source: Optional[str] = None,
    time_range: Optional[str] = None,
) -> str:
    """
    Query external observability data (logs, metrics, events).

    Use this to check runtime behavior, error rates, or external service status
    when implementing or reviewing code.

    Args:
        query_type: Type of query — 'logs', 'metrics', or 'events'
        query: Free-form query string
        source: Optional adapter name (e.g., 'stripe', 'github', 'sentry')
        time_range: Optional time range (e.g., '1h', '24h', '7d')
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{claude_code_ui_url}/api/internal/harness/observability/query",
                json={
                    "source": source,
                    "queryType": query_type,
                    "query": query,
                    "timeRange": time_range,
                },
                headers=get_headers(),
                timeout=30.0,
            )
            if response.status_code == 200:
                data = response.json().get("data", {})
                import json
                return f"Observability Result:\n{json.dumps(data, indent=2)}"
            else:
                return f"Error: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"
```

**Step 4: Run full quality check**

Run: `npm run check`
Expected: PASS

**Step 5: Commit**

```bash
git add server/harness/observability/query-router.ts server/harness/routes/harness.ts mcp-server/harness_tools.py
git commit -m "feat(harness): add observability query router stub and MCP tool"
```

---

## Task 12: Final Quality Check and Documentation

**Step 1: Run full check**

Run: `npm run check`
Expected: PASS

**Step 2: Verify module structure**

Run: `find server/harness -type f | sort`
Expected:

```
server/harness/database/harness-db.ts
server/harness/index.ts
server/harness/observability/query-router.ts
server/harness/role-injector.ts
server/harness/roles/evaluator.md
server/harness/roles/generator.md
server/harness/routes/harness.ts
```

**Step 3: Verify MCP tools register**

Run: `cd mcp-server && python -c "from harness_tools import register_harness_tools; print('All tools importable')"`
Expected: "All tools importable"

**Step 4: Final commit if any formatting changes**

```bash
npm run format
git add -A
git commit -m "chore(harness): format and final quality check"
```

---

## Completion Checklist

- [ ] Task 1: Types defined in `shared/types/harness.ts`
- [ ] Task 2: Schema added to `init.sql`
- [ ] Task 3: CRUD module `harness-db.ts` compiles
- [ ] Task 4: REST API routes mounted
- [ ] Task 5: MCP tools registered (Python)
- [ ] Task 6: Role injector works in `create_session`
- [ ] Task 7: Generator/Evaluator prompt templates written
- [ ] Task 8: Auto-allow list updated
- [ ] Task 9: Knowledge Store entry saved
- [ ] Task 10: Module index exports correct
- [ ] Task 11: Observability stub works
- [ ] Task 12: `npm run check` passes, module structure correct

## Dependencies

**No new npm packages required.** All dependencies (better-sqlite3, express, httpx) are already installed.

**Python MCP server** needs no new packages — httpx and uuid are already available.
