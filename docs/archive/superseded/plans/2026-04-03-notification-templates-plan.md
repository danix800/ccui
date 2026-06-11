---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-notification-templates-plan.md
---

# Notification Templates Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace hardcoded notification strings with channel-specific templates (DingTalk Markdown in Chinese, ntfy plain text in English) enriched with cost, duration, and tool input context.

**Architecture:** New `formatters.ts` module provides pure functions that accept a `NotificationEvent` and return channel-specific output. `events.ts` builds the event context (querying `app_sessions` for cost/duration) and delegates formatting. `tool-executor.ts` passes tool input summary to `notifyPermissionRequest`.

**Tech Stack:** TypeScript template strings (no i18n library needed)

---

### Task 1: Create `server/notifications/formatters.ts` with helpers and types

**Files:**

- Create: `server/notifications/formatters.ts`

**Step 1: Create the file with NotificationEvent interface and helper functions**

```typescript
/**
 * Channel-specific notification formatters.
 * DingTalk: Markdown (Chinese). ntfy: plain text (English).
 */

// ─── Types ───────────────────────────────────────────────────────

type NotificationEventType = 'permission_request' | 'session_completed' | 'session_error';

interface NotificationEvent {
  type: NotificationEventType;
  sessionTitle: string;
  projectName: string;
  timestamp: Date;
  // permission_request
  toolName?: string;
  toolInput?: string;
  // session_completed / session_error
  summary?: string;
  error?: string;
  costUsd?: number;
  durationMs?: number;
}

// ─── Helpers ─────────────────────────────────────────────────────

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '...';
}

/**
 * Format a duration in milliseconds to a human-readable Chinese string.
 * < 60s  → "X 秒"
 * < 1h   → "X 分 Y 秒"
 * ≥ 1h   → "X 小时 Y 分"
 */
function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分`;
  }
  const hours = Math.floor(minutes / 60);
  const remainMinutes = minutes % 60;
  return remainMinutes > 0 ? `${hours} 小时 ${remainMinutes} 分` : `${hours} 小时`;
}

/**
 * Format a duration in milliseconds to a human-readable English string.
 * < 60s  → "Xs"
 * < 1h   → "Xm Ys"
 * ≥ 1h   → "Xh Ym"
 */
function formatDurationEn(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainMinutes = minutes % 60;
  return remainMinutes > 0 ? `${hours}h ${remainMinutes}m` : `${hours}h`;
}

/**
 * Extract a human-readable summary from a tool's input object.
 * - Bash → input.command
 * - Write / Edit / Read → input.file_path
 * - Others → JSON.stringify(input) truncated
 */
function extractToolInputSummary(toolName: string, input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const obj = input as Record<string, unknown>;

  switch (toolName) {
    case 'Bash':
      return typeof obj.command === 'string' ? obj.command : '';
    case 'Write':
    case 'Edit':
    case 'Read':
      return typeof obj.file_path === 'string' ? obj.file_path : '';
    default: {
      try {
        return JSON.stringify(input);
      } catch {
        return '';
      }
    }
  }
}

// ─── DingTalk Markdown (Chinese) ─────────────────────────────────

interface DingTalkFormatted {
  title: string;
  text: string;
}

function formatDingTalk(event: NotificationEvent): DingTalkFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatDingTalkPermission(event);
    case 'session_completed':
      return formatDingTalkCompleted(event);
    case 'session_error':
      return formatDingTalkError(event);
  }
}

function formatDingTalkPermission(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ⚠️ 需要审批',
    '',
    `**会话**: ${event.sessionTitle}`,
    `**项目**: ${event.projectName}`,
    `**工具**: ${event.toolName || 'unknown'}`,
  ];

  if (event.toolInput) {
    lines.push(`**内容**: \`${truncate(event.toolInput, 80)}\``);
  }

  return {
    title: `${event.sessionTitle} — 需要审批`,
    text: lines.join('\n'),
  };
}

function formatDingTalkCompleted(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ✅ 会话完成',
    '',
    `**会话**: ${event.sessionTitle}`,
    `**项目**: ${event.projectName}`,
  ];

  if (event.durationMs != null && event.durationMs > 0) {
    lines.push(`**耗时**: ${formatDuration(event.durationMs)}`);
  }
  if (event.costUsd != null && event.costUsd > 0) {
    lines.push(`**费用**: $${event.costUsd.toFixed(2)}`);
  }
  if (event.summary) {
    lines.push(`**摘要**: ${truncate(event.summary, 200)}`);
  }

  return {
    title: event.sessionTitle,
    text: lines.join('\n'),
  };
}

function formatDingTalkError(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ❌ 会话出错',
    '',
    `**会话**: ${event.sessionTitle}`,
    `**项目**: ${event.projectName}`,
  ];

  if (event.durationMs != null && event.durationMs > 0) {
    lines.push(`**耗时**: ${formatDuration(event.durationMs)}`);
  }
  if (event.costUsd != null && event.costUsd > 0) {
    lines.push(`**费用**: $${event.costUsd.toFixed(2)}`);
  }
  if (event.error) {
    lines.push(`**错误**: ${truncate(event.error, 200)}`);
  }

  return {
    title: `${event.sessionTitle} — 出错`,
    text: lines.join('\n'),
  };
}

// ─── ntfy plain text (English) ───────────────────────────────────

interface NtfyFormatted {
  title: string;
  message: string;
  priority: 1 | 2 | 3 | 4 | 5;
  tags: string[];
}

function formatNtfy(event: NotificationEvent): NtfyFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatNtfyPermission(event);
    case 'session_completed':
      return formatNtfyCompleted(event);
    case 'session_error':
      return formatNtfyError(event);
  }
}

function formatNtfyPermission(event: NotificationEvent): NtfyFormatted {
  let message = `Approve: ${event.toolName || 'unknown'}`;
  if (event.toolInput) {
    message += ` — ${truncate(event.toolInput, 80)}`;
  }
  return {
    title: `${event.sessionTitle} — needs approval`,
    message,
    priority: 4,
    tags: ['warning'],
  };
}

function formatNtfyCompleted(event: NotificationEvent): NtfyFormatted {
  const parts: string[] = [];
  if (event.durationMs != null && event.durationMs > 0) {
    parts.push(`Done in ${formatDurationEn(event.durationMs)}`);
  } else {
    parts.push('Done');
  }
  if (event.costUsd != null && event.costUsd > 0) {
    parts.push(`$${event.costUsd.toFixed(2)}`);
  }
  if (event.summary) {
    parts.push(truncate(event.summary, 120));
  }
  return {
    title: event.sessionTitle,
    message: parts.join(' · '),
    priority: 3,
    tags: ['white_check_mark'],
  };
}

function formatNtfyError(event: NotificationEvent): NtfyFormatted {
  const parts: string[] = [];
  if (event.durationMs != null && event.durationMs > 0) {
    parts.push(`Error after ${formatDurationEn(event.durationMs)}`);
  } else {
    parts.push('Error');
  }
  if (event.costUsd != null && event.costUsd > 0) {
    parts.push(`$${event.costUsd.toFixed(2)}`);
  }
  if (event.error) {
    parts.push(truncate(event.error, 120));
  }
  return {
    title: `${event.sessionTitle} — error`,
    message: parts.join(' · '),
    priority: 4,
    tags: ['x'],
  };
}

export {
  formatDingTalk,
  formatNtfy,
  formatDuration,
  formatDurationEn,
  truncate,
  extractToolInputSummary,
};

export type { NotificationEvent, NotificationEventType, DingTalkFormatted, NtfyFormatted };
```

**Step 2: Verify the file compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | grep formatters || echo "No errors in formatters.ts"`

**Step 3: Commit**

```bash
git add server/notifications/formatters.ts
git commit -m "feat: add notification template formatters with DingTalk and ntfy support"
```

---

### Task 2: Refactor `events.ts` to use formatters

**Files:**

- Modify: `server/notifications/events.ts`

**Step 1: Import formatters and build NotificationEvent in each trigger**

The key changes:

1. Import `formatDingTalk`, `formatNtfy`, and `NotificationEvent` from `formatters.ts`
2. Replace `trySendEvent` signature: instead of `(eventType, sessionId, title, message, priority, tags, skipDedup)`, accept `(event: NotificationEvent, skipDedup?: boolean)`
3. In `trySendEvent`, call `formatDingTalk(event)` and `formatNtfy(event)` to produce channel-specific output
4. In `notifyPermissionRequest`: accept `toolInput` param, build `NotificationEvent`
5. In `notifySessionCompleted` / `notifySessionError`: query `app_sessions` for `cost_usd` and `created_at`, compute duration, build `NotificationEvent`

Replace `events.ts` content with:

```typescript
/**
 * Notification event definitions and trigger functions.
 * Handles de-duplication and user config resolution.
 */

import { appSessionDb } from '@server/database/app-sessions';
import { userDb } from '@server/database/users';
import { sendDingTalkNotification } from '@server/notifications/dingtalk';
import { formatDingTalk, formatNtfy } from '@server/notifications/formatters';
import { sendNotification } from '@server/notifications/ntfy';

import type { DingTalkConfig, DingTalkResult } from '@server/notifications/dingtalk';
import type { NotificationEvent, NotificationEventType } from '@server/notifications/formatters';
import type { NtfyResult } from '@server/notifications/ntfy';

// De-duplication: key = `${eventType}:${sessionId}`, value = timestamp
const recentNotifications = new Map<string, number>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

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

  // At least one channel must be active
  if (!ntfyConfig && !dingTalkConfig) return;
  if (ntfyConfig && !ntfyConfig.events[event.type] && !dingTalkConfig) return;
  if (dingTalkConfig && !dingTalkConfig.events[event.type] && !ntfyConfig) return;
  if (
    ntfyConfig &&
    !ntfyConfig.events[event.type] &&
    dingTalkConfig &&
    !dingTalkConfig.events[event.type]
  )
    return;

  if (!skipDedup) markSent(event.type, sessionId);

  // Fire and forget — never block; send both channels in parallel
  if (ntfyConfig?.events[event.type]) {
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

  if (dingTalkConfig?.events[event.type]) {
    const formatted = formatDingTalk(event);
    sendDingTalkNotification(
      { webhookUrl: dingTalkConfig.webhookUrl, secret: dingTalkConfig.secret },
      formatted.title,
      formatted.text
    ).catch(() => {});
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
    const createdAt = appSession.created_at ? new Date(appSession.created_at).getTime() : 0;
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
  toolInput?: string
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

export {
  notifyPermissionRequest,
  notifySessionCompleted,
  notifySessionError,
  sendTestNotification,
  sendTestDingTalkNotification,
};
export type { NotificationEventType as NtfyEventType, NtfyEvents, DingTalkEvents };
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit -p tsconfig.json`

**Step 3: Run lint and format**

Run: `npm run check`

**Step 4: Commit**

```bash
git add server/notifications/events.ts
git commit -m "refactor: use formatters for channel-specific notification rendering"
```

---

### Task 3: Pass tool input from `tool-executor.ts`

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts:417-420`

**Step 1: Import `extractToolInputSummary` and pass it to `notifyPermissionRequest`**

Change `tool-executor.ts` line 417-420 from:

```typescript
// Fire ntfy push notification for permission request (non-blocking)
if (currentSessionId) {
  notifyPermissionRequest(currentSessionId, sdkOptions.cwd || process.cwd(), safeToolName);
}
```

to:

```typescript
// Fire push notification for permission request (non-blocking)
if (currentSessionId) {
  const inputSummary = extractToolInputSummary(safeToolName, input);
  notifyPermissionRequest(
    currentSessionId,
    sdkOptions.cwd || process.cwd(),
    safeToolName,
    inputSummary || undefined
  );
}
```

Add the import at the top of `tool-executor.ts`:

```typescript
import { extractToolInputSummary } from '@server/notifications/formatters';
```

**Step 2: Verify compilation**

Run: `npm run check`

**Step 3: Commit**

```bash
git add server/claude-sdk/tool-executor.ts
git commit -m "feat: pass tool input summary to permission request notifications"
```

---

### Task 4: Final verification and cleanup

**Step 1: Run full quality check**

Run: `npm run check`

**Step 2: Restart dev server and test manually**

```bash
npm run dev:stop && npm run dev:start
```

Test each notification type:

- **DingTalk test button**: Should still send `🔔 测试通知`
- **permission_request**: Create a session, trigger a tool that needs approval → DingTalk should show `⚠️ 需要审批` with tool name and input
- **session_completed**: Let a session finish → DingTalk should show `✅ 会话完成` with duration and cost

**Step 3: Commit any formatting fixes if needed**

```bash
git add -A && git commit -m "chore: formatting fixes"
```
