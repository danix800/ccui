/**
 * PROJECT MANAGEMENT MODULE
 * =========================
 *
 * Handles project addition, renaming, and deletion operations
 */

import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { getCodeIntelligenceService } from '@server/code-intelligence/index';
import { appSessionDb } from '@server/database/app-sessions';
import { shutdownServeInstance } from '@server/opencode-serve';
import { getSessions } from '@server/projects/claude-sessions';
import { getCodexSessions, deleteCodexSession } from '@server/projects/codex-sessions';
import { loadProjectConfig, updateProjectConfig } from '@server/projects/config';
import { extractProjectDirectory, generateDisplayName } from '@server/projects/discovery';
import { cleanupProjectSessions } from '@server/services/cleanup-service';
import { createLogger } from '@server/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

const log = createLogger(import.meta.url);

import type {
  ClaudeProviderSessionMeta,
  ClaudeProviderSessionsResult,
} from '@server/projects/claude-sessions';
import type { CodexProviderSessionMeta } from '@server/projects/codex-sessions';
import type { CursorProviderSessionMeta } from '@server/projects/cursor-sessions';

// ======================= Interfaces ========================

interface AddProjectResult {
  name: string;
  path: string;
  fullPath: string;
  displayName: string;
  isManuallyAdded: boolean;
  sessions: ClaudeProviderSessionMeta[];
  cursorSessions: CursorProviderSessionMeta[];
  sessionMeta: { hasMore: boolean; total: number };
}

// ======================= Functions ========================

// Add a project manually to the config (without creating folders)
async function addProjectManually(
  projectPath: string,
  displayName: string | null = null
): Promise<AddProjectResult> {
  const absolutePath = path.resolve(projectPath);

  try {
    // Check if the path exists
    await fs.access(absolutePath);
  } catch (_error) {
    throw new Error(`Path does not exist: ${absolutePath}`);
  }

  // Generate project name (encode path for use as directory name)
  const projectName = pathToProjectName(absolutePath);

  // Check if project already exists in config
  const config = await loadProjectConfig();

  if (config[projectName]) {
    throw new Error(`Project already configured for path: ${absolutePath}`);
  }

  // Allow adding projects even if the directory exists - this enables tracking
  // existing Claude Code or Cursor projects in the UI

  // Add to config as manually added project (atomic read-modify-write)
  await updateProjectConfig((cfg) => {
    cfg[projectName] = {
      manuallyAdded: true,
      originalPath: absolutePath,
    };
    if (displayName) {
      cfg[projectName].displayName = displayName;
    }
    return cfg;
  });

  return {
    name: projectName,
    path: absolutePath,
    fullPath: absolutePath,
    displayName: displayName || (await generateDisplayName(projectName, absolutePath)),
    isManuallyAdded: true,
    sessions: [],
    cursorSessions: [],
    sessionMeta: { hasMore: false, total: 0 },
  };
}

// Rename a project's display name
async function renameProject(projectName: string, newDisplayName: string): Promise<boolean> {
  await updateProjectConfig((config) => {
    if (!newDisplayName || newDisplayName.trim() === '') {
      // Remove custom name if empty, will fall back to auto-generated
      delete config[projectName];
    } else {
      // Set custom display name
      config[projectName] = config[projectName] || {};
      config[projectName].displayName = newDisplayName.trim();
    }
    return config;
  });
  return true;
}

// Check if a project is empty (has no sessions)
async function isProjectEmpty(projectName: string): Promise<boolean> {
  try {
    const sessionsResult: ClaudeProviderSessionsResult = await getSessions(projectName, 1, 0);
    return sessionsResult.total === 0;
  } catch (error) {
    log.error(`Error checking if project ${projectName} is empty:`, { err: error });
    return false;
  }
}

// Delete a project (force=true to delete even with sessions)
async function deleteProject(projectName: string, force: boolean = false): Promise<boolean> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  try {
    const isEmpty = await isProjectEmpty(projectName);
    if (!isEmpty && !force) {
      throw new Error('Cannot delete project with existing sessions');
    }

    const config = await loadProjectConfig();
    let projectPath = config[projectName]?.path || config[projectName]?.originalPath;

    // Fallback to extractProjectDirectory if projectPath is not in config
    if (!projectPath) {
      projectPath = await extractProjectDirectory(projectName);
    }

    // Clean up in-memory and DB resources for all app sessions in this project.
    if (projectPath) {
      try {
        const appSessions = appSessionDb.getAppSessionsByProject(projectPath);
        const sessionIds = appSessions.map((s) => s.app_session_id);
        if (sessionIds.length > 0) {
          cleanupProjectSessions(sessionIds);
        }
      } catch (_err) {
        log.warn('Failed to clean up session resources during project deletion', {
          err: (_err as Error).message,
        });
      }
    }

    // Remove the project directory (includes all Claude sessions)
    await fs.rm(projectDir, { recursive: true, force: true });

    // Delete all Codex sessions associated with this project
    if (projectPath) {
      try {
        const codexSessions: CodexProviderSessionMeta[] = await getCodexSessions(projectPath, {
          limit: 0,
        });
        for (const session of codexSessions) {
          try {
            await deleteCodexSession(session.id);
          } catch (_err) {
            log.warn(`Failed to delete Codex session ${session.id}:`, {
              err: (_err as Error).message,
            });
          }
        }
      } catch (_err) {
        log.warn('Failed to delete Codex sessions:', { err: (_err as Error).message });
      }

      // Delete Cursor sessions directory if it exists
      try {
        const hash = crypto.createHash('md5').update(projectPath).digest('hex');
        const cursorProjectDir = path.join(os.homedir(), '.cursor', 'chats', hash);
        await fs.rm(cursorProjectDir, { recursive: true, force: true });
      } catch (_err) {
        // Cursor dir may not exist, ignore
      }

      // Remove from Code Intelligence index
      try {
        const ciService = getCodeIntelligenceService();
        if (ciService) {
          await ciService.removeProject(projectPath);
        }
      } catch (_err) {
        log.warn('Failed to remove project from code intelligence', {
          err: (_err as Error).message,
        });
      }

      // Shut down any running opencode-serve instance for this project directory.
      try {
        shutdownServeInstance(projectPath);
      } catch (_err) {
        log.warn('Failed to shut down opencode-serve instance', {
          err: (_err as Error).message,
        });
      }
    }

    // Remove from project config (atomic read-modify-write)
    await updateProjectConfig((cfg) => {
      delete cfg[projectName];
      return cfg;
    });

    return true;
  } catch (error) {
    log.error(`Error deleting project ${projectName}:`, { err: error });
    throw error;
  }
}

export { addProjectManually, renameProject, isProjectEmpty, deleteProject };

export type { AddProjectResult };
