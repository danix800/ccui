import { describe, it, expect } from 'vitest';

import { calculateDiff } from '@/utils/diffUtils';

import type { DiffLine } from '@/utils/diffUtils';

describe('calculateDiff', () => {
  it('returns empty array for identical single-line strings', () => {
    expect(calculateDiff('hello', 'hello')).toEqual([]);
  });

  it('returns empty array for identical multi-line strings', () => {
    expect(calculateDiff('a\nb\nc', 'a\nb\nc')).toEqual([]);
  });

  it('returns empty array for two empty strings', () => {
    expect(calculateDiff('', '')).toEqual([]);
  });

  it('detects added lines when new string has more content', () => {
    const result = calculateDiff('', 'new line');
    expect(result).toContainEqual<DiffLine>({ type: 'added', content: 'new line', lineNum: 1 });
  });

  it('detects removed lines when old string has more content', () => {
    const result = calculateDiff('old line', '');
    expect(result).toContainEqual<DiffLine>({ type: 'removed', content: 'old line', lineNum: 1 });
  });

  it('detects changed lines (removed + added pair)', () => {
    const result = calculateDiff('old', 'new');
    expect(result).toContainEqual<DiffLine>({ type: 'removed', content: 'old', lineNum: 1 });
    expect(result).toContainEqual<DiffLine>({ type: 'added', content: 'new', lineNum: 1 });
  });

  it('skips identical context lines', () => {
    const result = calculateDiff('same\nold\nsame', 'same\nnew\nsame');
    const sameLines = result.filter((d) => d.content === 'same');
    expect(sameLines).toHaveLength(0);
  });

  it('includes changed lines alongside identical lines', () => {
    const result = calculateDiff('same\nold\nsame', 'same\nnew\nsame');
    expect(result.some((d) => d.type === 'removed' && d.content === 'old')).toBe(true);
    expect(result.some((d) => d.type === 'added' && d.content === 'new')).toBe(true);
  });

  it('tracks line numbers correctly for changed lines', () => {
    const result = calculateDiff('a\nb', 'a\nc');
    const removed = result.find((d) => d.type === 'removed');
    const added = result.find((d) => d.type === 'added');
    expect(removed?.lineNum).toBe(2);
    expect(added?.lineNum).toBe(2);
  });

  it('tracks line numbers starting from 1', () => {
    const result = calculateDiff('first', 'changed');
    expect(result.find((d) => d.type === 'removed')?.lineNum).toBe(1);
    expect(result.find((d) => d.type === 'added')?.lineNum).toBe(1);
  });

  it('handles added extra lines at end', () => {
    const result = calculateDiff('a', 'a\nb\nc');
    const added = result.filter((d) => d.type === 'added');
    expect(added).toHaveLength(2);
    expect(added[0].content).toBe('b');
    expect(added[1].content).toBe('c');
  });

  it('handles removed extra lines at end', () => {
    const result = calculateDiff('a\nb\nc', 'a');
    const removed = result.filter((d) => d.type === 'removed');
    expect(removed).toHaveLength(2);
    expect(removed[0].content).toBe('b');
    expect(removed[1].content).toBe('c');
  });

  it('assigns correct lineNum for appended lines', () => {
    const result = calculateDiff('a', 'a\nb');
    const added = result.find((d) => d.type === 'added');
    expect(added?.lineNum).toBe(2);
  });

  it('handles multi-line changes in middle', () => {
    const oldStr = 'line1\nline2\nline3';
    const newStr = 'line1\nchanged\nline3';
    const result = calculateDiff(oldStr, newStr);
    expect(result.some((d) => d.type === 'removed' && d.content === 'line2')).toBe(true);
    expect(result.some((d) => d.type === 'added' && d.content === 'changed')).toBe(true);
  });

  it('returns only DiffLine objects with correct shape', () => {
    const result = calculateDiff('old', 'new');
    for (const line of result) {
      expect(line).toHaveProperty('type');
      expect(line).toHaveProperty('content');
      expect(line).toHaveProperty('lineNum');
      expect(['added', 'removed']).toContain(line.type);
    }
  });
});
