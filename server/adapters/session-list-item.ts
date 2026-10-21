import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { SessionListItem } from '@shared/models/index';
import type { SessionProvider } from '@shared/models/internal';

type ProviderSessionMetadata = {
  provider?: SessionProvider | null;
  summary?: string | null;
  lastActivity?: string | Date | null;
  messageCount?: number | null;
};

function normalizeProvider(value: unknown): SessionProvider {
  if (
    value === 'claude' ||
    value === 'cursor' ||
    value === 'codex' ||
    value === 'opencode' ||
    value === 'dsh'
  ) {
    return value;
  }
  return 'claude';
}

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Date(value).toISOString() : null;
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  return null;
}

export function toSessionListItem(input: {
  appSession: DbAppSessionRow;
  providerSession?: ProviderSessionMetadata | null;
  projectName: string;
}): SessionListItem {
  const { appSession, providerSession, projectName } = input;

  const provider = normalizeProvider(providerSession?.provider ?? appSession.provider);

  const lastActivityIso =
    toIsoString(providerSession?.lastActivity) ??
    toIsoString(appSession.last_activity) ??
    toIsoString(appSession.updated_at) ??
    toIsoString(appSession.created_at) ??
    new Date(0).toISOString();

  const appSummary = appSession.summary ?? appSession.title ?? null;
  const providerSummary = providerSession?.summary ?? null;

  const summary =
    provider === 'opencode'
      ? (appSummary ?? providerSummary ?? 'New Session')
      : (providerSummary ??
        appSummary ??
        (provider === 'cursor' ? 'Untitled Session' : 'New Session'));

  const messageCount = providerSession?.messageCount ?? appSession.message_count ?? 0;

  return {
    id: appSession.app_session_id,
    session_id: appSession.app_session_id,
    provider_session_id: appSession.provider_session_id ?? null,
    provider,
    summary,
    title: appSession.title || undefined,
    lastActivity: lastActivityIso,
    messageCount,
    projectPath: appSession.project_path,
    projectName,
    totalTokens: appSession.total_tokens || undefined,
    costUsd: appSession.cost_usd || undefined,
  };
}
