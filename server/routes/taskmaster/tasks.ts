/**
 * TASKMASTER TASK CRUD ENDPOINTS
 * ===============================
 *
 * Routes for task CRUD operations within TaskMaster
 */

import fs, { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';

import { extractProjectDirectory } from '@server/projects';
import {
  executeTaskMasterCommand,
  executeTaskMasterDirect,
} from '@server/routes/taskmaster/cli-utils';
import { createLogger } from '@server/utils/logger';
import { broadcastTaskMasterTasksUpdate } from '@server/utils/taskmaster-websocket';
import { TaskMasterTaskSchema, toViewModelFromTaskMaster } from '@shared/models/core/task';

import type { TaskViewModel, TaskMetadata } from '@shared/models/core/task';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();

// interface TasksByStatus {
//   pending: number;
//   'in-progress': number;
//   done: number;
//   review: number;
//   deferred: number;
//   cancelled: number;
// }

// interface TasksResponse {
//   projectName: string;
//   projectPath?: string;
//   tasks: TaskViewModel[];
//   currentTag?: string;
//   totalTasks: number;
//   tasksByStatus: TasksByStatus;
//   timestamp: string;
//   message?: string;
//   nextTask?: TaskMetadata | null;
//   fallback?: boolean;
// }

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
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    // Try to execute task-master next command
    try {
      const result = await executeTaskMasterDirect(['next'], projectPath);

      if (result.code === 0) {
        // Parse the output - task-master next usually returns JSON
        let nextTaskData: TaskMetadata | null = null;
        if (result.stdout.trim()) {
          try {
            nextTaskData = JSON.parse(result.stdout) as TaskMetadata;
          } catch (_parseError) {
            // If not JSON, treat as plain text
            nextTaskData = { message: result.stdout.trim() };
          }
        }

        res.json({
          projectName,
          projectPath,
          nextTask: nextTaskData,
          timestamp: new Date().toISOString(),
        });
      } else {
        throw new Error(`task-master next failed with code ${result.code}: ${result.stderr}`);
      }
    } catch (cliError) {
      log.warn('failed to execute task-master CLI', {
        err: cliError instanceof Error ? cliError.message : 'Unknown error',
      });

      // Fallback to loading tasks and finding next one locally
      const tasksResponse = await fetch(
        `http://localhost:${process.env.PORT || 3001}/api/taskmaster/tasks/${encodeURIComponent(projectName)}`,
        {
          headers: {
            Authorization: req.headers.authorization || '',
          },
        } as RequestInit
      );

      if (tasksResponse.ok) {
        const tasksData = await tasksResponse.json();
        const nextTask =
          tasksData.tasks?.find(
            (task: TaskViewModel) => task.status === 'pending' || task.status === 'in_progress'
          ) || null;

        res.json({
          projectName,
          projectPath,
          nextTask,
          fallback: true,
          message: 'Used fallback method (CLI not available)',
          timestamp: new Date().toISOString(),
        });
      } else {
        throw new Error('Failed to load tasks via fallback method');
      }
    }
  } catch (error) {
    log.error('next task error', { err: error });
    res.status(500).json({
      error: 'Failed to get next task',
      message: error instanceof Error ? error.message : 'Unknown error',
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
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const taskMasterPath = path.join(projectPath, '.taskmaster');
    const tasksFilePath = path.join(taskMasterPath, 'tasks', 'tasks.json');

    // Check if tasks file exists
    try {
      await fsPromises.access(tasksFilePath);
    } catch (_error) {
      res.json({
        projectName,
        tasks: [],
        message: 'No tasks.json file found',
      });
      return;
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
          const firstTag = Object.keys(tasksData).find(
            (key) => tasksData[key].tasks && Array.isArray(tasksData[key].tasks)
          );
          if (firstTag) {
            tasks = tasksData[firstTag].tasks;
            currentTag = firstTag;
          }
        }
      }

      // Transform tasks to ensure all have required fields and proper types
      const transformedTasks: TaskViewModel[] = tasks.map((task: unknown) => {
        // First try to validate with TaskMasterTask schema
        try {
          const validatedTask = TaskMasterTaskSchema.parse({
            id: (task as TaskMetadata).id,
            title: (task as TaskMetadata).title || 'Untitled Task',
            description: (task as TaskMetadata).description || '',
            status: (task as TaskMetadata).status || 'pending',
            priority: (task as TaskMetadata).priority || 'medium',
            dependencies: (task as TaskMetadata).dependencies || [],
            createdAt:
              (task as TaskMetadata).createdAt ||
              (task as TaskMetadata).created ||
              new Date().toISOString(),
            updatedAt:
              (task as TaskMetadata).updatedAt ||
              (task as TaskMetadata).updated ||
              new Date().toISOString(),
            details: (task as TaskMetadata).details || '',
            metadata: {
              testStrategy:
                (task as TaskMetadata).testStrategy || (task as TaskMetadata).test_strategy || '',
              subtasks: (task as TaskMetadata).subtasks || [],
            },
          });
          return toViewModelFromTaskMaster(validatedTask);
        } catch {
          // Fallback for malformed data
          return {
            id: String((task as TaskMetadata).id || Math.random().toString(36).substr(2, 9)),
            title: String((task as TaskMetadata).title || 'Untitled Task'),
            description: String((task as TaskMetadata).description || ''),
            status: 'pending' as const,
            priority: 'medium' as const,
            createdAt: new Date().toISOString(),
          };
        }
      });

      res.json({
        projectName,
        projectPath,
        tasks: transformedTasks,
        currentTag,
        totalTasks: transformedTasks.length,
        tasksByStatus: {
          pending: transformedTasks.filter((t: TaskViewModel) => t.status === 'pending').length,
          'in-progress': transformedTasks.filter((t: TaskViewModel) => t.status === 'in_progress')
            .length,
          done: transformedTasks.filter((t: TaskViewModel) => t.status === 'done').length,
          review: transformedTasks.filter((t: TaskViewModel) => t.status === 'review').length,
          deferred: transformedTasks.filter((t: TaskViewModel) => t.status === 'deferred').length,
          cancelled: transformedTasks.filter((t: TaskViewModel) => t.status === 'cancelled').length,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (parseError) {
      log.error('failed to parse tasks.json', { err: parseError });
      res.status(500).json({
        error: 'Failed to parse tasks file',
        message: parseError instanceof Error ? parseError.message : 'Unknown error',
      });
      return;
    }
  } catch (error) {
    log.error('tasks loading error', { err: error });
    res.status(500).json({
      error: 'Failed to load TaskMaster tasks',
      message: error instanceof Error ? error.message : 'Unknown error',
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
      res.status(400).json({
        error: 'Missing required parameters',
        message: 'Either "prompt" or both "title" and "description" are required',
      });
      return;
    }

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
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

    log.debug('add task completed', { code: result.code });
    log.debug('add task stdout', { stdout: result.stdout });
    log.debug('add task stderr', { stderr: result.stderr });

    if (result.code === 0) {
      // Broadcast task update via WebSocket
      if (req.app.locals.wss) {
        broadcastTaskMasterTasksUpdate(
          req.app.locals.wss,
          projectName,
          null // No specific task data for add task
        );
      }

      res.json({
        projectName,
        projectPath,
        message: 'Task added successfully',
        output: result.stdout,
        timestamp: new Date().toISOString(),
      });
    } else {
      log.error('add task failed', { stderr: result.stderr });
      res.status(500).json({
        error: 'Failed to add task',
        message: result.stderr || result.stdout,
        code: result.code,
      });
    }
  } catch (error) {
    log.error('add task error', { err: error });
    res.status(500).json({
      error: 'Failed to add task',
      message: error instanceof Error ? error.message : 'Unknown error',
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
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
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
          broadcastTaskMasterTasksUpdate(req.app.locals.wss, projectName, null);
        }

        res.json({
          projectName,
          projectPath,
          taskId,
          message: 'Task status updated successfully',
          output: result.stdout,
          timestamp: new Date().toISOString(),
        });
      } else {
        log.error('set task status failed', { stderr: result.stderr });
        res.status(500).json({
          error: 'Failed to update task status',
          message: result.stderr || result.stdout,
          code: result.code,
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
          broadcastTaskMasterTasksUpdate(req.app.locals.wss, projectName, null);
        }

        res.json({
          projectName,
          projectPath,
          taskId,
          message: 'Task updated successfully',
          output: result.stdout,
          timestamp: new Date().toISOString(),
        });
      } else {
        log.error('update task failed', { stderr: result.stderr });
        res.status(500).json({
          error: 'Failed to update task',
          message: result.stderr || result.stdout,
          code: result.code,
        });
      }
    }
  } catch (error) {
    log.error('update task error', { err: error });
    res.status(500).json({
      error: 'Failed to update task',
      message: error instanceof Error ? error.message : 'Unknown error',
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
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    // Check if TaskMaster is already initialized
    const taskMasterPath = path.join(projectPath, '.taskmaster');
    try {
      await fsPromises.access(taskMasterPath, fs.constants.F_OK);
      res.status(400).json({
        error: 'TaskMaster already initialized',
        message: 'TaskMaster is already configured for this project',
      });
      return;
    } catch (_error) {
      // Directory doesn't exist, we can proceed
    }

    // Run taskmaster init command
    const result = await executeTaskMasterCommand(['task-master', 'init'], projectPath, true);

    if (result.code === 0) {
      // Broadcast TaskMaster project update via WebSocket
      if (req.app.locals.wss) {
        const { broadcastTaskMasterProjectUpdate } =
          await import('@server/utils/taskmaster-websocket');
        broadcastTaskMasterProjectUpdate(req.app.locals.wss, projectName, {
          hasTaskmaster: true,
          status: 'initialized',
        });
      }

      res.json({
        projectName,
        projectPath,
        message: 'TaskMaster initialized successfully',
        output: result.stdout,
        timestamp: new Date().toISOString(),
      });
    } else {
      log.error('taskmaster init failed', { stderr: result.stderr });
      res.status(500).json({
        error: 'Failed to initialize TaskMaster',
        message: result.stderr || result.stdout,
        code: result.code,
      });
    }
  } catch (error) {
    log.error('taskmaster init error', { err: error });
    res.status(500).json({
      error: 'Failed to initialize TaskMaster',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;
