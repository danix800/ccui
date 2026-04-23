import { describe, it, expect } from 'vitest';

import { decodeHtmlEntities } from '@/utils/htmlUtils';

describe('decodeHtmlEntities', () => {
  it('returns plain text unchanged', () => {
    expect(decodeHtmlEntities('hello world')).toBe('hello world');
  });

  it('handles empty string', () => {
    expect(decodeHtmlEntities('')).toBe('');
  });

  it('decodes &amp;', () => {
    expect(decodeHtmlEntities('&amp;')).toBe('&');
  });

  it('decodes &lt; and &gt;', () => {
    expect(decodeHtmlEntities('&lt;')).toBe('<');
    expect(decodeHtmlEntities('&gt;')).toBe('>');
  });

  it('decodes &quot;', () => {
    expect(decodeHtmlEntities('&quot;')).toBe('"');
  });

  it('decodes &apos;', () => {
    expect(decodeHtmlEntities('&apos;')).toBe("'");
  });

  it('decodes multiple entities in one string', () => {
    expect(decodeHtmlEntities('&lt;div&gt;Hello&lt;/div&gt;')).toBe('<div>Hello</div>');
  });

  it('decodes numeric HTML entities', () => {
    expect(decodeHtmlEntities('&#65;')).toBe('A');
    expect(decodeHtmlEntities('&#x41;')).toBe('A');
  });

  it('returns non-string values as-is (type guard)', () => {
    // The function checks typeof str !== 'string' and returns early
    expect(decodeHtmlEntities(42 as unknown as string)).toBe(42 as unknown);
    expect(decodeHtmlEntities(null as unknown as string)).toBe(null as unknown);
    expect(decodeHtmlEntities(undefined as unknown as string)).toBe(undefined as unknown);
  });

  it('handles text with no entities', () => {
    expect(decodeHtmlEntities('no entities here')).toBe('no entities here');
  });

  it('decodes &nbsp;', () => {
    // Non-breaking space
    const result = decodeHtmlEntities('a&nbsp;b');
    expect(result).toBe('a\u00A0b');
  });
});
