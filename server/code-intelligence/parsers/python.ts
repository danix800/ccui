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

/** Extract docstring or comment above a node */
function extractDocComment(node: TreeSitter.Node): string | null {
  // Check for preceding comment
  const prev = node.previousNamedSibling;
  if (prev && prev.type === 'comment') {
    return nodeText(prev);
  }
  return null;
}

/** Extract docstring from the first statement of a function/class body */
function extractDocstring(node: TreeSitter.Node): string | null {
  const body = node.childForFieldName('body');
  if (!body) return null;

  const firstChild = body.namedChildren[0];
  if (firstChild?.type === 'expression_statement') {
    const expr = firstChild.namedChildren[0];
    if (expr?.type === 'string' || expr?.type === 'concatenated_string') {
      return nodeText(expr);
    }
  }
  return null;
}

/** Get function signature (def line) */
function extractSignature(node: TreeSitter.Node, sourceCode: string): string | null {
  const bodyNode = node.childForFieldName('body');
  if (bodyNode) {
    const sigText = sourceCode.substring(node.startIndex, bodyNode.startIndex).trim();
    // Remove trailing colon
    return sigText.replace(/:$/, '').trim() || null;
  }
  const text = nodeText(node);
  const firstLine = text.split('\n')[0];
  return firstLine?.trim().replace(/:$/, '').trim() || null;
}

/** Check if node has decorator(s) */
function extractDecorators(node: TreeSitter.Node): string[] {
  const decorators: string[] = [];
  // In tree-sitter-python, decorators are children of 'decorated_definition'
  const parent = node.parent;
  if (parent?.type === 'decorated_definition') {
    for (const child of parent.namedChildren) {
      if (child.type === 'decorator') {
        decorators.push(nodeText(child));
      }
    }
  }
  return decorators;
}

// ── Python Parser ───────────────────────────────────────────────────────────

const require_ = createRequire(import.meta.url);
const wasmsDir = path.dirname(require_.resolve('tree-sitter-wasms/package.json'));

export const pythonParser: LanguageParser = {
  extensions: ['.py'],
  languageId: 'python',
  wasmPath: path.join(wasmsDir, 'out', 'tree-sitter-python.wasm'),

  /**
   * Resolve Python relative import to a project-relative path.
   * Leading dots encode the parent level:
   *   `.foo.bar`  → same dir   → `<dir>/foo/bar`
   *   `..foo.bar` → parent dir → `<dir>/../foo/bar`
   */
  resolveImportPath(source: string, fromFileDir: string): string {
    let dotCount = 0;
    while (dotCount < source.length && source[dotCount] === '.') {
      dotCount++;
    }

    const modulePart = source.slice(dotCount); // e.g. "services.downloader"
    const modulePath = modulePart ? modulePart.replace(/\./g, '/') : '';

    // 1 dot = current package dir, 2 dots = parent, etc.
    let dir = fromFileDir;
    for (let i = 1; i < dotCount; i++) {
      dir = path.dirname(dir);
    }

    return modulePath ? path.join(dir, modulePath) : dir;
  },

  extractSymbols(tree: TreeSitter.Tree, sourceCode: string): ExtractedSymbol[] {
    const symbols: ExtractedSymbol[] = [];
    const root = tree.rootNode;

    function visitNode(node: TreeSitter.Node, parentClassName: string | null): void {
      switch (node.type) {
        case 'function_definition': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const name = nodeText(nameNode);
            const isMethod = parentClassName !== null;
            const kind: SymbolKind = isMethod ? 'method' : 'function';
            const docComment = extractDocstring(node) ?? extractDocComment(node);
            const decorators = extractDecorators(node);
            const isExported =
              !name.startsWith('_') || (name.startsWith('__') && name.endsWith('__'));

            symbols.push({
              name,
              kind,
              signature: formatPythonSignature(extractSignature(node, sourceCode), decorators),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isExported,
              parentName: parentClassName,
              docComment,
            });
          }
          break;
        }

        case 'class_definition': {
          const nameNode = node.childForFieldName('name');
          if (nameNode) {
            const className = nodeText(nameNode);
            const docComment = extractDocstring(node) ?? extractDocComment(node);
            const isExported = !className.startsWith('_');

            symbols.push({
              name: className,
              kind: 'class',
              signature: extractSignature(node, sourceCode),
              lineStart: lineOf(node),
              lineEnd: endLineOf(node),
              exported: isExported,
              parentName: parentClassName,
              docComment,
            });

            // Visit class body for methods
            const body = node.childForFieldName('body');
            if (body) {
              for (const child of body.namedChildren) {
                visitClassBody(child, className);
              }
            }
          }
          return; // Don't recurse — we handle body manually
        }

        case 'decorated_definition': {
          // The actual definition is inside the decorated_definition
          for (const child of node.namedChildren) {
            if (child.type === 'function_definition' || child.type === 'class_definition') {
              visitNode(child, parentClassName);
            }
          }
          return;
        }

        case 'expression_statement': {
          // Top-level assignments: CONSTANT = value
          const expr = node.namedChildren[0];
          if (expr?.type === 'assignment') {
            const leftNode = expr.childForFieldName('left');
            if (leftNode?.type === 'identifier' && parentClassName === null) {
              const name = nodeText(leftNode);
              // Only pick up UPPER_CASE or simple top-level assignments
              symbols.push({
                name,
                kind: 'variable',
                signature: null,
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: !name.startsWith('_'),
                parentName: null,
                docComment: extractDocComment(node),
              });
            }
          }
          break;
        }

        default:
          break;
      }

      // Recurse for top-level
      if (node.type === 'module') {
        for (const child of node.namedChildren) {
          visitNode(child, parentClassName);
        }
      }
    }

    function visitClassBody(node: TreeSitter.Node, className: string): void {
      if (node.type === 'function_definition') {
        visitNode(node, className);
      } else if (node.type === 'decorated_definition') {
        for (const child of node.namedChildren) {
          if (child.type === 'function_definition') {
            visitNode(child, className);
          }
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
        case 'call': {
          const funcNode = node.childForFieldName('function');
          if (funcNode) {
            const name = getPythonCallName(funcNode);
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

        case 'attribute': {
          // obj.attr — record reference to attr
          const attrNode = node.childForFieldName('attribute');
          if (attrNode) {
            refs.push({
              symbolName: nodeText(attrNode),
              line: lineOf(node),
              refKind: 'usage',
            });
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

    /**
     * Recursively collect imports from a node and its descendants.
     * Recurses into control-flow blocks (try, if, with, for, while, else, block)
     * but stops at function/class definition boundaries so that imports inside
     * function bodies are not treated as file-level dependencies.
     */
    function collectImports(node: TreeSitter.Node): void {
      for (const child of node.namedChildren) {
        switch (child.type) {
          case 'import_statement': {
            // import x, import x.y
            for (const nameChild of child.namedChildren) {
              if (nameChild.type === 'dotted_name' || nameChild.type === 'aliased_import') {
                const raw =
                  nameChild.type === 'aliased_import'
                    ? nodeText(nameChild.namedChildren[0])
                    : nodeText(nameChild);
                imports.push({
                  source: raw,
                  isRelative: false,
                });
              }
            }
            break;
          }

          case 'import_from_statement': {
            // from x import y, from . import z, from ..pkg import w
            const moduleNode = child.childForFieldName('module_name');
            let source: string;
            let isRelative = false;

            if (moduleNode) {
              source = nodeText(moduleNode);
              isRelative = source.startsWith('.');
            } else {
              // from . import foo — no module_name, check for relative_import or dots
              const text = nodeText(child);
              const fromMatch = text.match(/^from\s+(\.+\S*)/);
              if (fromMatch) {
                source = fromMatch[1];
                isRelative = true;
              } else {
                source = '<unknown>';
              }
            }

            imports.push({
              source,
              isRelative,
            });
            break;
          }

          case 'function_definition':
          case 'class_definition':
            // Don't recurse into function/class bodies — imports inside them
            // are not file-level dependencies.
            break;

          default:
            // Recurse into control-flow blocks (try_statement, if_statement,
            // with_statement, for_statement, while_statement, else_clause,
            // except_clause, block, decorated_definition, etc.) so that
            // imports guarded by try/except or conditional blocks are found.
            collectImports(child);
            break;
        }
      }
    }

    collectImports(root);
    return imports;
  },

  renderOutlineLine(symbol: SymbolOutline, indent: number): string {
    const prefix = ' '.repeat(indent);
    const lineRange =
      symbol.lineStart === symbol.lineEnd
        ? `L${symbol.lineStart}`
        : `L${symbol.lineStart}-L${symbol.lineEnd}`;

    if (symbol.signature) {
      return `${prefix}${symbol.signature}  # ${lineRange}`;
    }
    return `${prefix}${symbol.kind} ${symbol.name}  # ${lineRange}`;
  },
};

// ── Helper functions ────────────────────────────────────────────────────────

function getPythonCallName(node: TreeSitter.Node): string | null {
  if (node.type === 'identifier') {
    return nodeText(node);
  }
  if (node.type === 'attribute') {
    const attrNode = node.childForFieldName('attribute');
    return attrNode ? nodeText(attrNode) : null;
  }
  return null;
}

function formatPythonSignature(sig: string | null, decorators: string[]): string | null {
  if (!sig) return null;
  if (decorators.length === 0) return sig;
  return decorators.join('\n') + '\n' + sig;
}
