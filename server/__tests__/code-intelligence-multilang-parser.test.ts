/**
 * Code Intelligence — Go / Python / Rust Parser Tests (P4)
 *
 * Tests extractSymbols, extractReferences, and extractImports for each
 * new language parser using mock tree-sitter AST structures.
 *
 * Same mock approach as code-intelligence-parser.test.ts.
 */

import type TreeSitter from 'web-tree-sitter';

// ── Mock tree-sitter Node builder (shared) ──────────────────────────────────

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

    for (const child of this.children) {
      child.parent = this;
    }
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

// ═══════════════════════════════════════════════════════════════════════════
// ── Go Parser Tests ─────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════

describe('Go parser — extractSymbols', () => {
  let extractSymbols: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/go');
    extractSymbols = (tree, src) => mod.goParser.extractSymbols(tree, src);
  });

  it('extracts a top-level function declaration', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'HandleRequest', startRow: 0 });
    const bodyNode = new MockNode({
      type: 'block',
      text: '{ }',
      startRow: 0,
      startIndex: 40,
    });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'func HandleRequest(w http.ResponseWriter) { }',
      startRow: 0,
      endRow: 5,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'func HandleRequest(w http.ResponseWriter) { }');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('HandleRequest');
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].exported).toBe(true); // uppercase
    expect(symbols[0].lineStart).toBe(1);
  });

  it('extracts a method with receiver', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'Start', startRow: 3 });
    const paramDecl = new MockNode({
      type: 'parameter_declaration',
      text: 's *Server',
      startRow: 3,
      children: [],
      namedChildren: [],
      fields: { type: new MockNode({ type: 'pointer_type', text: '*Server', startRow: 3 }) },
    });
    const receiverNode = new MockNode({
      type: 'parameter_list',
      text: '(s *Server)',
      startRow: 3,
      children: [paramDecl],
      namedChildren: [paramDecl],
    });
    const bodyNode = new MockNode({
      type: 'block',
      text: '{}',
      startRow: 3,
      startIndex: 40,
    });
    const methodNode = new MockNode({
      type: 'method_declaration',
      text: 'func (s *Server) Start() error {}',
      startRow: 3,
      endRow: 8,
      startIndex: 0,
      children: [receiverNode, nameNode, bodyNode],
      namedChildren: [receiverNode, nameNode, bodyNode],
      fields: { name: nameNode, receiver: receiverNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [methodNode],
      namedChildren: [methodNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'func (s *Server) Start() error {}');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('Start');
    expect(symbols[0].kind).toBe('method');
    expect(symbols[0].parentName).toBe('Server');
    expect(symbols[0].exported).toBe(true);
  });

  it('extracts struct and interface type declarations', () => {
    const structName = new MockNode({ type: 'type_identifier', text: 'Config', startRow: 0 });
    const structType = new MockNode({ type: 'struct_type', text: 'struct { ... }', startRow: 0 });
    const structSpec = new MockNode({
      type: 'type_spec',
      text: 'Config struct { ... }',
      startRow: 0,
      endRow: 3,
      children: [structName, structType],
      namedChildren: [structName, structType],
      fields: { name: structName, type: structType },
    });
    const typeDecl = new MockNode({
      type: 'type_declaration',
      text: 'type Config struct { ... }',
      startRow: 0,
      endRow: 3,
      children: [structSpec],
      namedChildren: [structSpec],
    });

    const ifaceName = new MockNode({ type: 'type_identifier', text: 'Reader', startRow: 5 });
    const ifaceType = new MockNode({
      type: 'interface_type',
      text: 'interface { ... }',
      startRow: 5,
    });
    const ifaceSpec = new MockNode({
      type: 'type_spec',
      text: 'Reader interface { ... }',
      startRow: 5,
      endRow: 8,
      children: [ifaceName, ifaceType],
      namedChildren: [ifaceName, ifaceType],
      fields: { name: ifaceName, type: ifaceType },
    });
    const typeDecl2 = new MockNode({
      type: 'type_declaration',
      text: 'type Reader interface { ... }',
      startRow: 5,
      endRow: 8,
      children: [ifaceSpec],
      namedChildren: [ifaceSpec],
    });

    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [typeDecl, typeDecl2],
      namedChildren: [typeDecl, typeDecl2],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '');

    expect(symbols).toHaveLength(2);
    expect(symbols[0].name).toBe('Config');
    expect(symbols[0].kind).toBe('class'); // struct → class
    expect(symbols[1].name).toBe('Reader');
    expect(symbols[1].kind).toBe('interface');
  });

  it('extracts const and var declarations', () => {
    const constName = new MockNode({ type: 'identifier', text: 'MaxRetries', startRow: 0 });
    const constSpec = new MockNode({
      type: 'const_spec',
      text: 'MaxRetries = 3',
      startRow: 0,
      endRow: 0,
      children: [constName],
      namedChildren: [constName],
      fields: { name: constName },
    });
    const constDecl = new MockNode({
      type: 'const_declaration',
      text: 'const MaxRetries = 3',
      startRow: 0,
      endRow: 0,
      children: [constSpec],
      namedChildren: [constSpec],
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [constDecl],
      namedChildren: [constDecl],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('MaxRetries');
    expect(symbols[0].kind).toBe('variable');
    expect(symbols[0].exported).toBe(true);
  });

  it('marks unexported (lowercase) names correctly', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'internalHelper', startRow: 0 });
    const bodyNode = new MockNode({ type: 'block', text: '{}', startRow: 0, startIndex: 30 });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'func internalHelper() {}',
      startRow: 0,
      endRow: 0,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'func internalHelper() {}');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].exported).toBe(false);
  });
});

describe('Go parser — extractReferences', () => {
  let extractReferences: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/go');
    extractReferences = (tree, src) => mod.goParser.extractReferences(tree, src);
  });

  it('extracts function call references', () => {
    const funcId = new MockNode({ type: 'identifier', text: 'Println', startRow: 5 });
    const callExpr = new MockNode({
      type: 'call_expression',
      text: 'Println("hello")',
      startRow: 5,
      children: [funcId],
      namedChildren: [funcId],
      fields: { function: funcId },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [callExpr],
      namedChildren: [callExpr],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const callRefs = refs.filter((r: any) => r.refKind === 'call');
    expect(callRefs).toHaveLength(1);
    expect(callRefs[0].symbolName).toBe('Println');
  });

  it('extracts composite literal (struct instantiation) references', () => {
    const typeNode = new MockNode({ type: 'type_identifier', text: 'Config', startRow: 2 });
    const literalNode = new MockNode({
      type: 'composite_literal',
      text: 'Config{Name: "test"}',
      startRow: 2,
      children: [typeNode],
      namedChildren: [typeNode],
      fields: { type: typeNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [literalNode],
      namedChildren: [literalNode],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const instantiateRefs = refs.filter((r: any) => r.refKind === 'instantiate');
    expect(instantiateRefs).toHaveLength(1);
    expect(instantiateRefs[0].symbolName).toBe('Config');
  });
});

describe('Go parser — extractImports', () => {
  let extractImports: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/go');
    extractImports = (tree, src) => mod.goParser.extractImports(tree, src);
  });

  it('extracts single import', () => {
    const pathNode = new MockNode({
      type: 'interpreted_string_literal',
      text: '"fmt"',
      startRow: 0,
    });
    const importDecl = new MockNode({
      type: 'import_declaration',
      text: 'import "fmt"',
      startRow: 0,
      children: [pathNode],
      namedChildren: [pathNode],
      fields: { path: pathNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [importDecl],
      namedChildren: [importDecl],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('fmt');
    expect(imports[0].isRelative).toBe(false);
  });

  it('extracts block import', () => {
    const pathNode1 = new MockNode({
      type: 'interpreted_string_literal',
      text: '"fmt"',
      startRow: 1,
    });
    const spec1 = new MockNode({
      type: 'import_spec',
      text: '"fmt"',
      startRow: 1,
      children: [pathNode1],
      namedChildren: [pathNode1],
      fields: { path: pathNode1 },
    });
    const pathNode2 = new MockNode({
      type: 'interpreted_string_literal',
      text: '"net/http"',
      startRow: 2,
    });
    const spec2 = new MockNode({
      type: 'import_spec',
      text: '"net/http"',
      startRow: 2,
      children: [pathNode2],
      namedChildren: [pathNode2],
      fields: { path: pathNode2 },
    });
    const specList = new MockNode({
      type: 'import_spec_list',
      text: '("fmt"\n"net/http")',
      startRow: 0,
      children: [spec1, spec2],
      namedChildren: [spec1, spec2],
    });
    const importDecl = new MockNode({
      type: 'import_declaration',
      text: 'import ("fmt"\n"net/http")',
      startRow: 0,
      children: [specList],
      namedChildren: [specList],
      fields: {},
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [importDecl],
      namedChildren: [importDecl],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(2);
    expect(imports[0].source).toBe('fmt');
    expect(imports[1].source).toBe('net/http');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// ── Python Parser Tests ─────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════

describe('Python parser — extractSymbols', () => {
  let extractSymbols: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/python');
    extractSymbols = (tree, src) => mod.pythonParser.extractSymbols(tree, src);
  });

  it('extracts a top-level function definition', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'process_data', startRow: 0 });
    const bodyNode = new MockNode({
      type: 'block',
      text: '    pass',
      startRow: 1,
      startIndex: 35,
    });
    const funcNode = new MockNode({
      type: 'function_definition',
      text: 'def process_data(items: list):\n    pass',
      startRow: 0,
      endRow: 1,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'def process_data(items: list):\n    pass');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('process_data');
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].exported).toBe(true);
    expect(symbols[0].parentName).toBeNull();
  });

  it('extracts a class with methods', () => {
    const methodName = new MockNode({ type: 'identifier', text: '__init__', startRow: 2 });
    const methodBody = new MockNode({
      type: 'block',
      text: '        pass',
      startRow: 3,
      startIndex: 50,
    });
    const method = new MockNode({
      type: 'function_definition',
      text: 'def __init__(self):\n        pass',
      startRow: 2,
      endRow: 3,
      startIndex: 20,
      children: [methodName, methodBody],
      namedChildren: [methodName, methodBody],
      fields: { name: methodName, body: methodBody },
    });

    const classBody = new MockNode({
      type: 'block',
      text: '    def __init__(self): pass',
      startRow: 1,
      endRow: 3,
      children: [method],
      namedChildren: [method],
    });

    const className = new MockNode({ type: 'identifier', text: 'MyService', startRow: 0 });
    const classNode = new MockNode({
      type: 'class_definition',
      text: 'class MyService:\n    def __init__(self): pass',
      startRow: 0,
      endRow: 3,
      startIndex: 0,
      children: [className, classBody],
      namedChildren: [className, classBody],
      fields: { name: className, body: classBody },
    });

    const root = new MockNode({
      type: 'module',
      text: '',
      children: [classNode],
      namedChildren: [classNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'class MyService:\n    def __init__(self): pass');

    expect(symbols).toHaveLength(2);
    expect(symbols[0].name).toBe('MyService');
    expect(symbols[0].kind).toBe('class');
    expect(symbols[1].name).toBe('__init__');
    expect(symbols[1].kind).toBe('method');
    expect(symbols[1].parentName).toBe('MyService');
  });

  it('extracts decorated functions', () => {
    const decorator = new MockNode({ type: 'decorator', text: '@staticmethod', startRow: 0 });
    const funcName = new MockNode({ type: 'identifier', text: 'create', startRow: 1 });
    const funcBody = new MockNode({
      type: 'block',
      text: '    pass',
      startRow: 2,
      startIndex: 40,
    });
    const funcDef = new MockNode({
      type: 'function_definition',
      text: 'def create():\n    pass',
      startRow: 1,
      endRow: 2,
      startIndex: 15,
      children: [funcName, funcBody],
      namedChildren: [funcName, funcBody],
      fields: { name: funcName, body: funcBody },
    });
    const decorated = new MockNode({
      type: 'decorated_definition',
      text: '@staticmethod\ndef create():\n    pass',
      startRow: 0,
      endRow: 2,
      children: [decorator, funcDef],
      namedChildren: [decorator, funcDef],
    });

    const root = new MockNode({
      type: 'module',
      text: '',
      children: [decorated],
      namedChildren: [decorated],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '@staticmethod\ndef create():\n    pass');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('create');
    expect(symbols[0].signature).toContain('@staticmethod');
  });

  it('extracts global variable assignments', () => {
    const leftNode = new MockNode({ type: 'identifier', text: 'MAX_SIZE', startRow: 0 });
    const rightNode = new MockNode({ type: 'integer', text: '1024', startRow: 0 });
    const assignExpr = new MockNode({
      type: 'assignment',
      text: 'MAX_SIZE = 1024',
      startRow: 0,
      children: [leftNode, rightNode],
      namedChildren: [leftNode, rightNode],
      fields: { left: leftNode, right: rightNode },
    });
    const exprStmt = new MockNode({
      type: 'expression_statement',
      text: 'MAX_SIZE = 1024',
      startRow: 0,
      endRow: 0,
      children: [assignExpr],
      namedChildren: [assignExpr],
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [exprStmt],
      namedChildren: [exprStmt],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'MAX_SIZE = 1024');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('MAX_SIZE');
    expect(symbols[0].kind).toBe('variable');
  });

  it('marks private names (single underscore) as not exported', () => {
    const nameNode = new MockNode({ type: 'identifier', text: '_internal', startRow: 0 });
    const bodyNode = new MockNode({ type: 'block', text: '    pass', startRow: 1, startIndex: 25 });
    const funcNode = new MockNode({
      type: 'function_definition',
      text: 'def _internal():\n    pass',
      startRow: 0,
      endRow: 1,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'def _internal():\n    pass');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].exported).toBe(false);
  });
});

describe('Python parser — extractReferences', () => {
  let extractReferences: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/python');
    extractReferences = (tree, src) => mod.pythonParser.extractReferences(tree, src);
  });

  it('extracts function call references', () => {
    const funcId = new MockNode({ type: 'identifier', text: 'print', startRow: 0 });
    const callNode = new MockNode({
      type: 'call',
      text: 'print("hello")',
      startRow: 0,
      children: [funcId],
      namedChildren: [funcId],
      fields: { function: funcId },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [callNode],
      namedChildren: [callNode],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const callRefs = refs.filter((r: any) => r.refKind === 'call');
    expect(callRefs).toHaveLength(1);
    expect(callRefs[0].symbolName).toBe('print');
  });

  it('extracts attribute access references', () => {
    const objNode = new MockNode({ type: 'identifier', text: 'self', startRow: 0 });
    const attrNode = new MockNode({ type: 'identifier', text: 'name', startRow: 0 });
    const attrExpr = new MockNode({
      type: 'attribute',
      text: 'self.name',
      startRow: 0,
      children: [objNode, attrNode],
      namedChildren: [objNode, attrNode],
      fields: { object: objNode, attribute: attrNode },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [attrExpr],
      namedChildren: [attrExpr],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const usageRefs = refs.filter((r: any) => r.refKind === 'usage');
    expect(usageRefs.length).toBeGreaterThanOrEqual(1);
    expect(usageRefs[0].symbolName).toBe('name');
  });
});

describe('Python parser — extractImports', () => {
  let extractImports: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/python');
    extractImports = (tree, src) => mod.pythonParser.extractImports(tree, src);
  });

  it('extracts import statement', () => {
    const dottedName = new MockNode({ type: 'dotted_name', text: 'os.path', startRow: 0 });
    const importStmt = new MockNode({
      type: 'import_statement',
      text: 'import os.path',
      startRow: 0,
      children: [dottedName],
      namedChildren: [dottedName],
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [importStmt],
      namedChildren: [importStmt],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('os.path');
    expect(imports[0].isRelative).toBe(false);
  });

  it('extracts from-import with module_name', () => {
    const moduleNode = new MockNode({ type: 'dotted_name', text: 'collections', startRow: 0 });
    const importFrom = new MockNode({
      type: 'import_from_statement',
      text: 'from collections import OrderedDict',
      startRow: 0,
      children: [moduleNode],
      namedChildren: [moduleNode],
      fields: { module_name: moduleNode },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [importFrom],
      namedChildren: [importFrom],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('collections');
    expect(imports[0].isRelative).toBe(false);
  });

  it('extracts relative import (from . import)', () => {
    const importFrom = new MockNode({
      type: 'import_from_statement',
      text: 'from . import utils',
      startRow: 0,
      children: [],
      namedChildren: [],
      fields: { module_name: null },
    });
    const root = new MockNode({
      type: 'module',
      text: '',
      children: [importFrom],
      namedChildren: [importFrom],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('.');
    expect(imports[0].isRelative).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// ── Rust Parser Tests ───────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════

describe('Rust parser — extractSymbols', () => {
  let extractSymbols: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/rust');
    extractSymbols = (tree, src) => mod.rustParser.extractSymbols(tree, src);
  });

  it('extracts a function item', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'process', startRow: 0 });
    const bodyNode = new MockNode({
      type: 'block',
      text: '{ }',
      startRow: 0,
      startIndex: 30,
    });
    const funcNode = new MockNode({
      type: 'function_item',
      text: 'fn process(data: &[u8]) -> Result<()> { }',
      startRow: 0,
      endRow: 3,
      startIndex: 0,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [funcNode],
      namedChildren: [funcNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'fn process(data: &[u8]) -> Result<()> { }');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('process');
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].exported).toBe(false);
  });

  it('extracts pub struct', () => {
    const visNode = new MockNode({ type: 'visibility_modifier', text: 'pub', startRow: 0 });
    const nameNode = new MockNode({ type: 'type_identifier', text: 'Config', startRow: 0 });
    const structNode = new MockNode({
      type: 'struct_item',
      text: 'pub struct Config { ... }',
      startRow: 0,
      endRow: 5,
      children: [visNode, nameNode],
      namedChildren: [visNode, nameNode],
      fields: { name: nameNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [structNode],
      namedChildren: [structNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('Config');
    expect(symbols[0].kind).toBe('class'); // struct → class
    expect(symbols[0].exported).toBe(true); // pub
  });

  it('extracts enum and trait', () => {
    const enumName = new MockNode({ type: 'type_identifier', text: 'Status', startRow: 0 });
    const enumNode = new MockNode({
      type: 'enum_item',
      text: 'enum Status { Active, Inactive }',
      startRow: 0,
      endRow: 2,
      children: [enumName],
      namedChildren: [enumName],
      fields: { name: enumName },
    });

    const traitName = new MockNode({ type: 'type_identifier', text: 'Handler', startRow: 4 });
    const traitBody = new MockNode({
      type: 'declaration_list',
      text: '{ fn handle(&self); }',
      startRow: 4,
      endRow: 6,
      children: [],
      namedChildren: [],
    });
    const traitNode = new MockNode({
      type: 'trait_item',
      text: 'trait Handler { fn handle(&self); }',
      startRow: 4,
      endRow: 6,
      children: [traitName, traitBody],
      namedChildren: [traitName, traitBody],
      fields: { name: traitName, body: traitBody },
    });

    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [enumNode, traitNode],
      namedChildren: [enumNode, traitNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '');

    expect(symbols).toHaveLength(2);
    expect(symbols[0].name).toBe('Status');
    expect(symbols[0].kind).toBe('enum');
    expect(symbols[1].name).toBe('Handler');
    expect(symbols[1].kind).toBe('interface'); // trait → interface
  });

  it('extracts impl block with methods', () => {
    const typeNode = new MockNode({ type: 'type_identifier', text: 'Server', startRow: 0 });
    const methodName = new MockNode({ type: 'identifier', text: 'new', startRow: 1 });
    const methodBody = new MockNode({
      type: 'block',
      text: '{ Server {} }',
      startRow: 1,
      startIndex: 45,
    });
    const methodItem = new MockNode({
      type: 'function_item',
      text: 'fn new() -> Self { Server {} }',
      startRow: 1,
      endRow: 3,
      startIndex: 20,
      children: [methodName, methodBody],
      namedChildren: [methodName, methodBody],
      fields: { name: methodName, body: methodBody },
    });
    const implBody = new MockNode({
      type: 'declaration_list',
      text: '{ fn new() -> Self { Server {} } }',
      startRow: 0,
      endRow: 4,
      children: [methodItem],
      namedChildren: [methodItem],
    });
    const implNode = new MockNode({
      type: 'impl_item',
      text: 'impl Server { fn new() -> Self { Server {} } }',
      startRow: 0,
      endRow: 4,
      startIndex: 0,
      children: [typeNode, implBody],
      namedChildren: [typeNode, implBody],
      fields: { type: typeNode, body: implBody, trait: null },
    });

    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [implNode],
      namedChildren: [implNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'impl Server { fn new() -> Self { Server {} } }');

    expect(symbols).toHaveLength(2);
    expect(symbols[0].name).toBe('Server');
    expect(symbols[0].kind).toBe('namespace'); // impl → namespace
    expect(symbols[1].name).toBe('new');
    expect(symbols[1].kind).toBe('method'); // fn inside impl → method
    expect(symbols[1].parentName).toBe('Server');
  });

  it('extracts impl Trait for Struct', () => {
    const traitNode = new MockNode({ type: 'type_identifier', text: 'Display', startRow: 0 });
    const typeNode = new MockNode({ type: 'type_identifier', text: 'Config', startRow: 0 });
    const implBody = new MockNode({
      type: 'declaration_list',
      text: '{}',
      startRow: 0,
      endRow: 2,
      children: [],
      namedChildren: [],
    });
    const implNode = new MockNode({
      type: 'impl_item',
      text: 'impl Display for Config {}',
      startRow: 0,
      endRow: 2,
      startIndex: 0,
      children: [traitNode, typeNode, implBody],
      namedChildren: [traitNode, typeNode, implBody],
      fields: { type: typeNode, trait: traitNode, body: implBody },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [implNode],
      namedChildren: [implNode],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, 'impl Display for Config {}');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('Display for Config');
    expect(symbols[0].kind).toBe('namespace');
  });

  it('extracts mod, const, static, type alias, and macro_rules', () => {
    const modName = new MockNode({ type: 'identifier', text: 'utils', startRow: 0 });
    const modBody = new MockNode({
      type: 'declaration_list',
      text: '{}',
      startRow: 0,
      endRow: 1,
      children: [],
      namedChildren: [],
    });
    const modItem = new MockNode({
      type: 'mod_item',
      text: 'mod utils {}',
      startRow: 0,
      endRow: 1,
      children: [modName, modBody],
      namedChildren: [modName, modBody],
      fields: { name: modName, body: modBody },
    });

    const constName = new MockNode({ type: 'identifier', text: 'MAX', startRow: 3 });
    const constItem = new MockNode({
      type: 'const_item',
      text: 'const MAX: u32 = 100;',
      startRow: 3,
      endRow: 3,
      startIndex: 0,
      children: [constName],
      namedChildren: [constName],
      fields: { name: constName },
    });

    const staticName = new MockNode({ type: 'identifier', text: 'GLOBAL', startRow: 4 });
    const staticItem = new MockNode({
      type: 'static_item',
      text: 'static GLOBAL: &str = "hello";',
      startRow: 4,
      endRow: 4,
      startIndex: 0,
      children: [staticName],
      namedChildren: [staticName],
      fields: { name: staticName },
    });

    const typeName = new MockNode({ type: 'type_identifier', text: 'Result', startRow: 5 });
    const typeItem = new MockNode({
      type: 'type_item',
      text: 'type Result<T> = std::result::Result<T, Error>;',
      startRow: 5,
      endRow: 5,
      startIndex: 0,
      children: [typeName],
      namedChildren: [typeName],
      fields: { name: typeName },
    });

    const macroName = new MockNode({ type: 'identifier', text: 'my_macro', startRow: 7 });
    const macroItem = new MockNode({
      type: 'macro_definition',
      text: 'macro_rules! my_macro { ... }',
      startRow: 7,
      endRow: 10,
      children: [macroName],
      namedChildren: [macroName],
      fields: { name: macroName },
    });

    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [modItem, constItem, staticItem, typeItem, macroItem],
      namedChildren: [modItem, constItem, staticItem, typeItem, macroItem],
    });

    const tree = mockTree(root);
    const symbols = extractSymbols(tree, '');

    expect(symbols).toHaveLength(5);
    expect(symbols[0]).toMatchObject({ name: 'utils', kind: 'namespace' });
    expect(symbols[1]).toMatchObject({ name: 'MAX', kind: 'variable' });
    expect(symbols[2]).toMatchObject({ name: 'GLOBAL', kind: 'variable' });
    expect(symbols[3]).toMatchObject({ name: 'Result', kind: 'type' });
    expect(symbols[4]).toMatchObject({
      name: 'my_macro',
      kind: 'function',
      signature: 'macro_rules! my_macro',
    });
  });
});

describe('Rust parser — extractReferences', () => {
  let extractReferences: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/rust');
    extractReferences = (tree, src) => mod.rustParser.extractReferences(tree, src);
  });

  it('extracts function call references', () => {
    const funcId = new MockNode({ type: 'identifier', text: 'process', startRow: 5 });
    const argsNode = new MockNode({ type: 'arguments', text: '()', startRow: 5 });
    const callExpr = new MockNode({
      type: 'call_expression',
      text: 'process()',
      startRow: 5,
      children: [funcId, argsNode],
      namedChildren: [funcId, argsNode],
      fields: { function: funcId, arguments: argsNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [callExpr],
      namedChildren: [callExpr],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const callRefs = refs.filter((r: any) => r.refKind === 'call');
    expect(callRefs).toHaveLength(1);
    expect(callRefs[0].symbolName).toBe('process');
  });

  it('extracts method call references', () => {
    const nameNode = new MockNode({ type: 'identifier', text: 'start', startRow: 2 });
    const methodCall = new MockNode({
      type: 'method_call_expression',
      text: 'server.start()',
      startRow: 2,
      children: [nameNode],
      namedChildren: [nameNode],
      fields: { name: nameNode },
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [methodCall],
      namedChildren: [methodCall],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const callRefs = refs.filter((r: any) => r.refKind === 'call');
    expect(callRefs).toHaveLength(1);
    expect(callRefs[0].symbolName).toBe('start');
  });

  it('extracts use declaration references', () => {
    // AST structure: use_declaration → scoped_identifier(name: "HashMap")
    const hashMapIdent = new MockNode({
      type: 'identifier',
      text: 'HashMap',
      startRow: 0,
    });
    const scopedIdent = new MockNode({
      type: 'scoped_identifier',
      text: 'std::collections::HashMap',
      startRow: 0,
      children: [hashMapIdent],
      namedChildren: [hashMapIdent],
      fields: { name: hashMapIdent },
    });
    const useDecl = new MockNode({
      type: 'use_declaration',
      text: 'use std::collections::HashMap;',
      startRow: 0,
      children: [scopedIdent],
      namedChildren: [scopedIdent],
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [useDecl],
      namedChildren: [useDecl],
    });

    const tree = mockTree(root);
    const refs = extractReferences(tree, '');

    const importRefs = refs.filter((r: any) => r.refKind === 'import');
    expect(importRefs).toHaveLength(1);
    expect(importRefs[0].symbolName).toBe('HashMap');
  });
});

describe('Rust parser — extractImports', () => {
  let extractImports: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/rust');
    extractImports = (tree, src) => mod.rustParser.extractImports(tree, src);
  });

  it('extracts use std::* as non-relative', () => {
    const useDecl = new MockNode({
      type: 'use_declaration',
      text: 'use std::collections::HashMap;',
      startRow: 0,
      children: [],
      namedChildren: [],
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [useDecl],
      namedChildren: [useDecl],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('std::collections::HashMap');
    expect(imports[0].isRelative).toBe(false);
  });

  it('extracts use crate::* as relative', () => {
    const useDecl = new MockNode({
      type: 'use_declaration',
      text: 'use crate::module::Config;',
      startRow: 0,
      children: [],
      namedChildren: [],
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [useDecl],
      namedChildren: [useDecl],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('crate::module::Config');
    expect(imports[0].isRelative).toBe(true);
  });

  it('extracts use super::* as relative', () => {
    const useDecl = new MockNode({
      type: 'use_declaration',
      text: 'use super::utils::helper;',
      startRow: 0,
      children: [],
      namedChildren: [],
    });
    const root = new MockNode({
      type: 'source_file',
      text: '',
      children: [useDecl],
      namedChildren: [useDecl],
    });

    const tree = mockTree(root);
    const imports = extractImports(tree, '');

    expect(imports).toHaveLength(1);
    expect(imports[0].source).toBe('super::utils::helper');
    expect(imports[0].isRelative).toBe(true);
  });
});
