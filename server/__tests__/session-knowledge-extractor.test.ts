/**
 * Session Knowledge Extractor — Unit Tests
 *
 * Tests for:
 * - stripSessionKnowledgeBlocks (pure function, no mocking needed)
 * - extractAndSaveSessionKnowledge (mocked knowledgeRepo + resolveProjectId)
 *
 * Covers: Format B parsing, tail-only extraction, empty blocks, edge cases
 */

import { jest, beforeEach, describe, test, expect } from '@jest/globals';

// ── Mock knowledgeRepo ──────────────────────────────────────────────────────
let mockSaveCount = 0;
const mockSave = jest.fn().mockImplementation(() => {
  const id = `mock-entry-${++mockSaveCount}`;
  return { entry: { id }, isNew: true };
});

jest.unstable_mockModule('@server/repositories/knowledge', () => ({
  default: {
    save: mockSave,
  },
}));

// ── Mock resolveProjectId ──────────────────────────────────────────────────
jest.unstable_mockModule('@server/utils/project-identity', () => ({
  resolveProjectId: jest.fn().mockReturnValue('github.com/test/repo'),
}));

// ── Mock logger (suppress output) ──────────────────────────────────────────
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

// ── Import after mocking ───────────────────────────────────────────────────
const { stripSessionKnowledgeBlocks, extractAndSaveSessionKnowledge } =
  await import('@server/claude-sdk/session-knowledge-extractor');

// ============================================================================
// stripSessionKnowledgeBlocks — pure stripping
// ============================================================================

describe('stripSessionKnowledgeBlocks', () => {
  test('strips a tail block with entries', () => {
    const text = `Here is my response.

<session_knowledge>
fact|test title|tag1,tag2|some content here
</session_knowledge>`;

    expect(stripSessionKnowledgeBlocks(text)).toBe('Here is my response.');
  });

  test('strips empty block (newlines inside)', () => {
    const text = `Response text.
<session_knowledge>
</session_knowledge>`;

    expect(stripSessionKnowledgeBlocks(text)).toBe('Response text.');
  });

  test('strips empty block (whitespace-only inside)', () => {
    const text = `Response text.
<session_knowledge>   </session_knowledge>`;

    expect(stripSessionKnowledgeBlocks(text)).toBe('Response text.');
  });

  test('strips empty block with trailing whitespace', () => {
    const text = `Response text.
<session_knowledge>
</session_knowledge>   `;

    expect(stripSessionKnowledgeBlocks(text)).toBe('Response text.');
  });

  test('does NOT strip mid-text session_knowledge block', () => {
    const text = `Here I discuss the <session_knowledge> feature.

It implements extraction automatically.`;

    // No tail block — text should be unchanged (modulo trimEnd)
    expect(stripSessionKnowledgeBlocks(text)).toBe(text.trimEnd());
  });

  test('only strips the tail block, preserves mid-text mentions', () => {
    const text = `The agent uses <session_knowledge> blocks for context.

This is how it works.

<session_knowledge>
fact|title|tags|content
</session_knowledge>`;

    const result = stripSessionKnowledgeBlocks(text);
    expect(result).toContain('<session_knowledge> blocks for context');
    expect(result).not.toContain('fact|title|tags|content');
  });

  test('strips block that is the entire message (no preceding text)', () => {
    const text = `<session_knowledge>
fact|title|tags|content
</session_knowledge>`;

    expect(stripSessionKnowledgeBlocks(text)).toBe('');
  });

  test('handles text with no session_knowledge at all', () => {
    const text = 'Simple response with no knowledge block.';
    expect(stripSessionKnowledgeBlocks(text)).toBe(text);
  });

  test('strips block with multiple entries', () => {
    const text = `Response.

<session_knowledge>
fact|title1|tag1|content1
decision|title2|tag2|content2
gotcha|title3||content3 with | pipes
</session_knowledge>`;

    expect(stripSessionKnowledgeBlocks(text)).toBe('Response.');
  });
});

// ============================================================================
// extractAndSaveSessionKnowledge — extraction + save
// ============================================================================

describe('extractAndSaveSessionKnowledge', () => {
  beforeEach(() => {
    mockSave.mockClear();
    mockSaveCount = 0;
  });

  test('extracts and saves a single valid entry', () => {
    const text = `My response.

<session_knowledge>
fact|DB port is 5432|postgres,config|PostgreSQL default port is 5432 for this project
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test-123', '/project/path');

    expect(result.strippedText).toBe('My response.');
    expect(result.savedCount).toBe(1);
    expect(result.savedEntryIds).toHaveLength(1);
    expect(mockSave).toHaveBeenCalledWith(
      'PostgreSQL default port is 5432 for this project',
      'fact',
      expect.objectContaining({
        title: 'DB port is 5432',
        scope: 'session:app-test-123',
        tags: ['postgres', 'config'],
        confidence: 0.7,
        sourceType: 'session',
        sourceId: 'app-test-123',
      })
    );
  });

  test('extracts multiple entries', () => {
    const text = `Response.

<session_knowledge>
fact|fact title|tag1|fact content
decision|decision title|tag2|decision content
pattern|pattern title||pattern content
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test-456', '/project/path');

    expect(result.savedCount).toBe(3);
    expect(result.savedEntryIds).toHaveLength(3);
    expect(mockSave).toHaveBeenCalledTimes(3);
  });

  test('content with pipe characters is preserved', () => {
    const text = `Response.

<session_knowledge>
fact|format info|format|Pipe-delimited: category|title|tags|content
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test-789');

    expect(result.savedCount).toBe(1);
    // Content should be: "Pipe-delimited: category|title|tags|content"
    expect(mockSave).toHaveBeenCalledWith(
      'Pipe-delimited: category|title|tags|content',
      'fact',
      expect.objectContaining({ title: 'format info' })
    );
  });

  test('skips lines with invalid category', () => {
    const text = `Response.

<session_knowledge>
invalid_cat|title|tags|content
fact|valid title|tags|valid content
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith(
      'valid content',
      'fact',
      expect.objectContaining({ title: 'valid title' })
    );
  });

  test('skips lines with fewer than 4 fields', () => {
    const text = `Response.

<session_knowledge>
fact|title|tags
fact|valid|tags|has content
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  test('skips lines with empty content', () => {
    const text = `Response.

<session_knowledge>
fact|title|tags|
fact|valid|tags|has content
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
  });

  test('returns empty results for empty block', () => {
    const text = `Response.
<session_knowledge>
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.strippedText).toBe('Response.');
    expect(result.savedCount).toBe(0);
    expect(result.savedEntryIds).toEqual([]);
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('returns empty results for whitespace-only block', () => {
    const text = `Response.
<session_knowledge>   </session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.strippedText).toBe('Response.');
    expect(result.savedCount).toBe(0);
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('ignores mid-text block, only extracts tail block', () => {
    const text = `Here is a discussion about <session_knowledge> blocks.

They are used for context preservation.

<session_knowledge>
fact|real entry|real-tag|this should be extracted
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
    expect(result.strippedText).toContain('<session_knowledge> blocks');
    expect(result.strippedText).not.toContain('real entry');
  });

  test('extracts when session_knowledge block is the entire message (no preceding text)', () => {
    const text = `<session_knowledge>
decision|code review findings|code-review,cleanup|Branch has unrelated changes that should be reverted
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test-solo');

    expect(result.savedCount).toBe(1);
    expect(result.strippedText).toBe('');
    expect(mockSave).toHaveBeenCalledWith(
      'Branch has unrelated changes that should be reverted',
      'decision',
      expect.objectContaining({
        title: 'code review findings',
        tags: ['code-review', 'cleanup'],
        scope: 'session:app-test-solo',
      })
    );
  });

  test('handles no session_knowledge block at all', () => {
    const text = 'Just a plain response with no knowledge block.';

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.strippedText).toBe(text);
    expect(result.savedCount).toBe(0);
    expect(result.savedEntryIds).toEqual([]);
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('handles empty tags field', () => {
    const text = `Response.

<session_knowledge>
fact|title||content with empty tags
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
    expect(mockSave).toHaveBeenCalledWith(
      'content with empty tags',
      'fact',
      expect.objectContaining({ tags: [] })
    );
  });

  test('handles Unicode/CJK content', () => {
    const text = `回复内容。

<session_knowledge>
fact|数据库端口|配置,数据库|PostgreSQL 默认端口是 5432，当前项目使用此端口
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1);
    expect(mockSave).toHaveBeenCalledWith(
      'PostgreSQL 默认端口是 5432，当前项目使用此端口',
      'fact',
      expect.objectContaining({
        title: '数据库端口',
        tags: ['配置', '数据库'],
      })
    );
  });

  test('all valid categories are accepted', () => {
    const categories = ['fact', 'decision', 'gotcha', 'pattern', 'preference'];
    const entries = categories.map((c) => `${c}|title-${c}|tag|content for ${c}`).join('\n');
    const text = `Response.

<session_knowledge>
${entries}
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(5);
    expect(mockSave).toHaveBeenCalledTimes(5);
  });

  test('category is case-insensitive', () => {
    const text = `Response.

<session_knowledge>
FACT|Title|tag|Content
Decision|Title2|tag|Content2
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(2);
    expect(mockSave).toHaveBeenNthCalledWith(1, 'Content', 'fact', expect.any(Object));
    expect(mockSave).toHaveBeenNthCalledWith(2, 'Content2', 'decision', expect.any(Object));
  });

  test('save failure does not crash, logged as warning', () => {
    mockSave.mockImplementationOnce(() => {
      throw new Error('DB write failed');
    });

    const text = `Response.

<session_knowledge>
fact|fail entry|tag|content that fails
fact|ok entry|tag|content that succeeds
</session_knowledge>`;

    const result = extractAndSaveSessionKnowledge(text, 'app-test');

    expect(result.savedCount).toBe(1); // only the second succeeds
    expect(result.savedEntryIds).toHaveLength(1);
    expect(result.strippedText).toBe('Response.');
  });
});
