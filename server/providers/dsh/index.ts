/**
 * DSH (DeepSeek Harness) Provider
 *
 * Historical sessions come from the harness's durable store
 * (`$DSH_HOME/sessions/`), read by `@server/projects/dsh-sessions`. Live chat
 * is driven by `@server/dsh-cli` through the websocket handler, so this
 * provider exposes the read side only.
 *
 * @module providers/dsh
 */

import { execFile } from 'child_process';

import {
  deleteDshSession,
  getDshSessionMessages,
  getDshSessions,
} from '@server/projects/dsh-sessions';
import { BaseProvider } from '@server/providers/base-provider';
import { createLogger } from '@server/utils/logger';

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

const log = createLogger(import.meta.url);

const VERSION_PROBE_TIMEOUT_MS = 5000;

function resolveDshBinary(): string {
  const configured = process.env.DSH_CLI_PATH?.trim();
  return configured && configured.length > 0 ? configured : 'dsh';
}

/**
 * Probe the dsh launcher once without throwing.
 *
 * @returns true when `dsh --version` exits successfully.
 */
function probeDshVersion(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      resolveDshBinary(),
      ['--version'],
      { timeout: VERSION_PROBE_TIMEOUT_MS },
      (error, stdout) => {
        if (error) {
          log.debug(`dsh availability probe failed: ${error.message}`);
          resolve(false);
          return;
        }
        resolve(Boolean(stdout.trim()));
      }
    );
  });
}

class DshProvider extends BaseProvider {
  constructor(config: UnknownRecord = {}) {
    super(config);
    this.name = 'dsh';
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
    throw new Error('DSH sessions must be created via the DSH CLI runtime');
  }

  async getSession(
    sessionId: string,
    options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
    const projectPath = options.projectPath;
    if (!projectPath) return null;

    const found = (
      await getDshSessions(projectPath, { limit: 0, includeMessageCount: false })
    ).find((session) => session.id === sessionId);
    if (!found) return null;

    return {
      id: found.id,
      projectPath: found.cwd || projectPath,
      status: 'completed',
      createdAt: found.createdAt,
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
    const sessions = await getDshSessions(projectPath, { limit: 0 });
    const paged = sessions.slice(offset, offset + limit);

    return paged.map((session) => ({
      id: session.id,
      projectPath: session.cwd || projectPath,
      status: 'completed',
      createdAt: session.createdAt,
      lastActivity: session.lastActivity,
      summary: session.summary,
      messageCount: session.messageCount,
    }));
  }

  async deleteSession(sessionId: string, _options: SessionOperationOptions = {}): Promise<boolean> {
    await deleteDshSession(sessionId);
    return true;
  }

  async sendMessage(
    _sessionId: string,
    _message: string,
    _options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    throw new Error('DSH provider is read-only for historical sessions');
  }

  async getMessages(
    sessionId: string,
    options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    const result = await getDshSessionMessages(
      sessionId,
      options.limit ?? null,
      options.offset ?? 0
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
    return probeDshVersion();
  }

  async getStatus(_sessionId: string): Promise<SessionStatus> {
    return 'completed';
  }

  async abortSession(_sessionId: string): Promise<boolean> {
    throw new Error('DSH historical sessions cannot be aborted');
  }

  async resumeSession(
    _sessionId: string,
    _options: ResumeSessionOptions = {}
  ): Promise<ProviderSession> {
    throw new Error('DSH historical sessions cannot be resumed from provider API');
  }
}

export default DshProvider;
