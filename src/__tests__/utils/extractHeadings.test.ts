import { describe, it, expect } from 'vitest';

import { slugify, extractTextFromChildren, extractHeadings } from '@/utils/extractHeadings';

describe('slugify', () => {
  it('converts text to lowercase', () => {
    expect(slugify('Hello World')).toBe('hello-world');
  });

  it('trims leading and trailing whitespace', () => {
    expect(slugify('  hello  ')).toBe('hello');
  });

  it('replaces internal spaces with hyphens', () => {
    expect(slugify('foo bar baz')).toBe('foo-bar-baz');
  });

  it('removes special characters', () => {
    expect(slugify('hello!@#world')).toBe('helloworld');
  });

  it('collapses multiple consecutive hyphens', () => {
    expect(slugify('hello--world')).toBe('hello-world');
  });

  it('removes leading hyphens', () => {
    expect(slugify('-hello')).toBe('hello');
  });

  it('removes trailing hyphens', () => {
    expect(slugify('hello-')).toBe('hello');
  });

  it('preserves Chinese (CJK) characters', () => {
    expect(slugify('你好世界')).toBe('你好世界');
  });

  it('preserves Unicode letters', () => {
    expect(slugify('café résumé')).toBe('café-résumé');
  });

  it('handles empty string', () => {
    expect(slugify('')).toBe('');
  });

  it('handles string with only special characters', () => {
    expect(slugify('!@#$%')).toBe('');
  });

  it('preserves numbers', () => {
    expect(slugify('heading 123')).toBe('heading-123');
  });

  it('converts mixed-case with numbers', () => {
    expect(slugify('My Section 2.0')).toBe('my-section-20');
  });
});

describe('extractTextFromChildren', () => {
  it('returns string children as-is', () => {
    expect(extractTextFromChildren('hello')).toBe('hello');
  });

  it('converts number children to string', () => {
    expect(extractTextFromChildren(42)).toBe('42');
    expect(extractTextFromChildren(0)).toBe('0');
  });

  it('handles array of strings', () => {
    expect(extractTextFromChildren(['hello', ' ', 'world'])).toBe('hello world');
  });

  it('handles nested arrays', () => {
    expect(extractTextFromChildren(['a', ['b', 'c']])).toBe('abc');
  });

  it('handles empty array', () => {
    expect(extractTextFromChildren([])).toBe('');
  });

  it('returns empty string for null', () => {
    expect(extractTextFromChildren(null)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(extractTextFromChildren(undefined)).toBe('');
  });

  it('returns empty string for boolean', () => {
    expect(extractTextFromChildren(true)).toBe('');
    expect(extractTextFromChildren(false)).toBe('');
  });

  it('extracts text from object with props.children (React element shape)', () => {
    const node = { props: { children: 'nested text' } } as unknown as React.ReactNode;
    expect(extractTextFromChildren(node)).toBe('nested text');
  });

  it('extracts text from nested React element props', () => {
    const node = {
      props: { children: { props: { children: 'deep text' } } },
    } as unknown as React.ReactNode;
    expect(extractTextFromChildren(node)).toBe('deep text');
  });

  it('handles mixed array with numbers and strings', () => {
    expect(extractTextFromChildren(['value: ', 42])).toBe('value: 42');
  });
});

describe('extractHeadings', () => {
  it('returns empty array for empty string', () => {
    expect(extractHeadings('')).toEqual([]);
  });

  it('returns empty array when no headings present', () => {
    expect(extractHeadings('Just regular text\nNo headings here')).toEqual([]);
  });

  it('extracts an h1 heading', () => {
    const result = extractHeadings('# Hello World');
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ level: 1, text: 'Hello World', id: 'hello-world' });
  });

  it('extracts headings of all levels 1–6', () => {
    const markdown = '# H1\n## H2\n### H3\n#### H4\n##### H5\n###### H6';
    const result = extractHeadings(markdown);
    expect(result).toHaveLength(6);
    expect(result.map((h) => h.level)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('trims trailing whitespace from heading text', () => {
    const result = extractHeadings('#   Spaced Heading   ');
    expect(result[0].text).toBe('Spaced Heading');
  });

  it('generates correct slug id for heading', () => {
    const result = extractHeadings('## My Section');
    expect(result[0].id).toBe('my-section');
  });

  it('handles duplicate headings by appending incrementing suffix', () => {
    const markdown = '# Duplicate\n## Other\n# Duplicate';
    const result = extractHeadings(markdown);
    expect(result[0].id).toBe('duplicate');
    expect(result[2].id).toBe('duplicate-1');
  });

  it('handles three duplicate headings', () => {
    const markdown = '# Same\n# Same\n# Same';
    const result = extractHeadings(markdown);
    expect(result[0].id).toBe('same');
    expect(result[1].id).toBe('same-1');
    expect(result[2].id).toBe('same-2');
  });

  it('does not match headings without space after #', () => {
    // '#hello' (no space) should not be matched
    const result = extractHeadings('#nospace');
    expect(result).toHaveLength(0);
  });

  it('extracts multiple headings in order', () => {
    const markdown = '# First\n## Second\n### Third';
    const result = extractHeadings(markdown);
    expect(result[0].text).toBe('First');
    expect(result[1].text).toBe('Second');
    expect(result[2].text).toBe('Third');
  });

  it('handles headings with special characters in text', () => {
    const result = extractHeadings('## Hello, World!');
    expect(result[0].text).toBe('Hello, World!');
    expect(result[0].id).toBe('hello-world');
  });
});
