---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-ip-monitor-plan.md
---

# IP Monitor Notification — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Notify the server's local IP address on startup via DingTalk/ntfy, and monitor for changes every 5 minutes.

**Architecture:** New `ip-monitor` service using `os.networkInterfaces()` for local IP detection, integrated into the existing notification system via a new `system_info` event type. Follows the `archive-cleanup.ts` pattern for periodic scheduling.

**Tech Stack:** Node.js `os` module, existing DingTalk/ntfy notification infrastructure.

---

### Task 1: Add `system_info` event type to formatters

**Files:**

- Modify: `server/notifications/formatters.ts`

**Step 1: Extend `NotificationEventType` and `NotificationEvent`**

In `server/notifications/formatters.ts`, change line 8:

```typescript
type NotificationEventType =
  | 'permission_request'
  | 'session_completed'
  | 'session_error'
  | 'system_info';
```

Add new optional fields to the `NotificationEvent` interface (after the existing optional fields, around line 22):

```typescript
  // system_info
  ipAddress?: string;
  oldIpAddress?: string;
  port?: number;
```

**Step 2: Add DingTalk formatter for `system_info`**

Add a new function `formatDingTalkSystemInfo` and update `formatDingTalk` switch.

In `formatDingTalk` (line 108-117), add the new case:

```typescript
function formatDingTalk(event: NotificationEvent): DingTalkFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatDingTalkPermission(event);
    case 'session_completed':
      return formatDingTalkCompleted(event);
    case 'session_error':
      return formatDingTalkError(event);
    case 'system_info':
      return formatDingTalkSystemInfo(event);
  }
}
```

Add the new formatter function after `formatDingTalkError`:

```typescript
function formatDingTalkSystemInfo(event: NotificationEvent): DingTalkFormatted {
  if (event.oldIpAddress) {
    // IP changed
    const lines = [
      '### 🔄 IP 地址变更',
      `**原 IP**: ${event.oldIpAddress}`,
      `**新 IP**: ${event.ipAddress || 'unknown'}`,
    ];
    if (event.port) lines.push(`**端口**: ${event.port}`);
    return {
      title: 'IP 地址变更',
      text: lines.join('\n\n'),
    };
  }
  // Startup
  const lines = ['### 🖥 服务已启动', `**IP**: ${event.ipAddress || 'unknown'}`];
  if (event.port) lines.push(`**端口**: ${event.port}`);
  return {
    title: '服务已启动',
    text: lines.join('\n\n'),
  };
}
```

**Step 3: Add ntfy formatter for `system_info`**

Update `formatNtfy` switch (line 192-201):

```typescript
function formatNtfy(event: NotificationEvent): NtfyFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatNtfyPermission(event);
    case 'session_completed':
      return formatNtfyCompleted(event);
    case 'session_error':
      return formatNtfyError(event);
    case 'system_info':
      return formatNtfySystemInfo(event);
  }
}
```

Add the new formatter after `formatNtfyError`:

```typescript
function formatNtfySystemInfo(event: NotificationEvent): NtfyFormatted {
  if (event.oldIpAddress) {
    return {
      title: 'IP Changed',
      message: `${event.oldIpAddress} → ${event.ipAddress}${event.port ? ` (port ${event.port})` : ''}`,
      priority: 3,
      tags: ['arrows_counterclockwise'],
    };
  }
  return {
    title: 'Server Started',
    message: `IP: ${event.ipAddress}${event.port ? `, Port: ${event.port}` : ''}`,
    priority: 3,
    tags: ['computer'],
  };
}
```

**Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS (no errors related to our changes)

**Step 5: Commit**

```bash
git add server/notifications/formatters.ts
git commit -m "feat: add system_info notification event type with formatters"
```

---

### Task 2: Add `notifySystemInfo` trigger in events.ts

**Files:**

- Modify: `server/notifications/events.ts`
- Modify: `server/notifications/index.ts`

**Step 1: Add `notifySystemInfo` function**

In `server/notifications/events.ts`, add a new public function before the `sendTestNotification` function (before line 268):

```typescript
function notifySystemInfo(opts: { ipAddress: string; oldIpAddress?: string; port?: number }): void {
  const event: NotificationEvent = {
    type: 'system_info',
    sessionTitle: '',
    projectName: '',
    timestamp: new Date(),
    ipAddress: opts.ipAddress,
    oldIpAddress: opts.oldIpAddress,
    port: opts.port,
  };
  // System info bypasses event subscription checks — send directly
  trySendSystemEvent(event);
}
```

**Step 2: Add `trySendSystemEvent` helper**

This helper bypasses the per-event subscription check (since `system_info` is not in the events config). Add it after `trySendEvent`:

```typescript
/**
 * Send a system event that bypasses per-event subscription checks.
 * Used for system_info events that should always be sent when the channel is enabled.
 */
async function trySendSystemEvent(event: NotificationEvent): Promise<void> {
  const ntfyConfig = resolveNtfyConfig();
  const dingTalkConfig = resolveDingTalkConfig();

  if (!ntfyConfig && !dingTalkConfig) return;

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
}
```

**Step 3: Export `notifySystemInfo`**

In `server/notifications/events.ts`, add `notifySystemInfo` to the export block:

```typescript
export {
  notifyPermissionRequest,
  notifySessionCompleted,
  notifySessionError,
  notifySystemInfo,
  sendTestNotification,
  sendTestDingTalkNotification,
};
```

In `server/notifications/index.ts`, add the re-export:

```typescript
export {
  notifyPermissionRequest,
  notifySessionCompleted,
  notifySessionError,
  notifySystemInfo,
  sendTestNotification,
  sendTestDingTalkNotification,
} from '@server/notifications/events';
```

**Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

**Step 5: Commit**

```bash
git add server/notifications/events.ts server/notifications/index.ts
git commit -m "feat: add notifySystemInfo trigger with system event bypass"
```

---

### Task 3: Create `ip-monitor.ts` service

**Files:**

- Create: `server/services/ip-monitor.ts`

**Step 1: Implement the service**

Create `server/services/ip-monitor.ts`:

```typescript
/**
 * IP Monitor Service.
 * Detects local IP address on startup and monitors for changes.
 * Sends notifications via DingTalk/ntfy when IP changes.
 */

import os from 'os';

import { notifySystemInfo } from '@server/notifications';

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

let monitorTimer: ReturnType<typeof setInterval> | null = null;
let lastKnownIp: string | null = null;
let serverPort: number | undefined;

/**
 * Get the first non-loopback IPv4 address.
 */
function getLocalIpAddress(): string | null {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const addrs = interfaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

function checkIpChange(): void {
  const currentIp = getLocalIpAddress();
  if (!currentIp) return;

  if (lastKnownIp && currentIp !== lastKnownIp) {
    console.log(`[IP Monitor] IP changed: ${lastKnownIp} → ${currentIp}`);
    notifySystemInfo({
      ipAddress: currentIp,
      oldIpAddress: lastKnownIp,
      port: serverPort,
    });
    lastKnownIp = currentIp;
  }
}

export function startIpMonitor(port?: number): void {
  serverPort = port;
  const ip = getLocalIpAddress();

  if (ip) {
    lastKnownIp = ip;
    console.log(`[IP Monitor] Local IP: ${ip}`);
    notifySystemInfo({ ipAddress: ip, port: serverPort });
  } else {
    console.log('[IP Monitor] No local IPv4 address found');
  }

  monitorTimer = setInterval(checkIpChange, CHECK_INTERVAL_MS);
  monitorTimer.unref();
}

export function stopIpMonitor(): void {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}
```

**Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

**Step 3: Commit**

```bash
git add server/services/ip-monitor.ts
git commit -m "feat: add IP monitor service with startup and change detection"
```

---

### Task 4: Wire up IP monitor in server startup

**Files:**

- Modify: `server/index.ts`

**Step 1: Import and call `startIpMonitor`**

Add import at the top of `server/index.ts` (after the `archive-cleanup` import, line 52):

```typescript
import { startIpMonitor } from '@server/services/ip-monitor';
```

Add call after `startArchiveCleanup()` (after line 104):

```typescript
// Start IP monitor — notify IP on startup, check for changes every 5 min
startIpMonitor(PORT);
```

**Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

**Step 3: Run the full quality check**

Run: `npm run check`
Expected: PASS

**Step 4: Commit**

```bash
git add server/index.ts
git commit -m "feat: wire up IP monitor service on server startup"
```

---

### Task 5: Manual test

**Step 1: Start dev server**

Run: `npm run dev:start`

**Step 2: Check logs for IP notification**

Look for `[IP Monitor] Local IP: X.X.X.X` in stdout.

**Step 3: Verify DingTalk notification**

Check DingTalk for the startup notification showing IP and port.

**Step 4: Stop dev server**

Run: `npm run dev:stop`
