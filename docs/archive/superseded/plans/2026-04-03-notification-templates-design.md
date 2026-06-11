---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-notification-templates-design.md
---

# Notification Templates Design

## Context

Notification messages are currently hardcoded plain-text strings shared across all channels. DingTalk supports Markdown but this is not utilized. This design introduces channel-specific template rendering with richer contextual data.

## Decisions

- **Language**: DingTalk templates fixed Chinese; ntfy templates fixed English
- **No i18n library**: Template count is small (3 events × 2 channels), TypeScript template strings suffice
- **Channel separation**: DingTalk renders Markdown; ntfy renders plain text + tags + priority

## Data Context

Available data at notification time:

| Field          | Source                                                     | Events                           |
| -------------- | ---------------------------------------------------------- | -------------------------------- |
| `sessionTitle` | `app_sessions.title \|\| summary`, fallback to folder name | All                              |
| `projectName`  | `projectPath.split('/').pop()`                             | All                              |
| `toolName`     | Passed by caller                                           | permission_request               |
| `toolInput`    | Passed by caller (**new**)                                 | permission_request               |
| `summary`      | Passed by caller                                           | session_completed                |
| `error`        | Passed by caller                                           | session_error                    |
| `costUsd`      | `app_sessions.cost_usd` (**new lookup**)                   | session_completed, session_error |
| `durationMs`   | `Date.now() - app_sessions.created_at` (**new calc**)      | session_completed, session_error |
| `timestamp`    | `new Date()`                                               | All                              |

## DingTalk Markdown Templates

### permission_request

```markdown
### ⚠️ 需要审批

**会话**: fix-login-bug
**项目**: my-project
**工具**: Bash
**内容**: `npm run build`
```

- `toolInput` truncated at 80 chars with `...`
- If `toolInput` is empty or non-string, show tool name only (omit **内容** line)

### session_completed

```markdown
### ✅ 会话完成

**会话**: fix-login-bug
**项目**: my-project
**耗时**: 3 分 25 秒
**费用**: $1.23
```

- If `summary` is available, append: `**摘要**: ...`
- If `costUsd` is 0 or unavailable, omit **费用** line
- Duration formatting:
  - `< 60s` → `X 秒`
  - `< 1h` → `X 分 Y 秒`
  - `≥ 1h` → `X 小时 Y 分`

### session_error

```markdown
### ❌ 会话出错

**会话**: fix-login-bug
**项目**: my-project
**耗时**: 1 分 12 秒
**费用**: $0.45
**错误**: Process exited with code 1
```

- `error` truncated at 200 chars

## ntfy Templates

Plain text, English. Adds cost/duration to existing format:

| Event              | title                             | message                                               |
| ------------------ | --------------------------------- | ----------------------------------------------------- |
| permission_request | `{sessionTitle} — needs approval` | `Approve: {toolName} — {toolInput truncated}`         |
| session_completed  | `{sessionTitle}`                  | `Done in {duration} · ${cost}`                        |
| session_error      | `{sessionTitle}`                  | `Error after {duration} · ${cost}: {error truncated}` |

## Code Structure

```
server/notifications/
├── formatters.ts   # NEW — template rendering
│   ├── formatDingTalk(event) → { title, text }
│   ├── formatNtfy(event) → { title, message, priority, tags }
│   ├── formatDuration(ms) → string
│   └── extractToolInputSummary(toolName, input) → string
├── events.ts       # MODIFY — build NotificationEvent, call formatters
├── dingtalk.ts     # unchanged
├── ntfy.ts         # unchanged
└── index.ts        # unchanged
```

### NotificationEvent Interface

```typescript
interface NotificationEvent {
  type: 'permission_request' | 'session_completed' | 'session_error';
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
```

## Caller Changes

### tool-executor.ts

Pass `toolInput` to `notifyPermissionRequest`:

```typescript
const inputSummary = extractToolInputSummary(safeToolName, input);
notifyPermissionRequest(currentSessionId, cwd, safeToolName, inputSummary);
```

`extractToolInputSummary` logic:

- `Bash` → `input.command`
- `Write` / `Edit` / `Read` → `input.file_path`
- Others → `JSON.stringify(input)` truncated

### events.ts

`notifySessionCompleted` / `notifySessionError` signatures unchanged. Internally query `app_sessions` for `cost_usd` and `created_at` to compute cost and duration.
