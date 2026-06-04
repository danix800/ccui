import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';
import { normalizeKnownIssues, normalizeOutputs } from '@shared/utils/harnessOutputs';

import type {
  CompletionPayload,
  Criterion,
  DependencyEntityType,
  FeatureItem,
  FeatureList,
  FeatureStats,
  FeatureStatus,
  HarnessAnalyticsGroupBy,
  HarnessDependency,
  HarnessEvent,
  HarnessEventType,
  HarnessMetrics,
  HarnessMetricsAggregate,
  HarnessReport,
  HarnessRole,
  HarnessSession,
  HarnessSessionStatus,
  ReportType,
  Recommendation,
  SoftDeleteResult,
} from '@shared/types/harness';

const log = createLogger(import.meta.url);

// Runtime migration: add updated_at column to feature_items if missing
// Note: SQLite ALTER TABLE ADD COLUMN does not support DEFAULT CURRENT_TIMESTAMP
// (non-constant default). Use a plain DATETIME column; the UPDATE statement
// in updateFeature() sets it explicitly via CURRENT_TIMESTAMP.
try {
  db.prepare('ALTER TABLE feature_items ADD COLUMN updated_at DATETIME').run();
  log.info('migration: added updated_at column to feature_items');
} catch {
  // Column already exists — expected on subsequent startups
}

// Runtime migration: add created_at column to feature_items if missing
try {
  db.prepare('ALTER TABLE feature_items ADD COLUMN created_at DATETIME').run();
  db.prepare(
    'UPDATE feature_items SET created_at = COALESCE(updated_at, CURRENT_TIMESTAMP) WHERE created_at IS NULL'
  ).run();
  log.info('migration: added created_at column to feature_items');
} catch {
  // Column already exists — expected on subsequent startups
}

// Runtime migration: add name/description columns to feature_lists
for (const { column, type } of [
  { column: 'name', type: "TEXT DEFAULT ''" },
  { column: 'description', type: 'TEXT DEFAULT NULL' },
]) {
  try {
    db.prepare(`ALTER TABLE feature_lists ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to feature_lists`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Runtime migration: add deleted_at column to existing harness tables
const softDeleteMigrations = [
  { table: 'feature_lists', column: 'deleted_at', type: 'DATETIME DEFAULT NULL' },
  { table: 'feature_items', column: 'deleted_at', type: 'DATETIME DEFAULT NULL' },
  { table: 'harness_reports', column: 'deleted_at', type: 'DATETIME DEFAULT NULL' },
];

for (const { table, column, type } of softDeleteMigrations) {
  try {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to ${table}`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Runtime migration: feature_lists — brief, budget_class, scope_files
for (const { column, type } of [
  { column: 'brief', type: 'TEXT DEFAULT NULL' },
  { column: 'budget_class', type: 'TEXT DEFAULT NULL' },
  { column: 'scope_files', type: 'TEXT DEFAULT NULL' },
  { column: 'validation_criteria', type: 'TEXT DEFAULT NULL' },
  { column: 'max_iterations', type: 'INTEGER DEFAULT 3' },
  { column: 'auto_dispatch_notify', type: 'INTEGER DEFAULT 1' },
  { column: 'spec_ref', type: 'TEXT DEFAULT NULL' },
]) {
  try {
    db.prepare(`ALTER TABLE feature_lists ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to feature_lists`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Runtime migration: feature_items — brief, scope_files, assigned_session_id, locked_by, locked_at, budget_class, dispatch_brief
for (const { column, type } of [
  { column: 'brief', type: 'TEXT DEFAULT NULL' },
  { column: 'scope_files', type: 'TEXT DEFAULT NULL' },
  { column: 'assigned_session_id', type: 'TEXT DEFAULT NULL' },
  { column: 'locked_by', type: 'TEXT DEFAULT NULL' },
  { column: 'locked_at', type: 'DATETIME DEFAULT NULL' },
  { column: 'budget_class', type: 'TEXT DEFAULT NULL' },
  { column: 'dispatch_brief', type: 'TEXT DEFAULT NULL' },
]) {
  try {
    db.prepare(`ALTER TABLE feature_items ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to feature_items`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Runtime migration: ensure indexes exist for deleted_at and status columns
const indexMigrations = [
  'CREATE INDEX IF NOT EXISTS idx_feature_lists_deleted ON feature_lists(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_feature_items_deleted ON feature_items(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_harness_reports_deleted ON harness_reports(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_harness_sessions_deleted ON harness_sessions(deleted_at)',
  'CREATE INDEX IF NOT EXISTS idx_harness_sessions_status ON harness_sessions(status)',
  'CREATE INDEX IF NOT EXISTS idx_harness_events_deleted ON harness_events(deleted_at)',
];

for (const sql of indexMigrations) {
  try {
    db.prepare(sql).run();
  } catch {
    // Index may already exist or table not yet created — safe to ignore
  }
}

// Runtime migration: harness_dependencies table
try {
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS harness_dependencies (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      depends_on_type TEXT NOT NULL,
      depends_on_id TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME DEFAULT NULL,
      UNIQUE(source_id, depends_on_id)
    )
  `
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_deps_source ON harness_dependencies(source_type, source_id)'
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_deps_target ON harness_dependencies(depends_on_type, depends_on_id)'
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_deps_deleted ON harness_dependencies(deleted_at)'
  ).run();
} catch {
  // Table/indexes already exist — expected on subsequent startups
}

// Runtime migration: harness_dependencies — on_resolve column (F-I8-2)
try {
  db.prepare(`ALTER TABLE harness_dependencies ADD COLUMN on_resolve TEXT DEFAULT 'notify'`).run();
  log.info('migration: added on_resolve column to harness_dependencies');
} catch {
  // Column already exists — expected on subsequent startups
}

// Runtime migration: harness_sessions — assigned_items
try {
  db.prepare(`ALTER TABLE harness_sessions ADD COLUMN assigned_items TEXT DEFAULT NULL`).run();
  log.info('migration: added assigned_items column to harness_sessions');
} catch {
  // Column already exists — expected on subsequent startups
}

// Runtime migration: harness_sessions — sub-worktree isolation (F-I2-2)
for (const { column, type } of [
  { column: 'sub_worktree_path', type: 'TEXT DEFAULT NULL' },
  { column: 'sub_branch_name', type: 'TEXT DEFAULT NULL' },
  // 2026-06-04: parent worktree path so cherry-pick targets the right
  // branch instead of process.cwd() (always the main repo).
  { column: 'parent_worktree_path', type: 'TEXT DEFAULT NULL' },
]) {
  try {
    db.prepare(`ALTER TABLE harness_sessions ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to harness_sessions`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}

// Runtime migration: harness_metrics table
try {
  db.prepare(
    `CREATE TABLE IF NOT EXISTS harness_metrics (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      feature_list_id TEXT,
      role TEXT NOT NULL,
      items_assigned INTEGER DEFAULT 0,
      items_completed INTEGER DEFAULT 0,
      duration_ms INTEGER,
      timed_out INTEGER DEFAULT 0,
      context_compressed INTEGER DEFAULT 0,
      message_count INTEGER DEFAULT 0,
      tool_call_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME DEFAULT NULL
    )`
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_metrics_session ON harness_metrics(session_id)'
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_metrics_fl ON harness_metrics(feature_list_id)'
  ).run();
  db.prepare(
    'CREATE INDEX IF NOT EXISTS idx_harness_metrics_created ON harness_metrics(created_at)'
  ).run();
} catch {
  // Table already exists — expected on subsequent startups
}

// ── Database row interfaces ──

interface FeatureListRow {
  id: string;
  session_id: string;
  project_path: string | null;
  name: string;
  description: string | null;
  brief: string | null;
  budget_class: string | null;
  scope_files: string | null;
  validation_criteria: string | null;
  max_iterations: number | null;
  auto_dispatch_notify: number | null;
  spec_ref: string | null;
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
  brief: string | null;
  scope_files: string | null;
  assigned_session_id: string | null;
  locked_by: string | null;
  locked_at: string | null;
  budget_class: string | null;
  completed_at: string | null;
  created_at: string | null;
}

interface ReportRow {
  id: string;
  session_id: string;
  type: string;
  related_session_id: string | null;
  feature_list_id: string | null;
  payload: string;
  recommendation: string | null;
  created_at: string;
}

interface HarnessSessionRow {
  session_id: string;
  role: string;
  parent_session_id: string | null;
  feature_list_id: string | null;
  assigned_items: string | null;
  iteration: number;
  status: string;
  sub_worktree_path: string | null;
  sub_branch_name: string | null;
  parent_worktree_path: string | null;
  deleted_at: string | null;
  created_at: string;
}

interface HarnessEventRow {
  id: number;
  feature_list_id: string;
  event_type: string;
  session_id: string | null;
  payload: string | null;
  deleted_at: string | null;
  created_at: string;
}

interface CountRow {
  status: string;
  count: number;
}

interface DependencyRow {
  id: string;
  source_type: string;
  source_id: string;
  depends_on_type: string;
  depends_on_id: string;
  status: string;
  created_at: string;
  deleted_at: string | null;
}

interface RunResult {
  changes: number;
}

interface HarnessMetricsRow {
  id: string;
  session_id: string;
  feature_list_id: string | null;
  role: string;
  items_assigned: number;
  items_completed: number;
  duration_ms: number | null;
  timed_out: number; // 0 or 1
  context_compressed: number; // 0 or 1
  message_count: number;
  tool_call_count: number;
  created_at: string;
  deleted_at: string | null;
}

// ── Converters ──

/** Safely parse a JSON string[] column, returning null on invalid JSON. */
function parseScopeFiles(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as string[];
  } catch {
    log.warn('invalid JSON in scope_files column', { raw: raw.slice(0, 100) });
    return null;
  }
}

/** Safely parse a JSON Criterion[] column, returning undefined on invalid JSON. */
function parseCriteria(raw: string | null): Criterion[] | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as Criterion[];
  } catch {
    log.warn('invalid JSON in validation_criteria column', { raw: raw.slice(0, 100) });
    return undefined;
  }
}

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
    brief: row.brief ?? null,
    scopeFiles: parseScopeFiles(row.scope_files),
    assignedSessionId: row.assigned_session_id ?? null,
    lockedBy: row.locked_by ?? null,
    lockedAt: row.locked_at ?? null,
    budgetClass: row.budget_class ?? null,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function toHarnessReport(row: ReportRow): HarnessReport {
  return {
    id: row.id,
    sessionId: row.session_id,
    type: row.type as ReportType,
    relatedSessionId: row.related_session_id,
    featureListId: row.feature_list_id,
    payload: JSON.parse(row.payload),
    recommendation: row.recommendation as Recommendation | null,
    createdAt: row.created_at,
  };
}

function toHarnessSession(row: HarnessSessionRow): HarnessSession {
  return {
    sessionId: row.session_id,
    role: row.role as HarnessRole,
    parentSessionId: row.parent_session_id,
    featureListId: row.feature_list_id,
    assignedItems: row.assigned_items ? JSON.parse(row.assigned_items) : null,
    iteration: row.iteration,
    status: row.status as HarnessSessionStatus,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  };
}

function toHarnessEvent(row: HarnessEventRow): HarnessEvent {
  return {
    id: row.id,
    featureListId: row.feature_list_id,
    eventType: row.event_type as HarnessEventType,
    sessionId: row.session_id,
    payload: row.payload ? JSON.parse(row.payload) : null,
    createdAt: row.created_at,
  };
}

function toDependency(row: DependencyRow): HarnessDependency {
  return {
    id: row.id,
    sourceType: row.source_type as DependencyEntityType,
    sourceId: row.source_id,
    dependsOnType: row.depends_on_type as DependencyEntityType,
    dependsOnId: row.depends_on_id,
    status: row.status as 'pending' | 'resolved',
    createdAt: row.created_at,
  };
}

// ── Payload Normalizers ──

export function normalizeCompletionPayload(raw: Record<string, unknown>): CompletionPayload {
  const selfEvalDefault: CompletionPayload['selfEvaluation'] = {
    eslint: 'skip',
    typecheck: 'skip',
    test: 'skip',
  };

  const rawOutputs = Array.isArray(raw.outputs)
    ? raw.outputs
    : Array.isArray(raw.changedFiles)
      ? raw.changedFiles
      : [];
  const normalized: CompletionPayload = {
    taskDescription: String(raw.taskDescription ?? ''),
    acceptanceCriteria: Array.isArray(raw.acceptanceCriteria)
      ? (raw.acceptanceCriteria as string[])
      : typeof raw.acceptanceCriteria === 'string'
        ? [raw.acceptanceCriteria]
        : [],
    status: raw.status === 'failed' ? 'failed' : 'completed',
    selfEvaluation:
      raw.selfEvaluation && typeof raw.selfEvaluation === 'object'
        ? (raw.selfEvaluation as CompletionPayload['selfEvaluation'])
        : selfEvalDefault,
    outputs: normalizeOutputs(rawOutputs),
    knownIssues: normalizeKnownIssues(raw.knownIssues),
    ...(raw.handoff && typeof raw.handoff === 'object'
      ? { handoff: raw.handoff as CompletionPayload['handoff'] }
      : {}),
  };

  // Log at debug level when normalization changed the shape
  const changed =
    normalized.outputs !== raw.outputs ||
    !Array.isArray(raw.acceptanceCriteria) ||
    !Array.isArray(raw.knownIssues) ||
    !raw.selfEvaluation;
  if (changed) {
    log.debug('normalizeCompletionPayload: payload shape adjusted', {
      hadOutputs: Array.isArray(raw.outputs),
      hadChangedFiles: Array.isArray(raw.changedFiles),
      hadSelfEvaluation: Boolean(raw.selfEvaluation),
      acceptanceCriteriaWasArray: Array.isArray(raw.acceptanceCriteria),
      knownIssuesWasArray: Array.isArray(raw.knownIssues),
    });
  }

  return normalized;
}

// ── Feature List operations ──

export interface CreateFeatureListInput {
  id: string;
  sessionId: string;
  projectPath?: string | null;
  name: string;
  description?: string | null;
  brief?: string | null;
  budgetClass?: string | null;
  scopeFiles?: string[] | null;
  validationCriteria?: Criterion[];
  maxIterations?: number;
  autoDispatchNotify?: boolean;
  specRef?: string | null;
  features: Array<{
    name: string;
    description?: string;
    acceptanceCriteria?: string | Criterion[];
    brief?: string;
    scopeFiles?: string[];
    assignedSessionId?: string;
    /** F-D1 (Sprint 4): auto-dispatch brief, persisted to feature_items.dispatch_brief. */
    dispatchBrief?: string;
  }>;
}

export interface UpdateFeatureInput {
  status: FeatureStatus;
  notes?: string | null;
}

export const harnessDb = {
  // ── Feature Lists ──

  createFeatureList(input: CreateFeatureListInput): FeatureList {
    const {
      id,
      sessionId,
      projectPath = null,
      name = '',
      description = null,
      brief = null,
      budgetClass = null,
      scopeFiles = null,
      validationCriteria,
      maxIterations,
      autoDispatchNotify,
      specRef = null,
      features,
    } = input;

    const scopeFilesJson = scopeFiles ? JSON.stringify(scopeFiles) : null;
    const criteriaJson = validationCriteria ? JSON.stringify(validationCriteria) : null;
    const maxIter = maxIterations ?? 3;
    const autoDispatchNotifyInt = autoDispatchNotify === false ? 0 : 1;

    // Validate feature items
    const knownFields = new Set([
      'name',
      'description',
      'acceptanceCriteria',
      'acceptance_criteria',
      'brief',
      'scopeFiles',
      'scope_files',
      'assignedSessionId',
      'dispatchBrief',
      'dispatch_brief',
    ]);
    const warnings: string[] = [];
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (!f.name || typeof f.name !== 'string' || !f.name.trim()) {
        throw new Error(
          `Feature item at index ${i} is missing required "name" field. ` +
            `Got keys: [${Object.keys(f).join(', ')}]. ` +
            `Each feature must have: {name: string, description?: string, acceptance_criteria?: string}`
        );
      }
      // F-D1 (Sprint 4): if a dispatch brief was supplied, it must be substantive.
      if (f.dispatchBrief != null) {
        if (typeof f.dispatchBrief !== 'string' || f.dispatchBrief.trim().length < 50) {
          throw new Error(
            `Feature item at index ${i} ("${f.name}"): dispatchBrief must be a string >= 50 characters when supplied.`
          );
        }
        if (f.description && f.dispatchBrief.trim() === f.description.trim()) {
          throw new Error(
            `Feature item at index ${i} ("${f.name}"): dispatchBrief must differ from description (copy/paste is not a real auto-dispatch brief).`
          );
        }
      }
      const unknownKeys = Object.keys(f).filter((k) => !knownFields.has(k));
      if (unknownKeys.length > 0) {
        warnings.push(
          `Feature "${f.name}": unknown fields [${unknownKeys.join(', ')}] will be ignored`
        );
      }
    }
    if (warnings.length > 0) {
      log.warn('fl_create feature validation warnings', { warnings });
    }

    const insertList = db.prepare(
      'INSERT INTO feature_lists (id, session_id, project_path, name, description, brief, budget_class, scope_files, validation_criteria, max_iterations, auto_dispatch_notify, spec_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertItem = db.prepare(
      'INSERT INTO feature_items (id, feature_list_id, seq, name, description, acceptance_criteria, brief, scope_files, assigned_session_id, dispatch_brief, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
    );

    const transaction = db.transaction(() => {
      insertList.run(
        id,
        sessionId,
        projectPath,
        name,
        description,
        brief,
        budgetClass,
        scopeFilesJson,
        criteriaJson,
        maxIter,
        autoDispatchNotifyInt,
        specRef
      );
      const items: FeatureItem[] = [];
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        const itemId = `${id}-${i + 1}`;
        const itemScopeFiles = f.scopeFiles ? JSON.stringify(f.scopeFiles) : null;
        // Serialize acceptanceCriteria — accept either string (legacy) or Criterion[]/object[]
        let itemAcceptanceCriteria: string | null = null;
        if (f.acceptanceCriteria != null) {
          itemAcceptanceCriteria =
            typeof f.acceptanceCriteria === 'string'
              ? f.acceptanceCriteria
              : JSON.stringify(f.acceptanceCriteria);
        }
        insertItem.run(
          itemId,
          id,
          i + 1,
          f.name,
          f.description || null,
          itemAcceptanceCriteria,
          f.brief || null,
          itemScopeFiles,
          f.assignedSessionId || null,
          f.dispatchBrief || null
        );
        items.push({
          id: itemId,
          featureListId: id,
          seq: i + 1,
          name: f.name,
          description: f.description || null,
          status: 'pending',
          acceptanceCriteria: itemAcceptanceCriteria,
          notes: null,
          brief: f.brief || null,
          scopeFiles: f.scopeFiles || null,
          assignedSessionId: f.assignedSessionId || null,
          lockedBy: null,
          lockedAt: null,
          budgetClass: null,
          completedAt: null,
          createdAt: new Date().toISOString(),
        });
      }
      return items;
    });

    const items = transaction();
    log.info('feature list created', { id, sessionId, itemCount: items.length });

    // Record PGE event
    try {
      this.createEvent({
        featureListId: id,
        eventType: 'feature_list_created',
        sessionId,
        payload: { itemCount: items.length },
      });
    } catch (err) {
      log.warn('failed to record feature_list_created event', { err });
    }

    return {
      id,
      sessionId,
      projectPath,
      name,
      description,
      brief,
      budgetClass,
      scopeFiles,
      validationCriteria,
      maxIterations: maxIter,
      createdAt: new Date().toISOString(),
      items,
      // F-I6+I7: specRef is sidecar-attached (not in shared FeatureList type).
      // fl_validate reads it via (fl as FeatureList & { specRef?: string | null }).specRef.
      ...(specRef !== undefined ? { specRef } : {}),
    } as FeatureList;
  },

  /**
   * MI-009: check whether a feature_list row exists with `deleted_at IS NOT NULL`.
   * Used by POST /harness/reports to distinguish "FL never existed" (404) from
   * "FL was soft-deleted after the Generator started" (completion allowed).
   */
  isFeatureListSoftDeleted(listId: string): boolean {
    const row = db
      .prepare('SELECT id FROM feature_lists WHERE id = ? AND deleted_at IS NOT NULL')
      .get(listId);
    return !!row;
  },

  getFeatureList(listId: string, statusFilter?: FeatureStatus): FeatureList | undefined {
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as FeatureListRow | undefined;
    if (!listRow) return undefined;

    let itemRows: FeatureItemRow[];
    if (statusFilter) {
      itemRows = db
        .prepare(
          'SELECT * FROM feature_items WHERE feature_list_id = ? AND status = ? AND deleted_at IS NULL ORDER BY seq'
        )
        .all(listId, statusFilter) as FeatureItemRow[];
    } else {
      itemRows = db
        .prepare(
          'SELECT * FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY seq'
        )
        .all(listId) as FeatureItemRow[];
    }

    return {
      id: listRow.id,
      sessionId: listRow.session_id,
      projectPath: listRow.project_path,
      name: listRow.name || '',
      description: listRow.description || null,
      brief: listRow.brief ?? null,
      budgetClass: listRow.budget_class ?? null,
      scopeFiles: parseScopeFiles(listRow.scope_files),
      validationCriteria: parseCriteria(listRow.validation_criteria),
      maxIterations: listRow.max_iterations ?? 3,
      createdAt: listRow.created_at,
      items: itemRows.map(toFeatureItem),
      // F-I6+I7: sidecar specRef so fl_validate(cmd_template='spec-drift') can locate the spec.
      ...(listRow.spec_ref ? { specRef: listRow.spec_ref } : {}),
    } as FeatureList;
  },

  getFeatureListBySession(sessionId: string): FeatureList | undefined {
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE session_id = ? AND deleted_at IS NULL')
      .get(sessionId) as FeatureListRow | undefined;
    if (!listRow) return undefined;
    return this.getFeatureList(listRow.id);
  },

  /** Append validation criteria to a feature list (FL-level) or feature item (item-level). */
  addCriteria(listId: string, criteria: Criterion[], featureId?: string): number {
    if (featureId) {
      // Item-level: append to feature_items.acceptance_criteria
      const row = db
        .prepare(
          'SELECT acceptance_criteria FROM feature_items WHERE id = ? AND feature_list_id = ? AND deleted_at IS NULL'
        )
        .get(featureId, listId) as { acceptance_criteria: string | null } | undefined;
      if (!row) {
        throw new Error(`Feature item "${featureId}" not found in list "${listId}"`);
      }
      // parseCriteria returns undefined when the value is not a valid JSON array (e.g. free-text).
      // Preserve the original text as a legacy criterion so it is not silently discarded.
      let existing = parseCriteria(row.acceptance_criteria);
      if (existing === undefined && row.acceptance_criteria) {
        existing = [{ id: 'legacy-1', description: row.acceptance_criteria }];
      }
      existing ??= [];
      const existingIds = new Set(existing.map((c) => c.id));
      const merged = [...existing, ...criteria.filter((c) => !existingIds.has(c.id))];
      db.prepare(
        'UPDATE feature_items SET acceptance_criteria = ? WHERE id = ? AND feature_list_id = ? AND deleted_at IS NULL'
      ).run(JSON.stringify(merged), featureId, listId);
      log.info('item-level criteria appended', {
        featureId,
        listId,
        added: merged.length - existing.length,
        total: merged.length,
      });
      return merged.length;
    }

    // FL-level: append to feature_lists.validation_criteria
    const row = db
      .prepare('SELECT validation_criteria FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as { validation_criteria: string | null } | undefined;
    if (!row) {
      throw new Error(`Feature list "${listId}" not found`);
    }
    const existing = parseCriteria(row.validation_criteria) ?? [];
    const existingIds = new Set(existing.map((c) => c.id));
    const merged = [...existing, ...criteria.filter((c) => !existingIds.has(c.id))];
    db.prepare(
      'UPDATE feature_lists SET validation_criteria = ? WHERE id = ? AND deleted_at IS NULL'
    ).run(JSON.stringify(merged), listId);
    log.info('FL-level criteria appended', {
      listId,
      added: merged.length - existing.length,
      total: merged.length,
    });
    return merged.length;
  },

  /** Get validation criteria for a feature list. */
  getCriteria(listId: string): Criterion[] | undefined {
    const row = db
      .prepare('SELECT validation_criteria FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as { validation_criteria: string | null } | undefined;
    if (!row) return undefined;
    return parseCriteria(row.validation_criteria);
  },

  /** Get max_iterations for a feature list. */
  getMaxIterations(listId: string): number {
    const row = db
      .prepare('SELECT max_iterations FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as { max_iterations: number | null } | undefined;
    return row?.max_iterations ?? 3;
  },

  /** Get auto_dispatch_notify flag for a feature list (default true). */
  getAutoDispatchNotify(listId: string): boolean {
    const row = db
      .prepare('SELECT auto_dispatch_notify FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as { auto_dispatch_notify: number | null } | undefined;
    if (!row) return true;
    return row.auto_dispatch_notify === null || row.auto_dispatch_notify === 1;
  },

  /**
   * Find feature items in a FL that just became dispatchable because
   * `justApprovedFeatureId` was approved. An item is dispatchable when:
   *   - it is still pending (not started)
   *   - all of its dependencies (source=feature_item, depends_on=feature_item)
   *     point to items whose status is 'completed'
   *   - at least one of those dependencies is `justApprovedFeatureId`
   *
   * Items that became dispatchable for unrelated reasons in earlier rounds
   * are excluded by the last condition, so callers won't re-notify Planners
   * about items already known to be ready.
   */
  findUnblockedFeatures(featureListId: string, justApprovedFeatureId: string): FeatureItem[] {
    // 1. Candidate items: pending items in this FL that depend on the
    //    just-approved feature item.
    const candidates = db
      .prepare(
        `SELECT fi.* FROM feature_items fi
         INNER JOIN harness_dependencies d
           ON d.source_type = 'feature_item'
          AND d.source_id = fi.id
          AND d.depends_on_type = 'feature_item'
          AND d.depends_on_id = ?
          AND d.deleted_at IS NULL
         WHERE fi.feature_list_id = ?
           AND fi.status = 'pending'
           AND fi.deleted_at IS NULL
         ORDER BY fi.seq`
      )
      .all(justApprovedFeatureId, featureListId) as FeatureItemRow[];

    if (candidates.length === 0) return [];

    // 2. For each candidate, verify ALL of its feature_item dependencies are
    //    completed (or already resolved). Use a single prepared statement to
    //    minimize per-candidate cost.
    const depsStmt = db.prepare(
      `SELECT d.depends_on_id, fi2.status AS dep_status
       FROM harness_dependencies d
       LEFT JOIN feature_items fi2
         ON fi2.id = d.depends_on_id
        AND fi2.deleted_at IS NULL
       WHERE d.source_type = 'feature_item'
         AND d.source_id = ?
         AND d.depends_on_type = 'feature_item'
         AND d.deleted_at IS NULL`
    );

    const unblocked: FeatureItem[] = [];
    for (const candidate of candidates) {
      const deps = depsStmt.all(candidate.id) as Array<{
        depends_on_id: string;
        dep_status: string | null;
      }>;
      // Every dependency must point to a completed feature item.
      const allDone = deps.every((d) => d.dep_status === 'completed');
      if (allDone) {
        unblocked.push(toFeatureItem(candidate));
      }
    }
    return unblocked;
  },

  /** Return all feature lists (with stats) for a given session. */
  getFeatureListsBySession(sessionId: string) {
    const rows = db
      .prepare(
        'SELECT * FROM feature_lists WHERE session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
      )
      .all(sessionId) as FeatureListRow[];
    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      name: row.name ?? '',
      description: row.description ?? null,
      createdAt: row.created_at,
      stats: this.getFeatureStats(row.id),
    }));
  },

  getFeatureLists(options?: {
    status?: 'active' | 'completed';
    sort?: string;
    order?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  }): {
    data: Array<{
      id: string;
      sessionId: string;
      projectPath: string | null;
      name: string;
      description: string | null;
      brief: string | null;
      budgetClass: string | null;
      scopeFiles: string[] | null;
      createdAt: string;
      stats: FeatureStats;
      sessionCount: { generator: number; evaluator: number };
      latestEvent: { eventType: string; createdAt: string } | null;
      hasApprovedEvaluation: boolean;
    }>;
    total: number;
  } {
    const sort = options?.sort ?? 'created_at';
    const order = options?.order ?? 'desc';
    const limit = options?.limit ?? 20;
    const offset = options?.offset ?? 0;
    const statusFilter = options?.status;

    // Validate sort column to prevent SQL injection
    const allowedSorts = ['created_at', 'id', 'session_id'];
    const safeSort = allowedSorts.includes(sort) ? sort : 'created_at';
    const safeOrder = order === 'asc' ? 'ASC' : 'DESC';

    // Build the query based on status filter
    let listRows: FeatureListRow[];
    let totalRow: { count: number };

    if (statusFilter === 'completed') {
      // completed: has an 'approved' event
      listRows = db
        .prepare(
          `SELECT fl.* FROM feature_lists fl
           WHERE fl.deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM harness_events he WHERE he.feature_list_id = fl.id AND he.event_type = 'approved' AND he.deleted_at IS NULL)
           ORDER BY fl.${safeSort} ${safeOrder}
           LIMIT ? OFFSET ?`
        )
        .all(limit, offset) as FeatureListRow[];
      totalRow = db
        .prepare(
          `SELECT COUNT(*) as count FROM feature_lists fl
           WHERE fl.deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM harness_events he WHERE he.feature_list_id = fl.id AND he.event_type = 'approved' AND he.deleted_at IS NULL)`
        )
        .get() as { count: number };
    } else if (statusFilter === 'active') {
      // active: no 'approved' event
      listRows = db
        .prepare(
          `SELECT fl.* FROM feature_lists fl
           WHERE fl.deleted_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM harness_events he WHERE he.feature_list_id = fl.id AND he.event_type = 'approved' AND he.deleted_at IS NULL)
           ORDER BY fl.${safeSort} ${safeOrder}
           LIMIT ? OFFSET ?`
        )
        .all(limit, offset) as FeatureListRow[];
      totalRow = db
        .prepare(
          `SELECT COUNT(*) as count FROM feature_lists fl
           WHERE fl.deleted_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM harness_events he WHERE he.feature_list_id = fl.id AND he.event_type = 'approved' AND he.deleted_at IS NULL)`
        )
        .get() as { count: number };
    } else {
      // no filter
      listRows = db
        .prepare(
          `SELECT * FROM feature_lists WHERE deleted_at IS NULL ORDER BY ${safeSort} ${safeOrder} LIMIT ? OFFSET ?`
        )
        .all(limit, offset) as FeatureListRow[];
      totalRow = db
        .prepare('SELECT COUNT(*) as count FROM feature_lists WHERE deleted_at IS NULL')
        .get() as { count: number };
    }

    // Prepare reusable statements for per-item queries
    const sessionCountStmt = db.prepare(
      'SELECT role, COUNT(*) as count FROM harness_sessions WHERE feature_list_id = ? AND deleted_at IS NULL GROUP BY role'
    );
    const latestEventStmt = db.prepare(
      'SELECT event_type, created_at FROM harness_events WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
    );
    const hasApprovedStmt = db.prepare(
      "SELECT EXISTS(SELECT 1 FROM harness_events WHERE feature_list_id = ? AND event_type = 'approved' AND deleted_at IS NULL) as has_approved"
    );

    const data = listRows.map((row) => {
      // stats
      const stats = this.getFeatureStats(row.id);

      // sessionCount
      const roleCounts = sessionCountStmt.all(row.id) as Array<{
        role: string;
        count: number;
      }>;
      const sessionCount = { generator: 0, evaluator: 0, validator: 0 };
      for (const rc of roleCounts) {
        if (rc.role === 'generator') sessionCount.generator = rc.count;
        else if (rc.role === 'evaluator') sessionCount.evaluator = rc.count;
        else if (rc.role === 'validator') sessionCount.validator = rc.count;
      }

      // latestEvent
      const eventRow = latestEventStmt.get(row.id) as
        | { event_type: string; created_at: string }
        | undefined;
      const latestEvent = eventRow
        ? { eventType: eventRow.event_type, createdAt: eventRow.created_at }
        : null;

      // hasApprovedEvaluation
      const approvedRow = hasApprovedStmt.get(row.id) as { has_approved: number };
      const hasApprovedEvaluation = approvedRow.has_approved === 1;

      return {
        id: row.id,
        sessionId: row.session_id,
        projectPath: row.project_path,
        name: row.name || '',
        description: row.description || null,
        brief: row.brief ?? null,
        budgetClass: row.budget_class ?? null,
        scopeFiles: parseScopeFiles(row.scope_files),
        createdAt: row.created_at,
        stats,
        sessionCount,
        latestEvent,
        hasApprovedEvaluation,
      };
    });

    return { data, total: totalRow.count };
  },

  updateFeature(
    featureId: string,
    input: UpdateFeatureInput,
    requestSessionId?: string
  ): { updated: boolean; conflict?: boolean } {
    // Snapshot prior status before any UPDATE so the S3 event-bus hook
    // can emit only on genuine status flips (the UPDATE below always
    // touches updated_at, so result.changes alone can't tell us if
    // status actually moved).
    const priorRow = db
      .prepare(
        'SELECT status, feature_list_id FROM feature_items WHERE id = ? AND deleted_at IS NULL'
      )
      .get(featureId) as { status: string; feature_list_id: string } | undefined;

    // Check lock conflict: if item is locked by another session, reject
    if (requestSessionId) {
      const item = db
        .prepare('SELECT locked_by FROM feature_items WHERE id = ? AND deleted_at IS NULL')
        .get(featureId) as { locked_by: string | null } | undefined;
      if (item?.locked_by && item.locked_by !== requestSessionId) {
        log.warn('updateFeature conflict: item locked by another session', {
          featureId,
          lockedBy: item.locked_by,
          requestSessionId,
        });
        return { updated: false, conflict: true };
      }
    }

    const completedAt = input.status === 'completed' ? new Date().toISOString() : null;

    // Auto-lock on in_progress if not locked by someone else
    if (input.status === 'in_progress' && requestSessionId) {
      db.prepare(
        'UPDATE feature_items SET locked_by = ?, locked_at = CURRENT_TIMESTAMP WHERE id = ? AND (locked_by IS NULL OR locked_by = ?) AND deleted_at IS NULL'
      ).run(requestSessionId, featureId, requestSessionId);
    }

    // Auto-unlock on completed/blocked/skipped
    const shouldUnlock =
      input.status === 'completed' ||
      input.status === 'blocked' ||
      input.status === 'skipped' ||
      input.status === 'pending';

    let sql =
      'UPDATE feature_items SET status = ?, notes = COALESCE(?, notes), completed_at = COALESCE(?, completed_at), updated_at = CURRENT_TIMESTAMP';
    const params: (string | null)[] = [input.status, input.notes || null, completedAt];
    if (shouldUnlock) {
      sql += ', locked_by = NULL, locked_at = NULL';
    }
    sql += ' WHERE id = ? AND deleted_at IS NULL';
    params.push(featureId);

    const result = db.prepare(sql).run(...params) as RunResult;
    if (result.changes > 0) {
      log.debug('feature updated', { featureId, status: input.status });
    }

    // S3 Event Bus — emit feature_status_changed only when status actually
    // flipped. Best-effort: never poisons the UPDATE.
    if (result.changes > 0 && priorRow && priorRow.status !== input.status) {
      try {
        const fl = db
          .prepare('SELECT project_path FROM feature_lists WHERE id = ?')
          .get(priorRow.feature_list_id) as { project_path: string | null } | undefined;
        emitEvent({
          source: 'feature_item',
          event_type: 'feature_status_changed',
          session_id: requestSessionId ?? null,
          project_path: fl?.project_path ?? null,
          source_pk: featureId,
          payload: {
            feature_id: featureId,
            feature_list_id: priorRow.feature_list_id,
            from_status: priorRow.status,
            to_status: input.status,
          },
        });
      } catch (err) {
        log.warn('event-bus emit failed for updateFeature (continuing)', { err, featureId });
      }
    }
    return { updated: result.changes > 0 };
  },

  getFeatureStats(listId: string): FeatureStats {
    const rows = db
      .prepare(
        'SELECT status, COUNT(*) as count FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL GROUP BY status'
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

  /** CAS lock: succeeds only if item is unlocked or already locked by the same session. */
  lockFeatureItem(itemId: string, sessionId: string): boolean {
    const result = db
      .prepare(
        'UPDATE feature_items SET locked_by = ?, locked_at = CURRENT_TIMESTAMP WHERE id = ? AND (locked_by IS NULL OR locked_by = ?) AND deleted_at IS NULL'
      )
      .run(sessionId, itemId, sessionId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature item locked', { itemId, sessionId });
    }
    return result.changes > 0;
  },

  /** Unlock: only the holder can release. */
  unlockFeatureItem(itemId: string, sessionId: string): boolean {
    const result = db
      .prepare(
        'UPDATE feature_items SET locked_by = NULL, locked_at = NULL WHERE id = ? AND locked_by = ? AND deleted_at IS NULL'
      )
      .run(itemId, sessionId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature item unlocked', { itemId, sessionId });
    }
    return result.changes > 0;
  },

  /**
   * Transfer item locks from one session to another (CAS: only if currently locked by fromSession or unlocked).
   * Used when Planner dispatches a Generator with assigned items.
   */
  transferItemLocks(itemIds: string[], fromSessionId: string, toSessionId: string): number {
    const stmt = db.prepare(
      'UPDATE feature_items SET locked_by = ?, locked_at = CURRENT_TIMESTAMP WHERE id = ? AND (locked_by IS NULL OR locked_by = ?) AND deleted_at IS NULL'
    );
    let transferred = 0;
    for (const itemId of itemIds) {
      const result = stmt.run(toSessionId, itemId, fromSessionId) as RunResult;
      if (result.changes > 0) transferred++;
    }
    if (transferred > 0) {
      log.info('item locks transferred', {
        from: fromSessionId,
        to: toSessionId,
        count: transferred,
        total: itemIds.length,
      });
    }
    return transferred;
  },

  /**
   * Unlock all in_progress items locked by a specific session.
   * Used when a Generator times out — release locks so items can be re-assigned.
   * Only unlocks items still in 'in_progress' status (completed items keep their status).
   */
  unlockBySession(sessionId: string): number {
    const result = db
      .prepare(
        `UPDATE feature_items SET locked_by = NULL, locked_at = NULL, status = 'pending'
       WHERE locked_by = ? AND status = 'in_progress' AND deleted_at IS NULL`
      )
      .run(sessionId) as RunResult;
    if (result.changes > 0) {
      log.info('items unlocked by session timeout', { sessionId, count: result.changes });
    }
    return result.changes;
  },

  /**
   * Get items grouped by completion status for a specific generator session.
   * Used by watchdog to build timeout notification payload.
   */
  getItemsBySession(
    sessionId: string,
    featureListId: string
  ): { completed: string[]; incomplete: string[] } {
    const items = db
      .prepare(
        `SELECT id, status FROM feature_items
       WHERE feature_list_id = ? AND (assigned_session_id = ? OR locked_by = ?) AND deleted_at IS NULL`
      )
      .all(featureListId, sessionId, sessionId) as Array<{ id: string; status: string }>;

    const completed = items.filter((i) => i.status === 'completed').map((i) => i.id);
    const incomplete = items.filter((i) => i.status !== 'completed').map((i) => i.id);
    return { completed, incomplete };
  },

  /** Update the budget_class of a feature list. */
  updateFeatureListBudgetClass(listId: string, budgetClass: string): boolean {
    const result = db
      .prepare('UPDATE feature_lists SET budget_class = ? WHERE id = ? AND deleted_at IS NULL')
      .run(budgetClass, listId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature list budget_class updated', { listId, budgetClass });
    }
    return result.changes > 0;
  },

  /** Update the budget_class of a feature item. */
  updateFeatureItemBudgetClass(itemId: string, budgetClass: string): boolean {
    const result = db
      .prepare('UPDATE feature_items SET budget_class = ? WHERE id = ? AND deleted_at IS NULL')
      .run(budgetClass, itemId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature item budget_class updated', { itemId, budgetClass });
    }
    return result.changes > 0;
  },

  /** Assign an item to a Generator session. */
  assignFeatureItem(itemId: string, sessionId: string): boolean {
    const result = db
      .prepare(
        'UPDATE feature_items SET assigned_session_id = ? WHERE id = ? AND deleted_at IS NULL'
      )
      .run(sessionId, itemId) as RunResult;
    if (result.changes > 0) {
      log.debug('feature item assigned', { itemId, sessionId });
    }
    return result.changes > 0;
  },

  getFeatureListSummary(listId: string):
    | {
        featureListId: string;
        cycleStartedAt: string | null;
        cycleEndedAt: string | null;
        cycleDurationMs: number | null;
        iterationCount: number;
        timeoutCount: number;
        rejectionCount: number;
        trueIterationCount: number;
        outcome: string | null;
        featureStats: FeatureStats;
        evaluatorIssues: { high: number; medium: number; low: number };
      }
    | undefined {
    // Verify FL exists
    const listRow = db
      .prepare('SELECT * FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
      .get(listId) as FeatureListRow | undefined;
    if (!listRow) return undefined;

    // Get all events for this FL
    const events = db
      .prepare(
        'SELECT * FROM harness_events WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(listId) as HarnessEventRow[];

    // Extract cycle timing from events
    const createdEvent = events.find((e) => e.event_type === 'feature_list_created');
    const cycleStartedAt = createdEvent?.created_at ?? null;

    // cycleEndedAt: last approved or evaluation_submitted event
    const endEvents = events.filter(
      (e) => e.event_type === 'approved' || e.event_type === 'evaluation_submitted'
    );
    const lastEndEvent = endEvents.length > 0 ? endEvents[endEvents.length - 1] : null;
    const cycleEndedAt = lastEndEvent?.created_at ?? null;

    // cycleDurationMs
    let cycleDurationMs: number | null = null;
    if (cycleStartedAt && cycleEndedAt) {
      cycleDurationMs = new Date(cycleEndedAt).getTime() - new Date(cycleStartedAt).getTime();
    }

    // iterationCount: count of evaluation_submitted events
    const iterationCount = events.filter((e) => e.event_type === 'evaluation_submitted').length;

    // timeoutCount: count of session_timeout events
    const timeoutCount = events.filter((e) => e.event_type === 'session_timeout').length;

    // rejectionCount: count of iteration_requested events
    const rejectionCount = events.filter((e) => e.event_type === 'iteration_requested').length;

    // trueIterationCount: rewrites driven by Evaluator rejection (spec §3d)
    const trueIterationCount = rejectionCount;

    // outcome: latest evaluation report's recommendation
    const latestEvalReport = db
      .prepare(
        'SELECT * FROM harness_reports WHERE feature_list_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
      )
      .get(listId, 'evaluation') as ReportRow | undefined;
    const outcome = latestEvalReport?.recommendation ?? null;

    // featureStats
    const featureStats = this.getFeatureStats(listId);

    // evaluatorIssues: from latest evaluation report payload.issues (phase2 + phase3)
    const evaluatorIssues = { high: 0, medium: 0, low: 0 };
    if (latestEvalReport) {
      try {
        const payload = JSON.parse(latestEvalReport.payload);
        const allIssues: Array<{ severity?: string }> = [
          ...((payload.phase2?.issues as Array<{ severity?: string }>) ?? []),
          ...((payload.phase3?.findings as Array<{ severity?: string }>) ?? []),
        ];
        for (const issue of allIssues) {
          if (issue.severity === 'high') evaluatorIssues.high++;
          else if (issue.severity === 'medium') evaluatorIssues.medium++;
          else if (issue.severity === 'low') evaluatorIssues.low++;
        }
      } catch {
        log.warn('failed to parse evaluation report payload for issues', {
          reportId: latestEvalReport.id,
        });
      }
    }

    return {
      featureListId: listId,
      cycleStartedAt,
      cycleEndedAt,
      cycleDurationMs,
      iterationCount,
      timeoutCount,
      rejectionCount,
      trueIterationCount,
      outcome,
      featureStats,
      evaluatorIssues,
    };
  },

  // ── Harness Reports ──

  createReport(
    id: string,
    sessionId: string,
    type: ReportType,
    payload: unknown,
    options: {
      relatedSessionId?: string | null;
      featureListId?: string | null;
      recommendation?: Recommendation | null;
    } = {}
  ): HarnessReport {
    const { relatedSessionId = null, featureListId = null, recommendation = null } = options;
    const payloadJson = JSON.stringify(payload);

    db.prepare(
      'INSERT INTO harness_reports (id, session_id, type, related_session_id, feature_list_id, payload, recommendation) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, sessionId, type, relatedSessionId, featureListId, payloadJson, recommendation);

    log.info('report created', { id, sessionId, type, recommendation });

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

  getReport(id: string): HarnessReport | undefined {
    const row = db
      .prepare('SELECT * FROM harness_reports WHERE id = ? AND deleted_at IS NULL')
      .get(id) as ReportRow | undefined;
    return row ? toHarnessReport(row) : undefined;
  },

  getReportsBySession(sessionId: string, type?: ReportType): HarnessReport[] {
    // Multi-key fallback (Sprint 1 / I1): in PGE workflows the caller often has
    // either the report author's own app session ID (stored in session_id) OR
    // the related role's app session ID (stored in related_session_id — e.g.
    // Planner holds the Generator's session ID but the evaluation report's
    // session_id is the Evaluator). Query the primary column first and fall
    // back to related_session_id if no rows are returned, so look-ups stay
    // correct regardless of which side the caller knows.
    let rows: ReportRow[];
    if (type) {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE session_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(sessionId, type) as ReportRow[];
    } else {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(sessionId) as ReportRow[];
    }
    if (rows.length === 0) {
      if (type) {
        rows = db
          .prepare(
            'SELECT * FROM harness_reports WHERE related_session_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC'
          )
          .all(sessionId, type) as ReportRow[];
      } else {
        rows = db
          .prepare(
            'SELECT * FROM harness_reports WHERE related_session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
          )
          .all(sessionId) as ReportRow[];
      }
    }
    return rows.map(toHarnessReport);
  },

  getReportByRelatedSession(
    relatedSessionId: string,
    type?: ReportType
  ): HarnessReport | undefined {
    let row: ReportRow | undefined;
    if (type) {
      row = db
        .prepare(
          'SELECT * FROM harness_reports WHERE related_session_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId, type) as ReportRow | undefined;
    } else {
      row = db
        .prepare(
          'SELECT * FROM harness_reports WHERE related_session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
        )
        .get(relatedSessionId) as ReportRow | undefined;
    }
    return row ? toHarnessReport(row) : undefined;
  },

  // ── Harness Sessions ──

  createHarnessSession(input: {
    sessionId: string;
    role: HarnessRole;
    parentSessionId?: string | null;
    featureListId?: string | null;
    assignedItems?: string[] | null;
    iteration?: number;
  }): HarnessSession {
    const {
      sessionId,
      role,
      parentSessionId = null,
      featureListId = null,
      assignedItems = null,
      iteration = 1,
    } = input;

    const assignedItemsJson = assignedItems ? JSON.stringify(assignedItems) : null;

    db.prepare(
      'INSERT INTO harness_sessions (session_id, role, parent_session_id, feature_list_id, assigned_items, iteration) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(sessionId, role, parentSessionId, featureListId, assignedItemsJson, iteration);

    log.info('harness session created', {
      sessionId,
      role,
      parentSessionId,
      featureListId,
      assignedItems,
    });

    return {
      sessionId,
      role,
      parentSessionId,
      featureListId,
      assignedItems,
      iteration,
      status: 'active',
      deletedAt: null,
      createdAt: new Date().toISOString(),
    };
  },

  getHarnessSession(sessionId: string): HarnessSession | undefined {
    const row = db
      .prepare('SELECT * FROM harness_sessions WHERE session_id = ? AND deleted_at IS NULL')
      .get(sessionId) as HarnessSessionRow | undefined;
    return row ? toHarnessSession(row) : undefined;
  },

  getHarnessSessionsByParent(parentSessionId: string): HarnessSession[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_sessions WHERE parent_session_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(parentSessionId) as HarnessSessionRow[];
    return rows.map(toHarnessSession);
  },

  getHarnessSessionsByFeatureList(featureListId: string): HarnessSession[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_sessions WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(featureListId) as HarnessSessionRow[];
    return rows.map(toHarnessSession);
  },

  updateHarnessSessionIteration(sessionId: string, iteration: number): boolean {
    const result = db
      .prepare(
        'UPDATE harness_sessions SET iteration = ? WHERE session_id = ? AND deleted_at IS NULL'
      )
      .run(iteration, sessionId) as RunResult;
    return result.changes > 0;
  },

  updateHarnessSessionAssignedItems(sessionId: string, assignedItems: string[]): boolean {
    const json = JSON.stringify(assignedItems);
    const result = db
      .prepare(
        'UPDATE harness_sessions SET assigned_items = ? WHERE session_id = ? AND deleted_at IS NULL'
      )
      .run(json, sessionId) as RunResult;
    if (result.changes > 0) {
      log.debug('harness session assigned_items updated', { sessionId, assignedItems });
    }
    return result.changes > 0;
  },

  // F-I2-2: Generator-level sub-worktree isolation.
  // 2026-06-04: parentWorktreePath added so cherry-pick can target the
  // correct branch instead of process.cwd() (always main repo).
  setSubWorktreeInfo(
    sessionId: string,
    subWorktreePath: string,
    subBranchName: string,
    parentWorktreePath: string
  ): void {
    db.prepare(
      'UPDATE harness_sessions SET sub_worktree_path = ?, sub_branch_name = ?, parent_worktree_path = ? WHERE session_id = ?'
    ).run(subWorktreePath || null, subBranchName || null, parentWorktreePath || null, sessionId);
  },

  getSubWorktreeInfo(sessionId: string): {
    subWorktreePath: string | null;
    subBranchName: string | null;
    parentWorktreePath: string | null;
  } | null {
    const row = db
      .prepare(
        'SELECT sub_worktree_path, sub_branch_name, parent_worktree_path FROM harness_sessions WHERE session_id = ?'
      )
      .get(sessionId) as
      | {
          sub_worktree_path: string | null;
          sub_branch_name: string | null;
          parent_worktree_path: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      subWorktreePath: row.sub_worktree_path,
      subBranchName: row.sub_branch_name,
      parentWorktreePath: row.parent_worktree_path,
    };
  },

  // ── Harness Events ──

  createEvent(input: {
    featureListId: string;
    eventType: HarnessEventType;
    sessionId?: string | null;
    payload?: Record<string, unknown> | null;
  }): HarnessEvent {
    const { featureListId, eventType, sessionId = null, payload = null } = input;
    const payloadJson = payload ? JSON.stringify(payload) : null;

    const result = db
      .prepare(
        'INSERT INTO harness_events (feature_list_id, event_type, session_id, payload) VALUES (?, ?, ?, ?)'
      )
      .run(featureListId, eventType, sessionId, payloadJson) as { lastInsertRowid: number };

    log.debug('harness event recorded', { featureListId, eventType, sessionId });

    // S3 Event Bus mirror — must never break the source write.
    try {
      // Cheap lookup of project_path; if FL is gone (shouldn't happen — FK guards
      // this) just emit with project_path: null.
      const fl = db
        .prepare('SELECT project_path FROM feature_lists WHERE id = ?')
        .get(featureListId) as { project_path: string | null } | undefined;
      emitEvent({
        source: 'harness',
        event_type: eventType,
        session_id: sessionId ?? null,
        project_path: fl?.project_path ?? null,
        source_pk: featureListId,
        // Match harness_events.payload semantics: null payload → no JSON.
        payload: payload ?? undefined,
      });
    } catch (err) {
      log.warn('event-bus emit failed for harness event (continuing)', {
        err,
        featureListId,
        eventType,
      });
    }

    return {
      id: Number(result.lastInsertRowid),
      featureListId,
      eventType,
      sessionId,
      payload,
      createdAt: new Date().toISOString(),
    };
  },

  getEventsByFeatureList(featureListId: string): HarnessEvent[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_events WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(featureListId) as HarnessEventRow[];
    return rows.map(toHarnessEvent);
  },

  // ── Reports (补齐) ──

  getReportsByFeatureList(featureListId: string, type?: ReportType): HarnessReport[] {
    let rows: ReportRow[];
    if (type) {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE feature_list_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(featureListId, type) as ReportRow[];
    } else {
      rows = db
        .prepare(
          'SELECT * FROM harness_reports WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
        )
        .all(featureListId) as ReportRow[];
    }
    return rows.map(toHarnessReport);
  },

  // Sprint 1 / I1 fallback: when the caller only knows the FL ID (e.g. Planner
  // never resolved the Generator/Evaluator session IDs to begin with), list all
  // reports under that FL so the caller can pick by role/type without a
  // separate session lookup. Behaviour-identical to getReportsByFeatureList;
  // kept as a distinct, intent-revealing name referenced by the new
  // `list_reports` MCP tool and the by-feature-list route.
  listReportsByFeatureList(featureListId: string, type?: ReportType): HarnessReport[] {
    return harnessDb.getReportsByFeatureList(featureListId, type);
  },

  // ── Dependencies ──

  /** Add a dependency between two entities (FL or Item). Returns null if duplicate. */
  addDependency(
    id: string,
    sourceType: DependencyEntityType,
    sourceId: string,
    dependsOnType: DependencyEntityType,
    dependsOnId: string,
    onResolve: 'notify' | 'auto_dispatch' = 'notify'
  ): HarnessDependency | null {
    // Validate that both entities exist
    const sourceExists = this._entityExists(sourceType, sourceId);
    if (!sourceExists) {
      throw new Error(
        `Source entity not found: ${sourceType} "${sourceId}". ` +
          `Ensure the ID exists before creating a dependency.`
      );
    }
    const dependsOnExists = this._entityExists(dependsOnType, dependsOnId);
    if (!dependsOnExists) {
      throw new Error(
        `Depends-on entity not found: ${dependsOnType} "${dependsOnId}". ` +
          `Ensure the ID exists before creating a dependency.`
      );
    }

    const result = db
      .prepare(
        'INSERT OR IGNORE INTO harness_dependencies (id, source_type, source_id, depends_on_type, depends_on_id, on_resolve) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, sourceType, sourceId, dependsOnType, dependsOnId, onResolve) as RunResult;

    if (result.changes === 0) {
      log.debug('dependency already exists', { sourceId, dependsOnId });
      return null;
    }

    log.info('dependency added', {
      id,
      sourceType,
      sourceId,
      dependsOnType,
      dependsOnId,
      onResolve,
    });

    // Record event — find associated FL for the event
    const featureListId = this._resolveFeatureListId(sourceType, sourceId);
    if (featureListId) {
      try {
        this.createEvent({
          featureListId,
          eventType: 'dependency_added',
          payload: {
            dependencyId: id,
            sourceType,
            sourceId,
            dependsOnType,
            dependsOnId,
            onResolve,
          },
        });
      } catch (err) {
        log.warn('failed to record dependency_added event', { err });
      }
    }

    return {
      id,
      sourceType,
      sourceId,
      dependsOnType,
      dependsOnId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  },

  /** Get all dependencies for a given entity. */
  getDependencies(sourceType: DependencyEntityType, sourceId: string): HarnessDependency[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_dependencies WHERE source_type = ? AND source_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(sourceType, sourceId) as DependencyRow[];
    return rows.map(toDependency);
  },

  /** Get all entities that depend on a given entity. */
  getDependents(dependsOnType: DependencyEntityType, dependsOnId: string): HarnessDependency[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_dependencies WHERE depends_on_type = ? AND depends_on_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(dependsOnType, dependsOnId) as DependencyRow[];
    return rows.map(toDependency);
  },

  /**
   * F-I8-2: get all dependencies that target a given entity, projected for
   * the auto-dispatch path. `resolved_at` is derived from `status='resolved'`
   * because our schema tracks resolution via the `status` column rather than
   * a dedicated timestamp (see specDrift in F-I8-2 report).
   */
  getDependenciesByTarget(targetId: string): Array<{
    source_id: string;
    source_type: string;
    on_resolve: string;
    resolved_at: string | null;
  }> {
    const rows = db
      .prepare(
        "SELECT source_id, source_type, COALESCE(on_resolve, 'notify') AS on_resolve, status FROM harness_dependencies WHERE depends_on_id = ? AND deleted_at IS NULL"
      )
      .all(targetId) as Array<{
      source_id: string;
      source_type: string;
      on_resolve: string;
      status: string;
    }>;
    return rows.map((r) => ({
      source_id: r.source_id,
      source_type: r.source_type,
      on_resolve: r.on_resolve,
      resolved_at: r.status === 'resolved' ? 'resolved' : null,
    }));
  },

  /**
   * F-I8-2: get all dependencies sourced from a given entity, projected for
   * the auto-dispatch path. `resolved_at` derivation mirrors
   * `getDependenciesByTarget`.
   */
  getDependenciesBySource(
    sourceId: string
  ): Array<{ depends_on_id: string; resolved_at: string | null }> {
    const rows = db
      .prepare(
        'SELECT depends_on_id, status FROM harness_dependencies WHERE source_id = ? AND deleted_at IS NULL'
      )
      .all(sourceId) as Array<{ depends_on_id: string; status: string }>;
    return rows.map((r) => ({
      depends_on_id: r.depends_on_id,
      resolved_at: r.status === 'resolved' ? 'resolved' : null,
    }));
  },

  /** F-I8-2: fetch a single feature_item's status + dispatch_brief. */
  getFeatureItem(itemId: string): { status: string; dispatch_brief: string | null } | undefined {
    return db
      .prepare(
        'SELECT status, dispatch_brief FROM feature_items WHERE id = ? AND deleted_at IS NULL'
      )
      .get(itemId) as { status: string; dispatch_brief: string | null } | undefined;
  },

  /**
   * F-D2 (Sprint 4): full feature_item row for `dispatchAutoGenerator`
   * envelope composition. Unlike `getFeatureItem`, this returns the
   * fields needed to build a Generator initial message — `brief`,
   * parsed `scope_files`, and `dispatch_brief` — without forcing the
   * caller to hand-craft another SELECT or import `toFeatureItem`.
   */
  getFeatureItemFull(itemId: string):
    | {
        id: string;
        status: string;
        brief: string | null;
        scope_files: string[] | null;
        dispatch_brief: string | null;
      }
    | undefined {
    const row = db
      .prepare(
        'SELECT id, status, brief, scope_files, dispatch_brief FROM feature_items WHERE id = ? AND deleted_at IS NULL'
      )
      .get(itemId) as
      | {
          id: string;
          status: string;
          brief: string | null;
          scope_files: string | null;
          dispatch_brief: string | null;
        }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      status: row.status,
      brief: row.brief,
      scope_files: row.scope_files ? (JSON.parse(row.scope_files) as string[]) : null,
      dispatch_brief: row.dispatch_brief,
    };
  },

  /** F-D1 (Sprint 4): write the auto-dispatch brief for a feature item. */
  setDispatchBrief(itemId: string, brief: string): void {
    db.prepare(
      'UPDATE feature_items SET dispatch_brief = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL'
    ).run(brief, itemId);
    log.debug('feature item dispatch_brief updated', { itemId, length: brief.length });
  },

  /** Get all dependencies involving items in a feature list OR the FL itself. */
  getDependenciesByFeatureList(featureListId: string): HarnessDependency[] {
    // Item IDs for the feature_item-scoped half.
    const itemRows = db
      .prepare('SELECT id FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL')
      .all(featureListId) as { id: string }[];
    const itemIds = itemRows.map((r) => r.id);

    const collected = new Map<string, DependencyRow>();

    if (itemIds.length > 0) {
      const placeholders = itemIds.map(() => '?').join(',');
      const itemDeps = db
        .prepare(
          `SELECT * FROM harness_dependencies
           WHERE deleted_at IS NULL
             AND (
               (source_type = 'feature_item' AND source_id IN (${placeholders}))
               OR (depends_on_type = 'feature_item' AND depends_on_id IN (${placeholders}))
             )`
        )
        .all(...itemIds, ...itemIds) as DependencyRow[];
      for (const row of itemDeps) collected.set(row.id, row);
    }

    // FL-scoped half — runs regardless of item count.
    const flDeps = db
      .prepare(
        `SELECT * FROM harness_dependencies
         WHERE deleted_at IS NULL
           AND (
             (source_type = 'feature_list' AND source_id = ?)
             OR (depends_on_type = 'feature_list' AND depends_on_id = ?)
           )`
      )
      .all(featureListId, featureListId) as DependencyRow[];
    for (const row of flDeps) collected.set(row.id, row);

    const merged = Array.from(collected.values()).sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
    return merged.map(toDependency);
  },

  /** Check if all dependencies for an entity are resolved. */
  checkDependenciesResolved(
    sourceType: DependencyEntityType,
    sourceId: string
  ): { allResolved: boolean; pending: HarnessDependency[] } {
    const deps = this.getDependencies(sourceType, sourceId);
    const pending = deps.filter((d) => d.status === 'pending');
    return { allResolved: pending.length === 0, pending };
  },

  /** Mark a specific dependency as resolved. */
  resolveDependency(sourceId: string, dependsOnId: string): boolean {
    const result = db
      .prepare(
        "UPDATE harness_dependencies SET status = 'resolved' WHERE source_id = ? AND depends_on_id = ? AND status = 'pending' AND deleted_at IS NULL"
      )
      .run(sourceId, dependsOnId) as RunResult;

    if (result.changes > 0) {
      log.info('dependency resolved', { sourceId, dependsOnId });

      // Record event
      const dep = db
        .prepare(
          'SELECT * FROM harness_dependencies WHERE source_id = ? AND depends_on_id = ? AND deleted_at IS NULL'
        )
        .get(sourceId, dependsOnId) as DependencyRow | undefined;
      if (dep) {
        const featureListId = this._resolveFeatureListId(
          dep.source_type as DependencyEntityType,
          dep.source_id
        );
        if (featureListId) {
          try {
            this.createEvent({
              featureListId,
              eventType: 'dependency_resolved',
              payload: { dependencyId: dep.id, sourceId, dependsOnId },
            });
          } catch (err) {
            log.warn('failed to record dependency_resolved event', { err });
          }
        }
      }
    }
    return result.changes > 0;
  },

  /**
   * Resolve all dependencies that depend on a given entity.
   * Called when an FL is approved or an Item is completed.
   */
  resolveAllDependentsOf(dependsOnType: DependencyEntityType, dependsOnId: string): number {
    const dependents = this.getDependents(dependsOnType, dependsOnId);
    let resolved = 0;
    for (const dep of dependents) {
      if (dep.status === 'pending') {
        const ok = this.resolveDependency(dep.sourceId, dependsOnId);
        if (ok) resolved++;
      }
    }
    if (resolved > 0) {
      log.info('auto-resolved dependencies', { dependsOnType, dependsOnId, resolved });
    }
    return resolved;
  },

  /** Helper: resolve the FL ID for a dependency entity. */
  _resolveFeatureListId(entityType: DependencyEntityType, entityId: string): string | null {
    if (entityType === 'feature_list') return entityId;
    // For feature_item, extract FL ID from the item
    const item = db
      .prepare('SELECT feature_list_id FROM feature_items WHERE id = ? AND deleted_at IS NULL')
      .get(entityId) as { feature_list_id: string } | undefined;
    return item?.feature_list_id ?? null;
  },

  /** Check if a feature_list or feature_item entity exists (not soft-deleted). */
  _entityExists(entityType: DependencyEntityType, entityId: string): boolean {
    const table = entityType === 'feature_list' ? 'feature_lists' : 'feature_items';
    const row = db
      .prepare(`SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`)
      .get(entityId);
    return !!row;
  },

  // ── Soft Delete Operations ──

  softDeleteFeatureList(featureListId: string): SoftDeleteResult {
    const now = new Date().toISOString();
    const errors: string[] = [];
    let deleted = 0;

    const transaction = db.transaction(() => {
      // Soft-delete the feature list
      const listResult = db
        .prepare('UPDATE feature_lists SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
        .run(now, featureListId) as RunResult;
      deleted += listResult.changes;

      // MI-009: cascade lock release on associated feature items BEFORE
      // soft-delete. Without this, owner Generators believe they still
      // hold the lock and `update_feature` returns "locked by" / 404.
      // Acceptance proof required a SQL hack to recover stuck Generators.
      const lockClearResult = db
        .prepare(
          'UPDATE feature_items SET locked_by = NULL, locked_at = NULL, assigned_session_id = NULL WHERE feature_list_id = ? AND deleted_at IS NULL'
        )
        .run(featureListId) as RunResult;
      log.debug('feature_items locks cleared on FL delete', {
        featureListId,
        cleared: lockClearResult.changes,
      });

      // Soft-delete associated feature items
      const itemResult = db
        .prepare(
          'UPDATE feature_items SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL'
        )
        .run(now, featureListId) as RunResult;
      deleted += itemResult.changes;

      // Soft-delete associated reports
      const reportResult = db
        .prepare(
          'UPDATE harness_reports SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL'
        )
        .run(now, featureListId) as RunResult;
      deleted += reportResult.changes;

      // Soft-delete associated events
      const eventResult = db
        .prepare(
          'UPDATE harness_events SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL'
        )
        .run(now, featureListId) as RunResult;
      deleted += eventResult.changes;

      // Soft-delete associated harness sessions
      const sessionResult = db
        .prepare(
          'UPDATE harness_sessions SET deleted_at = ? WHERE feature_list_id = ? AND deleted_at IS NULL'
        )
        .run(now, featureListId) as RunResult;
      deleted += sessionResult.changes;
    });

    try {
      transaction();
      log.info('feature list soft-deleted', { featureListId, deleted });
    } catch (err) {
      errors.push((err as Error).message);
      log.error('failed to soft-delete feature list', { featureListId, err });
    }

    return { deleted, errors };
  },

  softDeleteReport(reportId: string): SoftDeleteResult {
    const now = new Date().toISOString();
    const errors: string[] = [];
    let deleted = 0;

    try {
      const result = db
        .prepare('UPDATE harness_reports SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
        .run(now, reportId) as RunResult;
      deleted = result.changes;
      if (deleted > 0) {
        log.info('report soft-deleted', { reportId });
      }
    } catch (err) {
      errors.push((err as Error).message);
      log.error('failed to soft-delete report', { reportId, err });
    }

    return { deleted, errors };
  },

  softDeleteHarnessSession(sessionId: string): SoftDeleteResult {
    const now = new Date().toISOString();
    const errors: string[] = [];
    let deleted = 0;

    try {
      const result = db
        .prepare(
          'UPDATE harness_sessions SET deleted_at = ? WHERE session_id = ? AND deleted_at IS NULL'
        )
        .run(now, sessionId) as RunResult;
      deleted = result.changes;
      if (deleted > 0) {
        log.info('harness session soft-deleted', { sessionId });
      }
    } catch (err) {
      errors.push((err as Error).message);
      log.error('failed to soft-delete harness session', { sessionId, err });
    }

    return { deleted, errors };
  },

  // ── Existence Check ──

  /**
   * Batch check: returns the Set of app session IDs (from the provided list)
   * that own a feature list (i.e. are Planner sessions).
   */
  getFeatureListSessionIds(appSessionIds: string[]): Set<string> {
    if (appSessionIds.length === 0) return new Set();
    const placeholders = appSessionIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT DISTINCT session_id FROM feature_lists WHERE session_id IN (${placeholders}) AND deleted_at IS NULL`
      )
      .all(...appSessionIds) as { session_id: string }[];
    return new Set(rows.map((r) => r.session_id));
  },

  checkSessionHasData(sessionId: string): {
    hasFeatureList: boolean;
    hasReports: boolean;
    hasLinkedReports: boolean;
    hasData: boolean;
  } {
    const featureListRow = db
      .prepare(
        'SELECT EXISTS(SELECT 1 FROM feature_lists WHERE session_id = ? AND deleted_at IS NULL) as hasFeatureList'
      )
      .get(sessionId) as { hasFeatureList: number };

    const reportsRow = db
      .prepare(
        'SELECT EXISTS(SELECT 1 FROM harness_reports WHERE session_id = ? AND deleted_at IS NULL) as hasReports'
      )
      .get(sessionId) as { hasReports: number };

    const linkedReportsRow = db
      .prepare(
        `SELECT EXISTS(
          SELECT 1 FROM harness_reports hr
          JOIN feature_lists fl ON hr.feature_list_id = fl.id
          WHERE fl.session_id = ? AND hr.deleted_at IS NULL AND fl.deleted_at IS NULL
        ) as hasLinkedReports`
      )
      .get(sessionId) as { hasLinkedReports: number };

    const hasFeatureList = featureListRow.hasFeatureList === 1;
    const hasReports = reportsRow.hasReports === 1;
    const hasLinkedReports = linkedReportsRow.hasLinkedReports === 1;
    const hasData = hasFeatureList; // Only Planner sessions (FL owners) should show the panel

    log.debug('checkSessionHasData', {
      sessionId,
      hasFeatureList,
      hasReports,
      hasLinkedReports,
      hasData,
    });

    return { hasFeatureList, hasReports, hasLinkedReports, hasData };
  },

  // ── Status Update Operations ──

  updateHarnessSessionStatus(sessionId: string, status: HarnessSessionStatus): boolean {
    const result = db
      .prepare('UPDATE harness_sessions SET status = ? WHERE session_id = ? AND deleted_at IS NULL')
      .run(status, sessionId) as RunResult;
    if (result.changes > 0) {
      log.info('harness session status updated', { sessionId, status });
    }
    return result.changes > 0;
  },

  // ── Harness Metrics ──

  createMetrics(input: {
    id: string;
    sessionId: string;
    featureListId?: string | null;
    role: string;
    itemsAssigned?: number;
    itemsCompleted?: number;
    durationMs?: number | null;
    timedOut?: boolean;
    contextCompressed?: boolean;
    messageCount?: number;
    toolCallCount?: number;
  }): void {
    const {
      id,
      sessionId,
      featureListId = null,
      role,
      itemsAssigned = 0,
      itemsCompleted = 0,
      durationMs = null,
      timedOut = false,
      contextCompressed = false,
      messageCount = 0,
      toolCallCount = 0,
    } = input;

    db.prepare(
      `INSERT INTO harness_metrics (id, session_id, feature_list_id, role, items_assigned, items_completed, duration_ms, timed_out, context_compressed, message_count, tool_call_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      sessionId,
      featureListId,
      role,
      itemsAssigned,
      itemsCompleted,
      durationMs,
      timedOut ? 1 : 0,
      contextCompressed ? 1 : 0,
      messageCount,
      toolCallCount
    );

    log.info('harness metrics created', { id, sessionId, role, timedOut });
  },

  getMetricsBySession(sessionId: string): HarnessMetrics | null {
    const row = db
      .prepare('SELECT * FROM harness_metrics WHERE session_id = ? AND deleted_at IS NULL')
      .get(sessionId) as HarnessMetricsRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      sessionId: row.session_id,
      featureListId: row.feature_list_id,
      role: row.role as HarnessRole,
      itemsAssigned: row.items_assigned,
      itemsCompleted: row.items_completed,
      durationMs: row.duration_ms,
      timedOut: row.timed_out === 1,
      contextCompressed: row.context_compressed === 1,
      messageCount: row.message_count,
      toolCallCount: row.tool_call_count,
      createdAt: row.created_at,
    };
  },

  getMetricsByFeatureList(featureListId: string): HarnessMetrics[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_metrics WHERE feature_list_id = ? AND deleted_at IS NULL ORDER BY created_at'
      )
      .all(featureListId) as HarnessMetricsRow[];
    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      featureListId: row.feature_list_id,
      role: row.role as HarnessRole,
      itemsAssigned: row.items_assigned,
      itemsCompleted: row.items_completed,
      durationMs: row.duration_ms,
      timedOut: row.timed_out === 1,
      contextCompressed: row.context_compressed === 1,
      messageCount: row.message_count,
      toolCallCount: row.tool_call_count,
      createdAt: row.created_at,
    }));
  },

  getAnalytics(options?: {
    projectPath?: string;
    dateFrom?: string;
    dateTo?: string;
    groupBy?: HarnessAnalyticsGroupBy;
  }): HarnessMetricsAggregate {
    const groupBy: HarnessAnalyticsGroupBy = options?.groupBy ?? 'session';

    // Build WHERE clauses
    const conditions: string[] = ['fl.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (options?.projectPath) {
      conditions.push('fl.project_path = ?');
      params.push(options.projectPath);
    }
    if (options?.dateFrom) {
      conditions.push('fl.created_at >= ?');
      params.push(options.dateFrom);
    }
    if (options?.dateTo) {
      conditions.push('fl.created_at <= ?');
      params.push(options.dateTo);
    }
    const where = conditions.join(' AND ');

    // Scope
    const scopeRow = db
      .prepare(
        `SELECT COUNT(*) as fl_count, MIN(fl.created_at) as min_date, MAX(fl.created_at) as max_date
         FROM feature_lists fl WHERE ${where}`
      )
      .get(...params) as { fl_count: number; min_date: string | null; max_date: string | null };
    const itemCountRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM feature_items fi
         JOIN feature_lists fl ON fi.feature_list_id = fl.id
         WHERE ${where} AND fi.deleted_at IS NULL`
      )
      .get(...params) as { cnt: number };

    // Completion rate
    const completionRow = db
      .prepare(
        `SELECT
           COUNT(CASE WHEN fi.status = 'completed' THEN 1 END) as completed,
           COUNT(*) as total
         FROM feature_items fi
         JOIN feature_lists fl ON fi.feature_list_id = fl.id
         WHERE ${where} AND fi.deleted_at IS NULL`
      )
      .get(...params) as { completed: number; total: number };
    const completionRate =
      completionRow.total > 0 ? completionRow.completed / completionRow.total : 0;

    // Iteration stats from events
    const iterationRows = db
      .prepare(
        `SELECT
           he.feature_list_id,
           SUM(CASE WHEN he.event_type = 'evaluation_submitted' THEN 1 ELSE 0 END) as eval_count,
           SUM(CASE WHEN he.event_type = 'session_timeout' THEN 1 ELSE 0 END) as timeout_count,
           SUM(CASE WHEN he.event_type = 'iteration_requested' THEN 1 ELSE 0 END) as rejection_count
         FROM harness_events he
         JOIN feature_lists fl ON he.feature_list_id = fl.id
         WHERE ${where} AND he.deleted_at IS NULL
         GROUP BY he.feature_list_id`
      )
      .all(...params) as Array<{
      feature_list_id: string;
      eval_count: number;
      timeout_count: number;
      rejection_count: number;
    }>;
    const totalTimeouts = iterationRows.reduce((s, r) => s + r.timeout_count, 0);
    const totalRejections = iterationRows.reduce((s, r) => s + r.rejection_count, 0);
    const totalEvals = iterationRows.reduce((s, r) => s + r.eval_count, 0);
    const avgIterations = iterationRows.length > 0 ? totalEvals / iterationRows.length : 0;

    // First-pass approval rate: FLs where the first evaluation was 'approve'
    const firstPassRows = db
      .prepare(
        `SELECT hr.feature_list_id, hr.recommendation
         FROM harness_reports hr
         JOIN feature_lists fl ON hr.feature_list_id = fl.id
         WHERE ${where} AND hr.type = 'evaluation' AND hr.deleted_at IS NULL
         ORDER BY hr.created_at`
      )
      .all(...params) as Array<{ feature_list_id: string; recommendation: string }>;
    const firstByFL = new Map<string, string>();
    for (const row of firstPassRows) {
      if (!firstByFL.has(row.feature_list_id)) {
        firstByFL.set(row.feature_list_id, row.recommendation);
      }
    }
    const approvedFirst = [...firstByFL.values()].filter((r) => r === 'approve').length;
    const firstPassRate = firstByFL.size > 0 ? approvedFirst / firstByFL.size : 0;

    // Duration stats. groupBy controls the bucketing dimension for the
    // cycle-duration aggregate: 'session' uses raw per-session durations,
    // 'day'/'week' averages by calendar bucket of metrics.created_at first
    // then averages the buckets (keeps small-volume days from dominating).
    const groupExpr =
      groupBy === 'day'
        ? "strftime('%Y-%m-%d', hm.created_at)"
        : groupBy === 'week'
          ? "strftime('%Y-%W', hm.created_at)"
          : null;

    const baseDurationFilter = `${where} AND hm.duration_ms IS NOT NULL AND hm.deleted_at IS NULL`;

    const cycleDurations: number[] = groupExpr
      ? (
          db
            .prepare(
              `SELECT AVG(hm.duration_ms) as ms
               FROM harness_metrics hm
               JOIN feature_lists fl ON hm.feature_list_id = fl.id
               WHERE ${baseDurationFilter}
               GROUP BY ${groupExpr}
               HAVING ms IS NOT NULL
               ORDER BY ms`
            )
            .all(...params) as Array<{ ms: number }>
        ).map((r) => r.ms)
      : (
          db
            .prepare(
              `SELECT hm.duration_ms as ms
               FROM harness_metrics hm
               JOIN feature_lists fl ON hm.feature_list_id = fl.id
               WHERE ${baseDurationFilter}
               ORDER BY ms`
            )
            .all(...params) as Array<{ ms: number }>
        ).map((r) => r.ms);

    const avgCycleMs =
      cycleDurations.length > 0
        ? cycleDurations.reduce((s, d) => s + d, 0) / cycleDurations.length
        : 0;
    const p50CycleMs =
      cycleDurations.length > 0 ? cycleDurations[Math.floor(cycleDurations.length / 2)] : 0;

    // Per-role average duration (always raw average — role split is
    // orthogonal to groupBy bucketing).
    const roleAvgRows = db
      .prepare(
        `SELECT hm.role as role, AVG(hm.duration_ms) as avg_ms
         FROM harness_metrics hm
         JOIN feature_lists fl ON hm.feature_list_id = fl.id
         WHERE ${baseDurationFilter}
         GROUP BY hm.role`
      )
      .all(...params) as Array<{ role: string; avg_ms: number | null }>;
    let generatorAvgMs = 0;
    let evaluatorAvgMs = 0;
    for (const row of roleAvgRows) {
      if (row.role === 'generator') generatorAvgMs = row.avg_ms ?? 0;
      else if (row.role === 'evaluator') evaluatorAvgMs = row.avg_ms ?? 0;
    }

    // Cycle-duration buckets: <5min fast, 5–30min normal, >30min slow.
    const byBucket = { fast: 0, normal: 0, slow: 0 };
    const FIVE_MIN = 5 * 60 * 1000;
    const THIRTY_MIN = 30 * 60 * 1000;
    for (const ms of cycleDurations) {
      if (ms < FIVE_MIN) byBucket.fast += 1;
      else if (ms <= THIRTY_MIN) byBucket.normal += 1;
      else byBucket.slow += 1;
    }

    // Issue stats from evaluation reports. topReasons aggregates by category
    // (falls back to first token of description when category is absent),
    // takes the top 5 by count.
    const issuesBySeverity = { high: 0, medium: 0, low: 0 };
    const issuesByCategory: Record<string, number> = {};
    const reasonCounts: Record<string, number> = {};
    const evalReports = db
      .prepare(
        `SELECT hr.payload
         FROM harness_reports hr
         JOIN feature_lists fl ON hr.feature_list_id = fl.id
         WHERE ${where} AND hr.type = 'evaluation' AND hr.deleted_at IS NULL`
      )
      .all(...params) as Array<{ payload: string }>;
    for (const report of evalReports) {
      try {
        const payload = JSON.parse(report.payload);
        const allIssues: Array<{
          severity?: string;
          category?: string;
          description?: string;
        }> = [
          ...((payload.phase2?.issues as Array<{
            severity?: string;
            category?: string;
            description?: string;
          }>) ?? []),
          ...((payload.phase3?.findings as Array<{
            severity?: string;
            category?: string;
            description?: string;
          }>) ?? []),
        ];
        for (const issue of allIssues) {
          if (issue.severity === 'high') issuesBySeverity.high++;
          else if (issue.severity === 'medium') issuesBySeverity.medium++;
          else if (issue.severity === 'low') issuesBySeverity.low++;
          if (issue.category) {
            issuesByCategory[issue.category] = (issuesByCategory[issue.category] ?? 0) + 1;
          }
          const reasonKey =
            issue.category ?? (issue.description ? issue.description.trim().split(/\s+/)[0] : null);
          if (reasonKey) {
            reasonCounts[reasonKey] = (reasonCounts[reasonKey] ?? 0) + 1;
          }
        }
      } catch {
        // skip malformed payloads
      }
    }
    const topReasons = Object.entries(reasonCounts)
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      groupBy,
      scope: {
        flCount: scopeRow.fl_count,
        itemCount: itemCountRow.cnt,
        dateRange: [scopeRow.min_date, scopeRow.max_date],
      },
      completion: { rate: completionRate },
      iterations: {
        timeoutCount: totalTimeouts,
        rejectionCount: totalRejections,
        avgIterationsPerFL: avgIterations,
        firstPassApprovalRate: firstPassRate,
      },
      duration: { avgCycleMs, p50CycleMs, generatorAvgMs, evaluatorAvgMs, byBucket },
      issues: { bySeverity: issuesBySeverity, byCategory: issuesByCategory, topReasons },
    };
  },
};
