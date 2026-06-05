import { describe, expect, it } from 'vitest';

import { formatSessionRef } from '@/utils/sessionRef';

const id = 'app-1234abcd-ffff-0000-1111-222233334444';
const projectPath = '/Users/u/repo';

describe('formatSessionRef', () => {
  it('emits the canonical markdown for a normal title', () => {
    expect(formatSessionRef({ id, projectPath, title: 'My session' })).toBe(
      `*[My session](${projectPath}::${id})`
    );
  });

  it('truncates titles longer than 20 chars with an ellipsis', () => {
    // 21 chars
    const title = 'abcdefghijklmnopqrstu';
    expect(formatSessionRef({ id, projectPath, title })).toBe(
      `*[abcdefghijklmnopqrst...](${projectPath}::${id})`
    );
  });

  it('keeps exactly 20-char titles without an ellipsis', () => {
    const title = 'abcdefghijklmnopqrst'; // 20 chars
    expect(formatSessionRef({ id, projectPath, title })).toBe(
      `*[abcdefghijklmnopqrst](${projectPath}::${id})`
    );
  });

  it('replaces brackets and newlines with spaces, then trims', () => {
    expect(formatSessionRef({ id, projectPath, title: '  [Hello]\nworld\r  ' })).toBe(
      `*[Hello world](${projectPath}::${id})`
    );
  });

  it('renders empty label for whitespace-only titles', () => {
    expect(formatSessionRef({ id, projectPath, title: '   \n\r  ' })).toBe(
      `*[](${projectPath}::${id})`
    );
  });
});
