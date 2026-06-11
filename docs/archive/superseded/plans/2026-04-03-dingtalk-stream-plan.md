---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-dingtalk-stream-plan.md
---

# DingTalk Stream Interactive Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade DingTalk integration from one-way webhook notifications to bidirectional Stream mode with interactive cards, enabling permission approval and AskUserQuestion responses directly in DingTalk group chats.

**Architecture:** Add a persistent WebSocket connection to DingTalk via the `dingtalk-stream` SDK alongside the existing webhook. When a permission request or AskUserQuestion event fires, send an interactive card to the DingTalk group. When the user clicks a button on the card, the Stream callback calls `resolveToolApproval()` to unblock the Claude SDK — the same mechanism the web UI uses.

**Tech Stack:** `dingtalk-stream` npm package, DingTalk Interactive Card API, existing Express + SQLite backend

**Design Doc:** `docs/plans/2026-04-03-dingtalk-stream-interactive-design.md`

---

### Task 1: Install `dingtalk-stream` dependency

**Files:**

- Modify: `package.json`

**Step 1: Install the package**

Run:

```bash
npm install dingtalk-stream
```

**Step 2: Verify installation**

Run:

```bash
node -e "const { DWClient } = require('dingtalk-stream'); console.log('OK:', typeof DWClient)"
```

Expected: `OK: function`

**Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "feat: add dingtalk-stream dependency for bidirectional DingTalk communication"
```

---

### Task 2: Database migration — add Stream config columns

**Files:**

- Modify: `server/database/connection.ts` (after line 444, the existing DingTalk migration block)
- Modify: `server/database/users.ts` (add new interface fields and DB functions)

**Step 1: Add migration in `server/database/connection.ts`**

After the existing DingTalk migration block (line 444), add a new block:

```typescript
// Migration: Add DingTalk Stream columns to users table
{
  const userCols3 = db.pragma('table_info(users)') as ColumnInfo[];
  const userColNames3 = userCols3.map((col) => col.name);
  if (!userColNames3.includes('dingtalk_app_key')) {
    console.log('Running migration: Adding DingTalk Stream columns to users');
    db.exec(`
      ALTER TABLE users ADD COLUMN dingtalk_app_key TEXT;
      ALTER TABLE users ADD COLUMN dingtalk_app_secret TEXT;
      ALTER TABLE users ADD COLUMN dingtalk_stream_enabled INTEGER DEFAULT 0;
    `);
  }
}
```

**Step 2: Update `DingTalkConfig` interface in `server/database/users.ts`**

Change the existing `DingTalkConfig` interface (lines 43-48) to include the new fields:

```typescript
interface DingTalkConfig {
  dingtalk_webhook_url?: string | null;
  dingtalk_secret?: string | null;
  dingtalk_events?: string | null;
  dingtalk_enabled?: number | null;
  dingtalk_app_key?: string | null;
  dingtalk_app_secret?: string | null;
  dingtalk_stream_enabled?: number | null;
}
```

**Step 3: Add new DB functions in `server/database/users.ts`**

Add these functions inside the `userDb` object, after `updateDingTalkEnabled` (line 194):

```typescript
getDingTalkStreamConfig: (userId: number): DingTalkConfig | undefined => {
  const row = db
    .prepare(
      'SELECT dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled FROM users WHERE id = ?'
    )
    .get(userId) as DingTalkConfig | undefined;
  return row;
},

updateDingTalkStreamConfig: (
  userId: number,
  appKey: string | null,
  appSecret: string | null,
): void => {
  const stmt = db.prepare(
    'UPDATE users SET dingtalk_app_key = ?, dingtalk_app_secret = ? WHERE id = ?'
  );
  stmt.run(appKey, appSecret, userId);
},

updateDingTalkStreamEnabled: (userId: number, enabled: boolean): void => {
  db.prepare('UPDATE users SET dingtalk_stream_enabled = ? WHERE id = ?').run(enabled ? 1 : 0, userId);
},

getFirstDingTalkStreamConfig: (): (DingTalkConfig & { id: number }) | undefined => {
  const row = db
    .prepare(
      'SELECT id, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled FROM users WHERE is_active = 1 LIMIT 1'
    )
    .get() as (DingTalkConfig & { id: number }) | undefined;
  return row;
},
```

**Step 4: Update `getDingTalkConfig` and `getFirstDingTalkConfig`**

These existing functions should also SELECT the new columns so we can check stream config alongside webhook config. Update the SQL in `getDingTalkConfig` (line 164) and `getFirstDingTalkConfig` (line 186):

```sql
-- getDingTalkConfig
SELECT dingtalk_webhook_url, dingtalk_secret, dingtalk_events, dingtalk_enabled, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled FROM users WHERE id = ?

-- getFirstDingTalkConfig
SELECT id, dingtalk_webhook_url, dingtalk_secret, dingtalk_events, dingtalk_enabled, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled FROM users WHERE is_active = 1 LIMIT 1
```

**Step 5: Run typecheck**

Run: `npm run typecheck`
Expected: No new errors

**Step 6: Commit**

```bash
git add server/database/connection.ts server/database/users.ts
git commit -m "feat: add database migration for DingTalk Stream config columns"
```

---

### Task 3: Stream client module — `server/notifications/stream-client.ts`

This module manages the DingTalk Stream WebSocket connection lifecycle.

**Files:**

- Create: `server/notifications/stream-client.ts`

**Step 1: Create the Stream client module**

```typescript
/**
 * DingTalk Stream client manager.
 * Maintains a persistent WebSocket connection to DingTalk via dingtalk-stream SDK.
 * Used for bidirectional communication: receiving @bot messages and card callbacks.
 */

import { DWClient, TOPIC_ROBOT, EventAck } from 'dingtalk-stream';

import { handleCardCallback, handleRobotMessage } from '@server/notifications/stream-handlers';

let client: DWClient | null = null;
let connected = false;

interface StreamConfig {
  appKey: string;
  appSecret: string;
}

/**
 * Start the DingTalk Stream connection.
 * Idempotent — stops any existing connection first.
 */
function startStream(config: StreamConfig): void {
  stopStream();

  try {
    client = new DWClient({
      clientId: config.appKey,
      clientSecret: config.appSecret,
      debug: false,
    });

    // Register robot message callback (@bot messages)
    client.registerCallbackListener(TOPIC_ROBOT, async (res) => {
      try {
        await handleRobotMessage(res, client!);
      } catch (err) {
        console.warn('[WARN] Stream robot message handler error:', err);
      }
      // Must acknowledge to prevent re-delivery
      client!.socketCallBackResponse(res.headers.messageId, { status: 'OK' });
    });

    // Register all event listeners (card callbacks come through here)
    client.registerAllEventListener((message) => {
      try {
        handleCardCallback(message);
      } catch (err) {
        console.warn('[WARN] Stream event handler error:', err);
      }
      return { status: EventAck.SUCCESS };
    });

    client.connect();
    connected = true;
    console.log('[OK] DingTalk Stream connected');
  } catch (err) {
    console.warn('[WARN] DingTalk Stream connection failed:', err);
    connected = false;
    client = null;
  }
}

/**
 * Stop the DingTalk Stream connection.
 */
function stopStream(): void {
  if (client) {
    try {
      client.disconnect();
    } catch {
      // ignore disconnect errors
    }
    client = null;
    connected = false;
    console.log('[INFO] DingTalk Stream disconnected');
  }
}

/**
 * Check if Stream is currently connected.
 */
function isStreamConnected(): boolean {
  return connected;
}

/**
 * Get the DWClient instance (for sending cards).
 * Returns null if not connected.
 */
function getStreamClient(): DWClient | null {
  return client;
}

export { startStream, stopStream, isStreamConnected, getStreamClient };
export type { StreamConfig };
```

> **Note for implementer:** The `dingtalk-stream` SDK types may not be complete. If TypeScript complains about missing types, the implementer should add a type declaration file at `server/types/dingtalk-stream.d.ts` with appropriate declarations. Check `node_modules/dingtalk-stream/dist/index.d.ts` first to see what's available.

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: May need type adjustments depending on SDK typings. Fix any issues.

**Step 3: Commit**

```bash
git add server/notifications/stream-client.ts
git commit -m "feat: add DingTalk Stream client manager"
```

---

### Task 4: Card templates — `server/notifications/card-templates.ts`

Constructs DingTalk interactive card JSON payloads for permission approval and AskUserQuestion.

**Files:**

- Create: `server/notifications/card-templates.ts`

**Step 1: Research DingTalk card API format**

Before writing code, check the `dingtalk-stream` SDK for card-sending methods. Look at:

- `node_modules/dingtalk-stream/dist/index.d.ts` for available exports
- DingTalk interactive card API documentation

The card will be sent via the DingTalk OpenAPI (not the stream callback). The stream is only for receiving. Cards are sent via REST API using the access token from `client.getAccessToken()`.

DingTalk interactive cards use a specific JSON schema. For the MVP, we'll use **Markdown cards with action buttons** (ActionCard message type) sent via the robot's `sessionWebhook` or the OpenAPI.

**Important design decision:** Since we're using a Stream-mode enterprise robot (not a webhook robot), messages are sent via the DingTalk OpenAPI (`/v1.0/robot/oToMessages/batchSend` or `/v1.0/robot/groupMessages/send`), not via webhook URL. However, for simplicity in the MVP, we can also use the existing webhook URL to send the card message (ActionCard type) — this avoids needing to figure out the conversation/group ID.

**Step 2: Create the card templates module**

```typescript
/**
 * DingTalk interactive card templates for permission approval and AskUserQuestion.
 * Constructs ActionCard message payloads for the webhook API.
 */

import { truncate, extractToolInputSummary } from '@server/notifications/formatters';

interface PermissionCardData {
  requestId: string;
  sessionTitle: string;
  projectName: string;
  toolName: string;
  toolInput?: string;
}

interface AskUserCardData {
  requestId: string;
  sessionTitle: string;
  projectName: string;
  questions: Array<{
    question: string;
    options?: Array<{ label: string; description?: string }>;
  }>;
}

/**
 * Build an ActionCard for permission approval.
 * Shows tool info with Allow/Deny buttons.
 */
function buildPermissionCard(data: PermissionCardData) {
  const inputDisplay = data.toolInput ? `\n\n**内容**: \`${truncate(data.toolInput, 200)}\`` : '';

  const markdown = [
    `### ⚠️ 工具审批`,
    `**会话**: ${truncate(data.sessionTitle, 60)}`,
    `**项目**: ${data.projectName}`,
    `**工具**: ${data.toolName}${inputDisplay}`,
    ``,
    `> 请在钉钉中审批，或在 CCUI 网页中操作`,
  ].join('\n');

  return {
    msgtype: 'actionCard' as const,
    actionCard: {
      title: `⚠️ 工具审批 - ${data.toolName}`,
      text: markdown,
      btnOrientation: '1', // horizontal buttons
      btns: [
        {
          title: '✅ 允许',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=allow:${data.requestId}`,
        },
        {
          title: '❌ 拒绝',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=deny:${data.requestId}`,
        },
      ],
    },
  };
}

/**
 * Build an ActionCard for AskUserQuestion.
 * Shows question with option buttons.
 */
function buildAskUserCard(data: AskUserCardData) {
  const question = data.questions[0]; // MVP: handle first question
  if (!question) return null;

  const lines = [
    `### ❓ AI 需要你的输入`,
    `**会话**: ${truncate(data.sessionTitle, 60)}`,
    `**项目**: ${data.projectName}`,
    ``,
    `**${question.question}**`,
  ];

  if (question.options?.length) {
    lines.push('');
    question.options.forEach((opt, i) => {
      lines.push(`${i + 1}. **${opt.label}**${opt.description ? ` — ${opt.description}` : ''}`);
    });
  }

  lines.push('', '> 请在钉钉中回复选项，或在 CCUI 网页中操作');

  const btns = question.options?.length
    ? question.options.map((opt, i) => ({
        title: opt.label,
        actionURL: `dtmd://dingtalkclient/sendMessage?content=answer:${data.requestId}:${i}`,
      }))
    : [
        {
          title: '📝 回到 CCUI 回答',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=ccui:${data.requestId}`,
        },
      ];

  return {
    msgtype: 'actionCard' as const,
    actionCard: {
      title: `❓ ${truncate(question.question, 40)}`,
      text: lines.join('\n'),
      btnOrientation: '0', // vertical for multiple options
      btns,
    },
  };
}

/**
 * Build a status update card (after approval/denial).
 */
function buildStatusCard(
  originalTitle: string,
  status: 'allowed' | 'denied' | 'answered' | 'expired',
  detail?: string
) {
  const statusMap = {
    allowed: '✅ 已允许',
    denied: '❌ 已拒绝',
    answered: '✅ 已回答',
    expired: '⏰ 已过期',
  };

  const text = detail ? `### ${statusMap[status]}\n\n${detail}` : `### ${statusMap[status]}`;

  return {
    msgtype: 'markdown' as const,
    markdown: {
      title: `${statusMap[status]} - ${originalTitle}`,
      text,
    },
  };
}

export { buildPermissionCard, buildAskUserCard, buildStatusCard };
export type { PermissionCardData, AskUserCardData };
```

> **Note for implementer:** The `truncate` and `extractToolInputSummary` functions need to be exported from `server/notifications/formatters.ts`. Check if they're already exported; if not, add them to the export list.

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: Pass (may need to export helpers from formatters.ts)

**Step 4: Commit**

```bash
git add server/notifications/card-templates.ts
git commit -m "feat: add DingTalk interactive card templates for permission and question cards"
```

---

### Task 5: Stream handlers — `server/notifications/stream-handlers.ts`

Handles incoming Stream callbacks: @bot text messages (allow/deny commands) and card button clicks.

**Files:**

- Create: `server/notifications/stream-handlers.ts`

**Step 1: Create the handlers module**

```typescript
/**
 * DingTalk Stream callback handlers.
 * Processes @bot messages and card action callbacks,
 * then calls resolveToolApproval() to unblock the Claude SDK.
 */

import type { DWClient } from 'dingtalk-stream';

import { resolveToolApproval } from '@server/claude-sdk/permission-approval';

interface StreamMessage {
  headers: Record<string, string>;
  data: string;
}

interface RobotMessageData {
  text?: { content?: string };
  senderStaffId?: string;
  sessionWebhook?: string;
  conversationId?: string;
  msgtype?: string;
}

/**
 * Handle @bot text messages from DingTalk group.
 * Parses commands like:
 *   allow:<requestId>
 *   deny:<requestId>
 *   answer:<requestId>:<optionIndex>
 */
async function handleRobotMessage(message: StreamMessage, client: DWClient): Promise<void> {
  let data: RobotMessageData;
  try {
    data = JSON.parse(message.data) as RobotMessageData;
  } catch {
    console.warn('[WARN] Stream: failed to parse robot message data');
    return;
  }

  const content = data.text?.content?.trim();
  if (!content) return;

  console.log(`[INFO] Stream robot message: "${content}"`);

  // Parse command format: action:requestId[:params]
  const parts = content.split(':');
  const action = parts[0]?.toLowerCase();
  const requestId = parts[1];

  if (!requestId) {
    // Not a command — could be a general @bot message
    await replyToRobot(
      data,
      client,
      '可用命令:\n- allow:<requestId> — 允许工具执行\n- deny:<requestId> — 拒绝工具执行'
    );
    return;
  }

  switch (action) {
    case 'allow':
      resolveToolApproval(requestId, { allow: true });
      await replyToRobot(data, client, `✅ 已允许 (${requestId.slice(0, 8)}...)`);
      break;

    case 'deny':
      resolveToolApproval(requestId, { allow: false, message: 'Denied via DingTalk' });
      await replyToRobot(data, client, `❌ 已拒绝 (${requestId.slice(0, 8)}...)`);
      break;

    case 'answer': {
      const optionIndex = parseInt(parts[2] || '0', 10);
      // The updatedInput format must match what the frontend sends for AskUserQuestion
      resolveToolApproval(requestId, {
        allow: true,
        updatedInput: { selectedOptionIndex: optionIndex, source: 'dingtalk' },
      });
      await replyToRobot(
        data,
        client,
        `✅ 已回答选项 ${optionIndex + 1} (${requestId.slice(0, 8)}...)`
      );
      break;
    }

    default:
      await replyToRobot(data, client, `未知命令: ${action}`);
  }
}

/**
 * Reply to a robot message using the session webhook.
 */
async function replyToRobot(data: RobotMessageData, client: DWClient, text: string): Promise<void> {
  if (!data.sessionWebhook) return;

  try {
    const accessToken = await client.getAccessToken();
    await fetch(data.sessionWebhook, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': accessToken,
      },
      body: JSON.stringify({
        msgtype: 'text',
        text: { content: text },
        at: data.senderStaffId ? { atUserIds: [data.senderStaffId] } : undefined,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn('[WARN] Stream: failed to reply to robot message:', err);
  }
}

/**
 * Handle card action callbacks (button clicks on interactive cards).
 * For MVP, card buttons trigger @bot text messages via dtmd:// deep links,
 * so this handler is a placeholder for future native card callback support.
 */
function handleCardCallback(message: unknown): void {
  // In MVP, card buttons use dtmd://dingtalkclient/sendMessage which
  // routes through handleRobotMessage as a regular @bot text message.
  // This function is reserved for future native interactive card callbacks.
  console.log('[DEBUG] Stream event received:', JSON.stringify(message).slice(0, 200));
}

export { handleRobotMessage, handleCardCallback };
```

> **Note for implementer:** The `dtmd://dingtalkclient/sendMessage` deep link in the ActionCard buttons causes DingTalk to send a text message to the robot when clicked. This means all button clicks flow through `handleRobotMessage()` as text commands. This is the simplest approach that works without needing a separate card callback registration.

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: Pass

**Step 3: Commit**

```bash
git add server/notifications/stream-handlers.ts
git commit -m "feat: add DingTalk Stream callback handlers for permission and question responses"
```

---

### Task 6: Integrate Stream with notification events

Wire the Stream card sending into the existing `notifyPermissionRequest` flow, so when a permission_request event fires, an interactive card is sent to DingTalk (if Stream is enabled).

**Files:**

- Modify: `server/notifications/events.ts`
- Modify: `server/notifications/index.ts`

**Step 1: Add Stream card sending in `events.ts`**

Add a new import at the top of `events.ts`:

```typescript
import { sendDingTalkCard } from '@server/notifications/stream-card-sender';
```

Add a new function `resolveStreamConfig` (after `resolveDingTalkConfig`, around line 125):

```typescript
/**
 * Resolve the first user's DingTalk Stream config.
 * Returns null if Stream is not configured or not enabled.
 */
function resolveStreamConfig(): { appKey: string; appSecret: string } | null {
  const config = userDb.getFirstDingTalkStreamConfig();
  if (!config?.dingtalk_app_key || !config?.dingtalk_app_secret) return null;
  if (!config.dingtalk_stream_enabled) return null;
  return {
    appKey: config.dingtalk_app_key,
    appSecret: config.dingtalk_app_secret,
  };
}
```

Modify `notifyPermissionRequest` to also accept `requestId` and send an interactive card:

```typescript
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

  // If Stream is enabled and we have a requestId, send an interactive card
  if (requestId) {
    const streamConfig = resolveStreamConfig();
    const dingTalkConfig = resolveDingTalkConfig();
    if (streamConfig && dingTalkConfig?.webhookUrl) {
      sendDingTalkCard(dingTalkConfig, {
        requestId,
        sessionTitle: event.sessionTitle,
        projectName: event.projectName,
        toolName,
        toolInput,
        type: 'permission',
      }).catch(() => {});
    }
  }
}
```

**Step 2: Create `server/notifications/stream-card-sender.ts`**

This small module handles sending ActionCard messages via the webhook URL:

```typescript
/**
 * Send DingTalk interactive cards (ActionCard) via webhook.
 * Reuses the existing webhook URL but sends ActionCard instead of Markdown.
 */

import crypto from 'crypto';

import { buildPermissionCard, buildAskUserCard } from '@server/notifications/card-templates';

import type { DingTalkConfig } from '@server/notifications/dingtalk';
import type { PermissionCardData, AskUserCardData } from '@server/notifications/card-templates';

type CardRequest =
  | (PermissionCardData & { type: 'permission' })
  | (AskUserCardData & { type: 'askUser' });

function computeSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(stringToSign);
  return encodeURIComponent(hmac.digest('base64'));
}

/**
 * Send an interactive card to DingTalk via the webhook URL.
 */
async function sendDingTalkCard(
  config: DingTalkConfig,
  data: CardRequest
): Promise<{ success: boolean; error?: string }> {
  let url = config.webhookUrl;

  if (config.secret) {
    const timestamp = Date.now();
    const sign = computeSign(timestamp, config.secret);
    url = `${url}&timestamp=${timestamp}&sign=${sign}`;
  }

  let body: unknown;
  if (data.type === 'permission') {
    body = buildPermissionCard(data);
  } else {
    body = buildAskUserCard(data);
  }

  if (!body) {
    return { success: false, error: 'Failed to build card' };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as { errcode?: number; errmsg?: string };
    if (json.errcode && json.errcode !== 0) {
      return { success: false, error: `DingTalk error ${json.errcode}: ${json.errmsg}` };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    console.warn(`[WARN] DingTalk card send failed: ${msg}`);
    return { success: false, error: msg };
  }
}

export { sendDingTalkCard };
```

**Step 3: Update the call site in `server/claude-sdk/tool-executor.ts`**

The existing call at line 421 needs to pass `requestId`:

```typescript
// Before (line 420-426):
const inputSummary = extractToolInputSummary(safeToolName, input);
notifyPermissionRequest(
  currentSessionId,
  sdkOptions.cwd || process.cwd(),
  safeToolName,
  inputSummary || undefined
);

// After:
const inputSummary = extractToolInputSummary(safeToolName, input);
notifyPermissionRequest(
  currentSessionId,
  sdkOptions.cwd || process.cwd(),
  safeToolName,
  inputSummary || undefined,
  requestId
);
```

**Step 4: Export helpers from `formatters.ts` if not already exported**

Check the export list in `server/notifications/formatters.ts` and ensure `truncate` and `extractToolInputSummary` are exported. If not, add them to the exports.

**Step 5: Update `server/notifications/index.ts`**

Add re-exports for new modules:

```typescript
export { sendDingTalkCard } from '@server/notifications/stream-card-sender';
export { startStream, stopStream, isStreamConnected } from '@server/notifications/stream-client';
```

**Step 6: Run typecheck**

Run: `npm run typecheck`
Expected: Pass

**Step 7: Commit**

```bash
git add server/notifications/events.ts server/notifications/stream-card-sender.ts server/notifications/formatters.ts server/notifications/index.ts server/claude-sdk/tool-executor.ts
git commit -m "feat: integrate Stream interactive cards with permission request notifications"
```

---

### Task 7: AskUserQuestion card integration

Wire AskUserQuestion events to also send interactive cards when Stream is enabled.

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts` (the AskUserQuestion special case in `handleUIPermission`)
- Modify: `server/notifications/events.ts` (add `notifyAskUserQuestion` function)

**Step 1: Add `notifyAskUserQuestion` in `events.ts`**

```typescript
function notifyAskUserQuestion(
  sessionId: string,
  projectPath: string,
  requestId: string,
  questions: Array<{ question: string; options?: Array<{ label: string; description?: string }> }>
): void {
  const streamConfig = resolveStreamConfig();
  const dingTalkConfig = resolveDingTalkConfig();
  if (streamConfig && dingTalkConfig?.webhookUrl) {
    const sessionTitle = getSessionTitle(sessionId, projectPath);
    const projectName = projectPath.split('/').pop() || projectPath;
    sendDingTalkCard(dingTalkConfig, {
      requestId,
      sessionTitle,
      projectName,
      questions,
      type: 'askUser',
    }).catch(() => {});
  }
}
```

Add `notifyAskUserQuestion` to the exports and re-export from `index.ts`.

**Step 2: Call `notifyAskUserQuestion` in `tool-executor.ts`**

In `handleUIPermission`, after the existing `notifyPermissionRequest` block (around line 418-427), add a branch for AskUserQuestion:

```typescript
// Fire push notification for permission request (non-blocking)
if (currentSessionId) {
  if (safeToolName === 'AskUserQuestion') {
    // Send interactive card for AskUserQuestion
    const questions = extractAskUserQuestions(input);
    if (questions.length > 0) {
      notifyAskUserQuestion(
        currentSessionId,
        sdkOptions.cwd || process.cwd(),
        requestId,
        questions
      );
    }
  } else {
    const inputSummary = extractToolInputSummary(safeToolName, input);
    notifyPermissionRequest(
      currentSessionId,
      sdkOptions.cwd || process.cwd(),
      safeToolName,
      inputSummary || undefined,
      requestId
    );
  }
}
```

**Step 3: Add `extractAskUserQuestions` helper in `tool-executor.ts`**

```typescript
/**
 * Extract question data from AskUserQuestion tool input.
 */
function extractAskUserQuestions(
  input: unknown
): Array<{ question: string; options?: Array<{ label: string; description?: string }> }> {
  if (!input || typeof input !== 'object') return [];
  const obj = input as Record<string, unknown>;
  const questions = obj.questions;
  if (!Array.isArray(questions)) return [];
  return questions
    .filter(
      (q): q is Record<string, unknown> =>
        q && typeof q === 'object' && typeof q.question === 'string'
    )
    .map((q) => ({
      question: q.question as string,
      options: Array.isArray(q.options)
        ? q.options
            .filter((o): o is Record<string, unknown> => o && typeof o === 'object')
            .map((o) => ({
              label: String(o.label || ''),
              description: o.description ? String(o.description) : undefined,
            }))
        : undefined,
    }));
}
```

**Step 4: Handle AskUserQuestion response format in `stream-handlers.ts`**

The `answer` command handler needs to construct the correct `updatedInput` format. Check how the frontend sends AskUserQuestion responses by looking at `usePermissions.ts`. The format should match what the frontend sends as `updatedInput` in the `claude-permission-response` WebSocket message.

> **Note for implementer:** You'll need to look at the frontend `usePermissions.ts` or the WebSocket handler to see the exact `updatedInput` structure for AskUserQuestion responses. The current placeholder `{ selectedOptionIndex }` may need to be adjusted.

**Step 5: Run typecheck**

Run: `npm run typecheck`
Expected: Pass

**Step 6: Commit**

```bash
git add server/claude-sdk/tool-executor.ts server/notifications/events.ts server/notifications/index.ts
git commit -m "feat: add AskUserQuestion interactive card support via DingTalk Stream"
```

---

### Task 8: Stream lifecycle — startup and settings integration

Wire the Stream client into the server startup and settings routes.

**Files:**

- Modify: `server/index.ts` (start stream on boot)
- Modify: `server/routes/settings.ts` (add stream config API endpoints)

**Step 1: Add Stream startup in `server/index.ts`**

After `startIpMonitor(PORT)` (line 106), add:

```typescript
import { startStream } from '@server/notifications/stream-client';
import { userDb } from '@server/database/users';

// Start DingTalk Stream if configured
{
  const streamConfig = userDb.getFirstDingTalkStreamConfig();
  if (
    streamConfig?.dingtalk_app_key &&
    streamConfig?.dingtalk_app_secret &&
    streamConfig?.dingtalk_stream_enabled
  ) {
    startStream({
      appKey: streamConfig.dingtalk_app_key,
      appSecret: streamConfig.dingtalk_app_secret,
    });
  }
}
```

**Step 2: Add settings routes in `server/routes/settings.ts`**

Add before the `export default router` (line 442):

```typescript
// ===============================
// DingTalk Stream Settings
// ===============================

// Get DingTalk Stream configuration
router.get('/dingtalk/stream', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const config = userDb.getDingTalkStreamConfig(user.id);
    res.json({
      app_key: config?.dingtalk_app_key || '',
      has_app_secret: !!config?.dingtalk_app_secret,
      stream_enabled: !!config?.dingtalk_stream_enabled,
      connected: isStreamConnected(),
    });
  } catch (error) {
    console.error('Error fetching DingTalk Stream config:', error);
    res.status(500).json({ error: 'Failed to fetch DingTalk Stream configuration' });
  }
});

// Save DingTalk Stream configuration
router.post('/dingtalk/stream', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { app_key, app_secret } = req.body as {
      app_key?: string;
      app_secret?: string | null;
    };

    // If app_secret is undefined, preserve existing
    let secretToSave: string | null;
    if (app_secret === undefined) {
      const existing = userDb.getDingTalkStreamConfig(user.id);
      secretToSave = existing?.dingtalk_app_secret ?? null;
    } else {
      secretToSave = app_secret || null;
    }

    userDb.updateDingTalkStreamConfig(user.id, app_key || null, secretToSave);
    res.json({ success: true });
  } catch (error) {
    console.error('Error saving DingTalk Stream config:', error);
    res.status(500).json({ error: 'Failed to save DingTalk Stream configuration' });
  }
});

// Toggle DingTalk Stream enabled/disabled
router.patch('/dingtalk/stream/enabled', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const { enabled } = req.body as { enabled?: boolean };

    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean' });
      return;
    }

    userDb.updateDingTalkStreamEnabled(user.id, enabled);

    // Start or stop stream based on new state
    if (enabled) {
      const config = userDb.getDingTalkStreamConfig(user.id);
      if (config?.dingtalk_app_key && config?.dingtalk_app_secret) {
        startStream({ appKey: config.dingtalk_app_key, appSecret: config.dingtalk_app_secret });
      }
    } else {
      stopStream();
    }

    res.json({ success: true, enabled, connected: isStreamConnected() });
  } catch (error) {
    console.error('Error toggling DingTalk Stream:', error);
    res.status(500).json({ error: 'Failed to toggle DingTalk Stream' });
  }
});

// Test DingTalk Stream connection
router.post('/dingtalk/stream/test', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = (req as Request & { user: UserInfo }).user;
    const body = req.body as { app_key?: string; app_secret?: string };

    const dbConfig = userDb.getDingTalkStreamConfig(user.id);
    const appKey = body.app_key || dbConfig?.dingtalk_app_key;
    const appSecret = body.app_secret ?? dbConfig?.dingtalk_app_secret ?? null;

    if (!appKey || !appSecret) {
      res.status(400).json({ error: 'AppKey and AppSecret are required' });
      return;
    }

    // Try to connect briefly to verify credentials
    try {
      startStream({ appKey, appSecret });
      // Give it a moment to connect
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const connected = isStreamConnected();
      if (!connected) {
        stopStream();
        res.status(502).json({ error: 'Stream connection failed — check AppKey/AppSecret' });
        return;
      }
      // If not previously enabled, stop the test connection
      if (!dbConfig?.dingtalk_stream_enabled) {
        stopStream();
      }
      res.json({ success: true, message: 'Stream connection successful' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'connection error';
      res.status(502).json({ error: `Stream connection failed: ${msg}` });
    }
  } catch (error) {
    console.error('Error testing DingTalk Stream:', error);
    res.status(500).json({ error: 'Failed to test DingTalk Stream' });
  }
});
```

Add the required import at the top of `settings.ts`:

```typescript
import { startStream, stopStream, isStreamConnected } from '@server/notifications/stream-client';
```

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: Pass

**Step 4: Commit**

```bash
git add server/index.ts server/routes/settings.ts
git commit -m "feat: wire DingTalk Stream lifecycle into server startup and settings API"
```

---

### Task 9: Frontend — DingTalk Stream settings UI

Add the Stream configuration section to the existing DingTalk settings component.

**Files:**

- Modify: `src/features/settings/components/DingTalkSettings.tsx`

**Step 1: Add Stream settings section**

After the existing Action Buttons section (around line 280), add a new section for Stream configuration. Follow the same patterns used in the existing component:

- AppKey input field
- AppSecret input field (password type, with existing-secret placeholder pattern)
- Stream enable toggle
- Connection status indicator (green dot = connected, red = disconnected)
- Test Connection button
- Save button (for stream config)

Use the same `authenticatedFetch` pattern and API endpoints:

- `GET /api/settings/dingtalk/stream`
- `POST /api/settings/dingtalk/stream`
- `PATCH /api/settings/dingtalk/stream/enabled`
- `POST /api/settings/dingtalk/stream/test`

The section should have a divider and heading like "双向交互 (Stream)" to separate it from the webhook notification settings above.

Add new state variables for stream config alongside the existing ones:

```typescript
const [appKey, setAppKey] = useState('');
const [appSecret, setAppSecret] = useState('');
const [hasExistingAppSecret, setHasExistingAppSecret] = useState(false);
const [streamEnabled, setStreamEnabled] = useState(false);
const [streamConnected, setStreamConnected] = useState(false);
const [streamSaveStatus, setStreamSaveStatus] = useState<SaveStatus>('idle');
const [streamTestStatus, setStreamTestStatus] = useState<TestStatus>('idle');
const [streamTestError, setStreamTestError] = useState('');
```

Load stream config in a separate `loadStreamConfig` callback, called from the same `useEffect`.

**Step 2: Run typecheck and lint**

Run: `npm run check`
Expected: Pass

**Step 3: Commit**

```bash
git add src/features/settings/components/DingTalkSettings.tsx
git commit -m "feat: add DingTalk Stream settings UI for bidirectional interaction config"
```

---

### Task 10: Integration testing and final verification

**Step 1: Run full quality checks**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format)

**Step 2: Manual testing checklist**

1. Start the dev server: `npm run dev`
2. Login with test/test1234
3. Go to Settings → DingTalk
4. Verify existing webhook settings still work
5. Verify new Stream section appears below webhook settings
6. Enter test AppKey/AppSecret and click "Test Connection"
7. Enable Stream toggle
8. Verify connection status indicator updates

**Step 3: Test the full flow** (requires a real DingTalk enterprise app)

1. Configure a real AppKey/AppSecret from DingTalk developer console
2. Enable Stream
3. Create a test session that triggers a permission request
4. Verify the ActionCard appears in the DingTalk group
5. Click "Allow" button in DingTalk
6. Verify the permission is approved and the session continues

**Step 4: Final commit if any fixes needed**

```bash
npm run check
git add -A
git commit -m "fix: address integration issues from testing"
```
