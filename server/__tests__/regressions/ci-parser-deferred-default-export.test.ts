/**
 * Regression test: deferred default exports in tsx/ts files
 *
 * The common React pattern `const Foo = () => {}; export default Foo;`
 * was not recognized — the parser left Foo as `exported: false`, causing
 * code_outline to return 0 symbols for most tsx component files.
 *
 * Fix: the export_statement handler now retroactively marks the previously
 * declared symbol as exported when it encounters `export default <identifier>`.
 */

import type TreeSitter from 'web-tree-sitter';

// ── Mock tree-sitter Node builder (same pattern as code-intelligence-parser.test.ts) ──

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

// ── Helper: build a "const Foo = () => {}; export default Foo;" AST ──

function buildDeferredDefaultExportAST(symbolName: string) {
  // const <symbolName> = () => { ... }
  const varName = new MockNode({ type: 'identifier', text: symbolName, startRow: 0 });
  const arrowBody = new MockNode({
    type: 'statement_block',
    text: '{ ... }',
    startRow: 0,
    startIndex: 20,
  });
  const arrowFn = new MockNode({
    type: 'arrow_function',
    text: '() => { ... }',
    startRow: 0,
    endRow: 5,
    startIndex: 15,
    children: [arrowBody],
    namedChildren: [arrowBody],
  });
  const declarator = new MockNode({
    type: 'variable_declarator',
    text: `${symbolName} = () => { ... }`,
    startRow: 0,
    endRow: 5,
    startIndex: 6,
    children: [varName, arrowFn],
    namedChildren: [varName, arrowFn],
    fields: { name: varName, value: arrowFn },
  });
  const lexDecl = new MockNode({
    type: 'lexical_declaration',
    text: `const ${symbolName} = () => { ... }`,
    startRow: 0,
    endRow: 5,
    children: [declarator],
    namedChildren: [declarator],
  });

  // export default <symbolName>;
  const defaultKeyword = new MockNode({ type: 'default', text: 'default', startRow: 7 });
  const exportIdent = new MockNode({ type: 'identifier', text: symbolName, startRow: 7 });
  const exportStmt = new MockNode({
    type: 'export_statement',
    text: `export default ${symbolName};`,
    startRow: 7,
    endRow: 7,
    children: [defaultKeyword, exportIdent],
    namedChildren: [exportIdent],
  });

  const program = new MockNode({
    type: 'program',
    text: '',
    children: [lexDecl, exportStmt],
    namedChildren: [lexDecl, exportStmt],
  });

  return { program, tree: mockTree(program) };
}

// ── Tests ──

describe('Regression: deferred default export recognition', () => {
  let extractSymbols: (tree: TreeSitter.Tree, sourceCode: string) => any[];

  beforeAll(async () => {
    const mod = await import('@server/code-intelligence/parsers/typescript');
    extractSymbols = (tree, sourceCode) => mod.typescriptParser.extractSymbols(tree, sourceCode);
  });

  it('marks a const component as exported when followed by "export default Foo"', () => {
    const { tree } = buildDeferredDefaultExportAST('LoginForm');
    const sourceCode = 'const LoginForm = () => { ... };\nexport default LoginForm;';
    const symbols = extractSymbols(tree, sourceCode);

    const loginForm = symbols.find((s: any) => s.name === 'LoginForm');
    expect(loginForm).toBeDefined();
    expect(loginForm.exported).toBe(true);
    expect(loginForm.isDefaultExport).toBe(true);
  });

  it('does not double-create symbols for deferred default exports', () => {
    const { tree } = buildDeferredDefaultExportAST('MyComponent');
    const sourceCode = 'const MyComponent = () => { ... };\nexport default MyComponent;';
    const symbols = extractSymbols(tree, sourceCode);

    const matches = symbols.filter((s: any) => s.name === 'MyComponent');
    expect(matches).toHaveLength(1);
  });

  it('still works for inline export default function', () => {
    // export default function handler() { ... }
    const nameNode = new MockNode({ type: 'identifier', text: 'handler', startRow: 0 });
    const bodyNode = new MockNode({
      type: 'statement_block',
      text: '{ ... }',
      startRow: 0,
      startIndex: 35,
    });
    const funcNode = new MockNode({
      type: 'function_declaration',
      text: 'function handler() { ... }',
      startRow: 0,
      endRow: 3,
      startIndex: 15,
      children: [nameNode, bodyNode],
      namedChildren: [nameNode, bodyNode],
      fields: { name: nameNode, body: bodyNode },
    });
    const defaultKeyword = new MockNode({ type: 'default', text: 'default', startRow: 0 });
    const exportStmt = new MockNode({
      type: 'export_statement',
      text: 'export default function handler() { ... }',
      startRow: 0,
      endRow: 3,
      children: [defaultKeyword, funcNode],
      namedChildren: [funcNode],
    });
    funcNode.parent = exportStmt;

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [exportStmt],
      namedChildren: [exportStmt],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'export default function handler() { ... }');

    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('handler');
    expect(symbols[0].exported).toBe(true);
  });

  it('handles React.FC pattern: const Foo: React.FC<Props> = ({ ... }) => { ... }', () => {
    const { tree } = buildDeferredDefaultExportAST('ConfirmationModal');
    const sourceCode =
      'const ConfirmationModal: React.FC<Props> = ({ ... }) => { ... };\nexport default ConfirmationModal;';
    const symbols = extractSymbols(tree, sourceCode);

    const modal = symbols.find((s: any) => s.name === 'ConfirmationModal');
    expect(modal).toBeDefined();
    expect(modal.exported).toBe(true);
    expect(modal.isDefaultExport).toBe(true);
  });

  it('does not mark unrelated symbols when export default references a non-existent name', () => {
    // const Foo = ...; export default Bar;  (Bar never declared)
    const varName = new MockNode({ type: 'identifier', text: 'Foo', startRow: 0 });
    const declarator = new MockNode({
      type: 'variable_declarator',
      text: 'Foo = {}',
      startRow: 0,
      endRow: 0,
      startIndex: 6,
      children: [varName],
      namedChildren: [varName],
      fields: { name: varName },
    });
    const lexDecl = new MockNode({
      type: 'lexical_declaration',
      text: 'const Foo = {}',
      startRow: 0,
      endRow: 0,
      children: [declarator],
      namedChildren: [declarator],
    });

    const defaultKeyword = new MockNode({ type: 'default', text: 'default', startRow: 2 });
    const exportIdent = new MockNode({ type: 'identifier', text: 'Bar', startRow: 2 });
    const exportStmt = new MockNode({
      type: 'export_statement',
      text: 'export default Bar;',
      startRow: 2,
      endRow: 2,
      children: [defaultKeyword, exportIdent],
      namedChildren: [exportIdent],
    });

    const program = new MockNode({
      type: 'program',
      text: '',
      children: [lexDecl, exportStmt],
      namedChildren: [lexDecl, exportStmt],
    });

    const tree = mockTree(program);
    const symbols = extractSymbols(tree, 'const Foo = {};\nexport default Bar;');

    const foo = symbols.find((s: any) => s.name === 'Foo');
    expect(foo).toBeDefined();
    expect(foo.exported).toBe(false); // Foo should NOT be marked exported
  });
});
