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

/** Tool names whose tool_use blocks carry a file path that was modified. */
const FILE_MODIFYING_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

/**
 * Extract changed files from a session's JSONL data.
 *
 * - **Summary list** (`files`): deduplicated from `file-history-snapshot` entries,
 *   showing added vs modified status and latest version.
 * - **Turn timeline** (`turns`): derived from assistant tool_use entries (Write/Edit/
 *   NotebookEdit), which accurately reflect per-turn file modifications. Snapshot data
 *   alone cannot detect edits to already-tracked files because Claude Code only emits
 *   `isSnapshotUpdate=true` when a NEW file is first tracked, not when an existing file
 *   is re-edited.
 */
export async function getSessionChangedFiles(
  projectName: string,
  sessionId: string
): Promise<ChangedFilesResponse> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  let rawEntries: RawEntry[];
  try {
    rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { files: [], totalFiles: 0, turns: [] };
    }
    throw error;
  }

  // ── Summary file list (from file-history-snapshot entries) ──────────────
  const snapshotEntries = rawEntries.filter(isFileHistoryEntry);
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
      } else if (backup.version > existing.latestVersion) {
        existing.latestVersion = backup.version;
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
      ? filePath.slice(projectRoot.length + 1)
      : filePath;
  }

  const files: ChangedFileEntry[] = Array.from(fileMap.entries())
    .map(([filePath, info]) => ({
      path: filePath,
      relativePath: toRelativePath(filePath),
      status: info.status,
      firstSeenAt: info.firstSeenAt,
      latestVersion: info.latestVersion,
    }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  // Build a lookup by relativePath for matching tool_use paths (absolute) to
  // snapshot paths (which may be relative). Both go through toRelativePath().
  const fileInfoByRelPath = new Map<
    string,
    { status: 'added' | 'modified'; latestVersion: number }
  >();
  for (const f of files) {
    fileInfoByRelPath.set(f.relativePath, { status: f.status, latestVersion: f.latestVersion });
  }

  // ── Turn timeline (from tool_use entries) ──────────────────────────────
  // Build an ordered list of user messages (= turns), then collect file-modifying
  // tool_use blocks from the assistant messages that belong to each turn.

  // Step 1: identify user message UUIDs in chronological order
  const userTurns: Array<{ uuid: string; timestamp: string }> = [];
  for (const entry of rawEntries) {
    if (entry.type === 'user' && entry.message?.role === 'user' && entry.uuid) {
      // Skip tool_result entries (they also have type=user, role=user)
      const content = entry.message.content;
      if (Array.isArray(content) && content.some((b) => b.type === 'tool_result')) continue;
      userTurns.push({ uuid: entry.uuid, timestamp: entry.timestamp ?? '' });
    }
  }

  // Step 2: for each assistant entry, extract file-modifying tool_use blocks
  // and map them to the preceding user turn via parentUuid chain.
  // Assistant messages have parentUuid pointing to the user message that started the turn.
  const turnFiles = new Map<string, Set<string>>(); // userUuid → Set<filePath>

  for (const entry of rawEntries) {
    if (entry.type !== 'assistant') continue;
    const content = entry.message?.content;
    if (!Array.isArray(content)) continue;

    for (const block of content) {
      if (block.type !== 'tool_use') continue;
      const toolName = block.name as string | undefined;
      if (!toolName || !FILE_MODIFYING_TOOLS.has(toolName)) continue;

      const input = block.input as Record<string, unknown> | undefined;
      const filePath = (input?.file_path as string) || (input?.notebook_path as string) || '';
      if (!filePath) continue;

      // Walk up to find the user turn this assistant message belongs to.
      // Assistant entries usually have parentUuid → user message uuid.
      const parentId = entry.parentUuid;
      if (!parentId) continue;

      // The parentUuid might point directly to a user turn, or to another
      // assistant message in the same turn chain. Find the matching user turn.
      let turnUuid = parentId;
      // Check if parentId is itself a user turn
      if (!userTurns.some((t) => t.uuid === turnUuid)) {
        // Look for the assistant's parent chain — find a user turn that precedes
        // this entry. We use a simpler heuristic: the most recent user turn
        // whose timestamp <= this entry's timestamp.
        const entryTs = entry.timestamp ?? '';
        for (let i = userTurns.length - 1; i >= 0; i--) {
          if (userTurns[i].timestamp <= entryTs) {
            turnUuid = userTurns[i].uuid;
            break;
          }
        }
      }

      if (!turnFiles.has(turnUuid)) {
        turnFiles.set(turnUuid, new Set());
      }
      turnFiles.get(turnUuid)!.add(filePath);
    }
  }

  // Step 3: build TurnEntry[] from the collected data
  const turns: TurnEntry[] = [];
  for (const userTurn of userTurns) {
    const modifiedPaths = turnFiles.get(userTurn.uuid);
    if (!modifiedPaths || modifiedPaths.size === 0) continue;
    const turnFileEntries: TurnFileEntry[] = Array.from(modifiedPaths)
      .map((filePath) => {
        const relPath = toRelativePath(filePath);
        const info = fileInfoByRelPath.get(relPath);
        return {
          path: filePath,
          relativePath: relPath,
          status: info?.status ?? ('modified' as const),
          version: info?.latestVersion ?? 1,
        };
      })
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    turns.push({
      messageId: userTurn.uuid,
      timestamp: userTurn.timestamp,
      files: turnFileEntries,
    });
  }

  log.debug('getSessionChangedFiles', {
    sessionId,
    totalFiles: files.length,
    totalTurns: turns.length,
  });

  return { files, totalFiles: files.length, turns };
}
