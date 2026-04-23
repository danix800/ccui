import { describe, it, expect } from 'vitest';

import { shouldGroupMessages } from '@/utils/messageGrouping';

import type { GroupingMessage } from '@/utils/messageGrouping';

describe('messageGrouping - shouldGroupMessages', () => {
  describe('null / undefined prevMessage', () => {
    it('returns false when prevMessage is null', () => {
      expect(shouldGroupMessages(null, { type: 'assistant' })).toBe(false);
    });

    it('returns false when prevMessage is undefined', () => {
      expect(shouldGroupMessages(undefined, { type: 'assistant' })).toBe(false);
    });
  });

  describe('groupable types', () => {
    it('returns true for consecutive assistant messages', () => {
      const prev: GroupingMessage = { type: 'assistant' };
      const curr: GroupingMessage = { type: 'assistant' };
      expect(shouldGroupMessages(prev, curr)).toBe(true);
    });

    it('returns true for consecutive user messages', () => {
      expect(shouldGroupMessages({ type: 'user' }, { type: 'user' })).toBe(true);
    });

    it('returns true for consecutive tool messages', () => {
      expect(shouldGroupMessages({ type: 'tool' }, { type: 'tool' })).toBe(true);
    });

    it('returns true for consecutive error messages', () => {
      expect(shouldGroupMessages({ type: 'error' }, { type: 'error' })).toBe(true);
    });
  });

  describe('type mismatches', () => {
    it('returns false when assistant follows user', () => {
      expect(shouldGroupMessages({ type: 'user' }, { type: 'assistant' })).toBe(false);
    });

    it('returns false when user follows assistant', () => {
      expect(shouldGroupMessages({ type: 'assistant' }, { type: 'user' })).toBe(false);
    });

    it('returns false when tool follows assistant', () => {
      expect(shouldGroupMessages({ type: 'assistant' }, { type: 'tool' })).toBe(false);
    });

    it('returns false when error follows user', () => {
      expect(shouldGroupMessages({ type: 'user' }, { type: 'error' })).toBe(false);
    });
  });

  describe('unknown / custom types', () => {
    it('returns false for two messages with the same unknown type', () => {
      // 'system' is not in the allowed groupable types
      expect(shouldGroupMessages({ type: 'system' }, { type: 'system' })).toBe(false);
    });

    it('returns false for custom string type even if they match', () => {
      expect(shouldGroupMessages({ type: 'custom' }, { type: 'custom' })).toBe(false);
    });

    it('returns false when prev is unknown type and curr is groupable type', () => {
      expect(shouldGroupMessages({ type: 'system' }, { type: 'assistant' })).toBe(false);
    });

    it('returns false when prev is groupable type and curr is unknown type', () => {
      expect(shouldGroupMessages({ type: 'assistant' }, { type: 'system' })).toBe(false);
    });
  });
});
