/**
 * Code Intelligence — Performance Benchmark Tests
 *
 * Measures real-world performance of:
 *   1. WASM tree-sitter parsing
 *   2. Symbol / reference extraction
 *   3. Full index store writes (SQLite)
 *   4. Skeleton generation (PageRank + multi-signal scoring)
 *
 * Uses real project files and real WASM parsers (no mocks).
 * Runs outside of Jest VM so that WASM loading works correctly.
 *
 * Run: NODE_OPTIONS='--experimental-vm-modules' npx jest server/__tests__/code-intelligence-perf --no-coverage
 *
 * NOTE: tree-sitter WASM loading is incompatible with Jest's VM sandbox.
 * The actual parsing + extraction tests are delegated to a subprocess
 * (server/__tests__/perf-runner.ts) that runs under plain tsx.
 * The Jest test validates the runner's JSON output.
 */

import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';

import { generateSkeleton } from '@server/code-intelligence/skeleton';
import { CodeIntelligenceStore } from '@server/code-intelligence/store';

import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';

// ── Helpers ──────────────────────────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

/** High-resolution timer (ms, fractional) */
function hrMs(): number {
  const [s, ns] = process.hrtime();
  return s * 1000 + ns / 1_000_000;
}

// ── Types for runner output ──────────────────────────────────────────────────

interface ParseResult {
  file: string;
  lines: number;
  parseMs: number;
}

interface ExtractionResult {
  file: string;
  symbols: number;
  references: number;
  imports: number;
  extractMs: number;
}

interface IndexDataEntry {
  relPath: string;
  languageId: string;
  hash: string;
  symbols: ExtractedSymbol[];
  references: ExtractedReference[];
  imports: ExtractedImport[];
}

interface RunnerOutput {
  parseResults: ParseResult[];
  extractionResults: ExtractionResult[];
  indexData: IndexDataEntry[];
}

// ── Test 1 + 2: WASM Parsing & Extraction (via subprocess) ───────────────────

let runnerOutput: RunnerOutput;

beforeAll(() => {
  // Run the perf-runner script which loads real WASM outside of Jest VM
  const runnerPath = path.join(__dirname, 'perf-runner.ts');
  const raw = execSync(`node --import tsx ${runnerPath}`, {
    encoding: 'utf-8',
    cwd: PROJECT_ROOT,
    timeout: 60_000,
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  });
  // The runner outputs JSON preceded by console.table output.
  // Extract the JSON block after the sentinel line.
  const jsonStart = raw.indexOf('__PERF_JSON_START__');
  const jsonEnd = raw.indexOf('__PERF_JSON_END__');
  if (jsonStart === -1 || jsonEnd === -1) {
    console.log('Runner output:', raw);
    throw new Error('perf-runner did not produce expected JSON output');
  }
  const jsonStr = raw.substring(jsonStart + '__PERF_JSON_START__'.length, jsonEnd).trim();
  runnerOutput = JSON.parse(jsonStr);

  // Print the human-readable part (everything before the JSON)
  const humanOutput = raw.substring(0, jsonStart);
  if (humanOutput.trim()) {
    console.log(humanOutput);
  }
}, 60_000);

describe('WASM Parse Performance', () => {
  it('parses project files within 500ms each', () => {
    expect(runnerOutput.parseResults.length).toBeGreaterThan(0);

    console.log('\n--- WASM Parse Performance ---');
    console.table(runnerOutput.parseResults);

    for (const r of runnerOutput.parseResults) {
      expect(r.parseMs).toBeLessThan(500);
    }
  });
});

describe('Symbol / Reference Extraction Performance', () => {
  it('extracts symbols and references efficiently', () => {
    expect(runnerOutput.extractionResults.length).toBeGreaterThan(0);

    console.log('\n--- Symbol / Reference Extraction Performance ---');
    console.table(runnerOutput.extractionResults);

    // Sanity: every file produced at least some symbols
    for (const r of runnerOutput.extractionResults) {
      expect(r.symbols).toBeGreaterThan(0);
    }
  });
});

// ── Test 3: Full Index Store Write Performance ───────────────────────────────

describe('Full Index Store Write Performance', () => {
  let db: Database.Database;
  let store: CodeIntelligenceStore;

  beforeAll(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
    store = new CodeIntelligenceStore(db);
    store.initSchema();
  });

  afterAll(() => {
    db.close();
  });

  it('indexes files quickly', () => {
    const project = store.ensureProject(PROJECT_ROOT, 'ccui-perf-test');
    const writeResults: Array<{
      file: string;
      symbols: number;
      references: number;
      writeMs: number;
    }> = [];

    for (const entry of runnerOutput.indexData) {
      const t0 = hrMs();
      const file = store.upsertFile(project.id, entry.relPath, entry.languageId, entry.hash);
      store.upsertFileSymbols(file.id, entry.symbols);
      store.upsertReferences(file.id, entry.references);

      // Resolve relative imports
      const resolvedImports = entry.imports
        .filter((imp) => imp.isRelative)
        .map((imp) => {
          const dir = path.dirname(entry.relPath);
          const resolved = path.normalize(path.join(dir, imp.source));
          return { source: resolved, isRelative: true };
        });
      store.upsertFileDeps(file.id, resolvedImports, project.id);
      const elapsed = hrMs() - t0;

      writeResults.push({
        file: entry.relPath,
        symbols: entry.symbols.length,
        references: entry.references.length,
        writeMs: Math.round(elapsed * 100) / 100,
      });
    }

    console.log('\n--- Full Index Store Write Performance ---');
    console.table(writeResults);

    const stats = store.getProjectStats(project.id);

    console.log('\n--- Index Storage Summary (in-memory) ---');
    console.table([
      { metric: 'Files indexed', value: stats.fileCount },
      { metric: 'Symbols stored', value: stats.symbolCount },
      { metric: 'References stored', value: stats.referenceCount },
      { metric: 'File deps stored', value: stats.fileDepCount },
    ]);

    // All writes should be fast (in-memory DB)
    for (const r of writeResults) {
      expect(r.writeMs).toBeLessThan(500);
    }
  });

  it('generates skeleton within 200ms', () => {
    const project = store.getProject(PROJECT_ROOT);
    expect(project).toBeDefined();

    // Invalidate cache to force fresh generation
    store.invalidateSkeletonCache(project!.id);

    const t0 = hrMs();
    const result = generateSkeleton(store, project!.id, {
      tokenBudget: 2000,
      cacheTtlMs: 0, // disable cache for benchmark
    });
    const elapsed = hrMs() - t0;

    console.log('\n--- Skeleton Generation Performance ---');
    console.table([
      { metric: 'Generation time', value: `${Math.round(elapsed * 100) / 100} ms` },
      { metric: 'Token count', value: result.tokenCount },
      { metric: 'Content length (chars)', value: result.content.length },
    ]);

    console.log('\n--- Skeleton Output (first 2000 chars) ---');
    console.log(result.content.substring(0, 2000));

    expect(elapsed).toBeLessThan(200);
    expect(result.content.length).toBeGreaterThan(0);
    expect(result.tokenCount).toBeGreaterThan(0);
    expect(result.tokenCount).toBeLessThanOrEqual(2000);
  });
});
