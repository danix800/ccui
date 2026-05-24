# Message Bookmarks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a per-session message bookmarking system so users can mark important AI messages and quickly navigate to them via a floating popover in the title bar.

**Architecture:** New `message_bookmarks` SQLite table + REST API (following `turn-reviews` pattern exactly), frontend `useBookmarks` hook, bookmark toggle on messages, and `BookmarksPopover` triggered from `TabNavigation`.

**Tech Stack:** SQLite (better-sqlite3), Express, React, TailwindCSS, Lucide icons

**Spec:** `docs/superpowers/specs/2026-05-24-message-bookmarks-design.md`

---

### Task 1: Database Schema & Module

**Files:**

- Modify: `server/database/init.sql` (append after line 311)
- Create: `server/database/bookmarks.ts`
- Modify: `server/database/db.ts` (add export)

- [ ] **Step 1: Add table to init.sql**

Append after the `idx_turn_reviews_rating` index (line 311), before the Harness section:

```sql
-- Message bookmarks for quick navigation within a session
CREATE TABLE IF NOT EXISTS message_bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_session ON message_bookmarks(session_id);
```

- [ ] **Step 2: Create bookmarks.ts database module**

Create `server/database/bookmarks.ts`:

```typescript
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ============================================================================
// Types
// ============================================================================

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

// ============================================================================
// Row → Domain conversion
// ============================================================================

function rowToBookmark(row: BookmarkRow): Bookmark {
  return {
    id: row.id,
    sessionId: row.session_id,
    messageId: row.message_id,
    createdAt: row.created_at,
  };
}

// ============================================================================
// Database operations
// ============================================================================

export const bookmarkDb = {
  /**
   * Toggle a bookmark: if it exists, delete it; otherwise, insert it.
   */
  toggle(
    sessionId: string,
    messageId: string
  ): { action: 'added' | 'removed'; bookmark: Bookmark | null } {
    log.debug('toggle bookmark', { sessionId, messageId });

    const existing = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .get(sessionId, messageId) as BookmarkRow | undefined;

    if (existing) {
      db.prepare('DELETE FROM message_bookmarks WHERE session_id = ? AND message_id = ?').run(
        sessionId,
        messageId
      );
      return { action: 'removed', bookmark: null };
    }

    db.prepare('INSERT INTO message_bookmarks (session_id, message_id) VALUES (?, ?)').run(
      sessionId,
      messageId
    );

    const row = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .get(sessionId, messageId) as BookmarkRow;

    return { action: 'added', bookmark: rowToBookmark(row) };
  },

  /**
   * Get all bookmarks for a session, ordered by creation time.
   */
  getBySession(sessionId: string): Bookmark[] {
    log.debug('get bookmarks by session', { sessionId });
    const rows = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? ORDER BY created_at ASC')
      .all(sessionId) as BookmarkRow[];
    return rows.map(rowToBookmark);
  },

  /**
   * Delete a specific bookmark.
   */
  delete(sessionId: string, messageId: string): boolean {
    log.debug('delete bookmark', { sessionId, messageId });
    const result = db
      .prepare('DELETE FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .run(sessionId, messageId);
    return result.changes > 0;
  },
};
```

- [ ] **Step 3: Export from db.ts**

Add to `server/database/db.ts`:

```typescript
export { bookmarkDb } from '@server/database/bookmarks';
export type { Bookmark } from '@server/database/bookmarks';
```

- [ ] **Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors related to bookmarks module.

- [ ] **Step 5: Commit**

```bash
git add server/database/init.sql server/database/bookmarks.ts server/database/db.ts
git commit -m "feat(bookmarks): add message_bookmarks table and database module"
```

---

### Task 2: REST API Routes

**Files:**

- Create: `server/routes/bookmarks.ts`
- Modify: `server/index/api-routes.ts` (import + mount)

- [ ] **Step 1: Create bookmarks route**

Create `server/routes/bookmarks.ts`:

```typescript
import express from 'express';

import { bookmarkDb } from '@server/database/db';
import { authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, RequestHandler } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

// GET /api/bookmarks/:sessionId — get all bookmarks for a session
router.get(
  '/:sessionId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      if (!sessionId) {
        res.status(400).json({ error: 'Missing sessionId' });
        return;
      }
      const bookmarks = bookmarkDb.getBySession(sessionId);
      res.json({ success: true, bookmarks });
    } catch (error) {
      log.error('Error fetching bookmarks', { err: error });
      res.status(500).json({ error: 'Failed to fetch bookmarks' });
    }
  }
);

// POST /api/bookmarks/:sessionId/:messageId — toggle a bookmark
router.post(
  '/:sessionId/:messageId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, messageId } = req.params;
      if (!sessionId || !messageId) {
        res.status(400).json({ error: 'Missing sessionId or messageId' });
        return;
      }

      const result = bookmarkDb.toggle(sessionId, messageId);
      res.json({ success: true, action: result.action, bookmark: result.bookmark });
    } catch (error) {
      log.error('Error toggling bookmark', { err: error });
      res.status(500).json({ error: 'Failed to toggle bookmark' });
    }
  }
);

// DELETE /api/bookmarks/:sessionId/:messageId — delete a bookmark
router.delete(
  '/:sessionId/:messageId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, messageId } = req.params;
      if (!sessionId || !messageId) {
        res.status(400).json({ error: 'Missing sessionId or messageId' });
        return;
      }
      const deleted = bookmarkDb.delete(sessionId, messageId);
      if (!deleted) {
        res.status(404).json({ error: 'Bookmark not found' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      log.error('Error deleting bookmark', { err: error });
      res.status(500).json({ error: 'Failed to delete bookmark' });
    }
  }
);

export default router;
```

- [ ] **Step 2: Mount route in api-routes.ts**

In `server/index/api-routes.ts`:

Add import near line 77 (next to `turnReviewsRoutes`):

```typescript
import bookmarksRoutes from '@server/routes/bookmarks';
```

Add mount near line 598 (next to `turn-reviews` mount):

```typescript
app.use('/api/bookmarks', authenticateToken, bookmarksRoutes);
```

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add server/routes/bookmarks.ts server/index/api-routes.ts
git commit -m "feat(bookmarks): add REST API routes for bookmarks"
```

---

### Task 3: API Route Tests

**Files:**

- Create: `server/__tests__/routes/core/bookmarks.test.ts`

- [ ] **Step 1: Write route tests**

Create `server/__tests__/routes/core/bookmarks.test.ts`:

```typescript
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Bookmarks routes', () => {
  let token: string;
  const testSessionId = 'test-session-bookmarks-123';
  const testMessageId = 'msg-2026-05-24T10:30:00Z-0';

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/bookmarks/:sessionId', () => {
    it('should return bookmarks for a session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/bookmarks/${testSessionId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('bookmarks');
      expect(Array.isArray(res.body.bookmarks)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/bookmarks/${testSessionId}`)
        .expect(401);
    });
  });

  describe('POST /api/bookmarks/:sessionId/:messageId', () => {
    it('should add a bookmark (toggle on)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('action', 'added');
      expect(res.body).toHaveProperty('bookmark');
      expect(res.body.bookmark).toHaveProperty('messageId', testMessageId);
    });

    it('should remove a bookmark (toggle off)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('action', 'removed');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .expect(401);
    });
  });

  describe('DELETE /api/bookmarks/:sessionId/:messageId', () => {
    it('should delete a bookmark', async () => {
      // First add a bookmark
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .set('Authorization', `Bearer ${token}`);

      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/bookmarks/${testSessionId}/${encodeURIComponent(testMessageId)}`)
        .expect(401);
    });
  });
});
```

- [ ] **Step 2: Run tests**

Run: `npx jest server/__tests__/routes/core/bookmarks.test.ts --verbose`
Expected: All tests pass.

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/routes/core/bookmarks.test.ts
git commit -m "test(bookmarks): add API route tests"
```

---

### Task 4: Frontend Hook — useBookmarks

**Files:**

- Create: `src/hooks/useBookmarks.ts`

- [ ] **Step 1: Create useBookmarks hook**

Create `src/hooks/useBookmarks.ts`:

```typescript
import { useCallback, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useBookmarks');

export interface Bookmark {
  id: number;
  sessionId: string;
  messageId: string;
  createdAt: string;
}

interface UseBookmarksReturn {
  /** Set of bookmarked messageIds for O(1) lookup */
  bookmarks: Set<string>;
  /** Ordered list of bookmarks for panel display */
  bookmarkList: Bookmark[];
  loading: boolean;
  /** Per-message toggle loading state */
  toggling: Record<string, boolean>;
  fetchBookmarks: (sessionId: string) => Promise<void>;
  toggleBookmark: (sessionId: string, messageId: string) => Promise<void>;
}

export function useBookmarks(): UseBookmarksReturn {
  const [bookmarkList, setBookmarkList] = useState<Bookmark[]>([]);
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState<Record<string, boolean>>({});

  const fetchBookmarks = useCallback(async (sessionId: string) => {
    setLoading(true);
    try {
      const res = await authenticatedFetch(`/api/bookmarks/${encodeURIComponent(sessionId)}`);
      if (res.ok) {
        const data = (await res.json()) as { success: boolean; bookmarks: Bookmark[] };
        if (data.success) {
          setBookmarkList(data.bookmarks);
          setBookmarks(new Set(data.bookmarks.map((b) => b.messageId)));
        }
      }
    } catch (error) {
      log.error('Failed to fetch bookmarks', { err: error });
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleBookmark = useCallback(async (sessionId: string, messageId: string) => {
    setToggling((prev) => ({ ...prev, [messageId]: true }));
    try {
      const res = await authenticatedFetch(
        `/api/bookmarks/${encodeURIComponent(sessionId)}/${encodeURIComponent(messageId)}`,
        { method: 'POST' }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          success: boolean;
          action: 'added' | 'removed';
          bookmark: Bookmark | null;
        };
        if (data.success) {
          if (data.action === 'added' && data.bookmark) {
            setBookmarkList((prev) => [...prev, data.bookmark!]);
            setBookmarks((prev) => new Set([...prev, messageId]));
          } else {
            setBookmarkList((prev) => prev.filter((b) => b.messageId !== messageId));
            setBookmarks((prev) => {
              const next = new Set(prev);
              next.delete(messageId);
              return next;
            });
          }
        }
      }
    } catch (error) {
      log.error('Failed to toggle bookmark', { err: error });
    } finally {
      setToggling((prev) => ({ ...prev, [messageId]: false }));
    }
  }, []);

  return { bookmarks, bookmarkList, loading, toggling, fetchBookmarks, toggleBookmark };
}
```

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useBookmarks.ts
git commit -m "feat(bookmarks): add useBookmarks frontend hook"
```

---

### Task 5: Bookmark Button on Messages

**Files:**

- Modify: `src/features/chat/components/MessageComponent.tsx`

This task adds the bookmark toggle icon to each assistant message. The icon appears on hover (empty bookmark) and stays visible when bookmarked (filled bookmark, blue).

- [ ] **Step 1: Add bookmark props to MessageComponentProps**

In `src/features/chat/components/MessageComponent.tsx`, add to the `MessageComponentProps` interface (after the turn review props block around line 199):

```typescript
  // Bookmark props
  isBookmarked?: boolean;
  bookmarkToggling?: boolean;
  onBookmarkToggle?: (messageId: string) => void;
```

- [ ] **Step 2: Destructure new props in component**

In the destructured props of the component (around line 409, after `onTurnReviewDelete`), add:

```typescript
    isBookmarked,
    bookmarkToggling,
    onBookmarkToggle,
```

- [ ] **Step 3: Add bookmark icon to assistant message rendering**

Find the assistant message wrapper — the `div` that contains `MessageTimestamp` (around line 1518). Add the bookmark button **before** the `MessageTimestamp` block, inside the same container but positioned at the top-right of the message:

Add the `Bookmark` and `BookmarkCheck` imports from lucide-react at the top of the file (line 1, extend the existing `import { Info } from 'lucide-react'`):

```typescript
import { Bookmark, BookmarkCheck, Info } from 'lucide-react';
```

Then, just before the `{!isThinking && (` block (around line 1518), add:

```tsx
{
  /* Bookmark toggle */
}
{
  onBookmarkToggle && message.id && !isThinking && (
    <button
      onClick={() => onBookmarkToggle(String(message.id))}
      disabled={bookmarkToggling}
      className={`absolute top-1 right-1 p-1 rounded transition-opacity ${
        isBookmarked
          ? 'opacity-100 text-blue-500 hover:text-blue-600'
          : 'opacity-0 group-hover/msg:opacity-60 text-gray-400 hover:text-blue-500'
      }`}
      title={isBookmarked ? 'Remove bookmark' : 'Add bookmark'}
    >
      {isBookmarked ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
    </button>
  );
}
```

**Note:** The outer message `div` may need `group/msg` and `relative` classes added. Check the wrapping `div` of each message — it's the one with `className` containing the message styling. Add `group/msg relative` to it if not already present. Look for the `div` around line 1509 that wraps the message content area. It likely already has `relative` — if so, just add `group/msg`.

- [ ] **Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/MessageComponent.tsx
git commit -m "feat(bookmarks): add bookmark toggle button to messages"
```

---

### Task 6: BookmarksPopover Component

**Files:**

- Create: `src/components/BookmarksPopover.tsx`

- [ ] **Step 1: Create BookmarksPopover component**

Create `src/components/BookmarksPopover.tsx`:

```tsx
import { Bookmark, X } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { Bookmark as BookmarkType } from '@/hooks/useBookmarks';

interface BookmarksPopoverProps {
  bookmarks: BookmarkType[];
  /** All chat messages currently loaded, for extracting preview text */
  chatMessages: Array<{ id?: string | number; content?: string | unknown }>;
  onNavigate: (messageId: string, messageIndex?: number) => void;
  onRemove: (messageId: string) => void;
  onClose: () => void;
}

function getMessagePreview(
  messageId: string,
  chatMessages: BookmarksPopoverProps['chatMessages']
): { text: string; index: number } {
  for (let i = 0; i < chatMessages.length; i++) {
    const msg = chatMessages[i];
    if (String(msg.id ?? '') === messageId) {
      let text = '';
      if (typeof msg.content === 'string') {
        text = msg.content;
      } else if (Array.isArray(msg.content)) {
        // ContentBlock array — find first text block
        for (const block of msg.content) {
          if (typeof block === 'object' && block !== null && 'text' in block) {
            text = String((block as { text: string }).text);
            break;
          }
        }
      }
      // Strip markdown formatting and truncate
      text = text.replace(/[#*`_~>\[\]]/g, '').trim();
      if (text.length > 80) text = text.slice(0, 80) + '…';
      return { text: text || '(empty message)', index: i };
    }
  }
  return { text: '(message not loaded)', index: -1 };
}

const BookmarksPopover: React.FC<BookmarksPopoverProps> = ({
  bookmarks,
  chatMessages,
  onNavigate,
  onRemove,
  onClose,
}) => {
  const { t } = useTranslation();
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      ref={popoverRef}
      className="absolute top-full right-0 mt-1 z-50 w-80 max-h-96 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg"
    >
      {/* Header */}
      <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2 flex items-center justify-between">
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {t('bookmarks.title', 'Bookmarks')} ({bookmarks.length})
        </span>
        <button
          onClick={onClose}
          className="p-0.5 rounded text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* List */}
      {bookmarks.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          {t('bookmarks.empty', 'No bookmarks yet')}
        </div>
      ) : (
        <div className="py-1">
          {bookmarks.map((bm) => {
            const { text, index } = getMessagePreview(bm.messageId, chatMessages);
            return (
              <div
                key={bm.id}
                className="group/bm flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                onClick={() => onNavigate(bm.messageId, index >= 0 ? index : undefined)}
              >
                <Bookmark className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-blue-500" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-900 dark:text-gray-100 truncate">{text}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                    {new Date(bm.createdAt).toLocaleTimeString()}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(bm.messageId);
                  }}
                  className="p-0.5 rounded opacity-0 group-hover/bm:opacity-100 text-gray-400 hover:text-red-500 transition-opacity"
                  title={t('bookmarks.remove', 'Remove bookmark')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default BookmarksPopover;
```

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/BookmarksPopover.tsx
git commit -m "feat(bookmarks): add BookmarksPopover component"
```

---

### Task 7: Title Bar Integration — TabNavigation

**Files:**

- Modify: `src/components/TabNavigation.tsx`

Add the bookmark button on the second line (project/branch row), right-aligned. This button opens the `BookmarksPopover`.

- [ ] **Step 1: Add bookmark props to TabNavigationProps**

In `src/components/TabNavigation.tsx`, extend the interface (around line 25):

```typescript
interface TabNavigationProps {
  activeTab: string;
  isMobile?: boolean;
  onMenuClick?: () => void;
  selectedProject?: SelectedProject;
  selectedSession?: SelectedSession | null;
  setActiveTab: (tab: string) => void;
  shouldShowTasksTab: boolean;
  // Bookmark props
  bookmarkCount?: number;
  bookmarkList?: Array<{
    id: number;
    sessionId: string;
    messageId: string;
    createdAt: string;
  }>;
  chatMessages?: Array<{ id?: string | number; content?: string | unknown }>;
  onBookmarkNavigate?: (messageId: string, messageIndex?: number) => void;
  onBookmarkRemove?: (messageId: string) => void;
}
```

- [ ] **Step 2: Add imports and state**

Add imports at the top of the file:

```typescript
import { Bookmark as BookmarkIcon } from 'lucide-react';
import { useState } from 'react';

import BookmarksPopover from '@/components/BookmarksPopover';
```

Update the existing `React` import — if `useState` is not already imported, add it. The file already imports `React` from 'react'.

- [ ] **Step 3: Destructure new props and add popover state**

In the component function, destructure the new props and add state:

```typescript
const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  setActiveTab,
  selectedSession,
  selectedProject,
  shouldShowTasksTab,
  isMobile,
  onMenuClick,
  bookmarkCount = 0,
  bookmarkList = [],
  chatMessages = [],
  onBookmarkNavigate,
  onBookmarkRemove,
}) => {
  const { t } = useTranslation();
  const [showBookmarks, setShowBookmarks] = useState(false);
```

- [ ] **Step 4: Add bookmark button to the project/branch line**

In the second-line `div` that shows `selectedProject!.displayName` and the git branch (around line 88), change the wrapping `div` to include `flex` layout and add the bookmark button.

The current structure at line 88 is:

```tsx
<div className="text-xs text-gray-500 dark:text-gray-400 truncate">
  {selectedProject!.displayName}
  {selectedProject?.gitInfo && ( ... )}
</div>
```

Replace it with:

```tsx
<div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
  <span className="truncate">
    {selectedProject!.displayName}
    {selectedProject?.gitInfo && (
      <span
        className={`ml-1 text-gray-400 dark:text-gray-500${selectedProject.gitInfo.isWorktree ? ' italic' : ''}`}
      >
        • <GitBranch className="w-3 h-3 inline -mt-px" /> {selectedProject.gitInfo.branch}
      </span>
    )}
  </span>
  {/* Bookmark button */}
  {activeTab === 'chat' && selectedSession && onBookmarkNavigate && (
    <div className="relative flex-shrink-0 ml-auto">
      <button
        onClick={() => setShowBookmarks((v) => !v)}
        className={`p-0.5 rounded transition-colors ${
          showBookmarks ? 'text-blue-500' : 'text-gray-400 dark:text-gray-500 hover:text-blue-500'
        }`}
        title={t('bookmarks.title', 'Bookmarks')}
      >
        <BookmarkIcon className="w-3.5 h-3.5" />
        {bookmarkCount > 0 && (
          <span className="absolute -top-1 -right-1 w-3 h-3 bg-blue-500 rounded-full text-white text-[8px] flex items-center justify-center leading-none">
            {bookmarkCount > 9 ? '9+' : bookmarkCount}
          </span>
        )}
      </button>
      {showBookmarks && (
        <BookmarksPopover
          bookmarks={bookmarkList}
          chatMessages={chatMessages}
          onNavigate={(messageId, messageIndex) => {
            onBookmarkNavigate(messageId, messageIndex);
            setShowBookmarks(false);
          }}
          onRemove={(messageId) => {
            onBookmarkRemove?.(messageId);
          }}
          onClose={() => setShowBookmarks(false)}
        />
      )}
    </div>
  )}
</div>
```

**Important:** Apply the same change to ALL three places where the project/branch second line is rendered (lines 88, 105, and 130). However, the bookmark button should **only** appear in the first case (`activeTab === 'chat' && selectedSession`) — the condition `activeTab === 'chat' && selectedSession && onBookmarkNavigate` handles this, so you can safely add it to all three. In the other two cases it simply won't render because `selectedSession` is falsy or `activeTab` is not 'chat'.

- [ ] **Step 5: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/TabNavigation.tsx
git commit -m "feat(bookmarks): add bookmark button and popover to title bar"
```

---

### Task 8: Wire Everything in ChatInterface + MainContent

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`
- Modify: `src/components/SplitSessionView.tsx`
- Modify: `src/components/ContentPanels.tsx`
- Modify: `src/components/MainContent.tsx`

The component hierarchy is: `MainContent` → `ContentPanels` → `SplitSessionView` → `ChatInterface`. The `onBookmarkStateChange` callback must be threaded through all three intermediate components.

**Bookmark state type** (define once and import everywhere):

Add to `src/hooks/useBookmarks.ts`:

```typescript
export interface BookmarkState {
  count: number;
  list: Bookmark[];
  chatMessages: Array<{ id?: string | number; content?: string | unknown }>;
  onNavigate: (messageId: string, messageIndex?: number) => void;
  onRemove: (messageId: string) => void;
}
```

- [ ] **Step 1: Add useBookmarks to ChatInterface**

In `src/features/chat/components/ChatInterface.tsx`:

Add import (near line 70 where `useTurnReviews` is imported):

```typescript
import { useBookmarks } from '@/hooks/useBookmarks';
import type { BookmarkState } from '@/hooks/useBookmarks';
```

After the `useTurnReviews()` call (around line 396), add:

```typescript
// Bookmarks
const {
  bookmarks: bookmarkedIds,
  bookmarkList,
  toggling: bookmarkToggling,
  fetchBookmarks,
  toggleBookmark,
} = useBookmarks();

useEffect(() => {
  if (currentSessionId) {
    fetchBookmarks(currentSessionId);
  }
}, [currentSessionId, fetchBookmarks]);
```

- [ ] **Step 2: Add bookmark handler callbacks**

After the `handleTurnReviewDelete` callback (around line 1663), add:

```typescript
const handleBookmarkToggle = useCallback(
  (messageId: string) => {
    if (currentSessionId) {
      toggleBookmark(currentSessionId, messageId);
    }
  },
  [currentSessionId, toggleBookmark]
);

const handleBookmarkRemove = useCallback(
  (messageId: string) => {
    if (currentSessionId) {
      toggleBookmark(currentSessionId, messageId);
    }
  },
  [currentSessionId, toggleBookmark]
);
```

- [ ] **Step 3: Pass bookmark props to MessageComponent**

In the `MessageComponent` render (around line 1893, after `onTurnReviewDelete`), add:

```tsx
                              isBookmarked={
                                message.id ? bookmarkedIds.has(String(message.id)) : false
                              }
                              bookmarkToggling={
                                message.id
                                  ? (bookmarkToggling[String(message.id)] ?? false)
                                  : false
                              }
                              onBookmarkToggle={handleBookmarkToggle}
```

- [ ] **Step 4: Expose bookmark state upward from ChatInterface**

In `ChatInterfaceProps` (around line 136), add:

```typescript
  onBookmarkStateChange?: (state: BookmarkState) => void;
```

Destructure `onBookmarkStateChange` in the component props. Then add an effect to push bookmark state up:

```typescript
useEffect(() => {
  onBookmarkStateChange?.({
    count: bookmarkList.length,
    list: bookmarkList,
    chatMessages: chatMessages as BookmarkState['chatMessages'],
    onNavigate: scrollToMessage,
    onRemove: handleBookmarkRemove,
  });
}, [bookmarkList, chatMessages, scrollToMessage, handleBookmarkRemove, onBookmarkStateChange]);
```

- [ ] **Step 5: Thread through SplitSessionView**

In `src/components/SplitSessionView.tsx`:

Add to `SplitSessionViewProps` interface:

```typescript
  onBookmarkStateChange?: (state: BookmarkState) => void;
```

Add the import:

```typescript
import type { BookmarkState } from '@/hooks/useBookmarks';
```

Destructure it in the component and pass it to `ChatInterface`:

```tsx
<ChatInterface
  ...
  onBookmarkStateChange={onBookmarkStateChange}
/>
```

- [ ] **Step 6: Thread through ContentPanels**

In `src/components/ContentPanels.tsx`:

Add to `ContentPanelsProps` interface:

```typescript
  onBookmarkStateChange?: (state: BookmarkState) => void;
```

Add the import:

```typescript
import type { BookmarkState } from '@/hooks/useBookmarks';
```

Destructure it and pass to `SplitSessionView`:

```tsx
<SplitSessionView
  ...
  onBookmarkStateChange={onBookmarkStateChange}
/>
```

- [ ] **Step 7: Wire MainContent.tsx**

In `src/components/MainContent.tsx`:

Add imports:

```typescript
import { useState } from 'react';
import type { BookmarkState } from '@/hooks/useBookmarks';
```

Add state:

```typescript
const [bookmarkState, setBookmarkState] = useState<BookmarkState | null>(null);
```

Pass to `ContentPanels`:

```tsx
<ContentPanels
  ...
  onBookmarkStateChange={setBookmarkState}
/>
```

Pass to `TabNavigation`:

```tsx
<TabNavigation
  activeTab={activeTab}
  setActiveTab={setActiveTab}
  selectedSession={selectedSession}
  selectedProject={selectedProject}
  shouldShowTasksTab={taskState.shouldShowTasksTab}
  isMobile={isMobile}
  onMenuClick={onMenuClick}
  bookmarkCount={bookmarkState?.count ?? 0}
  bookmarkList={bookmarkState?.list ?? []}
  chatMessages={bookmarkState?.chatMessages ?? []}
  onBookmarkNavigate={bookmarkState?.onNavigate}
  onBookmarkRemove={bookmarkState?.onRemove}
/>
```

- [ ] **Step 8: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors. Fix any type mismatches.

- [ ] **Step 9: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx src/components/SplitSessionView.tsx src/components/ContentPanels.tsx src/components/MainContent.tsx src/hooks/useBookmarks.ts
git commit -m "feat(bookmarks): wire bookmark state between ChatInterface and TabNavigation"
```

---

### Task 9: Quality Checks & Manual Testing

**Files:** None (verification only)

- [ ] **Step 1: Run full quality checks**

Run: `npm run check`
Expected: typecheck + lint + format all pass.

- [ ] **Step 2: Fix any lint/format issues**

If there are lint warnings or formatting issues, fix them.

- [ ] **Step 3: Run all tests**

Run: `npx jest --passWithNoTests`
Expected: All tests pass.

- [ ] **Step 4: Manual testing**

Start the dev server and test in browser:

1. Open a session with multiple messages
2. Hover over an assistant message — bookmark icon appears
3. Click bookmark icon — it fills in blue, stays visible
4. Click the bookmark button in the title bar — popover opens showing the bookmark
5. Click a bookmark entry — scrolls to that message
6. Hover a bookmark entry — delete button appears
7. Click delete — removes the bookmark
8. Toggle the bookmark icon on the message again — it unmarks
9. Close the popover by clicking outside
10. Close the popover by pressing Escape

- [ ] **Step 5: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix(bookmarks): address lint/format issues from quality checks"
```
