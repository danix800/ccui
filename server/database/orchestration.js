import { db } from './connection.js';

// Orchestration tasks database operations
const orchestrationTasksDb = {
  // Create a new task
  createTask: (id, title, options = {}) => {
    try {
      const {
        parentId = null,
        description = null,
        priority = 'normal',
        phase = 1,
        dependsOn = null,
        assignedProjectPath = null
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
    } catch (err) {
      throw err;
    }
  },

  // Get a task by ID
  getTask: (taskId) => {
    try {
      const row = db.prepare('SELECT * FROM orchestration_tasks WHERE id = ?').get(taskId);
      if (row) {
        row.depends_on = row.depends_on ? JSON.parse(row.depends_on) : [];
        row.result = row.result ? JSON.parse(row.result) : null;
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // List tasks with optional filters
  listTasks: (options = {}) => {
    try {
      const { parentId = null, status = null, phase = null, limit = 100 } = options;
      let query = 'SELECT * FROM orchestration_tasks WHERE 1=1';
      const params = [];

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

      const rows = db.prepare(query).all(...params);
      return rows.map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Update task status
  updateTaskStatus: (taskId, status, options = {}) => {
    try {
      const { sessionId = null, result = null, error = null } = options;
      let query = 'UPDATE orchestration_tasks SET status = ?';
      const params = [status];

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
      const res = stmt.run(...params);
      return res.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get subtasks of a parent task
  getSubtasks: (parentId) => {
    try {
      const rows = db.prepare(`
        SELECT * FROM orchestration_tasks
        WHERE parent_id = ?
        ORDER BY phase ASC, created_at ASC
      `).all(parentId);
      return rows.map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Check if all dependencies are completed
  areDependenciesMet: (taskId) => {
    try {
      const task = db.prepare('SELECT depends_on FROM orchestration_tasks WHERE id = ?').get(taskId);
      if (!task || !task.depends_on) return true;

      const deps = JSON.parse(task.depends_on);
      if (deps.length === 0) return true;

      const placeholders = deps.map(() => '?').join(',');
      const incompleteDeps = db.prepare(`
        SELECT COUNT(*) as count FROM orchestration_tasks
        WHERE id IN (${placeholders}) AND status != 'completed'
      `).get(...deps);

      return incompleteDeps.count === 0;
    } catch (err) {
      throw err;
    }
  },

  // Get tasks ready to execute (pending with all deps met)
  getReadyTasks: (phase = null) => {
    try {
      let query = `
        SELECT * FROM orchestration_tasks
        WHERE status = 'pending'
      `;
      const params = [];

      if (phase !== null) {
        query += ' AND phase = ?';
        params.push(phase);
      }

      query += ' ORDER BY phase ASC, priority DESC, created_at ASC';

      const rows = db.prepare(query).all(...params);

      // Filter to only tasks with met dependencies
      return rows.filter(row => {
        const deps = row.depends_on ? JSON.parse(row.depends_on) : [];
        if (deps.length === 0) return true;

        const placeholders = deps.map(() => '?').join(',');
        const incompleteDeps = db.prepare(`
          SELECT COUNT(*) as count FROM orchestration_tasks
          WHERE id IN (${placeholders}) AND status != 'completed'
        `).get(...deps);

        return incompleteDeps.count === 0;
      }).map(row => ({
        ...row,
        depends_on: row.depends_on ? JSON.parse(row.depends_on) : [],
        result: row.result ? JSON.parse(row.result) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Delete a task and its subtasks
  deleteTask: (taskId) => {
    try {
      const stmt = db.prepare('DELETE FROM orchestration_tasks WHERE id = ? OR parent_id = ?');
      const result = stmt.run(taskId, taskId);
      return result.changes;
    } catch (err) {
      throw err;
    }
  },

  // Get task statistics
  getStats: () => {
    try {
      const stats = db.prepare(`
        SELECT status, COUNT(*) as count
        FROM orchestration_tasks
        GROUP BY status
      `).all();

      const phaseStats = db.prepare(`
        SELECT phase, status, COUNT(*) as count
        FROM orchestration_tasks
        GROUP BY phase, status
        ORDER BY phase
      `).all();

      return { byStatus: stats, byPhaseAndStatus: phaseStats };
    } catch (err) {
      throw err;
    }
  }
};

export { orchestrationTasksDb };