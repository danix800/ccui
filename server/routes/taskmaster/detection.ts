/**
 * TASKMASTER DETECTION UTILITIES
 * ==============================
 *
 * Utilities for detecting TaskMaster installation and configuration
 */

import { spawn } from 'child_process';
import { promises as fsPromises } from 'fs';
import fs from 'fs';
import path from 'path';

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
    [tagName: string]: any;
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
            shell: true
        });

        let output = '';
        let errorOutput = '';

        child.stdout.on('data', (data: Buffer) => {
            output += data.toString();
        });

        child.stderr.on('data', (data: Buffer) => {
            errorOutput += data.toString();
        });

        child.on('close', (code: number | null) => {
            if (code === 0 && output.trim()) {
                // TaskMaster is installed, get version
                const versionChild = spawn('task-master', ['--version'], {
                    stdio: ['ignore', 'pipe', 'pipe'],
                    shell: true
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
                        reason: null
                    });
                });

                versionChild.on('error', () => {
                    resolve({
                        isInstalled: true,
                        installPath: output.trim(),
                        version: 'unknown',
                        reason: null
                    });
                });
            } else {
                resolve({
                    isInstalled: false,
                    installPath: null,
                    version: null,
                    reason: 'TaskMaster CLI not found in PATH'
                });
            }
        });

        child.on('error', (error: Error) => {
            resolve({
                isInstalled: false,
                installPath: null,
                version: null,
                reason: `Error checking installation: ${error.message}`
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
                    reason: '.taskmaster exists but is not a directory'
                };
            }
        } catch (error) {
            if (error.code === 'ENOENT') {
                return {
                    hasTaskmaster: false,
                    reason: '.taskmaster directory not found'
                };
            }
            throw error;
        }

        // Check for key TaskMaster files
        const keyFiles = [
            'tasks/tasks.json',
            'config.json'
        ];

        const fileStatus = {};
        let hasEssentialFiles = true;

        for (const file of keyFiles) {
            const filePath = path.join(taskMasterPath, file);
            try {
                await fsPromises.access(filePath, fs.constants.R_OK);
                fileStatus[file] = true;
            } catch (error) {
                fileStatus[file] = false;
                if (file === 'tasks/tasks.json') {
                    hasEssentialFiles = false;
                }
            }
        }

        // Parse tasks.json if it exists for metadata
        let taskMetadata = null;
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
                    Object.values(tasksData as Record<string, TaskData>).forEach(tagData => {
                        if (tagData.tasks) {
                            tasks = tasks.concat(tagData.tasks);
                        }
                    });
                }

                // Calculate task statistics
                const stats = tasks.reduce((acc: any, task) => {
                    acc.total++;
                    acc[task.status] = (acc[task.status] || 0) + 1;

                    // Count subtasks
                    if (task.subtasks) {
                        task.subtasks.forEach(subtask => {
                            acc.subtotalTasks++;
                            acc.subtasks = acc.subtasks || {};
                            acc.subtasks[subtask.status] = (acc.subtasks[subtask.status] || 0) + 1;
                        });
                    }

                    return acc;
                }, {
                    total: 0,
                    subtotalTasks: 0,
                    pending: 0,
                    'in-progress': 0,
                    done: 0,
                    review: 0,
                    deferred: 0,
                    cancelled: 0,
                    subtasks: {}
                });

                taskMetadata = {
                    taskCount: stats.total,
                    subtaskCount: stats.subtotalTasks,
                    completed: stats.done || 0,
                    pending: stats.pending || 0,
                    inProgress: stats['in-progress'] || 0,
                    review: stats.review || 0,
                    completionPercentage: stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0,
                    lastModified: (await fsPromises.stat(tasksPath)).mtime.toISOString()
                };
            } catch (parseError) {
                console.warn('Failed to parse tasks.json:', parseError.message);
                taskMetadata = { error: 'Failed to parse tasks.json' };
            }
        }

        return {
            hasTaskmaster: true,
            hasEssentialFiles,
            files: fileStatus,
            metadata: taskMetadata,
            path: taskMasterPath
        };

    } catch (error) {
        console.error('Error detecting TaskMaster folder:', error);
        return {
            hasTaskmaster: false,
            reason: `Error checking directory: ${error.message}`
        };
    }
}