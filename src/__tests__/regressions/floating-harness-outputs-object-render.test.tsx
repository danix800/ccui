/**
 * Regression: FloatingHarness CompletionReportSection rendered
 *   <li>{o}</li>
 * directly over `payload.outputs`, assuming each entry is a string. When the
 * muleteam-orval Generator (app-99196fe4-4b4c-4ae9-ae68-4f659d124db8) submitted
 * structured `{file, commit}` / `{file, commits: [...]}` objects, React threw
 * error #31 ("Objects are not valid as a React child") and the entire
 * Reports tab crashed for the user inspecting the Evaluator session.
 *
 * Fix: a shared formatter (`formatOutputItem`) renders both strings and
 * file-ref objects safely. This test exercises that formatter and verifies
 * a production-shaped render does not throw.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  coerceOutputItem,
  formatOutputItem,
  isOutputFileRef,
  normalizeKnownIssues,
  normalizeOutputs,
} from '@shared/utils/harnessOutputs';

import type { OutputItem } from '@shared/types/harness';

const realOutputs: OutputItem[] = [
  {
    file: 'src/muleteam/docs/superpowers/handoffs/2026-06-05-muleteam-route-shapes.md',
    commit: '5b5a0a4e9b',
  },
  {
    file: 'src/muleteam/scripts/generate-openapi.ts',
    commits: [
      '5de93098ee',
      'ca3ca68cd3',
      'ef0e91ef9a',
      '53de4832fe',
      'a6ec4c7a0f',
      '05a138d9f9',
      'ae740e9f91',
      '11f7171f2f',
      '47d5c92871',
    ],
  },
  { file: 'src/muleteam/src/lib/schemas/responses.ts', commit: '6cce417797' },
];

describe('harnessOutputs formatter (FloatingHarness React #31 guard)', () => {
  it('passes plain string entries through unchanged', () => {
    expect(formatOutputItem('plain.ts')).toBe('plain.ts');
  });

  it('formats {file, commit} as "file · <short-sha>"', () => {
    expect(formatOutputItem({ file: 'src/x.ts', commit: '5b5a0a4e9b' })).toBe('src/x.ts · 5b5a0a4');
  });

  it('formats {file, commits: [...]} with first 3 shortened + "+N more"', () => {
    const out = formatOutputItem({
      file: 'src/y.ts',
      commits: ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3', 'ddddddd4', 'eeeeeee5'],
    });
    expect(out).toBe('src/y.ts · aaaaaaa, bbbbbbb, ccccccc (+2 more)');
  });

  it('renders just the file when no commit info is present', () => {
    expect(formatOutputItem({ file: 'src/z.ts' })).toBe('src/z.ts');
  });

  it('isOutputFileRef rejects malformed shapes', () => {
    expect(isOutputFileRef({ file: 'x.ts' })).toBe(true);
    expect(isOutputFileRef({ file: '' })).toBe(false);
    expect(isOutputFileRef({ file: 'x.ts', commit: 123 })).toBe(false);
    expect(isOutputFileRef({ file: 'x.ts', commits: ['a', 1] })).toBe(false);
    expect(isOutputFileRef({ commit: 'abc' })).toBe(false);
    expect(isOutputFileRef('str')).toBe(false);
    expect(isOutputFileRef(null)).toBe(false);
  });

  it('coerceOutputItem JSON-stringifies unknown shapes (no throw later)', () => {
    expect(coerceOutputItem({ random: 1 })).toContain('"random":1');
    expect(coerceOutputItem(42)).toBe('42');
  });

  it('normalizeOutputs and normalizeKnownIssues handle non-array input', () => {
    expect(normalizeOutputs(undefined)).toEqual([]);
    expect(normalizeOutputs('not-array')).toEqual([]);
    expect(normalizeKnownIssues(undefined)).toEqual([]);
    expect(normalizeKnownIssues('single string')).toEqual(['single string']);
  });
});

describe('React render — mixed outputs shape (regression for React #31)', () => {
  it('does not throw when rendering <li>{formatOutputItem(o)}</li> over mixed shapes', () => {
    expect(() =>
      render(
        <ul>
          {realOutputs.map((o, i) => (
            <li key={i}>{formatOutputItem(o)}</li>
          ))}
        </ul>
      )
    ).not.toThrow();
  });

  it('renders all entries as visible text content', () => {
    const { container } = render(
      <ul>
        {realOutputs.map((o, i) => (
          <li key={i}>{formatOutputItem(o)}</li>
        ))}
      </ul>
    );
    const text = container.textContent ?? '';
    expect(text).toContain('responses.ts');
    expect(text).toContain('5b5a0a4'); // short SHA for the first commit
    expect(text).toContain('+6 more'); // 9 commits − 3 shown
  });
});
