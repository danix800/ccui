# Message Bookmarks Design

## Overview

Session 内的消息收藏/书签功能。用户可以标记重要消息（通常是 AI 回复的结论），通过标题栏入口快速查看收藏列表并跳转到对应消息。

## Requirements

- **独立系统**：与现有 Turn Review（good/poor 评价）并存但完全独立
- **Session 作用域**：收藏仅在当前 session 内可见
- **纯标记**：无注释、无标签，一键收藏/取消
- **入口位置**：标题栏第二行（project/branch 行）右侧
- **浮动列表**：点击入口按钮弹出 popover，显示收藏列表，点击跳转

## Architecture

```mermaid
%%{init: {'theme': 'dark'}}%%
graph LR
    A["消息 hover"] -->|"点击书签图标"| B["toggleBookmark()"]
    B -->|"POST /api/bookmarks/:sid/:mid"| C["SQLite message_bookmarks"]
    D["标题栏书签按钮"] -->|"点击"| E["BookmarksPopover"]
    E -->|"GET /api/bookmarks/:sid"| C
    E -->|"点击条目"| F["scrollToMessage()"]
```

## Data Layer

### Database Table

```sql
CREATE TABLE IF NOT EXISTS message_bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(session_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_session ON message_bookmarks(session_id);
```

Schema 与 `session_turn_reviews` 保持一致的模式：独立表、UNIQUE 约束、session_id 索引。

### Database Module

**File**: `server/database/bookmarks.ts`

```typescript
export interface BookmarkRow {
  id: number;
  session_id: string;
  message_id: string;
  created_at: string;
}

export interface Bookmark {
  id: number;
  sessionId: string;
  messageId: string;
  createdAt: string;
}

const bookmarkDb = {
  toggle(sessionId: string, messageId: string): { action: 'added' | 'removed'; bookmark?: Bookmark };
  getBySession(sessionId: string): Bookmark[];
  delete(sessionId: string, messageId: string): boolean;
};
```

- `toggle`: 如果 bookmark 存在则删除，否则插入。返回操作类型。
- `getBySession`: 按 `created_at ASC` 排序返回所有书签。
- `delete`: 删除指定书签。

### DB Export

在 `server/database/db.ts` 中导出 `bookmarkDb`。

## API Layer

**File**: `server/routes/bookmarks.ts`

| Method | Path                                   | Description                         |
| ------ | -------------------------------------- | ----------------------------------- |
| GET    | `/api/bookmarks/:sessionId`            | 获取 session 所有书签               |
| POST   | `/api/bookmarks/:sessionId/:messageId` | Toggle 书签（存在则删除，否则添加） |
| DELETE | `/api/bookmarks/:sessionId/:messageId` | 删除书签                            |

所有端点需要 `authenticateToken` 中间件。

Response 格式与 turn-reviews 一致：

```json
// GET
{ "success": true, "bookmarks": [...] }

// POST (toggle)
{ "success": true, "action": "added" | "removed", "bookmark": {...} | null }

// DELETE
{ "success": true }
```

## Frontend Hook

**File**: `src/hooks/useBookmarks.ts`

```typescript
export interface Bookmark {
  id: number;
  sessionId: string;
  messageId: string;
  createdAt: string;
}

export interface UseBookmarksReturn {
  bookmarks: Set<string>; // messageId set for O(1) lookup
  bookmarkList: Bookmark[]; // ordered list for panel display
  loading: boolean;
  toggling: Record<string, boolean>; // per-message toggle state
  fetchBookmarks: (sessionId: string) => Promise<void>;
  toggleBookmark: (sessionId: string, messageId: string) => Promise<void>;
}
```

- `bookmarks` (Set): 用于消息组件快速判断 `isBookmarked`
- `bookmarkList` (Array): 按 `createdAt` 排序，供浮动列表展示
- `toggleBookmark`: 调用 POST 端点，根据返回的 `action` 更新本地状态

## UI Components

### 1. Message Bookmark Button

**修改文件**: `src/features/chat/components/MessageComponent.tsx`

在 assistant 消息上添加书签按钮：

- **位置**: 消息右上角（与现有的 TurnReviewCard 区域不冲突）
- **未收藏**: hover 时显示空心书签图标（灰色），平时隐藏
- **已收藏**: 实心书签图标常驻显示（蓝色）
- **交互**: 点击调用 `toggleBookmark`

```
┌──────────────────────────────────────────┐
│  Assistant Message Content          [🔖] │  ← hover 或已收藏时显示
│  ...                                     │
│                                          │
│  [👍] [👎]                    ← TurnReview │  ← 现有功能，不变
└──────────────────────────────────────────┘
```

### 2. Bookmarks Button in Title Bar

**修改文件**: `src/components/TabNavigation.tsx`

在第二行（project/branch 信息行）右侧添加书签按钮：

```
在一条长会话session中，有些会话消息（通常是AI回复...
@siteboon/claude-code-ui · ♂ main                    🔖
```

- 有书签时显示数量角标（小圆点或数字）
- 无书签时仍显示图标但无角标
- 点击打开/关闭 BookmarksPopover

### 3. BookmarksPopover

**新建文件**: `src/components/BookmarksPopover.tsx`

从书签按钮向下弹出的浮动面板：

```
┌─────────────────────────────┐
│  收藏 (3)                   │
├─────────────────────────────┤
│  📌 这个方案的结论是使用...    │ ← 消息前 80 字摘要
│     10:30 AM                │ ← 时间戳
├─────────────────────────────┤
│  📌 最终确认的数据库设计...    │
│     10:45 AM            [×] │ ← hover 显示删除按钮
├─────────────────────────────┤
│  📌 性能测试结果表明...       │
│     11:02 AM                │
└─────────────────────────────┘
```

**行为**:

- 列表项点击 → 调用 `scrollToMessage(messageId, messageIndex)` 跳转
- 列表项 hover → 右侧显示删除（取消收藏）按钮
- 点击外部 → 关闭 popover
- 空状态 → 显示"暂无收藏"

**消息摘要获取**:

- 从当前 `chatMessages` 数组中根据 `messageId` 查找消息内容
- 提取纯文本前 80 字符作为摘要
- **边界情况**：如果消息尚未加载（分页未到），显示"消息未加载"占位文本；点击时触发 `scrollToMessage` 仍可自动加载并跳转

## Integration in ChatInterface

**修改文件**: `src/features/chat/components/ChatInterface.tsx`

1. 引入 `useBookmarks()` hook
2. Session 切换时调用 `fetchBookmarks(sessionId)`
3. 将 `bookmarks`/`toggleBookmark` 传递给 `MessageComponent`
4. 将 `bookmarkList`/`toggleBookmark`/`scrollToMessage` 传递给 `TabNavigation` → `BookmarksPopover`

## File Changes Summary

| Layer            | File                                                | Change                               |
| ---------------- | --------------------------------------------------- | ------------------------------------ |
| DB Schema        | `server/database/init.sql`                          | Add `message_bookmarks` table        |
| DB Module        | `server/database/bookmarks.ts`                      | **New**: toggle/getBySession/delete  |
| DB Export        | `server/database/db.ts`                             | Export bookmarkDb                    |
| API Route        | `server/routes/bookmarks.ts`                        | **New**: GET/POST/DELETE endpoints   |
| Route Mount      | `server/index/api-routes.ts`                        | Mount `/api/bookmarks`               |
| Frontend Hook    | `src/hooks/useBookmarks.ts`                         | **New**                              |
| Message UI       | `src/features/chat/components/MessageComponent.tsx` | Add bookmark button                  |
| Title Bar        | `src/components/TabNavigation.tsx`                  | Add bookmark entry + popover trigger |
| Popover          | `src/components/BookmarksPopover.tsx`               | **New**                              |
| Chat Integration | `src/features/chat/components/ChatInterface.tsx`    | Wire hook and components             |

## Non-Goals

- 跨 session 的全局收藏视图
- 书签注释/标签/分类
- 书签导出
- AI 自动标记
