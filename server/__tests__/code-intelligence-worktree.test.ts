/**
 * Code Intelligence — Worktree COW Tests
 *
 * Tests for: worktree detection, copy-on-write index duplication,
 * and independence of copied indexes.
 * Uses in-memory SQLite — no server required.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';
import { detectWorktree } from '@server/code-intelligence/worktree';

// ── Worktree detection tests ────────────────────────────────────────────────

describe('detectWorktree', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-worktree-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns isWorktree=false when .git is a directory (main repo)', () => {
    const repoPath = path.join(tmpDir, 'main-repo');
    fs.mkdirSync(repoPath);
    fs.mkdirSync(path.join(repoPath, '.git'));

    const info = detectWorktree(repoPath);
    expect(info.isWorktree).toBe(false);
    expect(info.mainRepoPath).toBeNull();
    expect(info.worktreeName).toBeNull();
  });

  it('returns isWorktree=false when no .git exists', () => {
    const nonGitPath = path.join(tmpDir, 'not-a-repo');
    fs.mkdirSync(nonGitPath);

    const info = detectWorktree(nonGitPath);
    expect(info.isWorktree).toBe(false);
    expect(info.mainRepoPath).toBeNull();
  });

  it('detects worktree when .git is a file with gitdir pointer', () => {
    // Simulate main repo structure
    const mainRepo = path.join(tmpDir, 'main-repo');
    fs.mkdirSync(path.join(mainRepo, '.git', 'worktrees', 'my-feature'), { recursive: true });

    // Simulate worktree directory
    const worktreePath = path.join(tmpDir, 'my-feature');
    fs.mkdirSync(worktreePath);

    // .git file pointing to the main repo's worktree gitdir
    const gitdir = path.join(mainRepo, '.git', 'worktrees', 'my-feature');
    fs.writeFileSync(path.join(worktreePath, '.git'), `gitdir: ${gitdir}\n`);

    const info = detectWorktree(worktreePath);
    expect(info.isWorktree).toBe(true);
    expect(info.mainRepoPath).toBe(mainRepo);
    expect(info.worktreeName).toBe('my-feature');
  });

  it('handles relative gitdir paths', () => {
    // Main repo at tmpDir/repo
    const mainRepo = path.join(tmpDir, 'repo');
    fs.mkdirSync(path.join(mainRepo, '.git', 'worktrees', 'wt1'), { recursive: true });

    // Worktree at tmpDir/repo/.worktrees/wt1
    const worktreePath = path.join(mainRepo, '.worktrees', 'wt1');
    fs.mkdirSync(worktreePath, { recursive: true });

    // Relative gitdir path
    fs.writeFileSync(path.join(worktreePath, '.git'), `gitdir: ../../.git/worktrees/wt1\n`);

    const info = detectWorktree(worktreePath);
    expect(info.isWorktree).toBe(true);
    expect(info.mainRepoPath).toBe(mainRepo);
  });

  it('returns isWorktree=false for malformed .git file', () => {
    const repoPath = path.join(tmpDir, 'bad-repo');
    fs.mkdirSync(repoPath);
    fs.writeFileSync(path.join(repoPath, '.git'), 'not a gitdir line');

    const info = detectWorktree(repoPath);
    expect(info.isWorktree).toBe(false);
  });
});

// ── COW copy tests ──────────────────────────────────────────────────────────

describe('CodeIntelligenceStore.copyProjectIndex', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let sourceProjectId: number;
  let targetProjectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();

    sourceProjectId = store.ensureProject('/main-repo').id;
    targetProjectId = store.ensureProject('/worktree-repo').id;

    // Populate source project with realistic data
    const file1 = store.upsertFile(sourceProjectId, 'src/app.ts', 'typescript', 'hash1');
    const file2 = store.upsertFile(sourceProjectId, 'src/utils.ts', 'typescript', 'hash2');

    // Symbols with parent-child relationship
    store.upsertFileSymbols(file1.id, [
      {
        name: 'AppService',
        kind: 'class',
        signature: 'class AppService',
        lineStart: 1,
        lineEnd: 50,
        exported: true,
        parentName: null,
        docComment: '/** Main application service */',
      },
      {
        name: 'start',
        kind: 'method',
        signature: 'start(): void',
        lineStart: 5,
        lineEnd: 15,
        exported: false,
        parentName: 'AppService',
        docComment: null,
      },
    ]);

    store.upsertFileSymbols(file2.id, [
      {
        name: 'formatDate',
        kind: 'function',
        signature: 'function formatDate(d: Date): string',
        lineStart: 1,
        lineEnd: 5,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // References
    store.upsertReferences(file1.id, [{ symbolName: 'formatDate', line: 10, refKind: 'call' }]);

    // File dependencies: app.ts imports utils.ts
    store.upsertFileDeps(file1.id, [{ source: 'src/utils.ts', isRelative: true }], sourceProjectId);
  });

  afterEach(() => {
    db.close();
  });

  it('copies all files to the target project', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    expect(store.getFileCount(targetProjectId)).toBe(2);
    expect(store.getFile(targetProjectId, 'src/app.ts')).toBeDefined();
    expect(store.getFile(targetProjectId, 'src/utils.ts')).toBeDefined();
  });

  it('copies symbols with correct parent-child relationships', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    const outline = store.getFileOutline(targetProjectId, 'src/app.ts');
    expect(outline.length).toBe(2);

    const appService = outline.find((s) => s.name === 'AppService');
    const startMethod = outline.find((s) => s.name === 'start');

    expect(appService).toBeDefined();
    expect(appService!.kind).toBe('class');
    expect(appService!.exported).toBe(true);
    expect(appService!.docComment).toBe('/** Main application service */');

    expect(startMethod).toBeDefined();
    expect(startMethod!.parentName).toBe('AppService');
    expect(startMethod!.kind).toBe('method');
  });

  it('copies references with correct symbol mapping', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    const callers = store.getCallers(targetProjectId, 'formatDate');
    expect(callers.length).toBe(1);
    expect(callers[0].fromFile).toBe('src/app.ts');
    expect(callers[0].fromLine).toBe(10);
    expect(callers[0].refKind).toBe('call');
  });

  it('copies file dependencies', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    const deps = store.getFileDeps(targetProjectId, 'src/app.ts', 'imports');
    expect(deps).toContain('src/utils.ts');

    const importedBy = store.getFileDeps(targetProjectId, 'src/utils.ts', 'imported_by');
    expect(importedBy).toContain('src/app.ts');
  });

  it('does NOT copy skeleton cache', () => {
    // Set skeleton cache on source
    store.setSkeletonCache(sourceProjectId, 'skeleton content', 42);

    store.copyProjectIndex(sourceProjectId, targetProjectId);

    // Skeleton cache should not be copied
    expect(store.getSkeletonCache(targetProjectId)).toBeNull();
  });

  it('copied index is independent — modifications do not affect source', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    // Delete a file in the target project
    store.deleteFile(targetProjectId, 'src/utils.ts');

    // Source project should still have the file
    expect(store.getFile(sourceProjectId, 'src/utils.ts')).toBeDefined();
    expect(store.getFileCount(sourceProjectId)).toBe(2);

    // Target should only have one file
    expect(store.getFileCount(targetProjectId)).toBe(1);
  });

  it('copied index is independent — adding to source does not affect target', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    // Add a new file to source
    const newFile = store.upsertFile(sourceProjectId, 'src/new.ts', 'typescript', 'hash3');
    store.upsertFileSymbols(newFile.id, [
      {
        name: 'newFunction',
        kind: 'function',
        signature: 'function newFunction()',
        lineStart: 1,
        lineEnd: 3,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Target should not have the new file
    expect(store.getFileCount(sourceProjectId)).toBe(3);
    expect(store.getFileCount(targetProjectId)).toBe(2);
    expect(store.getFile(targetProjectId, 'src/new.ts')).toBeUndefined();
  });

  it('handles empty source project gracefully', () => {
    const emptyProjectId = store.ensureProject('/empty').id;
    const anotherTarget = store.ensureProject('/another-target').id;

    // Should not throw
    store.copyProjectIndex(emptyProjectId, anotherTarget);
    expect(store.getFileCount(anotherTarget)).toBe(0);
  });

  it('project stats match after copy', () => {
    store.copyProjectIndex(sourceProjectId, targetProjectId);

    const sourceStats = store.getProjectStats(sourceProjectId);
    const targetStats = store.getProjectStats(targetProjectId);

    expect(targetStats.fileCount).toBe(sourceStats.fileCount);
    expect(targetStats.symbolCount).toBe(sourceStats.symbolCount);
    expect(targetStats.referenceCount).toBe(sourceStats.referenceCount);
    expect(targetStats.fileDepCount).toBe(sourceStats.fileDepCount);
  });
});
