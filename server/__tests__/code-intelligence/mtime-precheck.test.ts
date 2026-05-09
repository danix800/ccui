/**
 * mtime pre-check optimization — Unit Tests
 *
 * Verifies that the indexer skips file reads when mtime hasn't changed,
 * and correctly handles cases where mtime changes but hash stays the same.
 *
 * Uses mocked parser registry to avoid tree-sitter WASM incompatibility with Jest.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { Indexer, INDEXER_VERSION } from '@server/code-intelligence/indexer';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type { ParserRegistry } from '@server/code-intelligence/parsers/registry';
import type { ExtractedSymbol } from '@server/code-intelligence/types';

// ── Mock parser that returns predictable symbols ──────────────────────────────

function createMockParser(): LanguageParser {
  return {
    languageId: 'typescript',
    extensions: ['.ts'],
    wasmPath: '',
    extractSymbols: jest.fn((): ExtractedSymbol[] => [
      {
        name: 'testSymbol',
        kind: 'variable',
        signature: 'const testSymbol = 1',
        lineStart: 1,
        lineEnd: 1,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]),
    extractReferences: jest.fn(() => []),
    extractImports: jest.fn(() => []),
  } as unknown as LanguageParser;
}

function createMockRegistry(mockParser: LanguageParser): ParserRegistry {
  return {
    getParserForFile: jest.fn(() => mockParser),
    parse: jest.fn(() => Promise.resolve({ delete: jest.fn() })),
    init: jest.fn(),
    register: jest.fn(),
  } as unknown as ParserRegistry;
}

describe('mtime pre-check optimization', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let mockParser: LanguageParser;
  let mockRegistry: ParserRegistry;
  let indexer: Indexer;
  let tmpDir: string;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
    store.setMetaValue('indexer_version', INDEXER_VERSION);

    mockParser = createMockParser();
    mockRegistry = createMockRegistry(mockParser);
    indexer = new Indexer(store, mockRegistry);

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-mtime-test-'));
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const x = 1;\n');
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('skips file entirely when mtime has not changed', async () => {
    const filePath = path.join(tmpDir, 'index.ts');

    // First index — should parse and store
    const count1 = await indexer.indexFiles(tmpDir, [filePath]);
    expect(count1).toBe(1);

    // Verify mtime was stored
    const project = store.ensureProject(tmpDir);
    const storedMtime = store.getFileMtime(project.id, 'index.ts');
    expect(storedMtime).not.toBeNull();

    // Spy on readFileSync to ensure it's NOT called on second pass
    const readSpy = jest.spyOn(fs, 'readFileSync');

    // Second index — same file, same mtime — should skip
    const count2 = await indexer.indexFiles(tmpDir, [filePath]);
    expect(count2).toBe(0);
    expect(readSpy).not.toHaveBeenCalled();

    readSpy.mockRestore();
  });

  it('skips re-parse when mtime changed but hash is the same', async () => {
    const filePath = path.join(tmpDir, 'index.ts');

    // First index
    await indexer.indexFiles(tmpDir, [filePath]);

    const project = store.ensureProject(tmpDir);
    const file = store.getFile(project.id, 'index.ts');
    expect(file).toBeDefined();
    const originalHash = file!.hash;

    // Touch the file to change mtime without changing content
    const newTime = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, newTime, newTime);

    // Reset call count on the mock parser
    (mockParser.extractSymbols as jest.Mock).mockClear();

    // Second index — mtime changed but content/hash is same
    const count2 = await indexer.indexFiles(tmpDir, [filePath]);
    expect(count2).toBe(0); // Not re-parsed

    // extractSymbols was NOT called (skipped because hash unchanged)
    expect(mockParser.extractSymbols).not.toHaveBeenCalled();

    // Verify the stored mtime was updated to the new value
    const updatedMtime = store.getFileMtime(project.id, 'index.ts');
    expect(updatedMtime).toBeCloseTo(newTime.getTime(), -1);

    // Verify hash is unchanged
    const updatedFile = store.getFile(project.id, 'index.ts');
    expect(updatedFile!.hash).toBe(originalHash);
  });

  it('re-indexes when mtime changed and hash changed', async () => {
    const filePath = path.join(tmpDir, 'index.ts');

    // First index
    await indexer.indexFiles(tmpDir, [filePath]);

    const project = store.ensureProject(tmpDir);
    const file = store.getFile(project.id, 'index.ts');
    const originalHash = file!.hash;

    // Modify file content (changes both mtime and hash)
    const newContent = 'export const y = 2;\n';
    fs.writeFileSync(filePath, newContent);

    // Update mock to return different symbols
    (mockParser.extractSymbols as jest.Mock).mockReturnValueOnce([
      {
        name: 'y',
        kind: 'variable',
        signature: 'const y = 2',
        lineStart: 1,
        lineEnd: 1,
        exported: true,
        parentName: null,
        docComment: null,
      },
    ]);

    // Second index — mtime changed and hash changed — should re-index
    const count2 = await indexer.indexFiles(tmpDir, [filePath]);
    expect(count2).toBe(1);

    // Verify hash was updated
    const updatedFile = store.getFile(project.id, 'index.ts');
    expect(updatedFile!.hash).not.toBe(originalHash);

    const expectedHash = crypto.createHash('sha256').update(newContent).digest('hex');
    expect(updatedFile!.hash).toBe(expectedHash);

    // extractSymbols was called (re-parsed)
    expect(mockParser.extractSymbols).toHaveBeenCalled();
  });
});
