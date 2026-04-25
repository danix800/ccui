/**
 * Performance regression test: message conversion throughput.
 *
 * Verifies that convertSessionMessages can handle 200 messages
 * within acceptable time bounds.
 */

import { describe, expect, it, vi } from 'vitest';

import { convertSessionMessages, type RawMessage } from '@/utils/messageConverter';

vi.mock('@/utils/htmlUtils', () => ({
  decodeHtmlEntities: (str: string) => str,
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateMessages(count: number): RawMessage[] {
  const messages: RawMessage[] = [];

  for (let i = 0; i < count; i++) {
    const isUser = i % 2 === 0;
    messages.push({
      id: `uuid-${i}`,
      parentUuid: i > 0 ? `uuid-${i - 1}` : undefined,
      timestamp: new Date(Date.now() - (count - i) * 1000).toISOString(),
      message: {
        role: isUser ? ('user' as const) : ('assistant' as const),
        content: isUser
          ? `User message ${i}: ${'x'.repeat(100)}`
          : [
              {
                type: 'text' as const,
                text: `Assistant response ${i}: ${'y'.repeat(500)}`,
              },
            ],
      },
    });
  }

  return messages;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Message conversion performance', () => {
  it('converts 200 messages within 100ms', () => {
    const messages = generateMessages(200);

    const start = performance.now();
    const result = convertSessionMessages(messages);
    const elapsed = performance.now() - start;

    expect(result.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(100);
  });

  it('converts 1000 messages within 500ms', () => {
    const messages = generateMessages(1000);

    const start = performance.now();
    const result = convertSessionMessages(messages);
    const elapsed = performance.now() - start;

    expect(result.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(500);
  });
});
