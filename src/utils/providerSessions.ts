import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import {
  CodexSessionsListResponseSchema,
  CursorSessionsListResponseSchema,
  type CodexProviderSessionMetaDto,
  type CursorProviderSessionMetaDto,
} from '@shared/models';

const log = createLogger('providerSessions');

export async function fetchCodexSessionsList(
  projectPath: string
): Promise<CodexProviderSessionMetaDto[]> {
  try {
    const response = await authenticatedFetch(
      `/api/codex/sessions?projectPath=${encodeURIComponent(projectPath)}`
    );
    const raw: unknown = await response.json();
    const parsed = CodexSessionsListResponseSchema.safeParse(raw);
    if (!parsed.success) {
      log.warn('invalid /api/codex/sessions response', { err: parsed.error });
      return [];
    }
    if (!parsed.data.success) {
      log.warn('failed /api/codex/sessions response', { error: parsed.data.error });
      return [];
    }
    return parsed.data.sessions;
  } catch (error) {
    log.warn('failed to load Codex sessions list', { err: error });
    return [];
  }
}

export async function fetchCursorSessionsList(
  projectPath: string
): Promise<CursorProviderSessionMetaDto[]> {
  try {
    const response = await authenticatedFetch(
      `/api/cursor/sessions?projectPath=${encodeURIComponent(projectPath)}`
    );
    const raw: unknown = await response.json();
    const parsed = CursorSessionsListResponseSchema.safeParse(raw);
    if (!parsed.success) {
      log.warn('invalid /api/cursor/sessions response', { err: parsed.error });
      return [];
    }
    if ('error' in parsed.data) {
      log.warn('failed /api/cursor/sessions response', { error: parsed.data.error });
      return [];
    }
    return parsed.data.sessions;
  } catch (error) {
    log.warn('failed to load Cursor sessions list', { err: error });
    return [];
  }
}
