/**
 * DSH (DeepSeek Harness) Provider
 *
 * Provider abstraction for DSH sessions. DSH transcripts live in the harness's
 * own store (`$DSH_HOME/sessions/`), which is not yet wired into project
 * discovery for this PoC. Live chat is driven by `@server/dsh-cli` through the
 * websocket handler, so the provider surface is read-only and reports empty
 * history until the discovery phase lands.
 *
 * @module providers/dsh
 */

import { execFile } from 'child_process';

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
    _sessionId: string,
    _options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
    // History discovery is deferred: DSH transcripts are zstd-framed JSONL
    // under $DSH_HOME and need their own decoder.
    return null;
  }

  async listSessions(
    _projectPath: string,
    _options: SessionQueryOptions = {}
  ): Promise<ProviderSession[]> {
    return [];
  }

  async deleteSession(
    _sessionId: string,
    _options: SessionOperationOptions = {}
  ): Promise<boolean> {
    throw new Error('DSH session deletion is not supported yet');
  }

  async sendMessage(
    _sessionId: string,
    _message: string,
    _options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    throw new Error('DSH provider is read-only for historical sessions');
  }

  async getMessages(
    _sessionId: string,
    _options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    return { messages: [], total: 0, hasMore: false };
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
