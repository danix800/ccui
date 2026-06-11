---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/knowledge-store/improve/archaeology-api-round2.md
---

# Archaeology API Improvements — Round 2

## Background

Round 1 improvements (empty-content filtering, pagination, stats, topic) were implemented and verified through a live extraction of session `319e793c` (904 raw → 250 filtered messages, 7 entries extracted). Two issues emerged:

1. **MCP 工具未透传新字段** — REST API 已返回 `topic`、`stats`、`hasMore`、`filteredTotal` 等字段，但 `mcp-server/server.py` 的格式化逻辑没有输出这些字段，MCP 工具也不支持 `limit`/`offset` 参数。Agent 通过 MCP 工具无法使用分页和统计功能。
2. **进度追踪泄露底层存储细节** — `processed_up_to` 直接暴露了 JSONL 原始行号。API 调用方不应该知道底层有多少行 JSONL、跳过了多少噪音行。进度无法中途保存，只能全部扫完后一次性标记。

## Improvement 1: MCP 工具透传新字段

### 1.1 `archaeology_get_pending_sessions` 输出 topic

**文件**: `mcp-server/server.py`

**现状**: 格式化字符串只包含 `sessionId`、`unprocessed`、`total`、`processed`。

**改为**: 每条 session 追加 `topic` 行（如果非空）。

**示例输出**:

```
- Session 80457457: 626 unprocessed (total: 626, processed: 0)
  Topic: Search the codebase for anything related to "Stream closed"...
```

### 1.2 `archaeology_get_unprocessed_messages` 输出 stats 和分页信息

**文件**: `mcp-server/server.py`

**现状**: 格式化只包含消息列表。

**改为**: 头部追加统计摘要和分页状态。

**示例输出**:

```
Stats: 63 user, 187 assistant, 162392 chars, avg 650 chars/msg
Showing 1-50 of 250 filtered messages (hasMore: true)

[user] 分析/探索以下使用场景...
[assistant] ## MCP 协作/通信工具分析...
```

### 1.3 MCP 工具参数加 `limit`/`offset`

**文件**: `mcp-server/server.py`

**工具**: `archaeology_get_unprocessed_messages`

**新增参数**:

- `limit` (int, optional) — 最多返回多少条消息
- `offset` (int, optional) — 从过滤后的第几条开始

透传到 REST API query string: `?limit={limit}&offset={offset}`

## Improvement 2: 消息 cursor 与进度追踪

### 问题

`processed_up_to` 是 JSONL 原始行号，属于底层存储细节。调用方被迫理解这个内部概念，且无法中途保存进度——必须扫完全部消息后才能调 `mark_processed`。

### 方案

将原始行号封装为不透明的 `cursor`，每条消息自带，调用方只需透传。

### 2.1 REST 端点：每条消息附加 cursor

**文件**: `server/routes/internal/archaeology.ts`

**端点**: `GET /knowledge/archaeology/sessions/:sessionId/unprocessed`

在过滤/转换消息时，保留原始数组下标，计算 cursor:

```typescript
const allFiltered = (result.messages as RawMessage[])
  .map((m, i) => ({ raw: m, rawIndex: baseOffset + i }))   // 标记原始索引
  .filter(({ raw }) => /* conversation type filter */)
  .map(({ raw, rawIndex }) => ({
    cursor: rawIndex + 1,  // 下次应从此位置继续
    role: ...,
    content: ...,
    timestamp: ...,
    uuid: ...,
  }))
  .filter((m) => m.content.trim() !== '');
```

`cursor` 语义：如果从这条消息的 cursor 开始读取，会跳过这条及之前的所有原始行。调用方不需要理解其内部含义。

### 2.2 REST 端点：mark_processed 使用 cursor

**文件**: `server/routes/internal/archaeology.ts`

**端点**: `POST /knowledge/archaeology/sessions/:sessionId/mark-processed`

请求体字段 `processedUpTo` 改名为 `cursor`（保持向后兼容：接受两者，优先 `cursor`）。

```typescript
const cursor = req.body.cursor ?? req.body.processedUpTo;
```

### 2.3 MCP 工具同步

**文件**: `mcp-server/server.py`

**工具**: `archaeology_mark_processed`

参数 `processed_up_to` 改名为 `cursor`，描述改为"Pass the cursor value from the last processed message"。

### 2.4 响应字段调整

`unprocessed` 端点响应中 `processedUpTo` 改名为 `cursor`，表示当前起始位置（不变的值，只是改名）。

## Implementation Order

1. REST 端点：消息加 cursor 字段 + mark_processed 兼容 cursor 参数
2. MCP 工具：透传新字段 + 加分页参数 + cursor 改名
