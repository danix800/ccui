import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  SymbolOutline,
} from '@server/code-intelligence/types';
import type TreeSitter from 'web-tree-sitter';

/** Language parser interface — each language implements this */
export interface LanguageParser {
  /** File extensions this parser handles (e.g. ['.ts', '.tsx']) */
  extensions: string[];

  /** tree-sitter language identifier */
  languageId: string;

  /** Path to the WASM grammar file */
  wasmPath: string;

  /** Extract symbol definitions from AST */
  extractSymbols(tree: TreeSitter.Tree, sourceCode: string): ExtractedSymbol[];

  /** Extract references from AST */
  extractReferences(tree: TreeSitter.Tree, sourceCode: string): ExtractedReference[];

  /** Extract imports from AST */
  extractImports(tree: TreeSitter.Tree, sourceCode: string): ExtractedImport[];

  /** Render a symbol as an outline line (for Layer 1 output) */
  renderOutlineLine(symbol: SymbolOutline, indent: number): string;
}
