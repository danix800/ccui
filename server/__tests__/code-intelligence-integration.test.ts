/**
 * Code Intelligence — Watcher + Indexer Integration Tests
 *
 * Tests the end-to-end flow: initial scan → index → query, live change → re-index,
 * live delete → cleanup. Uses mocked fs.watch + readdirp + real store (in-memory SQLite)
 * + mocked parser registry that returns pre-built trees.
 *
 * Pattern: jest.unstable_mockModule (ESM) + dynamic import
 */

import { EventEmitter } from 'events';

import { jest } from '@jest/globals';
import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';

// ── Mock fs (fs.watch + fs.stat) ──────────────────────────────────────────

class MockFSWatcher extends EventEmitter {
  closed = false;
  close(): void {
    this.closed = true;
    this.removeAllListeners();
  }
}

let mockFsWatcher: MockFSWatcher;
const mockFileContents = new Map<string, string>();

jest.unstable_mockModule('node:fs', () => {
  return {
    default: {
      watch: jest.fn(() => {
        mockFsWatcher = new MockFSWatcher();
        return mockFsWatcher;
      }),
      stat: jest.fn((filePath: string, cb: (err: Error | null) => void) => {
        if (mockFileContents.has(filePath)) {
          cb(null);
        } else {
          cb(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
        }
      }),
      readFileSync: (filePath: string) => {
        if (mockFileContents.has(filePath)) {
          return mockFileContents.get(filePath);
        }
        throw Object.assign(new Error(`ENOENT: no such file: ${filePath}`), { code: 'ENOENT' });
      },
      statSync: (filePath: string) => {
        if (mockFileContents.has(filePath)) {
          return { size: mockFileContents.get(filePath)!.length, mtimeMs: Date.now() };
        }
        throw Object.assign(new Error(`ENOENT: no such file: ${filePath}`), { code: 'ENOENT' });
      },
    },
    readFileSync: (filePath: string) => {
      if (mockFileContents.has(filePath)) {
        return mockFileContents.get(filePath);
      }
      throw Object.assign(new Error(`ENOENT: no such file: ${filePath}`), { code: 'ENOENT' });
    },
    statSync: (filePath: string) => {
      if (mockFileContents.has(filePath)) {
        return { size: mockFileContents.get(filePath)!.length, mtimeMs: Date.now() };
      }
      throw Object.assign(new Error(`ENOENT: no such file: ${filePath}`), { code: 'ENOENT' });
    },
  };
});

// ── Mock readdirp ──────────────────────────────────────────────────────────

interface MockEntry {
  basename: string;
  fullPath: string;
}

let readdirpEntries: MockEntry[] = [];

jest.unstable_mockModule('readdirp', () => ({
  readdirp: jest.fn((_root: string, _opts: unknown) => {
    const entries = [...readdirpEntries];
    let index = 0;
    return {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            if (index < entries.length) {
              return { done: false, value: entries[index++] };
            }
            return { done: true, value: undefined };
          },
        };
      },
    };
  }),
}));

// ── Mock logger ───────────────────────────────────────────────────────────

const mockLogInstance = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => mockLogInstance),
}));

// ── Mock parser registry ──────────────────────────────────────────────────

const mockParseResults = new Map<
  string,
  {
    symbols: ExtractedSymbol[];
    references: ExtractedReference[];
    imports: ExtractedImport[];
  }
>();

const mockTree = {
  rootNode: {},
  delete: jest.fn(),
};

jest.unstable_mockModule('@server/code-intelligence/parsers/registry', () => ({
  ParserRegistry: class MockParserRegistry {
    register() {}
    async init() {}
    dispose() {}
    getSupportedExtensions() {
      return ['.ts', '.tsx', '.js'];
    }
    getParserForFile(filePath: string) {
      if (filePath.endsWith('.ts') || filePath.endsWith('.tsx') || filePath.endsWith('.js')) {
        return {
          extensions: ['.ts'],
          languageId: 'typescript',
          wasmPath: '/mock.wasm',
          extractSymbols: () => {
            const result = mockParseResults.get(filePath);
            return result?.symbols ?? [];
          },
          extractReferences: () => {
            const result = mockParseResults.get(filePath);
            return result?.references ?? [];
          },
          extractImports: () => {
            const result = mockParseResults.get(filePath);
            return result?.imports ?? [];
          },
          renderOutlineLine: (sym: any) => `${sym.kind} ${sym.name}`,
        };
      }
      return null;
    }
    async parse(_content: string, _parser: any) {
      return mockTree;
    }
  },
}));

// Dynamic imports after mocks
const { Indexer } = await import('@server/code-intelligence/indexer');
const { CodeIntelligenceWatcher } = await import('@server/code-intelligence/watcher');
const { ParserRegistry } = await import('@server/code-intelligence/parsers/registry');

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Watcher + Indexer Integration', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let indexer: InstanceType<typeof Indexer>;
  const projectPath = '/test/integration-project';
  const extensions = ['.ts', '.tsx', '.js'];

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();

    // Create a real Indexer with our mocked registry
    const registry = new (ParserRegistry as any)();
    indexer = new Indexer(store, registry);

    mockFileContents.clear();
    mockParseResults.clear();
    readdirpEntries = [];
    mockTree.delete.mockClear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    db.close();
    jest.useRealTimers();
  });

  describe('Initial scan → index flow', () => {
    it('indexes files discovered during initial readdirp scan', async () => {
      const filePath = `${projectPath}/src/service.ts`;
      mockFileContents.set(filePath, 'export class MyService {}');
      mockParseResults.set(filePath, {
        symbols: [
          {
            name: 'MyService',
            kind: 'class',
            signature: 'class MyService',
            lineStart: 1,
            lineEnd: 10,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });

      // Configure readdirp to return this file during initial scan
      readdirpEntries = [{ basename: 'service.ts', fullPath: filePath }];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Verify the file was indexed and queryable
      const project = store.getProject(projectPath);
      expect(project).toBeDefined();

      const outline = store.getFileOutline(project!.id, 'src/service.ts');
      expect(outline.length).toBe(1);
      expect(outline[0].name).toBe('MyService');
      expect(outline[0].kind).toBe('class');
      expect(outline[0].exported).toBe(true);

      await watcher.stop();
    });

    it('indexes multiple files and resolves dependencies between them', async () => {
      const utilsPath = `${projectPath}/src/utils.ts`;
      const appPath = `${projectPath}/src/app.ts`;

      mockFileContents.set(utilsPath, 'export function formatDate() {}');
      mockFileContents.set(appPath, "import { formatDate } from './utils'");

      mockParseResults.set(utilsPath, {
        symbols: [
          {
            name: 'formatDate',
            kind: 'function',
            signature: 'function formatDate()',
            lineStart: 1,
            lineEnd: 3,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });

      mockParseResults.set(appPath, {
        symbols: [
          {
            name: 'app',
            kind: 'variable',
            signature: 'const app',
            lineStart: 3,
            lineEnd: 3,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [{ symbolName: 'formatDate', line: 1, refKind: 'import' }],
        imports: [{ source: './utils', isRelative: true }],
      });

      readdirpEntries = [
        { basename: 'utils.ts', fullPath: utilsPath },
        { basename: 'app.ts', fullPath: appPath },
      ];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const project = store.getProject(projectPath);
      expect(project).toBeDefined();

      // Check file deps were resolved
      const deps = store.getFileDeps(project!.id, 'src/app.ts', 'imports');
      expect(deps).toContain('src/utils.ts');

      // Check references are queryable
      const refs = store.getCallers(project!.id, 'formatDate', 'all');
      expect(refs.length).toBeGreaterThanOrEqual(1);
      expect(refs[0].fromFile).toBe('src/app.ts');

      await watcher.stop();
    });
  });

  describe('Live change → re-index flow', () => {
    it('re-indexes a modified file with updated symbols', async () => {
      const filePath = `${projectPath}/src/service.ts`;

      // Initial content via readdirp scan
      mockFileContents.set(filePath, 'export class OldName {}');
      mockParseResults.set(filePath, {
        symbols: [
          {
            name: 'OldName',
            kind: 'class',
            signature: 'class OldName',
            lineStart: 1,
            lineEnd: 5,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });
      readdirpEntries = [{ basename: 'service.ts', fullPath: filePath }];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Verify initial state
      const project = store.getProject(projectPath)!;
      let outline = store.getFileOutline(project.id, 'src/service.ts');
      expect(outline[0].name).toBe('OldName');

      // Now "modify" the file — new content with different symbols
      mockFileContents.set(filePath, 'export class NewName { hello() {} }');
      mockParseResults.set(filePath, {
        symbols: [
          {
            name: 'NewName',
            kind: 'class',
            signature: 'class NewName',
            lineStart: 1,
            lineEnd: 8,
            exported: true,
            parentName: null,
            docComment: null,
          },
          {
            name: 'hello',
            kind: 'method',
            signature: 'hello(): void',
            lineStart: 2,
            lineEnd: 4,
            exported: false,
            parentName: 'NewName',
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });

      // Emit live change event (fs.watch format)
      mockFsWatcher.emit('change', 'change', 'src/service.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      // Verify updated symbols
      outline = store.getFileOutline(project.id, 'src/service.ts');
      expect(outline.length).toBe(2);
      expect(outline[0].name).toBe('NewName');
      expect(outline[1].name).toBe('hello');
      expect(outline[1].parentName).toBe('NewName');

      await watcher.stop();
    });
  });

  describe('Live delete → cleanup flow', () => {
    it('removes file data from the index on rename (file gone)', async () => {
      const filePath = `${projectPath}/src/deleted.ts`;

      mockFileContents.set(filePath, 'export const toBeDeleted = 42;');
      mockParseResults.set(filePath, {
        symbols: [
          {
            name: 'toBeDeleted',
            kind: 'variable',
            signature: 'const toBeDeleted = 42',
            lineStart: 1,
            lineEnd: 1,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });
      readdirpEntries = [{ basename: 'deleted.ts', fullPath: filePath }];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // Verify file is indexed
      const project = store.getProject(projectPath)!;
      expect(store.getFile(project.id, 'src/deleted.ts')).toBeDefined();

      // Simulate file deletion: remove from mockFileContents, emit rename
      mockFileContents.delete(filePath);
      mockFsWatcher.emit('change', 'rename', 'src/deleted.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      // Verify file is removed from the index
      expect(store.getFile(project.id, 'src/deleted.ts')).toBeUndefined();

      await watcher.stop();
    });

    it('removes symbols when a file is deleted', async () => {
      const filePath = `${projectPath}/src/temp.ts`;

      mockFileContents.set(filePath, 'export function tempFn() {}');
      mockParseResults.set(filePath, {
        symbols: [
          {
            name: 'tempFn',
            kind: 'function',
            signature: 'function tempFn()',
            lineStart: 1,
            lineEnd: 3,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });
      readdirpEntries = [{ basename: 'temp.ts', fullPath: filePath }];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      const project = store.getProject(projectPath)!;

      // Verify symbol is searchable
      let search = store.searchSymbols(project.id, 'tempFn');
      expect(search.length).toBe(1);

      // Delete the file
      mockFileContents.delete(filePath);
      mockFsWatcher.emit('change', 'rename', 'src/temp.ts');

      jest.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();

      // Symbol should no longer be found
      search = store.searchSymbols(project.id, 'tempFn');
      expect(search.length).toBe(0);

      await watcher.stop();
    });
  });

  describe('Indexing progress tracking', () => {
    it('reports indexing progress after initial scan', async () => {
      const file1 = `${projectPath}/src/a.ts`;
      const file2 = `${projectPath}/src/b.ts`;

      mockFileContents.set(file1, 'export const a = 1;');
      mockFileContents.set(file2, 'export const b = 2;');
      mockParseResults.set(file1, {
        symbols: [
          {
            name: 'a',
            kind: 'variable',
            signature: 'const a',
            lineStart: 1,
            lineEnd: 1,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });
      mockParseResults.set(file2, {
        symbols: [
          {
            name: 'b',
            kind: 'variable',
            signature: 'const b',
            lineStart: 1,
            lineEnd: 1,
            exported: true,
            parentName: null,
            docComment: null,
          },
        ],
        references: [],
        imports: [],
      });
      readdirpEntries = [
        { basename: 'a.ts', fullPath: file1 },
        { basename: 'b.ts', fullPath: file2 },
      ];

      const watcher = new CodeIntelligenceWatcher(indexer, projectPath, extensions);
      await watcher.start();

      // After start completes, scan is done
      const progress = watcher.indexingProgress;
      expect(progress).not.toBeNull();
      expect(progress!.discovered).toBe(2);
      expect(progress!.done).toBe(true);
      expect(progress!.indexed).toBe(2);

      await watcher.stop();
    });
  });
});
