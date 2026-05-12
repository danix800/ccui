/**
 * Store — Qualifier disambiguation and default export chain resolution
 *
 * Tests that upsertReferences correctly disambiguates same-name symbols using:
 * - qualifier matching (parent class/object name)
 * - import spec alias resolution
 * - default export → import chain linking
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import Database from 'better-sqlite3';

import { CodeIntelligenceStore } from '@server/code-intelligence/store';

describe('Store disambiguation', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;
  let projectId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
    const project = store.ensureProject('/test', 'test');
    projectId = project.id;
  });

  afterEach(() => {
    db.close();
  });

  describe('qualifier-based disambiguation', () => {
    it('resolves fs.readFile to the correct symbol when multiple readFile exist', () => {
      // File A has a class FsClient with method readFile
      const fileA = store.upsertFile(projectId, 'src/fs-client.ts', 'typescript', 'ha');
      store.upsertFileSymbols(fileA.id, [
        {
          name: 'FsClient',
          kind: 'class',
          signature: null,
          lineStart: 1,
          lineEnd: 20,
          exported: true,
          parentName: null,
          docComment: null,
        },
        {
          name: 'readFile',
          kind: 'method',
          signature: '(path: string): string',
          lineStart: 5,
          lineEnd: 10,
          exported: false,
          parentName: 'FsClient',
          docComment: null,
        },
      ]);

      // File B has a class HttpClient with method readFile
      const fileB = store.upsertFile(projectId, 'src/http-client.ts', 'typescript', 'hb');
      store.upsertFileSymbols(fileB.id, [
        {
          name: 'HttpClient',
          kind: 'class',
          signature: null,
          lineStart: 1,
          lineEnd: 20,
          exported: true,
          parentName: null,
          docComment: null,
        },
        {
          name: 'readFile',
          kind: 'method',
          signature: '(url: string): Promise<string>',
          lineStart: 5,
          lineEnd: 10,
          exported: false,
          parentName: 'HttpClient',
          docComment: null,
        },
      ]);

      // File C calls FsClient.readFile with qualifier 'FsClient'
      const fileC = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'hc');
      store.upsertFileSymbols(fileC.id, [
        {
          name: 'main',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 10,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      store.upsertReferences(fileC.id, [
        { symbolName: 'readFile', line: 5, refKind: 'call', qualifier: 'FsClient' },
      ]);

      // Verify the reference linked to FsClient.readFile (in fs-client.ts), not HttpClient.readFile
      const ref = db
        .prepare(
          `SELECT r.*, s.name as sym_name, f.path as sym_file, s.parent_id
           FROM ci_references r
           JOIN ci_symbols s ON s.id = r.symbol_id
           JOIN ci_files f ON f.id = s.file_id
           WHERE r.from_file_id = ? AND r.qualifier = 'FsClient'`
        )
        .get(fileC.id) as { sym_name: string; sym_file: string } | undefined;

      expect(ref).toBeDefined();
      expect(ref!.sym_name).toBe('readFile');
      expect(ref!.sym_file).toBe('src/fs-client.ts');
    });

    it('falls back to first match when qualifier does not match any parent', () => {
      const fileA = store.upsertFile(projectId, 'src/a.ts', 'typescript', 'ha');
      store.upsertFileSymbols(fileA.id, [
        {
          name: 'doStuff',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      const fileB = store.upsertFile(projectId, 'src/b.ts', 'typescript', 'hb');
      store.upsertFileSymbols(fileB.id, [
        {
          name: 'caller',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      // Call with unmatched qualifier — should still link (fallback)
      store.upsertReferences(fileB.id, [
        { symbolName: 'doStuff', line: 3, refKind: 'call', qualifier: 'unknown' },
      ]);

      const ref = db
        .prepare(
          `SELECT r.*, s.name as sym_name
           FROM ci_references r
           JOIN ci_symbols s ON s.id = r.symbol_id
           WHERE r.from_file_id = ?`
        )
        .get(fileB.id) as { sym_name: string } | undefined;

      expect(ref).toBeDefined();
      expect(ref!.sym_name).toBe('doStuff');
    });
  });

  describe('import alias disambiguation', () => {
    it('resolves qualifier via import alias to correct file', () => {
      // File A: export function readConfig()
      const fileA = store.upsertFile(projectId, 'src/config.ts', 'typescript', 'ha');
      store.upsertFileSymbols(fileA.id, [
        {
          name: 'readConfig',
          kind: 'function',
          signature: '(): Config',
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      // File B: export function readConfig() (different file, same name)
      const fileB = store.upsertFile(projectId, 'src/env.ts', 'typescript', 'hb');
      store.upsertFileSymbols(fileB.id, [
        {
          name: 'readConfig',
          kind: 'function',
          signature: '(): EnvConfig',
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      // File C: import * as config from './config'; config.readConfig()
      const fileC = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'hc');
      store.upsertFileSymbols(fileC.id, [
        {
          name: 'main',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 10,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      // Set up file dep
      store.upsertFileDeps(fileC.id, [{ source: 'src/config', isRelative: true }], projectId);

      // Set up import spec: 'config' is a namespace import from fileA
      store.upsertImportSpecs(fileC.id, [
        {
          localName: 'config',
          originalName: '*',
          isDefault: false,
          line: 1,
          toFileId: fileA.id,
        },
      ]);

      // Reference with qualifier 'config' → should resolve to fileA's readConfig
      store.upsertReferences(fileC.id, [
        { symbolName: 'readConfig', line: 5, refKind: 'call', qualifier: 'config' },
      ]);

      const ref = db
        .prepare(
          `SELECT r.*, s.name as sym_name, f.path as sym_file
           FROM ci_references r
           JOIN ci_symbols s ON s.id = r.symbol_id
           JOIN ci_files f ON f.id = s.file_id
           WHERE r.from_file_id = ? AND r.ref_kind = 'call'`
        )
        .get(fileC.id) as { sym_name: string; sym_file: string } | undefined;

      expect(ref).toBeDefined();
      expect(ref!.sym_name).toBe('readConfig');
      expect(ref!.sym_file).toBe('src/config.ts');
    });
  });

  describe('default export chain', () => {
    it('links default import usage to actual export symbol', () => {
      // File A: export default class Foo { bar() {} }
      const fileA = store.upsertFile(projectId, 'src/foo.ts', 'typescript', 'ha');
      store.upsertFileSymbols(fileA.id, [
        {
          name: 'Foo',
          kind: 'class',
          signature: 'class Foo',
          lineStart: 1,
          lineEnd: 10,
          exported: true,
          parentName: null,
          docComment: null,
          isDefaultExport: true,
        },
      ]);

      // File B: import MyFoo from './foo'; new MyFoo()
      const fileB = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'hb');
      store.upsertFileSymbols(fileB.id, [
        {
          name: 'run',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 10,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      // Set up file dep
      store.upsertFileDeps(fileB.id, [{ source: 'src/foo', isRelative: true }], projectId);

      // Set up import spec: 'MyFoo' is a default import from fileA
      store.upsertImportSpecs(fileB.id, [
        {
          localName: 'MyFoo',
          isDefault: true,
          line: 1,
          toFileId: fileA.id,
        },
      ]);

      // Reference 'MyFoo' — no symbol named 'MyFoo' exists anywhere,
      // but it should resolve via default export chain to Foo in fileA
      store.upsertReferences(fileB.id, [{ symbolName: 'MyFoo', line: 5, refKind: 'instantiate' }]);

      const ref = db
        .prepare(
          `SELECT r.*, s.name as sym_name, f.path as sym_file
           FROM ci_references r
           JOIN ci_symbols s ON s.id = r.symbol_id
           JOIN ci_files f ON f.id = s.file_id
           WHERE r.from_file_id = ? AND r.ref_kind = 'instantiate'`
        )
        .get(fileB.id) as { sym_name: string; sym_file: string } | undefined;

      expect(ref).toBeDefined();
      expect(ref!.sym_name).toBe('Foo');
      expect(ref!.sym_file).toBe('src/foo.ts');
    });

    it('does not create reference when default export symbol not found', () => {
      // File A has no default export
      const fileA = store.upsertFile(projectId, 'src/util.ts', 'typescript', 'ha');
      store.upsertFileSymbols(fileA.id, [
        {
          name: 'helper',
          kind: 'function',
          signature: '(): void',
          lineStart: 1,
          lineEnd: 5,
          exported: true,
          parentName: null,
          docComment: null,
        },
      ]);

      const fileB = store.upsertFile(projectId, 'src/main.ts', 'typescript', 'hb');
      store.upsertFileSymbols(fileB.id, []);

      // Import spec says 'Util' is default import, but fileA has no default export
      store.upsertImportSpecs(fileB.id, [
        {
          localName: 'Util',
          isDefault: true,
          line: 1,
          toFileId: fileA.id,
        },
      ]);

      store.upsertReferences(fileB.id, [{ symbolName: 'Util', line: 5, refKind: 'call' }]);

      const refs = db.prepare(`SELECT * FROM ci_references WHERE from_file_id = ?`).all(fileB.id);

      // No reference should be created since Util doesn't resolve to anything
      expect(refs).toHaveLength(0);
    });
  });

  describe('resolveFileId', () => {
    it('resolves exact path', () => {
      store.upsertFile(projectId, 'src/utils.ts', 'typescript', 'h1');
      expect(store.resolveFileId(projectId, 'src/utils.ts')).not.toBeNull();
    });

    it('resolves bare import with .ts extension', () => {
      store.upsertFile(projectId, 'src/utils.ts', 'typescript', 'h1');
      expect(store.resolveFileId(projectId, 'src/utils')).not.toBeNull();
    });

    it('resolves index file', () => {
      store.upsertFile(projectId, 'src/lib/index.ts', 'typescript', 'h1');
      expect(store.resolveFileId(projectId, 'src/lib')).not.toBeNull();
    });

    it('returns null for non-existent path', () => {
      expect(store.resolveFileId(projectId, 'src/nope')).toBeNull();
    });
  });
});
