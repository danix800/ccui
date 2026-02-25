import {
  CodexSessionsListResponseSchema,
  CursorSessionsListResponseSchema,
  type CodexProviderSessionMetaDto,
  type CursorProviderSessionMetaDto,
} from '../../shared/models';

import { authenticatedFetch } from './api';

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
      console.warn('Invalid /api/codex/sessions response:', parsed.error);
      return [];
    }
    if (!parsed.data.success) {
      console.warn('Failed /api/codex/sessions response:', parsed.data.error);
      return [];
    }
    return parsed.data.sessions;
  } catch (error) {
    console.warn('Failed to load Codex sessions list:', error);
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
      console.warn('Invalid /api/cursor/sessions response:', parsed.error);
      return [];
    }
    if ('error' in parsed.data) {
      console.warn('Failed /api/cursor/sessions response:', parsed.data.error);
      return [];
    }
    return parsed.data.sessions;
  } catch (error) {
    console.warn('Failed to load Cursor sessions list:', error);
    return [];
  }
}
