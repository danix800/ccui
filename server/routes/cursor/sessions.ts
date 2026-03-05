import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { open } from 'sqlite';
import sqlite3 from 'sqlite3';

import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { Request, Response } from 'express';
import type { Database } from 'sqlite';

const isUnknownRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null;

interface CursorSession {
  id: string;
  name: string;
  createdAt: string | null;
  mode: string | null;
  projectPath: string;
  lastMessage: string | null;
  messageCount: number;
  agentId?: string;
  latestRootBlobId?: string;
}

interface CursorBlob {
  rowid: number;
  id: string;
  data: Buffer;
  parsed?: unknown;
  sequence_num?: number;
  original_rowid?: number;
}

interface CursorMessage {
  id: string;
  sequence: number;
  rowid: number;
  content: unknown;
}

interface CursorSessionDetail {
  id: string;
  projectPath: string;
  messages: CursorMessage[];
  metadata: UnknownRecord;
  cwdId: string;
}

/**
 * GET /api/cursor/sessions - Get Cursor sessions from SQLite database
 */
export async function getSessions(req: Request, res: Response): Promise<void> {
  try {
    const { projectPath }: { projectPath?: string } = req.query;

    // Calculate cwdID hash for the project path (Cursor uses MD5 hash)
    const cwdId = crypto
      .createHash('md5')
      .update((projectPath as string) || process.cwd())
      .digest('hex');
    const cursorChatsPath = path.join(os.homedir(), '.cursor', 'chats', cwdId);

    // Check if the directory exists
    try {
      await fs.access(cursorChatsPath);
    } catch (_error) {
      // No sessions for this project
      res.json({
        success: true,
        sessions: [],
        cwdId: cwdId,
        path: cursorChatsPath,
      });
      return;
    }

    // List all session directories
    const sessionDirs = await fs.readdir(cursorChatsPath);
    const sessions: CursorSession[] = [];

    for (const sessionId of sessionDirs) {
      const sessionPath = path.join(cursorChatsPath, sessionId);
      const storeDbPath = path.join(sessionPath, 'store.db');
      let dbStatMtimeMs: number | null = null;

      try {
        // Check if store.db exists
        await fs.access(storeDbPath);

        // Capture store.db mtime as a reliable fallback timestamp (last activity)
        try {
          const stat = await fs.stat(storeDbPath);
          dbStatMtimeMs = stat.mtimeMs;
        } catch (_) {
          // intentionally empty - fallback to null if stat fails
        }

        // Open SQLite database
        const db = (await open({
          filename: storeDbPath,
          driver: sqlite3.Database,
          mode: sqlite3.OPEN_READONLY,
        })) as Database;

        // Get metadata from meta table
        const metaRows = await db.all(`
          SELECT key, value FROM meta
        `);

        const sessionData: CursorSession = {
          id: sessionId,
          name: 'Untitled Session',
          createdAt: null,
          mode: null,
          projectPath: projectPath as string,
          lastMessage: null,
          messageCount: 0,
        };

        // Parse meta table entries
        for (const row of metaRows) {
          if (row.value) {
            try {
              // Try to decode as hex-encoded JSON
              const hexMatch = row.value.toString().match(/^[0-9a-fA-F]+$/);
              if (hexMatch) {
                const jsonStr = Buffer.from(row.value, 'hex').toString('utf8');
                const data = JSON.parse(jsonStr);

                if (row.key === 'agent') {
                  sessionData.name = data.name || sessionData.name;
                  // Normalize createdAt to ISO string in milliseconds
                  let createdAt = data.createdAt;
                  if (typeof createdAt === 'number') {
                    if (createdAt < 1e12) {
                      createdAt = createdAt * 1000; // seconds -> ms
                    }
                    sessionData.createdAt = new Date(createdAt).toISOString();
                  } else if (typeof createdAt === 'string') {
                    const n = Number(createdAt);
                    if (!Number.isNaN(n)) {
                      const ms = n < 1e12 ? n * 1000 : n;
                      sessionData.createdAt = new Date(ms).toISOString();
                    } else {
                      // Assume it's already an ISO/date string
                      const d = new Date(createdAt);
                      sessionData.createdAt = isNaN(d.getTime()) ? null : d.toISOString();
                    }
                  } else {
                    sessionData.createdAt = sessionData.createdAt || null;
                  }
                  sessionData.mode = data.mode;
                  sessionData.agentId = data.agentId;
                  sessionData.latestRootBlobId = data.latestRootBlobId;
                }
              } else {
                // If not hex, use raw value for simple keys
                if (row.key === 'name') {
                  sessionData.name = row.value.toString();
                }
              }
            } catch (_e) {
              console.log(`Could not parse meta value for key ${row.key}:`, (_e as Error).message);
            }
          }
        }

        // Get message count from JSON blobs only (actual messages, not DAG structure)
        try {
          const blobCount = await db.get(`
            SELECT COUNT(*) as count
            FROM blobs
            WHERE substr(data, 1, 1) = X'7B'
          `);
          sessionData.messageCount = blobCount.count;

          // Get the most recent JSON blob for preview (actual message, not DAG structure)
          const lastBlob = await db.get(`
            SELECT data FROM blobs
            WHERE substr(data, 1, 1) = X'7B'
            ORDER BY rowid DESC
            LIMIT 1
          `);

          if (lastBlob && lastBlob.data) {
            try {
              // Try to extract readable preview from blob (may contain binary with embedded JSON)
              const raw = lastBlob.data.toString('utf8');
              let preview = '';
              // Attempt direct JSON parse
              try {
                const parsed: unknown = JSON.parse(raw);
                if (isUnknownRecord(parsed) && 'content' in parsed) {
                  const content = parsed.content;
                  if (Array.isArray(content)) {
                    const firstTextPart = content.find(
                      (part: unknown) =>
                        isUnknownRecord(part) &&
                        part.type === 'text' &&
                        typeof part.text === 'string'
                    ) as { text?: string } | undefined;
                    preview = firstTextPart?.text || '';
                  } else if (typeof content === 'string') {
                    preview = content;
                  }
                }
              } catch (_) {
                // intentionally empty - errors parsing JSON content are ignored
              }
              if (!preview) {
                // Strip non-printable characters (keep tab, LF, CR, and printable ASCII)
                // Allowing these control chars is necessary to preserve message structure
                // Use RegExp constructor to avoid control character literals in source
                const TAB = String.fromCharCode(0x09);
                const LF = String.fromCharCode(0x0a);
                const CR = String.fromCharCode(0x0d);
                const cleaned = raw.replace(new RegExp(`[^${TAB}${LF}${CR}\\x20-\\x7E]`, 'g'), '');
                const s = cleaned;
                const start = s.indexOf('{');
                const end = s.lastIndexOf('}');
                if (start !== -1 && end > start) {
                  const jsonStr = s.slice(start, end + 1);
                  try {
                    const parsed: unknown = JSON.parse(jsonStr);
                    if (isUnknownRecord(parsed) && 'content' in parsed) {
                      const content = parsed.content;
                      if (Array.isArray(content)) {
                        const firstTextPart = content.find(
                          (part: unknown) =>
                            isUnknownRecord(part) &&
                            part.type === 'text' &&
                            typeof part.text === 'string'
                        ) as { text?: string } | undefined;
                        preview = firstTextPart?.text || '';
                      } else if (typeof content === 'string') {
                        preview = content;
                      }
                    }
                  } catch (_) {
                    preview = s;
                  }
                } else {
                  preview = s;
                }
              }
              if (preview && preview.length > 0) {
                sessionData.lastMessage =
                  preview.substring(0, 100) + (preview.length > 100 ? '...' : '');
              }
            } catch (_e) {
              console.log('Could not parse blob data:', (_e as Error).message);
            }
          }
        } catch (_e) {
          console.log('Could not read blobs:', (_e as Error).message);
        }

        await db.close();

        // Finalize createdAt: use parsed meta value when valid, else fall back to store.db mtime
        if (!sessionData.createdAt) {
          if (dbStatMtimeMs && Number.isFinite(dbStatMtimeMs)) {
            sessionData.createdAt = new Date(dbStatMtimeMs).toISOString();
          }
        }

        sessions.push(sessionData);
      } catch (error) {
        console.log(`Could not read session ${sessionId}:`, (error as Error).message);
      }
    }

    // Fallback: ensure createdAt is a valid ISO string (use session directory mtime as last resort)
    for (const s of sessions) {
      if (!s.createdAt) {
        try {
          const sessionDir = path.join(cursorChatsPath, s.id);
          const st = await fs.stat(sessionDir);
          s.createdAt = new Date(st.mtimeMs).toISOString();
        } catch {
          s.createdAt = new Date().toISOString();
        }
      }
    }
    // Sort sessions by creation date (newest first)
    sessions.sort((a, b) => {
      if (!a.createdAt) return 1;
      if (!b.createdAt) return -1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    res.json({
      success: true,
      sessions: sessions,
      cwdId: cwdId,
      path: cursorChatsPath,
    });
  } catch (error) {
    console.error('Error reading Cursor sessions:', error);
    res.status(500).json({
      error: 'Failed to read Cursor sessions',
      details: (error as Error).message,
    });
  }
}

/**
 * GET /api/cursor/sessions/:sessionId - Get specific Cursor session from SQLite
 */
export async function getSession(req: Request, res: Response): Promise<void> {
  try {
    const { sessionId } = req.params;
    const { projectPath }: { projectPath?: string } = req.query;

    // Calculate cwdID hash for the project path
    const cwdId = crypto
      .createHash('md5')
      .update((projectPath as string) || process.cwd())
      .digest('hex');
    const storeDbPath = path.join(os.homedir(), '.cursor', 'chats', cwdId, sessionId, 'store.db');

    // Open SQLite database
    const db = (await open({
      filename: storeDbPath,
      driver: sqlite3.Database,
      mode: sqlite3.OPEN_READONLY,
    })) as Database;

    // Get all blobs to build the DAG structure
    const allBlobs: CursorBlob[] = await db.all(`
      SELECT rowid, id, data FROM blobs
    `);

    // Build the DAG structure from parent-child relationships
    const blobMap = new Map<string, CursorBlob>(); // id -> blob data
    const parentRefs = new Map<string, string[]>(); // blob id -> [parent blob ids]
    const childRefs = new Map<string, string[]>(); // blob id -> [child blob ids]
    const jsonBlobs: CursorBlob[] = []; // Clean JSON messages

    for (const blob of allBlobs) {
      blobMap.set(blob.id, blob);

      // Check if this is a JSON blob (actual message) or protobuf (DAG structure)
      if (blob.data && blob.data[0] === 0x7b) {
        // Starts with '{' - JSON blob
        try {
          const parsed = JSON.parse(blob.data.toString('utf8'));
          jsonBlobs.push({ ...blob, parsed });
        } catch (_e) {
          console.log('Failed to parse JSON blob:', blob.rowid);
        }
      } else if (blob.data) {
        // Protobuf blob - extract parent references
        const parents: string[] = [];
        let i = 0;

        // Scan for parent references (0x0A 0x20 followed by 32-byte hash)
        while (i < blob.data.length - 33) {
          if (blob.data[i] === 0x0a && blob.data[i + 1] === 0x20) {
            const parentHash = blob.data.slice(i + 2, i + 34).toString('hex');
            if (blobMap.has(parentHash)) {
              parents.push(parentHash);
            }
            i += 34;
          } else {
            i++;
          }
        }

        if (parents.length > 0) {
          parentRefs.set(blob.id, parents);
          // Update child references
          for (const parentId of parents) {
            if (!childRefs.has(parentId)) {
              childRefs.set(parentId, []);
            }
            childRefs.get(parentId)!.push(blob.id);
          }
        }
      }
    }

    // Perform topological sort to get chronological order
    const visited = new Set<string>();
    const sorted: CursorBlob[] = [];

    // DFS-based topological sort
    function visit(nodeId: string): void {
      if (visited.has(nodeId)) return;
      visited.add(nodeId);

      // Visit all parents first (dependencies)
      const parents = parentRefs.get(nodeId) || [];
      for (const parentId of parents) {
        visit(parentId);
      }

      // Add this node after all its parents
      const blob = blobMap.get(nodeId);
      if (blob) {
        sorted.push(blob);
      }
    }

    // Start with nodes that have no parents (roots)
    for (const blob of allBlobs) {
      if (!parentRefs.has(blob.id)) {
        visit(blob.id);
      }
    }

    // Visit any remaining nodes (disconnected components)
    for (const blob of allBlobs) {
      visit(blob.id);
    }

    // Now extract JSON messages in the order they appear in the sorted DAG
    const messageOrder = new Map<string, number>(); // JSON blob id -> order index
    let orderIndex = 0;

    for (const blob of sorted) {
      // Check if this blob references any JSON messages
      if (blob.data && blob.data[0] !== 0x7b) {
        // Protobuf blob
        // Look for JSON blob references
        for (const jsonBlob of jsonBlobs) {
          try {
            const jsonIdBytes = Buffer.from(jsonBlob.id, 'hex');
            if (blob.data.includes(jsonIdBytes)) {
              if (!messageOrder.has(jsonBlob.id)) {
                messageOrder.set(jsonBlob.id, orderIndex++);
              }
            }
          } catch (_e) {
            // Skip if can't convert ID
          }
        }
      }
    }

    // Sort JSON blobs by their appearance order in the DAG
    const sortedJsonBlobs = jsonBlobs.sort((a, b) => {
      const orderA = messageOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const orderB = messageOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      // Fallback to rowid if not in order map
      return a.rowid - b.rowid;
    });

    // Use sorted JSON blobs
    const blobs = sortedJsonBlobs.map((blob, idx) => ({
      ...blob,
      sequence_num: idx + 1,
      original_rowid: blob.rowid,
    }));

    // Get metadata from meta table
    const metaRows = await db.all(`
      SELECT key, value FROM meta
    `);

    // Parse metadata
    const metadata: UnknownRecord = {};
    for (const row of metaRows) {
      if (row.value) {
        try {
          // Try to decode as hex-encoded JSON
          const hexMatch = row.value.toString().match(/^[0-9a-fA-F]+$/);
          if (hexMatch) {
            const jsonStr = Buffer.from(row.value, 'hex').toString('utf8');
            metadata[row.key] = JSON.parse(jsonStr);
          } else {
            metadata[row.key] = row.value.toString();
          }
        } catch (_e) {
          metadata[row.key] = row.value.toString();
        }
      }
    }

    // Extract messages from sorted JSON blobs
    const messages: CursorMessage[] = [];
    for (const blob of blobs) {
      try {
        // We already parsed JSON blobs earlier
        const parsed = blob.parsed;

        if (parsed && isUnknownRecord(parsed)) {
          // Filter out ONLY system messages at the server level
          // Check both direct role and nested message.role
          const role =
            typeof parsed.role === 'string'
              ? parsed.role
              : isUnknownRecord(parsed.message) && typeof parsed.message.role === 'string'
                ? parsed.message.role
                : null;
          if (role === 'system') {
            continue; // Skip only system messages
          }
          messages.push({
            id: blob.id,
            sequence: blob.sequence_num,
            rowid: blob.original_rowid,
            content: parsed,
          });
        }
      } catch (e) {
        // Skip blobs that cause errors
        console.log(`Skipping blob ${blob.id}: ${(e as Error).message}`);
      }
    }

    await db.close();

    res.json({
      success: true,
      session: {
        id: sessionId,
        projectPath: projectPath as string,
        messages: messages,
        metadata: metadata,
        cwdId: cwdId,
      } as CursorSessionDetail,
    });
  } catch (error) {
    console.error('Error reading Cursor session:', error);
    res.status(500).json({
      error: 'Failed to read Cursor session',
      details: (error as Error).message,
    });
  }
}
