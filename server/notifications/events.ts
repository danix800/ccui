/**
 * Notification event definitions and trigger functions.
 * Handles de-duplication and user config resolution.
 */

import { appSessionDb } from '@server/database/app-sessions';
import { userDb } from '@server/database/users';
import { sendDingTalkNotification } from '@server/notifications/dingtalk';
import { formatDingTalk, formatNtfy } from '@server/notifications/formatters';
import { sendNotification } from '@server/notifications/ntfy';
import {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
} from '@server/notifications/stream-card-sender';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { DingTalkConfig, DingTalkResult } from '@server/notifications/dingtalk';
import type { NotificationEvent } from '@server/notifications/formatters';
import type { NtfyResult } from '@server/notifications/ntfy';

// De-duplication: key = `${eventType}:${sessionId}`, value = timestamp
const recentNotifications = new Map<string, number>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

interface NtfyEvents {
  permission_request?: boolean;
  session_completed?: boolean;
  session_error?: boolean;
  system_info?: boolean;
}

interface DingTalkEvents {
  permission_request?: boolean;
  session_completed?: boolean;
  session_error?: boolean;
  system_info?: boolean;
}

interface DingTalkStreamEvents {
  session_completed: boolean;
  session_error: boolean;
  permission_request: boolean;
  permission_card: boolean;
}

const DEFAULT_STREAM_EVENTS: DingTalkStreamEvents = {
  session_completed: true,
  session_error: true,
  permission_request: false,
  permission_card: true,
};
// NOTE: mirror this default in server/routes/settings.ts (STREAM_EVENTS_DEFAULT);
// keep both in sync until/unless extracted to a shared constants module.

/**
 * Check if a notification was already sent recently for this event.
 */
function isDuplicate(eventType: string, sessionId: string): boolean {
  const key = `${eventType}:${sessionId}`;
  const lastSent = recentNotifications.get(key);
  if (lastSent && Date.now() - lastSent < DEDUP_WINDOW_MS) {
    return true;
  }
  return false;
}

function markSent(eventType: string, sessionId: string): void {
  const key = `${eventType}:${sessionId}`;
  recentNotifications.set(key, Date.now());

  // Periodic cleanup of expired entries
  if (recentNotifications.size > 500) {
    const now = Date.now();
    for (const [k, ts] of recentNotifications) {
      if (now - ts > DEDUP_WINDOW_MS) {
        recentNotifications.delete(k);
      }
    }
  }
}

/**
 * Resolve the first user's ntfy config. Returns null if ntfy is not configured.
 */
function resolveNtfyConfig(): {
  serverUrl: string | null;
  topic: string;
  authToken: string | null;
  events: NtfyEvents;
} | null {
  const config = userDb.getFirstNtfyConfig();
  if (!config?.ntfy_topic) return null;
  if (!config.ntfy_enabled) return null;

  let events: NtfyEvents = {
    permission_request: true,
    session_completed: true,
    session_error: true,
  };
  if (config.ntfy_events) {
    try {
      events = JSON.parse(config.ntfy_events) as NtfyEvents;
    } catch {
      // Use defaults
    }
  }

  return {
    serverUrl: config.ntfy_server_url ?? null,
    topic: config.ntfy_topic,
    authToken: config.ntfy_auth_token ?? null,
    events,
  };
}

/**
 * Resolve the first user's DingTalk config. Returns null if DingTalk is not configured.
 */
function resolveDingTalkConfig(): {
  webhookUrl: string;
  secret: string | null;
  events: DingTalkEvents;
} | null {
  const config = userDb.getFirstDingTalkConfig();
  if (!config?.dingtalk_webhook_url) return null;
  if (!config.dingtalk_enabled) return null;

  let events: DingTalkEvents = {
    permission_request: true,
    session_completed: true,
    session_error: true,
  };
  if (config.dingtalk_events) {
    try {
      events = JSON.parse(config.dingtalk_events) as DingTalkEvents;
    } catch {
      // Use defaults
    }
  }

  return {
    webhookUrl: config.dingtalk_webhook_url,
    secret: config.dingtalk_secret ?? null,
    events,
  };
}

/**
 * Resolve the first user's DingTalk Stream config.
 * Returns null if Stream is not configured or not enabled.
 */
function resolveStreamConfig(): {
  appKey: string;
  appSecret: string;
  events: DingTalkStreamEvents;
} | null {
  const config = userDb.getFirstDingTalkStreamConfig();
  if (!config?.dingtalk_app_key || !config?.dingtalk_app_secret) return null;
  if (!config.dingtalk_stream_enabled) return null;

  let events: DingTalkStreamEvents = { ...DEFAULT_STREAM_EVENTS };
  if (config.dingtalk_stream_events) {
    try {
      const parsed = JSON.parse(config.dingtalk_stream_events) as Partial<DingTalkStreamEvents>;
      events = { ...DEFAULT_STREAM_EVENTS, ...parsed };
    } catch {
      // Use defaults on malformed JSON
    }
  }

  return {
    appKey: config.dingtalk_app_key,
    appSecret: config.dingtalk_app_secret,
    events,
  };
}

/**
 * Send notification for a structured event to all enabled channels.
 * @param skipDedup — if true, skip dedup entirely (e.g. permission_request
 *                    is a blocking wait_input event that must always notify).
 */
async function trySendEvent(
  event: NotificationEvent,
  sessionId: string,
  skipDedup?: boolean
): Promise<void> {
  if (!skipDedup && isDuplicate(event.type, sessionId)) return;

  const ntfyConfig = resolveNtfyConfig();
  const dingTalkConfig = resolveDingTalkConfig();
  const streamConfig = resolveStreamConfig();

  // At least one channel must be active
  const ntfyActive = ntfyConfig && ntfyConfig.events[event.type];
  const webhookActive = dingTalkConfig && dingTalkConfig.events[event.type];
  const streamMarkdownActive =
    streamConfig &&
    (event.type === 'permission_request' ||
      event.type === 'session_completed' ||
      event.type === 'session_error') &&
    streamConfig.events[event.type];
  if (!ntfyActive && !webhookActive && !streamMarkdownActive) return;

  if (!skipDedup) markSent(event.type, sessionId);

  // Fire and forget — never block; send all channels in parallel

  // ntfy
  if (ntfyActive) {
    const formatted = formatNtfy(event);
    sendNotification(
      {
        topic: ntfyConfig.topic,
        title: formatted.title,
        message: formatted.message,
        priority: formatted.priority,
        tags: formatted.tags,
      },
      { serverUrl: ntfyConfig.serverUrl, authToken: ntfyConfig.authToken }
    ).catch(() => {});
  }

  // Webhook robot (text markdown)
  if (webhookActive) {
    const formatted = formatDingTalk(event);
    sendDingTalkNotification(
      { webhookUrl: dingTalkConfig.webhookUrl, secret: dingTalkConfig.secret },
      formatted.title,
      formatted.text
    ).catch(() => {});
  }

  // Stream robot (markdown via OpenAPI) — per-event opt-in via streamConfig.events
  if (streamMarkdownActive) {
    const formatted = formatDingTalk(event);
    sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
  }
}

/**
 * Send a system-level notification that bypasses per-event subscription checks.
 * System events (e.g. system_info) are always sent when the channel is enabled.
 */
async function trySendSystemEvent(event: NotificationEvent): Promise<void> {
  const ntfyConfig = resolveNtfyConfig();
  const dingTalkConfig = resolveDingTalkConfig();
  const streamConfig = resolveStreamConfig();

  if (ntfyConfig) {
    const formatted = formatNtfy(event);
    sendNotification(
      {
        topic: ntfyConfig.topic,
        title: formatted.title,
        message: formatted.message,
        priority: formatted.priority,
        tags: formatted.tags,
      },
      { serverUrl: ntfyConfig.serverUrl, authToken: ntfyConfig.authToken }
    ).catch(() => {});
  }

  if (dingTalkConfig) {
    const formatted = formatDingTalk(event);
    sendDingTalkNotification(
      { webhookUrl: dingTalkConfig.webhookUrl, secret: dingTalkConfig.secret },
      formatted.title,
      formatted.text
    ).catch(() => {});
  }

  if (streamConfig) {
    const formatted = formatDingTalk(event);
    sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
  }
}

// ========================
// Context builders
// ========================

/**
 * Try to get a human-readable session title from the app_sessions table.
 * Falls back to the project folder name.
 */
function getSessionTitle(sessionId: string, projectPath: string): string {
  const projectName = projectPath.split('/').pop() || projectPath;
  try {
    const appSession = appSessionDb.getAppSessionByProviderSession(sessionId);
    const label = appSession?.title || appSession?.summary;
    if (label && label.trim().length > 0) {
      return label.trim();
    }
  } catch {
    // DB lookup failed — fall back to project name
  }
  return projectName;
}

/**
 * Query app_sessions for cost and duration data.
 */
function getSessionMetrics(sessionId: string): { costUsd?: number; durationMs?: number } {
  try {
    const appSession = appSessionDb.getAppSessionByProviderSession(sessionId);
    if (!appSession) return {};
    const costUsd = appSession.cost_usd > 0 ? appSession.cost_usd : undefined;
    const createdAt = appSession.created_at ? new Date(appSession.created_at + 'Z').getTime() : 0;
    const durationMs = createdAt > 0 ? Date.now() - createdAt : undefined;
    return { costUsd, durationMs };
  } catch {
    return {};
  }
}

// ========================
// Public notification triggers
// ========================

function notifyPermissionRequest(
  sessionId: string,
  projectPath: string,
  toolName: string,
  toolInput?: string,
  requestId?: string
): void {
  const event: NotificationEvent = {
    type: 'permission_request',
    sessionTitle: getSessionTitle(sessionId, projectPath),
    projectName: projectPath.split('/').pop() || projectPath,
    timestamp: new Date(),
    toolName,
    toolInput,
  };
  // Every permission request is a blocking wait_input — never dedup
  trySendEvent(event, sessionId, true).catch(() => {});

  // If Stream is enabled and we have a requestId, send an interactive card via Stream only.
  // Skip for AskUserQuestion — notifyAskUserQuestion() already sends a dedicated card.
  // Do NOT fall back to webhook here — webhook already got a text notification from trySendEvent above.
  if (requestId && toolName !== 'AskUserQuestion') {
    const streamConfig = resolveStreamConfig();
    if (streamConfig && streamConfig.events.permission_card) {
      sendDingTalkCard(null, {
        requestId,
        sessionTitle: event.sessionTitle,
        projectName: event.projectName,
        toolName,
        toolInput,
        type: 'permission',
      }).catch((err) => {
        log.warn('Failed to send permission card', { err });
      });
    }
  }
}

function notifyAskUserQuestion(
  sessionId: string,
  projectPath: string,
  requestId: string,
  questions: Array<{ question: string; options?: Array<{ label: string; description?: string }> }>
): void {
  // Only send interactive card via Stream — webhook already gets a text notification
  // from notifyPermissionRequest() → trySendEvent() which is always called.
  const streamConfig = resolveStreamConfig();
  if (streamConfig) {
    const sessionTitle = getSessionTitle(sessionId, projectPath);
    const projectName = projectPath.split('/').pop() || projectPath;
    sendDingTalkCard(null, {
      requestId,
      sessionTitle,
      projectName,
      questions,
      type: 'askUser',
    })
      .then((result) => {
        if (!result.success) {
          log.warn('AskUserQuestion card send failed', { error: result.error });
        } else {
          log.info('AskUserQuestion card sent successfully');
        }
      })
      .catch((err) => {
        log.warn('Failed to send AskUserQuestion card', { err });
      });
  }
}

function notifySessionCompleted(sessionId: string, projectPath: string, summary?: string): void {
  const metrics = getSessionMetrics(sessionId);
  const event: NotificationEvent = {
    type: 'session_completed',
    sessionTitle: getSessionTitle(sessionId, projectPath),
    projectName: projectPath.split('/').pop() || projectPath,
    timestamp: new Date(),
    summary,
    ...metrics,
  };
  trySendEvent(event, sessionId).catch(() => {});
}

function notifySessionError(sessionId: string, projectPath: string, error?: string): void {
  const metrics = getSessionMetrics(sessionId);
  const event: NotificationEvent = {
    type: 'session_error',
    sessionTitle: getSessionTitle(sessionId, projectPath),
    projectName: projectPath.split('/').pop() || projectPath,
    timestamp: new Date(),
    error,
    ...metrics,
  };
  trySendEvent(event, sessionId).catch(() => {});
}

/**
 * Send a test notification to verify config.
 */
async function sendTestNotification(
  serverUrl: string | null,
  topic: string,
  authToken: string | null
): Promise<NtfyResult> {
  return sendNotification(
    {
      topic,
      title: 'Claude Code UI',
      message:
        'Notifications are working! You will receive alerts here when sessions need attention.',
      priority: 3,
      tags: ['bell'],
    },
    { serverUrl, authToken }
  );
}

/**
 * Send a test notification to DingTalk to verify config.
 */
async function sendTestDingTalkNotification(config: DingTalkConfig): Promise<DingTalkResult> {
  return sendDingTalkNotification(
    config,
    'Claude Code UI',
    '### 🔔 测试通知\n\n钉钉通知已配置成功！会话需要关注时，您将在此收到提醒。'
  );
}

function notifySystemInfo(opts: {
  ipAddresses: string[];
  oldIpAddresses?: string[];
  port?: number;
}): void {
  const event: NotificationEvent = {
    type: 'system_info',
    sessionTitle: '',
    projectName: '',
    timestamp: new Date(),
    ipAddresses: opts.ipAddresses,
    oldIpAddresses: opts.oldIpAddresses,
    port: opts.port,
  };
  trySendSystemEvent(event);
}

export {
  notifyPermissionRequest,
  notifyAskUserQuestion,
  notifySessionCompleted,
  notifySessionError,
  notifySystemInfo,
  sendTestNotification,
  sendTestDingTalkNotification,
};
export type { NtfyEvents, DingTalkEvents };
