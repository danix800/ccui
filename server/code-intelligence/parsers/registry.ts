import { createRequire } from 'module';
import path from 'path';

import { ensureDylinkCompat } from '@server/code-intelligence/wasm-compat';
import { createLogger } from '@server/utils/logger';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type { Language, Parser, Tree } from 'web-tree-sitter';

type TreeSitterModule = { Parser: typeof Parser; Language: typeof Language };

// web-tree-sitter is a CJS module. Under `tsx` it gets a default export;
// under native Node.js ESM (Jest globalSetup) it does not. Use createRequire
// for a consistent CJS import that works in both runtimes.
const require_ = createRequire(import.meta.url);
const TreeSitter = require_('web-tree-sitter') as TreeSitterModule;

const log = createLogger(import.meta.url);

/** Manages tree-sitter language parsers */
export class ParserRegistry {
  private parsers = new Map<string, LanguageParser>();
  private extToParser = new Map<string, LanguageParser>();
  private languages = new Map<string, Language>();
  private treeSitterParser: Parser | null = null;
  private initialized = false;

  /** Register a language parser */
  register(parser: LanguageParser): void {
    this.parsers.set(parser.languageId, parser);
    for (const ext of parser.extensions) {
      this.extToParser.set(ext, parser);
    }
    log.debug('Registered parser', {
      languageId: parser.languageId,
      extensions: parser.extensions,
    });
  }

  /** Initialize tree-sitter WASM runtime */
  async init(): Promise<void> {
    if (this.initialized) return;

    const wasmPath = path.join(
      path.dirname(require_.resolve('web-tree-sitter')),
      'web-tree-sitter.wasm'
    );

    await TreeSitter.Parser.init({
      locateFile: () => wasmPath,
    });

    this.treeSitterParser = new TreeSitter.Parser();
    this.initialized = true;
    log.info('tree-sitter WASM runtime initialized');
  }

  /** Load a grammar WASM file and cache the language */
  async loadLanguage(parser: LanguageParser): Promise<Language> {
    const cached = this.languages.get(parser.languageId);
    if (cached) return cached;

    const compatPath = ensureDylinkCompat(parser.wasmPath);
    const lang = await TreeSitter.Language.load(compatPath);
    this.languages.set(parser.languageId, lang);
    log.info('Loaded language grammar', { languageId: parser.languageId });
    return lang;
  }

  /** Get a parser for a file extension */
  getParserForFile(filePath: string): LanguageParser | undefined {
    const ext = path.extname(filePath).toLowerCase();
    return this.extToParser.get(ext);
  }

  /** Parse source code and return the AST tree */
  async parse(sourceCode: string, parser: LanguageParser): Promise<Tree | null> {
    if (!this.treeSitterParser) {
      throw new Error('ParserRegistry not initialized — call init() first');
    }

    const lang = await this.loadLanguage(parser);
    this.treeSitterParser.setLanguage(lang);
    return this.treeSitterParser.parse(sourceCode);
  }

  /** Get all supported file extensions */
  getSupportedExtensions(): string[] {
    return [...this.extToParser.keys()];
  }

  /** Check if a file extension is supported */
  isSupported(filePath: string): boolean {
    return this.getParserForFile(filePath) !== undefined;
  }

  /** Clean up resources */
  dispose(): void {
    this.treeSitterParser?.delete();
    this.treeSitterParser = null;
    this.languages.clear();
    this.initialized = false;
  }
}
