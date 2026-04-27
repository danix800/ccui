import { createRequire } from 'module';
import path from 'path';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  SymbolKind,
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

/** Extract doc comment above a node (Go uses // comments) */
function extractDocComment(node: TreeSitter.Node): string | null {
  const prev = node.previousNamedSibling;
  if (prev && prev.type === 'comment') {
    const text = nodeText(prev);
    if (text.startsWith('//')) {
      return text;
    }
  }
  return null;
}

/** Check if a name is exported in Go (starts with uppercase) */
function isGoExported(name: string): boolean {
  return /^[A-Z]/.test(name);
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

// ── Go Parser ───────────────────────────────────────────────────────────────

const require_ = createRequire(import.meta.url);
const wasmsDir = path.dirname(require_.resolve('tree-sitter-wasms/package.json'));

export const goParser: LanguageParser = {
  extensions: ['.go'],
  languageId: 'go',
  wasmPath: path.join(wasmsDir, 'out', 'tree-sitter-go.wasm'),

  extractSymbols(tree: TreeSitter.Tree, sourceCode: string): ExtractedSymbol[] {
    const symbols: ExtractedSymbol[] = [];
    const root = tree.rootNode;

    function visitNode(node: TreeSitter.Node): void {
      switch (node.type) {
        case 'function_declaration': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            symbols.push({
              name,
              kind: 'function',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isGoExported(name),
              parentName: null,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'method_declaration': {
          const nameNode = node.childForFieldName('name');
          const receiverNode = node.childForFieldName('receiver');
          if (nameNode) {
            const name = nodeText(nameNode);
            let parentName: string | null = null;
            if (receiverNode) {
              // Extract receiver type name: (r *RecvType) or (r RecvType)
              for (const child of receiverNode.namedChildren) {
                if (child.type === 'parameter_declaration') {
                  const typeNode = child.childForFieldName('type');
                  if (typeNode) {
                    const typeText = nodeText(typeNode);
                    // Strip pointer: *Foo -> Foo
                    parentName = typeText.replace(/^\*/, '');
                  }
                }
              }
            }
            symbols.push({
              name,
              kind: 'method',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isGoExported(name),
              parentName,
              docComment: extractDocComment(node),
            });
          }
          break;
        }

        case 'type_declaration': {
          // type_declaration contains type_spec children
          for (const child of node.namedChildren) {
            if (child.type === 'type_spec') {
              visitTypeSpec(child);
            }
          }
          break;
        }

        case 'const_declaration':
        case 'var_declaration': {
          const kind: SymbolKind = 'variable';
          for (const child of node.namedChildren) {
            if (child.type === 'const_spec' || child.type === 'var_spec') {
              const nameNode = child.childForFieldName('name');
              if (nameNode) {
                const name = nodeText(nameNode);
                symbols.push({
                  name,
                  kind,
                  signature: null,
                  lineStart: lineOf(child),
                  lineEnd: endLineOf(child),
                  exported: isGoExported(name),
                  parentName: null,
                  docComment: extractDocComment(node),
                });
              }
            }
          }
          break;
        }

        default:
          break;
      }

      // Recurse for top-level containers
      if (node.type === 'source_file') {
        for (const child of node.namedChildren) {
          visitNode(child);
        }
      }
    }

    function visitTypeSpec(node: TreeSitter.Node): void {
      const nameNode = node.childForFieldName('name');
      const typeNode = node.childForFieldName('type');
      if (!nameNode) return;

      const name = nodeText(nameNode);
      let kind: SymbolKind = 'type';

      if (typeNode) {
        switch (typeNode.type) {
          case 'struct_type':
            kind = 'class'; // struct maps to class
            break;
          case 'interface_type':
            kind = 'interface';
            break;
          default:
            kind = 'type'; // type alias
            break;
        }
      }

      symbols.push({
        name,
        kind,
        signature: null,
        lineStart: lineOf(node),
        lineEnd: endLineOf(node),
        exported: isGoExported(name),
        parentName: null,
        docComment: extractDocComment(node),
      });
    }

    visitNode(root);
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
            const name = getCallName(funcNode);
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

        case 'type_assertion_expression': {
          const typeNode = node.childForFieldName('type');
          if (typeNode) {
            const name = nodeText(typeNode);
            if (name && !isGoBuiltinType(name)) {
              refs.push({
                symbolName: name,
                line: lineOf(node),
                refKind: 'type_ref',
              });
            }
          }
          break;
        }

        case 'composite_literal': {
          const typeNode = node.childForFieldName('type');
          if (typeNode) {
            const name = nodeText(typeNode);
            if (name && !isGoBuiltinType(name)) {
              refs.push({
                symbolName: name,
                line: lineOf(node),
                refKind: 'instantiate',
              });
            }
          }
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
      if (child.type === 'import_declaration') {
        // Single import: import "pkg"
        const pathNode = child.childForFieldName('path');
        if (pathNode) {
          addImport(pathNode, imports);
        }
        // Block import: import ( "pkg1"; "pkg2" )
        for (const specChild of child.namedChildren) {
          if (specChild.type === 'import_spec_list') {
            for (const spec of specChild.namedChildren) {
              if (spec.type === 'import_spec') {
                const specPath = spec.childForFieldName('path');
                if (specPath) {
                  addImport(specPath, imports);
                }
              }
            }
          } else if (specChild.type === 'import_spec') {
            const specPath = specChild.childForFieldName('path');
            if (specPath) {
              addImport(specPath, imports);
            }
          }
        }
      }
    }

    return imports;
  },

  renderOutlineLine(symbol: SymbolOutline, indent: number): string {
    const prefix = ' '.repeat(indent);
    const lineRange =
      symbol.lineStart === symbol.lineEnd
        ? `L${symbol.lineStart}`
        : `L${symbol.lineStart}-L${symbol.lineEnd}`;

    // Map internal kinds to Go-idiomatic display
    const kindMap: Record<string, string> = {
      class: 'struct',
      interface: 'interface',
      type: 'type',
      function: 'func',
      method: 'func',
      variable: 'var',
    };
    const displayKind = kindMap[symbol.kind] || symbol.kind;

    if (symbol.signature) {
      return `${prefix}${symbol.signature}  // ${lineRange}`;
    }
    return `${prefix}${displayKind} ${symbol.name}  // ${lineRange}`;
  },
};

// ── Helper functions ────────────────────────────────────────────────────────

function getCallName(node: TreeSitter.Node): string | null {
  if (node.type === 'identifier') {
    return nodeText(node);
  }
  if (node.type === 'selector_expression') {
    const fieldNode = node.childForFieldName('field');
    return fieldNode ? nodeText(fieldNode) : null;
  }
  return null;
}

function addImport(pathNode: TreeSitter.Node, imports: ExtractedImport[]): void {
  const raw = nodeText(pathNode).replace(/["`]/g, '');
  imports.push({
    source: raw,
    isRelative: raw.startsWith('.'),
  });
}

const GO_BUILTIN_TYPES = new Set([
  'bool',
  'byte',
  'complex64',
  'complex128',
  'error',
  'float32',
  'float64',
  'int',
  'int8',
  'int16',
  'int32',
  'int64',
  'rune',
  'string',
  'uint',
  'uint8',
  'uint16',
  'uint32',
  'uint64',
  'uintptr',
  'any',
  'comparable',
]);

function isGoBuiltinType(name: string): boolean {
  return GO_BUILTIN_TYPES.has(name);
}
