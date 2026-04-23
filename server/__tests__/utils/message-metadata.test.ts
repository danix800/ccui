/**
 * Unit tests for message-metadata.ts
 * Pure string-processing function — no mocking required.
 */

import { stripMessageMetadata } from '@server/utils/message-metadata';

describe('stripMessageMetadata', () => {
  describe('sender-type prefix stripping', () => {
    it('strips <!-- sender-type:user --> prefix', () => {
      expect(stripMessageMetadata('<!-- sender-type:user -->Hello!')).toBe('Hello!');
    });

    it('strips <!-- sender-type:master --> prefix', () => {
      expect(stripMessageMetadata('<!-- sender-type:master -->Content')).toBe('Content');
    });

    it('strips <!-- sender-type:session --> prefix', () => {
      expect(stripMessageMetadata('<!-- sender-type:session -->Content')).toBe('Content');
    });

    it('does not strip sender-type comment mid-text', () => {
      const text = 'Before <!-- sender-type:user --> After';
      expect(stripMessageMetadata(text)).toBe('Before <!-- sender-type:user --> After');
    });
  });

  describe('legacy session-identity block stripping', () => {
    it('strips parent identity blocks', () => {
      const text =
        '<!-- session-identity:parent-start -->\nIdentity info\n<!-- session-identity:parent-end -->\nActual content';
      expect(stripMessageMetadata(text)).toBe('Actual content');
    });

    it('strips child identity blocks', () => {
      const text =
        '<!-- session-identity:child-start -->Identity<!-- session-identity:child-end -->Content';
      expect(stripMessageMetadata(text)).toBe('Content');
    });

    it('strips master identity blocks', () => {
      const text =
        '<!-- session-identity:master-start -->Data<!-- session-identity:master-end -->Rest';
      expect(stripMessageMetadata(text)).toBe('Rest');
    });
  });

  describe('AI Master prefix stripping', () => {
    it('strips [AI Master] prefix', () => {
      expect(stripMessageMetadata('[AI Master] Hello!')).toBe('Hello!');
    });

    it('does not strip [AI Master] in the middle of text', () => {
      const text = 'Some [AI Master] text';
      expect(stripMessageMetadata(text)).toBe('Some [AI Master] text');
    });
  });

  describe('system-reminder block stripping', () => {
    it('strips a single <system-reminder> block', () => {
      const text = 'Hello\n<system-reminder>Some metadata here</system-reminder>';
      expect(stripMessageMetadata(text)).toBe('Hello');
    });

    it('strips multiple <system-reminder> blocks', () => {
      const text =
        'Before\n<system-reminder>First</system-reminder>\nMiddle\n<system-reminder>Second</system-reminder>\nAfter';
      expect(stripMessageMetadata(text)).toBe('Before\nMiddle\nAfter');
    });

    it('strips multi-line <system-reminder> blocks', () => {
      const text = 'Content\n<system-reminder>\nLine 1\nLine 2\n</system-reminder>\nMore content';
      expect(stripMessageMetadata(text)).toBe('Content\nMore content');
    });
  });

  describe('edge cases', () => {
    it('returns empty string for empty input', () => {
      expect(stripMessageMetadata('')).toBe('');
    });

    it('passes through plain text unchanged', () => {
      expect(stripMessageMetadata('Hello, world!')).toBe('Hello, world!');
    });

    it('trims leading and trailing whitespace', () => {
      expect(stripMessageMetadata('  Some text  ')).toBe('Some text');
    });

    it('handles text with no metadata markers', () => {
      const text = 'Just a regular message with no special markers.';
      expect(stripMessageMetadata(text)).toBe(text);
    });

    it('handles combined metadata markers', () => {
      const text =
        '<!-- sender-type:session -->[AI Master] Content\n<system-reminder>metadata</system-reminder>';
      // sender-type stripped, then AI Master stripped, then system-reminder stripped
      expect(stripMessageMetadata(text)).toBe('Content');
    });
  });
});
