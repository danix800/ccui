import { describe, it, expect } from 'vitest';

import { extractSessionIdentities } from '@/utils/sessionIdentityParser';

describe('extractSessionIdentities', () => {
  describe('compact format', () => {
    it('extracts a parent identity', () => {
      const text =
        '<!-- session-identity:parent session=abc123 project=/path/to/proj -->\nHello World';
      const result = extractSessionIdentities(text);
      expect(result.identities).toHaveLength(1);
      expect(result.identities[0]).toEqual({
        type: 'parent',
        sessionId: 'abc123',
        projectPath: '/path/to/proj',
        rawContent: '<!-- session-identity:parent session=abc123 project=/path/to/proj -->',
      });
    });

    it('extracts a child identity', () => {
      const text = '<!-- session-identity:child session=child-id project=/child/path -->';
      const result = extractSessionIdentities(text);
      expect(result.identities[0].type).toBe('child');
      expect(result.identities[0].sessionId).toBe('child-id');
      expect(result.identities[0].projectPath).toBe('/child/path');
    });

    it('extracts a master identity', () => {
      const text = '<!-- session-identity:master session=master-id project=/master/path -->';
      const result = extractSessionIdentities(text);
      expect(result.identities[0].type).toBe('master');
      expect(result.identities[0].sessionId).toBe('master-id');
    });

    it('strips identity block from cleanText', () => {
      const text = 'Before\n<!-- session-identity:parent session=x project=/y -->\nAfter';
      const result = extractSessionIdentities(text);
      expect(result.cleanText).not.toContain('session-identity');
      expect(result.cleanText).toContain('Before');
      expect(result.cleanText).toContain('After');
    });

    it('filters out template/placeholder entries with braces', () => {
      const text = '<!-- session-identity:parent session={session_id} project={project} -->';
      const result = extractSessionIdentities(text);
      expect(result.identities).toHaveLength(0);
    });

    it('extracts multiple compact identities', () => {
      const text =
        '<!-- session-identity:parent session=p1 project=/p1 -->\n' +
        '<!-- session-identity:child session=c1 project=/c1 -->';
      const result = extractSessionIdentities(text);
      expect(result.identities).toHaveLength(2);
      expect(result.identities[0].type).toBe('parent');
      expect(result.identities[1].type).toBe('child');
    });
  });

  describe('legacy multi-line format', () => {
    it('extracts parent identity from legacy format', () => {
      const text =
        '<!-- session-identity:parent-start -->\n' +
        '`parent-session-id`: `sess-123`\n' +
        '`parent-project-path`: `/home/user/project`\n' +
        '<!-- session-identity:parent-end -->\n' +
        'Hello';
      const result = extractSessionIdentities(text);
      expect(result.identities).toHaveLength(1);
      expect(result.identities[0].type).toBe('parent');
      expect(result.identities[0].sessionId).toBe('sess-123');
      expect(result.identities[0].projectPath).toBe('/home/user/project');
    });

    it('extracts child identity from legacy format', () => {
      const text =
        '<!-- session-identity:child-start -->\n' +
        '`child-session-id`: `child-456`\n' +
        '`child-project-path`: `/child/project`\n' +
        '<!-- session-identity:child-end -->';
      const result = extractSessionIdentities(text);
      expect(result.identities[0].type).toBe('child');
      expect(result.identities[0].sessionId).toBe('child-456');
    });

    it('uses "unknown" when session id not found in legacy format', () => {
      const text =
        '<!-- session-identity:parent-start -->\n' +
        'No id here\n' +
        '<!-- session-identity:parent-end -->';
      const result = extractSessionIdentities(text);
      expect(result.identities[0].sessionId).toBe('unknown');
      expect(result.identities[0].projectPath).toBe('unknown');
    });

    it('strips legacy blocks from cleanText', () => {
      const text =
        'Before\n' +
        '<!-- session-identity:parent-start -->\n' +
        '`parent-session-id`: `id1`\n' +
        '<!-- session-identity:parent-end -->\n' +
        'After';
      const result = extractSessionIdentities(text);
      expect(result.cleanText).not.toContain('session-identity');
      expect(result.cleanText).toContain('Before');
      expect(result.cleanText).toContain('After');
    });
  });

  describe('no identities', () => {
    it('returns empty identities array for plain text', () => {
      const text = 'Just regular text, no identity blocks';
      const result = extractSessionIdentities(text);
      expect(result.identities).toHaveLength(0);
      expect(result.cleanText).toBe('Just regular text, no identity blocks');
    });

    it('returns empty identities for empty string', () => {
      const result = extractSessionIdentities('');
      expect(result.identities).toHaveLength(0);
      expect(result.cleanText).toBe('');
    });
  });

  describe('cleanText trimming', () => {
    it('trims the cleaned text', () => {
      const text = '<!-- session-identity:parent session=x project=/y -->\n\nActual content\n';
      const result = extractSessionIdentities(text);
      expect(result.cleanText).toBe('Actual content');
    });
  });
});
