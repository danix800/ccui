/**
 * Projects Watcher Module
 *
 * File system watcher for the Claude projects folder.
 * Monitors changes and broadcasts updates to connected clients.
 */

import os from 'os';
import path from 'path';

import { WebSocket } from 'ws';

import {
  getProjectsWatcher,
  setProjectsWatcher,
  getConnectedClients,
  getIsGetProjectsRunning,
  getPendingGetProjectsPromise,
  setIsGetProjectsRunning,
  getCurrentLoadId,
  setCurrentLoadId,
  generateLoadId,
  isProjectsCacheDirty,
  clearProjectsCacheDirty,
} from '@server/index/shared-state';
import { clearProjectsCaches } from '@server/projects';
import messageService from '@server/services/message-service';
import projectService from '@server/services/project-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { FSWatcher } from 'chokidar';

interface ProgressInfo {
  progress: number;
  step: string;
  total?: number;
  current?: number;
}

/**
 * Broadcast progress to all connected WebSocket clients
 */
export function broadcastProgress(progress: ProgressInfo): void {
  const connectedClients = getConnectedClients();
  const currentLoadId = getCurrentLoadId();
  const contractEvent = {
    type: 'system.progress' as const,
    loadId: currentLoadId,
    timestamp: Date.now(),
    ...progress,
  };

  connectedClients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          ...contractEvent,
          _contract: true,
        })
      );
    }
  });
}

/**
 * Setup file system watcher for Claude projects folder using chokidar
 */
export async function setupProjectsWatcher(): Promise<void> {
  const chokidar = (await import('chokidar')).default;
  const claudeProjectsPath = path.join(os.homedir(), '.claude', 'projects');

  const existingWatcher = getProjectsWatcher();
  if (existingWatcher) {
    existingWatcher.close();
  }

  try {
    // Initialize chokidar watcher with optimized settings
    const projectsWatcher: FSWatcher = chokidar.watch(claudeProjectsPath, {
      ignored: [
        '**/node_modules/**',
        '**/.git/**',
        '**/dist/**',
        '**/build/**',
        '**/*.tmp',
        '**/*.swp',
        '**/.DS_Store',
      ],
      persistent: true,
      ignoreInitial: true, // Don't fire events for existing files on startup
      followSymlinks: false,
      depth: 10, // Reasonable depth limit
      awaitWriteFinish: {
        stabilityThreshold: 100, // Wait 100ms for file to stabilize
        pollInterval: 50,
      },
    });

    setProjectsWatcher(projectsWatcher);

    // Cache of last known projects list for lightweight change notifications
    let lastKnownProjects: ReturnType<typeof projectService.listProjects> extends Promise<infer T>
      ? T
      : never = [];

    /**
     * Broadcast a projects.updated event to all connected WebSocket clients.
     */
    const broadcastProjectsUpdated = (
      projects: typeof lastKnownProjects,
      filePath: string,
      tag: string
    ): void => {
      const connectedClients = getConnectedClients();
      const changedFile = path.relative(claudeProjectsPath, filePath);
      const contractEvent = {
        type: 'projects.updated' as const,
        projects,
        timestamp: Date.now(),
        changedFile,
      };

      log.debug(
        `projects-watcher broadcasting projects.updated (${tag}): changedFile=${changedFile} clients=${connectedClients.size ?? 0} time=${new Date().toISOString()}`
      );

      connectedClients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(
            JSON.stringify({
              ...contractEvent,
              _contract: true,
            })
          );
        }
      });
    };

    // ── Lightweight path for "change" events ──────────────────────────
    // When an existing file is modified (e.g. JSONL write during a chat),
    // the sidebar project list hasn't changed — only message content has.
    // We skip the expensive listProjects() call and immediately broadcast
    // with the cached projects list so the frontend can trigger
    // externalMessageUpdate without waiting 8-18s.
    let changeDebounceTimer: NodeJS.Timeout;
    const debouncedChangeNotify = (filePath: string): void => {
      log.debug(
        `projects-watcher triggered: event=change path=${filePath} time=${new Date().toISOString()}`
      );

      // Immediately invalidate messageService cache for the affected project
      // so that any API call (even before the debounced broadcast) gets fresh data.
      const changedFileRel = path.relative(claudeProjectsPath, filePath);
      const projectName = changedFileRel.split('/')[0];
      if (projectName) {
        messageService.invalidateForProject(projectName);
      }

      clearTimeout(changeDebounceTimer);
      changeDebounceTimer = setTimeout(async () => {
        const t0 = Date.now();

        // If the projects cache was dirtied (e.g. DB-only mutation like title update),
        // do a full refresh instead of broadcasting stale data.
        if (isProjectsCacheDirty()) {
          log.debug('projects-watcher change: cache dirty, doing full refresh');
          clearProjectsCacheDirty();
          clearProjectsCaches();
          try {
            const freshProjects = await projectService.listProjects({ refresh: true });
            lastKnownProjects = freshProjects;
            broadcastProjectsUpdated(freshProjects, filePath, 'dirty-refresh');
          } catch (error) {
            log.error('Error refreshing dirty cache:', { err: error });
          }
          return;
        }

        log.debug(
          `projects-watcher change debounce fired (lightweight): path=${filePath} time=${new Date().toISOString()}`
        );
        broadcastProjectsUpdated(lastKnownProjects, filePath, 'lightweight');
        log.debug(`projects-watcher change→broadcast took ${Date.now() - t0}ms`);
      }, 300);
    };

    // ── Full refresh path for structural events ──────────────────────
    // add/unlink/addDir/unlinkDir mean the project or session list may
    // have changed, so we do a full listProjects() refresh.
    let structuralDebounceTimer: NodeJS.Timeout;
    const debouncedStructuralUpdate = async (
      eventType: string,
      filePath: string
    ): Promise<void> => {
      log.debug(
        `projects-watcher triggered: event=${eventType} path=${filePath} time=${new Date().toISOString()}`
      );
      clearTimeout(structuralDebounceTimer);
      structuralDebounceTimer = setTimeout(async () => {
        const t0 = Date.now();
        log.debug(
          `projects-watcher structural debounce fired: event=${eventType} path=${filePath} time=${new Date().toISOString()}`
        );
        // Prevent reentrant calls and avoid duplicate loads while API request is in-flight
        if (getIsGetProjectsRunning() || getPendingGetProjectsPromise()) {
          return;
        }

        try {
          setIsGetProjectsRunning(true);

          // Clear discovery/session caches when files change
          clearProjectsCaches();

          // Generate new load ID for this operation
          const newLoadId = generateLoadId();
          setCurrentLoadId(newLoadId);

          // Get updated projects list via ProjectService so that sessions are
          // mapped to app-session IDs (same path as GET /api/projects).
          const updatedProjects = await projectService.listProjects({ refresh: true });

          // Update the cached projects list for future lightweight notifications
          lastKnownProjects = updatedProjects;

          broadcastProjectsUpdated(updatedProjects, filePath, 'full-refresh');
          log.debug(`projects-watcher structural→broadcast took ${Date.now() - t0}ms`);
        } catch (error) {
          log.error('Error handling project changes:', { err: error });
        } finally {
          setIsGetProjectsRunning(false);
        }
      }, 300);
    };

    // Seed the cache with initial projects list (non-blocking)
    projectService
      .listProjects()
      .then((projects) => {
        lastKnownProjects = projects;
        log.info(`projects-watcher seeded cache with ${projects.length} projects`);
      })
      .catch((err) => {
        log.warn('projects-watcher failed to seed cache:', { err });
      });

    // Set up event listeners
    projectsWatcher
      .on('add', (filePath: string) => debouncedStructuralUpdate('add', filePath))
      .on('change', (filePath: string) => debouncedChangeNotify(filePath))
      .on('unlink', (filePath: string) => debouncedStructuralUpdate('unlink', filePath))
      .on('addDir', (dirPath: string) => debouncedStructuralUpdate('addDir', dirPath))
      .on('unlinkDir', (dirPath: string) => debouncedStructuralUpdate('unlinkDir', dirPath))
      .on('error', (error: unknown) => {
        log.error('Chokidar watcher error:', { err: error });
      })
      .on('ready', () => {
        // Watcher is ready
      });
  } catch (error) {
    log.error('Failed to setup projects watcher:', { err: error });
  }
}

// Re-export generateLoadId for backward compatibility
export { generateLoadId };
