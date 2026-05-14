import { createRequire } from 'module';
import path from 'path';

import type { LanguageParser } from '@server/code-intelligence/parsers/base';
import type {
  ExtractedImport,
  ExtractedReference,
  ExtractedSymbol,
  ImportSpecifier,
  ReferenceKind,
  SymbolKind,
  SymbolOutline,
} from '@server/code-intelligence/types';
import type TreeSitter from 'web-tree-sitter';

// ── Helpers ─────────────────────────────────────────────────────────────────

function nodeText(node: TreeSitter.Node): string {
  return node.text;
}

function lineOf(node: TreeSitter.Node): number {
  return node.startPosition.row + 1; // 1-indexed
}

function endLineOf(node: TreeSitter.Node): number {
  return node.endPosition.row + 1;
}

/** Check if a node has an `export` keyword ancestor or sibling */
function isExported(node: TreeSitter.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;

  // export function foo / export class Foo / export const x
  if (parent.type === 'export_statement') return true;

  // export default
  if (parent.type === 'export_statement' && parent.childForFieldName('decorator')) return true;

  // Check sibling: some grammars attach "export" as a child of the declaration
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    if (child && child.type === 'export' && child.id !== node.id) return true;
  }

  return false;
}

/** Check if a node is a `export default` declaration */
function isDefaultExport(node: TreeSitter.Node): boolean {
  const parent = node.parent;
  if (!parent || parent.type !== 'export_statement') return false;
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    if (child && child.type === 'default') return true;
  }
  return false;
}

/** Extract JSDoc comment above a node */
function extractDocComment(node: TreeSitter.Node): string | null {
  const prev = node.previousNamedSibling;
  if (prev && prev.type === 'comment') {
    const text = nodeText(prev);
    if (text.startsWith('/**')) {
      return text;
    }
  }
  return null;
}

/** Get the function/method signature from the AST */
function extractSignature(node: TreeSitter.Node, sourceCode: string): string | null {
  // Get text from the start of the node to the opening brace (or end if no brace)
  const bodyNode =
    node.childForFieldName('body') || node.children.find((c) => c.type === 'statement_block');

  if (bodyNode) {
    const sigText = sourceCode.substring(node.startIndex, bodyNode.startIndex).trim();
    return sigText || null;
  }

  // For declarations without body (interface members, etc.)
  const text = nodeText(node);
  const firstLine = text.split('\n')[0];
  return firstLine?.trim() || null;
}

// ── TypeScript Parser ───────────────────────────────────────────────────────

const require_ = createRequire(import.meta.url);

function createTypeScriptParser(languageId: string, extensions: string[]): LanguageParser {
  // Resolve WASM path relative to tree-sitter-wasms package
  const wasmsDir = path.dirname(require_.resolve('tree-sitter-wasms/package.json'));
  const wasmFile =
    languageId === 'tsx'
      ? 'tree-sitter-tsx.wasm'
      : languageId === 'javascript'
        ? 'tree-sitter-javascript.wasm'
        : 'tree-sitter-typescript.wasm';

  return {
    extensions,
    languageId,
    wasmPath: path.join(wasmsDir, 'out', wasmFile),

    extractSymbols(tree: TreeSitter.Tree, sourceCode: string): ExtractedSymbol[] {
      const symbols: ExtractedSymbol[] = [];
      const root = tree.rootNode;

      function visitNode(node: TreeSitter.Node, parentClassName: string | null): void {
        switch (node.type) {
          case 'function_declaration': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              symbols.push({
                name: nodeText(nameNode),
                kind: 'function',
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: isExported(node),
                parentName: parentClassName,
                docComment: extractDocComment(node),
                isDefaultExport: isDefaultExport(node),
              });
            }
            break;
          }

          case 'class_declaration': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              const className = nodeText(nameNode);
              symbols.push({
                name: className,
                kind: 'class',
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: isExported(node),
                parentName: parentClassName,
                docComment: extractDocComment(node),
                isDefaultExport: isDefaultExport(node),
              });

              // Visit class body for members
              const body = node.childForFieldName('body');
              if (body) {
                for (const child of body.namedChildren) {
                  visitClassMember(child, className);
                }
              }
            }
            return; // Don't recurse further — we handle body manually
          }

          case 'interface_declaration': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              symbols.push({
                name: nodeText(nameNode),
                kind: 'interface',
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: isExported(node),
                parentName: parentClassName,
                docComment: extractDocComment(node),
                isDefaultExport: isDefaultExport(node),
              });
            }
            break;
          }

          case 'type_alias_declaration': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              symbols.push({
                name: nodeText(nameNode),
                kind: 'type',
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: isExported(node),
                parentName: parentClassName,
                docComment: extractDocComment(node),
                isDefaultExport: isDefaultExport(node),
              });
            }
            break;
          }

          case 'enum_declaration': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              symbols.push({
                name: nodeText(nameNode),
                kind: 'enum',
                signature: null,
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: isExported(node),
                parentName: parentClassName,
                docComment: extractDocComment(node),
                isDefaultExport: isDefaultExport(node),
              });
            }
            break;
          }

          case 'lexical_declaration':
          case 'variable_declaration': {
            // const/let/var at top level
            for (const declarator of node.namedChildren) {
              if (
                declarator.type === 'variable_declarator' ||
                declarator.type === 'lexical_binding'
              ) {
                const nameNode = declarator.childForFieldName('name');
                if (nameNode) {
                  const name = nodeText(nameNode);
                  // Skip destructuring patterns
                  if (nameNode.type === 'identifier') {
                    symbols.push({
                      name,
                      kind: 'variable',
                      signature: extractSignature(declarator, sourceCode),
                      lineStart: lineOf(node),
                      lineEnd: endLineOf(node),
                      exported: isExported(node),
                      parentName: parentClassName,
                      docComment: extractDocComment(node),
                      isDefaultExport: isDefaultExport(node),
                    });
                  }
                }
              }
            }
            break;
          }

          case 'export_statement': {
            // Handle "export default <identifier>" — retroactively mark the symbol as exported.
            // This is the dominant pattern in React/TSX: const Foo = () => {}; export default Foo;
            const hasDefault = node.children.some((c) => c.type === 'default');
            if (hasDefault) {
              const identChild = node.namedChildren.find((c) => c.type === 'identifier');
              if (identChild) {
                const name = nodeText(identChild);
                const existing = symbols.find((s) => s.name === name && !s.parentName);
                if (existing) {
                  existing.exported = true;
                  existing.isDefaultExport = true;
                }
                return;
              }
            }

            // Recurse into export statement children for other patterns
            // (e.g. export function foo, export class Bar)
            for (const child of node.namedChildren) {
              visitNode(child, parentClassName);
            }
            return; // Don't double-recurse
          }

          default:
            break;
        }

        // Recurse into top-level children (program, module)
        if (node.type === 'program' || node.type === 'module') {
          for (const child of node.namedChildren) {
            visitNode(child, parentClassName);
          }
        }
      }

      function visitClassMember(node: TreeSitter.Node, className: string): void {
        switch (node.type) {
          case 'method_definition': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              const name = nodeText(nameNode);
              // Check for getter/setter
              let kind: SymbolKind = 'method';
              for (let i = 0; i < node.childCount; i++) {
                const child = node.child(i);
                if (child) {
                  if (child.type === 'get') kind = 'getter';
                  else if (child.type === 'set') kind = 'setter';
                }
              }
              // Check for constructor
              if (name === 'constructor') kind = 'constructor';

              symbols.push({
                name,
                kind,
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: false, // class members are not individually exported
                parentName: className,
                docComment: extractDocComment(node),
              });
            }
            break;
          }

          case 'public_field_definition':
          case 'property_definition': {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
              symbols.push({
                name: nodeText(nameNode),
                kind: 'property',
                signature: extractSignature(node, sourceCode),
                lineStart: lineOf(node),
                lineEnd: endLineOf(node),
                exported: false,
                parentName: className,
                docComment: extractDocComment(node),
              });
            }
            break;
          }

          default:
            break;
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
              const result = getQualifiedCallName(funcNode);
              if (result) {
                refs.push({
                  symbolName: result.name,
                  line: lineOf(node),
                  refKind: 'call',
                  qualifier: result.qualifier,
                });
              }
            }
            break;
          }

          case 'new_expression': {
            const ctorNode = node.childForFieldName('constructor');
            if (ctorNode) {
              const name = nodeText(ctorNode);
              if (name && /^[A-Z]/.test(name)) {
                refs.push({
                  symbolName: name,
                  line: lineOf(node),
                  refKind: 'instantiate',
                });
              }
            }
            break;
          }

          case 'import_statement': {
            // import { Foo } from 'bar' — references to Foo
            const clause = node.childForFieldName('source');
            if (clause) {
              // Find named imports
              for (const child of node.namedChildren) {
                if (child.type === 'import_clause') {
                  extractImportNames(child, lineOf(node), refs);
                }
              }
            }
            break;
          }

          case 'extends_clause': {
            // class Foo extends Bar
            const valueNode = node.childForFieldName('value') || node.namedChildren[0];
            if (valueNode) {
              refs.push({
                symbolName: nodeText(valueNode),
                line: lineOf(node),
                refKind: 'extends',
              });
            }
            break;
          }

          case 'implements_clause': {
            // class Foo implements Bar, Baz
            for (const child of node.namedChildren) {
              if (child.type === 'type_identifier' || child.type === 'identifier') {
                refs.push({
                  symbolName: nodeText(child),
                  line: lineOf(node),
                  refKind: 'extends',
                });
              }
            }
            break;
          }

          case 'type_identifier': {
            // Type references in type annotations
            const name = nodeText(node);
            // Skip built-in types
            if (!isBuiltinType(name)) {
              refs.push({
                symbolName: name,
                line: lineOf(node),
                refKind: 'type_ref',
              });
            }
            break;
          }

          case 'assignment_expression':
          case 'augmented_assignment_expression': {
            // x = value or x += value — write reference to the left-hand side
            const leftNode = node.childForFieldName('left');
            if (leftNode) {
              const result = getQualifiedAssignmentTarget(leftNode);
              if (result) {
                refs.push({
                  symbolName: result.name,
                  line: lineOf(node),
                  refKind: 'write',
                  qualifier: result.qualifier,
                });
              }
            }
            break;
          }

          default:
            break;
        }

        // Recurse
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
        if (child.type === 'import_statement' || child.type === 'export_statement') {
          const sourceNode = child.childForFieldName('source');
          if (sourceNode) {
            const raw = nodeText(sourceNode).replace(/['"]/g, '');
            const specifiers =
              child.type === 'import_statement' ? extractImportSpecifiers(child) : undefined;
            imports.push({
              source: raw,
              isRelative: raw.startsWith('.'),
              specifiers: specifiers && specifiers.length > 0 ? specifiers : undefined,
            });
          }
        }
      }

      return imports;
    },

    renderOutlineLine(symbol: SymbolOutline, indent: number): string {
      const prefix = ' '.repeat(indent);
      const exportTag = symbol.exported ? 'export ' : '';
      const lineRange =
        symbol.lineStart === symbol.lineEnd
          ? `L${symbol.lineStart}`
          : `L${symbol.lineStart}-L${symbol.lineEnd}`;

      if (symbol.signature) {
        return `${prefix}${exportTag}${symbol.signature}  // ${lineRange}`;
      }
      return `${prefix}${exportTag}${symbol.kind} ${symbol.name}  // ${lineRange}`;
    },
  };
}

// ── Helper functions ────────────────────────────────────────────────────────

function getQualifiedCallName(node: TreeSitter.Node): { name: string; qualifier?: string } | null {
  if (node.type === 'identifier') {
    return { name: nodeText(node) };
  }
  if (node.type === 'member_expression') {
    const objNode = node.childForFieldName('object');
    const propNode = node.childForFieldName('property');
    if (!propNode) return null;

    let qualifier: string | undefined;
    if (objNode?.type === 'identifier') {
      // Simple: fs.readFile() → qualifier = 'fs'
      qualifier = nodeText(objNode);
    } else if (objNode?.type === 'this') {
      // this.method() → qualifier = 'this' (marks it as a member call)
      qualifier = 'this';
    } else if (objNode?.type === 'member_expression') {
      // Nested: this.repo.method() → qualifier = 'repo'; a.b.method() → qualifier = 'b'
      const innerProp = objNode.childForFieldName('property');
      if (innerProp) {
        qualifier = nodeText(innerProp);
      }
    }

    return { name: nodeText(propNode), qualifier };
  }
  return null;
}

function getQualifiedAssignmentTarget(
  node: TreeSitter.Node
): { name: string; qualifier?: string } | null {
  if (node.type === 'identifier') {
    return { name: nodeText(node) };
  }
  if (node.type === 'member_expression') {
    const objNode = node.childForFieldName('object');
    const propNode = node.childForFieldName('property');
    if (!propNode) return null;

    let qualifier: string | undefined;
    if (objNode?.type === 'identifier') {
      qualifier = nodeText(objNode);
    } else if (objNode?.type === 'this') {
      qualifier = 'this';
    } else if (objNode?.type === 'member_expression') {
      const innerProp = objNode.childForFieldName('property');
      if (innerProp) {
        qualifier = nodeText(innerProp);
      }
    }

    return { name: nodeText(propNode), qualifier };
  }
  return null;
}

function extractImportNames(
  clause: TreeSitter.Node,
  line: number,
  refs: ExtractedReference[]
): void {
  for (const child of clause.namedChildren) {
    if (child.type === 'named_imports') {
      for (const specifier of child.namedChildren) {
        if (specifier.type === 'import_specifier') {
          const nameNode = specifier.childForFieldName('name');
          if (nameNode) {
            refs.push({
              symbolName: nodeText(nameNode),
              line,
              refKind: 'import' as ReferenceKind,
            });
          }
        }
      }
    } else if (child.type === 'identifier') {
      refs.push({
        symbolName: nodeText(child),
        line,
        refKind: 'import',
      });
    }
  }
}

/**
 * Extract individual import specifiers from an import_statement node.
 * Handles: default imports, named imports (with aliases), namespace imports.
 */
function extractImportSpecifiers(importNode: TreeSitter.Node): ImportSpecifier[] {
  const specifiers: ImportSpecifier[] = [];
  const line = lineOf(importNode);

  for (const child of importNode.namedChildren) {
    if (child.type === 'import_clause') {
      for (const clauseChild of child.namedChildren) {
        switch (clauseChild.type) {
          case 'identifier': {
            // import Foo from './bar' — default import
            specifiers.push({
              localName: nodeText(clauseChild),
              isDefault: true,
              line,
            });
            break;
          }
          case 'named_imports': {
            // import { X, Y as Z } from './bar'
            for (const spec of clauseChild.namedChildren) {
              if (spec.type === 'import_specifier') {
                const nameNode = spec.childForFieldName('name');
                const aliasNode = spec.childForFieldName('alias');
                if (nameNode) {
                  const originalName = nodeText(nameNode);
                  const localName = aliasNode ? nodeText(aliasNode) : originalName;
                  specifiers.push({
                    localName,
                    originalName,
                    isDefault: false,
                    line,
                  });
                }
              }
            }
            break;
          }
          case 'namespace_import': {
            // import * as ns from './bar'
            const nameNode =
              clauseChild.childForFieldName('name') ||
              clauseChild.namedChildren.find((c) => c.type === 'identifier');
            if (nameNode) {
              specifiers.push({
                localName: nodeText(nameNode),
                originalName: '*',
                isDefault: false,
                line,
              });
            }
            break;
          }
          default:
            break;
        }
      }
    }
  }

  return specifiers;
}

const BUILTIN_TYPES = new Set([
  'string',
  'number',
  'boolean',
  'void',
  'null',
  'undefined',
  'never',
  'any',
  'unknown',
  'object',
  'symbol',
  'bigint',
  'Array',
  'Promise',
  'Record',
  'Partial',
  'Required',
  'Readonly',
  'Pick',
  'Omit',
  'Map',
  'Set',
  'Error',
  'Date',
  'RegExp',
  'Function',
  'Object',
  'String',
  'Number',
  'Boolean',
]);

function isBuiltinType(name: string): boolean {
  return BUILTIN_TYPES.has(name);
}

// ── Exports ─────────────────────────────────────────────────────────────────

/** TypeScript parser (.ts) */
export const typescriptParser = createTypeScriptParser('typescript', ['.ts']);

/** TSX parser (.tsx) */
export const tsxParser = createTypeScriptParser('tsx', ['.tsx']);

/** JavaScript parser (.js, .jsx) */
export const javascriptParser = createTypeScriptParser('javascript', [
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);
