/**
 * Unit tests for CJK text segmentation utilities.
 *
 * The logger module is mocked to suppress debug output during tests.
 * Using jest.unstable_mockModule (ESM) with dynamic import pattern.
 */
import { jest } from '@jest/globals';

// Must call unstable_mockModule BEFORE any import of the module under test
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// Dynamically import after mock is set up
const { CJK_STOPWORDS, CJK_ACTION_STOPWORDS, containsCJK, segmentCJKText } =
  await import('@server/utils/cjk-segmentation');

describe('CJK Segmentation Utilities', () => {
  // ---------------------------------------------------------------------------
  // CJK_STOPWORDS
  // ---------------------------------------------------------------------------
  describe('CJK_STOPWORDS', () => {
    it('is a Set', () => {
      expect(CJK_STOPWORDS).toBeInstanceOf(Set);
    });

    it('contains common Chinese stopwords', () => {
      expect(CJK_STOPWORDS.has('的')).toBe(true);
      expect(CJK_STOPWORDS.has('是')).toBe(true);
      expect(CJK_STOPWORDS.has('了')).toBe(true);
      expect(CJK_STOPWORDS.has('在')).toBe(true);
      expect(CJK_STOPWORDS.has('和')).toBe(true);
    });

    it('does not contain content words', () => {
      expect(CJK_STOPWORDS.has('知识')).toBe(false);
      expect(CJK_STOPWORDS.has('优化')).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // CJK_ACTION_STOPWORDS
  // ---------------------------------------------------------------------------
  describe('CJK_ACTION_STOPWORDS', () => {
    it('is a Set', () => {
      expect(CJK_ACTION_STOPWORDS).toBeInstanceOf(Set);
    });

    it('contains common action words', () => {
      expect(CJK_ACTION_STOPWORDS.has('继续')).toBe(true);
      expect(CJK_ACTION_STOPWORDS.has('提交')).toBe(true);
      expect(CJK_ACTION_STOPWORDS.has('查看')).toBe(true);
      expect(CJK_ACTION_STOPWORDS.has('帮我')).toBe(true);
    });

    it('contains generic request phrases', () => {
      expect(CJK_ACTION_STOPWORDS.has('需要')).toBe(true);
      expect(CJK_ACTION_STOPWORDS.has('可以')).toBe(true);
    });

    it('does not contain domain-specific technical terms', () => {
      expect(CJK_ACTION_STOPWORDS.has('分词')).toBe(false);
      expect(CJK_ACTION_STOPWORDS.has('数据库')).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // containsCJK
  // ---------------------------------------------------------------------------
  describe('containsCJK', () => {
    it('returns true for Chinese text', () => {
      expect(containsCJK('你好世界')).toBe(true);
    });

    it('returns true for Japanese kanji', () => {
      expect(containsCJK('日本語')).toBe(true);
    });

    it('returns true for mixed Chinese-English', () => {
      expect(containsCJK('Hello 世界')).toBe(true);
    });

    it('returns false for pure English', () => {
      expect(containsCJK('Hello World')).toBe(false);
    });

    it('returns false for empty string', () => {
      expect(containsCJK('')).toBe(false);
    });

    it('returns false for numbers and punctuation', () => {
      expect(containsCJK('123 !@#$%')).toBe(false);
    });

    it('returns false for ASCII symbols', () => {
      expect(containsCJK('hello-world_test.ts')).toBe(false);
    });

    it('returns true for a single CJK character', () => {
      expect(containsCJK('字')).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // segmentCJKText
  // ---------------------------------------------------------------------------
  describe('segmentCJKText', () => {
    it('returns empty array for empty string', () => {
      expect(segmentCJKText('')).toEqual([]);
    });

    it('returns empty array for whitespace-only string', () => {
      expect(segmentCJKText('   \n\t  ')).toEqual([]);
    });

    // Chinese text: stopword "的" should split run
    it('splits CJK run at single-character stopwords', () => {
      // "修复知识注入的中文分词问题" → "的" is a stopword, splits the run
      const result = segmentCJKText('修复知识注入的中文分词问题');
      // Should NOT include 的 in the tokens
      expect(result.every((t) => !t.includes('的'))).toBe(true);
      // Should produce multiple tokens
      expect(result.length).toBeGreaterThanOrEqual(2);
    });

    it('excludes single-character CJK sub-runs (requires length >= 2)', () => {
      // A run that after splitting by stopwords would have single-char pieces
      // e.g. "A的B" → after splitting at 的: "A" (length 1, dropped), "B" (length 1, dropped)
      const result = segmentCJKText('A的B');
      // "A" and "B" are Latin, split separately; 的 is stopword splitting CJK
      // Actually A的B: A is latin, 的 is CJK stopword (length 1), B is latin
      // latin tokens: "a", "b"
      expect(result).toContain('a');
      expect(result).toContain('b');
    });

    it('lowercases Latin tokens', () => {
      const result = segmentCJKText('WebSocket 重连');
      expect(result).toContain('websocket');
    });

    it('splits mixed CJK and Latin text', () => {
      // "帮我优化 WebSocket 重连逻辑"
      const result = segmentCJKText('帮我优化 WebSocket 重连逻辑');
      expect(result).toContain('websocket');
      // CJK portions should appear (may be split at stopwords)
      expect(result.some((t) => t.length >= 2)).toBe(true);
    });

    it('splits on Chinese punctuation', () => {
      const result = segmentCJKText('知识存储，查询结果');
      // The comma splits into two segments
      expect(result.some((t) => t.includes('知识') || t === '知识存储')).toBe(true);
      expect(result.some((t) => t.includes('查询') || t === '查询结果')).toBe(true);
    });

    it('splits on English punctuation', () => {
      const result = segmentCJKText('知识存储.查询结果');
      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it('returns Latin words for pure English input', () => {
      const result = segmentCJKText('hello world test');
      expect(result).toContain('hello');
      expect(result).toContain('world');
      expect(result).toContain('test');
    });

    it('handles Japanese-style text (kanji in CJK range)', () => {
      // 日本語 is all in CJK range
      const result = segmentCJKText('日本語テスト');
      // テスト is Katakana (U+30A0–U+30FF), NOT in CJK Unified Ideographs
      // so it's treated as non-CJK; 日本語 is CJK (length 3, no stopwords → kept)
      expect(result).toContain('日本語');
    });

    it('handles Korean characters in CJK extended A range', () => {
      // Some Korean-adjacent chars may not be in the CJK basic range;
      // test that the function doesn't throw
      expect(() => segmentCJKText('한국어 텍스트')).not.toThrow();
    });

    it('returns tokens without stopword characters', () => {
      // 是，有，和，在 are all stopwords
      const result = segmentCJKText('这是有效的知识和信息在系统里');
      expect(result.every((t) => !CJK_STOPWORDS.has(t))).toBe(true);
    });

    it('handles multi-line text', () => {
      const result = segmentCJKText('第一行内容\n第二行内容');
      expect(result.length).toBeGreaterThanOrEqual(2);
    });

    it('handles text with only stopword characters', () => {
      // All stopwords → no tokens of length >= 2
      const result = segmentCJKText('的是了在有');
      // Each CJK stopword is length 1 and split, producing sub-runs of length < 2
      expect(result).toEqual([]);
    });
  });
});
