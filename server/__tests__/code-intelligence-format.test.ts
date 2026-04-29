/**
 * Code Intelligence — formatOutline read hint tests
 *
 * Verifies that the [read: offset=N, limit=M] hint is appended to each symbol
 * in the formatted outline output.
 */

import { formatOutline } from '@server/routes/internal/code-intelligence';

import type { OutlineSymbol } from '@server/routes/internal/code-intelligence';

describe('formatOutline — read hints', () => {
  it('appends [read: offset=lineStart, limit=lineEnd-lineStart+1] to multi-line symbols', () => {
    const symbols: OutlineSymbol[] = [
      {
        name: 'MyClass',
        kind: 'class',
        signature: 'class MyClass',
        lineStart: 10,
        lineEnd: 50,
        exported: true,
        parentName: null,
      },
    ];

    const result = formatOutline('src/test.ts', symbols);
    expect(result).toContain('[read: offset=10, limit=41]');
    expect(result).toContain('// L10-L50');
  });

  it('appends [read: offset=lineStart, limit=1] to single-line symbols', () => {
    const symbols: OutlineSymbol[] = [
      {
        name: 'LOG',
        kind: 'variable',
        signature: 'LOG = createLogger()',
        lineStart: 5,
        lineEnd: 5,
        exported: false,
        parentName: null,
      },
    ];

    const result = formatOutline('src/test.ts', symbols);
    expect(result).toContain('[read: offset=5, limit=1]');
    expect(result).toContain('// L5');
  });

  it('includes read hint for child symbols with indent', () => {
    const symbols: OutlineSymbol[] = [
      {
        name: 'MyClass',
        kind: 'class',
        signature: 'class MyClass',
        lineStart: 10,
        lineEnd: 100,
        exported: true,
        parentName: null,
      },
      {
        name: 'myMethod',
        kind: 'method',
        signature: 'myMethod(): void',
        lineStart: 20,
        lineEnd: 35,
        exported: false,
        parentName: 'MyClass',
      },
    ];

    const result = formatOutline('src/test.ts', symbols);
    const lines = result.split('\n');
    const methodLine = lines.find((l) => l.includes('myMethod'));
    expect(methodLine).toContain('  '); // indented
    expect(methodLine).toContain('[read: offset=20, limit=16]');
  });
});
