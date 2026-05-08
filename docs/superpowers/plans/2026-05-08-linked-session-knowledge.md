# Linked Session Knowledge at Creation Time — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow specifying multiple sessions to link at session creation time, so the new session's first-turn knowledge injection already includes session-scoped knowledge from those linked sessions.

**Architecture:** Add `linkedSessionIds: string[]` optional parameter to the backend `/sessions/create` API, propagate it through the MCP `new_session` tool and the CCUI `new_session` action. The existing `knowledge-injection.ts` scope expansion logic already handles linked sessions — the only gap is that links don't exist at first-turn time.

**Tech Stack:** TypeScript (backend), Python (MCP server)

---

## File Structure

| Action | File                                                               | Responsibility                                                        |
| ------ | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Modify | `server/routes/internal/sessions.ts`                               | Accept `linkedSessionIds` in request body, create bidirectional links |
| Modify | `mcp-server/session_tools.py`                                      | Add `linked_session_ids` param to `create_session`, pass to API       |
| Create | `server/__tests__/regressions/sessions-linked-session-ids.test.ts` | Integration test for the new parameter                                |

---

### Task 1: Backend API — Accept `linkedSessionIds` in `/sessions/create`

**Files:**

- Modify: `server/routes/internal/sessions.ts:210-222` (destructure new field)
- Modify: `server/routes/internal/sessions.ts:453-463` (create links after parent link)

- [ ] **Step 1: Add `linkedSessionIds` to request body destructuring**

In `server/routes/internal/sessions.ts`, line 210-222, add `linkedSessionIds` to the destructured fields:

```typescript
const {
  projectPath,
  message,
  sessionId,
  model,
  provider,
  permissionPolicy,
  enablePermissionHook,
  fromProjectPath,
  parentSessionId,
  fromSessionId: callerFromSessionId,
  toolsSettings: requestToolsSettings,
  linkedSessionIds,
} = req.body;
```

- [ ] **Step 2: Add link creation logic after the existing parent_child block**

After the existing `parent_child` link creation (line ~463), insert:

```typescript
// Create additional session links from linkedSessionIds (best-effort)
if (Array.isArray(linkedSessionIds) && linkedSessionIds.length > 0) {
  let linked = 0;
  for (const srcId of linkedSessionIds) {
    if (typeof srcId === 'string' && srcId.startsWith('app-') && srcId !== appSessionId) {
      knowledgeRepo.insertSessionLink(srcId, appSessionId, 'manual');
      knowledgeRepo.insertSessionLink(appSessionId, srcId, 'manual');
      linked++;
    }
  }
  if (linked > 0) {
    log.info('Session links created (linkedSessionIds)', {
      session: appSessionId.slice(0, 16),
      linkedCount: linked,
    });
  }
}
```

Key design decisions:

- Link type is `'manual'` (not `parent_child`) — semantically these are knowledge-sharing links, not parent-child callback relationships.
- Bidirectional — both sessions can see each other's knowledge.
- Skips invalid entries silently (best-effort, matching existing pattern).
- Deduplicates with parent: if the same ID appears in both `parentSessionId` and `linkedSessionIds`, the `UNIQUE` constraint on `session_links` table handles it (INSERT OR IGNORE).

- [ ] **Step 3: Run typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/linked-session-knowledge && npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add server/routes/internal/sessions.ts
git commit -m "feat(sessions): accept linkedSessionIds in /sessions/create API

Allows specifying multiple sessions to link at creation time,
enabling first-turn knowledge injection from linked sessions."
```

---

### Task 2: MCP Tool — Add `linked_session_ids` parameter to `new_session`

**Files:**

- Modify: `mcp-server/session_tools.py:145-222` (add parameter and pass to API)

- [ ] **Step 1: Add `linked_session_ids` parameter to `create_session` function signature**

In `mcp-server/session_tools.py`, modify the `create_session` function signature (line 145-154):

```python
async def create_session(
    project_path: str,
    initial_message: str,
    model: Optional[str] = "claude-sonnet-4-6",
    provider: Optional[str] = "claude",
    permission_mode: Optional[str] = "auto_safe",
    enable_permission_hook: Optional[bool] = False,
    wait_for_session_id: Optional[bool] = True,
    parent_app_session_id: Optional[str] = None,
    parent_project_path: Optional[str] = None,
    linked_session_ids: Optional[list] = None,
) -> str:
```

- [ ] **Step 2: Update the docstring**

Add to the Args section (after `parent_project_path`):

```python
        linked_session_ids: Optional list of app-session-ids to link for cross-session
            knowledge sharing. The new session's first turn will have access to
            session-scoped knowledge from these sessions. Bidirectional links are created.
```

- [ ] **Step 3: Pass `linkedSessionIds` in the API request body**

In the `json={}` dict of the POST request (around line 210-221), add the field:

```python
json={
    "projectPath": project_path,
    "message": final_message,
    "model": model,
    "provider": provider,
    "permissionPolicy": {"mode": permission_mode},
    "enablePermissionHook": enable_permission_hook,
    "fromProjectPath": from_project_path,
    "parentSessionId": parent_app_session_id or None,
    "fromSessionId": os.environ.get("APP_SESSION_ID", "") or None,
    "linkedSessionIds": linked_session_ids or None,
},
```

- [ ] **Step 4: Run uv sync (in case of dependency changes — none expected but good practice)**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/linked-session-knowledge/mcp-server && uv sync`
Expected: No changes (dependencies unchanged).

- [ ] **Step 5: Commit**

```bash
git add mcp-server/session_tools.py
git commit -m "feat(mcp): add linked_session_ids param to new_session tool

Propagates the new parameter to the backend API, enabling
agents to specify knowledge-linked sessions at creation time."
```

---

### Task 3: Integration Test

**Files:**

- Create: `server/__tests__/regressions/sessions-linked-session-ids.test.ts`

- [ ] **Step 1: Write the integration test**

Create `server/__tests__/regressions/sessions-linked-session-ids.test.ts`:

```typescript
/**
 * Regression test: linkedSessionIds parameter in /sessions/create
 *
 * Verifies that passing linkedSessionIds at session creation time
 * results in session_links rows being created, enabling first-turn
 * knowledge injection from the linked sessions.
 */
import request from 'supertest';

interface TestConfig {
  BASE_URL: string;
  TEST_TIMEOUT: number;
}

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('POST /api/internal/sessions/create — linkedSessionIds', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  it('should create session links for each linkedSessionId', async () => {
    const fakeLinkedIds = [
      'app-aaaaaaaa-1111-2222-3333-444444444444',
      'app-bbbbbbbb-1111-2222-3333-444444444444',
    ];

    // Create a session with linkedSessionIds
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session',
        message: 'test message',
        model: 'claude-sonnet-4-6',
        linkedSessionIds: fakeLinkedIds,
      });

    // Session creation returns 200 with requestId (async start)
    expect(createRes.status).toBe(200);
    const { requestId } = createRes.body;
    expect(requestId).toBeTruthy();

    // Wait briefly for appSessionId to be assigned
    await new Promise((r) => setTimeout(r, 500));

    // Query session links for one of the linked IDs — the new session should appear as target
    const linksRes = await request(TEST_CONFIG.BASE_URL)
      .get(`/api/internal/knowledge/session-links/${fakeLinkedIds[0]}`)
      .set('Authorization', `Bearer ${token}`);

    expect(linksRes.status).toBe(200);
    expect(linksRes.body.links).toBeDefined();
    // At least one link should exist with our linked session as source
    const outgoing = linksRes.body.links.filter((l: any) => l.direction === 'outgoing');
    expect(outgoing.length).toBeGreaterThanOrEqual(1);
  });

  it('should ignore invalid entries in linkedSessionIds gracefully', async () => {
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session-invalid',
        message: 'test message',
        linkedSessionIds: ['not-valid', '', 123, null, 'app-valid-id-here'],
      });

    // Should still succeed — invalid entries are silently skipped
    expect(createRes.status).toBe(200);
    expect(createRes.body.requestId).toBeTruthy();
  });

  it('should work with empty linkedSessionIds array', async () => {
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectPath: '/tmp/test-linked-session-empty',
        message: 'test message',
        linkedSessionIds: [],
      });

    expect(createRes.status).toBe(200);
    expect(createRes.body.requestId).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run typecheck to ensure the test file compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/linked-session-knowledge && npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/sessions-linked-session-ids.test.ts
git commit -m "test: add integration test for linkedSessionIds parameter

Verifies that session links are created at session-creation time
and that invalid entries are handled gracefully."
```

---

### Task 4: Quality Check and Final Verification

- [ ] **Step 1: Run full quality checks**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/linked-session-knowledge && npm run check`
Expected: All checks pass (typecheck + lint + format).

- [ ] **Step 2: Fix any lint/format issues if found**

If lint or format errors occur, fix them and amend the relevant commit.

- [ ] **Step 3: Verify the complete diff looks correct**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/linked-session-knowledge && git log --oneline main..HEAD && git diff main..HEAD --stat`
Expected: 3 commits, 3 files changed (sessions.ts, session_tools.py, test file).
