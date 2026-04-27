/**
 * Code Intelligence — TypeScript Parser Tests (P3-1)
 *
 * Tests the extractSymbols, extractReferences, and extractImports functions
 * by constructing mock tree-sitter Tree/Node structures.
 *
 * Since tree-sitter WASM cannot load in the Jest VM environment,
 * we mock the AST node interface that the parser traverses.
 */

import type TreeSitter from 'web-tree-sitter';

// ── Mock tree-sitter Node builder ──────────────────────────────────────────

let nextNodeId = 1;

interface MockNodeOptions {
  type: string;
  text: string;
  startRow?: number;
  endRow?: number;
  startIndex?: number;
  endIndex?: number;
  children?: MockNode[];
  namedChildren?: MockNode[];
  fields?: Record<string, MockNode | null>;
}

class MockNode {
  readonly id: number;
  readonly type: string;
  readonly text: string;
  readonly startPosition: { row: number; column: number };
  readonly endPosition: { row: number; column: number };
  readonly startIndex: number;
  readonly endIndex: number;
  readonly children: MockNode[];
  readonly namedChildren: MockNode[];
  private fields: Record<string, MockNode | null>;
  parent: MockNode | null = null;
  previousNamedSibling: MockNode | null = null;

  constructor(opts: MockNodeOptions) {
    this.id = nextNodeId++;
    this.type = opts.type;
    this.text = opts.text;
    this.startPosition = { row: opts.startRow ?? 0, column: 0 };
    this.endPosition = { row: opts.endRow ?? opts.startRow ?? 0, column: 0 };
    this.startIndex = opts.startIndex ?? 0;
    this.endIndex = opts.endIndex ?? opts.text.length;
    this.children = opts.children ?? [];
    this.namedChildren = opts.namedChildren ?? this.children;
    this.fields = opts.fields ?? {};

    // Set parent references
    for (const child of this.children) {
      child.parent = this;
    }
    // Set previousNamedSibling
    for (let i = 1; i < this.namedChildren.length; i++) {
      this.namedChildren[i].previousNamedSibling = this.namedChildren[i - 1];
    }
  }

  get childCount(): number {
    return this.children.length;
  }

  child(index: number): MockNode | null {
    return this.children[index] ?? null;
  }

  childForFieldName(name: string): MockNode | null {
    return this.fields[name] ?? null;
  }
}

function mockTree(rootNode: MockNode): TreeSitter.Tree {
  return {
    rootNode: rootNode as unknown as TreeSitter.Node,
    delete: () => {},
  } as unknown as TreeSitter.Tree;
}

// ── Dynamic import of parser ──────────────────────────────────────────────

// We import the parser module dynamically. The parser functions accept
// tree-sitter types, but our MockNode satisfies the interface duck-typing.

// ── Tests ─────────────────────────────────────────────────────────────────

describe('TypeScript parser — extractSymbols', () => {
  let extractSymbols: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    // Dynamic import to get the parser
    const mod = await import('@server/code-intelligence/parsers/typescript');
    extractSymbols = (tree, sourceCode) => mod.typescriptParser.extractSymbols(tree, sourceCode);
  });

  it('extracts a top-level function declaration', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'myFunction', startRow: 0 });
    const bodyNode = new MockNode({
      type: 'statement_block',
      text: '{ ... }',
      startRow: 0,
      startIndex: 30,
    });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'function myFunction(): void { ... }',
      startRow: 0,
      endRow: 5,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(program);
    const sourceCode = 'function myFunction(): void { ... }';
    const symbols = extractSymbols(tree, sourceCode);

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('myFunction');
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].lineStart).toBe(1); // row 0 + 1
    expect(symbols[0].lineEnd).toBe(6); // row 5 + 1
    expect(symbols[0].exported).toBe(false);
    expect(symbols[0].parentName).toBeNull();
  });

  it('extracts an exported function', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'exportedFn', startRow: 2 });
    const bodyNode = new MockNode({
      type: 'statement_block',
      text: '{}',
      startRow: 2,
      startIndex: 35,
    });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'function exportedFn(): string {}',
      startRow: 2,
      endRow: 4,
      startIndex: 7,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const exportNode = new MockNode({
      type: 'export_statement',
      text: 'export function exportedFn(): string {}',
      startRow: 2,
      endRow: 4,
      children: [funcNode],
      namedChildren: [funcNode],
    });
    // Set parent so isExported check works
    funcNode.parent = exportNode;

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [exportNode],
      namedChildren: [exportNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'export function exportedFn(): string {}');

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('exportedFn');
    expect(symbols[0].exported).toBe(true);
  });

  it('extracts a class with methods', () => {
    // Method inside class body
    const methodName = new MockNode({ type: 'identifier', text: 'doWork', startRow: 3 });
    const methodBody = new MockNode({
      type: 'statement_block',
      text: '{}',
      startRow: 3,
      startIndex: 20,
    });
    const method = new MockNode({
      type: 'method_definition',
      text: 'doWork(): void {}',
      startRow: 3,
      endRow: 5,
      startIndex: 10,
      children: [methodName, methodBody],
      namedChildren: [methodName, methodBody],
      fields: { name: methodName, body: methodBody },
    });

    const classBody = new MockNode({
      type: 'class_body',
      text: '{ doWork(): void {} }',
      startRow: 1,
      endRow: 9,
      children: [method],
      namedChildren: [method],
    });

    const className = new MockNode({ type: 'identifier', text: 'MyService', startRow: 1 });
    const classNode = new MockNode({
      type: 'class_declaration',
      text: 'class MyService { doWork(): void {} }',
      startRow: 1,
      endRow: 9,
      startIndex: 0,
      children: [className, classBody],
      namedChildren: [className, classBody],
      fields: { name: className, body: classBody },
    });

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [classNode],
      namedChildren: [classNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'class MyService { doWork(): void {} }');

    expect(symbols.length).toBe(2);
    expect(symbols[0].name).toBe('MyService');
    expect(symbols[0].kind).toBe('class');
    expect(symbols[0].parentName).toBeNull();
    expect(symbols[1].name).toBe('doWork');
    expect(symbols[1].kind).toBe('method');
    expect(symbols[1].parentName).toBe('MyService');
  });

  it('extracts an interface declaration', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'UserConfig', startRow: 0 });
    const ifaceNode = new MockNode({
      type: 'interface_declaration',
      text: 'interface UserConfig { name: string }',
      startRow: 0,
      endRow: 3,
      startIndex: 0,
      children: [nameNode],
      namedChildren: [nameNode],
      fields: { name: nameNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [ifaceNode],
      namedChildren: [ifaceNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'interface UserConfig { name: string }');

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('UserConfig');
    expect(symbols[0].kind).toBe('interface');
  });

  it('extracts a type alias declaration', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'Options', startRow: 5 });
    const typeNode = new MockNode({
      type: 'type_alias_declaration',
      text: 'type Options = { verbose: boolean }',
      startRow: 5,
      endRow: 5,
      startIndex: 0,
      children: [nameNode],
      namedChildren: [nameNode],
      fields: { name: nameNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [typeNode],
      namedChildren: [typeNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'type Options = { verbose: boolean }');

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('Options');
    expect(symbols[0].kind).toBe('type');
    expect(symbols[0].lineStart).toBe(6); // row 5 + 1
  });

  it('extracts an enum declaration', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'Status', startRow: 0 });
    const enumNode = new MockNode({
      type: 'enum_declaration',
      text: 'enum Status { Active, Inactive }',
      startRow: 0,
      endRow: 2,
      children: [nameNode],
      namedChildren: [nameNode],
      fields: { name: nameNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [enumNode],
      namedChildren: [enumNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'enum Status { Active, Inactive }');

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('Status');
    expect(symbols[0].kind).toBe('enum');
  });

  it('extracts a variable (const) declaration', () => {
    const varName = new MockNode({ type: 'identifier', text: 'config', startRow: 0 });
    const declarator = new MockNode({
      type: 'variable_declarator',
      text: 'config = {}',
      startRow: 0,
      endRow: 0,
      startIndex: 6,
      children: [varName],
      namedChildren: [varName],
      fields: { name: varName },
    });
    const lexDecl = new MockNode({
      type: 'lexical_declaration',
      text: 'const config = {}',
      startRow: 0,
      endRow: 0,
      children: [declarator],
      namedChildren: [declarator],
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [lexDecl],
      namedChildren: [lexDecl],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'const config = {}');

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('config');
    expect(symbols[0].kind).toBe('variable');
  });

  it('extracts JSDoc comment above a function', () => {
    const comment = new MockNode({
      type: 'comment',
      text: '/** Formats a date string */',
      startRow: 0,
    });
    const nameNode = new MockNode({ type: 'identifier', text: 'formatDate', startRow: 1 });
    nameNode.previousNamedSibling = comment;
    const bodyNode = new MockNode({
      type: 'statement_block',
      text: '{}',
      startRow: 1,
      startIndex: 30,
    });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'function formatDate(d: Date) {}',
      startRow: 1,
      endRow: 3,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    // Override previous sibling of func to be the comment
    funcNode.previousNamedSibling = comment;

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [comment, funcNode],
      namedChildren: [comment, funcNode],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(
      tree,
      '/** Formats a date string */\nfunction formatDate(d: Date) {}'
    );

    expect(symbols.length).toBe(1);
    expect(symbols[0].name).toBe('formatDate');
    expect(symbols[0].docComment).toBe('/** Formats a date string */');
  });
});

describe('TypeScript parser — extractReferences', () => {
  let extractReferences: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/typescript');
    extractReferences = (tree, sourceCode) =>
      mod.typescriptParser.extractReferences(tree, sourceCode);
  });

  it('extracts call expression references', () => {
    const funcId = new MockNode({ type: 'identifier', text: 'fetchData', startRow: 5 });
    const argsNode = new MockNode({ type: 'arguments', text: '()', startRow: 5 });
    const callExpr = new MockNode({
      type: 'call_expression',
      text: 'fetchData()',
      startRow: 5,
      children: [funcId, argsNode],
      namedChildren: [funcId, argsNode],
      fields: { function: funcId, arguments: argsNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [callExpr],
      namedChildren: [callExpr],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'fetchData()');

    const callRefs = refs.filter((r) => r.refKind === 'call');
    expect(callRefs.length).toBeGreaterThanOrEqual(1);
    expect(callRefs[0].symbolName).toBe('fetchData');
    expect(callRefs[0].line).toBe(6); // row 5 + 1
  });

  it('extracts member call expression references (obj.method())', () => {
    const objNode = new MockNode({ type: 'identifier', text: 'service', startRow: 2 });
    const propNode = new MockNode({ type: 'property_identifier', text: 'start', startRow: 2 });
    const memberExpr = new MockNode({
      type: 'member_expression',
      text: 'service.start',
      startRow: 2,
      children: [objNode, propNode],
      namedChildren: [objNode, propNode],
      fields: { object: objNode, property: propNode },
    });
    const argsNode = new MockNode({ type: 'arguments', text: '()', startRow: 2 });
    const callExpr = new MockNode({
      type: 'call_expression',
      text: 'service.start()',
      startRow: 2,
      children: [memberExpr, argsNode],
      namedChildren: [memberExpr, argsNode],
      fields: { function: memberExpr, arguments: argsNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [callExpr],
      namedChildren: [callExpr],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'service.start()');

    const callRefs = refs.filter((r) => r.refKind === 'call');
    expect(callRefs.length).toBeGreaterThanOrEqual(1);
    expect(callRefs[0].symbolName).toBe('start');
  });

  it('extracts assignment (write) references', () => {
    const leftNode = new MockNode({ type: 'identifier', text: 'counter', startRow: 10 });
    const rightNode = new MockNode({ type: 'number', text: '0', startRow: 10 });
    const assignExpr = new MockNode({
      type: 'assignment_expression',
      text: 'counter = 0',
      startRow: 10,
      children: [leftNode, rightNode],
      namedChildren: [leftNode, rightNode],
      fields: { left: leftNode, right: rightNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [assignExpr],
      namedChildren: [assignExpr],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'counter = 0');

    const writeRefs = refs.filter((r) => r.refKind === 'write');
    expect(writeRefs.length).toBeGreaterThanOrEqual(1);
    expect(writeRefs[0].symbolName).toBe('counter');
    expect(writeRefs[0].line).toBe(11); // row 10 + 1
  });

  it('extracts augmented assignment (+=) references', () => {
    const leftNode = new MockNode({ type: 'identifier', text: 'total', startRow: 3 });
    const rightNode = new MockNode({ type: 'number', text: '1', startRow: 3 });
    const augAssign = new MockNode({
      type: 'augmented_assignment_expression',
      text: 'total += 1',
      startRow: 3,
      children: [leftNode, rightNode],
      namedChildren: [leftNode, rightNode],
      fields: { left: leftNode, right: rightNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [augAssign],
      namedChildren: [augAssign],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'total += 1');

    const writeRefs = refs.filter((r) => r.refKind === 'write');
    expect(writeRefs.length).toBeGreaterThanOrEqual(1);
    expect(writeRefs[0].symbolName).toBe('total');
  });

  it('extracts new expression (instantiate) references', () => {
    const ctorName = new MockNode({ type: 'identifier', text: 'Database', startRow: 0 });
    const argsNode = new MockNode({ type: 'arguments', text: '()', startRow: 0 });
    const newExpr = new MockNode({
      type: 'new_expression',
      text: 'new Database()',
      startRow: 0,
      children: [ctorName, argsNode],
      namedChildren: [ctorName, argsNode],
      fields: { constructor: ctorName, arguments: argsNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [newExpr],
      namedChildren: [newExpr],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'new Database()');

    const instantiateRefs = refs.filter((r) => r.refKind === 'instantiate');
    expect(instantiateRefs.length).toBeGreaterThanOrEqual(1);
    expect(instantiateRefs[0].symbolName).toBe('Database');
  });

  it('extracts type_identifier references (excluding builtins)', () => {
    const typeId = new MockNode({ type: 'type_identifier', text: 'UserConfig', startRow: 4 });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [typeId],
      namedChildren: [typeId],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'const x: UserConfig');

    const typeRefs = refs.filter((r) => r.refKind === 'type_ref');
    expect(typeRefs.length).toBeGreaterThanOrEqual(1);
    expect(typeRefs[0].symbolName).toBe('UserConfig');
  });

  it('skips builtin type references (string, number, etc.)', () => {
    const builtinType = new MockNode({ type: 'type_identifier', text: 'string', startRow: 0 });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [builtinType],
      namedChildren: [builtinType],
    });

    const tree = mockTree(program);
    const refs = extractReferences(tree, 'const x: string');

    const typeRefs = refs.filter((r) => r.refKind === 'type_ref' && r.symbolName === 'string');
    expect(typeRefs.length).toBe(0);
  });
});

describe('TypeScript parser — extractImports', () => {
  let extractImports: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/typescript');
    extractImports = (tree, sourceCode) => mod.typescriptParser.extractImports(tree, sourceCode);
  });

  it('extracts relative import', () => {
    const sourceNode = new MockNode({ type: 'string', text: "'./utils'", startRow: 0 });
    const importStmt = new MockNode({
      type: 'import_statement',
      text: "import { foo } from './utils'",
      startRow: 0,
      children: [sourceNode],
      namedChildren: [sourceNode],
      fields: { source: sourceNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [importStmt],
      namedChildren: [importStmt],
    });

    const tree = mockTree(program);
    const imports = extractImports(tree, "import { foo } from './utils'");

    expect(imports.length).toBe(1);
    expect(imports[0].source).toBe('./utils');
    expect(imports[0].isRelative).toBe(true);
  });

  it('extracts non-relative (package) import', () => {
    const sourceNode = new MockNode({ type: 'string', text: "'express'", startRow: 0 });
    const importStmt = new MockNode({
      type: 'import_statement',
      text: "import express from 'express'",
      startRow: 0,
      children: [sourceNode],
      namedChildren: [sourceNode],
      fields: { source: sourceNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [importStmt],
      namedChildren: [importStmt],
    });

    const tree = mockTree(program);
    const imports = extractImports(tree, "import express from 'express'");

    expect(imports.length).toBe(1);
    expect(imports[0].source).toBe('express');
    expect(imports[0].isRelative).toBe(false);
  });

  it('extracts multiple imports', () => {
    const source1 = new MockNode({ type: 'string', text: "'./a'", startRow: 0 });
    const import1 = new MockNode({
      type: 'import_statement',
      text: "import { a } from './a'",
      startRow: 0,
      children: [source1],
      namedChildren: [source1],
      fields: { source: source1 },
    });
    const source2 = new MockNode({ type: 'string', text: "'../b'", startRow: 1 });
    const import2 = new MockNode({
      type: 'import_statement',
      text: "import { b } from '../b'",
      startRow: 1,
      children: [source2],
      namedChildren: [source2],
      fields: { source: source2 },
    });
    const source3 = new MockNode({ type: 'string', text: "'lodash'", startRow: 2 });
    const import3 = new MockNode({
      type: 'import_statement',
      text: "import _ from 'lodash'",
      startRow: 2,
      children: [source3],
      namedChildren: [source3],
      fields: { source: source3 },
    });

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [import1, import2, import3],
      namedChildren: [import1, import2, import3],
    });

    const tree = mockTree(program);
    const imports = extractImports(tree, '');

    expect(imports.length).toBe(3);
    expect(imports[0]).toEqual({ source: './a', isRelative: true });
    expect(imports[1]).toEqual({ source: '../b', isRelative: true });
    expect(imports[2]).toEqual({ source: 'lodash', isRelative: false });
  });

  it('extracts export-from statement as import', () => {
    const sourceNode = new MockNode({ type: 'string', text: "'./types'", startRow: 0 });
    const exportStmt = new MockNode({
      type: 'export_statement',
      text: "export { MyType } from './types'",
      startRow: 0,
      children: [sourceNode],
      namedChildren: [sourceNode],
      fields: { source: sourceNode },
    });
    const program = new MockNode({
      type: 'program',
      text: '',
      children: [exportStmt],
      namedChildren: [exportStmt],
    });

    const tree = mockTree(program);
    const imports = extractImports(tree, "export { MyType } from './types'");

    expect(imports.length).toBe(1);
    expect(imports[0].source).toBe('./types');
    expect(imports[0].isRelative).toBe(true);
  });
});
