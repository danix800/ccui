import {
  deleteOpencodeSession,
  getOpencodeSessionMessages,
  getOpencodeSessions,
} from '@server/projects/opencode-sessions';
import { BaseProvider } from '@server/providers/base-provider';

import type {
  CreateSessionOptions,
  CreateSessionResponse,
  MessageOptions,
  MessageQueryOptions,
  MessagesResponse,
  ProviderCapabilities,
  ProviderSession,
  ResumeSessionOptions,
  SendMessageResponse,
  SessionOperationOptions,
  SessionQueryOptions,
  SessionStatus,
} from '@server/providers/base-provider';
import type { UnknownRecord } from '@shared/models/core/common';

class OpencodeProvider extends BaseProvider {
  constructor(config: UnknownRecord = {}) {
    super(config);
    this.name = 'opencode';
  }

  getCapabilities(): ProviderCapabilities {
    return {
      streaming: false,
      permissions: false,
      mcpTools: false,
      persistentQueries: false,
      configuration: false,
      readOnly: true,
    };
  }

  async createSession(
    _projectPath: string,
    _options: CreateSessionOptions = {}
  ): Promise<CreateSessionResponse> {
    throw new Error('OpenCode sessions must be created via OpenCode CLI runtime');
  }

  async getSession(
    sessionId: string,
    options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
    const projectPath = options.projectPath;
    if (!projectPath) return null;

    const sessions = await getOpencodeSessions(projectPath, { limit: 0 });
    const found = sessions.find((session) => session.id === sessionId);
    if (!found) return null;

    return {
      id: found.id,
      projectPath: found.cwd || projectPath,
      status: 'completed',
      createdAt: found.lastActivity,
      lastActivity: found.lastActivity,
      summary: found.summary,
      messageCount: found.messageCount,
    };
  }

  async listSessions(
    projectPath: string,
    options: SessionQueryOptions = {}
  ): Promise<ProviderSession[]> {
    const { limit = 20, offset = 0 } = options;
    const sessions = await getOpencodeSessions(projectPath, { limit: 0 });
    const paged = sessions.slice(offset, offset + limit);

    return paged.map((session) => ({
      id: session.id,
      projectPath: session.cwd || projectPath,
      status: 'completed',
      createdAt: session.lastActivity,
      lastActivity: session.lastActivity,
      summary: session.summary,
      messageCount: session.messageCount,
    }));
  }

  async deleteSession(sessionId: string, _options: SessionOperationOptions = {}): Promise<boolean> {
    await deleteOpencodeSession(sessionId);
    return true;
  }

  async sendMessage(
    _sessionId: string,
    _message: string,
    _options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    throw new Error('OpenCode provider is read-only for historical sessions');
  }

  async getMessages(
    sessionId: string,
    options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    const result = await getOpencodeSessionMessages(
      sessionId,
      options.limit ?? null,
      options.offset
    );
    return {
      messages: result.messages.map((message) => ({
        type: message.type,
        timestamp: message.timestamp ? new Date(message.timestamp) : new Date(),
        message: message.message,
        toolName: message.toolName,
        toolInput: message.toolInput,
        toolCallId: message.toolCallId,
        output: message.output,
      })),
      total: result.total,
      hasMore: result.hasMore,
    };
  }

  async isAvailable(): Promise<boolean> {
    const sessions = await getOpencodeSessions(process.cwd(), { limit: 1 });
    return Array.isArray(sessions);
  }

  async getStatus(_sessionId: string): Promise<SessionStatus> {
    return 'completed';
  }

  async abortSession(_sessionId: string): Promise<boolean> {
    throw new Error('OpenCode historical sessions cannot be aborted');
  }

  async resumeSession(
    _sessionId: string,
    _options: ResumeSessionOptions = {}
  ): Promise<ProviderSession> {
    throw new Error('OpenCode historical sessions cannot be resumed from provider API');
  }
}

export default OpencodeProvider;
