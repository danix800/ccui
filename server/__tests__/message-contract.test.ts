import {
  SessionMessagesResponseDtoSchema,
  SessionMessageDtoSchema,
  ToolResultContentPartSchema,
} from '@shared/models/index';

describe('Session Message DTO contract', () => {
  it('accepts plain string message content', () => {
    const parsed = SessionMessageDtoSchema.safeParse({
      id: 'msg-1',
      timestamp: new Date().toISOString(),
      message: {
        role: 'assistant',
        content: 'hello world',
      },
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts tool_result content with structured parts', () => {
    const parsed = SessionMessageDtoSchema.safeParse({
      id: 'msg-2',
      timestamp: new Date().toISOString(),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tool-1',
            is_error: false,
            content: [{ type: 'text', text: 'ripgrep output line 1' }],
          },
        ],
      },
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts mixed paginated response payload', () => {
    const parsed = SessionMessagesResponseDtoSchema.safeParse({
      messages: [
        {
          id: 'msg-3',
          timestamp: new Date().toISOString(),
          message: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'tool-2',
                name: 'Grep',
                input: { pattern: 'ChatMessage' },
              },
            ],
          },
        },
        {
          id: 'msg-4',
          type: 'tool_result',
          timestamp: new Date().toISOString(),
          message: {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'tool-2',
                content: [{ type: 'text', text: 'found 3 matches' }],
              },
            ],
          },
        },
      ],
      hasMore: true,
      total: 250,
      offset: 100,
      limit: 100,
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts provider-specific assistant content block types', () => {
    const parsed = SessionMessageDtoSchema.safeParse({
      id: 'msg-5',
      type: 'assistant',
      timestamp: new Date().toISOString(),
      message: {
        role: 'assistant',
        content: [
          {
            type: 'thinking',
            thinking: 'internal summary',
            signature: 'sig_abc123',
          },
          {
            type: 'text',
            text: 'visible response',
          },
        ],
      },
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects tool_result part without type discriminator', () => {
    const parsed = ToolResultContentPartSchema.safeParse({
      text: 'missing type',
    });

    expect(parsed.success).toBe(false);
  });
});
