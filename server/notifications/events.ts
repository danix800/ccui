/**
 * Notification event definitions and trigger functions.
 * Handles de-duplication and user config resolution.
 */

import { appSessionDb } from '@server/database/app-sessions';
import { userDb } from '@server/database/users';
import { sendDingTalkNotification } from '@server/notifications/dingtalk';
import { sendNotification } from '@server/notifications/ntfy';

import type { DingTalkConfig, DingTalkResult } from '@server/notifications/dingtalk';
import type { NtfyResult } from '@server/notifications/ntfy';

// De-duplication: key = `${eventType}:${sessionId}`, value = timestamp
const recentNotifications = new Map<string, number>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

type NtfyEventType = 'permission_request' | 'session_completed' | 'session_error';

interface NtfyEvents {
  permission_request?: boolean;
  session_completed?: boolean;
  session_error?: boolean;
}

interface DingTalkEvents {
  permission_request?: boolean;
  session_completed?: boolean;
  session_error?: boolean;
}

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
 * Check if an event type is enabled and send notification if so.
 * @param dedupKey — override the default dedup key (`eventType:sessionId`).
 *                   Use a more granular key when the same event type may fire
 *                   multiple times per session (e.g. permission_request).
 */
async function trySendEvent(
  eventType: NtfyEventType,
  sessionId: string,
  title: string,
  message: string,
  priority?: 1 | 2 | 3 | 4 | 5,
  tags?: string[],
  dedupKey?: string
): Promise<void> {
  const key = dedupKey || sessionId;
  if (isDuplicate(eventType, key)) return;

  const ntfyConfig = resolveNtfyConfig();
  const dingTalkConfig = resolveDingTalkConfig();

  // At least one channel must be active to mark sent
  if (!ntfyConfig && !dingTalkConfig) return;
  if (ntfyConfig && !ntfyConfig.events[eventType] && !dingTalkConfig) return;
  if (dingTalkConfig && !dingTalkConfig.events[eventType] && !ntfyConfig) return;
  if (
    ntfyConfig &&
    !ntfyConfig.events[eventType] &&
    dingTalkConfig &&
    !dingTalkConfig.events[eventType]
  )
    return;

  markSent(eventType, key);

  // Fire and forget — never block; send both channels in parallel
  if (ntfyConfig?.events[eventType]) {
    sendNotification(
      { topic: ntfyConfig.topic, title, message, priority, tags },
      { serverUrl: ntfyConfig.serverUrl, authToken: ntfyConfig.authToken }
    ).catch(() => {});
  }

  if (dingTalkConfig?.events[eventType]) {
    sendDingTalkNotification(
      { webhookUrl: dingTalkConfig.webhookUrl, secret: dingTalkConfig.secret },
      title,
      message
    ).catch(() => {});
  }
}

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

// ========================
// Public notification triggers
// ========================

function notifyPermissionRequest(sessionId: string, projectPath: string, toolName: string): void {
  const sessionTitle = getSessionTitle(sessionId, projectPath);
  // Use sessionId:toolName as dedup key so different tools in the same session
  // each get their own notification, but the same tool won't spam within 5 min.
  trySendEvent(
    'permission_request',
    sessionId,
    `${sessionTitle} — needs approval`,
    `Waiting for you to approve: ${toolName}`,
    4, // high priority
    ['warning'],
    `${sessionId}:${toolName}`
  ).catch(() => {});
}

function notifySessionCompleted(sessionId: string, projectPath: string, summary?: string): void {
  const sessionTitle = getSessionTitle(sessionId, projectPath);
  const projectName = projectPath.split('/').pop() || projectPath;
  const message = summary ? `${projectName} done — ${summary}` : `${projectName} has finished.`;
  trySendEvent(
    'session_completed',
    sessionId,
    sessionTitle,
    message,
    3, // default priority
    ['white_check_mark']
  ).catch(() => {});
}

function notifySessionError(sessionId: string, projectPath: string, error?: string): void {
  const sessionTitle = getSessionTitle(sessionId, projectPath);
  const projectName = projectPath.split('/').pop() || projectPath;
  const message = error
    ? `${projectName} hit an error — ${error}`
    : `${projectName} stopped with an error.`;
  trySendEvent(
    'session_error',
    sessionId,
    sessionTitle,
    message,
    4, // high priority
    ['x']
  ).catch(() => {});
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

export {
  notifyPermissionRequest,
  notifySessionCompleted,
  notifySessionError,
  sendTestNotification,
  sendTestDingTalkNotification,
};
export type { NtfyEventType, NtfyEvents, DingTalkEvents };
