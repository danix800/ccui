import {
  toUserCredentialFromDB,
  toUserCredentialViewModel,
} from '../../shared/models/core/settings.js';

import { db } from './connection.js';

import type {
  UserCredentialDatabaseRow,
  UserCredentialViewModel,
} from '../../shared/models/core/settings.js';

// Run result from better-sqlite3
interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

// Credential value row interface
interface CredentialValueRow {
  credential_value: string;
}

// Create credential response interface
interface CreateCredentialResult {
  id: number | bigint;
  credentialName: string;
  credentialType: string;
}

// User credentials database operations (for GitHub tokens, GitLab tokens, etc.)
const credentialsDb = {
  // Create a new credential
  createCredential: (
    userId: number,
    credentialName: string,
    credentialType: string,
    credentialValue: string,
    description: string | null = null
  ): CreateCredentialResult => {
    const stmt = db.prepare(
      'INSERT INTO user_credentials (user_id, credential_name, credential_type, credential_value, description) VALUES (?, ?, ?, ?, ?)'
    );
    const result = stmt.run(
      userId,
      credentialName,
      credentialType,
      credentialValue,
      description
    ) as RunResult;
    return { id: result.lastInsertRowid, credentialName, credentialType };
  },

  // Get all credentials for a user, optionally filtered by type
  getCredentials: (
    userId: number,
    credentialType: string | null = null
  ): UserCredentialViewModel[] => {
    let query =
      'SELECT id, user_id, credential_name, credential_type, description, created_at, is_active FROM user_credentials WHERE user_id = ?';
    const params: (number | string)[] = [userId];

    if (credentialType) {
      query += ' AND credential_type = ?';
      params.push(credentialType);
    }

    query += ' ORDER BY created_at DESC';

    const rows = db.prepare(query).all(...params) as UserCredentialDatabaseRow[];
    return rows.map((row) =>
      toUserCredentialViewModel(toUserCredentialFromDB({ ...row, credential_value: '' }))
    ); // Don't return value in listings
  },

  // Get active credential value for a user by type (returns most recent active)
  getActiveCredential: (userId: number, credentialType: string): string | null => {
    const row = db
      .prepare(
        'SELECT credential_value FROM user_credentials WHERE user_id = ? AND credential_type = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1'
      )
      .get(userId, credentialType) as CredentialValueRow | undefined;
    return row?.credential_value || null;
  },

  // Delete a credential
  deleteCredential: (userId: number, credentialId: number): boolean => {
    const stmt = db.prepare('DELETE FROM user_credentials WHERE id = ? AND user_id = ?');
    const result = stmt.run(credentialId, userId) as RunResult;
    return result.changes > 0;
  },

  // Toggle credential active status
  toggleCredential: (userId: number, credentialId: number, isActive: boolean): boolean => {
    const stmt = db.prepare(
      'UPDATE user_credentials SET is_active = ? WHERE id = ? AND user_id = ?'
    );
    const result = stmt.run(isActive ? 1 : 0, credentialId, userId) as RunResult;
    return result.changes > 0;
  },
};

// Backward compatibility - keep old names pointing to new system
const githubTokensDb = {
  createGithubToken: (
    userId: number,
    tokenName: string,
    githubToken: string,
    description: string | null = null
  ): CreateCredentialResult => {
    return credentialsDb.createCredential(
      userId,
      tokenName,
      'github_token',
      githubToken,
      description
    );
  },

  getGithubTokens: (userId: number): UserCredentialViewModel[] => {
    return credentialsDb.getCredentials(userId, 'github_token');
  },

  getActiveGithubToken: (userId: number): string | null => {
    return credentialsDb.getActiveCredential(userId, 'github_token');
  },

  deleteGithubToken: (userId: number, tokenId: number): boolean => {
    return credentialsDb.deleteCredential(userId, tokenId);
  },

  toggleGithubToken: (userId: number, tokenId: number, isActive: boolean): boolean => {
    return credentialsDb.toggleCredential(userId, tokenId, isActive);
  },
};

export { credentialsDb, githubTokensDb };
export type { CreateCredentialResult };
