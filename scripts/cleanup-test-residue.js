#!/usr/bin/env node

/**
 * One-time cleanup script to remove test residue from the dev database.
 *
 * Backend integration tests may have leaked projects into the dev DB
 * (test-delete-temp-*, test-proj-del-*, /tmp projects, etc.)
 *
 * Usage:
 *   node scripts/cleanup-test-residue.js [--dry-run] [--db path/to/auth.db]
 */

import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const dryRun = process.argv.includes('--dry-run');

// Allow overriding DB path (useful when running from a worktree)
function getDbPath() {
  const dbIdx = process.argv.indexOf('--db');
  if (dbIdx !== -1 && process.argv[dbIdx + 1]) {
    return path.resolve(process.argv[dbIdx + 1]);
  }
  return path.join(__dirname, '../server/database/auth.db');
}
const DB_PATH = getDbPath();

// Patterns that indicate test residue in project paths
const TEST_PATH_PATTERNS = [
  '%test-delete-temp-%',
  '%test-proj-del-%',
  '%test-rename-temp-%',
  '%test-sessions-temp%',
  '%test-project-temp%',
  '%test-files-temp%',
  '%test-archive-project%',
  '%test-files-project%',
  '%test-sessions-project%',
  '%test-internal-project%',
];

// /tmp projects are almost certainly test residue
const TMP_PATTERN = '/tmp%';

console.log(`${dryRun ? '[DRY RUN] ' : ''}Scanning ${DB_PATH} for test residue...\n`);

const db = new Database(DB_PATH, { readonly: dryRun });

const allPatterns = [...TEST_PATH_PATTERNS, TMP_PATTERN];

// Tables that have a project_path column and may contain test residue
const TABLES_WITH_PROJECT_PATH = [
  'app_sessions',
  'session_metadata',
  'message_index',
  'index_status',
  'archived_sessions',
  'archived_messages',
];

let totalDeleted = 0;

for (const table of TABLES_WITH_PROJECT_PATH) {
  try {
    // Check if table exists
    const tableExists = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name=?`
    ).get(table);
    if (!tableExists) continue;

    const placeholders = allPatterns.map(() => 'project_path LIKE ?').join(' OR ');

    // Count matching rows
    const countResult = db.prepare(
      `SELECT COUNT(*) as count FROM ${table} WHERE ${placeholders}`
    ).get(...allPatterns);

    if (countResult.count === 0) continue;

    // Show what we'd delete
    console.log(`${table}: ${countResult.count} residue row(s)`);

    if (table === 'app_sessions') {
      // Show sample project paths for verification
      const samples = db.prepare(
        `SELECT DISTINCT project_path FROM ${table} WHERE ${placeholders} LIMIT 20`
      ).all(...allPatterns);
      for (const s of samples) {
        console.log(`  - ${s.project_path}`);
      }
    }

    if (!dryRun) {
      const result = db.prepare(
        `DELETE FROM ${table} WHERE ${placeholders}`
      ).run(...allPatterns);
      console.log(`  Deleted ${result.changes} row(s)`);
      totalDeleted += result.changes;
    }
  } catch (e) {
    console.warn(`  Warning: could not process ${table}: ${e.message}`);
  }
}

db.close();

if (dryRun) {
  console.log('\n[DRY RUN] No changes made. Run without --dry-run to delete.');
} else {
  console.log(`\nDone. Deleted ${totalDeleted} total residue row(s).`);
}
