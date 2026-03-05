import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { Response } from 'express';

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Types for message data
interface MessageData {
  type?: string;
  sessionId?: string;
  data?: unknown;
  message?:
    | string
    | {
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };
  error?: string;
  projectPath?: string;
}

// Types for token summary
interface TokenSummary {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens: number;
}

/**
 * SSE Stream Writer - Adapts SDK/CLI output to Server-Sent Events
 */
export class SSEStreamWriter {
  private res: Response;
  private sessionId: string | null;
  public readonly isSSEStreamWriter: boolean;

  constructor(res: Response) {
    this.res = res;
    this.sessionId = null;
    this.isSSEStreamWriter = true; // Marker for transport detection
  }

  send(data: unknown): void {
    if (this.res.writableEnded) {
      return;
    }

    // Format as SSE - providers send raw objects, we stringify
    this.res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  end(): void {
    if (!this.res.writableEnded) {
      this.res.write('data: {"type":"done"}\n\n');
      this.res.end();
    }
  }

  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }
}

/**
 * Non-streaming response collector
 */
export class ResponseCollector {
  private messages: (string | MessageData)[];
  private sessionId: string | null;

  constructor() {
    this.messages = [];
    this.sessionId = null;
  }

  send(data: unknown): void {
    const message: string | MessageData =
      typeof data === 'string' ? data : isRecord(data) ? (data as MessageData) : String(data);

    // Store ALL messages for now - we'll filter when returning
    this.messages.push(message);

    // Extract sessionId if present
    if (typeof message === 'string') {
      try {
        const parsed = JSON.parse(message) as MessageData;
        if (parsed.sessionId) {
          this.sessionId = parsed.sessionId;
        }
      } catch (_e) {
        // Not JSON, ignore
      }
    } else if (message && message.sessionId) {
      this.sessionId = message.sessionId;
    }
  }

  end(): void {
    // Do nothing - we'll collect all messages
  }

  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  getMessages(): (string | MessageData)[] {
    return this.messages;
  }

  /**
   * Get filtered assistant messages only
   */
  getAssistantMessages(): unknown[] {
    const assistantMessages: unknown[] = [];

    for (const msg of this.messages) {
      // Skip initial status message
      if (msg && typeof msg === 'object' && msg.type === 'status') {
        continue;
      }

      // Handle JSON strings
      if (typeof msg === 'string') {
        try {
          const parsed = JSON.parse(msg) as MessageData;
          // Only include claude-response messages with assistant type
          if (
            parsed.type === 'claude-response' &&
            isRecord(parsed.data) &&
            parsed.data.type === 'assistant'
          ) {
            assistantMessages.push(parsed.data);
          }
        } catch (_e) {
          // Not JSON, skip
        }
      }
    }

    return assistantMessages;
  }

  /**
   * Calculate total tokens from all messages
   */
  getTotalTokens(): TokenSummary {
    let totalInput = 0;
    let totalOutput = 0;
    let totalCacheRead = 0;
    let totalCacheCreation = 0;

    for (const msg of this.messages) {
      let data: MessageData = typeof msg === 'string' ? {} : msg;

      // Parse if string
      if (typeof msg === 'string') {
        try {
          data = JSON.parse(msg) as MessageData;
        } catch (_e) {
          continue;
        }
      }

      // Extract usage from claude-response messages
      if (data && data.type === 'claude-response' && isRecord(data.data)) {
        const msgData = data.data;
        const message = msgData.message;
        if (isRecord(message) && isRecord(message.usage)) {
          const usage = message.usage;
          totalInput += typeof usage.input_tokens === 'number' ? usage.input_tokens : 0;
          totalOutput += typeof usage.output_tokens === 'number' ? usage.output_tokens : 0;
          totalCacheRead +=
            typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0;
          totalCacheCreation +=
            typeof usage.cache_creation_input_tokens === 'number'
              ? usage.cache_creation_input_tokens
              : 0;
        }
      }
    }

    return {
      inputTokens: totalInput,
      outputTokens: totalOutput,
      cacheReadTokens: totalCacheRead,
      cacheCreationTokens: totalCacheCreation,
      totalTokens: totalInput + totalOutput + totalCacheRead + totalCacheCreation,
    };
  }
}
