/**
 * TASKMASTER DETECTION UTILITIES
 * ==============================
 *
 * Utilities for detecting TaskMaster installation and configuration
 */

import { spawn } from 'child_process';
import fs, { promises as fsPromises } from 'fs';
import path from 'path';

import type { UnknownRecord } from '../../utils/unknown-record.js';

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

export interface TaskMasterInstallation {
  isInstalled: boolean;
  installPath: string | null;
  version: string | null;
  reason: string | null;
}

export interface TaskMetadata {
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

export interface TaskMasterDetection {
  hasTaskmaster: boolean;
  hasEssentialFiles?: boolean;
  files?: Record<string, boolean>;
  metadata?: TaskMetadata | null;
  path?: string;
  reason?: string;
}

interface Task {
  id: string;
  status: string;
  subtasks?: Subtask[];
}

interface Subtask {
  id: string;
  status: string;
}

interface TaskData {
  tasks?: Task[];
  [tagName: string]: unknown;
}

/**
 * Check if TaskMaster CLI is installed globally
 * @returns Promise that resolves to installation status result
 */
export async function checkTaskMasterInstallation(): Promise<TaskMasterInstallation> {
  return new Promise((resolve) => {
    // Check if task-master command is available
    const child = spawn('which', ['task-master'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true,
    });

    let output = '';
    let _errorOutput = '';

    child.stdout.on('data', (data: Buffer) => {
      output += data.toString();
    });

    child.stderr.on('data', (data: Buffer) => {
      _errorOutput += data.toString();
    });

    child.on('close', (code: number | null) => {
      if (code === 0 && output.trim()) {
        // TaskMaster is installed, get version
        const versionChild = spawn('task-master', ['--version'], {
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: true,
        });

        let versionOutput = '';

        versionChild.stdout.on('data', (data: Buffer) => {
          versionOutput += data.toString();
        });

        versionChild.on('close', (versionCode: number | null) => {
          resolve({
            isInstalled: true,
            installPath: output.trim(),
            version: versionCode === 0 ? versionOutput.trim() : 'unknown',
            reason: null,
          });
        });

        versionChild.on('error', () => {
          resolve({
            isInstalled: true,
            installPath: output.trim(),
            version: 'unknown',
            reason: null,
          });
        });
      } else {
        resolve({
          isInstalled: false,
          installPath: null,
          version: null,
          reason: 'TaskMaster CLI not found in PATH',
        });
      }
    });

    child.on('error', (error: Error) => {
      resolve({
        isInstalled: false,
        installPath: null,
        version: null,
        reason: `Error checking installation: ${error.message}`,
      });
    });
  });
}

/**
 * Detect .taskmaster folder presence in a given project directory
 * @param projectPath - Absolute path to project directory
 * @returns Promise that resolves to detection result with status and metadata
 */
export async function detectTaskMasterFolder(projectPath: string): Promise<TaskMasterDetection> {
  try {
    const taskMasterPath = path.join(projectPath, '.taskmaster');

    // Check if .taskmaster directory exists
    try {
      const stats = await fsPromises.stat(taskMasterPath);
      if (!stats.isDirectory()) {
        return {
          hasTaskmaster: false,
          reason: '.taskmaster exists but is not a directory',
        };
      }
    } catch (error: unknown) {
      if (getErrorCode(error) === 'ENOENT') {
        return {
          hasTaskmaster: false,
          reason: '.taskmaster directory not found',
        };
      }
      throw error;
    }

    // Check for key TaskMaster files
    const keyFiles = ['tasks/tasks.json', 'config.json'];

    const fileStatus: Record<string, boolean> = {};
    let hasEssentialFiles = true;

    for (const file of keyFiles) {
      const filePath = path.join(taskMasterPath, file);
      try {
        await fsPromises.access(filePath, fs.constants.R_OK);
        fileStatus[file] = true;
      } catch (_error: unknown) {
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
        const tasksContent = await fsPromises.readFile(tasksPath, 'utf8');
        const tasksData = JSON.parse(tasksContent);

        // Handle both tagged and legacy formats
        let tasks: Task[] = [];
        if ((tasksData as TaskData).tasks) {
          // Legacy format
          tasks = (tasksData as TaskData).tasks!;
        } else {
          // Tagged format - get tasks from all tags
          Object.values(tasksData as Record<string, TaskData>).forEach((tagData) => {
            if (tagData.tasks) {
              tasks = tasks.concat(tagData.tasks);
            }
          });
        }

        interface TaskStatsAccumulator {
          total: number;
          subtaskTotal: number;
          statuses: Record<string, number>;
          subtaskStatuses: Record<string, number>;
        }

        const stats = tasks.reduce<TaskStatsAccumulator>(
          (acc, task) => {
            acc.total += 1;
            acc.statuses[task.status] = (acc.statuses[task.status] ?? 0) + 1;

            if (task.subtasks) {
              for (const subtask of task.subtasks) {
                acc.subtaskTotal += 1;
                acc.subtaskStatuses[subtask.status] =
                  (acc.subtaskStatuses[subtask.status] ?? 0) + 1;
              }
            }

            return acc;
          },
          { total: 0, subtaskTotal: 0, statuses: {}, subtaskStatuses: {} }
        );

        taskMetadata = {
          taskCount: stats.total,
          subtaskCount: stats.subtaskTotal,
          completed: stats.statuses.done ?? 0,
          pending: stats.statuses.pending ?? 0,
          inProgress: stats.statuses['in-progress'] ?? 0,
          review: stats.statuses.review ?? 0,
          completionPercentage:
            stats.total > 0 ? Math.round(((stats.statuses.done ?? 0) / stats.total) * 100) : 0,
          lastModified: (await fsPromises.stat(tasksPath)).mtime.toISOString(),
        };
      } catch (parseError: unknown) {
        console.warn('Failed to parse tasks.json:', getErrorMessage(parseError));
        taskMetadata = {
          taskCount: 0,
          subtaskCount: 0,
          completed: 0,
          pending: 0,
          inProgress: 0,
          review: 0,
          completionPercentage: 0,
          lastModified: new Date().toISOString(),
          error: 'Failed to parse tasks.json',
        };
      }
    }

    return {
      hasTaskmaster: true,
      hasEssentialFiles,
      files: fileStatus,
      metadata: taskMetadata,
      path: taskMasterPath,
    };
  } catch (error: unknown) {
    console.error('Error detecting TaskMaster folder:', error);
    return {
      hasTaskmaster: false,
      reason: `Error checking directory: ${getErrorMessage(error)}`,
    };
  }
}
