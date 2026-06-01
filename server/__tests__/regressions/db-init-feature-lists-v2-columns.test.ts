import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Regression: MI-013 — V2 acceptance E4 reported feature_lists missing
 * `spec_ref` and `auto_dispatch_notify` after a fresh schema replay. The
 * columns are now in init.sql; this test pins them so a future refactor
 * cannot silently drop them again.
 */
describe('init.sql feature_lists v2 columns (MI-013)', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database.Database;

  afterEach(() => {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes spec_ref and auto_dispatch_notify on fresh init', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-mi013-'));
    dbPath = path.join(tmpDir, 'auth.db');

    const initSql = fs.readFileSync(
      path.join(__dirname, '..', '..', 'database', 'init.sql'),
      'utf8'
    );
    db = new Database(dbPath);
    db.exec(initSql);

    const cols = db.prepare("PRAGMA table_info('feature_lists')").all() as Array<{ name: string }>;
    const names = cols.map((c) => c.name);

    expect(names).toContain('spec_ref');
    expect(names).toContain('auto_dispatch_notify');
  });
});
