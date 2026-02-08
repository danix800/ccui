import { db } from './connection.js';

// User record interface
interface User {
  id: number;
  username: string;
  password_hash?: string;
  created_at?: string;
  last_login?: string;
  git_name?: string;
  git_email?: string;
  has_completed_onboarding?: number;
  is_active?: number;
}

// Database row with count
interface CountRow {
  count: number;
}

// Run result from better-sqlite3
interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

// User git config interface
interface GitConfig {
  git_name?: string;
  git_email?: string;
}

// User onboarding status interface
interface OnboardingStatus {
  has_completed_onboarding?: number;
}

// User database operations
const userDb = {
  // Check if any users exist
  hasUsers: (): boolean => {
    try {
      const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as CountRow;
      return row.count > 0;
    } catch (err) {
      throw err;
    }
  },

  // Create a new user
  createUser: (username: string, passwordHash: string): { id: number | bigint; username: string } => {
    try {
      const stmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
      const result = stmt.run(username, passwordHash) as RunResult;
      return { id: result.lastInsertRowid, username };
    } catch (err) {
      throw err;
    }
  },

  // Get user by username
  getUserByUsername: (username: string): User | undefined => {
    try {
      const row = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username) as User | undefined;
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Update last login time
  updateLastLogin: (userId: number): void => {
    try {
      db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
    } catch (err) {
      throw err;
    }
  },

  // Get user by ID
  getUserById: (userId: number): Omit<User, 'password_hash'> | undefined => {
    try {
      const row = db.prepare('SELECT id, username, created_at, last_login FROM users WHERE id = ? AND is_active = 1').get(userId) as Omit<User, 'password_hash'> | undefined;
      return row;
    } catch (err) {
      throw err;
    }
  },

  getFirstUser: (): Omit<User, 'password_hash'> | undefined => {
    try {
      const row = db.prepare('SELECT id, username, created_at, last_login FROM users WHERE is_active = 1 LIMIT 1').get() as Omit<User, 'password_hash'> | undefined;
      return row;
    } catch (err) {
      throw err;
    }
  },

  updateGitConfig: (userId: number, gitName: string, gitEmail: string): void => {
    try {
      const stmt = db.prepare('UPDATE users SET git_name = ?, git_email = ? WHERE id = ?');
      stmt.run(gitName, gitEmail, userId);
    } catch (err) {
      throw err;
    }
  },

  getGitConfig: (userId: number): GitConfig | undefined => {
    try {
      const row = db.prepare('SELECT git_name, git_email FROM users WHERE id = ?').get(userId) as GitConfig | undefined;
      return row;
    } catch (err) {
      throw err;
    }
  },

  completeOnboarding: (userId: number): void => {
    try {
      const stmt = db.prepare('UPDATE users SET has_completed_onboarding = 1 WHERE id = ?');
      stmt.run(userId);
    } catch (err) {
      throw err;
    }
  },

  hasCompletedOnboarding: (userId: number): boolean => {
    try {
      const row = db.prepare('SELECT has_completed_onboarding FROM users WHERE id = ?').get(userId) as OnboardingStatus | undefined;
      return row?.has_completed_onboarding === 1;
    } catch (err) {
      throw err;
    }
  }
};

export { userDb };
export type { User, GitConfig };