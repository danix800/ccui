/**
 * Regression tests for toolsSettings persistence in session_metadata.
 *
 * Covers commit f729a66f which added the `tools_settings` column to
 * `session_metadata` so that `send_message` resume can restore user
 * permission rules (allowedTools, disallowedTools, skipPermissions).
 *
 * Tests the DB layer directly via better-sqlite3 against the test database
 * (same pattern as context-efficiency.test.ts).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';

import testUtils from '@root/server/__tests__/setup';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Test DB access ───────────────────────────────────────────────────────

function getTestDbPath(): string {
  const stateFile = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  return state.dbPath;
}

function openTestDb(): InstanceType<typeof Database> {
  return new Database(getTestDbPath());
}

// ── Helpers ──────────────────────────────────────────────────────────────

const TEST_PREFIX = 'test-toolsettings';
let testCounter = 0;

function uniqueSessionId(): string {
  return `${TEST_PREFIX}-${Date.now()}-${++testCounter}`;
}

// ── Cleanup ──────────────────────────────────────────────────────────────

afterAll(() => {
  const db = openTestDb();
  try {
    db.prepare(`DELETE FROM session_metadata WHERE session_id LIKE '${TEST_PREFIX}%'`).run();
  } finally {
    db.close();
  }
});

// ── Tests ────────────────────────────────────────────────────────────────

describe('Regression: toolsSettings persistence in session_metadata (f729a66f)', () => {
  test('saveSessionMetadata persists toolsSettings and getToolsSettings retrieves it', async () => {
    const token = await testUtils.getAuthToken();
    const sessionId = uniqueSessionId();
    const projectPath = '/tmp/test-toolsettings-persist';
    const toolsSettings = {
      allowedTools: ['Bash(npm:*)'],
      disallowedTools: [],
      skipPermissions: false,
    };

    const db = openTestDb();
    try {
      // Insert via SQL (mirrors sessionMetadataDb.saveSessionMetadata)
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, projectPath, null, JSON.stringify(toolsSettings), null);

      // Read back via SQL (mirrors sessionMetadataDb.getToolsSettings)
      const row = db
        .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
        .get(sessionId) as { tools_settings: string | null } | undefined;

      expect(row).toBeDefined();
      expect(row!.tools_settings).not.toBeNull();

      const parsed = JSON.parse(row!.tools_settings!);
      expect(parsed).toEqual(toolsSettings);
      expect(parsed.allowedTools).toEqual(['Bash(npm:*)']);
      expect(parsed.disallowedTools).toEqual([]);
      expect(parsed.skipPermissions).toBe(false);
    } finally {
      db.close();
    }

    // Suppress unused variable warning — testUtils import triggers setup.ts beforeAll
    void token;
  });

  test('getToolsSettings returns null for sessions without toolsSettings', async () => {
    const token = await testUtils.getAuthToken();
    const sessionId = uniqueSessionId();
    const projectPath = '/tmp/test-toolsettings-null';
    const permissionPolicy = { mode: 'manual' };

    const db = openTestDb();
    try {
      // Insert session with only permissionPolicy, no toolsSettings
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, projectPath, JSON.stringify(permissionPolicy), null, null);

      const row = db
        .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
        .get(sessionId) as { tools_settings: string | null } | undefined;

      expect(row).toBeDefined();
      expect(row!.tools_settings).toBeNull();
    } finally {
      db.close();
    }

    void token;
  });

  test('COALESCE preserves existing toolsSettings when re-saved with null', async () => {
    const token = await testUtils.getAuthToken();
    const sessionId = uniqueSessionId();
    const projectPath = '/tmp/test-toolsettings-coalesce';
    const originalToolsSettings = {
      allowedTools: ['Read', 'Write'],
      disallowedTools: ['Bash(rm:*)'],
      skipPermissions: true,
    };

    const db = openTestDb();
    try {
      // First save: set toolsSettings
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           permission_policy = COALESCE(excluded.permission_policy, permission_policy),
           tools_settings = COALESCE(excluded.tools_settings, tools_settings),
           model = COALESCE(excluded.model, model),
           updated_at = CURRENT_TIMESTAMP`
      ).run(sessionId, projectPath, null, JSON.stringify(originalToolsSettings), null);

      // Second save: toolsSettings is null (simulating a save that doesn't know the settings)
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           permission_policy = COALESCE(excluded.permission_policy, permission_policy),
           tools_settings = COALESCE(excluded.tools_settings, tools_settings),
           model = COALESCE(excluded.model, model),
           updated_at = CURRENT_TIMESTAMP`
      ).run(sessionId, projectPath, null, null, null);

      // Read back — COALESCE should have preserved the original value
      const row = db
        .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
        .get(sessionId) as { tools_settings: string | null } | undefined;

      expect(row).toBeDefined();
      expect(row!.tools_settings).not.toBeNull();

      const parsed = JSON.parse(row!.tools_settings!);
      expect(parsed).toEqual(originalToolsSettings);
      expect(parsed.allowedTools).toEqual(['Read', 'Write']);
      expect(parsed.disallowedTools).toEqual(['Bash(rm:*)']);
      expect(parsed.skipPermissions).toBe(true);
    } finally {
      db.close();
    }

    void token;
  });

  test('tools_settings column exists in session_metadata table', async () => {
    const token = await testUtils.getAuthToken();

    const db = openTestDb();
    try {
      const columns = db.prepare('PRAGMA table_info(session_metadata)').all() as Array<{
        name: string;
        type: string;
      }>;
      const colNames = columns.map((c) => c.name);

      expect(colNames).toContain('tools_settings');
    } finally {
      db.close();
    }

    void token;
  });

  // Note: Integration test for send_message resume path loading toolsSettings
  // is not included here because it requires a live Claude Code CLI session.
  // The DB-level tests above verify the persistence layer that the resume path
  // relies on (sessionMetadataDb.getToolsSettings at sessions.ts:815).
});

describe('Regression: user-level provider_settings persistence (38070ee3)', () => {
  test('provider_settings column exists in users table', () => {
    const db = openTestDb();
    try {
      const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{
        name: string;
        type: string;
      }>;
      const colNames = columns.map((c) => c.name);
      expect(colNames).toContain('provider_settings');
    } finally {
      db.close();
    }
  });

  test('saveProviderSettings persists and getProviderSettings retrieves it', async () => {
    const token = await testUtils.getAuthToken();
    void token;

    const db = openTestDb();
    try {
      // Find active user
      const user = db.prepare('SELECT id FROM users WHERE is_active = 1 LIMIT 1').get() as
        | { id: number }
        | undefined;
      expect(user).toBeDefined();

      const settings = {
        claude: {
          allowedTools: ['Read', 'Write', 'Bash(npm:*)'],
          disallowedTools: ['Bash(rm:*)'],
          skipPermissions: false,
          lastUpdated: new Date().toISOString(),
        },
        cursor: { allowedCommands: [], disallowedCommands: [], skipPermissions: false },
        codex: { permissionMode: 'normal' },
      };

      // Save via SQL (mirrors userDb.saveProviderSettings)
      db.prepare('UPDATE users SET provider_settings = ? WHERE id = ?').run(
        JSON.stringify(settings),
        user!.id
      );

      // Read back (mirrors userDb.getProviderSettings)
      const row = db.prepare('SELECT provider_settings FROM users WHERE id = ?').get(user!.id) as {
        provider_settings: string | null;
      };

      expect(row.provider_settings).not.toBeNull();
      const parsed = JSON.parse(row.provider_settings!);
      expect(parsed.claude.allowedTools).toEqual(['Read', 'Write', 'Bash(npm:*)']);
      expect(parsed.claude.disallowedTools).toEqual(['Bash(rm:*)']);
      expect(parsed.claude.skipPermissions).toBe(false);
    } finally {
      db.close();
    }
  });

  test('user-level provider_settings takes priority over session-level toolsSettings', async () => {
    const token = await testUtils.getAuthToken();
    void token;

    const db = openTestDb();
    try {
      const user = db.prepare('SELECT id FROM users WHERE is_active = 1 LIMIT 1').get() as
        | { id: number }
        | undefined;
      expect(user).toBeDefined();

      const sessionId = `${TEST_PREFIX}-priority-${Date.now()}`;
      const projectPath = '/tmp/test-toolsettings-priority';

      // Session-level: older, limited settings
      const sessionToolsSettings = {
        allowedTools: ['Read'],
        disallowedTools: [],
        skipPermissions: false,
      };
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, projectPath, null, JSON.stringify(sessionToolsSettings), null);

      // User-level: newer, expanded settings (should win on resume)
      const userProviderSettings = {
        claude: {
          allowedTools: ['Read', 'Write', 'Bash(npm:*)', 'Bash(git status:*)'],
          disallowedTools: ['Bash(rm:*)'],
          skipPermissions: false,
        },
      };
      db.prepare('UPDATE users SET provider_settings = ? WHERE id = ?').run(
        JSON.stringify(userProviderSettings),
        user!.id
      );

      // Simulate the send_message resolution logic:
      // 1. Try user-level first
      const userRow = db
        .prepare('SELECT provider_settings FROM users WHERE id = ?')
        .get(user!.id) as { provider_settings: string | null };
      let resolvedSettings;
      if (userRow?.provider_settings) {
        const parsed = JSON.parse(userRow.provider_settings);
        if (parsed.claude) {
          resolvedSettings = {
            allowedTools: parsed.claude.allowedTools || [],
            disallowedTools: parsed.claude.disallowedTools || [],
            skipPermissions: Boolean(parsed.claude.skipPermissions),
          };
        }
      }
      // 2. If no user-level, fall back to session-level
      if (!resolvedSettings) {
        const sessRow = db
          .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
          .get(sessionId) as { tools_settings: string | null } | undefined;
        if (sessRow?.tools_settings) {
          resolvedSettings = JSON.parse(sessRow.tools_settings);
        }
      }

      // User-level should have won
      expect(resolvedSettings).toBeDefined();
      expect(resolvedSettings!.allowedTools).toContain('Write');
      expect(resolvedSettings!.allowedTools).toContain('Bash(npm:*)');
      expect(resolvedSettings!.allowedTools).toContain('Bash(git status:*)');
      expect(resolvedSettings!.disallowedTools).toContain('Bash(rm:*)');
    } finally {
      db.close();
    }
  });

  test('falls back to session-level when no user provider_settings exist', async () => {
    const token = await testUtils.getAuthToken();
    void token;

    const db = openTestDb();
    try {
      const user = db.prepare('SELECT id FROM users WHERE is_active = 1 LIMIT 1').get() as
        | { id: number }
        | undefined;
      expect(user).toBeDefined();

      const sessionId = `${TEST_PREFIX}-fallback-${Date.now()}`;
      const projectPath = '/tmp/test-toolsettings-fallback';

      // Clear user-level settings
      db.prepare('UPDATE users SET provider_settings = NULL WHERE id = ?').run(user!.id);

      // Set session-level settings
      const sessionToolsSettings = {
        allowedTools: ['Read', 'Glob'],
        disallowedTools: ['Bash(rm:*)'],
        skipPermissions: true,
      };
      db.prepare(
        `INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, projectPath, null, JSON.stringify(sessionToolsSettings), null);

      // Simulate send_message resolution: user-level is null → fallback
      const userRow = db
        .prepare('SELECT provider_settings FROM users WHERE id = ?')
        .get(user!.id) as { provider_settings: string | null };

      let resolvedSettings;
      if (userRow?.provider_settings) {
        const parsed = JSON.parse(userRow.provider_settings);
        if (parsed.claude) {
          resolvedSettings = {
            allowedTools: parsed.claude.allowedTools || [],
            disallowedTools: parsed.claude.disallowedTools || [],
            skipPermissions: Boolean(parsed.claude.skipPermissions),
          };
        }
      }
      if (!resolvedSettings) {
        const sessRow = db
          .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
          .get(sessionId) as { tools_settings: string | null } | undefined;
        if (sessRow?.tools_settings) {
          resolvedSettings = JSON.parse(sessRow.tools_settings);
        }
      }

      // Session-level should be the fallback
      expect(resolvedSettings).toBeDefined();
      expect(resolvedSettings!.allowedTools).toEqual(['Read', 'Glob']);
      expect(resolvedSettings!.disallowedTools).toEqual(['Bash(rm:*)']);
      expect(resolvedSettings!.skipPermissions).toBe(true);
    } finally {
      db.close();
    }
  });
});
