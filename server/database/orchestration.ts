import { TaskDatabaseRowSchema, toOrchestrationTaskFromDB } from '../../shared/models/core/task.js';

import { db } from './connection.js';

import type { OrchestrationTask, TaskMetadata } from '../../shared/models/core/task.js';

// Orchestration task record interface (legacy compatibility)
interface LegacyOrchestrationTask {
  id: string;
  parent_id?: string | null;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  assigned_session_id?: string | null;
  assigned_project_path?: string | null;
  phase: number;
  depends_on?: string | null;
  result?: string | null;
  error?: string | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
}

// Orchestration task with parsed arrays (legacy compatibility)
interface LegacyOrchestrationTaskWithParsedData extends Omit<
  LegacyOrchestrationTask,
  'depends_on' | 'result'
> {
  depends_on: string[];
  result: TaskMetadata | null;
}

// Run result from better-sqlite3
interface RunResult {
  changes: number;
}

// Count row interface
interface CountRow {
  count: number;
}

// Create task options interface
interface CreateTaskOptions {
  parentId?: string | null;
  description?: string | null;
  priority?: string;
  phase?: number;
  dependsOn?: string[] | null;
  assignedProjectPath?: string | null;
}

// Create task result interface
interface CreateTaskResult {
  id: string;
  title: string;
  status: string;
}

// List tasks options interface
interface ListTasksOptions {
  parentId?: string | null;
  status?: string | null;
  phase?: number | null;
  limit?: number;
  topLevelOnly?: boolean;
}

// Update task status options interface
interface UpdateTaskStatusOptions {
  sessionId?: string | null;
  result?: TaskMetadata | null;
  error?: string | null;
}

// Task statistics interface
interface TaskStats {
  byStatus: Array<{ status: string; count: number }>;
  byPhaseAndStatus: Array<{ phase: number; status: string; count: number }>;
}

// Orchestration tasks database operations
const orchestrationTasksDb = {
  // Create a new task
  createTask: (_id: string, title: string, options: CreateTaskOptions = {}): CreateTaskResult => {
    const id = _id;
    const {
      parentId = null,
      description = null,
      priority = 'normal',
      phase = 1,
      dependsOn = null,
      assignedProjectPath = null,
    } = options;
    const stmt = db.prepare(`
      INSERT INTO orchestration_tasks (id, parent_id, title, description, priority, phase, depends_on, assigned_project_path)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      id,
      parentId,
      title,
      description,
      priority,
      phase,
      dependsOn ? JSON.stringify(dependsOn) : null,
      assignedProjectPath
    );
    return { id, title, status: 'pending' };
  },

  // Get a task by ID
  getTask: (taskId: string): OrchestrationTask | undefined => {
    const row = db.prepare('SELECT * FROM orchestration_tasks WHERE id = ?').get(taskId) as
      | LegacyOrchestrationTask
      | undefined;
    if (row) {
      // Validate and transform database row to domain model
      const validatedRow = TaskDatabaseRowSchema.parse(row);
      return toOrchestrationTaskFromDB(validatedRow);
    }
    return undefined;
  },

  // List tasks with optional filters
  listTasks: (options: ListTasksOptions = {}): OrchestrationTask[] => {
    const { parentId = null, status = null, phase = null, limit = 100 } = options;
    let query = 'SELECT * FROM orchestration_tasks WHERE 1=1';
    const params: (string | number)[] = [];

    if (parentId !== null) {
      query += ' AND parent_id = ?';
      params.push(parentId);
    } else if (options.topLevelOnly) {
      query += ' AND parent_id IS NULL';
    }

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }

    if (phase !== null) {
      query += ' AND phase = ?';
      params.push(phase);
    }

    query += ' ORDER BY phase ASC, created_at ASC LIMIT ?';
    params.push(limit);

    const rows = db.prepare(query).all(...params) as LegacyOrchestrationTask[];
    return rows.map((row) => {
      const validatedRow = TaskDatabaseRowSchema.parse(row);
      return toOrchestrationTaskFromDB(validatedRow);
    });
  },

  // Update task status
  updateTaskStatus: (
    taskId: string,
    status: string,
    options: UpdateTaskStatusOptions = {}
  ): boolean => {
    const { sessionId = null, result = null, error = null } = options;
    let query = 'UPDATE orchestration_tasks SET status = ?';
    const params: (string | null)[] = [status];

    if (status === 'in_progress') {
      query += ', started_at = CURRENT_TIMESTAMP, assigned_session_id = ?';
      params.push(sessionId);
    } else if (status === 'completed' || status === 'failed') {
      query += ', completed_at = CURRENT_TIMESTAMP';
      if (result) {
        query += ', result = ?';
        params.push(JSON.stringify(result));
      }
      if (error) {
        query += ', error = ?';
        params.push(error);
      }
    }

    query += ' WHERE id = ?';
    params.push(taskId);

    const stmt = db.prepare(query);
    const res = stmt.run(...params) as RunResult;
    return res.changes > 0;
  },

  // Get subtasks of a parent task
  getSubtasks: (_parentId: string): OrchestrationTask[] => {
    const parentId = _parentId;
    const rows = db
      .prepare(
        `
      SELECT * FROM orchestration_tasks
      WHERE parent_id = ?
      ORDER BY phase ASC, created_at ASC
    `
      )
      .all(parentId) as LegacyOrchestrationTask[];
    return rows.map((row) => {
      const validatedRow = TaskDatabaseRowSchema.parse(row);
      return toOrchestrationTaskFromDB(validatedRow);
    });
  },

  // Check if all dependencies are completed
  areDependenciesMet: (taskId: string): boolean => {
    const task = db
      .prepare('SELECT depends_on FROM orchestration_tasks WHERE id = ?')
      .get(taskId) as Pick<LegacyOrchestrationTask, 'depends_on'> | undefined;
    if (!task || !task.depends_on) return true;

    const deps = JSON.parse(task.depends_on) as string[];
    if (deps.length === 0) return true;

    const placeholders = deps.map(() => '?').join(',');
    const incompleteDeps = db
      .prepare(
        `
      SELECT COUNT(*) as count FROM orchestration_tasks
      WHERE id IN (${placeholders}) AND status != 'completed'
    `
      )
      .get(...deps) as CountRow;

    return incompleteDeps.count === 0;
  },

  // Get tasks ready to execute (pending with all deps met)
  getReadyTasks: (phase: number | null = null): OrchestrationTask[] => {
    let query = `
      SELECT * FROM orchestration_tasks
      WHERE status = 'pending'
    `;
    const params: number[] = [];

    if (phase !== null) {
      query += ' AND phase = ?';
      params.push(phase);
    }

    query += ' ORDER BY phase ASC, priority DESC, created_at ASC';

    const rows = db.prepare(query).all(...params) as LegacyOrchestrationTask[];

    // Filter to only tasks with met dependencies
    return rows
      .filter((row) => {
        const deps = row.depends_on ? JSON.parse(row.depends_on) : [];
        if (deps.length === 0) return true;

        const placeholders = deps.map(() => '?').join(',');
        const incompleteDeps = db
          .prepare(
            `
        SELECT COUNT(*) as count FROM orchestration_tasks
        WHERE id IN (${placeholders}) AND status != 'completed'
      `
          )
          .get(...deps) as CountRow;

        return incompleteDeps.count === 0;
      })
      .map((row) => {
        const validatedRow = TaskDatabaseRowSchema.parse(row);
        return toOrchestrationTaskFromDB(validatedRow);
      });
  },

  // Delete a task and its subtasks
  deleteTask: (_taskId: string): number => {
    const taskId = _taskId;
    const stmt = db.prepare('DELETE FROM orchestration_tasks WHERE id = ? OR parent_id = ?');
    const result = stmt.run(taskId, taskId) as RunResult;
    return result.changes;
  },

  // Get task statistics
  getStats: (): TaskStats => {
    const stats = db
      .prepare(
        `
      SELECT status, COUNT(*) as count
      FROM orchestration_tasks
      GROUP BY status
    `
      )
      .all() as Array<{ status: string; count: number }>;

    const phaseStats = db
      .prepare(
        `
      SELECT phase, status, COUNT(*) as count
      FROM orchestration_tasks
      GROUP BY phase, status
      ORDER BY phase
    `
      )
      .all() as Array<{ phase: number; status: string; count: number }>;

    return { byStatus: stats, byPhaseAndStatus: phaseStats };
  },
};

export { orchestrationTasksDb };
export type {
  LegacyOrchestrationTask,
  LegacyOrchestrationTaskWithParsedData,
  CreateTaskOptions,
  CreateTaskResult,
  ListTasksOptions,
  UpdateTaskStatusOptions,
  TaskStats,
};
