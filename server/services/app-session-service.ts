/**
 * App Session Service
 *
 * Manages CCUI app sessions (appSessionId) and binds them to provider sessions.
 */

import crypto from 'crypto';

import { archiveDb } from '@server/database/archive';
import { messageIndexDb } from '@server/database/sessions';
import appSessionRepository from '@server/repositories/app-session';

import type { DbAppSessionRow } from '@server/database/app-sessions';

interface AppSessionCreateInput {
  appSessionId?: string;
  projectPath: string;
  provider?: string;
  title?: string | null;
  summary?: string | null;
}

interface BindProviderInput {
  appSessionId: string;
  providerSessionId: string;
  provider?: string;
}

interface RecordMessageInput {
  appSessionId: string;
  projectPath: string;
  messageId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt?: string;
}

interface EnsureForProviderInput {
  providerSessionId: string;
  projectPath: string;
  provider: 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';
  title?: string | null;
  summary?: string | null;
  messageCount?: number | null;
  lastActivity?: string | null;
}

class AppSessionService {
  private providerToApp: Map<string, string>;
  private appToProvider: Map<string, string>;
  // Cap in-memory caches to prevent unbounded growth over long server uptime.
  // Map iterates in insertion order, so we evict the oldest entries first.
  private static readonly MAX_CACHE_SIZE = 2000;

  constructor() {
    this.providerToApp = new Map();
    this.appToProvider = new Map();
  }

  private evictOldCacheEntries(): void {
    if (this.providerToApp.size <= AppSessionService.MAX_CACHE_SIZE) return;
    const excess = this.providerToApp.size - AppSessionService.MAX_CACHE_SIZE;
    let removed = 0;
    for (const [providerKey, appKey] of this.providerToApp) {
      if (removed >= excess) break;
      this.providerToApp.delete(providerKey);
      this.appToProvider.delete(appKey);
      removed++;
    }
  }

  generateAppSessionId(): string {
    if (typeof crypto.randomUUID === 'function') {
      return `app-${crypto.randomUUID()}`;
    }
    return `app-${crypto.randomBytes(16).toString('hex')}`;
  }

  async createAppSession(input: AppSessionCreateInput): Promise<DbAppSessionRow> {
    const appSessionId = input.appSessionId ?? this.generateAppSessionId();
    const created = await appSessionRepository.create({
      appSessionId,
      projectPath: input.projectPath,
      provider: input.provider ?? 'claude',
      title: input.title ?? null,
      summary: input.summary ?? null,
    });

    return created;
  }

  async ensureAppSession(input: AppSessionCreateInput): Promise<DbAppSessionRow> {
    const appSessionId = input.appSessionId;
    if (appSessionId) {
      const existing = await appSessionRepository.findById(appSessionId);
      if (existing) {
        return existing;
      }
    }
    return this.createAppSession(input);
  }

  /**
   * Ensure an app-session exists for an existing provider session.
   * This is used to backfill historical provider sessions so the UI can
   * consistently navigate/render using `appSessionId` only.
   */
  async ensureAppSessionForProviderSession(
    input: EnsureForProviderInput
  ): Promise<DbAppSessionRow | null> {
    const existing = await appSessionRepository.findByProviderSessionId(input.providerSessionId);
    if (existing?.app_session_id) {
      const nextLastActivity = input.lastActivity ?? existing.last_activity ?? null;
      const isGeneratedOpencodeSummary =
        input.provider === 'opencode' &&
        typeof input.summary === 'string' &&
        /^New session -\s*\d{4}-\d{2}-\d{2}T/.test(input.summary);

      const nextSummary =
        isGeneratedOpencodeSummary && existing.summary
          ? existing.summary
          : (input.summary ?? existing.summary ?? null);
      let nextMessageCount = input.messageCount ?? existing.message_count ?? 0;
      if (
        input.provider === 'opencode' &&
        input.messageCount === 0 &&
        (existing.message_count ?? 0) > 0
      ) {
        nextMessageCount = existing.message_count ?? 0;
      }

      await appSessionRepository.update(existing.app_session_id, {
        provider: input.provider,
        summary: nextSummary,
        title: input.title ?? existing.title ?? null,
        message_count: nextMessageCount,
        last_activity: nextLastActivity,
      } as Partial<DbAppSessionRow>);

      const refreshed = await appSessionRepository.findById(existing.app_session_id);
      const row = refreshed ?? existing;
      this.providerToApp.set(input.providerSessionId, existing.app_session_id);
      this.appToProvider.set(existing.app_session_id, input.providerSessionId);
      this.evictOldCacheEntries();
      return row;
    }

    // Guard: don't recreate an app session for a provider session the user already deleted.
    // Deleted sessions are archived first, so presence in archived_sessions is a tombstone.
    if (archiveDb.isSessionArchived(input.providerSessionId)) {
      return null;
    }

    const created = await appSessionRepository.create({
      appSessionId: this.generateAppSessionId(),
      projectPath: input.projectPath,
      provider: input.provider,
      providerSessionId: input.providerSessionId,
      title: input.title ?? null,
      summary: input.summary ?? null,
      messageCount: input.messageCount ?? 0,
      lastActivity: input.lastActivity ?? null,
    });

    this.providerToApp.set(input.providerSessionId, created.app_session_id);
    this.appToProvider.set(created.app_session_id, input.providerSessionId);
    this.evictOldCacheEntries();

    return created;
  }

  async bindProviderSession(input: BindProviderInput): Promise<DbAppSessionRow | null> {
    const { appSessionId, providerSessionId, provider } = input;
    if (!appSessionId || !providerSessionId) return null;

    // Check if this provider session is already bound to an app session.
    // This prevents double-binding when the internal API creates the session
    // (with one appSessionId) and the WebSocket handler later tries to bind
    // the same provider session with a different appSessionId.
    const existingAppSessionId = await this.getAppSessionIdByProviderSession(providerSessionId);
    if (existingAppSessionId && existingAppSessionId !== appSessionId) {
      // Already bound to a different appSessionId — keep the original binding
      return appSessionRepository.findById(existingAppSessionId);
    }

    await appSessionRepository.update(appSessionId, {
      provider_session_id: providerSessionId,
      provider: provider ?? 'claude',
    });

    this.providerToApp.set(providerSessionId, appSessionId);
    this.appToProvider.set(appSessionId, providerSessionId);
    this.evictOldCacheEntries();

    return appSessionRepository.findById(appSessionId);
  }

  async getAppSessionById(appSessionId: string): Promise<DbAppSessionRow | null> {
    return appSessionRepository.findById(appSessionId);
  }

  async getAppSessionsByProject(projectPath: string): Promise<DbAppSessionRow[]> {
    return appSessionRepository.findByProject(projectPath);
  }

  async getAppSessionIdByProviderSession(providerSessionId: string): Promise<string | null> {
    if (this.providerToApp.has(providerSessionId)) {
      return this.providerToApp.get(providerSessionId) ?? null;
    }
    const row = await appSessionRepository.findByProviderSessionId(providerSessionId);
    if (row?.app_session_id) {
      this.providerToApp.set(providerSessionId, row.app_session_id);
      this.appToProvider.set(row.app_session_id, providerSessionId);
      return row.app_session_id;
    }
    return null;
  }

  peekAppSessionIdByProviderSession(providerSessionId: string): string | null {
    return this.providerToApp.get(providerSessionId) ?? null;
  }

  getProviderSessionIdByAppSession(appSessionId: string): string | null {
    return this.appToProvider.get(appSessionId) ?? null;
  }

  async resolveProviderSessionIdByAppSession(appSessionId: string): Promise<string | null> {
    const cached = this.getProviderSessionIdByAppSession(appSessionId);
    if (cached) return cached;

    const row = await appSessionRepository.findById(appSessionId);
    const providerSessionId = row?.provider_session_id ?? null;
    if (providerSessionId) {
      this.providerToApp.set(providerSessionId, appSessionId);
      this.appToProvider.set(appSessionId, providerSessionId);
    }
    return providerSessionId;
  }

  recordUserMessage(input: RecordMessageInput): boolean {
    const messageId = input.messageId || this.generateAppSessionId();
    const createdAt = input.createdAt || new Date().toISOString();

    const success = messageIndexDb.indexMessage(input.appSessionId, input.projectPath, {
      id: messageId,
      role: input.role,
      content: input.content,
      created_at: createdAt,
    });

    if (success) {
      void (async () => {
        const existing = await appSessionRepository.findById(input.appSessionId);
        const nextCount = (existing?.message_count ?? 0) + 1;
        const nextSummary =
          input.role === 'user' && (!existing?.summary || existing.summary.trim().length === 0)
            ? input.content.slice(0, 120)
            : undefined;

        await appSessionRepository.update(input.appSessionId, {
          message_count: nextCount,
          last_activity: createdAt,
          summary: nextSummary,
        } as Partial<DbAppSessionRow>);
      })();
    }

    return success;
  }
}

export default new AppSessionService();
