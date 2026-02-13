import crypto from 'crypto';

import { toAPIKeyFromDB } from '../../shared/models/core/settings.js';

import { db } from './connection.js';

import type { APIKeyDatabaseRow, APIKey } from '../../shared/models/core/settings.js';

// Run result from better-sqlite3
interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

// API key validation result interface
interface ApiKeyValidationResult {
  id: number;
  username: string;
  api_key_id: number;
}

// Create API key result interface
interface CreateApiKeyResult {
  id: number | bigint;
  keyName: string;
  apiKey: string;
}

// API Keys database operations
const apiKeysDb = {
  // Generate a new API key
  generateApiKey: (): string => {
    return 'ck_' + crypto.randomBytes(32).toString('hex');
  },

  // Create a new API key
  createApiKey: (userId: number, keyName: string): CreateApiKeyResult => {
    const apiKey = apiKeysDb.generateApiKey();
    const stmt = db.prepare('INSERT INTO api_keys (user_id, key_name, api_key) VALUES (?, ?, ?)');
    const result = stmt.run(userId, keyName, apiKey) as RunResult;
    return { id: result.lastInsertRowid, keyName, apiKey };
  },

  // Get all API keys for a user
  getApiKeys: (userId: number): APIKey[] => {
    const rows = db
      .prepare(
        'SELECT id, user_id, key_name, api_key, created_at, last_used, is_active FROM api_keys WHERE user_id = ? ORDER BY created_at DESC'
      )
      .all(userId) as APIKeyDatabaseRow[];
    return rows.map(toAPIKeyFromDB);
  },

  // Validate API key and get user
  validateApiKey: (apiKey: string): ApiKeyValidationResult | undefined => {
    const row = db
      .prepare(
        `
      SELECT u.id, u.username, ak.id as api_key_id
      FROM api_keys ak
      JOIN users u ON ak.user_id = u.id
      WHERE ak.api_key = ? AND ak.is_active = 1 AND u.is_active = 1
    `
      )
      .get(apiKey) as ApiKeyValidationResult | undefined;

    if (row) {
      // Update last_used timestamp
      db.prepare('UPDATE api_keys SET last_used = CURRENT_TIMESTAMP WHERE id = ?').run(
        row.api_key_id
      );
    }

    return row;
  },

  // Delete an API key
  deleteApiKey: (userId: number, apiKeyId: number): boolean => {
    const stmt = db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?');
    const result = stmt.run(apiKeyId, userId) as RunResult;
    return result.changes > 0;
  },

  // Toggle API key active status
  toggleApiKey: (userId: number, apiKeyId: number, isActive: boolean): boolean => {
    const stmt = db.prepare('UPDATE api_keys SET is_active = ? WHERE id = ? AND user_id = ?');
    const result = stmt.run(isActive ? 1 : 0, apiKeyId, userId) as RunResult;
    return result.changes > 0;
  },
};

export { apiKeysDb };
export type { ApiKeyValidationResult, CreateApiKeyResult };
