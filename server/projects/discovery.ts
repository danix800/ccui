/**
 * PROJECT DISCOVERY MODULE
 * ========================
 *
 * Handles project discovery and directory analysis
 */

import fsSync, { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import { z } from 'zod';

import { getSessions } from '@server/projects/claude-sessions';
import { getCodexSessions } from '@server/projects/codex-sessions';
import { loadProjectConfig, projectDirectoryCache } from '@server/projects/config';
import { getCursorSessions } from '@server/projects/cursor-sessions';
import { getDshSessions } from '@server/projects/dsh-sessions';
import { getOpencodeSessions } from '@server/projects/opencode-sessions';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { ClaudeProviderSessionMeta } from '@server/projects/claude-sessions';
import type { CodexProviderSessionMeta } from '@server/projects/codex-sessions';
import type { CursorProviderSessionMeta } from '@server/projects/cursor-sessions';
import type { DshProviderSessionMeta } from '@server/projects/dsh-sessions';
import type { OpencodeProviderSessionMeta } from '@server/projects/opencode-sessions';
import type { UnknownRecord } from '@shared/models/core/common';

// ======================= Interfaces ========================

interface TaskData {
  status: string;
  subtasks?: TaskData[];
}

interface TaskStats {
  total: number;
  subtotalTasks: number;
  pending: number;
  'in-progress': number;
  done: number;
  review: number;
  deferred: number;
  cancelled: number;
  subtasks: { [key: string]: number };
}

interface TaskMetadata {
  taskCount: number;
  subtaskCount: number;
  completed: number;
  pending: number;
  inProgress: number;
  review: number;
  completionPercentage: number;
  lastModified: string;
  error?: string;
}

interface TaskMasterDetectionResult {
  hasTaskmaster: boolean;
  hasEssentialFiles?: boolean;
  files?: { [key: string]: boolean };
  metadata?: TaskMetadata | null;
  path?: string;
  reason?: string;
}

interface SessionMeta {
  hasMore: boolean;
  total: number;
}

interface TaskMasterInfo {
  hasTaskmaster: boolean;
  hasEssentialFiles: boolean;
  metadata: TaskMetadata | null;
  status: 'configured' | 'not-configured' | 'taskmaster-only' | 'error';
  error?: string;
}

interface DiscoveredProject {
  name: string;
  path: string;
  displayName: string;
  fullPath: string;
  isCustomName: boolean;
  isManuallyAdded?: boolean;
  sessions: ClaudeProviderSessionMeta[];
  sessionMeta?: SessionMeta;
  cursorSessions: CursorProviderSessionMeta[];
  codexSessions: CodexProviderSessionMeta[];
  opencodeSessions: OpencodeProviderSessionMeta[];
  dshSessions: DshProviderSessionMeta[];
  taskmaster: TaskMasterInfo;
}

interface ProgressInfo {
  phase: 'loading' | 'complete';
  current: number;
  total: number;
  currentProject?: string;
}

type ProgressCallback = (progress: ProgressInfo) => void;

interface CwdEntry {
  cwd?: string;
  timestamp?: string;
}

interface PackageJson {
  name?: string;
}

const TaskMasterTaskDataSchema: z.ZodType<TaskData> = z
  .object({
    status: z.string(),
    subtasks: z.array(z.lazy(() => TaskMasterTaskDataSchema)).optional(),
  })
  .passthrough();

const TaskMasterTasksLegacySchema = z
  .object({
    tasks: z.array(TaskMasterTaskDataSchema),
  })
  .passthrough();

const TaskMasterTasksTaggedSchema = z.record(
  z.string(),
  z
    .object({
      tasks: z.array(TaskMasterTaskDataSchema).optional(),
    })
    .passthrough()
);

const displayNameCache = new Map<string, string>();

/**
 * Simple concurrency limiter (like p-limit).
 * Queues async tasks so at most `concurrency` run at once.
 */
function pLimit(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return <T>(fn: () => Promise<T>): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            if (queue.length > 0) queue.shift()!();
          });
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
  };
}

function clearDisplayNameCache(): void {
  displayNameCache.clear();
}

// ======================= Functions ========================

// Import TaskMaster detection functions
async function detectTaskMasterFolder(projectPath: string): Promise<TaskMasterDetectionResult> {
  try {
    const taskMasterPath = path.join(projectPath, '.taskmaster');

    // Check if .taskmaster directory exists
    try {
      const stats = await fs.stat(taskMasterPath);
      if (!stats.isDirectory()) {
        return {
          hasTaskmaster: false,
          reason: '.taskmaster exists but is not a directory',
        };
      }
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return {
          hasTaskmaster: false,
          reason: '.taskmaster directory not found',
        };
      }
      throw error;
    }

    // Check for key TaskMaster files
    const keyFiles = ['tasks/tasks.json', 'config.json'];

    const fileStatus: { [key: string]: boolean } = {};
    let hasEssentialFiles = true;

    for (const file of keyFiles) {
      const filePath = path.join(taskMasterPath, file);
      try {
        await fs.access(filePath);
        fileStatus[file] = true;
      } catch (_error) {
        fileStatus[file] = false;
        if (file === 'tasks/tasks.json') {
          hasEssentialFiles = false;
        }
      }
    }

    // Parse tasks.json if it exists for metadata
    let taskMetadata: TaskMetadata | null = null;
    if (fileStatus['tasks/tasks.json']) {
      try {
        const tasksPath = path.join(taskMasterPath, 'tasks/tasks.json');
        const tasksContent = await fs.readFile(tasksPath, 'utf8');
        const tasksData: unknown = JSON.parse(tasksContent);

        // Handle both tagged and legacy formats
        let tasks: TaskData[] = [];
        const legacyParsed = TaskMasterTasksLegacySchema.safeParse(tasksData);
        if (legacyParsed.success) {
          tasks = legacyParsed.data.tasks;
        } else {
          const taggedParsed = TaskMasterTasksTaggedSchema.safeParse(tasksData);
          if (taggedParsed.success) {
            tasks = Object.values(taggedParsed.data).flatMap((tagData) => tagData.tasks ?? []);
          } else if (typeof tasksData === 'object' && tasksData !== null) {
            const record = tasksData as UnknownRecord;
            const legacyTasks = record.tasks;
            if (Array.isArray(legacyTasks)) {
              // Legacy format (best-effort fallback)
              tasks = legacyTasks as TaskData[];
            } else {
              // Tagged format (best-effort fallback)
              for (const tagData of Object.values(record)) {
                if (typeof tagData === 'object' && tagData !== null) {
                  const tagRecord = tagData as UnknownRecord;
                  const tagTasks = tagRecord.tasks;
                  if (Array.isArray(tagTasks)) {
                    tasks = tasks.concat(tagTasks as TaskData[]);
                  }
                }
              }
            }
          }
        }

        // Calculate task statistics
        const stats = tasks.reduce(
          (acc: TaskStats, task: TaskData) => {
            acc.total++;
            const status = task.status as keyof Omit<
              TaskStats,
              'total' | 'subtotalTasks' | 'subtasks'
            >;
            if (status in acc && typeof acc[status] === 'number') {
              (acc[status] as number)++;
            }

            // Count subtasks
            if (task.subtasks) {
              task.subtasks.forEach((subtask) => {
                acc.subtotalTasks++;
                acc.subtasks = acc.subtasks || {};
                acc.subtasks[subtask.status] = (acc.subtasks[subtask.status] || 0) + 1;
              });
            }

            return acc;
          },
          {
            total: 0,
            subtotalTasks: 0,
            pending: 0,
            'in-progress': 0,
            done: 0,
            review: 0,
            deferred: 0,
            cancelled: 0,
            subtasks: {},
          }
        );

        taskMetadata = {
          taskCount: stats.total,
          subtaskCount: stats.subtotalTasks,
          completed: stats.done || 0,
          pending: stats.pending || 0,
          inProgress: stats['in-progress'] || 0,
          review: stats.review || 0,
          completionPercentage: stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0,
          lastModified: (await fs.stat(tasksPath)).mtime.toISOString(),
        };
      } catch (parseError) {
        log.warn('Failed to parse tasks.json:', { err: (parseError as Error).message });
        taskMetadata = { error: 'Failed to parse tasks.json' } as TaskMetadata;
      }
    }

    return {
      hasTaskmaster: true,
      hasEssentialFiles,
      files: fileStatus,
      metadata: taskMetadata,
      path: taskMasterPath,
    };
  } catch (error) {
    log.error('Error detecting TaskMaster folder:', { err: error });
    return {
      hasTaskmaster: false,
      reason: `Error checking directory: ${(error as Error).message}`,
    };
  }
}

// Generate better display name from path
async function generateDisplayName(
  projectName: string,
  actualProjectDir: string | null = null
): Promise<string> {
  const cacheKey = `${projectName}:${actualProjectDir || ''}`;
  const cached = displayNameCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  // Use actual project directory if provided, otherwise decode from project name
  const projectPath = actualProjectDir || projectName.replace(/-/g, '/');

  let result: string | null = null;

  // Try to read package.json from the project path
  try {
    const packageJsonPath = path.join(projectPath, 'package.json');
    const packageData = await fs.readFile(packageJsonPath, 'utf8');
    const packageJson: PackageJson = JSON.parse(packageData);

    // Return the name from package.json if it exists
    if (packageJson.name) {
      result = packageJson.name;
    }
  } catch (_error) {
    // Fall back to path-based naming if package.json doesn't exist or can't be read
  }

  if (!result) {
    // If it starts with /, it's an absolute path
    if (projectPath.startsWith('/')) {
      const parts = projectPath.split('/').filter(Boolean);
      // Return only the last folder name
      result = parts[parts.length - 1] || projectPath;
    } else {
      result = projectPath;
    }
  }

  displayNameCache.set(cacheKey, result);
  return result;
}

// Extract the actual project directory from JSONL sessions (with caching)
async function extractProjectDirectory(projectName: string): Promise<string> {
  // Check cache first
  if (projectDirectoryCache.has(projectName)) {
    return projectDirectoryCache.get(projectName)!;
  }

  // Check project config for originalPath (manually added projects via UI or platform)
  // This handles projects with dashes in their directory names correctly
  const config = await loadProjectConfig();
  if (config[projectName]?.originalPath) {
    const originalPath = config[projectName].originalPath!;
    projectDirectoryCache.set(projectName, originalPath);
    return originalPath;
  }

  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);
  const cwdCounts = new Map<string, number>();
  let extractedPath: string;

  try {
    // Check if the project directory exists
    await fs.access(projectDir);

    const files = await fs.readdir(projectDir);
    const jsonlFiles = files.filter((file) => file.endsWith('.jsonl'));

    if (jsonlFiles.length === 0) {
      // Fall back to decoded project name if no sessions
      extractedPath = projectName.replace(/-/g, '/');
    } else {
      // Process all JSONL files to collect cwd values
      for (const file of jsonlFiles) {
        const jsonlFile = path.join(projectDir, file);
        const fileStream = fsSync.createReadStream(jsonlFile);
        const rl = readline.createInterface({
          input: fileStream,
          crlfDelay: Infinity,
        });

        for await (const line of rl) {
          if (line.trim()) {
            try {
              const entry: CwdEntry = JSON.parse(line);

              if (entry.cwd) {
                // Count occurrences of each cwd
                cwdCounts.set(entry.cwd, (cwdCounts.get(entry.cwd) || 0) + 1);
              }
            } catch (_parseError) {
              // Skip malformed lines
            }
          }
        }
      }

      // Determine the best cwd to use
      if (cwdCounts.size === 0) {
        // No cwd found, fall back to decoded project name
        extractedPath = projectName.replace(/-/g, '/');
      } else if (cwdCounts.size === 1) {
        // Only one cwd, use it
        extractedPath = Array.from(cwdCounts.keys())[0];
      } else {
        // Strategy 1: prefer the CWD whose encoded form matches the JSONL project
        // directory name. The JSONL directory is named after the encoded path Claude
        // was originally opened in (/ and . → -), so a CWD matching that encoding is
        // the true project root — regardless of whether it's the most frequent (it
        // usually isn't when an agent cd's into a subdirectory).
        const encodeAsProjectName = (cwd: string): string => cwd.replace(/[/.]/g, '-');
        const matchByEncoding = Array.from(cwdCounts.keys()).find(
          (cwd) => encodeAsProjectName(cwd) === projectName
        );
        if (matchByEncoding) {
          extractedPath = matchByEncoding;
          log.debug('Resolved project directory by project-name encoding match', {
            projectName,
            extractedPath,
            count: cwdCounts.get(matchByEncoding),
          });
        } else {
          // Strategy 2 (fallback): most-frequent CWD with prefix tie-break. Reached
          // when no CWD matches the project-name encoding (e.g., the project was
          // moved on disk after Claude first ran in it).
          const sortedByCount = Array.from(cwdCounts.entries()).sort((a, b) => b[1] - a[1]);
          const topCwd = sortedByCount[0];

          if (sortedByCount.length > 1 && topCwd[1] === sortedByCount[1][1]) {
            // Tie in counts — fall back to longest common directory prefix
            log.debug('CWD frequency tie, falling back to common prefix', {
              projectName,
              tiedCwds: sortedByCount.filter(([, c]) => c === topCwd[1]).map(([p]) => p),
            });
            const cwds = sortedByCount.filter(([, c]) => c === topCwd[1]).map(([p]) => p);
            const segments = cwds.map((cwd) => cwd.split('/'));
            const commonParts: string[] = [];
            for (let i = 0; i < segments[0].length; i++) {
              const part = segments[0][i];
              if (segments.every((s) => s[i] === part)) {
                commonParts.push(part);
              } else {
                break;
              }
            }
            extractedPath = commonParts.join('/') || cwds[0];
          } else {
            extractedPath = topCwd[0];
            log.debug('Resolved project directory by most-frequent CWD', {
              projectName,
              extractedPath,
              count: topCwd[1],
              totalCwds: sortedByCount.length,
            });
          }
        }
      }
    }

    // Cache the result
    projectDirectoryCache.set(projectName, extractedPath);

    return extractedPath;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    // If the directory doesn't exist, just use the decoded project name
    if (err.code === 'ENOENT') {
      extractedPath = projectName.replace(/-/g, '/');
    } else {
      log.error(`Error extracting project directory for ${projectName}:`, { err: error });
      // Fall back to decoded project name for other errors
      extractedPath = projectName.replace(/-/g, '/');
    }

    // Cache the fallback result too
    projectDirectoryCache.set(projectName, extractedPath);

    return extractedPath;
  }
}

async function getProjects(
  progressCallback: ProgressCallback | null = null
): Promise<DiscoveredProject[]> {
  const claudeDir = path.join(os.homedir(), '.claude', 'projects');
  const config = await loadProjectConfig();
  const projects: DiscoveredProject[] = [];
  const existingProjects = new Set<string>();
  let totalProjects = 0;
  let processedProjects = 0;
  let directories: { name: string; isDirectory(): boolean }[] = [];

  try {
    // Check if the .claude/projects directory exists
    await fs.access(claudeDir);

    // First, get existing Claude projects from the file system
    const entries = await fs.readdir(claudeDir, { withFileTypes: true });
    directories = entries.filter((e) => e.isDirectory());

    // Build set of existing project names for later
    directories.forEach((e) => existingProjects.add(e.name));

    // Count manual projects not already in directories
    const manualProjectsCount = Object.entries(config).filter(
      ([name, cfg]) => cfg.manuallyAdded && !existingProjects.has(name)
    ).length;

    totalProjects = directories.length + manualProjectsCount;

    // Process projects with concurrency limit to avoid overwhelming I/O
    const limit = pLimit(8);
    const projectPromises = directories.map((entry) =>
      limit(async () => {
        processedProjects++;

        // Emit progress
        if (progressCallback) {
          progressCallback({
            phase: 'loading',
            current: processedProjects,
            total: totalProjects,
            currentProject: entry.name,
          });
        }

        // Extract actual project directory from JSONL sessions
        const actualProjectDir = await extractProjectDirectory(entry.name);

        const [
          autoDisplayName,
          sessionResult,
          cursorSessions,
          codexSessions,
          opencodeSessions,
          dshSessions,
          taskMasterResult,
        ] = await Promise.all([
          generateDisplayName(entry.name, actualProjectDir),
          getSessions(entry.name, 5, 0).catch((error) => {
            log.warn(`Could not load sessions for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return { sessions: [], hasMore: false, total: 0 };
          }),
          getCursorSessions(actualProjectDir).catch((error) => {
            log.warn(`Could not load Cursor sessions for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return [];
          }),
          getCodexSessions(actualProjectDir).catch((error) => {
            log.warn(`Could not load Codex sessions for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return [];
          }),
          getOpencodeSessions(actualProjectDir, { includeMessageCount: false }).catch((error) => {
            log.warn(`Could not load OpenCode sessions for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return [];
          }),
          getDshSessions(actualProjectDir, { includeMessageCount: false }).catch((error) => {
            log.warn(`Could not load DSH sessions for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return [];
          }),
          detectTaskMasterFolder(actualProjectDir).catch((error) => {
            log.warn(`Could not detect TaskMaster for project ${entry.name}:`, {
              err: (error as Error).message,
            });
            return {
              hasTaskmaster: false,
              hasEssentialFiles: false,
              metadata: null,
            } as TaskMasterDetectionResult;
          }),
        ]);

        // Get display name from config or generated
        const customName = config[entry.name]?.displayName;
        const fullPath = actualProjectDir;

        return {
          name: entry.name,
          path: actualProjectDir,
          displayName: customName || autoDisplayName,
          fullPath: fullPath,
          isCustomName: !!customName,
          sessions: sessionResult.sessions || [],
          sessionMeta: {
            hasMore: sessionResult.hasMore,
            total: sessionResult.total,
          },
          cursorSessions,
          codexSessions,
          opencodeSessions,
          dshSessions,
          taskmaster: {
            hasTaskmaster: taskMasterResult.hasTaskmaster,
            hasEssentialFiles: taskMasterResult.hasEssentialFiles || false,
            metadata: taskMasterResult.metadata || null,
            status:
              taskMasterResult.hasTaskmaster && taskMasterResult.hasEssentialFiles
                ? 'configured'
                : 'not-configured',
          },
        } as DiscoveredProject;
      })
    );
    projects.push(...(await Promise.all(projectPromises)));
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    // If the directory doesn't exist (ENOENT), that's okay - just continue with empty projects
    if (err.code !== 'ENOENT') {
      log.error('Error reading projects directory:', { err: error });
    }
    // Calculate total for manual projects only (no directories exist)
    totalProjects = Object.entries(config).filter(([_name, cfg]) => cfg.manuallyAdded).length;
  }

  // Create a set of existing project paths to avoid duplicates
  const existingPaths = new Set(projects.map((p) => path.resolve(p.path || p.fullPath)));

  // Add manually configured projects that don't exist as folders yet
  for (const [_name, projectConfig] of Object.entries(config)) {
    const projectName = _name;
    if (!existingProjects.has(projectName) && projectConfig.manuallyAdded) {
      processedProjects++;

      // Emit progress for manual projects
      if (progressCallback) {
        progressCallback({
          phase: 'loading',
          current: processedProjects,
          total: totalProjects,
          currentProject: projectName,
        });
      }

      // Use the original path if available, otherwise extract from potential sessions
      let actualProjectDir = projectConfig.originalPath;

      if (!actualProjectDir) {
        try {
          actualProjectDir = await extractProjectDirectory(projectName);
        } catch (_error) {
          // Fall back to decoded project name
          actualProjectDir = projectName.replace(/-/g, '/');
        }
      }

      // Check if this path already exists in the projects list to avoid duplicates
      if (existingPaths.has(path.resolve(actualProjectDir))) {
        continue; // Skip because this path's project already exists
      }

      const [
        displayName,
        cursorSessions,
        codexSessions,
        opencodeSessions,
        dshSessions,
        taskMasterResult,
      ] = await Promise.all([
        projectConfig.displayName
          ? Promise.resolve(projectConfig.displayName)
          : generateDisplayName(projectName, actualProjectDir),
        getCursorSessions(actualProjectDir).catch((error) => {
          log.warn(`Could not load Cursor sessions for manual project ${projectName}:`, {
            err: (error as Error).message,
          });
          return [];
        }),
        getCodexSessions(actualProjectDir).catch((error) => {
          log.warn(`Could not load Codex sessions for manual project ${projectName}:`, {
            err: (error as Error).message,
          });
          return [];
        }),
        getOpencodeSessions(actualProjectDir, { includeMessageCount: false }).catch((error) => {
          log.warn(`Could not load OpenCode sessions for manual project ${projectName}:`, {
            err: (error as Error).message,
          });
          return [];
        }),
        getDshSessions(actualProjectDir, { includeMessageCount: false }).catch((error) => {
          log.warn(`Could not load DSH sessions for manual project ${projectName}:`, {
            err: (error as Error).message,
          });
          return [];
        }),
        detectTaskMasterFolder(actualProjectDir).catch((error) => {
          log.warn(`TaskMaster detection failed for manual project ${projectName}:`, {
            err: (error as Error).message,
          });
          return {
            hasTaskmaster: false,
            hasEssentialFiles: false,
            metadata: null,
          } as TaskMasterDetectionResult;
        }),
      ]);

      let taskMasterStatus: 'not-configured' | 'taskmaster-only' | 'error' = 'not-configured';
      if (taskMasterResult.hasTaskmaster && taskMasterResult.hasEssentialFiles) {
        taskMasterStatus = 'taskmaster-only';
      }

      const project: DiscoveredProject = {
        name: projectName,
        path: actualProjectDir,
        displayName,
        fullPath: actualProjectDir,
        isCustomName: !!projectConfig.displayName,
        isManuallyAdded: true,
        sessions: [],
        cursorSessions,
        codexSessions,
        opencodeSessions,
        dshSessions,
        sessionMeta: { hasMore: false, total: 0 },
        taskmaster: {
          status: taskMasterStatus,
          hasTaskmaster: taskMasterResult.hasTaskmaster,
          hasEssentialFiles: taskMasterResult.hasEssentialFiles || false,
          metadata: taskMasterResult.metadata || null,
        },
      };

      projects.push(project);
      existingPaths.add(path.resolve(actualProjectDir));
    }
  }

  // Emit completion after all projects (including manual) are processed
  if (progressCallback) {
    progressCallback({
      phase: 'complete',
      current: totalProjects,
      total: totalProjects,
    });
  }

  // Deduplicate projects by actual path to prevent duplicates
  const uniqueProjects = new Map<string, DiscoveredProject>();

  for (const project of projects) {
    const projectPath = project.path || project.fullPath;
    const normalizedPath = path.resolve(projectPath);

    if (uniqueProjects.has(normalizedPath)) {
      const existing = uniqueProjects.get(normalizedPath)!;

      if (existing.name !== project.name) {
        // Different project names resolved to the same path — likely a worktree
        // session whose CWD was misresolved. Keep both to avoid data loss.
        log.warn('Duplicate path with different project names — keeping both', {
          normalizedPath,
          existingName: existing.name,
          newName: project.name,
        });
        // Use a disambiguation key so both survive in the map
        uniqueProjects.set(`${normalizedPath}#${project.name}`, project);
      } else {
        // Same name, same path — true duplicate. Keep the one with more sessions.
        const existingSessionCount =
          (existing.sessions?.length || 0) +
          (existing.cursorSessions?.length || 0) +
          (existing.codexSessions?.length || 0) +
          (existing.opencodeSessions?.length || 0) +
          (existing.dshSessions?.length || 0);
        const newSessionCount =
          (project.sessions?.length || 0) +
          (project.cursorSessions?.length || 0) +
          (project.codexSessions?.length || 0) +
          (project.opencodeSessions?.length || 0) +
          (project.dshSessions?.length || 0);

        if (newSessionCount > existingSessionCount) {
          uniqueProjects.set(normalizedPath, project);
        }
      }
    } else {
      uniqueProjects.set(normalizedPath, project);
    }
  }

  return Array.from(uniqueProjects.values());
}

export {
  detectTaskMasterFolder,
  generateDisplayName,
  extractProjectDirectory,
  getProjects,
  clearDisplayNameCache,
  pLimit,
};

export type {
  TaskMasterDetectionResult,
  TaskMetadata,
  DiscoveredProject,
  ProgressInfo,
  ProgressCallback,
  TaskMasterInfo,
};
