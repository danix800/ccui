import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import zlib from 'zlib';

import { db, DB_PATH, getSchemaVersion } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const DEFAULT_INTERVAL_HOURS = 6;
const DEFAULT_MAX_COUNT = 20;

function getIntervalHours(): number {
  const val = process.env.DB_BACKUP_INTERVAL_HOURS;
  if (val !== undefined) {
    const parsed = parseFloat(val);
    return isNaN(parsed) ? DEFAULT_INTERVAL_HOURS : parsed;
  }
  return DEFAULT_INTERVAL_HOURS;
}

function getMaxCount(): number {
  const val = process.env.DB_BACKUP_MAX_COUNT;
  if (val !== undefined) {
    const parsed = parseInt(val, 10);
    return isNaN(parsed) ? DEFAULT_MAX_COUNT : parsed;
  }
  return DEFAULT_MAX_COUNT;
}

function getBackupDir(): string {
  if (process.env.DB_BACKUP_DIR) return process.env.DB_BACKUP_DIR;
  return path.join(path.dirname(DB_PATH), 'backups');
}

function formatTimestamp(): string {
  // Returns file-safe ISO timestamp like '20260410T120000'
  return new Date().toISOString().replace(/[-:]/g, '').split('.')[0];
}

function getGitShortSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export interface BackupInfo {
  filename: string;
  size: number;
  mtime: Date;
  version: number;
  commit: string;
  reason: string;
}

export async function createBackup(
  reason: 'scheduled' | 'pre-migration' | 'manual'
): Promise<string | null> {
  const startTime = Date.now();
  const backupDir = getBackupDir();

  try {
    fs.mkdirSync(backupDir, { recursive: true });
  } catch (err) {
    log.error('backup failed: cannot create backup directory', { err, backupDir });
    return null;
  }

  const version = getSchemaVersion();
  const commit = getGitShortSha();
  const timestamp = formatTimestamp();
  const filename = `auth.v${version}.${commit}.${timestamp}.${reason}.db.gz`;
  const finalPath = path.join(backupDir, filename);
  const tempPath = finalPath.replace('.db.gz', '.db.tmp');

  try {
    // Use better-sqlite3 backup API for safe hot backup of a running database
    await db.backup(tempPath);

    // Stream-compress the backup with gzip (no extra dependencies)
    await pipeline(
      fs.createReadStream(tempPath),
      zlib.createGzip(),
      fs.createWriteStream(finalPath)
    );

    // Remove the uncompressed temp file
    fs.unlinkSync(tempPath);

    const size = fs.statSync(finalPath).size;
    const duration = Date.now() - startTime;
    log.info('backup created', { path: finalPath, size, reason, duration });

    await rotateBackups();

    return finalPath;
  } catch (err) {
    log.error('backup failed', { err, reason });
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup errors
    }
    return null;
  }
}

export async function rotateBackups(): Promise<void> {
  const backupDir = getBackupDir();
  const maxCount = getMaxCount();

  try {
    if (!fs.existsSync(backupDir)) return;

    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith('.db.gz'))
      .map((filename) => {
        const filepath = path.join(backupDir, filename);
        const stat = fs.statSync(filepath);
        return { filename, filepath, mtime: stat.mtime };
      })
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime()); // newest first

    if (files.length <= maxCount) return;

    const toDelete = files.slice(maxCount);
    for (const file of toDelete) {
      fs.unlinkSync(file.filepath);
    }

    log.info('backup rotation', { deleted: toDelete.length, remaining: maxCount });
  } catch (err) {
    log.error('backup rotation failed', { err });
  }
}

export function listBackups(): BackupInfo[] {
  const backupDir = getBackupDir();

  try {
    if (!fs.existsSync(backupDir)) return [];

    return fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith('.db.gz'))
      .map((filename) => {
        const filepath = path.join(backupDir, filename);
        const stat = fs.statSync(filepath);
        // Filename format: auth.v{version}.{commit}.{timestamp}.{reason}.db.gz
        const stem = filename.slice(0, -'.db.gz'.length);
        const parts = stem.split('.');
        const versionMatch = parts[1]?.match(/^v(\d+)$/);
        const version = versionMatch ? parseInt(versionMatch[1], 10) : 0;
        const commit = parts[2] || 'unknown';
        const reason = parts.slice(4).join('.') || 'unknown';
        return { filename, size: stat.size, mtime: stat.mtime, version, commit, reason };
      })
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
  } catch (err) {
    log.error('listBackups failed', { err });
    return [];
  }
}

let backupTimer: ReturnType<typeof setInterval> | null = null;

export function startBackupService(): void {
  // Create an initial backup immediately on startup
  createBackup('scheduled').catch((err) => {
    log.error('startup backup failed', { err });
  });

  const intervalHours = getIntervalHours();
  if (intervalHours <= 0) {
    log.info('backup service: scheduled backups disabled (DB_BACKUP_INTERVAL_HOURS=0)');
    return;
  }

  const intervalMs = intervalHours * 60 * 60 * 1000;
  backupTimer = setInterval(() => {
    createBackup('scheduled').catch((err) => {
      log.error('scheduled backup failed', { err });
    });
  }, intervalMs);
  backupTimer.unref(); // Don't block process exit

  log.info('backup service started', { intervalHours, maxCount: getMaxCount() });
}

export function stopBackupService(): void {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
}
