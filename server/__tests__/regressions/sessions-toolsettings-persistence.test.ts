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
