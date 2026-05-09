/**
 * Content-addressable symbol cache — Unit Tests
 *
 * Verifies that parsed symbols are cached by content hash and shared
 * across projects. Also tests that cache is cleared on version change.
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

const DEFAULT_SYMBOLS: ExtractedSymbol[] = [
  {
    name: 'greet',
    kind: 'function',
    signature: 'function greet(name: string): string',
    lineStart: 1,
    lineEnd: 1,
    exported: true,
    parentName: null,
    docComment: null,
  },
];

function createMockParser(): LanguageParser {
  return {
    languageId: 'typescript',
    extensions: ['.ts'],
    wasmPath: '',
    extractSymbols: jest.fn((): ExtractedSymbol[] => [...DEFAULT_SYMBOLS]),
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

describe('Content-addressable symbol cache', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let mockParser: LanguageParser;
  let mockRegistry: ParserRegistry;
  let indexer: Indexer;
  let tmpDir1: string;
  let tmpDir2: string;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
    store.setMetaValue('indexer_version', INDEXER_VERSION);

    mockParser = createMockParser();
    mockRegistry = createMockRegistry(mockParser);
    indexer = new Indexer(store, mockRegistry);

    tmpDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-cache-test-a-'));
    tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-cache-test-b-'));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir1, { recursive: true, force: true });
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  });

  it('cache miss → parse → write to cache', async () => {
    const content = 'export function greet(name: string): string { return name; }\n';
    const filePath = path.join(tmpDir1, 'greet.ts');
    fs.writeFileSync(filePath, content);

    const hash = crypto.createHash('sha256').update(content).digest('hex');

    // Before indexing, cache should be empty
    expect(store.getSymbolCache(hash)).toBeNull();

    // Index the file
    const count = await indexer.indexFiles(tmpDir1, [filePath]);
    expect(count).toBe(1);

    // After indexing, cache should have an entry
    const cached = store.getSymbolCache(hash);
    expect(cached).not.toBeNull();
    expect(cached!.language).toBe('typescript');

    const symbols = JSON.parse(cached!.symbolsJson);
    expect(symbols.length).toBeGreaterThan(0);
    expect(symbols.some((s: { name: string }) => s.name === 'greet')).toBe(true);
  });

  it('cache hit skips symbol extraction (parse)', async () => {
    const content = 'export const magic = 42;\n';
    const filePath = path.join(tmpDir1, 'magic.ts');
    fs.writeFileSync(filePath, content);

    // First index — populates cache
    await indexer.indexFiles(tmpDir1, [filePath]);

    const project = store.ensureProject(tmpDir1);
    const file = store.getFile(project.id, 'magic.ts');
    expect(file).toBeDefined();

    // Delete the file record to force re-indexing on next call
    store.deleteFile(project.id, 'magic.ts');

    // Touch the file to change mtime so mtime pre-check doesn't skip it
    const newTime = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, newTime, newTime);

    // Clear call count
    (mockParser.extractSymbols as jest.Mock).mockClear();

    // Second index — should hit cache and skip extractSymbols
    await indexer.indexFiles(tmpDir1, [filePath]);

    // extractSymbols was NOT called because symbols came from cache
    expect(mockParser.extractSymbols).not.toHaveBeenCalled();

    // Verify symbols were still stored in the file
    const outline = store.getFileOutline(project.id, 'magic.ts');
    expect(outline.some((s) => s.name === 'greet')).toBe(true);
  });

  it('cross-project same hash hits cache', async () => {
    const content = 'export interface Shared { id: number; name: string; }\n';
    const hash = crypto.createHash('sha256').update(content).digest('hex');

    // Write the same content to both projects
    const filePath1 = path.join(tmpDir1, 'shared.ts');
    const filePath2 = path.join(tmpDir2, 'shared.ts');
    fs.writeFileSync(filePath1, content);
    fs.writeFileSync(filePath2, content);

    // Index project 1 — populates cache
    await indexer.indexFiles(tmpDir1, [filePath1]);
    const cached = store.getSymbolCache(hash);
    expect(cached).not.toBeNull();

    // Clear extractSymbols calls
    (mockParser.extractSymbols as jest.Mock).mockClear();

    // Index project 2 — should hit cache from project 1
    await indexer.indexFiles(tmpDir2, [filePath2]);

    // extractSymbols should NOT have been called for project 2
    expect(mockParser.extractSymbols).not.toHaveBeenCalled();

    // Verify symbols stored correctly in project 2
    const project2 = store.ensureProject(tmpDir2);
    const outline = store.getFileOutline(project2.id, 'shared.ts');
    expect(outline.length).toBeGreaterThan(0);
  });

  it('version change clears cache', () => {
    // Populate cache manually
    store.setSymbolCache(
      'testhash123',
      JSON.stringify([{ name: 'old' }]),
      'typescript',
      INDEXER_VERSION
    );
    expect(store.getSymbolCache('testhash123')).not.toBeNull();

    // Simulate version change clear
    store.clearSymbolCache();

    // Cache should be empty
    expect(store.getSymbolCache('testhash123')).toBeNull();
  });
});
