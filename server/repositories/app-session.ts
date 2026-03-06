import { appSessionDb } from '@server/database/app-sessions';
import { BaseRepository } from '@server/repositories/base';

import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { QueryOptions } from '@server/repositories/base';

export interface AppSessionCreateData {
  appSessionId: string;
  projectPath: string;
  provider?: string;
  providerSessionId?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  messageCount?: number | null;
  lastActivity?: string | null;
}

export interface AppSessionQueryOptions extends QueryOptions {
  projectPath?: string;
  providerSessionId?: string;
}

class AppSessionRepository extends BaseRepository<DbAppSessionRow, string> {
  constructor() {
    super('app_sessions');
  }

  async findById(appSessionId: string): Promise<DbAppSessionRow | null> {
    return appSessionDb.getAppSession(appSessionId);
  }

  async findAll(options: AppSessionQueryOptions = {}): Promise<DbAppSessionRow[]> {
    if (options.projectPath) {
      return appSessionDb.getAppSessionsByProject(options.projectPath);
    }
    if (options.providerSessionId) {
      const session = appSessionDb.getAppSessionByProviderSession(options.providerSessionId);
      return session ? [session] : [];
    }
    return [];
  }

  async findByProject(projectPath: string): Promise<DbAppSessionRow[]> {
    return appSessionDb.getAppSessionsByProject(projectPath);
  }

  async findByProviderSessionId(providerSessionId: string): Promise<DbAppSessionRow | null> {
    return appSessionDb.getAppSessionByProviderSession(providerSessionId);
  }

  async create(data: AppSessionCreateData): Promise<DbAppSessionRow> {
    const {
      appSessionId,
      projectPath,
      provider,
      providerSessionId,
      title,
      summary,
      status,
      messageCount,
      lastActivity,
    } = data;

    if (!appSessionId || !projectPath) {
      throw new Error('appSessionId and projectPath are required');
    }

    return appSessionDb.createAppSession(appSessionId, projectPath, {
      provider,
      providerSessionId,
      title,
      summary,
      status,
      messageCount,
      lastActivity,
    });
  }

  async update(appSessionId: string, data: Partial<DbAppSessionRow>): Promise<boolean> {
    if (!appSessionId) {
      throw new Error('appSessionId is required');
    }

    return appSessionDb.updateAppSession(appSessionId, {
      provider: data.provider,
      providerSessionId: data.provider_session_id ?? undefined,
      title: data.title,
      summary: data.summary,
      status: data.status,
      messageCount: data.message_count,
      lastActivity: data.last_activity,
    });
  }

  async delete(appSessionId: string): Promise<boolean> {
    return appSessionDb.deleteAppSession(appSessionId);
  }

  async count(options: AppSessionQueryOptions = {}): Promise<number> {
    if (options.projectPath) {
      return appSessionDb.getAppSessionsByProject(options.projectPath).length;
    }
    if (options.providerSessionId) {
      const session = appSessionDb.getAppSessionByProviderSession(options.providerSessionId);
      return session ? 1 : 0;
    }
    return 0;
  }
}

export default new AppSessionRepository();
