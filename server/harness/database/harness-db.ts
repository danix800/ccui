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
