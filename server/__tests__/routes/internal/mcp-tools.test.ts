/**
 * Unit tests for MCP tools route: pure functions (computeStats, percentile)
 * and JSONL extraction (extractMcpToolCalls).
 * Uses real temp files for disk-read tests (no fs mocking needed).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest, describe, it, expect, beforeAll, afterAll } from '@jest/globals';

// ── Mocks ────────────────────────────────────────────────────────────────────

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// ── Dynamic import after mocking ─────────────────────────────────────────────

const { computeStats, percentile, extractMcpToolCalls } =
  await import('@server/routes/internal/mcp-tools');

interface ToolCallRecord {
  toolName: string;
  resultBytes: number;
  timestamp: string;
}

// ── percentile tests ──────────────────────────────────────────────────────

describe('percentile', () => {
  it('returns 0 for empty array', () => {
    expect(percentile([], 50)).toBe(0);
  });

  it('returns the single value for a one-element array', () => {
    expect(percentile([100], 50)).toBe(100);
    expect(percentile([100], 90)).toBe(100);
  });

  it('computes P50 (median) of sorted array', () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
  });

  it('computes P90 of sorted array', () => {
    // 10 elements: P90 → index ceil(0.9*10)-1 = 8 → 9th element (0-based)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });

  it('computes P50 for two elements', () => {
    expect(percentile([10, 20], 50)).toBe(10);
  });
});

// ── computeStats tests ────────────────────────────────────────────────────

describe('computeStats', () => {
  it('returns empty array for no records', () => {
    expect(computeStats([])).toEqual([]);
  });

  it('computes stats for a single tool with one call', () => {
    const records: ToolCallRecord[] = [
      { toolName: 'mcp__server__tool', resultBytes: 1024, timestamp: '2024-01-01T00:00:00Z' },
    ];
    const stats = computeStats(records);
    expect(stats).toHaveLength(1);
    expect(stats[0]).toEqual({
      toolName: 'mcp__server__tool',
      callCount: 1,
      avgBytes: 1024,
      medianBytes: 1024,
      p90Bytes: 1024,
      maxBytes: 1024,
      totalBytes: 1024,
    });
  });

  it('computes stats for a single tool with multiple calls', () => {
    const records: ToolCallRecord[] = [
      { toolName: 'mcp__s__t', resultBytes: 100, timestamp: '2024-01-01T00:00:00Z' },
      { toolName: 'mcp__s__t', resultBytes: 200, timestamp: '2024-01-01T01:00:00Z' },
      { toolName: 'mcp__s__t', resultBytes: 300, timestamp: '2024-01-01T02:00:00Z' },
    ];
    const stats = computeStats(records);
    expect(stats).toHaveLength(1);
    expect(stats[0].callCount).toBe(3);
    expect(stats[0].avgBytes).toBe(200);
    expect(stats[0].totalBytes).toBe(600);
    expect(stats[0].maxBytes).toBe(300);
  });

  it('groups by tool name and sorts by totalBytes desc', () => {
    const records: ToolCallRecord[] = [
      { toolName: 'mcp__s__small', resultBytes: 10, timestamp: '2024-01-01T00:00:00Z' },
      { toolName: 'mcp__s__big', resultBytes: 1000, timestamp: '2024-01-01T00:00:00Z' },
      { toolName: 'mcp__s__big', resultBytes: 2000, timestamp: '2024-01-01T01:00:00Z' },
    ];
    const stats = computeStats(records);
    expect(stats).toHaveLength(2);
    // Big should be first (totalBytes 3000 > 10)
    expect(stats[0].toolName).toBe('mcp__s__big');
    expect(stats[0].totalBytes).toBe(3000);
    expect(stats[1].toolName).toBe('mcp__s__small');
    expect(stats[1].totalBytes).toBe(10);
  });
});

// ── extractMcpToolCalls tests ─────────────────────────────────────────────

describe('extractMcpToolCalls', () => {
  let tmpDir: string;
  let jsonlPath: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-tools-test-'));
    jsonlPath = path.join(tmpDir, 'test-session.jsonl');
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeJsonl(entries: unknown[]) {
    const content = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
    fs.writeFileSync(jsonlPath, content);
  }

  it('extracts MCP tool calls with matching results', async () => {
    writeJsonl([
      {
        type: 'assistant',
        timestamp: '2024-01-15T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_1', name: 'mcp__server__get_data', input: {} }],
        },
      },
      {
        type: 'user',
        timestamp: '2024-01-15T10:00:01Z',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tu_1',
              content: [{ type: 'text', text: 'Hello world result' }],
            },
          ],
        },
      },
    ]);

    const records = await extractMcpToolCalls(jsonlPath);
    expect(records).toHaveLength(1);
    expect(records[0].toolName).toBe('mcp__server__get_data');
    expect(records[0].resultBytes).toBeGreaterThan(0);
  });

  it('ignores non-MCP tool calls', async () => {
    writeJsonl([
      {
        type: 'assistant',
        timestamp: '2024-01-15T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_2', name: 'Read', input: {} }],
        },
      },
      {
        type: 'user',
        timestamp: '2024-01-15T10:00:01Z',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'tu_2', content: 'file contents' }],
        },
      },
    ]);

    const records = await extractMcpToolCalls(jsonlPath);
    expect(records).toHaveLength(0);
  });

  it('filters by date range', async () => {
    writeJsonl([
      {
        type: 'assistant',
        timestamp: '2024-01-10T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_old', name: 'mcp__s__t', input: {} }],
        },
      },
      {
        type: 'user',
        timestamp: '2024-01-10T10:00:01Z',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'tu_old', content: 'old' }],
        },
      },
      {
        type: 'assistant',
        timestamp: '2024-01-20T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_new', name: 'mcp__s__t', input: {} }],
        },
      },
      {
        type: 'user',
        timestamp: '2024-01-20T10:00:01Z',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'tu_new', content: 'new' }],
        },
      },
    ]);

    const records = await extractMcpToolCalls(jsonlPath, '2024-01-15', '2024-01-25');
    expect(records).toHaveLength(1);
    expect(records[0].timestamp).toBe('2024-01-20T10:00:00Z');
  });

  it('records unmatched tool_use with 0 bytes', async () => {
    writeJsonl([
      {
        type: 'assistant',
        timestamp: '2024-01-15T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_pending', name: 'mcp__s__pending', input: {} }],
        },
      },
    ]);

    const records = await extractMcpToolCalls(jsonlPath);
    expect(records).toHaveLength(1);
    expect(records[0].resultBytes).toBe(0);
  });

  it('handles malformed JSONL lines gracefully', async () => {
    const content =
      'not valid json\n' +
      JSON.stringify({
        type: 'assistant',
        timestamp: '2024-01-15T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_ok', name: 'mcp__s__ok', input: {} }],
        },
      }) +
      '\n';
    fs.writeFileSync(jsonlPath, content);

    const records = await extractMcpToolCalls(jsonlPath);
    expect(records).toHaveLength(1);
    expect(records[0].toolName).toBe('mcp__s__ok');
  });

  it('handles entries without message.content array', async () => {
    writeJsonl([
      {
        type: 'system',
        timestamp: '2024-01-15T10:00:00Z',
        message: { role: 'system', content: 'system prompt text' },
      },
      {
        type: 'assistant',
        timestamp: '2024-01-15T10:00:00Z',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu_x', name: 'mcp__s__x', input: {} }],
        },
      },
    ]);

    const records = await extractMcpToolCalls(jsonlPath);
    expect(records).toHaveLength(1);
  });
});
