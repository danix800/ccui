/**
 * Regression: normalizeInlineCodeFences must not collapse a closing fence +
 * intervening single-line paragraph + opening fence into inline code.
 *
 * Root cause: the old regex used `\s*` (which matches newlines) around the
 * capture group, causing it to greedily bridge across block boundaries.
 * Fix: replaced `\s*` with `[ \t]*` and disallowed backticks in the capture.
 */
import { describe, expect, it } from 'vitest';

import { normalizeInlineCodeFences } from '@/features/chat/utils/normalizeInlineCodeFences';

describe('normalizeInlineCodeFences', () => {
  it('preserves all 4 fences when a mermaid block is followed by a paragraph and a plain code block', () => {
    const input = [
      '```mermaid',
      'graph LR',
      '    A --> B',
      '```',
      '',
      '**「CEN 是什么」典型链路**：',
      '',
      '```',
      '用户提问',
      '```',
    ].join('\n');

    const result = normalizeInlineCodeFences(input);

    // All four triple-backtick fences must survive
    const fenceCount = (result.match(/```/g) ?? []).length;
    expect(fenceCount).toBe(4);

    // The mermaid block content must still be intact
    expect(result).toContain('```mermaid');
    expect(result).toContain('graph LR');

    // The paragraph must remain as text, not absorbed into code
    expect(result).toContain('**「CEN 是什么」典型链路**：');
  });

  it('folds a genuine single-line inline fence into backtick code', () => {
    const input = '```foo```';
    expect(normalizeInlineCodeFences(input)).toBe('`foo`');
  });

  it('folds a single-line inline fence with surrounding spaces', () => {
    const input = '``` bar baz ```';
    expect(normalizeInlineCodeFences(input)).toBe('`bar baz`');
  });

  it('does not fold when the content spans multiple lines', () => {
    // A real multi-line code block: the opening and closing fences live on
    // separate lines from the content — must not be touched.
    const input = ['```', 'line one', 'line two', '```'].join('\n');
    const result = normalizeInlineCodeFences(input);
    const fenceCount = (result.match(/```/g) ?? []).length;
    expect(fenceCount).toBe(2);
    expect(result).toContain('line one');
    expect(result).toContain('line two');
  });

  it('does not fold when a single-line paragraph sits between two blocks', () => {
    // Three-block structure: two real code blocks separated by one line of prose.
    const input = ['```', 'block one', '```', '', 'some prose', '', '```', 'block two', '```'].join(
      '\n'
    );
    const result = normalizeInlineCodeFences(input);
    const fenceCount = (result.match(/```/g) ?? []).length;
    expect(fenceCount).toBe(4);
    expect(result).toContain('block one');
    expect(result).toContain('block two');
    expect(result).toContain('some prose');
  });
});
