---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-session-turn-review-design.md
---

# Session Turn Review Design

## 概述

为 CKS 增加对 session 每轮运行结果的人工评审机制。用户可以在每轮 turn 结束后对结果评价好/差（附理由），评价数据作为 Secretary/Archaeologist agent 的参考信号，影响知识提取的倾向与结果。

## 动机

当前 auto-extract（confidence 0.5-0.6）在 session 完成时自动触发，无法区分哪些 turn 的产出是高质量的、哪些跑偏了。Secretary/Archaeologist agent 在审查或考古时缺乏质量信号，只能盲目处理所有内容。

Turn review 提供**事后**的人工质量标注，让 agent 在提取知识时能跳过低质量 turn、对高质量 turn 深度挖掘。

## 设计原则

- **评价是信号，不是指令** — 不直接触发 confidence 调整，由 agent 决定如何使用
- **不阻塞现有流程** — auto-extract 照常运行，不等待用户评价
- **不回溯已提取条目** — 已提取的条目由 Secretary 来审查处理
- **最小侵入** — 前端利用已有的 `claude-complete` 事件检测 turn 边界

## 数据模型

### 新表 `session_turn_reviews`

```sql
CREATE TABLE IF NOT EXISTS session_turn_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  turn_index INTEGER NOT NULL,      -- 从 0 开始；-1 = 整个 session 的评价
  rating TEXT NOT NULL,              -- 'good' | 'poor'
  reason TEXT,                       -- 用户填写的理由（可选）
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(session_id, turn_index)    -- 每轮只允许一次评价（UPSERT 覆盖）
);
CREATE INDEX IF NOT EXISTS idx_str_session ON session_turn_reviews(session_id);
```

- `turn_index >= 0`：某一轮 turn 的评价
- `turn_index = -1`：整个 session 的整体评价
- UNIQUE 约束确保同一 turn 重复评价时覆盖旧值

## API 设计

### REST API

| 方法   | 路径                                             | 用途                    |
| ------ | ------------------------------------------------ | ----------------------- |
| `POST` | `/api/internal/sessions/:sessionId/turn-reviews` | 提交/更新 turn 评价     |
| `GET`  | `/api/internal/sessions/:sessionId/turn-reviews` | 查询某 session 所有评价 |

#### POST 请求体

```json
{
  "turnIndex": 0,
  "rating": "good",
  "reason": "准确定位了问题根因"
}
```

- `turnIndex`：必填，`-1` 表示整个 session
- `rating`：必填，`"good"` 或 `"poor"`
- `reason`：可选

UPSERT 语义 — 同一 session + turnIndex 重复提交覆盖。

#### GET 响应

```json
{
  "reviews": [
    { "turnIndex": 0, "rating": "good", "reason": "准确定位了问题", "createdAt": "..." },
    { "turnIndex": 1, "rating": "poor", "reason": "方向跑偏", "createdAt": "..." },
    { "turnIndex": -1, "rating": "good", "reason": "整体完成", "createdAt": "..." }
  ]
}
```

### MCP 工具

注册 `get_turn_reviews` MCP 工具供 agent 调用：

```python
# mcp-server/server.py
@mcp.tool()
async def get_turn_reviews(session_id: str) -> str:
    """Get human turn-by-turn reviews for a session.

    Returns quality ratings (good/poor) with optional reasoning for each turn.
    Use this to check quality signals before extracting knowledge from a session.
    Turns rated 'poor' should be skipped or have lower extraction confidence.
    Turns rated 'good' are worth deeper knowledge extraction.

    Args:
        session_id: The session ID to get reviews for
    """
    resp = await http_client.get(f"{api_base}/sessions/{session_id}/turn-reviews")
    reviews = resp.json().get("reviews", [])
    if not reviews:
        return f"No turn reviews found for session {session_id}."
    lines = []
    for r in reviews:
        label = f"Turn {r['turnIndex']}" if r['turnIndex'] >= 0 else "Overall"
        reason = f" — {r['reason']}" if r.get('reason') else ""
        lines.append(f"- [{r['rating'].upper()}] {label}{reason}")
    return "\n".join(lines)
```

Agent 消费方式：

- **Archaeologist**：考古某 session 前先调用 `get_turn_reviews`，"poor" turn 跳过或降低提取 confidence
- **Secretary**：审查已提取知识时，检查其 sourceId 对应 session 的 turn reviews，作为质量判断辅助信号

## 前端设计

### Turn 边界检测

前端监听已有的 `claude-complete` WebSocket 事件（message-loop.ts:455 已广播）。每收到一次事件，`turnIndex` 自增。

```typescript
const [turnIndex, setTurnIndex] = useState(0);

// claude-complete 事件回调中：
setTurnIndex((prev) => prev + 1);
```

同时在该轮最后一条 assistant 消息上标记 `turnEndIndex`：

```typescript
interface AppChatMessage {
  // ... existing fields
  turnEndIndex?: number; // 此消息是第 N 轮 turn 的最后一条
}
```

### TurnReviewCard 组件

在每轮 turn 最后一条 assistant 消息下方插入评价卡片。

#### 折叠态（默认）

```
┌───────────────────────────────────────────┐
│  第 3 轮完成                    👍  👎    │
└───────────────────────────────────────────┘
```

#### 展开态（点击 👍/👎 后）

```
┌───────────────────────────────────────────┐
│  第 3 轮完成                    👍  👎    │
│  ┌───────────────────────────────────┐    │
│  │ 理由（可选）...                    │    │
│  └───────────────────────────────────┘    │
│                             [提交]        │
└───────────────────────────────────────────┘
```

#### 已评价态

```
┌───────────────────────────────────────────┐
│  第 3 轮完成  ✓ 已评价: 好      👍  👎   │
└───────────────────────────────────────────┘
```

#### 交互规则

- 点击 👍/👎 即提交评价（无需等理由）
- 展开理由输入后，填写理由并提交会更新评价
- 已评价可点击切换或取消
- Session 完成时（status === 'completed'），额外显示 `turn_index = -1` 的整体评价卡片

### useTurnReviews Hook

```typescript
function useTurnReviews(sessionId: string | null) {
  // 状态
  const [reviews, setReviews] = useState<TurnReview[]>([]);

  // 加载已有评价
  useEffect(() => {
    fetchReviews(sessionId);
  }, [sessionId]);

  // 提交评价
  const submitReview = (turnIndex: number, rating: 'good' | 'poor', reason?: string) => {
    // POST /api/internal/sessions/:id/turn-reviews
    // 乐观更新 reviews 状态
  };

  return { reviews, submitReview };
}
```

### 插入位置

在 Virtuoso `itemContent` 回调中，渲染 MessageComponent 后检查 `msg.turnEndIndex !== undefined`，追加 `<TurnReviewCard />`。

## i18n

```json
// en/chat.json
{
  "turnReview": {
    "turnComplete": "Turn {{index}} complete",
    "sessionComplete": "Session complete",
    "good": "Good",
    "poor": "Poor",
    "reasonPlaceholder": "Reason (optional)...",
    "submit": "Submit",
    "submitted": "Reviewed"
  }
}
```

```json
// zh-CN/chat.json
{
  "turnReview": {
    "turnComplete": "第 {{index}} 轮完成",
    "sessionComplete": "会话完成",
    "good": "好",
    "poor": "差",
    "reasonPlaceholder": "理由（可选）...",
    "submit": "提交",
    "submitted": "已评价"
  }
}
```

## 实现范围

| 层         | 改动                                       | 文件                                                     |
| ---------- | ------------------------------------------ | -------------------------------------------------------- |
| 数据库     | 新建 `session_turn_reviews` 表             | `server/database/connection.ts`                          |
| Repository | CRUD：upsert / getBySession                | 新文件或扩展 `server/repositories/`                      |
| API        | POST + GET `/sessions/:id/turn-reviews`    | `server/routes/internal/sessions.ts`                     |
| MCP        | 注册 `get_turn_reviews` 工具               | `mcp-server/server.py`                                   |
| 前端状态   | `turnIndex` 计数 + `turnEndIndex` 消息标记 | `ChatInterface.tsx`                                      |
| 组件       | `TurnReviewCard`                           | 新文件 `src/features/chat/components/TurnReviewCard.tsx` |
| Hook       | `useTurnReviews`                           | 新文件 `src/hooks/useTurnReviews.ts`                     |
| i18n       | en + zh-CN 各加 `turnReview` 键            | `chat.json` x2                                           |

## 不在范围内

- Secretary/Archaeologist 提示词中引用 turn review 的具体措辞（独立任务，只需在提示词中加入 `get_turn_reviews` 调用指引）
- 自动提取逻辑的修改（评价不直接影响 auto-extract）
- Knowledge 面板中的 turn review 统计展示（后续可加）
- 回溯调整已提取条目的 confidence（由 Secretary agent 处理）
