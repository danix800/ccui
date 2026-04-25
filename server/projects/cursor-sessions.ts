/**
 * CURSOR SESSIONS MODULE
 * ======================
 *
 * Handles Cursor editor session discovery and parsing
 */

import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { open } from 'sqlite';
import sqlite3 from 'sqlite3';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { UnknownRecord } from '@shared/models/core/common';
import type { Database } from 'sqlite';

// ======================= Interfaces ========================

interface CursorProviderSessionMeta {
  id: string;
  name: string;
  createdAt: string;
  lastActivity: string; // For compatibility with Claude sessions
  messageCount: number;
  projectPath: string;
}

interface CursorMetadataEntry {
  key: string;
  value: Buffer | string;
}

type CursorMetadata = {
  title?: string;
  sessionTitle?: string;
  createdAt?: string | number;
} & UnknownRecord;

interface MessageCountResult {
  count: number;
}

// ======================= Functions ========================

// Fetch Cursor sessions for a given project path
async function getCursorSessions(projectPath: string): Promise<CursorProviderSessionMeta[]> {
  try {
    // Calculate cwdID hash for the project path (Cursor uses MD5 hash)
    const cwdId = crypto.createHash('md5').update(projectPath).digest('hex');
    const cursorChatsPath = path.join(os.homedir(), '.cursor', 'chats', cwdId);

    // Check if the directory exists
    try {
      await fs.access(cursorChatsPath);
    } catch (_error) {
      // No sessions for this project
      return [];
    }

    // List all session directories
    const sessionDirs = await fs.readdir(cursorChatsPath);

    // Pre-sort by store.db mtime to only open SQLite for the top 5 sessions
    const sessionMtimes: { sessionId: string; mtimeMs: number }[] = [];
    for (const sessionId of sessionDirs) {
      const storeDbPath = path.join(cursorChatsPath, sessionId, 'store.db');
      try {
        const stat = await fs.stat(storeDbPath);
        sessionMtimes.push({ sessionId, mtimeMs: stat.mtimeMs });
      } catch {
        // No store.db — skip this session
      }
    }
    sessionMtimes.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const topSessionIds = sessionMtimes.slice(0, 5);

    const sessions: CursorProviderSessionMeta[] = [];

    for (const { sessionId, mtimeMs: dbStatMtimeMs } of topSessionIds) {
      const sessionPath = path.join(cursorChatsPath, sessionId);
      const storeDbPath = path.join(sessionPath, 'store.db');

      try {
        // Open SQLite database
        const db: Database = await open({
          filename: storeDbPath,
          driver: sqlite3.Database,
          mode: sqlite3.OPEN_READONLY,
        });

        // Get metadata from meta table
        const metaRows: CursorMetadataEntry[] = await db.all(`
          SELECT key, value FROM meta
        `);

        // Parse metadata
        const metadata: CursorMetadata = {};
        for (const row of metaRows) {
          if (row.value) {
            try {
              // Try to decode as hex-encoded JSON
              const hexMatch = row.value.toString().match(/^[0-9a-fA-F]+$/);
              if (hexMatch) {
                const jsonStr = Buffer.from(row.value.toString(), 'hex').toString('utf8');
                metadata[row.key] = JSON.parse(jsonStr);
              } else {
                metadata[row.key] = row.value.toString();
              }
            } catch (_e) {
              metadata[row.key] = row.value.toString();
            }
          }
        }

        // Get message count
        const messageCountResult: MessageCountResult | undefined = await db.get(`
          SELECT COUNT(*) as count FROM blobs
        `);

        await db.close();

        const messageCount = messageCountResult?.count ?? 0;

        // Extract session info
        const sessionName = metadata.title || metadata.sessionTitle || 'Untitled Session';

        // Determine timestamp - prefer createdAt from metadata, fall back to db file mtime
        let createdAt: string;
        if (metadata.createdAt) {
          createdAt = new Date(metadata.createdAt).toISOString();
        } else if (dbStatMtimeMs) {
          createdAt = new Date(dbStatMtimeMs).toISOString();
        } else {
          createdAt = new Date().toISOString();
        }

        sessions.push({
          id: sessionId,
          name: sessionName,
          createdAt: createdAt,
          lastActivity: createdAt, // For compatibility with Claude sessions
          messageCount: messageCount,
          projectPath: projectPath,
        });
      } catch (error) {
        log.warn(`Could not read Cursor session ${sessionId}:`, { err: (error as Error).message });
      }
    }

    // Sessions are already pre-sorted by mtime and limited to 5
    return sessions;
  } catch (error) {
    log.error('Error fetching Cursor sessions:', { err: error });
    return [];
  }
}

export { getCursorSessions };

export type { CursorProviderSessionMeta };
