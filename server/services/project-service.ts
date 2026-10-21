/**
 * Project Service
 *
 * Business logic layer for project management.
 * Handles project discovery, configuration, and lifecycle operations.
 *
 * @module services/project-service
 */

import { toProjectListItem } from '@server/adapters/project-list-item';
import { toSessionListItem } from '@server/adapters/session-list-item';
import { sessionLinksDb } from '@server/database/knowledge';
import { harnessDb } from '@server/harness/database/harness-db';
import { loadProjectConfig } from '@server/projects/config';
import {
  getProjects as getProjectsData,
  addProjectManually as addProject,
  renameProject as renameProjectData,
  deleteProject as deleteProjectData,
  isProjectEmpty,
  type DiscoveredProject,
  type ProgressCallback,
} from '@server/projects/index';
import appSessionService from '@server/services/app-session-service';
import sessionService from '@server/services/session-service';
import { getGitInfo } from '@server/utils/gitConfig';

import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { ProjectListItem, SessionListResultDto } from '@shared/models/index';
import type { SessionProvider } from '@shared/models/internal';

interface ListProjectsOptions {
  refresh?: boolean;
  includeSessionCounts?: boolean;
  progressCallback?: ProgressCallback | null;
}

type ProviderSessionMeta = {
  provider: SessionProvider;
  providerSessionId: string;
  summary?: string | null;
  title?: string | null;
  messageCount?: number | null;
  lastActivity?: string | Date | null;
};

interface DeleteProjectOptions {
  force?: boolean;
}

interface SessionOptions {
  limit?: number;
  offset?: number;
}

interface AddProjectResult {
  success: boolean;
  projectName: string;
  displayName?: string;
  path: string;
}

interface ProjectStats {
  projectName: string;
  displayName?: string;
  path?: string;
  totalSessions: number;
  providers: string[];
}

interface CacheEntry {
  data: ProjectListItem[];
  timestamp: number;
}

/**
 * Project Service class
 * Provides unified project management operations
 */
class ProjectService {
  private projectCache: Map<string, CacheEntry>;
  private cacheTimeout: number;
  private static readonly INITIAL_PROJECT_SESSIONS_LIMIT = 5;

  constructor() {
    // Cache for project data with TTL
    this.projectCache = new Map();
    this.cacheTimeout = 30000; // 30 seconds cache TTL
  }

  /**
   * Lists all discovered projects
   *
   * @param options - Query options
   * @returns Array of project data
   */
  async listProjects(options: ListProjectsOptions = {}): Promise<ProjectListItem[]> {
    const { refresh = false, includeSessionCounts = false, progressCallback = null } = options;

    // Check cache unless refresh is requested
    const cacheKey = 'all_projects';
    if (!refresh && this.projectCache.has(cacheKey)) {
      const cached = this.projectCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < this.cacheTimeout) {
        return cached.data;
      }
    }

    // Fetch projects from disk
    const projects = await getProjectsData(progressCallback);
    const toIsoString = (value: unknown): string | null => {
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
    };

    let result: ProjectListItem[] = await Promise.all(
      projects.map(async (project) => {
        const providerSessions: ProviderSessionMeta[] = [
          ...(project.sessions || []).map((s) => ({
            provider: 'claude' as const,
            providerSessionId: s.id,
            summary: s.summary ?? null,
            messageCount: s.messageCount ?? 0,
            lastActivity: s.lastActivity ?? null,
          })),
          ...(project.cursorSessions || []).map((s) => ({
            provider: 'cursor' as const,
            providerSessionId: s.id,
            title: s.name ?? null,
            summary: s.name ?? null,
            messageCount: s.messageCount ?? 0,
            lastActivity: s.lastActivity || s.createdAt || null,
          })),
          ...(project.codexSessions || []).map((s) => ({
            provider: 'codex' as const,
            providerSessionId: s.id,
            summary: s.summary ?? null,
            messageCount: s.messageCount ?? 0,
            lastActivity: s.lastActivity ?? null,
          })),
          ...(project.opencodeSessions || []).map((s) => ({
            provider: 'opencode' as const,
            providerSessionId: s.id,
            summary: s.summary ?? null,
            messageCount: s.messageCount ?? 0,
            lastActivity: s.lastActivity ?? null,
          })),
          ...(project.dshSessions || []).map((s) => ({
            provider: 'dsh' as const,
            providerSessionId: s.id,
            summary: s.summary ?? null,
            messageCount: s.messageCount ?? 0,
            lastActivity: s.lastActivity ?? null,
          })),
        ];

        const appSessions: DbAppSessionRow[] = await appSessionService.getAppSessionsByProject(
          project.path
        );
        const appByProviderSessionId = new Map<string, DbAppSessionRow>();
        for (const a of appSessions) {
          if (a.provider_session_id) {
            appByProviderSessionId.set(a.provider_session_id, a);
          }
        }

        // Backfill: ensure each provider session has a bound app session (persisted to app_sessions)
        for (const providerSession of providerSessions) {
          if (appByProviderSessionId.has(providerSession.providerSessionId)) {
            continue;
          }

          const created = await appSessionService.ensureAppSessionForProviderSession({
            providerSessionId: providerSession.providerSessionId,
            projectPath: project.path,
            provider: providerSession.provider,
            title: providerSession.title ?? null,
            summary: providerSession.summary ?? null,
            messageCount: providerSession.messageCount ?? 0,
            lastActivity: toIsoString(providerSession.lastActivity),
          });

          if (!created) continue; // Archived (user-deleted) — skip backfill
          appSessions.push(created);
          appByProviderSessionId.set(providerSession.providerSessionId, created);
        }

        // Build initial sidebar sessions from provider discovery results to keep
        // parity with filesystem-backed sources, then map them onto app-session IDs.
        // This avoids depending on historical app_sessions rows, which may be stale
        // or incomplete compared to provider session indexes.
        const initialProviderSessions = [...providerSessions]
          .sort((a, b) => {
            const aTime = new Date(a.lastActivity ?? 0).getTime();
            const bTime = new Date(b.lastActivity ?? 0).getTime();
            const safeATime = Number.isFinite(aTime) ? aTime : 0;
            const safeBTime = Number.isFinite(bTime) ? bTime : 0;
            return safeBTime - safeATime;
          })
          .slice(0, ProjectService.INITIAL_PROJECT_SESSIONS_LIMIT);

        // Map: provider session -> SessionListItem (using corresponding app session row)
        const items = initialProviderSessions.map((providerSession) => {
          const appSession = appByProviderSessionId.get(providerSession.providerSessionId);
          if (!appSession) {
            return null;
          }

          return toSessionListItem({
            appSession,
            providerSession: {
              provider: providerSession.provider,
              summary: providerSession.summary ?? null,
              lastActivity: providerSession.lastActivity ?? null,
              messageCount: Math.max(
                providerSession.messageCount ?? 0,
                appSession.message_count ?? 0
              ),
            },
            projectName: project.name,
          });
        });
        const compactItems = items.filter(
          (item): item is NonNullable<typeof item> => item !== null
        );

        // Enrich sessions with hasPgeData (Planner sessions own a feature list)
        const sessionIds = compactItems.map((s) => s.id);
        const pgeSet = harnessDb.getFeatureListSessionIds(sessionIds);
        const linkCounts = sessionLinksDb.getLinkCounts(sessionIds);
        const enrichedItems = compactItems.map((s) => ({
          ...s,
          hasPgeData: pgeSet.has(s.id),
          linkCount: linkCounts.get(s.id) ?? 0,
        }));

        return toProjectListItem({
          discoveredProject: project as DiscoveredProject,
          sessions: enrichedItems,
          appSessions,
        });
      })
    );

    // Enrich with git info (concurrency-limited to avoid shell process timeouts)
    result = await this.enrichWithGitInfo(result);

    // Optionally include session counts
    if (includeSessionCounts) {
      result = await Promise.all(
        result.map(async (project) => {
          try {
            const sessionsResult = await sessionService.listSessions(project.name, { limit: 1 });
            const {
              id,
              name,
              displayName,
              path,
              type,
              created_at,
              last_accessed,
              sessions,
              sessionMeta,
              taskmaster,
              isVirtual,
            } = project;

            return {
              id,
              name,
              displayName,
              path,
              type,
              created_at,
              last_accessed,
              sessions,
              sessionMeta,
              taskmaster,
              isVirtual,
              sessionCount: sessionsResult.total || 0,
            };
          } catch {
            const {
              id,
              name,
              displayName,
              path,
              type,
              created_at,
              last_accessed,
              sessions,
              sessionMeta,
              taskmaster,
              isVirtual,
            } = project;

            return {
              id,
              name,
              displayName,
              path,
              type,
              created_at,
              last_accessed,
              sessions,
              sessionMeta,
              taskmaster,
              isVirtual,
              sessionCount: 0,
            };
          }
        })
      );
    }

    // Handle AI Master projects:
    // - Current instance's AI Master: keep it with sessions but mark as virtual
    // - Other instances' AI Masters: filter them out entirely
    const projectConfig = await loadProjectConfig();
    const currentAIMasterPaths = new Set(
      Object.values(projectConfig)
        .filter((c) => c.isAIMaster)
        .map((c) => c.originalPath)
        .filter((p): p is string => !!p)
    );
    const AI_MASTER_DIR_SUFFIX = '/.claude-code-ui/ai-master';
    result = result
      .filter((p) => {
        // Keep current instance's AI Master
        if (currentAIMasterPaths.has(p.path)) return true;
        // Filter other instances' AI Masters by path suffix
        if (p.path.endsWith(AI_MASTER_DIR_SUFFIX)) return false;
        return true;
      })
      .map((p) => {
        // Mark current instance's AI Master as virtual with proper display name
        if (currentAIMasterPaths.has(p.path)) {
          return { ...p, displayName: 'AI Master', isVirtual: true };
        }
        return p;
      });

    // Update cache
    this.projectCache.set(cacheKey, {
      data: result,
      timestamp: Date.now(),
    });

    return result;
  }

  /**
   * Gets a single project by name
   *
   * @param projectName - Encoded project name
   * @returns Project data or null if not found
   */
  async getProject(projectName: string): Promise<ProjectListItem | null> {
    const projects = await this.listProjects();
    return projects.find((p) => p.name === projectName) || null;
  }

  /**
   * Adds a project manually by path
   *
   * @param projectPath - Full path to the project directory
   * @param displayName - Optional display name
   * @returns Added project data
   * @throws Error If project addition fails
   */
  async addProject(projectPath: string, displayName?: string): Promise<AddProjectResult> {
    const project = await addProject(projectPath.trim(), displayName);

    // Invalidate cache
    this.clearCache();

    return {
      success: true,
      projectName: project.name,
      displayName: project.displayName,
      path: project.path,
    };
  }

  /**
   * Renames a project
   *
   * @param projectName - Current project name
   * @param newDisplayName - New display name
   * @returns Updated project data
   */
  async renameProject(projectName: string, newDisplayName: string): Promise<boolean> {
    const result = await renameProjectData(projectName, newDisplayName);

    // Invalidate cache
    this.clearCache();

    return result;
  }

  /**
   * Deletes a project
   *
   * @param projectName - Project name to delete
   * @param options - Deletion options
   * @returns True if deleted successfully
   * @throws Error If deletion fails
   */
  async deleteProject(projectName: string, options: DeleteProjectOptions = {}): Promise<boolean> {
    const { force = false } = options;

    // Check if project has sessions
    if (!force) {
      const isEmpty = await isProjectEmpty(projectName);
      if (!isEmpty) {
        throw new Error('Project has sessions. Use force=true to delete anyway.');
      }
    }

    await deleteProjectData(projectName, force);

    // Invalidate cache
    this.clearCache();

    return true;
  }

  /**
   * Gets sessions for a project
   *
   * @param projectName - Project name
   * @param options - Query options
   * @returns Sessions with pagination info
   */
  async getProjectSessions(
    projectName: string,
    options: SessionOptions = {}
  ): Promise<SessionListResultDto> {
    return await sessionService.listSessions(projectName, options);
  }

  /**
   * Gets project statistics
   *
   * @param projectName - Project name
   * @returns Project statistics
   */
  async getProjectStats(projectName: string): Promise<ProjectStats> {
    const project = await this.getProject(projectName);
    if (!project) {
      throw new Error(`Project '${projectName}' not found`);
    }

    const sessionsResult = await sessionService.listSessions(projectName, { limit: 1000 });

    return {
      projectName: project.name,
      displayName: project.displayName,
      path: project.path,
      totalSessions: sessionsResult.total,
      providers: this.getAvailableProvidersForProject(project),
    };
  }

  /**
   * Gets available providers for a project
   *
   * @param project - Project data
   * @returns Array of available provider names
   */
  getAvailableProvidersForProject(project: ProjectListItem): string[] {
    const providers = new Set<string>();
    for (const session of project.sessions) {
      providers.add(session.provider);
    }
    return providers.size > 0 ? Array.from(providers) : ['claude'];
  }

  /**
   * Checks if a project exists
   *
   * @param projectName - Project name
   * @returns True if project exists
   */
  async projectExists(projectName: string): Promise<boolean> {
    const project = await this.getProject(projectName);
    return project !== null;
  }

  /**
   * Clears the project cache
   */
  clearCache(): void {
    this.projectCache.clear();
  }

  /**
   * Enrich projects with git info, limiting concurrency to avoid
   * spawning too many shell processes and hitting exec timeouts.
   */
  private async enrichWithGitInfo(projects: ProjectListItem[]): Promise<ProjectListItem[]> {
    const MAX_CONCURRENT = 5;
    const results = [...projects];
    let index = 0;

    const next = async (): Promise<void> => {
      while (index < projects.length) {
        const i = index++;
        try {
          const gitInfo = await getGitInfo(projects[i].path);
          if (gitInfo) {
            results[i] = { ...projects[i], gitInfo };
          }
        } catch {
          // best-effort: skip on failure
        }
      }
    };

    await Promise.all(Array.from({ length: MAX_CONCURRENT }, () => next()));
    return results;
  }

  /**
   * Refreshes project data
   *
   * @returns Updated project list
   */
  async refresh(): Promise<ProjectListItem[]> {
    this.clearCache();
    return await this.listProjects({ refresh: true });
  }
}

// Export singleton instance
const projectService = new ProjectService();
export default projectService;

// Named exports for flexibility
export { ProjectService };
