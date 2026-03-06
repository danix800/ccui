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
import { getProjects, clearProjectsCaches } from '@server/projects';

import type { DiscoveredProject } from '@server/projects/index';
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
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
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

          // Get updated projects list (skip progress broadcast for watcher-triggered refreshes)
          const updatedProjects: DiscoveredProject[] = await getProjects(null);

          // Notify all connected clients about the project changes
          const connectedClients = getConnectedClients();
          const contractEvent = {
            type: 'projects.updated' as const,
            projects: updatedProjects,
            timestamp: Date.now(),
            changedFile: path.relative(claudeProjectsPath, filePath),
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
