/**
 * Performance benchmark runner — runs outside Jest VM so WASM loading works.
 *
 * Outputs human-readable tables to stderr, then a JSON payload between
 * __PERF_JSON_START__ and __PERF_JSON_END__ sentinels to stdout.
 *
 * Invoked by code-intelligence-perf.test.ts via execSync.
 *
 * NOTE: tree-sitter-wasms 0.1.x ships old-format 'dylink' sections,
 * but web-tree-sitter 0.26.x requires 'dylink.0'. This runner converts
 * WASM grammars on-the-fly before loading.
 */

import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import { createLogger } from '@server/utils/logger';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';

const log = createLogger(import.meta.url);

// ── Helpers ──────────────────────────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const require_ = createRequire(import.meta.url);

function readTestFile(relPath: string) {
  const absPath = path.join(PROJECT_ROOT, relPath);
  const content = fs.readFileSync(absPath, 'utf-8');
  const lineCount = content.split('\n').length;
  return { absPath, relPath, content, lineCount };
}

function hrMs(): number {
  const [s, ns] = process.hrtime();
  return s * 1000 + ns / 1_000_000;
}

// ── dylink → dylink.0 converter ─────────────────────────────────────────────

/**
 * Convert old-format 'dylink' WASM custom section to 'dylink.0' format.
 * Required because web-tree-sitter >=0.24 expects dylink.0 but
 * tree-sitter-wasms 0.1.x ships old dylink.
 */
function convertDylinkToV0(wasmBuf: Buffer): Buffer {
  const buf = Buffer.from(wasmBuf);

  // Must start with WASM magic + custom section (id=0) at offset 8
  let offset = 8;
  if (buf[offset] !== 0) return buf;
  offset++;

  // Read section_size (LEB128)
  let sectionSize = 0;
  let shift = 0;
  let byte: number;
  do {
    byte = buf[offset++];
    sectionSize |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);

  // Read name_len (LEB128) + name
  let nameLen = 0;
  shift = 0;
  do {
    byte = buf[offset++];
    nameLen |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);

  const name = buf.toString('utf8', offset, offset + nameLen);
  if (name !== 'dylink') return buf; // already new format or unknown
  offset += nameLen;

  // Read old-format fields
  function readULEB128(): number {
    let r = 0;
    let s = 0;
    let b: number;
    do {
      b = buf[offset++];
      r |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return r;
  }

  const memSize = readULEB128();
  const memAlign = readULEB128();
  const tableSize = readULEB128();
  const tableAlign = readULEB128();
  const neededCount = readULEB128();
  const neededLibs: string[] = [];
  for (let i = 0; i < neededCount; i++) {
    const len = readULEB128();
    neededLibs.push(buf.toString('utf8', offset, offset + len));
    offset += len;
  }

  // Encode helpers
  function encodeLEB128(value: number): Buffer {
    const bytes: number[] = [];
    do {
      let b = value & 0x7f;
      value >>= 7;
      if (value !== 0) b |= 0x80;
      bytes.push(b);
    } while (value !== 0);
    return Buffer.from(bytes);
  }

  // Build WASM_DYLINK_MEM_INFO subsection (type 1)
  const memInfo = Buffer.concat([
    encodeLEB128(memSize),
    encodeLEB128(memAlign),
    encodeLEB128(tableSize),
    encodeLEB128(tableAlign),
  ]);
  const memInfoSub = Buffer.concat([
    Buffer.from([1]), // WASM_DYLINK_MEM_INFO
    encodeLEB128(memInfo.length),
    memInfo,
  ]);

  // Build WASM_DYLINK_NEEDED subsection (type 2)
  let neededSub = Buffer.alloc(0);
  if (neededCount > 0) {
    const parts: Buffer[] = [encodeLEB128(neededCount)];
    for (const lib of neededLibs) {
      const libBuf = Buffer.from(lib, 'utf8');
      parts.push(encodeLEB128(libBuf.length), libBuf);
    }
    const neededData = Buffer.concat(parts);
    neededSub = Buffer.concat([
      Buffer.from([2]), // WASM_DYLINK_NEEDED
      encodeLEB128(neededData.length),
      neededData,
    ]);
  }

  // Build new section
  const newName = Buffer.from('dylink.0', 'utf8');
  const newNameWithLen = Buffer.concat([encodeLEB128(newName.length), newName]);
  const sectionContent = Buffer.concat([newNameWithLen, memInfoSub, neededSub]);
  const newSection = Buffer.concat([
    Buffer.from([0]), // custom section id
    encodeLEB128(sectionContent.length),
    sectionContent,
  ]);

  // Find end of old section
  let tempOffset = 9;
  do {
    byte = buf[tempOffset++];
  } while (byte & 0x80);
  const oldSectionEnd = tempOffset + sectionSize;

  return Buffer.concat([buf.subarray(0, 8), newSection, buf.subarray(oldSectionEnd)]);
}

/**
 * Ensure a WASM file has dylink.0 format. Returns path to a usable WASM file
 * (either the original if already compatible, or a converted temp file).
 */
function ensureDylinkV0(origPath: string, tmpDir: string): string {
  const buf = fs.readFileSync(origPath);

  // Quick check: byte 11 should start the name; 'dylink.0' has length 8
  // Old format: offset 10 = 0x06 ('dylink' length), then 'd','y','l','i','n','k'
  // New format: offset 10 = 0x08, then 'd','y','l','i','n','k','.','0'
  if (buf.length > 20 && buf[10] === 8 && buf.toString('utf8', 11, 19) === 'dylink.0') {
    return origPath; // already compatible
  }

  const converted = convertDylinkToV0(buf);
  const basename = path.basename(origPath);
  const tmpPath = path.join(tmpDir, basename);
  fs.writeFileSync(tmpPath, converted);
  log.info('Converted WASM dylink → dylink.0', { file: basename });
  return tmpPath;
}

// ── Parser setup with converted WASMs ────────────────────────────────────────

type TreeSitterModule = { Parser: any; Language: any };

async function createParsers(tmpDir: string) {
  const TreeSitter = require_('web-tree-sitter') as TreeSitterModule;

  // Init WASM runtime
  const runtimeWasmPath = path.join(
    path.dirname(require_.resolve('web-tree-sitter')),
    'web-tree-sitter.wasm'
  );
  await TreeSitter.Parser.init({ locateFile: () => runtimeWasmPath });

  const parser = new TreeSitter.Parser();
  const languages = new Map<string, any>();

  // Grammar WASM paths
  const wasmsDir = path.dirname(require_.resolve('tree-sitter-wasms/package.json'));
  const tsWasmOrig = path.join(wasmsDir, 'out', 'tree-sitter-typescript.wasm');
  const tsxWasmOrig = path.join(wasmsDir, 'out', 'tree-sitter-tsx.wasm');

  // Convert if needed
  const tsWasm = ensureDylinkV0(tsWasmOrig, tmpDir);
  const tsxWasm = ensureDylinkV0(tsxWasmOrig, tmpDir);

  // Load languages
  const tsLang = await TreeSitter.Language.load(tsWasm);
  const tsxLang = await TreeSitter.Language.load(tsxWasm);
  languages.set('typescript', tsLang);
  languages.set('tsx', tsxLang);

  return {
    parse: async (content: string, langId: string) => {
      parser.setLanguage(languages.get(langId));
      return parser.parse(content);
    },
    dispose: () => {
      parser.delete();
    },
  };
}

// ── Import the actual parser extractors ──────────────────────────────────────

async function importParsers() {
  // Dynamic import to get the parser's extract functions
  const { typescriptParser, tsxParser } =
    await import('@server/code-intelligence/parsers/typescript');
  return { typescriptParser, tsxParser };
}

// ── Test files ───────────────────────────────────────────────────────────────

interface TestFileEntry {
  relPath: string;
  parserId: string; // 'typescript' or 'tsx'
}

const TEST_FILES: TestFileEntry[] = [
  { relPath: 'server/code-intelligence/indexer.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/query.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/skeleton.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/watcher.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/parsers/typescript.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/parsers/rust.ts', parserId: 'typescript' },
  { relPath: 'server/code-intelligence/store.ts', parserId: 'typescript' },
  { relPath: 'src/features/chat/components/ChatInterface.tsx', parserId: 'tsx' },
];

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-perf-'));

  try {
    const treeSitter = await createParsers(tmpDir);
    const { typescriptParser, tsxParser } = await importParsers();

    const parserMap: Record<string, LanguageParser> = {
      typescript: typescriptParser,
      tsx: tsxParser,
    };

    // Warm-up: parse small files to stabilize
    for (const entry of TEST_FILES.slice(0, 2)) {
      const { content } = readTestFile(entry.relPath);
      const tree = await treeSitter.parse(content, entry.parserId);
      tree?.delete();
    }

    // ── Test 1: WASM Parse Performance ────────────────────────────────────

    const parseResults: Array<{ file: string; lines: number; parseMs: number }> = [];

    for (const entry of TEST_FILES) {
      const { relPath, content, lineCount } = readTestFile(entry.relPath);
      const t0 = hrMs();
      const tree = await treeSitter.parse(content, entry.parserId);
      const elapsed = hrMs() - t0;
      tree?.delete();

      parseResults.push({
        file: relPath,
        lines: lineCount,
        parseMs: Math.round(elapsed * 100) / 100,
      });
    }

    console.error('\n--- WASM Parse Performance ---');
    console.error(formatTable(parseResults));

    // ── Test 2: Symbol / Reference Extraction ─────────────────────────────

    const extractionResults: Array<{
      file: string;
      symbols: number;
      references: number;
      imports: number;
      extractMs: number;
    }> = [];

    const indexData: Array<{
      relPath: string;
      languageId: string;
      hash: string;
      symbols: ExtractedSymbol[];
      references: ExtractedReference[];
      imports: ExtractedImport[];
    }> = [];

    for (const entry of TEST_FILES) {
      const { relPath, content } = readTestFile(entry.relPath);
      const parser = parserMap[entry.parserId];
      const tree = await treeSitter.parse(content, entry.parserId);

      if (!tree) {
        console.error(`WARN: Failed to parse ${relPath}`);
        continue;
      }

      const t0 = hrMs();
      const symbols = parser.extractSymbols(tree, content);
      const refs = parser.extractReferences(tree, content);
      const imports = parser.extractImports(tree, content);
      const elapsed = hrMs() - t0;

      tree.delete();

      extractionResults.push({
        file: relPath,
        symbols: symbols.length,
        references: refs.length,
        imports: imports.length,
        extractMs: Math.round(elapsed * 100) / 100,
      });

      indexData.push({
        relPath,
        languageId: parser.languageId,
        hash: crypto.createHash('sha256').update(content).digest('hex'),
        symbols,
        references: refs,
        imports,
      });
    }

    console.error('\n--- Symbol / Reference Extraction Performance ---');
    console.error(formatTable(extractionResults));

    // ── Output JSON for Jest consumer ─────────────────────────────────────

    treeSitter.dispose();

    const output = { parseResults, extractionResults, indexData };
    process.stdout.write('__PERF_JSON_START__\n');
    process.stdout.write(JSON.stringify(output));
    process.stdout.write('\n__PERF_JSON_END__\n');
  } finally {
    // Clean up temp dir
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ── Simple table formatter ──────────────────────────────────────────────────

function formatTable(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '(empty)';
  const keys = Object.keys(rows[0]);
  const widths = keys.map((k) => Math.max(k.length, ...rows.map((r) => String(r[k]).length)));
  const header = keys.map((k, i) => k.padEnd(widths[i])).join(' | ');
  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
  const body = rows
    .map((r) => keys.map((k, i) => String(r[k]).padEnd(widths[i])).join(' | '))
    .join('\n');
  return `${header}\n${sep}\n${body}`;
}

main().catch((err) => {
  console.error('perf-runner failed:', err);
  process.exit(1);
});
