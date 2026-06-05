import { db } from '@server/database/connection';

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

// Ntfy notification config interface
interface NtfyConfig {
  ntfy_server_url?: string | null;
  ntfy_topic?: string | null;
  ntfy_auth_token?: string | null;
  ntfy_events?: string | null;
  ntfy_enabled?: number | null;
}

// DingTalk notification config interface
interface DingTalkConfig {
  dingtalk_webhook_url?: string | null;
  dingtalk_secret?: string | null;
  dingtalk_events?: string | null;
  dingtalk_enabled?: number | null;
  dingtalk_app_key?: string | null;
  dingtalk_app_secret?: string | null;
  dingtalk_stream_enabled?: number | null;
  dingtalk_card_template_id?: string | null;
  dingtalk_conversation_id?: string | null;
  dingtalk_stream_events?: string | null;
}

// User onboarding status interface
interface OnboardingStatus {
  has_completed_onboarding?: number;
}

// Provider settings interface (matches ProviderSettings from shared/models/core/settings)
interface ProviderSettingsData {
  claude?: {
    allowedTools?: string[];
    disallowedTools?: string[];
    skipPermissions?: boolean;
    lastUpdated?: string;
  };
  cursor?: {
    allowedCommands?: string[];
    disallowedCommands?: string[];
    skipPermissions?: boolean;
    lastUpdated?: string;
  };
  codex?: {
    permissionMode?: string;
    lastUpdated?: string;
  };
}

// User database operations
const userDb = {
  // Check if any users exist
  hasUsers: (): boolean => {
    const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as CountRow;
    return row.count > 0;
  },

  // Create a new user
  createUser: (
    username: string,
    passwordHash: string
  ): { id: number | bigint; username: string } => {
    const stmt = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
    const result = stmt.run(username, passwordHash) as RunResult;
    return { id: result.lastInsertRowid, username };
  },

  // Get user by username
  getUserByUsername: (username: string): User | undefined => {
    const row = db
      .prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
      .get(username) as User | undefined;
    return row;
  },

  // Update last login time
  updateLastLogin: (userId: number): void => {
    db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
  },

  // Get user by ID
  getUserById: (userId: number): Omit<User, 'password_hash'> | undefined => {
    const row = db
      .prepare(
        'SELECT id, username, created_at, last_login FROM users WHERE id = ? AND is_active = 1'
      )
      .get(userId) as Omit<User, 'password_hash'> | undefined;
    return row;
  },

  getFirstUser: (): Omit<User, 'password_hash'> | undefined => {
    const row = db
      .prepare('SELECT id, username, created_at, last_login FROM users WHERE is_active = 1 LIMIT 1')
      .get() as Omit<User, 'password_hash'> | undefined;
    return row;
  },

  updateGitConfig: (userId: number, gitName: string, gitEmail: string): void => {
    const stmt = db.prepare('UPDATE users SET git_name = ?, git_email = ? WHERE id = ?');
    stmt.run(gitName, gitEmail, userId);
  },

  getGitConfig: (userId: number): GitConfig | undefined => {
    const row = db.prepare('SELECT git_name, git_email FROM users WHERE id = ?').get(userId) as
      | GitConfig
      | undefined;
    return row;
  },

  completeOnboarding: (userId: number): void => {
    const stmt = db.prepare('UPDATE users SET has_completed_onboarding = 1 WHERE id = ?');
    stmt.run(userId);
  },

  hasCompletedOnboarding: (userId: number): boolean => {
    const row = db
      .prepare('SELECT has_completed_onboarding FROM users WHERE id = ?')
      .get(userId) as OnboardingStatus | undefined;
    return row?.has_completed_onboarding === 1;
  },

  getNtfyConfig: (userId: number): NtfyConfig | undefined => {
    const row = db
      .prepare(
        'SELECT ntfy_server_url, ntfy_topic, ntfy_auth_token, ntfy_events, ntfy_enabled FROM users WHERE id = ?'
      )
      .get(userId) as NtfyConfig | undefined;
    return row;
  },

  updateNtfyConfig: (
    userId: number,
    serverUrl: string | null,
    topic: string | null,
    authToken: string | null,
    events: string | null
  ): void => {
    const stmt = db.prepare(
      'UPDATE users SET ntfy_server_url = ?, ntfy_topic = ?, ntfy_auth_token = ?, ntfy_events = ? WHERE id = ?'
    );
    stmt.run(serverUrl, topic, authToken, events, userId);
  },

  getFirstNtfyConfig: (): (NtfyConfig & { id: number }) | undefined => {
    const row = db
      .prepare(
        'SELECT id, ntfy_server_url, ntfy_topic, ntfy_auth_token, ntfy_events, ntfy_enabled FROM users WHERE is_active = 1 LIMIT 1'
      )
      .get() as (NtfyConfig & { id: number }) | undefined;
    return row;
  },

  updateNtfyEnabled: (userId: number, enabled: boolean): void => {
    db.prepare('UPDATE users SET ntfy_enabled = ? WHERE id = ?').run(enabled ? 1 : 0, userId);
  },

  getDingTalkConfig: (userId: number): DingTalkConfig | undefined => {
    const row = db
      .prepare(
        'SELECT dingtalk_webhook_url, dingtalk_secret, dingtalk_events, dingtalk_enabled, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_stream_events FROM users WHERE id = ?'
      )
      .get(userId) as DingTalkConfig | undefined;
    return row;
  },

  updateDingTalkConfig: (
    userId: number,
    webhookUrl: string | null,
    secret: string | null,
    events: string | null
  ): void => {
    const stmt = db.prepare(
      'UPDATE users SET dingtalk_webhook_url = ?, dingtalk_secret = ?, dingtalk_events = ? WHERE id = ?'
    );
    stmt.run(webhookUrl, secret, events, userId);
  },

  getFirstDingTalkConfig: (): (DingTalkConfig & { id: number }) | undefined => {
    const row = db
      .prepare(
        'SELECT id, dingtalk_webhook_url, dingtalk_secret, dingtalk_events, dingtalk_enabled, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_stream_events FROM users WHERE is_active = 1 LIMIT 1'
      )
      .get() as (DingTalkConfig & { id: number }) | undefined;
    return row;
  },

  updateDingTalkEnabled: (userId: number, enabled: boolean): void => {
    db.prepare('UPDATE users SET dingtalk_enabled = ? WHERE id = ?').run(enabled ? 1 : 0, userId);
  },

  getDingTalkStreamConfig: (userId: number): DingTalkConfig | undefined => {
    const row = db
      .prepare(
        'SELECT dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_conversation_id, dingtalk_stream_events FROM users WHERE id = ?'
      )
      .get(userId) as DingTalkConfig | undefined;
    return row;
  },

  updateDingTalkStreamConfig: (
    userId: number,
    appKey: string | null,
    appSecret: string | null,
    cardTemplateId?: string | null,
    eventsJson?: string | null
  ): void => {
    if (eventsJson === undefined) {
      // Preserve existing events JSON
      const stmt = db.prepare(
        'UPDATE users SET dingtalk_app_key = ?, dingtalk_app_secret = ?, dingtalk_card_template_id = ? WHERE id = ?'
      );
      stmt.run(appKey, appSecret, cardTemplateId ?? null, userId);
    } else {
      const stmt = db.prepare(
        'UPDATE users SET dingtalk_app_key = ?, dingtalk_app_secret = ?, dingtalk_card_template_id = ?, dingtalk_stream_events = ? WHERE id = ?'
      );
      stmt.run(appKey, appSecret, cardTemplateId ?? null, eventsJson, userId);
    }
  },

  updateDingTalkStreamEnabled: (userId: number, enabled: boolean): void => {
    db.prepare('UPDATE users SET dingtalk_stream_enabled = ? WHERE id = ?').run(
      enabled ? 1 : 0,
      userId
    );
  },

  getFirstDingTalkStreamConfig: (): (DingTalkConfig & { id: number }) | undefined => {
    const row = db
      .prepare(
        'SELECT id, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_conversation_id, dingtalk_stream_events FROM users WHERE is_active = 1 LIMIT 1'
      )
      .get() as (DingTalkConfig & { id: number }) | undefined;
    return row;
  },

  updateDingTalkConversationId: (userId: number, conversationId: string): void => {
    db.prepare('UPDATE users SET dingtalk_conversation_id = ? WHERE id = ?').run(
      conversationId,
      userId
    );
  },

  getProviderSettings: (userId: number): ProviderSettingsData | null => {
    const row = db.prepare('SELECT provider_settings FROM users WHERE id = ?').get(userId) as
      | { provider_settings: string | null }
      | undefined;
    if (row && row.provider_settings) {
      return JSON.parse(row.provider_settings);
    }
    return null;
  },

  saveProviderSettings: (userId: number, settings: ProviderSettingsData): void => {
    db.prepare('UPDATE users SET provider_settings = ? WHERE id = ?').run(
      JSON.stringify(settings),
      userId
    );
  },

  updateInboxLastVisited: (userId: number, ms: number): boolean => {
    const stmt = db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = ?`);
    const res = stmt.run(ms, userId) as RunResult;
    return res.changes > 0;
  },

  // S6 §5 — list all active users for WS fan-out (id-only is enough but we
  // also surface username for logging).
  listAllUsers: (): Array<{ id: number; username: string }> => {
    return db
      .prepare(`SELECT id, username FROM users WHERE is_active = 1 OR is_active IS NULL`)
      .all() as Array<{ id: number; username: string }>;
  },
};

export { userDb };
export type { User, GitConfig, NtfyConfig, DingTalkConfig, ProviderSettingsData };
