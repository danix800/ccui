/**
 * TASKMASTER TASK CRUD ENDPOINTS
 * ===============================
 *
 * Routes for task CRUD operations within TaskMaster
 */

import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { promises as fsPromises } from 'fs';
import { extractProjectDirectory } from '../../projects.js';
import { executeTaskMasterCommand, executeTaskMasterDirect, TaskMasterResult } from './cli-utils.js';
import { broadcastTaskMasterTasksUpdate } from '../../utils/taskmaster-websocket.js';

const router = express.Router();

interface Task {
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    dependencies: string[];
    createdAt: string;
    updatedAt: string;
    details?: string;
    testStrategy?: string;
    subtasks?: any[];
}

interface TasksByStatus {
    pending: number;
    'in-progress': number;
    done: number;
    review: number;
    deferred: number;
    cancelled: number;
}

interface TasksResponse {
    projectName: string;
    projectPath?: string;
    tasks: Task[];
    currentTag?: string;
    totalTasks: number;
    tasksByStatus: TasksByStatus;
    timestamp: string;
    message?: string;
    nextTask?: any;
    fallback?: boolean;
}

/**
 * GET /api/taskmaster/next/:projectName
 * Get the next recommended task using task-master CLI
 */
router.get('/next/:projectName', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;

        // Get project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            return res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
        }

        // Try to execute task-master next command
        try {
            const result = await executeTaskMasterDirect(['next'], projectPath);

            if (result.code === 0) {
                // Parse the output - task-master next usually returns JSON
                let nextTaskData = null;
                if (result.stdout.trim()) {
                    try {
                        nextTaskData = JSON.parse(result.stdout);
                    } catch (parseError) {
                        // If not JSON, treat as plain text
                        nextTaskData = { message: result.stdout.trim() };
                    }
                }

                res.json({
                    projectName,
                    projectPath,
                    nextTask: nextTaskData,
                    timestamp: new Date().toISOString()
                });
            } else {
                throw new Error(`task-master next failed with code ${result.code}: ${result.stderr}`);
            }

        } catch (cliError) {
            console.warn('Failed to execute task-master CLI:', cliError.message);

            // Fallback to loading tasks and finding next one locally
            const tasksResponse = await fetch(`http://localhost:${process.env.PORT || 3001}/api/taskmaster/tasks/${encodeURIComponent(projectName)}`, {
                headers: {
                    'Authorization': req.headers.authorization
                }
            });

            if (tasksResponse.ok) {
                const tasksData = await tasksResponse.json();
                const nextTask = tasksData.tasks?.find(task =>
                    task.status === 'pending' || task.status === 'in-progress'
                ) || null;

                res.json({
                    projectName,
                    projectPath,
                    nextTask,
                    fallback: true,
                    message: 'Used fallback method (CLI not available)',
                    timestamp: new Date().toISOString()
                });
            } else {
                throw new Error('Failed to load tasks via fallback method');
            }
        }

    } catch (error) {
        console.error('TaskMaster next task error:', error);
        res.status(500).json({
            error: 'Failed to get next task',
            message: error.message
        });
    }
});

/**
 * GET /api/taskmaster/tasks/:projectName
 * Load actual tasks from .taskmaster/tasks/tasks.json
 */
router.get('/:projectName', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;

        // Get project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            return res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
        }

        const taskMasterPath = path.join(projectPath, '.taskmaster');
        const tasksFilePath = path.join(taskMasterPath, 'tasks', 'tasks.json');

        // Check if tasks file exists
        try {
            await fsPromises.access(tasksFilePath);
        } catch (error) {
            return res.json({
                projectName,
                tasks: [],
                message: 'No tasks.json file found'
            });
        }

        // Read and parse tasks file
        try {
            const tasksContent = await fsPromises.readFile(tasksFilePath, 'utf8');
            const tasksData = JSON.parse(tasksContent);

            let tasks = [];
            let currentTag = 'master';

            // Handle both tagged and legacy formats
            if (Array.isArray(tasksData)) {
                // Legacy format
                tasks = tasksData;
            } else if (tasksData.tasks) {
                // Simple format with tasks array
                tasks = tasksData.tasks;
            } else {
                // Tagged format - get tasks from current tag or master
                if (tasksData[currentTag] && tasksData[currentTag].tasks) {
                    tasks = tasksData[currentTag].tasks;
                } else if (tasksData.master && tasksData.master.tasks) {
                    tasks = tasksData.master.tasks;
                } else {
                    // Get tasks from first available tag
                    const firstTag = Object.keys(tasksData).find(key =>
                        tasksData[key].tasks && Array.isArray(tasksData[key].tasks)
                    );
                    if (firstTag) {
                        tasks = tasksData[firstTag].tasks;
                        currentTag = firstTag;
                    }
                }
            }

            // Transform tasks to ensure all have required fields
            const transformedTasks = tasks.map(task => ({
                id: task.id,
                title: task.title || 'Untitled Task',
                description: task.description || '',
                status: task.status || 'pending',
                priority: task.priority || 'medium',
                dependencies: task.dependencies || [],
                createdAt: task.createdAt || task.created || new Date().toISOString(),
                updatedAt: task.updatedAt || task.updated || new Date().toISOString(),
                details: task.details || '',
                testStrategy: task.testStrategy || task.test_strategy || '',
                subtasks: task.subtasks || []
            }));

            res.json({
                projectName,
                projectPath,
                tasks: transformedTasks,
                currentTag,
                totalTasks: transformedTasks.length,
                tasksByStatus: {
                    pending: transformedTasks.filter(t => t.status === 'pending').length,
                    'in-progress': transformedTasks.filter(t => t.status === 'in-progress').length,
                    done: transformedTasks.filter(t => t.status === 'done').length,
                    review: transformedTasks.filter(t => t.status === 'review').length,
                    deferred: transformedTasks.filter(t => t.status === 'deferred').length,
                    cancelled: transformedTasks.filter(t => t.status === 'cancelled').length
                },
                timestamp: new Date().toISOString()
            });

        } catch (parseError) {
            console.error('Failed to parse tasks.json:', parseError);
            return res.status(500).json({
                error: 'Failed to parse tasks file',
                message: parseError.message
            });
        }

    } catch (error) {
        console.error('TaskMaster tasks loading error:', error);
        res.status(500).json({
            error: 'Failed to load TaskMaster tasks',
            message: error.message
        });
    }
});

/**
 * POST /api/taskmaster/add-task/:projectName
 * Add a new task to the project
 */
router.post('/add/:projectName', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;
        const { prompt, title, description, priority = 'medium', dependencies } = req.body;

        if (!prompt && (!title || !description)) {
            return res.status(400).json({
                error: 'Missing required parameters',
                message: 'Either "prompt" or both "title" and "description" are required'
            });
        }

        // Get project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            return res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
        }

        // Build the task-master add-task command
        const args = ['task-master-ai', 'add-task'];

        if (prompt) {
            args.push('--prompt', prompt);
            args.push('--research'); // Use research for AI-generated tasks
        } else {
            args.push('--prompt', `Create a task titled "${title}" with description: ${description}`);
        }

        if (priority) {
            args.push('--priority', priority);
        }

        if (dependencies) {
            args.push('--dependencies', dependencies);
        }

        // Run task-master add-task command
        const result = await executeTaskMasterCommand(args, projectPath);

        console.log('Add task process completed with code:', result.code);
        console.log('Stdout:', result.stdout);
        console.log('Stderr:', result.stderr);

        if (result.code === 0) {
            // Broadcast task update via WebSocket
            if (req.app.locals.wss) {
                broadcastTaskMasterTasksUpdate(
                    req.app.locals.wss,
                    projectName
                );
            }

            res.json({
                projectName,
                projectPath,
                message: 'Task added successfully',
                output: result.stdout,
                timestamp: new Date().toISOString()
            });
        } else {
            console.error('Add task failed:', result.stderr);
            res.status(500).json({
                error: 'Failed to add task',
                message: result.stderr || result.stdout,
                code: result.code
            });
        }

    } catch (error) {
        console.error('Add task error:', error);
        res.status(500).json({
            error: 'Failed to add task',
            message: error.message
        });
    }
});

/**
 * PUT /api/taskmaster/update-task/:projectName/:taskId
 * Update a specific task using TaskMaster CLI
 */
router.put('/update/:projectName/:taskId', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName, taskId } = req.params;
        const { title, description, status, priority, details } = req.body;

        // Get project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            return res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
        }

        // If only updating status, use set-status command
        if (status && Object.keys(req.body).length === 1) {
            const result = await executeTaskMasterCommand(
                ['task-master-ai', 'set-status', `--id=${taskId}`, `--status=${status}`],
                projectPath
            );

            if (result.code === 0) {
                // Broadcast task update via WebSocket
                if (req.app.locals.wss) {
                    broadcastTaskMasterTasksUpdate(req.app.locals.wss, projectName);
                }

                res.json({
                    projectName,
                    projectPath,
                    taskId,
                    message: 'Task status updated successfully',
                    output: result.stdout,
                    timestamp: new Date().toISOString()
                });
            } else {
                console.error('Set task status failed:', result.stderr);
                res.status(500).json({
                    error: 'Failed to update task status',
                    message: result.stderr || result.stdout,
                    code: result.code
                });
            }
        } else {
            // For other updates, use update-task command with a prompt describing the changes
            const updates = [];
            if (title) updates.push(`title: "${title}"`);
            if (description) updates.push(`description: "${description}"`);
            if (priority) updates.push(`priority: "${priority}"`);
            if (details) updates.push(`details: "${details}"`);

            const prompt = `Update task with the following changes: ${updates.join(', ')}`;

            const result = await executeTaskMasterCommand(
                ['task-master-ai', 'update-task', `--id=${taskId}`, `--prompt=${prompt}`],
                projectPath
            );

            if (result.code === 0) {
                // Broadcast task update via WebSocket
                if (req.app.locals.wss) {
                    broadcastTaskMasterTasksUpdate(req.app.locals.wss, projectName);
                }

                res.json({
                    projectName,
                    projectPath,
                    taskId,
                    message: 'Task updated successfully',
                    output: result.stdout,
                    timestamp: new Date().toISOString()
                });
            } else {
                console.error('Update task failed:', result.stderr);
                res.status(500).json({
                    error: 'Failed to update task',
                    message: result.stderr || result.stdout,
                    code: result.code
                });
            }
        }

    } catch (error) {
        console.error('Update task error:', error);
        res.status(500).json({
            error: 'Failed to update task',
            message: error.message
        });
    }
});

/**
 * POST /api/taskmaster/init/:projectName
 * Initialize TaskMaster in a project
 */
router.post('/init/:projectName', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;

        // Get project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            return res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
        }

        // Check if TaskMaster is already initialized
        const taskMasterPath = path.join(projectPath, '.taskmaster');
        try {
            await fsPromises.access(taskMasterPath, fs.constants.F_OK);
            return res.status(400).json({
                error: 'TaskMaster already initialized',
                message: 'TaskMaster is already configured for this project'
            });
        } catch (error) {
            // Directory doesn't exist, we can proceed
        }

        // Run taskmaster init command
        const result = await executeTaskMasterCommand(['task-master', 'init'], projectPath, true);

        if (result.code === 0) {
            // Broadcast TaskMaster project update via WebSocket
            if (req.app.locals.wss) {
                const { broadcastTaskMasterProjectUpdate } = await import('../../utils/taskmaster-websocket.js');
                broadcastTaskMasterProjectUpdate(
                    req.app.locals.wss,
                    projectName,
                    { hasTaskmaster: true, status: 'initialized' }
                );
            }

            res.json({
                projectName,
                projectPath,
                message: 'TaskMaster initialized successfully',
                output: result.stdout,
                timestamp: new Date().toISOString()
            });
        } else {
            console.error('TaskMaster init failed:', result.stderr);
            res.status(500).json({
                error: 'Failed to initialize TaskMaster',
                message: result.stderr || result.stdout,
                code: result.code
            });
        }

    } catch (error) {
        console.error('TaskMaster init error:', error);
        res.status(500).json({
            error: 'Failed to initialize TaskMaster',
            message: error.message
        });
    }
});

export default router;