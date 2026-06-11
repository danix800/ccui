---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-03-ip-monitor-design.md
---

# IP Monitor Notification Design

## Goal

Notify the server's local IP address via DingTalk/ntfy on startup, and monitor for IP changes periodically.

## Design

### New Service: `server/services/ip-monitor.ts`

- Uses `os.networkInterfaces()` to get local IPv4 addresses (excluding loopback)
- On startup: sends notification with current IP + port
- Every 5 minutes: checks if IP changed, sends notification if so
- Follows `archive-cleanup.ts` pattern (`setInterval` + `.unref()`)
- During development: always runs. Later: restrict to main worktree only via `.git` stat check

### New Event Type: `system_info`

- Added to `NotificationEventType` in `formatters.ts`
- Not gated by per-event subscription (`dingtalk_events` / `ntfy_events`) — always sends if channel is enabled
- Uses `trySendEvent()` with `skipDedup=true`

### Notification Format

**Startup (DingTalk)**:

```
🖥 服务已启动

**IP**: 192.168.x.x
**端口**: 3001
```

**IP Changed (DingTalk)**:

```
🔄 IP 地址变更

**原 IP**: 192.168.x.x
**新 IP**: 192.168.y.y
**端口**: 3001
```

### Files Changed

| File                                 | Change                             |
| ------------------------------------ | ---------------------------------- |
| `server/services/ip-monitor.ts`      | New — IP monitor service           |
| `server/notifications/events.ts`     | Add `notifySystemInfo()`           |
| `server/notifications/formatters.ts` | Add `system_info` formatting       |
| `server/index.ts`                    | Call `startIpMonitor()` on startup |
