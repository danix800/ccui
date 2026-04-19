import os from 'os';
import path from 'path';

import { extractProjectDirectory } from '@server/projects/discovery';
import { sessionEntryCache } from '@server/services/session-entry-cache';
import { createLogger } from '@server/utils/logger';

import type { RawEntry } from '@server/services/session-entry-cache';
import type {
  ChangedFileEntry,
  ChangedFilesResponse,
  TurnEntry,
  TurnFileEntry,
} from '@shared/models/api/changed-files';

const log = createLogger(import.meta.url);

interface TrackedFileBackup {
  backupFileName: string | null;
  version: number;
  backupTime: string;
}

interface FileHistorySnapshot {
  messageId: string;
  trackedFileBackups: Record<string, TrackedFileBackup>;
  timestamp: string;
}

function isFileHistoryEntry(e: RawEntry): e is RawEntry & { snapshot: FileHistorySnapshot } {
  return e.type === 'file-history-snapshot' && e.snapshot != null;
}

/**
 * Extract changed files from a session's JSONL file-history-snapshot entries.
 * Returns a deduplicated file list (for summary) and per-turn deltas (for timeline view).
 */
export async function getSessionChangedFiles(
  projectName: string,
  sessionId: string
): Promise<ChangedFilesResponse> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  let rawEntries;
  try {
    rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { files: [], totalFiles: 0, turns: [] };
    }
    throw error;
  }

  // Filter file-history-snapshot entries using type guard
  const snapshotEntries = rawEntries.filter(isFileHistoryEntry);

  if (snapshotEntries.length === 0) {
    return { files: [], totalFiles: 0, turns: [] };
  }

  // Aggregate: deduplicate by file path, track first seen time and max version
  const fileMap = new Map<
    string,
    { status: 'added' | 'modified'; firstSeenAt: string; latestVersion: number }
  >();

  for (const entry of snapshotEntries) {
    const backups = entry.snapshot?.trackedFileBackups;
    if (!backups) continue;

    for (const [filePath, backup] of Object.entries(backups)) {
      const existing = fileMap.get(filePath);
      if (!existing) {
        fileMap.set(filePath, {
          status: backup.backupFileName === null ? 'added' : 'modified',
          firstSeenAt: backup.backupTime || entry.snapshot.timestamp,
          latestVersion: backup.version,
        });
      } else {
        // Update latestVersion if higher
        if (backup.version > existing.latestVersion) {
          existing.latestVersion = backup.version;
        }
      }
    }
  }

  // Resolve project directory for relative paths
  let projectRoot: string;
  try {
    projectRoot = await extractProjectDirectory(projectName);
  } catch {
    projectRoot = '';
  }

  function toRelativePath(filePath: string): string {
    return projectRoot && filePath.startsWith(projectRoot)
      ? filePath.slice(projectRoot.length + 1) // +1 for trailing /
      : filePath;
  }

  // Build deduplicated file list sorted alphabetically
  const files: ChangedFileEntry[] = Array.from(fileMap.entries())
    .map(([filePath, info]) => ({
      path: filePath,
      relativePath: toRelativePath(filePath),
      status: info.status,
      firstSeenAt: info.firstSeenAt,
      latestVersion: info.latestVersion,
    }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  // Compute per-turn deltas
  // Strategy: group snapshots by messageId (keep last seen per messageId, preserving
  // chronological order of first appearance). Then walk turns, computing the delta
  // vs cumulative state.
  const turnOrder: string[] = []; // messageIds in order of first appearance
  const turnLatestSnapshot = new Map<string, FileHistorySnapshot>(); // messageId → latest snapshot

  for (const entry of snapshotEntries) {
    const snap = entry.snapshot;
    if (!snap?.messageId) continue;
    if (!turnLatestSnapshot.has(snap.messageId)) {
      turnOrder.push(snap.messageId);
    }
    turnLatestSnapshot.set(snap.messageId, snap);
  }

  // Walk turns in order, tracking which files have already appeared in prior turns.
  // A file belongs to the turn where it FIRST appears in the snapshots.
  // NOTE: Claude Code creates proactive backups at the start of each turn for all
  // previously-tracked files (incrementing their version), even if those files are
  // not actually modified in that turn. We therefore cannot use version increments
  // to detect modifications — we use first-appearance instead.
  const seenFiles = new Set<string>(); // files that appeared in any previous turn
  const turns: TurnEntry[] = [];

  for (const messageId of turnOrder) {
    const snap = turnLatestSnapshot.get(messageId);
    if (!snap) continue;

    const backups = snap.trackedFileBackups;
    const delta: TurnFileEntry[] = [];

    for (const [filePath, backup] of Object.entries(backups)) {
      if (!seenFiles.has(filePath)) {
        // First time this file appears across all turns
        const globalInfo = fileMap.get(filePath);
        delta.push({
          path: filePath,
          relativePath: toRelativePath(filePath),
          status: globalInfo?.status ?? (backup.backupFileName === null ? 'added' : 'modified'),
          version: backup.version,
        });
        seenFiles.add(filePath);
      }
    }

    if (delta.length > 0) {
      turns.push({
        messageId,
        timestamp: snap.timestamp,
        files: delta.sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
      });
    }
  }

  log.debug('getSessionChangedFiles', {
    sessionId,
    totalFiles: files.length,
    totalTurns: turns.length,
  });

  return { files, totalFiles: files.length, turns };
}
