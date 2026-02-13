/**
 * Projects Watcher Module
 *
 * File system watcher for the Claude projects folder.
 * Monitors changes and broadcasts updates to connected clients.
 */

import os from 'os';
import path from 'path';

import { WebSocket } from 'ws';

import { getProjects, clearProjectDirectoryCache } from '../projects.js';
import { toWsEventFromGeneric } from '../ws/adapters/index.js';

import {
  getProjectsWatcher,
  setProjectsWatcher,
  getConnectedClients,
  getIsGetProjectsRunning,
  setIsGetProjectsRunning,
  getCurrentLoadId,
  setCurrentLoadId,
  generateLoadId,
} from './shared-state.js';

import type { FSWatcher } from 'chokidar';

interface ProgressInfo {
  progress: number;
  step: string;
  total?: number;
  current?: number;
}

interface Project {
  [key: string]: any;
}

/**
 * Broadcast progress to all connected WebSocket clients
 */
export function broadcastProgress(progress: ProgressInfo): void {
  const connectedClients = getConnectedClients();
  const currentLoadId = getCurrentLoadId();
  const legacyData = {
    type: 'loading_progress',
    loadId: currentLoadId,
    ...progress,
  };

  // Dual-emit: legacy + contract events
  const legacyMessage = JSON.stringify(legacyData);

  // Transform to contract events
  const contractEvents = toWsEventFromGeneric(legacyData);

  connectedClients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      // Send legacy format
      client.send(legacyMessage);

      // Send contract events with marker
      contractEvents.forEach((contractEvent) => {
        const contractMessage = JSON.stringify({
          ...contractEvent,
          _contract: true,
        });
        client.send(contractMessage);
      });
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

    setProjectsWatcher(projectsWatcher as any);

    // Debounce function to prevent excessive notifications
    let debounceTimer: NodeJS.Timeout;
    const debouncedUpdate = async (eventType: string, filePath: string): Promise<void> => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        // Prevent reentrant calls
        if (getIsGetProjectsRunning()) {
          return;
        }

        try {
          setIsGetProjectsRunning(true);

          // Clear project directory cache when files change
          clearProjectDirectoryCache();

          // Generate new load ID for this operation
          const newLoadId = generateLoadId();
          setCurrentLoadId(newLoadId);

          // Get updated projects list
          const updatedProjects: Project[] = await getProjects(broadcastProgress as any);

          // Notify all connected clients about the project changes
          const connectedClients = getConnectedClients();
          const legacyData = {
            type: 'projects_updated',
            projects: updatedProjects,
            timestamp: new Date().toISOString(),
            changeType: eventType,
            changedFile: path.relative(claudeProjectsPath, filePath),
          };

          // Dual-emit: legacy + contract events
          const legacyMessage = JSON.stringify(legacyData);

          // Transform to contract events
          const contractEvents = toWsEventFromGeneric(legacyData);

          connectedClients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
              // Send legacy format
              client.send(legacyMessage);

              // Send contract events with marker
              contractEvents.forEach((contractEvent) => {
                const contractMessage = JSON.stringify({
                  ...contractEvent,
                  _contract: true,
                });
                client.send(contractMessage);
              });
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
      .on('error', (error: any) => {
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
