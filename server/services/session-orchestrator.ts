// server/services/session-orchestrator.ts

import type { DbToolsSettings } from '@server/database/sessions';
import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

export interface CreateSessionInput {
  projectPath: string;
  message: string;
  sessionId?: string;
  model?: string;
  provider?: 'claude' | 'cursor' | 'codex' | 'opencode';
  permissionPolicy?: { mode: string };
  enablePermissionHook?: boolean;
  fromProjectPath?: string;
  parentSessionId?: string;
  parentAppSessionId?: string;
  fromSessionId?: string;
  toolsSettings?: DbToolsSettings | null;
  linkedSessionIds?: string[];
}

export interface CreateSessionResult {
  success: true;
  requestId: string;
  sessionId: string | null;
  appSessionId: string;
  projectPath: string;
  provider: string;
  message: string;
  status: 'starting' | 'running' | 'completed' | 'error';
}

export interface SendMessageInput {
  projectPath: string;
  message: string;
  permissionMode?: string;
  fromProjectPath?: string;
  fromSessionId?: string;
}

export interface SendMessageResult {
  success: true;
  sessionId: string;
  message: string;
}

export interface PendingRequest {
  projectPath: string;
  sessionId: string | null;
  status: string;
  createdAt: number;
  error: string | null;
}

export interface SessionOrchestratorDeps {
  ptySessionsMap: Map<string, unknown>;
  AI_MASTER_WORKSPACE: string;
}

export interface SessionOrchestrator {
  createSession(input: CreateSessionInput): Promise<CreateSessionResult>;
  sendMessage(rawSessionId: string, input: SendMessageInput): Promise<SendMessageResult>;
  getPendingRequest(requestId: string): PendingRequest | undefined;
  setBroadcaster(broadcaster: Broadcaster): void;
}

let _singleton: SessionOrchestrator | null = null;

export function getSessionOrchestrator(): SessionOrchestrator {
  if (!_singleton) {
    throw new Error(
      'sessionOrchestrator not initialized. Call initSessionOrchestrator() in server/index.ts before mounting routes.'
    );
  }
  return _singleton;
}

export function initSessionOrchestrator(
  deps: SessionOrchestratorDeps,
  broadcaster: Broadcaster
): SessionOrchestrator {
  _singleton = createSessionOrchestrator(deps);
  _singleton.setBroadcaster(broadcaster);
  return _singleton;
}

/**
 * Phase 1 of S5: stub returns a service whose methods throw `not implemented`.
 * Task 3 fills in the implementations; tests in Task 4 lock the wire shape.
 */
export function createSessionOrchestrator(_deps: SessionOrchestratorDeps): SessionOrchestrator {
  const pendingRequests = new Map<string, PendingRequest>();
  let broadcaster: Broadcaster | null = null;
  return {
    async createSession(_input: CreateSessionInput): Promise<CreateSessionResult> {
      void pendingRequests;
      void broadcaster;
      throw new Error('createSession not implemented yet (Phase 1 Task 3)');
    },
    async sendMessage(_rawSessionId: string, _input: SendMessageInput): Promise<SendMessageResult> {
      throw new Error('sendMessage not implemented yet (Phase 1 Task 3)');
    },
    getPendingRequest(requestId: string): PendingRequest | undefined {
      return pendingRequests.get(requestId);
    },
    setBroadcaster(b: Broadcaster): void {
      broadcaster = b;
    },
  };
}
