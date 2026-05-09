import type { ChatMessage as SharedChatMessage } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

type SharedUiRole = Extract<SharedChatMessage['role'], 'user' | 'assistant' | 'system'>;

// UI-specific Message type (different from domain `Message` in `@shared/models/core/*`).
export interface UiMessage {
  id?: string;
  role: SharedUiRole;
  content: string;
  timestamp?: string;
  sessionId?: string;
  toolCalls?: unknown[];
  // UI-specific fields
  type?: string;
  isToolUse?: boolean;
  extra?: UnknownRecord;
}

export type AppChatMessageType = SharedUiRole | 'error';

export interface AppChatMessage {
  id?: string;
  type: AppChatMessageType;
  content: string;
  timestamp: Date;
  clientMessageId?: string;
  /** SDKAssistantMessage.uuid – used by resumeSessionAt for rewind */
  messageUuid?: string;
  isToolUse?: boolean;
  isThinking?: boolean;
  isStreaming?: boolean;
  toolName?: string;
  toolInput?: string;
  toolResult?: string | { content: string; isError: boolean; toolUseResult?: unknown } | null;
  toolId?: string;
  exitCode?: number;
  images?: Array<{ url: string; filename: string }>;
  /** Attached video for display (object URL + metadata) */
  video?: {
    url: string;
    name: string;
    duration?: number;
    transcription?: string | null;
    /** Persistent server path for loading after page refresh */
    videoPath?: string;
    /** Extracted frames sent to the LLM (base64 data URIs) for user inspection */
    frames?: Array<{ data: string; name: string }>;
  };
  parentToolUseId?: string;
  childMessages?: AppChatMessage[];
  /** Response speed metrics (TTFT, TPS, latency) for this assistant turn */
  responseMetrics?: { ttftMs: number; tps: number; totalLatencyMs: number };
}
