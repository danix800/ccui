/**
 * Worker thread script for parallel file parsing.
 *
 * Each worker initializes its own tree-sitter WASM runtime and parser registry,
 * then processes parse requests sent via parentPort.
 */

import { createRequire } from 'module';
import path from 'path';
import { parentPort } from 'worker_threads';

import { ensureDylinkCompat } from '@server/code-intelligence/wasm-compat';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
} from '@server/code-intelligence/types';
import type { Language, Parser, Tree } from 'web-tree-sitter';

type TreeSitterModule = { Parser: typeof Parser; Language: typeof Language };

const require_ = createRequire(import.meta.url);
const TreeSitter = require_('web-tree-sitter') as TreeSitterModule;

/** Message sent to worker */
export interface ParseRequest {
  id: number;
  content: string;
  filePath: string;
}

/** Message returned from worker on successful parse */
export interface ParseResponse {
  id: number;
  success: boolean;
  languageId?: string;
  symbols?: ExtractedSymbol[];
  references?: ExtractedReference[];
  imports?: ExtractedImport[];
  error?: string;
}

// ── Worker State ──────────────────────────────────────────────────────────────

let treeSitterParser: Parser | null = null;
const languages = new Map<string, Language>();
const extToParser = new Map<string, LanguageParser>();

async function initWorker(): Promise<void> {
  const wasmPath = path.join(
    path.dirname(require_.resolve('web-tree-sitter')),
    'web-tree-sitter.wasm'
  );

  await TreeSitter.Parser.init({
    locateFile: () => wasmPath,
  });

  treeSitterParser = new TreeSitter.Parser();

  // Import all parsers
  const [tsModule, pyModule, goModule, rustModule] = await Promise.all([
    import('@server/code-intelligence/parsers/typescript'),
    import('@server/code-intelligence/parsers/python'),
    import('@server/code-intelligence/parsers/go'),
    import('@server/code-intelligence/parsers/rust'),
  ]);

  // Register extension → parser mappings
  const allParsers: LanguageParser[] = [
    tsModule.typescriptParser,
    tsModule.tsxParser,
    tsModule.javascriptParser,
    pyModule.pythonParser,
    goModule.goParser,
    rustModule.rustParser,
  ];

  for (const parser of allParsers) {
    for (const ext of parser.extensions) {
      extToParser.set(ext, parser);
    }
  }
}

async function loadLanguage(parser: LanguageParser): Promise<Language> {
  const cached = languages.get(parser.languageId);
  if (cached) return cached;

  const compatPath = ensureDylinkCompat(parser.wasmPath);
  const lang = await TreeSitter.Language.load(compatPath);
  languages.set(parser.languageId, lang);
  return lang;
}

async function handleParse(request: ParseRequest): Promise<ParseResponse> {
  if (!treeSitterParser) {
    return { id: request.id, success: false, error: 'Worker not initialized' };
  }

  const ext = path.extname(request.filePath).toLowerCase();
  const parser = extToParser.get(ext);
  if (!parser) {
    return {
      id: request.id,
      success: false,
      error: `No parser for extension: ${ext}`,
    };
  }

  try {
    const lang = await loadLanguage(parser);
    treeSitterParser.setLanguage(lang);
    const tree: Tree | null = treeSitterParser.parse(request.content);

    if (!tree) {
      return { id: request.id, success: false, error: 'Parse returned null' };
    }

    try {
      const symbols = parser.extractSymbols(tree, request.content);
      const references = parser.extractReferences(tree, request.content);
      const imports = parser.extractImports(tree, request.content);

      return {
        id: request.id,
        success: true,
        languageId: parser.languageId,
        symbols,
        references,
        imports,
      };
    } finally {
      tree.delete();
    }
  } catch (err) {
    return {
      id: request.id,
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

if (parentPort) {
  const port = parentPort;

  initWorker()
    .then(() => {
      port.postMessage({ type: 'ready' });

      port.on('message', (msg: ParseRequest | { type: 'shutdown' }) => {
        if ('type' in msg && msg.type === 'shutdown') {
          treeSitterParser?.delete();
          treeSitterParser = null;
          languages.clear();
          process.exit(0);
        }

        void handleParse(msg as ParseRequest).then((response) => {
          port.postMessage(response);
        });
      });
    })
    .catch((err) => {
      port.postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
      process.exit(1);
    });
}
