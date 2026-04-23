import { describe, it, expect } from 'vitest';

import { stripAnsi } from '@/utils/ansi';

describe('stripAnsi', () => {
  it('returns plain text unchanged', () => {
    expect(stripAnsi('hello world')).toBe('hello world');
  });

  it('handles empty string', () => {
    expect(stripAnsi('')).toBe('');
  });

  it('strips SGR color sequences', () => {
    expect(stripAnsi('\x1B[31mred text\x1B[0m')).toBe('red text');
  });

  it('strips bold/dim SGR sequences', () => {
    expect(stripAnsi('\x1B[1mbold\x1B[22m')).toBe('bold');
  });

  it('strips reset sequence', () => {
    expect(stripAnsi('\x1B[0mreset')).toBe('reset');
  });

  it('strips cursor movement sequences', () => {
    expect(stripAnsi('\x1B[2Aup2lines')).toBe('up2lines');
  });

  it('strips erase-in-display sequences', () => {
    expect(stripAnsi('\x1B[2Jcleared')).toBe('cleared');
  });

  it('strips OSC hyperlink sequences', () => {
    // OSC sequence with BEL terminator
    expect(stripAnsi('\x1B]8;;https://example.com\x07link\x1B]8;;\x07')).toBe('link');
  });

  it('strips OSC sequences with ST terminator', () => {
    // OSC sequence with ST (ESC \) terminator
    expect(stripAnsi('\x1B]0;title\x1B\\text')).toBe('text');
  });

  it('strips charset designation sequences', () => {
    expect(stripAnsi('\x1B(Bhello')).toBe('hello');
  });

  it('strips multiple sequences in one string', () => {
    expect(stripAnsi('\x1B[32mgreen\x1B[0m \x1B[34mblue\x1B[0m')).toBe('green blue');
  });

  it('preserves non-ANSI text between sequences', () => {
    expect(stripAnsi('before\x1B[1mafter')).toBe('beforeafter');
  });

  it('strips multi-parameter SGR sequences', () => {
    expect(stripAnsi('\x1B[1;32mgreen bold\x1B[0m')).toBe('green bold');
  });
});
