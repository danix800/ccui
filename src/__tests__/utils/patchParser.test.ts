import { describe, it, expect } from 'vitest';

import { parsePatch } from '@/utils/patchParser';

describe('parsePatch', () => {
  it('returns original patch when no hunk header is present', () => {
    const patch = 'no @@ hunk header here';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe(patch);
    expect(result.newContent).toBe(patch);
  });

  it('handles empty string (both sides empty)', () => {
    const result = parsePatch('');
    expect(result.oldContent).toBe('');
    expect(result.newContent).toBe('');
  });

  it('parses context lines into both old and new content', () => {
    const patch = '@@ -1,1 +1,1 @@\n context line';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('context line');
    expect(result.newContent).toBe('context line');
  });

  it('parses removed lines into oldContent', () => {
    const patch = '@@ -1,1 +0,0 @@\n-removed line';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('removed line');
  });

  it('parses added lines into newContent', () => {
    const patch = '@@ -0,0 +1,1 @@\n+added line';
    const result = parsePatch(patch);
    expect(result.newContent).toBe('added line');
  });

  it('strips the leading + and - characters from lines', () => {
    const patch = '@@ -1,1 +1,1 @@\n-old value\n+new value';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('old value');
    expect(result.newContent).toBe('new value');
  });

  it('falls back to patch string when no removed lines (oldContent)', () => {
    // Addition-only: no - lines, so oldLines is empty → fallback to full patch
    const patch = '@@ -0,0 +1,2 @@\n+new line 1\n+new line 2';
    const result = parsePatch(patch);
    // oldLines.join('\n') === '' → '' || patch === patch
    expect(result.oldContent).toBe(patch);
    expect(result.newContent).toBe('new line 1\nnew line 2');
  });

  it('falls back to patch string when no added lines (newContent)', () => {
    // Removal-only: no + lines, so newLines is empty → fallback to full patch
    const patch = '@@ -1,2 +0,0 @@\n-old line 1\n-old line 2';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('old line 1\nold line 2');
    // newLines.join('\n') === '' → '' || patch === patch
    expect(result.newContent).toBe(patch);
  });

  it('parses full unified diff with context, removed, and added lines', () => {
    const patch = '@@ -1,3 +1,3 @@\n context before\n-old line\n+new line\n context after';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('context before\nold line\ncontext after');
    expect(result.newContent).toBe('context before\nnew line\ncontext after');
  });

  it('ignores lines before the first @@ header', () => {
    const patch = '--- a/file.ts\n+++ b/file.ts\n@@ -1,1 +1,1 @@\n-old\n+new';
    const result = parsePatch(patch);
    expect(result.oldContent).toBe('old');
    expect(result.newContent).toBe('new');
  });

  it('handles multiple hunks (processes all @@ sections)', () => {
    const patch =
      '@@ -1,1 +1,1 @@\n-first old\n+first new\n@@ -10,1 +10,1 @@\n-second old\n+second new';
    const result = parsePatch(patch);
    expect(result.oldContent).toContain('first old');
    expect(result.oldContent).toContain('second old');
    expect(result.newContent).toContain('first new');
    expect(result.newContent).toContain('second new');
  });
});
