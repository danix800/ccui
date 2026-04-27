import { createRequire } from 'module';
import path from 'path';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  SymbolOutline,
} from '@server/code-intelligence/types';
import type TreeSitter from 'web-tree-sitter';

// ── Helpers ─────────────────────────────────────────────────────────────────

function nodeText(node: TreeSitter.Node): string {
  return node.text;
}

function lineOf(node: TreeSitter.Node): number {
  return node.startPosition.row + 1;
}

function endLineOf(node: TreeSitter.Node): number {
  return node.endPosition.row + 1;
}

/** Extract doc comment above a node (Rust uses /// or //! comments) */
function extractDocComment(node: TreeSitter.Node): string | null {
  const prev = node.previousNamedSibling;
  if (prev && (prev.type === 'line_comment' || prev.type === 'block_comment')) {
    const text = nodeText(prev);
    if (text.startsWith('///') || text.startsWith('//!')) {
      return text;
    }
  }
  return null;
}

/** Check if a Rust item is pub */
function isRustPub(node: TreeSitter.Node): boolean {
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child && child.type === 'visibility_modifier') return true;
  }
  return false;
}

/** Get function signature from AST node */
function extractSignature(node: TreeSitter.Node, sourceCode: string): string | null {
  const bodyNode = node.childForFieldName('body');
  if (bodyNode) {
    const sigText = sourceCode.substring(node.startIndex, bodyNode.startIndex).trim();
    return sigText || null;
  }
  const text = nodeText(node);
  const firstLine = text.split('\n')[0];
  return firstLine?.trim() || null;
}

// ── Rust Parser ─────────────────────────────────────────────────────────────

const require_ = createRequire(import.meta.url);
const wasmsDir = path.dirname(require_.resolve('tree-sitter-wasms/package.json'));

export const rustParser: LanguageParser = {
  extensions: ['.rs'],
  languageId: 'rust',
  wasmPath: path.join(wasmsDir, 'out', 'tree-sitter-rust.wasm'),

  extractSymbols(tree: TreeSitter.Tree, sourceCode: string): ExtractedSymbol[] {
    const symbols: ExtractedSymbol[] = [];
    const root = tree.rootNode;

    function visitNode(node: TreeSitter.Node, parentName: string | null): void {
      switch (node.type) {
        case 'function_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: parentName ? 'method' : 'function',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'struct_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'class', // struct maps to class
              signature: null,
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'enum_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'enum',
              signature: null,
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'trait_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'interface', // trait maps to interface
              signature: null,
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });

            // Visit trait body for method declarations
            const body = node.childForFieldName('body');
            if (body) {
              for (const child of body.namedChildren) {
                visitNode(child, name);
              }
            }
          }
          return;
        }

        case 'impl_item': {
          // impl Foo { ... } or impl Trait for Foo { ... }
          const implName = getImplName(node);
          if (implName) {
            symbols.push({
              name: implName,
              kind: 'namespace', // impl block maps to namespace
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: false,
              parentName,
              docComment: extractDocComment(node),
            });

            // Visit impl body for methods
            const body = node.childForFieldName('body');
            if (body) {
              for (const child of body.namedChildren) {
                visitNode(child, implName);
              }
            }
          }
          return;
        }

        case 'type_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'type',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'const_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'variable',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'static_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'variable',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'mod_item': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'namespace',
              signature: null,
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isRustPub(node),
              parentName,
              docComment: extractDocComment(node),
            });

            // Visit mod body
            const body = node.childForFieldName('body');
            if (body) {
              for (const child of body.namedChildren) {
                visitNode(child, name);
              }
            }
          }
          return;
        }

        case 'macro_definition': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'function', // macro_rules! maps to function
              signature: `macro_rules! ${name}`,
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: false,
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        default:
          break;
      }

      // Recurse for top-level
      if (node.type === 'source_file') {
        for (const child of node.namedChildren) {
          visitNode(child, parentName);
        }
      }
    }

    visitNode(root, null);
    return symbols;
  },

  extractReferences(tree: TreeSitter.Tree, _sourceCode: string): ExtractedReference[] {
    const refs: ExtractedReference[] = [];
    const root = tree.rootNode;

    function visitForRefs(node: TreeSitter.Node): void {
      switch (node.type) {
        case 'call_expression': {
          const funcNode = node.childForFieldName('function');
          if (funcNode) {
            const name = getRustCallName(funcNode);
            if (name) {
              refs.push({
                symbolName: name,
                line: lineOf(node),
                refKind: 'call',
              });
            }
          }
          break;
        }

        case 'method_call_expression': {
          // Rust has a dedicated node type for method calls: obj.method(args)
          // The 'name' field gives us the method identifier directly.
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            refs.push({
              symbolName: nodeText(nameNode),
              line: lineOf(node),
              refKind: 'call',
            });
          }
          break;
        }

        case 'use_declaration': {
          // use crate::foo::bar — extract the leaf identifiers
          extractUseRefs(node, refs);
          break;
        }

        default:
          break;
      }

      for (const child of node.namedChildren) {
        visitForRefs(child);
      }
    }

    visitForRefs(root);
    return refs;
  },

  extractImports(tree: TreeSitter.Tree, _sourceCode: string): ExtractedImport[] {
    const imports: ExtractedImport[] = [];
    const root = tree.rootNode;

    for (const child of root.namedChildren) {
      if (child.type === 'use_declaration') {
        const text = nodeText(child)
          .replace(/^use\s+/, '')
          .replace(/;$/, '')
          .trim();

        // Determine relative imports
        const isRelative = text.startsWith('self::') || text.startsWith('super::');
        const isCrate = text.startsWith('crate::');

        imports.push({
          source: text,
          isRelative: isRelative || isCrate,
        });
      }
    }

    return imports;
  },

  renderOutlineLine(symbol: SymbolOutline, indent: number): string {
    const prefix = ' '.repeat(indent);
    const pubTag = symbol.exported ? 'pub ' : '';
    const lineRange =
      symbol.lineStart === symbol.lineEnd
        ? `L${symbol.lineStart}`
        : `L${symbol.lineStart}-L${symbol.lineEnd}`;

    // Map internal kinds to Rust-idiomatic display
    const kindMap: Record<string, string> = {
      class: 'struct',
      interface: 'trait',
      namespace: 'impl',
      type: 'type',
      function: 'fn',
      method: 'fn',
      variable: 'const',
      enum: 'enum',
    };
    const displayKind = kindMap[symbol.kind] || symbol.kind;

    if (symbol.signature) {
      return `${prefix}${pubTag}${symbol.signature}  // ${lineRange}`;
    }
    return `${prefix}${pubTag}${displayKind} ${symbol.name}  // ${lineRange}`;
  },
};

// ── Helper functions ────────────────────────────────────────────────────────

function getRustCallName(node: TreeSitter.Node): string | null {
  if (node.type === 'identifier') {
    return nodeText(node);
  }
  if (node.type === 'scoped_identifier') {
    const nameNode = node.childForFieldName('name');
    return nameNode ? nodeText(nameNode) : null;
  }
  if (node.type === 'field_expression') {
    const fieldNode = node.childForFieldName('field');
    return fieldNode ? nodeText(fieldNode) : null;
  }
  return null;
}

function getImplName(node: TreeSitter.Node): string | null {
  // impl Foo { ... } → type field = "Foo"
  // impl Trait for Foo { ... } → type field = "Foo", trait field present
  const typeNode = node.childForFieldName('type');
  const traitNode = node.childForFieldName('trait');

  if (!typeNode) return null;

  const typeName = nodeText(typeNode);
  if (traitNode) {
    return `${nodeText(traitNode)} for ${typeName}`;
  }
  return typeName;
}

function extractUseRefs(node: TreeSitter.Node, refs: ExtractedReference[]): void {
  // Walk the use tree to find identifiers
  const text = nodeText(node);
  // Extract the last path segment(s) as references
  // e.g. use std::collections::HashMap → HashMap
  // e.g. use crate::module::{Foo, Bar} → Foo, Bar
  const braceMatch = text.match(/\{([^}]+)\}/);
  if (braceMatch) {
    const items = braceMatch[1].split(',').map((s) => s.trim());
    for (const item of items) {
      const name = item.split('::').pop()?.split(' as ')[0]?.trim();
      if (name && name !== '*' && name !== 'self') {
        refs.push({
          symbolName: name,
          line: lineOf(node),
          refKind: 'import',
        });
      }
    }
  } else {
    // Single import: use foo::Bar;
    const segments = text
      .replace(/^use\s+/, '')
      .replace(/;$/, '')
      .split('::');
    const lastName = segments.pop()?.trim();
    if (lastName && lastName !== '*' && lastName !== 'self') {
      refs.push({
        symbolName: lastName,
        line: lineOf(node),
        refKind: 'import',
      });
    }
  }
}
