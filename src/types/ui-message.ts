import type { UnknownRecord } from '../../shared/models/core/common.js';

// UI-specific Message type (different from domain `Message` in `@shared/models/core/*`).
export interface UiMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: string;
  sessionId?: string;
  toolCalls?: unknown[];
  // UI-specific fields
  type?: string;
  isToolUse?: boolean;
  extra?: UnknownRecord;
}
