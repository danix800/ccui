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
} from '@server/index/shared-state';
import { clearProjectsCaches } from '@server/projects';
import projectService from '@server/services/project-service';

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

    // Debounce function to prevent excessive notifications
    let debounceTimer: NodeJS.Timeout;
    const debouncedUpdate = async (eventType: string, filePath: string): Promise<void> => {
      console.log(
        `[DEBUG] projects-watcher triggered: event=${eventType} path=${filePath} time=${new Date().toISOString()}`
      );
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        console.log(
          `[DEBUG] projects-watcher debounce fired: event=${eventType} path=${filePath} time=${new Date().toISOString()}`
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
          // Using the raw getProjects() here would send provider UUIDs as
          // session IDs, causing the frontend to lose track of the selected
          // session and jump the URL from /session/app-* to /session/{uuid}.
          const updatedProjects = await projectService.listProjects({ refresh: true });

          // Notify all connected clients about the project changes
          const connectedClients = getConnectedClients();
          const contractEvent = {
            type: 'projects.updated' as const,
            projects: updatedProjects,
            timestamp: Date.now(),
            changedFile: path.relative(claudeProjectsPath, filePath),
          };

          console.log(
            `[DEBUG] projects-watcher broadcasting projects.updated: changedFile=${contractEvent.changedFile} clients=${connectedClients.size ?? 0} time=${new Date().toISOString()}`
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
        } catch (error) {
          console.error('[ERROR] Error handling project changes:', error);
        } finally {
          setIsGetProjectsRunning(false);
        }
      }, 300); // 300ms debounce (slightly faster than before)
    };

    // Set up event listeners
    projectsWatcher
      .on('add', (filePath: string) => debouncedUpdate('add', filePath))
      .on('change', (filePath: string) => debouncedUpdate('change', filePath))
      .on('unlink', (filePath: string) => debouncedUpdate('unlink', filePath))
      .on('addDir', (dirPath: string) => debouncedUpdate('addDir', dirPath))
      .on('unlinkDir', (dirPath: string) => debouncedUpdate('unlinkDir', dirPath))
      .on('error', (error: unknown) => {
        console.error('[ERROR] Chokidar watcher error:', error);
      })
      .on('ready', () => {
        // Watcher is ready
      });
  } catch (error) {
    console.error('[ERROR] Failed to setup projects watcher:', error);
  }
}

// Re-export generateLoadId for backward compatibility
export { generateLoadId };
