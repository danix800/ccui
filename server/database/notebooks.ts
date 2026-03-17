import { db } from '@server/database/connection';

interface Notebook {
  id: number;
  user_id: number;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface NotebookListItem {
  id: number;
  title: string;
  updated_at: string;
}

interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

const notebookDb = {
  getAll: (userId: number): NotebookListItem[] => {
    return db
      .prepare(
        'SELECT id, title, updated_at FROM notebooks WHERE user_id = ? ORDER BY updated_at DESC'
      )
      .all(userId) as NotebookListItem[];
  },

  getById: (id: number, userId: number): Notebook | undefined => {
    return db.prepare('SELECT * FROM notebooks WHERE id = ? AND user_id = ?').get(id, userId) as
      | Notebook
      | undefined;
  },

  create: (userId: number, title: string, content: string): Notebook => {
    const stmt = db.prepare('INSERT INTO notebooks (user_id, title, content) VALUES (?, ?, ?)');
    const result = stmt.run(userId, title, content) as RunResult;
    return db
      .prepare('SELECT * FROM notebooks WHERE id = ?')
      .get(result.lastInsertRowid) as Notebook;
  },

  update: (
    id: number,
    userId: number,
    fields: { title?: string; content?: string }
  ): Notebook | undefined => {
    const sets: string[] = [];
    const values: (string | number)[] = [];

    if (fields.title !== undefined) {
      sets.push('title = ?');
      values.push(fields.title);
    }
    if (fields.content !== undefined) {
      sets.push('content = ?');
      values.push(fields.content);
    }

    if (sets.length === 0) {
      return notebookDb.getById(id, userId);
    }

    sets.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id, userId);

    db.prepare(`UPDATE notebooks SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(
      ...values
    );

    return notebookDb.getById(id, userId);
  },

  delete: (id: number, userId: number): boolean => {
    const result = db
      .prepare('DELETE FROM notebooks WHERE id = ? AND user_id = ?')
      .run(id, userId) as RunResult;
    return result.changes > 0;
  },
};

export { notebookDb };
export type { Notebook, NotebookListItem };
