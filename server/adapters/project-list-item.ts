import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { DiscoveredProject } from '@server/projects/index';
import type { ProjectListItem, SessionListItem } from '@shared/models/index';

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Date(value).toISOString() : null;
  }
  return null;
}

function minIso(values: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  for (const v of values) {
    const iso = toIsoString(v);
    if (!iso) continue;
    if (!best || iso < best) best = iso;
  }
  return best;
}

export function toProjectListItem(input: {
  discoveredProject: DiscoveredProject;
  sessions: SessionListItem[];
  appSessions?: DbAppSessionRow[] | null;
  sessionCount?: number;
}): ProjectListItem {
  const { discoveredProject, sessions, appSessions, sessionCount } = input;

  const createdAt =
    minIso((appSessions ?? []).map((s) => s.created_at)) ?? new Date().toISOString();

  const lastAccessed = sessions[0]?.lastActivity ?? undefined;

  // Sum cost from all app sessions for this project
  const totalCostUsd = (appSessions ?? []).reduce((sum, s) => sum + (s.cost_usd || 0), 0);

  return {
    id: discoveredProject.name,
    name: discoveredProject.name,
    displayName: discoveredProject.displayName || undefined,
    path: discoveredProject.path,
    type: 'local',
    created_at: createdAt,
    last_accessed: lastAccessed,
    sessions,
    sessionMeta: discoveredProject.sessionMeta
      ? {
          hasMore: discoveredProject.sessionMeta.hasMore,
          totalCount: Math.max(discoveredProject.sessionMeta.total || 0, sessions.length),
        }
      : undefined,
    sessionCount,
    totalCostUsd: totalCostUsd > 0 ? totalCostUsd : undefined,
    taskmaster: discoveredProject.taskmaster,
  };
}
