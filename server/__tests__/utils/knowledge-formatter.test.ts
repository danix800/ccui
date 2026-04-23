/**
 * Unit tests for knowledge-formatter — pure formatting functions.
 * KnowledgeEntry is imported as a type only; no DB mock needed.
 */

import {
  formatKnowledgeForContext,
  formatKnowledgeCatalog,
} from '@server/utils/knowledge-formatter';

import type { KnowledgeEntry } from '@server/database/knowledge';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntry(overrides: Partial<KnowledgeEntry> = {}): KnowledgeEntry {
  return {
    id: 'abcdef1234567890',
    content: 'Test content',
    title: 'Test title',
    scope: 'global',
    projectId: null,
    branch: null,
    category: 'fact',
    tags: [],
    confidence: 0.8,
    sourceType: 'session',
    sourceId: null,
    sourceTool: null,
    evidence: [],
    createdAt: '2024-01-15T10:00:00Z',
    updatedAt: '2024-01-15T10:00:00Z',
    lastUsedAt: null,
    useCount: 0,
    supersedes: [],
    status: 'active',
    injectionCount: 0,
    dropCount: 0,
    lastInjectedAt: null,
    feedbackPositive: 0,
    feedbackNegative: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// formatKnowledgeForContext
// ---------------------------------------------------------------------------

describe('formatKnowledgeForContext', () => {
  it('returns empty string when no entries and no totalAvailable', () => {
    const result = formatKnowledgeForContext([]);
    expect(result).toBe('');
  });

  it('returns non-empty string when totalAvailable is set even with empty entries', () => {
    const result = formatKnowledgeForContext([], 'claude', 4000, 5);
    expect(result).not.toBe('');
    expect(result).toContain('shared-knowledge');
  });

  it('wraps output in <shared-knowledge> tags', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('<shared-knowledge');
    expect(result).toContain('</shared-knowledge>');
  });

  it('sets priority=supplementary for claude agentType', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'claude');
    expect(result).toContain('priority="supplementary"');
  });

  it('sets priority=primary for codex agentType', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'codex');
    expect(result).toContain('priority="primary"');
  });

  it('sets priority=primary for opencode agentType', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'opencode');
    expect(result).toContain('priority="primary"');
  });

  it('sets priority=primary for cursor agentType', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'cursor');
    expect(result).toContain('priority="primary"');
  });

  it('groups project entries under ## Project knowledge', () => {
    const entry = makeEntry({ scope: 'project:myproject' });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('## Project knowledge');
  });

  it('groups branch entries under ## Branch knowledge', () => {
    const entry = makeEntry({ scope: 'branch:main' });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('## Branch knowledge');
  });

  it('groups global entries under ## Global knowledge', () => {
    const entry = makeEntry({ scope: 'global' });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('## Global knowledge');
  });

  it('includes entry content in output', () => {
    const entry = makeEntry({ content: 'My unique knowledge content' });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('My unique knowledge content');
  });

  it('includes confidence in output', () => {
    const entry = makeEntry({ confidence: 0.9 });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('confidence:0.9');
  });

  it('includes date from updatedAt', () => {
    const entry = makeEntry({ updatedAt: '2024-03-20T08:00:00Z' });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('2024-03-20');
  });

  it('includes evidence when present', () => {
    const entry = makeEntry({ evidence: ['server/utils/foo.ts:42'] });
    const result = formatKnowledgeForContext([entry]);
    expect(result).toContain('evidence:');
    expect(result).toContain('server/utils/foo.ts:42');
  });

  it('truncates body when it exceeds maxChars', () => {
    const longContent = 'x'.repeat(2000);
    const entry = makeEntry({ content: longContent });
    const result = formatKnowledgeForContext([entry], 'claude', 100);
    expect(result).toContain('(truncated)');
  });

  it('does not truncate when body is within maxChars', () => {
    const entry = makeEntry({ content: 'Short content' });
    const result = formatKnowledgeForContext([entry], 'claude', 4000);
    expect(result).not.toContain('(truncated)');
  });

  it('includes availableHint when totalAvailable > injectedCount', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'claude', 4000, 10);
    expect(result).toContain('1 entries shown / 10 total available');
  });

  it('does NOT include availableHint when totalAvailable === injectedCount', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'claude', 4000, 1);
    expect(result).not.toContain('entries shown /');
  });

  it('includes save_knowledge hint for claude', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'claude');
    expect(result).toContain('save_knowledge');
  });

  it('includes query_knowledge in behavior hints for non-claude agents', () => {
    const entry = makeEntry();
    const result = formatKnowledgeForContext([entry], 'codex');
    expect(result).toContain('query_knowledge');
  });

  it('handles multiple entries from different scopes', () => {
    const entries = [
      makeEntry({ scope: 'project:foo', content: 'project content' }),
      makeEntry({ scope: 'global', content: 'global content' }),
    ];
    const result = formatKnowledgeForContext(entries);
    expect(result).toContain('## Project knowledge');
    expect(result).toContain('## Global knowledge');
    expect(result).toContain('project content');
    expect(result).toContain('global content');
  });
});

// ---------------------------------------------------------------------------
// formatKnowledgeCatalog
// ---------------------------------------------------------------------------

describe('formatKnowledgeCatalog', () => {
  it('returns empty string when no entries and no totalAvailable', () => {
    const result = formatKnowledgeCatalog([]);
    expect(result).toBe('');
  });

  it('returns non-empty string when totalAvailable is provided with empty entries', () => {
    const result = formatKnowledgeCatalog([], 'claude', 5);
    expect(result).not.toBe('');
    expect(result).toContain('knowledge matched');
  });

  it('wraps output in <knowledge> tags', () => {
    const entry = makeEntry();
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('<knowledge');
    expect(result).toContain('</knowledge>');
  });

  it('shows matched/total count in matched attribute', () => {
    const entries = [makeEntry(), makeEntry()];
    const result = formatKnowledgeCatalog(entries, 'claude', 5);
    expect(result).toContain('matched="2/5"');
  });

  it('shows matched/matched when totalAvailable not provided', () => {
    const entry = makeEntry();
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('matched="1/1"');
  });

  it('includes short ID (8 chars) in each catalog line', () => {
    const entry = makeEntry({ id: 'abcdef1234567890' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('[abcdef12]');
  });

  it('includes category in each catalog line', () => {
    const entry = makeEntry({ category: 'decision' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('[decision]');
  });

  it('uses title when available', () => {
    const entry = makeEntry({ title: 'My special title' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('My special title');
  });

  it('falls back to content[:80] when no title', () => {
    const entry = makeEntry({ title: '', content: 'Content used as title' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('Content used as title');
  });

  it('includes tags when entry has tags', () => {
    const entry = makeEntry({ tags: ['auth', 'security'] });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('tags: auth, security');
  });

  it('groups project entries under ## Project knowledge', () => {
    const entry = makeEntry({ scope: 'project:myproject' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('## Project knowledge');
  });

  it('groups branch entries under ## Branch knowledge', () => {
    const entry = makeEntry({ scope: 'branch:feature/foo' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('## Branch knowledge');
  });

  it('groups session entries under ## Session knowledge', () => {
    const entry = makeEntry({ scope: 'session:sess-123' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('## Session knowledge');
  });

  it('groups global entries under ## Global knowledge', () => {
    const entry = makeEntry({ scope: 'global' });
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('## Global knowledge');
  });

  it('includes catalog hint line', () => {
    const entry = makeEntry();
    const result = formatKnowledgeCatalog([entry]);
    expect(result).toContain('get_knowledge');
  });

  it('handles entries from multiple scopes', () => {
    const entries = [
      makeEntry({ scope: 'project:foo', id: 'aaaaaaaaaaaaaaaa' }),
      makeEntry({ scope: 'global', id: 'bbbbbbbbbbbbbbbb' }),
    ];
    const result = formatKnowledgeCatalog(entries);
    expect(result).toContain('## Project knowledge');
    expect(result).toContain('## Global knowledge');
  });
});
