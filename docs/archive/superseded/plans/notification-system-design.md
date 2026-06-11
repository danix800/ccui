---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/notification-system-design.md
---

# Notification System Design

## Current State (as of 2026-04-03)

### Architecture

```
Trigger Points                    Event Layer                  Channels
─────────────────                ───────────                  ────────
tool-executor.ts:419  ──┐
  (permission_request)   │
                         ├──→ events.ts              ──┬──→ ntfy (plain text)
message-loop.ts:575  ──┤    trySendEvent()            │
  (session_completed)    │    - dedup (5 min)           ├──→ DingTalk (Markdown)
                         │    - config resolution       │
message-loop.ts:608  ──┤    - parallel dispatch        └──→ (future channels)
  (session_error)        │
                         │
ws-shell-utils.ts:265 ──┤  (shell session completed)
ws-shell-utils.ts:267 ──┘  (shell session error)
```

### Event Types

| Event                | Trigger                                                       | Dedup Key            | Priority    |
| -------------------- | ------------------------------------------------------------- | -------------------- | ----------- |
| `permission_request` | Tool needs user approval (Write, Bash, AskUserQuestion, etc.) | `sessionId:toolName` | 4 (high)    |
| `session_completed`  | SDK or shell session finishes normally                        | `sessionId`          | 3 (default) |
| `session_error`      | SDK or shell session exits with error                         | `sessionId`          | 4 (high)    |

### Channels

| Channel      | Format                               | Config Storage        | Status      |
| ------------ | ------------------------------------ | --------------------- | ----------- |
| **Browser**  | Web Notification API                 | localStorage          | Implemented |
| **ntfy**     | Plain text + tags + priority         | DB `users.ntfy_*`     | Implemented |
| **DingTalk** | Markdown + HmacSHA256 signed webhook | DB `users.dingtalk_*` | Implemented |

### Message Format (Current)

All channels share the same `title + message` text. DingTalk supports Markdown but this is not utilized for event notifications (only for test notifications).

**permission_request:**

```
Title: {sessionTitle} — needs approval
Body:  Waiting for you to approve: {toolName}
```

**session_completed:**

```
Title: {sessionTitle}
Body:  {projectName} done — {summary}
```

**session_error:**

```
Title: {sessionTitle}
Body:  {projectName} hit an error — {error}
```

### Dedup Logic

- Key: `{eventType}:{dedupKey}` → timestamp
- Window: 5 minutes
- Cleanup: triggered when map exceeds 500 entries
- `permission_request` uses `sessionId:toolName` as dedupKey (allows different tools to each notify)
- `session_completed` / `session_error` use `sessionId` as dedupKey

### Known Issues (Fixed)

1. ~~Persistent queries (UI sessions) didn't trigger `session_completed`/`session_error`~~ — Fixed: added notify calls to isPersistent branch
2. ~~`permission_request` dedup was per-session, so AskUserQuestion after Write was silently dropped~~ — Fixed: dedup key now includes toolName
3. ~~Test notification required saving config first~~ — Fixed: test endpoints accept config from request body

---

## Improvement Plan

### Phase 1: DingTalk Markdown Templates

**Goal:** Utilize DingTalk's Markdown rendering for richer, more informative notifications.

**Current:** All channels share the same plain text `title + message`.

**Target:** Channel-specific formatters that produce optimized output per channel.

```
events.ts (trigger)
  │
  ├──→ formatForNtfy(event)     → plain text + tags + priority
  └──→ formatForDingTalk(event) → Markdown with structured fields
```

**DingTalk Markdown examples:**

Permission Request:

```markdown
### ⚠️ 需要审批

**项目**: my-project
**会话**: fix-login-bug
**工具**: Bash — `rm -rf dist/`
**时间**: 2026-04-03 10:30
```

Session Completed:

```markdown
### ✅ 会话完成

**项目**: my-project
**会话**: fix-login-bug
**摘要**: Implemented user auth with JWT tokens
**时间**: 2026-04-03 10:35
```

Session Error:

```markdown
### ❌ 会话出错

**项目**: my-project
**会话**: fix-login-bug
**错误**: Process exited with code 1
**时间**: 2026-04-03 10:40
```

**Implementation:**

- New file: `server/notifications/formatters.ts`
- `formatNtfy(event: NotificationEvent): { title, message, priority, tags }`
- `formatDingTalk(event: NotificationEvent): { title, text }`
- `events.ts` passes structured event data to formatters instead of pre-formatted strings

**Effort:** Small — cosmetic improvement, no new triggers needed.

### Phase 2: Cost Threshold Alerts

**Goal:** Alert when token spending exceeds user-defined thresholds.

**Why:** Multi-session parallel development can accumulate significant costs quickly. Users need early warning before budgets are exceeded.

**Data source:** `token_usage_daily` table already tracks per-day, per-model, per-project costs. `app_sessions` table has per-session cost.

**New event type:** `cost_threshold`

**Configuration (new DB columns on users table):**

```
cost_alert_session_threshold  REAL  -- e.g. 5.00 (dollars per session)
cost_alert_daily_threshold    REAL  -- e.g. 50.00 (dollars per day)
cost_alert_enabled            INTEGER DEFAULT 0
```

**Trigger points:**

- `message-loop.ts` — after updating token usage, check cumulative session cost
- Periodic check (every N minutes) — query `token_usage_daily` for daily aggregate

**Dedup:** `cost_threshold:{sessionId|daily}` with a longer window (e.g. 30 min) to avoid repeated alerts.

**Message example (DingTalk):**

```markdown
### 💰 费用提醒

**类型**: 单会话超阈值
**会话**: fix-login-bug
**已消耗**: $7.23 / $5.00 阈值
**模型**: claude-opus-4-6
```

**Effort:** Medium — needs new config UI, threshold checking logic, and a periodic checker for daily aggregates.

### Phase 3: Session Idle Detection

**Goal:** Detect and alert when a session appears stuck (e.g. waiting for permission while the user is away).

**Trigger logic:**

- Session status is `waiting_input` for longer than N minutes (configurable, default 10 min)
- Periodic check via `setInterval` in the server

**New event type:** `session_idle`

**Configuration:**

```
idle_alert_minutes  INTEGER DEFAULT 10
idle_alert_enabled  INTEGER DEFAULT 0
```

**Implementation:**

- Timer in `server/index.ts` or a dedicated `server/notifications/idle-checker.ts`
- Every 60 seconds, scan active sessions for `waiting_input` status
- If `waiting_input` duration > threshold, fire `session_idle` notification
- Dedup: `session_idle:{sessionId}` with window = threshold minutes

**Message example:**

```markdown
### ⏰ 会话等待中

**项目**: my-project
**会话**: fix-login-bug
**状态**: 等待审批已 15 分钟
**工具**: Bash — `npm install`
```

**Effort:** Medium — needs a background timer, session status duration tracking, and config UI.

### Phase 4: Daily Summary

**Goal:** Scheduled daily digest summarizing usage, costs, and session outcomes.

**Trigger:** Cron-like timer (e.g. every day at 9:00 AM local time, or configurable).

**Data sources:**

- `token_usage_daily` — cost and token counts
- `app_sessions` — session counts, statuses
- `archived_sessions` — completed session details

**New event type:** `daily_summary` (no dedup needed — fires once per schedule).

**Message example:**

```markdown
### 📊 每日摘要 (2026-04-03)

**会话**: 12 完成 / 2 出错 / 1 活跃
**Token**: 1.2M input / 450K output
**费用**: $23.45
**Top 项目**: my-project ($15.20), api-service ($8.25)
```

**Effort:** Large — needs scheduler, aggregation queries, and rich formatting.

---

## Priority & Dependencies

```
Phase 1 (Templates)      ← no dependency, start anytime
Phase 2 (Cost Alerts)    ← depends on Phase 1 (use formatters)
Phase 3 (Idle Detection) ← depends on Phase 1 (use formatters)
Phase 4 (Daily Summary)  ← depends on Phase 1 + Phase 2/3 patterns
```

Recommended order: **1 → 2 → 3 → 4**

Phase 1 is the foundation — once channel-specific formatters exist, all subsequent phases reuse them. Phase 2 has the highest practical value for cost control. Phase 3 catches stuck sessions. Phase 4 is nice-to-have.
