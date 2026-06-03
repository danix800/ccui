# Session Quick Reference (`*` Mention) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Type `*` in the chat input → search any session across projects → pick one → an inline reference is inserted that renders as a clickable chip in both the input and the sent message, and is machine-parseable so the receiving AI can call `session_msgs` directly.

**Architecture:**

- Frontend mirrors the existing `useKnowledgeMentions` / `KnowledgeRefBadge` pattern: a hook detects `*`, fetches results from a debounced API, a dropdown picks one, an inserter writes `*[title](path::app-id)` into the textarea. `TextareaWithHighlight` colors the chip in the input; `Markdown.tsx` swaps it for a clickable `SessionRefBadge` in rendered messages.
- Backend reuses the existing `GET /api/internal/knowledge/session-links/search` route. `appSessionDb.searchSessions` is extended to additionally return `lastUserMessage` (joined from `message_index` via `provider_session_id`) and `branch` (resolved via a short-TTL git-branch cache).

**Tech Stack:** React 18 + TypeScript, react-markdown, better-sqlite3, Express, vitest. Existing path aliases (`@/`, `@server/`, `@shared/`).

**Spec:** `docs/superpowers/specs/2026-06-04-session-quick-reference-design.md`

---

## File Structure

| File                                                                | Status | Responsibility                                                                                                                |
| ------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `server/utils/git-branch-cache.ts`                                  | new    | `getBranch(projectPath)` with 10s in-memory TTL cache. Returns `null` on failure.                                             |
| `server/database/app-sessions.ts`                                   | edit   | Extend `searchSessions` to add `lastUserMessage` + `branch` fields on returned rows.                                          |
| `server/routes/internal/knowledge.ts`                               | edit   | Forward `lastUserMessage` and `branch` on the existing `/knowledge/session-links/search` response payload.                    |
| `src/hooks/useSessionMentions.ts`                                   | new    | Detect `*`, debounce backend search, expose dropdown state + `addMention` insert helper. Mirrors `useKnowledgeMentions`.      |
| `src/features/chat/components/ChatInput/SessionMentionDropdown.tsx` | new    | Picker UI: title, project-label · branch · time, short id. Single renderer (current-project bias is only an ordering input).  |
| `src/features/chat/components/SessionRefBadge.tsx`                  | new    | Clickable purple chip rendered inside chat messages. Calls `onNavigateToSession(projectPath, appSessionId)` on click.         |
| `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx`  | edit   | Add `sessionMentionRegex` to the combined regex, render matched spans as purple inline chips.                                 |
| `src/features/chat/components/Markdown.tsx`                         | edit   | Preprocess `*[title](path::app-id)` → `[title](session-ref:path::app-id)` and override the `a` component to render the badge. |
| `src/features/chat/components/ChatInput/useSelectionHandlers.ts`    | edit   | Add `selectSession(session)` that replaces the `*`+query region with `*[title](path::app-id)` and refocuses.                  |
| `src/features/chat/components/ChatInput/useKeyboardHandlers.ts`     | edit   | Add a session-dropdown branch for ArrowUp/Down/Tab/Enter/Escape that mirrors the knowledge branch.                            |
| `src/features/chat/components/ChatInput/index.tsx`                  | edit   | Wire `useSessionMentions` next to file/knowledge hooks; pass props to `TextareaWithHighlight` and `SessionMentionDropdown`.   |
| `src/__tests__/regressions/session-mention-*.test.ts(x)`            | new    | Regression home for any bugs caught while implementing.                                                                       |

---

## Format Conventions

- **Inserted markdown** (textarea + sent message body):
  ```
  *[<title>](<projectPath>::<appSessionId>)
  ```
- **Renderer-facing format** (after Markdown preprocessor, kept inside `Markdown.tsx` only):
  ```
  [<title>](session-ref:<projectPath>::<appSessionId>)
  ```
  The `session-ref:` URL scheme lets the `a` component override unambiguously detect session refs. The leading `*` is consumed by the preprocessor so it doesn't become a bullet list or stray asterisk.
- **Project label**:
  - Worktree path containing `/.worktrees/<name>` → `<parentRepoName>/<worktreeName>` (e.g. `claudecodeui/session-quick-ref`).
  - Otherwise → last path segment.
- **Short id**: `app-` + first 8 chars after `app-` prefix. Decorative only.

---

## Task 1: Git branch cache util

**Files:**

- Create: `server/utils/git-branch-cache.ts`
- Test: `server/__tests__/git-branch-cache.test.ts`

- [ ] **Step 1: Write the failing test**

> This project uses Jest for backend tests (`npm run test:backend`). Use `jest.useFakeTimers`, `jest.advanceTimersByTime`, etc.

Create `server/__tests__/git-branch-cache.test.ts`:

```typescript
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { execSync } from 'node:child_process';

import { getBranch, _resetBranchCacheForTests } from '@server/utils/git-branch-cache';

jest.mock('node:child_process', () => ({
  execSync: jest.fn(),
}));

const mockedExec = execSync as jest.MockedFunction<typeof execSync>;

describe('git-branch-cache', () => {
  beforeEach(() => {
    _resetBranchCacheForTests();
    jest.useFakeTimers();
    mockedExec.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the current branch name for a git repo', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });

  it('caches results within the TTL window', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');
    expect(getBranch('/repo/a')).toBe('main');
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });

  it('refetches after the TTL expires', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');

    jest.advanceTimersByTime(11_000);

    mockedExec.mockReturnValueOnce(Buffer.from('feature/x\n'));
    expect(getBranch('/repo/a')).toBe('feature/x');
    expect(mockedExec).toHaveBeenCalledTimes(2);
  });

  it('returns null when git exits non-zero', () => {
    mockedExec.mockImplementationOnce(() => {
      throw new Error('fatal: not a git repository');
    });
    expect(getBranch('/not-a-repo')).toBeNull();
  });

  it('caches null on failure to avoid repeat spawns', () => {
    mockedExec.mockImplementationOnce(() => {
      throw new Error('fatal');
    });
    expect(getBranch('/not-a-repo')).toBeNull();
    expect(getBranch('/not-a-repo')).toBeNull();
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:backend -- git-branch-cache.test`
Expected: FAIL with `Cannot find module '@server/utils/git-branch-cache'`.

- [ ] **Step 3: Create the implementation**

Create `server/utils/git-branch-cache.ts`:

```typescript
import { execSync } from 'node:child_process';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface CacheEntry {
  value: string | null;
  expiresAt: number;
}

const TTL_MS = 10_000;
const cache = new Map<string, CacheEntry>();

/**
 * Returns the current git branch for the given absolute path, or null if the
 * path is not a git repo (or git is unavailable). Results are cached for
 * {@link TTL_MS} milliseconds so we don't fork `git` on every keystroke when
 * the session picker is open.
 */
export function getBranch(projectPath: string): string | null {
  const now = Date.now();
  const hit = cache.get(projectPath);
  if (hit && hit.expiresAt > now) return hit.value;

  let value: string | null = null;
  try {
    const out = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 500,
    });
    value = out.toString().trim() || null;
  } catch (err) {
    log.debug('git branch lookup failed', { projectPath, err: (err as Error).message });
    value = null;
  }

  cache.set(projectPath, { value, expiresAt: now + TTL_MS });
  return value;
}

/** Test-only helper to wipe the in-memory cache between tests. */
export function _resetBranchCacheForTests(): void {
  cache.clear();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:backend -- git-branch-cache.test`
Expected: PASS, all 5 tests green.

- [ ] **Step 5: Commit**

```bash
git add server/utils/git-branch-cache.ts server/__tests__/git-branch-cache.test.ts
git commit -m "feat(server): add short-TTL git branch cache util"
```

---

## Task 2: Extend `searchSessions` with `lastUserMessage` + `branch`

**Files:**

- Modify: `server/database/app-sessions.ts:303-339`
- Test: `server/__tests__/app-sessions-search.test.ts`

**Schema reminder** (`server/database/init.sql`): `app_sessions` rows have `provider_session_id`; the transcript lives in `message_index(session_id, role, content, created_at)` where `session_id == provider_session_id`.

- [ ] **Step 1: Write the failing test**

Create `server/__tests__/app-sessions-search.test.ts`:

```typescript
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

import { db } from '@server/database/connection';
import { appSessionDb } from '@server/database/app-sessions';

jest.mock('@server/utils/git-branch-cache', () => ({
  getBranch: jest.fn((projectPath: string) =>
    projectPath === '/repo/a' ? 'main' : projectPath === '/repo/b' ? 'feature/x' : null
  ),
}));

function seed(): void {
  db.exec('DELETE FROM message_index');
  db.exec('DELETE FROM app_sessions');

  const insertSession = db.prepare(
    `INSERT INTO app_sessions (app_session_id, project_path, provider, provider_session_id, summary, message_count, last_activity)
     VALUES (?, ?, 'claude', ?, ?, 0, ?)`
  );
  insertSession.run('app-a1', '/repo/a', 'prov-a1', 'session A older', '2026-06-01T10:00:00Z');
  insertSession.run('app-a2', '/repo/a', 'prov-a2', 'session A newer', '2026-06-04T10:00:00Z');
  insertSession.run('app-b1', '/repo/b', 'prov-b1', 'session B', '2026-06-03T10:00:00Z');

  const insertMsg = db.prepare(
    `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  // Latest user msg for app-a2
  insertMsg.run('prov-a2', '/repo/a', 'm1', 'user', 'first user msg', '2026-06-04T09:00:00Z');
  insertMsg.run('prov-a2', '/repo/a', 'm2', 'assistant', 'reply', '2026-06-04T09:30:00Z');
  insertMsg.run('prov-a2', '/repo/a', 'm3', 'user', 'most recent user msg', '2026-06-04T09:45:00Z');
  // app-a1 has no messages
  // app-b1: one short user msg
  insertMsg.run('prov-b1', '/repo/b', 'm4', 'user', 'hi from B', '2026-06-03T09:45:00Z');
}

describe('appSessionDb.searchSessions extended fields', () => {
  beforeEach(seed);

  it('returns lastUserMessage from the most recent user message', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    expect(a2?.last_user_message).toBe('most recent user msg');
  });

  it('returns null lastUserMessage for sessions with no user messages', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a1 = rows.find((r) => r.app_session_id === 'app-a1');
    expect(a1?.last_user_message).toBeNull();
  });

  it('truncates lastUserMessage to 120 chars server-side', () => {
    const insertMsg = db.prepare(
      `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const longText = 'x'.repeat(300);
    insertMsg.run('prov-a2', '/repo/a', 'm-long', 'user', longText, '2026-06-04T10:00:00Z');

    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    expect(a2?.last_user_message?.length).toBe(120);
  });

  it('returns branch from getBranch()', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    const b1 = rows.find((r) => r.app_session_id === 'app-b1');
    expect(a2?.branch).toBe('main');
    expect(b1?.branch).toBe('feature/x');
  });

  it('returns null branch when project is not a git repo', () => {
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, provider_session_id, summary, message_count, last_activity)
       VALUES ('app-c1', '/repo/c', 'claude', 'prov-c1', 'session C', 0, '2026-06-02T10:00:00Z')`
    ).run();

    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const c1 = rows.find((r) => r.app_session_id === 'app-c1');
    expect(c1?.branch).toBeNull();
  });

  it('orders preferProjectPath rows first, by recency within each tier', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10, preferProjectPath: '/repo/b' });
    expect(rows.map((r) => r.app_session_id)).toEqual(['app-b1', 'app-a2', 'app-a1']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:backend -- app-sessions-search.test`
Expected: FAIL — `last_user_message` and `branch` are undefined on returned rows.

- [ ] **Step 3: Extend the row type and implementation**

In `server/database/app-sessions.ts`, modify the `DbAppSessionRow` interface (around lines 4-23) and `searchSessions` (lines 303-339):

```typescript
import { db } from '@server/database/connection';
import { getBranch } from '@server/utils/git-branch-cache';

// App session record interface (DB row)
export interface DbAppSessionRow {
  app_session_id: string;
  project_path: string;
  provider: string;
  provider_session_id?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  message_count: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_tokens: number;
  cost_usd: number;
  model?: string | null;
  last_activity: string;
  created_at: string;
  updated_at: string;
  /** Last user-authored message content, truncated to 120 chars. Only populated by searchSessions. */
  last_user_message?: string | null;
  /** Current git branch of project_path. Only populated by searchSessions. */
  branch?: string | null;
}
```

Then replace the `searchSessions` function body:

```typescript
  /**
   * Search sessions across all projects by summary/title/id.
   * Empty query returns the most recently active sessions.
   * When preferProjectPath is set, same-project sessions sort first.
   *
   * Returned rows include `last_user_message` (most recent user message, truncated
   * to 120 chars) and `branch` (current git branch, or null).
   */
  searchSessions: (
    query: string,
    options: { excludeIds?: string[]; limit?: number; preferProjectPath?: string } = {}
  ): DbAppSessionRow[] => {
    const { excludeIds = [], limit = 20, preferProjectPath } = options;

    const excludePlaceholders = excludeIds.length
      ? `AND s.app_session_id NOT IN (${excludeIds.map(() => '?').join(',')})`
      : '';

    const searchClause = query
      ? `WHERE (s.summary LIKE ? OR s.title LIKE ? OR s.app_session_id LIKE ?) ${excludePlaceholders}`
      : `WHERE 1=1 ${excludePlaceholders}`;

    const orderClause = preferProjectPath
      ? 'ORDER BY (CASE WHEN s.project_path = ? THEN 0 ELSE 1 END), s.last_activity DESC'
      : 'ORDER BY s.last_activity DESC';

    const params: unknown[] = [];
    if (query) {
      const pattern = `%${query}%`;
      params.push(pattern, pattern, pattern);
    }
    params.push(...excludeIds);
    if (preferProjectPath) params.push(preferProjectPath);
    params.push(limit);

    // LEFT JOIN to the most recent user message per session.
    const sql = `
      SELECT s.*, (
        SELECT substr(mi.content, 1, 120)
        FROM message_index mi
        WHERE mi.session_id = s.provider_session_id
          AND mi.role = 'user'
        ORDER BY mi.created_at DESC
        LIMIT 1
      ) AS last_user_message
      FROM app_sessions s
      ${searchClause}
      ${orderClause}
      LIMIT ?
    `;

    const rows = db.prepare(sql).all(...params) as DbAppSessionRow[];
    // Decorate with git branch (cached).
    for (const row of rows) {
      row.branch = getBranch(row.project_path);
    }
    return rows;
  },
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:backend -- app-sessions-search.test`
Expected: PASS, all 6 tests green.

- [ ] **Step 5: Run existing app-sessions tests to confirm no regression**

Run: `npm run test:backend -- app-sessions`
Expected: PASS (no other tests for searchSessions specifically; verify nothing else breaks).

- [ ] **Step 6: Commit**

```bash
git add server/database/app-sessions.ts server/__tests__/app-sessions-search.test.ts
git commit -m "feat(app-sessions): return lastUserMessage + branch from searchSessions"
```

---

## Task 3: Surface new fields on the search route

**Files:**

- Modify: `server/routes/internal/knowledge.ts:713-744`
- Test: `server/__tests__/routes/internal-knowledge-search.test.ts` (extend if exists, else create)

- [ ] **Step 1: Locate or create the route test file**

Run: `ls server/__tests__/routes/`

If a file covering `/knowledge/session-links/search` already exists, extend it. Otherwise create `server/__tests__/routes/internal-knowledge-search.test.ts`:

```typescript
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import request from 'supertest';

import { app } from '@server/index'; // adjust to the actual express export path

jest.mock('@server/database/app-sessions', () => ({
  appSessionDb: {
    searchSessions: jest.fn(() => [
      {
        app_session_id: 'app-1234abcd-ffff-0000-1111-222233334444',
        project_path: '/repo/a',
        provider: 'claude',
        summary: 'My session',
        last_activity: '2026-06-04T10:00:00Z',
        last_user_message: 'Hello world',
        branch: 'main',
      },
    ]),
  },
}));

describe('GET /api/internal/knowledge/session-links/search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns lastUserMessage and branch on each session', async () => {
    const res = await request(app)
      .get('/api/internal/knowledge/session-links/search?q=foo')
      .set('Host', 'localhost');

    expect(res.status).toBe(200);
    expect(res.body.sessions[0]).toEqual(
      expect.objectContaining({
        lastUserMessage: 'Hello world',
        branch: 'main',
      })
    );
  });
});
```

> Note: if `@server/index` doesn't export `app` directly, find the actual app export path by `grep -nE "export.*app" server/index.ts` and adjust. If route tests aren't supported via supertest in this codebase, fall back to an integration check via curl after Step 3 and document the gap.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:backend -- internal-knowledge-search`
Expected: FAIL — response does not include `lastUserMessage` or `branch`.

- [ ] **Step 3: Update the route response mapping**

In `server/routes/internal/knowledge.ts` around line 729-736, replace the `sessions` mapping:

```typescript
const sessions = rows.map((r) => ({
  id: r.app_session_id,
  summary: r.summary || r.title || r.app_session_id.slice(0, 16),
  projectPath: r.project_path,
  projectName: r.project_path.split('/').pop() || r.project_path,
  lastActivity: r.last_activity,
  provider: r.provider,
  lastUserMessage: r.last_user_message ?? null,
  branch: r.branch ?? null,
}));
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:backend -- internal-knowledge-search`
Expected: PASS.

- [ ] **Step 5: Smoke-test via curl**

With dev server running (`npm run dev:status` to confirm):

```bash
curl -s "http://localhost:<PORT>/api/internal/knowledge/session-links/search?q=" \
  -H "Host: localhost" | jq '.sessions[0]'
```

Expected: object containing `lastUserMessage` and `branch` keys (values may be `null`).

- [ ] **Step 6: Commit**

```bash
git add server/routes/internal/knowledge.ts server/__tests__/routes/internal-knowledge-search.test.ts
git commit -m "feat(routes): include lastUserMessage and branch in session search response"
```

---

## Task 4: `useSessionMentions` hook

**Files:**

- Create: `src/hooks/useSessionMentions.ts`
- Test: `src/__tests__/hooks/useSessionMentions.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/hooks/useSessionMentions.test.ts`:

```typescript
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useSessionMentions } from '@/hooks/useSessionMentions';
import { authenticatedFetch } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

const mockAuthFetch = vi.mocked(authenticatedFetch);

const okResponse = (sessions: unknown[]) =>
  ({ ok: true, json: async () => ({ sessions }) }) as unknown as Response;

describe('useSessionMentions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('has correct defaults', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    expect(result.current.showSessionDropdown).toBe(false);
    expect(result.current.filteredSessions).toEqual([]);
    expect(result.current.selectedIndex).toBe(-1);
    expect(result.current.starPosition).toBe(-1);
  });

  it('opens dropdown immediately on bare "*" with no query', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([{ id: 'app-1', summary: 's' }]));
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    expect(result.current.starPosition).toBe(0);

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('q='));
    expect(result.current.showSessionDropdown).toBe(true);
  });

  it('treats characters after "*" as the query', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }), {
      initialProps: { input: '*foo', pos: 4 },
    });

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('q=foo'));
  });

  it('closes dropdown when a space follows "*"', async () => {
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '* hello', pos: 7 },
      }
    );

    expect(result.current.showSessionDropdown).toBe(false);
    expect(result.current.starPosition).toBe(-1);
  });

  it('passes currentProjectPath as projectPath query param', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/my/repo' }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(expect.stringContaining('projectPath=%2Fmy%2Frepo'));
  });

  it('passes excludeIds as comma-joined query param', async () => {
    mockAuthFetch.mockResolvedValueOnce(okResponse([]));
    renderHook(
      ({ input, pos }) =>
        useSessionMentions(input, pos, {
          currentProjectPath: '/p',
          excludeIds: ['app-self', 'app-other'],
        }),
      {
        initialProps: { input: '*', pos: 1 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(mockAuthFetch).toHaveBeenCalledWith(
      expect.stringContaining('excludeIds=app-self%2Capp-other')
    );
  });

  it('debounces rapid input changes', async () => {
    mockAuthFetch.mockResolvedValue(okResponse([]));
    const { rerender } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      { initialProps: { input: '*a', pos: 2 } }
    );

    rerender({ input: '*ab', pos: 3 });
    rerender({ input: '*abc', pos: 4 });

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(mockAuthFetch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockAuthFetch).toHaveBeenCalledTimes(1);
  });

  it('hides dropdown on fetch failure', async () => {
    mockAuthFetch.mockRejectedValueOnce(new Error('network'));
    const { result } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*x', pos: 2 },
      }
    );

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(result.current.showSessionDropdown).toBe(false);
  });

  it('addMention returns markdown reference string', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    const ref = result.current.addMention({
      id: 'app-1234abcd-ffff-0000-1111-222233334444',
      projectPath: '/repo/a',
      title: 'My session',
    });
    expect(ref).toBe('*[My session](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)');
  });

  it('addMention truncates titles longer than 60 chars to 60 + ellipsis', () => {
    const { result } = renderHook(() => useSessionMentions('', 0, { currentProjectPath: '/p' }));
    const long = 'a'.repeat(120);
    const ref = result.current.addMention({
      id: 'app-1234abcd-ffff-0000-1111-222233334444',
      projectPath: '/repo/a',
      title: long,
    });
    expect(ref).toBe(`*[${'a'.repeat(60)}...](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)`);
  });

  it('extracts existing sessionMentions from input', () => {
    const input = '*[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444) and more';
    const { result } = renderHook(() => useSessionMentions(input, 0, { currentProjectPath: '/p' }));
    expect(result.current.sessionMentions).toEqual([
      {
        label: 'Hello world',
        projectPath: '/repo/a',
        appSessionId: 'app-1234abcd-ffff-0000-1111-222233334444',
      },
    ]);
    expect(result.current.sessionMentionRegex).not.toBeNull();
    expect(
      result.current.sessionMentionSet.has(
        '*[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)'
      )
    ).toBe(true);
  });

  it('clears debounce timer on unmount', () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { unmount } = renderHook(
      ({ input, pos }) => useSessionMentions(input, pos, { currentProjectPath: '/p' }),
      {
        initialProps: { input: '*x', pos: 2 },
      }
    );
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/hooks/useSessionMentions.test.ts`
Expected: FAIL with `Cannot find module '@/hooks/useSessionMentions'`.

- [ ] **Step 3: Create the hook**

Create `src/hooks/useSessionMentions.ts`:

```typescript
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type React from 'react';

const log = createLogger('useSessionMentions');

export interface SessionPickerItem {
  id: string;
  summary: string;
  projectPath: string;
  projectName: string;
  lastActivity: string;
  provider: string;
  lastUserMessage: string | null;
  branch: string | null;
}

export interface SessionMentionRef {
  label: string;
  projectPath: string;
  appSessionId: string;
}

interface UseSessionMentionsOptions {
  currentProjectPath: string;
  excludeIds?: string[];
}

interface UseSessionMentionsReturn {
  showSessionDropdown: boolean;
  filteredSessions: SessionPickerItem[];
  selectedIndex: number;
  starPosition: number;
  sessionMentions: SessionMentionRef[];
  sessionMentionRegex: RegExp | null;
  sessionMentionSet: Set<string>;
  setShowSessionDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>;
  addMention: (session: { id: string; projectPath: string; title: string }) => string;
}

const SESSION_MENTION_RE = /\*\[([^\]]+)\]\(([^)]+)::(app-[a-zA-Z0-9-]+)\)/g;

export function useSessionMentions(
  input: string,
  cursorPosition: number,
  options: UseSessionMentionsOptions
): UseSessionMentionsReturn {
  const { currentProjectPath, excludeIds } = options;
  const [showSessionDropdown, setShowSessionDropdown] = useState(false);
  const [filteredSessions, setFilteredSessions] = useState<SessionPickerItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [starPosition, setStarPosition] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const excludeKey = (excludeIds ?? []).join(',');

  // Detect `*` and search.
  useEffect(() => {
    const textBeforeCursor = input.slice(0, cursorPosition);
    const lastStar = textBeforeCursor.lastIndexOf('*');

    if (lastStar !== -1) {
      const textAfterStar = textBeforeCursor.slice(lastStar + 1);
      // Open immediately with no query, keep open while no whitespace.
      if (!/[\s\n]/.test(textAfterStar)) {
        setStarPosition(lastStar);

        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
          const params = new URLSearchParams();
          params.set('q', textAfterStar);
          if (currentProjectPath) params.set('projectPath', currentProjectPath);
          if (excludeKey) params.set('excludeIds', excludeKey);

          try {
            const res = await authenticatedFetch(
              `/api/internal/knowledge/session-links/search?${params.toString()}`
            );
            if (res.ok) {
              const data = (await res.json()) as { sessions: SessionPickerItem[] };
              setFilteredSessions(data.sessions ?? []);
              setShowSessionDropdown(true);
              setSelectedIndex(-1);
            } else {
              setShowSessionDropdown(false);
            }
          } catch (err) {
            log.warn('session search failed', { err });
            setShowSessionDropdown(false);
          }
        }, 300);
        return;
      }
    }

    setShowSessionDropdown(false);
    setStarPosition(-1);
  }, [input, cursorPosition, currentProjectPath, excludeKey]);

  const sessionMentions = useMemo(() => {
    const refs: SessionMentionRef[] = [];
    SESSION_MENTION_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SESSION_MENTION_RE.exec(input)) !== null) {
      refs.push({ label: match[1], projectPath: match[2], appSessionId: match[3] });
    }
    return refs;
  }, [input]);

  const sessionMentionRegex = useMemo(() => {
    if (sessionMentions.length === 0) return null;
    return /(\*\[[^\]]+\]\([^)]+::app-[a-zA-Z0-9-]+\))/g;
  }, [sessionMentions]);

  const sessionMentionSet = useMemo(
    () => new Set(sessionMentions.map((m) => `*[${m.label}](${m.projectPath}::${m.appSessionId})`)),
    [sessionMentions]
  );

  const addMention = useCallback(
    (session: { id: string; projectPath: string; title: string }): string => {
      const safeTitle = session.title.replace(/[\r\n\]]+/g, ' ').trim();
      const label = safeTitle.length > 60 ? `${safeTitle.slice(0, 60)}...` : safeTitle;
      return `*[${label}](${session.projectPath}::${session.id})`;
    },
    []
  );

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );

  return {
    showSessionDropdown,
    filteredSessions,
    selectedIndex,
    starPosition,
    sessionMentions,
    sessionMentionRegex,
    sessionMentionSet,
    setShowSessionDropdown,
    setSelectedIndex,
    addMention,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/hooks/useSessionMentions.test.ts`
Expected: PASS, all 12 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useSessionMentions.ts src/__tests__/hooks/useSessionMentions.test.ts
git commit -m "feat(chat): add useSessionMentions hook for * trigger"
```

---

## Task 5: `SessionMentionDropdown` component

**Files:**

- Create: `src/features/chat/components/ChatInput/SessionMentionDropdown.tsx`
- Test: `src/__tests__/features/chat/SessionMentionDropdown.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/features/chat/SessionMentionDropdown.test.tsx`:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SessionMentionDropdown from '@/features/chat/components/ChatInput/SessionMentionDropdown';
import type { SessionPickerItem } from '@/hooks/useSessionMentions';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) => {
      if (key === 'fileTree.justNow') return '刚刚';
      if (key === 'fileTree.minAgo') return `${opts?.count}分钟前`;
      if (key === 'fileTree.hoursAgo') return `${opts?.count}小时前`;
      if (key === 'fileTree.daysAgo') return `${opts?.count}天前`;
      return key;
    },
  }),
}));

const session = (overrides: Partial<SessionPickerItem> = {}): SessionPickerItem => ({
  id: 'app-1234abcd-ffff-0000-1111-222233334444',
  summary: '看 pge v2 剩一些 backlog',
  projectPath: '/Users/me/projects/claudecodeui',
  projectName: 'claudecodeui',
  lastActivity: new Date().toISOString(),
  provider: 'claude',
  lastUserMessage: '看 pge v2 剩一些 backlog,主要还需要做哪些事',
  branch: 'main',
  ...overrides,
});

describe('SessionMentionDropdown', () => {
  it('renders empty state when no sessions', () => {
    render(
      <SessionMentionDropdown
        sessions={[]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/无匹配会话|No matching sessions/i)).toBeInTheDocument();
  });

  it('shows lastUserMessage as title when present', () => {
    render(
      <SessionMentionDropdown
        sessions={[session()]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/主要还需要做哪些事/)).toBeInTheDocument();
  });

  it('falls back to summary when no lastUserMessage', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ lastUserMessage: null, summary: 'fallback summary' })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText('fallback summary')).toBeInTheDocument();
  });

  it('renders worktree project label as parent/worktreeName', () => {
    const s = session({
      projectPath: '/Users/me/projects/claudecodeui/.worktrees/feat-x',
    });
    render(
      <SessionMentionDropdown
        sessions={[s]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui\/feat-x/)).toBeInTheDocument();
  });

  it('renders branch when present', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ branch: 'feature/x' })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/feature\/x/)).toBeInTheDocument();
  });

  it('hides branch segment when branch is null', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ branch: null })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    // No "·" between project label and time when branch missing
    expect(screen.queryByText(/main|feature\/x/)).not.toBeInTheDocument();
  });

  it('renders short app-id', () => {
    render(
      <SessionMentionDropdown
        sessions={[session()]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText('app-1234abcd')).toBeInTheDocument();
  });

  it('fires onSelect on click', () => {
    const onSelect = vi.fn();
    const s = session();
    render(
      <SessionMentionDropdown
        sessions={[s]}
        selectedIndex={-1}
        onSelect={onSelect}
        onHover={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /看 pge|主要还需要做哪些事/ }));
    expect(onSelect).toHaveBeenCalledWith(s);
  });

  it('applies highlighted style when selectedIndex matches', () => {
    const { container } = render(
      <SessionMentionDropdown
        sessions={[session(), session({ id: 'app-other-id-here-aaaa-bbbb-cccccccc' })]}
        selectedIndex={1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    const items = container.querySelectorAll('[data-session-item]');
    expect(items[1].getAttribute('data-selected')).toBe('true');
    expect(items[0].getAttribute('data-selected')).toBe('false');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/features/chat/SessionMentionDropdown.test.tsx`
Expected: FAIL — component does not exist.

- [ ] **Step 3: Create the component**

Create `src/features/chat/components/ChatInput/SessionMentionDropdown.tsx`:

```typescript
import React from 'react';
import { useTranslation } from 'react-i18next';

import { formatRelativeTime } from '@/utils/fileUtils';

import type { SessionPickerItem } from '@/hooks/useSessionMentions';

interface SessionMentionDropdownProps {
  sessions: SessionPickerItem[];
  selectedIndex: number;
  onSelect: (session: SessionPickerItem) => void;
  onHover: (index: number) => void;
}

const SHORT_ID_LEN = 'app-XXXXXXXX'.length; // 12

/** Strip leading `app-` then take first 8 hex-ish chars. */
function shortId(appSessionId: string): string {
  return appSessionId.slice(0, SHORT_ID_LEN);
}

/** Convert a project path into a short, human label. */
function projectLabel(projectPath: string): string {
  const m = projectPath.match(/^(.*)\/\.worktrees\/([^/]+)$/);
  if (m) {
    const parent = m[1].split('/').pop() ?? m[1];
    return `${parent}/${m[2]}`;
  }
  return projectPath.split('/').pop() ?? projectPath;
}

function title(s: SessionPickerItem): string {
  const t = s.lastUserMessage?.trim() || s.summary?.trim();
  if (!t) return '(无标题)';
  return t.length > 60 ? `${t.slice(0, 60)}...` : t;
}

const SessionMentionDropdown: React.FC<SessionMentionDropdownProps> = ({
  sessions,
  selectedIndex,
  onSelect,
  onHover,
}) => {
  const { t } = useTranslation();

  if (sessions.length === 0) {
    return (
      <div className="absolute bottom-full mb-1 left-0 w-[28rem] max-w-[90vw] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg px-3 py-2 text-sm text-gray-500">
        无匹配会话
      </div>
    );
  }

  return (
    <div
      role="listbox"
      className="absolute bottom-full mb-1 left-0 w-[28rem] max-w-[90vw] max-h-72 overflow-y-auto rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg"
    >
      {sessions.map((s, i) => {
        const selected = i === selectedIndex;
        const label = projectLabel(s.projectPath);
        const branchSeg = s.branch ? ` · ${s.branch}` : '';
        const time = formatRelativeTime(s.lastActivity, t as never);

        return (
          <button
            type="button"
            key={s.id}
            data-session-item
            data-selected={selected ? 'true' : 'false'}
            onClick={() => onSelect(s)}
            onMouseEnter={() => onHover(i)}
            className={`w-full text-left px-3 py-2 border-b border-gray-100 dark:border-gray-700 last:border-b-0 ${
              selected ? 'bg-purple-50 dark:bg-purple-900/30' : 'hover:bg-gray-50 dark:hover:bg-gray-700/40'
            }`}
          >
            <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{title(s)}</div>
            <div className="flex items-center justify-between mt-0.5">
              <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                📁 {label}
                {branchSeg}
                {' · '}
                {time}
              </div>
              <div className="text-[10px] font-mono text-gray-400 dark:text-gray-500 shrink-0 ml-2">
                {shortId(s.id)}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default SessionMentionDropdown;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/features/chat/SessionMentionDropdown.test.tsx`
Expected: PASS, all 9 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/ChatInput/SessionMentionDropdown.tsx src/__tests__/features/chat/SessionMentionDropdown.test.tsx
git commit -m "feat(chat): add SessionMentionDropdown picker UI"
```

---

## Task 6: `SessionRefBadge` component

**Files:**

- Create: `src/features/chat/components/SessionRefBadge.tsx`
- Test: `src/__tests__/features/chat/SessionRefBadge.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/features/chat/SessionRefBadge.test.tsx`:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SessionRefBadge from '@/features/chat/components/SessionRefBadge';

describe('SessionRefBadge', () => {
  it('renders project label and title', () => {
    render(
      <SessionRefBadge
        title="My session"
        projectPath="/repo/claudecodeui"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui/)).toBeInTheDocument();
    expect(screen.getByText(/My session/)).toBeInTheDocument();
  });

  it('renders worktree label as parent/worktreeName', () => {
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/claudecodeui/.worktrees/feat-x"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui\/feat-x/)).toBeInTheDocument();
  });

  it('fires onNavigate with (projectPath, appSessionId) on click', () => {
    const onNavigate = vi.fn();
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/a"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={onNavigate}
      />
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onNavigate).toHaveBeenCalledWith(
      '/repo/a',
      'app-1234abcd-ffff-0000-1111-222233334444'
    );
  });

  it('renders a non-clickable span when onNavigate is omitted', () => {
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/a"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
      />
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/t/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/features/chat/SessionRefBadge.test.tsx`
Expected: FAIL — component does not exist.

- [ ] **Step 3: Create the component**

Create `src/features/chat/components/SessionRefBadge.tsx`:

```typescript
import React from 'react';

interface SessionRefBadgeProps {
  title: string;
  projectPath: string;
  appSessionId: string;
  onNavigate?: (projectPath: string, appSessionId: string) => void;
}

function projectLabel(projectPath: string): string {
  const m = projectPath.match(/^(.*)\/\.worktrees\/([^/]+)$/);
  if (m) {
    const parent = m[1].split('/').pop() ?? m[1];
    return `${parent}/${m[2]}`;
  }
  return projectPath.split('/').pop() ?? projectPath;
}

const BADGE_CLASS =
  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 align-baseline';

const SessionRefBadge: React.FC<SessionRefBadgeProps> = ({
  title,
  projectPath,
  appSessionId,
  onNavigate,
}) => {
  const label = projectLabel(projectPath);
  const content = (
    <>
      <span aria-hidden="true">📁</span>
      <span className="opacity-75">{label}</span>
      <span className="opacity-50">·</span>
      <span>{title}</span>
    </>
  );

  if (!onNavigate) {
    return <span className={BADGE_CLASS}>{content}</span>;
  }

  return (
    <button
      type="button"
      className={`${BADGE_CLASS} hover:bg-purple-200 dark:hover:bg-purple-800/60 cursor-pointer`}
      title={`${projectPath} · ${appSessionId}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onNavigate(projectPath, appSessionId);
      }}
    >
      {content}
    </button>
  );
};

export default SessionRefBadge;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/features/chat/SessionRefBadge.test.tsx`
Expected: PASS, all 4 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/SessionRefBadge.tsx src/__tests__/features/chat/SessionRefBadge.test.tsx
git commit -m "feat(chat): add SessionRefBadge clickable chip"
```

---

## Task 7: Highlight session mentions inside the textarea

**Files:**

- Modify: `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx`
- Test: `src/__tests__/features/chat/TextareaWithHighlight.session.test.tsx`

- [ ] **Step 1: Read the current file to understand the structure**

Run: `Read TextareaWithHighlight.tsx`

Identify:

- The props it accepts (file/knowledge regex + sets).
- Where `renderInputWithMentions` builds the combined regex and splits the text.
- Where the colored span for knowledge mentions is emitted.

- [ ] **Step 2: Write the failing test**

Create `src/__tests__/features/chat/TextareaWithHighlight.session.test.tsx`:

```typescript
import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { createRef } from 'react';

import TextareaWithHighlight from '@/features/chat/components/ChatInput/TextareaWithHighlight';

describe('TextareaWithHighlight session mention rendering', () => {
  it('renders a purple chip for *[title](path::app-id) segments', () => {
    const ref = createRef<HTMLTextAreaElement>();
    const sessionRegex = /(\*\[[^\]]+\]\([^)]+::app-[a-zA-Z0-9-]+\))/g;
    const mention = '*[Hello](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    const sessionSet = new Set([mention]);

    const { container } = render(
      <TextareaWithHighlight
        ref={ref}
        value={`prefix ${mention} suffix`}
        onChange={() => {}}
        onKeyDown={() => {}}
        onSelect={() => {}}
        sessionMentionRegex={sessionRegex}
        sessionMentionSet={sessionSet}
      />
    );

    const chip = container.querySelector('[data-session-chip]');
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain('Hello');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/__tests__/features/chat/TextareaWithHighlight.session.test.tsx`
Expected: FAIL — props not recognized, no `data-session-chip` in DOM.

- [ ] **Step 4: Extend the component**

In `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx`:

1. Add the two new optional props to the props interface (place next to the existing `knowledgeMentionRegex` / `knowledgeMentionSet`):
   ```typescript
   sessionMentionRegex?: RegExp | null;
   sessionMentionSet?: Set<string>;
   ```
2. Destructure them in the component signature.
3. In `renderInputWithMentions` (the function that builds the combined regex and splits the text), include the session regex in the combination:
   - Build a single super-regex by combining file, knowledge, and session capture-groups. If `sessionMentionRegex` is provided, append its source as an alternation.
   - When iterating parts, after the existing `knowledgeMentionSet?.has(part)` branch, add a new branch:
     ```typescript
     if (sessionMentionSet?.has(part)) {
       const m = part.match(/^\*\[([^\]]+)\]\(([^)]+)::(app-[a-zA-Z0-9-]+)\)$/);
       const title = m?.[1] ?? part;
       const projectPath = m?.[2] ?? '';
       const segments = projectPath.match(/^(.*)\/\.worktrees\/([^/]+)$/);
       const projectLabel = segments
         ? `${segments[1].split('/').pop() ?? segments[1]}/${segments[2]}`
         : projectPath.split('/').pop() ?? projectPath;
       return (
         <span
           key={`${part}-${idx}`}
           data-session-chip
           className="bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 rounded px-1 py-0.5"
         >
           📁 {projectLabel} · {title}
         </span>
       );
     }
     ```
4. Update the combined regex used to split the string so that session mentions are tokenized as a single part. Pattern:
   ```typescript
   const combinedSource = [
     fileMentionRegex?.source,
     knowledgeMentionRegex?.source,
     sessionMentionRegex?.source,
   ]
     .filter(Boolean)
     .join('|');
   const combined = combinedSource ? new RegExp(combinedSource, 'g') : null;
   ```
   (Adapt to the existing local naming if it differs.)

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/__tests__/features/chat/TextareaWithHighlight.session.test.tsx`
Expected: PASS.

- [ ] **Step 6: Run the full TextareaWithHighlight test suite to catch regressions**

Run: `npx vitest run src/__tests__/features/chat/TextareaWithHighlight`
Expected: all tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src/features/chat/components/ChatInput/TextareaWithHighlight.tsx src/__tests__/features/chat/TextareaWithHighlight.session.test.tsx
git commit -m "feat(chat): highlight *session refs in textarea as purple chips"
```

---

## Task 8: Render session refs as `SessionRefBadge` in Markdown

**Files:**

- Modify: `src/features/chat/components/Markdown.tsx`
- Test: `src/__tests__/features/chat/Markdown.session-ref.test.tsx`

The trick: react-markdown sees `*[title](path::app-id)` and would parse `*` as a stray emphasis marker. Solution: a pre-pass converts `*[title](path::app-id)` → `[title](session-ref:path::app-id)` so markdown treats it as a normal link with a custom URL scheme that our `a` override detects.

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/features/chat/Markdown.session-ref.test.tsx`:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import Markdown from '@/features/chat/components/Markdown';

describe('Markdown session reference rendering', () => {
  it('renders *[title](path::app-id) as SessionRefBadge', () => {
    const md =
      'see *[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444) please';
    render(
      <Markdown onNavigateToSession={() => {}}>{md}</Markdown>
    );
    expect(screen.getByText(/Hello world/)).toBeInTheDocument();
    // The leading asterisk is consumed, no stray * in output
    expect(screen.queryByText(/^\*$/)).toBeNull();
  });

  it('fires onNavigateToSession when the badge is clicked', () => {
    const onNav = vi.fn();
    const md =
      '*[t](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    render(<Markdown onNavigateToSession={onNav}>{md}</Markdown>);
    fireEvent.click(screen.getByRole('button'));
    expect(onNav).toHaveBeenCalledWith(
      '/repo/a',
      'app-1234abcd-ffff-0000-1111-222233334444'
    );
  });

  it('renders ordinary links unchanged', () => {
    render(<Markdown>{'[Google](https://google.com)'}</Markdown>);
    const link = screen.getByRole('link', { name: 'Google' });
    expect(link.getAttribute('href')).toBe('https://google.com');
  });

  it('preserves the leading * for non-session emphasis-like text', () => {
    render(<Markdown>{'this *is* bold-ish'}</Markdown>);
    // Italic rendering OK; we only care we did not crash.
    expect(screen.getByText(/bold-ish/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/features/chat/Markdown.session-ref.test.tsx`
Expected: FAIL — Markdown doesn't accept `onNavigateToSession`, link is rendered as `<a>`.

- [ ] **Step 3: Update Markdown.tsx**

Replace the relevant sections of `src/features/chat/components/Markdown.tsx`:

1. Update `MarkdownProps`:

   ```typescript
   interface MarkdownProps {
     children: string;
     className?: string;
     onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
   }
   ```

2. Add a preprocessor near `normalizeInlineCodeFences`:

   ```typescript
   /**
    * Convert `*[title](path::app-id)` segments into `[title](session-ref:path::app-id)`
    * so the leading `*` is consumed (avoiding stray emphasis / list bullets) and the
    * link picks up a custom URL scheme our `a` override can detect.
    */
   function preprocessSessionRefs(text: string): string {
     if (!text || typeof text !== 'string') return text;
     return text.replace(
       /\*\[([^\]]+)\]\(([^)]+)::(app-[a-zA-Z0-9-]+)\)/g,
       (_full, title, projectPath, appId) => `[${title}](session-ref:${projectPath}::${appId})`
     );
   }
   ```

3. Import `SessionRefBadge` at the top:

   ```typescript
   import SessionRefBadge from '@/features/chat/components/SessionRefBadge';
   ```

4. In the `Markdown` component, derive a components map that captures `onNavigateToSession`:

   ```typescript
   const Markdown: React.FC<MarkdownProps> = React.memo(
     ({ children, className, onNavigateToSession }) => {
       const content = normalizeInlineCodeFences(
         preprocessSessionRefs(unescapeWithMathProtection(String(children ?? '')))
       );
       const remarkPlugins = useMemo<PluggableList>(() => [remarkGfm, remarkMath], []);
       const rehypePlugins = useMemo<PluggableList>(() => [[rehypeKatex, { strict: false }]], []);

       const components = useMemo<Components>(
         () => ({
           ...markdownComponents,
           a: ({ href, children: linkChildren }: LinkProps) => {
             if (typeof href === 'string' && href.startsWith('session-ref:')) {
               const rest = href.slice('session-ref:'.length);
               const idx = rest.lastIndexOf('::app-');
               if (idx !== -1) {
                 const projectPath = rest.slice(0, idx);
                 const appSessionId = rest.slice(idx + 2);
                 const title = typeof linkChildren === 'string' ? linkChildren : String(linkChildren ?? '');
                 return (
                   <SessionRefBadge
                     title={title}
                     projectPath={projectPath}
                     appSessionId={appSessionId}
                     onNavigate={onNavigateToSession}
                   />
                 );
               }
             }
             return (
               <a
                 href={href}
                 className="text-blue-600 dark:text-blue-400 hover:underline"
                 target="_blank"
                 rel="noopener noreferrer"
               >
                 {linkChildren}
               </a>
             );
           },
         }),
         [onNavigateToSession]
       );

       return (
         <div className={className}>
           <ReactMarkdown
             remarkPlugins={remarkPlugins}
             rehypePlugins={rehypePlugins}
             components={components}
           >
             {content}
           </ReactMarkdown>
         </div>
       );
     }
   );
   Markdown.displayName = 'Markdown';
   ```

   Keep the existing `markdownComponents` map intact (just remove the `a:` entry from the static map since it's now overridden above, OR keep it and let the inline override take precedence by being last in the spread — either works).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/features/chat/Markdown.session-ref.test.tsx`
Expected: PASS, all 4 tests green.

- [ ] **Step 5: Run any existing Markdown tests to ensure no regression**

Run: `npx vitest run src/__tests__/features/chat/Markdown`
Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/features/chat/components/Markdown.tsx src/__tests__/features/chat/Markdown.session-ref.test.tsx
git commit -m "feat(chat): render *session refs as SessionRefBadge in Markdown"
```

---

## Task 9: `selectSession` selection handler

**Files:**

- Modify: `src/features/chat/components/ChatInput/useSelectionHandlers.ts`
- Test: `src/__tests__/features/chat/useSelectionHandlers.session.test.tsx`

- [ ] **Step 1: Read the current file to mirror selectFile / selectKnowledge**

Run: `Read useSelectionHandlers.ts`

Find the existing `selectFile` (or `selectKnowledge`) function — it accepts `(file, atSymbolPosition, setInput, setCursorPosition, textareaRef)` and replaces the `@<query>` region. Use that signature exactly.

- [ ] **Step 2: Write the failing test**

Create `src/__tests__/features/chat/useSelectionHandlers.session.test.tsx`:

```typescript
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { createRef } from 'react';

import { useSelectionHandlers } from '@/features/chat/components/ChatInput/useSelectionHandlers';

describe('useSelectionHandlers.selectSession', () => {
  it('replaces *<query> at starPosition with the markdown reference', () => {
    const { result } = renderHook(() => useSelectionHandlers(/* args as required */));
    const setInput = vi.fn();
    const setCursor = vi.fn();
    const textareaRef = createRef<HTMLTextAreaElement>();
    const input = 'hello *foo bar';
    const starPosition = 6; // index of '*'

    act(() => {
      result.current.selectSession(
        {
          id: 'app-1234abcd-ffff-0000-1111-222233334444',
          projectPath: '/repo/a',
          title: 'My session',
        },
        starPosition,
        input,
        setInput,
        setCursor,
        textareaRef
      );
    });

    const expectedInsert = '*[My session](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    expect(setInput).toHaveBeenCalledWith(`hello ${expectedInsert} bar`);
  });
});
```

> Adjust the renderHook arguments to whatever `useSelectionHandlers` actually takes in the existing file. The shape is `useSelectionHandlers(dependencies)` — match the existing call site in `ChatInput/index.tsx`.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/__tests__/features/chat/useSelectionHandlers.session.test.tsx`
Expected: FAIL — `selectSession` does not exist.

- [ ] **Step 4: Add `selectSession`**

In `useSelectionHandlers.ts`, mirror `selectFile`. Add to the returned object:

```typescript
const selectSession = useCallback(
  (
    session: { id: string; projectPath: string; title: string },
    starPosition: number,
    currentInput: string,
    setInput: (v: string) => void,
    setCursorPosition: (n: number) => void,
    textareaRef: React.RefObject<HTMLTextAreaElement>
  ) => {
    if (starPosition < 0) return;
    const safeTitle = session.title.replace(/[\r\n\]]+/g, ' ').trim();
    const label = safeTitle.length > 60 ? `${safeTitle.slice(0, 60)}...` : safeTitle;
    const insert = `*[${label}](${session.projectPath}::${session.id})`;

    // Find the end of the current query (whitespace or newline, or end of string).
    const tail = currentInput.slice(starPosition + 1);
    const endOffset = tail.search(/[\s\n]/);
    const queryEnd = endOffset === -1 ? currentInput.length : starPosition + 1 + endOffset;

    const before = currentInput.slice(0, starPosition);
    const after = currentInput.slice(queryEnd);
    const next = `${before}${insert}${after}`;
    setInput(next);

    const nextCursor = before.length + insert.length;
    setCursorPosition(nextCursor);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(nextCursor, nextCursor);
      }
    });
  },
  []
);

// ...
return { ...existingReturn, selectSession };
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/__tests__/features/chat/useSelectionHandlers.session.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/features/chat/components/ChatInput/useSelectionHandlers.ts src/__tests__/features/chat/useSelectionHandlers.session.test.tsx
git commit -m "feat(chat): add selectSession handler that inserts *session ref"
```

---

## Task 10: Extend keyboard handlers for the session dropdown

**Files:**

- Modify: `src/features/chat/components/ChatInput/useKeyboardHandlers.ts`

- [ ] **Step 1: Read the current file**

Find the block that handles `showKnowledgeDropdown` for ArrowDown/Up/Tab/Enter/Escape. Mirror it for sessions.

- [ ] **Step 2: Update the signature and behavior**

Add to the hook's options:

```typescript
showSessionDropdown?: boolean;
sessionSelectedIndex?: number;
filteredSessions?: SessionPickerItem[];
setSessionSelectedIndex?: React.Dispatch<React.SetStateAction<number>>;
setShowSessionDropdown?: React.Dispatch<React.SetStateAction<boolean>>;
onSelectSession?: (s: SessionPickerItem) => void;
```

Inside `handleKeyDown`, place this branch **before** the knowledge branch (same precedence as knowledge has over file):

```typescript
if (showSessionDropdown && filteredSessions && filteredSessions.length > 0) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setSessionSelectedIndex?.((i) => Math.min(i + 1, filteredSessions.length - 1));
    return;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    setSessionSelectedIndex?.((i) => Math.max(i - 1, 0));
    return;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    if (sessionSelectedIndex !== undefined && sessionSelectedIndex >= 0) {
      e.preventDefault();
      onSelectSession?.(filteredSessions[sessionSelectedIndex]);
      setShowSessionDropdown?.(false);
      return;
    }
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    setShowSessionDropdown?.(false);
    return;
  }
}
```

> No new dedicated unit test for this file — coverage comes from the wider ChatInput integration test plus existing keyboard handler tests. Run them to confirm no regression:
>
> Run: `npx vitest run src/__tests__/features/chat/useKeyboardHandlers`
> Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/features/chat/components/ChatInput/useKeyboardHandlers.ts
git commit -m "feat(chat): keyboard nav for session mention dropdown"
```

---

## Task 11: Wire `useSessionMentions` into `ChatInput`

**Files:**

- Modify: `src/features/chat/components/ChatInput/index.tsx`

- [ ] **Step 1: Read the current file**

Find:

- Where `useFileMentions` and `useKnowledgeMentions` are called.
- Where their results are passed into `TextareaWithHighlight`, `useKeyboardHandlers`, and `useSelectionHandlers`.
- Where `currentSessionId` and `currentProjectPath` (or equivalents) are available.
- Where the knowledge dropdown is rendered (so we can render the session dropdown next to it).
- Where `handleSubmit` strips knowledge mentions for display — we keep session mentions intact (no stripping; they're useful both for AI and for the rendered badge).

- [ ] **Step 2: Add the hook call**

Near the existing hook calls:

```typescript
const {
  showSessionDropdown,
  filteredSessions,
  selectedIndex: sessionSelectedIndex,
  starPosition,
  sessionMentionRegex,
  sessionMentionSet,
  setShowSessionDropdown,
  setSelectedIndex: setSessionSelectedIndex,
} = useSessionMentions(input, cursorPosition, {
  currentProjectPath: projectPath, // whatever the existing prop is
  excludeIds: currentSessionId ? [currentSessionId] : [],
});
```

- [ ] **Step 3: Pass new props to `TextareaWithHighlight`**

```tsx
<TextareaWithHighlight
  /* existing props */
  sessionMentionRegex={sessionMentionRegex}
  sessionMentionSet={sessionMentionSet}
/>
```

- [ ] **Step 4: Wire the dropdown**

Below the existing knowledge dropdown, add:

```tsx
{
  showSessionDropdown && (
    <SessionMentionDropdown
      sessions={filteredSessions}
      selectedIndex={sessionSelectedIndex}
      onSelect={(s) => {
        selectSession(
          { id: s.id, projectPath: s.projectPath, title: s.lastUserMessage || s.summary || s.id },
          starPosition,
          input,
          setInput,
          setCursorPosition,
          textareaRef
        );
        setShowSessionDropdown(false);
      }}
      onHover={setSessionSelectedIndex}
    />
  );
}
```

Add import at the top:

```typescript
import SessionMentionDropdown from '@/features/chat/components/ChatInput/SessionMentionDropdown';
import { useSessionMentions } from '@/hooks/useSessionMentions';
```

- [ ] **Step 5: Pass new fields into `useKeyboardHandlers`**

```typescript
useKeyboardHandlers({
  /* existing */
  showSessionDropdown,
  sessionSelectedIndex,
  filteredSessions,
  setSessionSelectedIndex,
  setShowSessionDropdown,
  onSelectSession: (s) =>
    selectSession(
      { id: s.id, projectPath: s.projectPath, title: s.lastUserMessage || s.summary || s.id },
      starPosition,
      input,
      setInput,
      setCursorPosition,
      textareaRef
    ),
});
```

- [ ] **Step 6: Run typecheck and a focused vitest on ChatInput**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: no errors.

Run: `npx vitest run src/__tests__/features/chat/ChatInput`
Expected: existing tests PASS (no behavior changes to legacy paths).

- [ ] **Step 7: Commit**

```bash
git add src/features/chat/components/ChatInput/index.tsx
git commit -m "feat(chat): wire * session-reference picker into ChatInput"
```

---

## Task 12: Pass `onNavigateToSession` from `ChatInterface` into `Markdown`

**Files:**

- Audit: `src/features/chat/components/ChatInterface.tsx` and any descendant that renders message bodies via `<Markdown>`.

This step is wiring-only; if the Markdown component is invoked in multiple places, every call site that renders user messages or assistant messages should forward `onNavigateToSession`.

- [ ] **Step 1: Find every `<Markdown` usage**

Run: `Grep '<Markdown' src/features/chat/components`

For each site rendering chat content (not toolbar/code-block previews), pass `onNavigateToSession={onNavigateToSession}` (the prop already exists on `ChatInterface`).

- [ ] **Step 2: Manual end-to-end smoke**

Start the dev server (if not running) and use the `agent-browser` skill (`--session feature-session-quick-ref-smoke`):

1. Log in as `test`/`test1234`.
2. Open any existing session.
3. Type `*` → expect dropdown.
4. Filter, pick a cross-project session.
5. Confirm the inserted text is `*[title](path::app-id)` and the chip is purple.
6. Send the message.
7. In the rendered bubble, click the purple badge → expect navigation to the referenced session.
8. Close the agent-browser session.

- [ ] **Step 3: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx # and other touched call sites
git commit -m "feat(chat): plumb onNavigateToSession into Markdown for session refs"
```

---

## Task 13: Quality gate + plan-level commit

- [ ] **Step 1: Run full check**

Run: `npm run check`
Expected: typecheck + lint + format all PASS.

- [ ] **Step 2: Run full test suites**

Run: `npm run test:backend -- git-branch-cache app-sessions-search internal-knowledge-search`
Run: `npx vitest run src/__tests__/hooks/useSessionMentions src/__tests__/features/chat/SessionMentionDropdown src/__tests__/features/chat/SessionRefBadge src/__tests__/features/chat/TextareaWithHighlight.session src/__tests__/features/chat/Markdown.session-ref src/__tests__/features/chat/useSelectionHandlers.session`
Expected: all PASS.

- [ ] **Step 3: Verify no unrelated diffs**

Run: `git status` and `git diff main..HEAD --stat`
Expected: only the files listed in the File Structure table. No drive-by edits.

- [ ] **Step 4: Pause for user merge approval (per project policy)**

Do NOT merge to main. Report back to the user with the branch name and summary of the touched files.

---

## Notes for the implementer

- **Don't add features beyond the spec.** No fuzzy search, no inline preview-on-hover for the dropdown, no auto-add to `linkedSessionIds`.
- **Keep all logging discipline**: every new module uses `createLogger`. No raw `console.*`.
- **Pre-commit hooks** will reformat Markdown tables. That's expected — re-stage and commit if prettier rewrites this plan.
- If you hit an unexpected obstacle, follow the project's debugging discipline: log → reproduce → fix root cause once. Don't pile on guesses.
- If a regression test is needed for a bug discovered during implementation, place it under `src/__tests__/regressions/session-mention-<summary>.test.tsx` or `server/__tests__/regressions/session-search-<summary>.test.ts`.
