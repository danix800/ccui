# Conductor i18n + Default-On Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add i18n coverage (en + zh-CN) to the entire conductor frontend stack (Hub UI, Inbox UI, FloatingHub, FAB) and flip the two server-side default flags `CONDUCTOR_ENABLED` / `CONDUCTOR_HUB_ENABLED` from `0` → `1` so conductor is on by default when the env var is unset.

**Architecture:**

- Introduce a new `conductor` i18n namespace (sibling of `common`, `sidebar`, `chat`, `settings`, `auth`, `codeEditor`) with two top-level sections that map cleanly onto Generator boundaries: `hub.*` + `floatingHub.*` + `fab.*` (G2 owns) and `inbox.*` (G3 owns). G3 runs after G2 so JSON edits never conflict in the sub-worktree cherry-pick.
- Replace every raw English literal in 14 conductor components with `t('conductor.<section>.<key>')`. Test assertions that match on English text keep working via the `fallbackLng: 'en'` default and the populated en/conductor.json.
- Server-side change is minimal: flip `defaultValue: 0` → `defaultValue: 1` on the two enabled-flag rows in `server/utils/knowledge-config.ts`. The three-tier precedence (DB row > env var > hardcoded default) and admin-editability via `/api/settings/knowledge` are preserved.

**Tech Stack:** React 18, react-i18next + i18next 23, TypeScript, vitest + React Testing Library, ESLint, Prettier.

**Scope guardrails (DO NOT TOUCH):**

- DO NOT modify `conductor.enabled` / `conductor_hub.enabled` semantics (admin can still set to 0 via UI; this PR only flips the unset-fallback).
- DO NOT change the i18n init pattern, fallback language, namespace separator, or detection order in `src/i18n/config.ts` beyond adding `conductor` to the `ns` array and the resources map.
- DO NOT touch any backend file outside `server/utils/knowledge-config.ts` and the affected `server/__tests__/regressions/*.test.ts` files.
- DO NOT run `npm run dev:stop` or any `kill`/`pkill`. The session lives on the dev server.
- DO NOT push the branch to origin.
- DO NOT widen scope to other conductor-adjacent code (no refactoring HubBoard's WS race, no rewriting InboxRow accordion logic — pure string extraction only).

---

## File Structure

**NEW files (G1):**

- `src/i18n/locales/en/conductor.json` — English source-of-truth keys
- `src/i18n/locales/zh-CN/conductor.json` — Simplified Chinese translations (full parity with en)

**MODIFIED files:**

**G1 — Foundation (3 features, parallel-safe):**

- `server/utils/knowledge-config.ts` — flip 2 `defaultValue` lines (L255, L344)
- `server/__tests__/regressions/conductor-config.test.ts` — update `cfg.enabled` assertion
- `server/__tests__/regressions/hub-config.test.ts` — update `cfg.enabled` assertion
- (other affected server tests; see F2 for discovery procedure)
- `src/i18n/config.ts` — register `conductor` namespace in resources map + `ns` array

**G2 — Hub UI i18n (4 features, depends G1):**

- `src/components/hub/HubBoard.tsx`
- `src/components/hub/ViewSegment.tsx`
- `src/components/hub/HotCard.tsx`
- `src/components/hub/WarmRow.tsx`
- `src/components/hub/CoolRow.tsx`
- `src/components/FloatingHub.tsx`
- `src/features/chat/components/ChatInterface.tsx` — single `t('fab.hub', 'Hub')` call needs key registered (NOT a code change)

**G3 — Inbox UI i18n (4 features, depends G1 + G2):**

- `src/pages/Inbox.tsx`
- `src/components/inbox/InboxTabs.tsx`
- `src/components/inbox/InboxEmpty.tsx`
- `src/components/inbox/InboxHeaderEntry.tsx`
- `src/components/inbox/InboxPopover.tsx`
- `src/components/inbox/InboxRow.tsx`
- `src/components/inbox/InboxRowExpanded.tsx`
- `src/components/inbox/InboxHistoryList.tsx`

**Out of scope (do NOT modify):**

- `src/components/inbox/InboxToast.tsx` — all visible text comes from backend payload (`item.summary`, `item.recommended_action`), zero hardcoded English.
- `src/pages/Hub.tsx` — 15-line wrapper, no user-visible strings.
- `src/hooks/useHubEnabled.ts`, `src/hooks/useInboxSnapshot.ts`, `src/components/hub/hubSidebarConfigCache.ts`, `src/utils/hub-ws.ts`, `src/utils/inbox-ws.ts` — no UI strings.

---

## i18n Key Convention (CANONICAL — Generators MUST use these exact keys)

Below is the complete `en/conductor.json` shape. Both en and zh-CN files MUST contain identical top-level structure; only string values differ.

```json
{
  "fab": {
    "hub": "Hub"
  },
  "floatingHub": {
    "title": "Conductor Hub",
    "openInNewTab": "Open Hub in a new tab",
    "close": "Close",
    "minimize": "Minimize",
    "restore": "Restore",
    "maximize": "Maximize"
  },
  "hub": {
    "title": "Conductor Hub",
    "subtitle": "Ranked tasks across all sessions, projects, and schedules.",
    "empty": "No ranked tasks yet. The hub agent will run after the next ranking trigger.",
    "bucketEmpty": "(empty)",
    "noRationale": "No rationale",
    "buckets": {
      "hot": "Hot",
      "warm": "Warm",
      "cool": "Cool"
    },
    "view": {
      "groupLabel": "View window",
      "today": "Today",
      "week": "Week",
      "all": "All"
    },
    "actions": {
      "pin": "Pin",
      "snooze": "Snooze",
      "markSeen": "Mark seen"
    },
    "aria": {
      "collapseRow": "Collapse row",
      "expandRow": "Expand row",
      "origin": "origin {{name}}"
    }
  },
  "inbox": {
    "title": "Triage Inbox",
    "subtitle": "Conductor-flagged items needing your judgment.",
    "unreadAria": "{{count}} unread inbox items",
    "tabs": {
      "active": "Active",
      "history": "History"
    },
    "empty": {
      "title": "✓ No active triages — conductor is watching",
      "subtitle": "New triages will appear here."
    },
    "popover": {
      "empty": "No active triages.",
      "viewAll": "View all"
    },
    "header": {
      "aria": "Open inbox",
      "title": "Inbox"
    },
    "history": {
      "loading": "Loading…",
      "loadMore": "Load more",
      "empty": "No history yet."
    },
    "row": {
      "isNew": "new",
      "nextSteps": "Next steps",
      "source": "Source: sig_{{sigId}} (batch of {{batchSize}})",
      "sessionRemoved": "Session removed",
      "actions": {
        "handle": "Mark handled",
        "dismiss": "Dismiss",
        "goto": "Go to session →"
      }
    }
  }
}
```

**zh-CN translations (canonical — Generators copy verbatim):**

```json
{
  "fab": {
    "hub": "Hub"
  },
  "floatingHub": {
    "title": "Conductor Hub",
    "openInNewTab": "在新标签页中打开 Hub",
    "close": "关闭",
    "minimize": "最小化",
    "restore": "还原",
    "maximize": "最大化"
  },
  "hub": {
    "title": "Conductor Hub",
    "subtitle": "跨会话、项目与定时任务的排序看板。",
    "empty": "暂无已排序任务。下一次排序触发后 Hub agent 会运行。",
    "bucketEmpty": "（空）",
    "noRationale": "无理由说明",
    "buckets": {
      "hot": "Hot",
      "warm": "Warm",
      "cool": "Cool"
    },
    "view": {
      "groupLabel": "时间窗口",
      "today": "今天",
      "week": "本周",
      "all": "全部"
    },
    "actions": {
      "pin": "置顶",
      "snooze": "暂缓",
      "markSeen": "标记已读"
    },
    "aria": {
      "collapseRow": "收起行",
      "expandRow": "展开行",
      "origin": "来源 {{name}}"
    }
  },
  "inbox": {
    "title": "待处理收件箱",
    "subtitle": "Conductor 标记需要你判断的项。",
    "unreadAria": "{{count}} 条未读收件",
    "tabs": {
      "active": "进行中",
      "history": "历史"
    },
    "empty": {
      "title": "✓ 暂无待处理 — Conductor 正在监听",
      "subtitle": "新的待处理项会在此出现。"
    },
    "popover": {
      "empty": "暂无待处理。",
      "viewAll": "查看全部"
    },
    "header": {
      "aria": "打开收件箱",
      "title": "收件箱"
    },
    "history": {
      "loading": "加载中…",
      "loadMore": "加载更多",
      "empty": "暂无历史。"
    },
    "row": {
      "isNew": "新",
      "nextSteps": "下一步",
      "source": "来源：sig_{{sigId}}（批次 {{batchSize}}）",
      "sessionRemoved": "会话已删除",
      "actions": {
        "handle": "标记已处理",
        "dismiss": "忽略",
        "goto": "前往会话 →"
      }
    }
  }
}
```

Note on `fab.hub`: kept as "Hub" in both languages (it is a product name + the existing ChatInterface call `t('fab.hub', 'Hub')` already lives in the `common` default namespace — see F3 for resolution).

---

## Per-component string mapping (CANONICAL — Generators MUST use exactly these)

### G2 — Hub UI

**`src/components/hub/HubBoard.tsx`:**

- L155 `Conductor Hub` → `t('hub.title')`
- L157 `Ranked tasks across all sessions, projects, and schedules.` → `t('hub.subtitle')`
- L168 `No ranked tasks yet. The hub agent will run after the next ranking trigger.` → `t('hub.empty')`
- L176 `Hot ({count})` → `{t('hub.buckets.hot')} ({snapshot.buckets.hot.length})` — keep the count inline, not interpolated, so the JSX stays simple
- L190 `(empty)` → `{t('hub.bucketEmpty')}` (3 occurrences: L190, L210, L223)
- L197 `Warm ({count})` → `{t('hub.buckets.warm')} ({snapshot.buckets.warm.length})`
- L217 `Cool ({count})` → `{t('hub.buckets.cool')} ({snapshot.buckets.cool.length})`

**`src/components/hub/ViewSegment.tsx`:**

- L17-21 `const LABEL: Record<HubView, string>` literal map → derive from `t('hub.view.today')` / `.week` / `.all` inside the component render (NOT a module-level constant — needs `t` in scope). Replace LABEL with a function or inline ternary.
- L38 `aria-label="View window"` → `aria-label={t('hub.view.groupLabel')}`

**`src/components/hub/HotCard.tsx`:**

- L91 `No rationale` (inside JSX `<span>`) → `{t('hub.noRationale')}`
- L99 `Pin` → `{t('hub.actions.pin')}`
- L106 `Snooze` → `{t('hub.actions.snooze')}`
- L113 `Mark seen` → `{t('hub.actions.markSeen')}`

**`src/components/hub/WarmRow.tsx`:**

- L36 placeholder JSX `No rationale` → `{t('hub.noRationale')}` (used at L36, L91)
- L72 `aria-label={expanded ? 'Collapse row' : 'Expand row'}` → `aria-label={t(expanded ? 'hub.aria.collapseRow' : 'hub.aria.expandRow')}`
- L99 `Pin` → `{t('hub.actions.pin')}`
- L106 `Snooze` → `{t('hub.actions.snooze')}`
- L113 `Mark seen` → `{t('hub.actions.markSeen')}`

**`src/components/hub/CoolRow.tsx`:**

- L46 `aria-label={`origin ${card.task_origin}`}` → `aria-label={t('hub.aria.origin', { name: card.task_origin })}`
- L61 `Mark seen` → `{t('hub.actions.markSeen')}`

**`src/components/FloatingHub.tsx`:**

- L141 `title="Close"` → `title={t('floatingHub.close')}`
- L148 `title={isMinimized ? 'Restore' : 'Minimize'}` → `title={t(isMinimized ? 'floatingHub.restore' : 'floatingHub.minimize')}`
- L155 `title={isMaximized ? 'Restore' : 'Maximize'}` → `title={t(isMaximized ? 'floatingHub.restore' : 'floatingHub.maximize')}`
- L163 `Conductor Hub` (the `<span>` label) → `{t('floatingHub.title')}`
- L175 `title="Open Hub in a new tab"` → `title={t('floatingHub.openInNewTab')}`
- L183 `title={isMinimized ? 'Restore' : 'Minimize'}` → same pattern (duplicate icon-button row)
- L191 `title={isMaximized ? 'Restore' : 'Maximize'}` → same pattern
- L199 `title="Close"` → `title={t('floatingHub.close')}`

**`src/features/chat/components/ChatInterface.tsx` (single touch):**

- L2270 already calls `t('fab.hub', 'Hub')`. The `t` here comes from a `useTranslation()` (default namespace `common`) higher in the file. The cleanest resolution is to ALSO surface the key in `common.json` (en + zh-CN) under a new top-level `fab` section — that way G2 does NOT need to touch ChatInterface.tsx. See F3 alternative below.

### G3 — Inbox UI

**`src/pages/Inbox.tsx`:**

- L188 `Triage Inbox` → `{t('inbox.title')}`
- L202 `aria-label={`${unreadCount} unread inbox items`}` → `aria-label={t('inbox.unreadAria', { count: unreadCount })}`
- L208 `Conductor-flagged items needing your judgment.` → `{t('inbox.subtitle')}`

**`src/components/inbox/InboxTabs.tsx`:**

- L30 `Active{activeCount > 0 ? ` (${activeCount})` : ''}` → `{t('inbox.tabs.active')}{activeCount > 0 ? ` (${activeCount})` : ''}`
- L44 `History` → `{t('inbox.tabs.history')}`

**`src/components/inbox/InboxEmpty.tsx`:**

- L11 `✓ No active triages — conductor is watching` → `{t('inbox.empty.title')}`
- L13 `New triages will appear here.` → `{t('inbox.empty.subtitle')}`

**`src/components/inbox/InboxHeaderEntry.tsx`:**

- L49 `aria-label="Open inbox"` → `aria-label={t('inbox.header.aria')}`
- L50 `title="Inbox"` → `title={t('inbox.header.title')}`

**`src/components/inbox/InboxPopover.tsx`:**

- L29 `No active triages.` → `{t('inbox.popover.empty')}`
- L60 `View all` → `{t('inbox.popover.viewAll')}`

**`src/components/inbox/InboxRow.tsx`:**

- L58 `new` → `{t('inbox.row.isNew')}`

**`src/components/inbox/InboxRowExpanded.tsx`:**

- L28 `Next steps` → `{t('inbox.row.nextSteps')}`
- L42-43 `Source: sig_{item.source_signal_id} (batch of {item.batch_size})` → `{t('inbox.row.source', { sigId: item.source_signal_id, batchSize: item.batch_size })}`
- L47 `Session removed` → `{t('inbox.row.sessionRemoved')}`
- L59 `Mark handled` → `{t('inbox.row.actions.handle')}`
- L66 `Dismiss` → `{t('inbox.row.actions.dismiss')}`
- L75 `Go to session →` → `{t('inbox.row.actions.goto')}`

**`src/components/inbox/InboxHistoryList.tsx`:**

- L96 `{loading ? 'Loading…' : 'Load more'}` → `{loading ? t('inbox.history.loading') : t('inbox.history.loadMore')}`
- L100 `No history yet.` → `{t('inbox.history.empty')}`

---

## Generator decomposition

| Generator | Features         | Depends on | JSON sections it owns                                           |
| --------- | ---------------- | ---------- | --------------------------------------------------------------- |
| G1        | F1, F2, F3       | —          | creates skeleton conductor.json + adds `fab.hub` to common.json |
| G2        | F4, F5, F6, F7   | G1         | populates `hub.*` + `floatingHub.*` in conductor.json           |
| G3        | F8, F9, F10, F11 | G1 + G2    | populates `inbox.*` in conductor.json                           |

G3 strictly serializes after G2 to prevent sub-worktree cherry-pick conflicts on `conductor.json`.

---

## G1 — Foundation

### Feature 1 (F1): Flip server default-on flags

**Files:**

- Modify: `server/utils/knowledge-config.ts:255` and `:344`

- [ ] **Step 1: Read current state to confirm line numbers**

Run: `grep -n "CONDUCTOR_ENABLED\|CONDUCTOR_HUB_ENABLED" server/utils/knowledge-config.ts`
Expected: two matches at the `envVar:` lines (currently L254 + L343), with `defaultValue: 0` on the next line (L255 + L344). If line numbers drift in main rebases, the Generator MUST use the literal block context, not the line number.

- [ ] **Step 2: Edit `conductor.enabled` default**

Edit `server/utils/knowledge-config.ts`:

```
  {
    key: 'conductor.enabled',
    envVar: 'CONDUCTOR_ENABLED',
    defaultValue: 0,
```

to:

```
  {
    key: 'conductor.enabled',
    envVar: 'CONDUCTOR_ENABLED',
    defaultValue: 1,
```

- [ ] **Step 3: Edit `conductor_hub.enabled` default**

Edit `server/utils/knowledge-config.ts`:

```
  {
    key: 'conductor_hub.enabled',
    envVar: 'CONDUCTOR_HUB_ENABLED',
    defaultValue: 0,
```

to:

```
  {
    key: 'conductor_hub.enabled',
    envVar: 'CONDUCTOR_HUB_ENABLED',
    defaultValue: 1,
```

- [ ] **Step 4: Run server tests to see what breaks**

Run: `npx vitest run server/__tests__/regressions/conductor-config.test.ts server/__tests__/regressions/hub-config.test.ts server/__tests__/regressions/conductor-boot.test.ts server/__tests__/regressions/conductor-loop.test.ts server/__tests__/regressions/conductor-e2e.test.ts server/__tests__/regressions/hub-config-exposure.test.ts server/__tests__/regressions/hub-cold-start.test.ts server/__tests__/regressions/hub-lifecycle.test.ts --reporter=verbose`

Expected:

- `conductor-config.test.ts:49` FAILS: `expect(cfg.enabled).toBe(false)` because cfg.enabled is now true.
- `hub-config.test.ts:33` FAILS: same.
- Other tests that explicitly `setConfig(..., 1, 'human')` then assert behavior should PASS unchanged.
- Tests that explicitly `setConfig(..., 0, 'human')` should also PASS unchanged.
- Record any other unexpected failures and address them in F2.

- [ ] **Step 5: Defer commit until F2**

Do NOT commit yet — F2 fixes the assertions that F1 just broke. Single commit for foundation flip + test updates keeps git log clean.

### Feature 2 (F2): Fix server test assertions broken by the default flip

**Files:**

- Modify: `server/__tests__/regressions/conductor-config.test.ts:49`
- Modify: `server/__tests__/regressions/hub-config.test.ts:33`
- Modify: any other server test that failed in F1 Step 4

- [ ] **Step 1: Edit conductor-config.test.ts L49**

Change:

```typescript
expect(cfg.enabled).toBe(false);
```

to:

```typescript
expect(cfg.enabled).toBe(true);
```

- [ ] **Step 2: Edit hub-config.test.ts L33**

Change:

```typescript
expect(cfg.enabled).toBe(false);
```

to:

```typescript
expect(cfg.enabled).toBe(true);
```

- [ ] **Step 3: Address any other failures from F1 Step 4**

For each unexpected failure: read the test, understand whether it relies on the "unset default = false" assumption. If so:

- If the test SHOULD now see the flipped default (it's testing the default behavior): update the assertion.
- If the test SHOULD see false (it's testing the disabled-state behavior): add an explicit `knowledgeDb.setConfig('conductor.enabled', 0, 'human')` in `beforeEach` (or `beforeAll`) and a cleanup in `afterEach`/`afterAll`.

Document each touched test in the commit message.

- [ ] **Step 4: Re-run all affected suites**

Run: same 8-file vitest invocation as F1 Step 4.
Expected: ALL PASS, 0 failed.

- [ ] **Step 5: Full server regression sweep**

Run: `npx vitest run server/__tests__ --reporter=basic`
Expected: 0 failures. If any non-conductor test fails, STOP and report — that means F1 had unintended blast radius.

- [ ] **Step 6: Commit F1 + F2 together**

```bash
git add server/utils/knowledge-config.ts server/__tests__/regressions/
git commit -m "feat(conductor): default-on for CONDUCTOR_ENABLED + CONDUCTOR_HUB_ENABLED [F1+F2]

Flip defaultValue 0→1 for both flags in knowledge-config.ts.
DB-set values and env-set values still take precedence; this only
changes the fallback when neither is set. Updated test assertions
that asserted the old false-default."
```

### Feature 3 (F3): Create `conductor` i18n namespace skeleton + wire `fab.hub` key

**Files:**

- Create: `src/i18n/locales/en/conductor.json`
- Create: `src/i18n/locales/zh-CN/conductor.json`
- Modify: `src/i18n/config.ts`
- Modify: `src/i18n/locales/en/common.json` (add `fab.hub` key)
- Modify: `src/i18n/locales/zh-CN/common.json` (add `fab.hub` key)
- Test: `src/__tests__/i18n/conductor-namespace.test.tsx` (new)

- [ ] **Step 1: Write a failing test that asserts the conductor namespace loads**

Create `src/__tests__/i18n/conductor-namespace.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';

import i18n from '@/i18n/config';

describe('i18n conductor namespace', () => {
  it('registers `conductor` in the loaded namespace list', () => {
    const namespaces = i18n.options.ns;
    expect(namespaces).toContain('conductor');
  });

  it('exposes top-level hub/inbox/floatingHub/fab sections in en', () => {
    const en = i18n.getResourceBundle('en', 'conductor') as Record<string, unknown>;
    expect(en).toBeDefined();
    expect(en).toHaveProperty('hub');
    expect(en).toHaveProperty('inbox');
    expect(en).toHaveProperty('floatingHub');
    expect(en).toHaveProperty('fab');
  });

  it('exposes top-level hub/inbox/floatingHub/fab sections in zh-CN', () => {
    const zh = i18n.getResourceBundle('zh-CN', 'conductor') as Record<string, unknown>;
    expect(zh).toBeDefined();
    expect(zh).toHaveProperty('hub');
    expect(zh).toHaveProperty('inbox');
    expect(zh).toHaveProperty('floatingHub');
    expect(zh).toHaveProperty('fab');
  });

  it('has identical key shape between en and zh-CN', () => {
    const en = i18n.getResourceBundle('en', 'conductor') as Record<string, unknown>;
    const zh = i18n.getResourceBundle('zh-CN', 'conductor') as Record<string, unknown>;

    const collectKeyPaths = (obj: unknown, prefix = ''): string[] => {
      if (!obj || typeof obj !== 'object') return [];
      return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => {
        const path = prefix ? `${prefix}.${k}` : k;
        return typeof v === 'object' && v !== null ? collectKeyPaths(v, path) : [path];
      });
    };

    expect(collectKeyPaths(en).sort()).toEqual(collectKeyPaths(zh).sort());
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/__tests__/i18n/conductor-namespace.test.tsx`
Expected: FAIL with "expect(namespaces).toContain('conductor')" because the namespace isn't wired yet.

- [ ] **Step 3: Create `src/i18n/locales/en/conductor.json`**

Write the file with the EXACT canonical JSON shown in the "i18n Key Convention" section above (English version).

- [ ] **Step 4: Create `src/i18n/locales/zh-CN/conductor.json`**

Write the file with the EXACT canonical JSON shown in the "i18n Key Convention" section above (zh-CN version).

- [ ] **Step 5: Wire the namespace into `src/i18n/config.ts`**

Edit `src/i18n/config.ts`:

Add imports (alphabetically positioned within the existing en* and zh* import blocks):

```typescript
import enConductor from '@/i18n/locales/en/conductor.json';
...
import zhConductor from '@/i18n/locales/zh-CN/conductor.json';
```

Add `conductor: enConductor,` to the `en` block of the `resources` map and `conductor: zhConductor,` to the `zh-CN` block.

Update the `ns` array from:

```typescript
    ns: ['common', 'settings', 'auth', 'sidebar', 'chat', 'codeEditor'],
```

to:

```typescript
    ns: ['common', 'settings', 'auth', 'sidebar', 'chat', 'codeEditor', 'conductor'],
```

Do NOT change `defaultNS`, `fallbackLng`, or anything else.

- [ ] **Step 6: Add `fab.hub` to common namespace (en + zh-CN)**

ChatInterface.tsx calls `t('fab.hub', 'Hub')` using the default `common` namespace. To keep G2 from having to touch ChatInterface.tsx, register the key in common.json.

Edit `src/i18n/locales/en/common.json` — add a new top-level `fab` section (or append `fab.hub` to an existing `fab` block if one exists; the Generator MUST `grep -n '"fab"' src/i18n/locales/en/common.json` first):

```json
  "fab": {
    "hub": "Hub"
  },
```

Place this section alphabetically near the other top-level sections (e.g., between `actions` and `mainContent`). Same edit applies verbatim to `src/i18n/locales/zh-CN/common.json` with value `"Hub"` (kept untranslated since it is a product name).

- [ ] **Step 7: Run the failing test, verify pass**

Run: `npx vitest run src/__tests__/i18n/conductor-namespace.test.tsx`
Expected: 4/4 PASS.

- [ ] **Step 8: Verify ChatInterface FAB key resolves**

Run: `npx vitest run src/__tests__/regressions/hub-FabEntry.test.tsx` (existing F5 test from previous cycle)
Expected: PASS — the test should now read "Hub" via the wired key instead of the inline fallback.

- [ ] **Step 9: Type-check + lint + format**

Run: `npm run check`
Expected: exit 0.

- [ ] **Step 10: Commit**

```bash
git add src/i18n/config.ts src/i18n/locales/ src/__tests__/i18n/
git commit -m "feat(i18n): add conductor namespace skeleton + wire fab.hub [F3]

New conductor namespace registered in i18n config with en + zh-CN
parity. Skeleton has the full key shape but populated values; G2/G3
will replace raw strings in conductor UI with these keys. Also adds
fab.hub to common namespace so the existing t('fab.hub') call in
ChatInterface resolves without G2 needing to touch that file."
```

---

## G2 — Hub UI i18n (depends G1)

### Feature 4 (F4): HubBoard + ViewSegment i18n

**Files:**

- Modify: `src/components/hub/HubBoard.tsx`
- Modify: `src/components/hub/ViewSegment.tsx`
- Test: `src/__tests__/components/hub/HubBoard-i18n.test.tsx` (new)
- Test: `src/__tests__/components/hub/ViewSegment-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing tests**

Create `src/__tests__/components/hub/ViewSegment-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import ViewSegment from '@/components/hub/ViewSegment';

describe('ViewSegment i18n', () => {
  it('renders English labels via t()', () => {
    render(<ViewSegment value="today" onChange={() => {}} />);
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Week')).toBeInTheDocument();
    expect(screen.getByText('All')).toBeInTheDocument();
    expect(screen.getByLabelText('View window')).toBeInTheDocument();
  });
});
```

Create `src/__tests__/components/hub/HubBoard-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

// Mock the WS + REST so HubBoard mounts without network.
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: vi.fn(() => ({ close: () => {}, isOpen: () => false })),
}));

import HubBoard from '@/components/hub/HubBoard';

describe('HubBoard i18n', () => {
  it('renders title and subtitle via t()', () => {
    render(<HubBoard />);
    expect(screen.getByText('Conductor Hub')).toBeInTheDocument();
    expect(
      screen.getByText('Ranked tasks across all sessions, projects, and schedules.')
    ).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/components/hub/HubBoard-i18n.test.tsx src/__tests__/components/hub/ViewSegment-i18n.test.tsx`
Expected: tests load — but they may PASS already (because strings happen to match). Confirm by adding a `data-testid` assertion the impl doesn't yet satisfy, OR temporarily change the key in JSON to "Conductor Hub X" and verify the test catches it. Then revert. Reason: TDD discipline requires the test failure source be the impl, not a brittle text match.

Simpler: change HubBoard L155 to a unique sentinel like `Conductor Hub i18n PENDING`, confirm test FAILS, then revert. Then implement i18n change and confirm test PASSES.

- [ ] **Step 3: Edit ViewSegment.tsx — inline the labels via `t`**

The current module-level `LABEL` constant cannot use `t` (no hook scope). Refactor to inline lookup inside the component body:

Replace lines 17-21 (the `LABEL` constant):

```typescript
const LABEL: Record<HubView, string> = {
  today: 'Today',
  week: 'Week',
  all: 'All',
};
```

with: (delete the constant entirely)

Add at the top of the file:

```typescript
import { useTranslation } from 'react-i18next';
```

Inside the `ViewSegment` component, add at the very top:

```typescript
const { t } = useTranslation('conductor');
const labelFor = (view: HubView): string => {
  switch (view) {
    case 'today':
      return t('hub.view.today');
    case 'week':
      return t('hub.view.week');
    case 'all':
      return t('hub.view.all');
  }
};
```

Replace L38:

```typescript
      aria-label="View window"
```

with:

```typescript
      aria-label={t('hub.view.groupLabel')}
```

Replace L55:

```typescript
{
  LABEL[view];
}
```

with:

```typescript
{
  labelFor(view);
}
```

- [ ] **Step 4: Edit HubBoard.tsx**

Add import:

```typescript
import { useTranslation } from 'react-i18next';
```

Inside the `HubBoard` component body (after the existing useState hooks):

```typescript
const { t } = useTranslation('conductor');
```

Replace L155-158:

```typescript
          <h1 className="text-xl font-semibold">Conductor Hub</h1>
          <p className="text-xs text-muted-foreground">
            Ranked tasks across all sessions, projects, and schedules.
          </p>
```

with:

```typescript
          <h1 className="text-xl font-semibold">{t('hub.title')}</h1>
          <p className="text-xs text-muted-foreground">{t('hub.subtitle')}</p>
```

Replace L168:

```typescript
          No ranked tasks yet. The hub agent will run after the next ranking trigger.
```

with:

```typescript
{
  t('hub.empty');
}
```

Replace L176:

```typescript
              Hot ({snapshot.buckets.hot.length})
```

with:

```typescript
              {t('hub.buckets.hot')} ({snapshot.buckets.hot.length})
```

Replace L190, L210, L223 (all three `(empty)` literals):

```typescript
                <p className="text-xs text-muted-foreground">(empty)</p>
```

with:

```typescript
                <p className="text-xs text-muted-foreground">{t('hub.bucketEmpty')}</p>
```

Replace L197:

```typescript
              Warm ({snapshot.buckets.warm.length})
```

with:

```typescript
              {t('hub.buckets.warm')} ({snapshot.buckets.warm.length})
```

Replace L217:

```typescript
              Cool ({snapshot.buckets.cool.length})
```

with:

```typescript
              {t('hub.buckets.cool')} ({snapshot.buckets.cool.length})
```

- [ ] **Step 5: Re-run i18n tests + existing component tests**

Run: `npx vitest run src/__tests__/components/hub/`
Expected: ALL PASS including the new i18n tests and any pre-existing HubBoard/ViewSegment tests.

- [ ] **Step 6: Grep no raw English remains**

Run: `grep -n "Conductor Hub\|Ranked tasks\|No ranked\|Hot (\|Warm (\|Cool (\|(empty)\|View window\|Today\|Week" src/components/hub/HubBoard.tsx src/components/hub/ViewSegment.tsx`
Expected: zero matches for hardcoded English (the `'today'|'week'|'all'` HubView union literal is the only allowed remnant — these are types, not display strings).

- [ ] **Step 7: Commit**

```bash
git add src/components/hub/HubBoard.tsx src/components/hub/ViewSegment.tsx src/__tests__/components/hub/
git commit -m "feat(i18n): HubBoard + ViewSegment use conductor.hub keys [F4]"
```

### Feature 5 (F5): HotCard i18n

**Files:**

- Modify: `src/components/hub/HotCard.tsx`
- Test: `src/__tests__/components/hub/HotCard-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing test**

Create `src/__tests__/components/hub/HotCard-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import HotCard from '@/components/hub/HotCard';

import type { HubTaskCard } from '@/types/hub';

const baseCard: HubTaskCard = {
  task_ref: 'sess-abc/run-1',
  task_origin: 'session',
  rank_in_bucket: 1,
  project_path: '/tmp/proj',
  rationale: null,
};

describe('HotCard i18n', () => {
  it('renders Pin / Snooze / Mark seen labels via t()', () => {
    render(
      <HotCard card={baseCard} onPin={() => {}} onSnooze={() => {}} onMarkSeen={() => {}} />
    );
    expect(screen.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Snooze' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark seen' })).toBeInTheDocument();
  });

  it('renders "No rationale" placeholder via t()', () => {
    render(
      <HotCard card={baseCard} onPin={() => {}} onSnooze={() => {}} onMarkSeen={() => {}} />
    );
    expect(screen.getByText('No rationale')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails (or passes by coincidence — confirm by sentinel)**

Run: `npx vitest run src/__tests__/components/hub/HotCard-i18n.test.tsx`
Expected: PASS already (raw strings happen to match), so apply sentinel-flip test to prove TDD discipline: temporarily change L99 `Pin` → `Pin PENDING`, confirm test FAILS, revert.

- [ ] **Step 3: Edit HotCard.tsx**

Add import:

```typescript
import { useTranslation } from 'react-i18next';
```

In `HotCard` component body, before the click handlers:

```typescript
const { t } = useTranslation('conductor');
```

Replace L91:

```typescript
        {card.rationale ?? <span className="italic text-muted-foreground">No rationale</span>}
```

with:

```typescript
        {card.rationale ?? <span className="italic text-muted-foreground">{t('hub.noRationale')}</span>}
```

Replace L99, L106, L113 (button labels):

```typescript
Pin;
```

→

```typescript
{
  t('hub.actions.pin');
}
```

(same pattern for `Snooze` → `t('hub.actions.snooze')` and `Mark seen` → `t('hub.actions.markSeen')`)

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/components/hub/HotCard-i18n.test.tsx`
Expected: PASS.

- [ ] **Step 5: Run full hub component suite to catch regressions**

Run: `npx vitest run src/__tests__/components/hub/`
Expected: ALL PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/hub/HotCard.tsx src/__tests__/components/hub/HotCard-i18n.test.tsx
git commit -m "feat(i18n): HotCard uses conductor.hub.actions / noRationale keys [F5]"
```

### Feature 6 (F6): WarmRow + CoolRow i18n

**Files:**

- Modify: `src/components/hub/WarmRow.tsx`
- Modify: `src/components/hub/CoolRow.tsx`
- Test: `src/__tests__/components/hub/WarmRow-i18n.test.tsx` (new)
- Test: `src/__tests__/components/hub/CoolRow-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing tests**

Create `src/__tests__/components/hub/WarmRow-i18n.test.tsx`:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import WarmRow from '@/components/hub/WarmRow';

import type { HubTaskCard } from '@/types/hub';

const card: HubTaskCard = {
  task_ref: 't',
  task_origin: 'pge',
  rank_in_bucket: 2,
  project_path: '/p',
  rationale: 'r',
};

describe('WarmRow i18n', () => {
  it('uses Collapse/Expand aria via t()', () => {
    render(<WarmRow card={card} onPin={() => {}} onSnooze={() => {}} onMarkSeen={() => {}} />);
    const btn = screen.getByLabelText('Expand row');
    fireEvent.click(btn);
    expect(screen.getByLabelText('Collapse row')).toBeInTheDocument();
  });
});
```

Create `src/__tests__/components/hub/CoolRow-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import CoolRow from '@/components/hub/CoolRow';

import type { HubTaskCard } from '@/types/hub';

const card: HubTaskCard = {
  task_ref: 't',
  task_origin: 'scheduled',
  rank_in_bucket: 3,
  project_path: '/p',
  rationale: null,
};

describe('CoolRow i18n', () => {
  it('renders origin aria via t() with interpolation', () => {
    render(<CoolRow card={card} onMarkSeen={() => {}} />);
    expect(screen.getByLabelText('origin scheduled')).toBeInTheDocument();
  });

  it('renders Mark seen button via t()', () => {
    render(<CoolRow card={card} onMarkSeen={() => {}} />);
    expect(screen.getByRole('button', { name: 'Mark seen' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests, sentinel-flip to prove TDD**

Same procedure as F5 Step 2 — temporarily corrupt the impl strings to verify the tests catch the regression, then revert.

- [ ] **Step 3: Edit WarmRow.tsx**

Add import + hook (same pattern as F4/F5).

Replace the `placeholder` constant L36:

```typescript
  const placeholder = <span className="italic text-muted-foreground">No rationale</span>;
```

with:

```typescript
  const placeholder = <span className="italic text-muted-foreground">{t('hub.noRationale')}</span>;
```

Replace L72 `aria-label`:

```typescript
          aria-label={expanded ? 'Collapse row' : 'Expand row'}
```

with:

```typescript
          aria-label={t(expanded ? 'hub.aria.collapseRow' : 'hub.aria.expandRow')}
```

Replace the three button labels L99/L106/L113 (`Pin`/`Snooze`/`Mark seen`) with `{t('hub.actions.pin')}` / `{t('hub.actions.snooze')}` / `{t('hub.actions.markSeen')}`.

- [ ] **Step 4: Edit CoolRow.tsx**

Add import + hook.

Replace L46:

```typescript
        aria-label={`origin ${card.task_origin}`}
```

with:

```typescript
        aria-label={t('hub.aria.origin', { name: card.task_origin })}
```

Replace L61 `Mark seen` with `{t('hub.actions.markSeen')}`.

- [ ] **Step 5: Run tests**

Run: `npx vitest run src/__tests__/components/hub/`
Expected: ALL PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/hub/WarmRow.tsx src/components/hub/CoolRow.tsx src/__tests__/components/hub/
git commit -m "feat(i18n): WarmRow + CoolRow use conductor.hub keys [F6]"
```

### Feature 7 (F7): FloatingHub i18n

**Files:**

- Modify: `src/components/FloatingHub.tsx`
- Test: `src/__tests__/components/FloatingHub-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing test**

Create `src/__tests__/components/FloatingHub-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: vi.fn(() => ({ close: () => {}, isOpen: () => false })),
}));

import FloatingHub from '@/components/FloatingHub';

describe('FloatingHub i18n', () => {
  it('renders title via t()', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    // "Conductor Hub" appears twice (title bar label + nested HubBoard h1) —
    // assert it exists at least once.
    expect(screen.getAllByText('Conductor Hub').length).toBeGreaterThanOrEqual(1);
  });

  it('renders the Open-in-new-tab anchor with localized title', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    expect(screen.getByTitle('Open Hub in a new tab')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test, confirm sentinel-flip behavior**

Same procedure as F5/F6.

- [ ] **Step 3: Edit FloatingHub.tsx**

Add `import { useTranslation } from 'react-i18next';` and add `const { t } = useTranslation('conductor');` at the top of the component body.

Replace all `title="..."` strings per the mapping in "Per-component string mapping" / FloatingHub section above:

- L141, L199 `"Close"` → `{t('floatingHub.close')}`
- L148, L183 `isMinimized ? 'Restore' : 'Minimize'` → `t(isMinimized ? 'floatingHub.restore' : 'floatingHub.minimize')`
- L155, L191 `isMaximized ? 'Restore' : 'Maximize'` → `t(isMaximized ? 'floatingHub.restore' : 'floatingHub.maximize')`
- L163 `Conductor Hub` (span content) → `{t('floatingHub.title')}`
- L175 `"Open Hub in a new tab"` → `{t('floatingHub.openInNewTab')}`

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/components/FloatingHub-i18n.test.tsx src/__tests__/components/FloatingHub.test.tsx`
Expected: ALL PASS.

- [ ] **Step 5: `npm run check`**

Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/components/FloatingHub.tsx src/__tests__/components/FloatingHub-i18n.test.tsx
git commit -m "feat(i18n): FloatingHub title bar uses conductor.floatingHub keys [F7]"
```

---

## G3 — Inbox UI i18n (depends G1 + G2)

### Feature 8 (F8): Inbox page + InboxTabs + InboxEmpty i18n

**Files:**

- Modify: `src/pages/Inbox.tsx`
- Modify: `src/components/inbox/InboxTabs.tsx`
- Modify: `src/components/inbox/InboxEmpty.tsx`
- Test: `src/__tests__/pages/Inbox-i18n.test.tsx` (new)
- Test: `src/__tests__/components/inbox/InboxTabs-i18n.test.tsx` (new)
- Test: `src/__tests__/components/inbox/InboxEmpty-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing tests**

Create `src/__tests__/components/inbox/InboxTabs-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxTabs from '@/components/inbox/InboxTabs';

describe('InboxTabs i18n', () => {
  it('renders Active and History via t()', () => {
    render(<InboxTabs value="active" onChange={() => {}} activeCount={0} />);
    expect(screen.getByRole('tab', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'History' })).toBeInTheDocument();
  });

  it('appends count when active > 0', () => {
    render(<InboxTabs value="active" onChange={() => {}} activeCount={3} />);
    expect(screen.getByRole('tab', { name: 'Active (3)' })).toBeInTheDocument();
  });
});
```

Create `src/__tests__/components/inbox/InboxEmpty-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxEmpty from '@/components/inbox/InboxEmpty';

describe('InboxEmpty i18n', () => {
  it('renders title and subtitle via t()', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('✓ No active triages — conductor is watching')).toBeInTheDocument();
    expect(screen.getByText('New triages will appear here.')).toBeInTheDocument();
  });
});
```

Create `src/__tests__/pages/Inbox-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/config';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: vi.fn(() => ({ unsubscribe: () => {} })),
}));

import Inbox from '@/pages/Inbox';

describe('Inbox page i18n', () => {
  it('renders Triage Inbox heading and subtitle via t()', () => {
    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );
    expect(screen.getByText('Triage Inbox')).toBeInTheDocument();
    expect(screen.getByText('Conductor-flagged items needing your judgment.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Sentinel-flip verification (same procedure as G2)**

- [ ] **Step 3: Edit InboxEmpty.tsx, InboxTabs.tsx, Inbox.tsx**

For each: add `import { useTranslation } from 'react-i18next';` + `const { t } = useTranslation('conductor');` and apply the substitutions from the "Per-component string mapping" section.

For Inbox.tsx specifically:

- The `aria-label={`${unreadCount} unread inbox items`}` interpolation becomes `aria-label={t('inbox.unreadAria', { count: unreadCount })}`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/components/inbox/ src/__tests__/pages/`
Expected: ALL PASS (including the existing inbox-toast-snapshot-race.test.tsx from previous cycle).

- [ ] **Step 5: Commit**

```bash
git add src/pages/Inbox.tsx src/components/inbox/InboxTabs.tsx src/components/inbox/InboxEmpty.tsx src/__tests__/
git commit -m "feat(i18n): Inbox page + InboxTabs + InboxEmpty use conductor.inbox keys [F8]"
```

### Feature 9 (F9): InboxHeaderEntry + InboxPopover i18n

**Files:**

- Modify: `src/components/inbox/InboxHeaderEntry.tsx`
- Modify: `src/components/inbox/InboxPopover.tsx`
- Test: `src/__tests__/components/inbox/InboxHeaderEntry-i18n.test.tsx` (new)
- Test: `src/__tests__/components/inbox/InboxPopover-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing tests**

Create `src/__tests__/components/inbox/InboxHeaderEntry-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/config';

vi.mock('@/hooks/useInboxSnapshot', () => ({
  useInboxSnapshot: () => ({ items: [], unreadCount: 0 }),
}));
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response('', { status: 200 })),
}));

import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';

describe('InboxHeaderEntry i18n', () => {
  it('uses aria + title via t()', () => {
    render(
      <MemoryRouter>
        <InboxHeaderEntry />
      </MemoryRouter>
    );
    const btn = screen.getByLabelText('Open inbox');
    expect(btn).toHaveAttribute('title', 'Inbox');
  });
});
```

Create `src/__tests__/components/inbox/InboxPopover-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/config';

import InboxPopover from '@/components/inbox/InboxPopover';

describe('InboxPopover i18n', () => {
  it('empty state via t()', () => {
    render(
      <MemoryRouter>
        <InboxPopover items={[]} onClose={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByText('No active triages.')).toBeInTheDocument();
  });

  it('View all link via t()', () => {
    render(
      <MemoryRouter>
        <InboxPopover items={[]} onClose={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'View all' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Sentinel-flip verification**

- [ ] **Step 3: Edit InboxHeaderEntry.tsx + InboxPopover.tsx**

Standard pattern. Map per "Per-component string mapping".

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/components/inbox/`
Expected: ALL PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/inbox/InboxHeaderEntry.tsx src/components/inbox/InboxPopover.tsx src/__tests__/components/inbox/
git commit -m "feat(i18n): InboxHeaderEntry + InboxPopover use conductor.inbox keys [F9]"
```

### Feature 10 (F10): InboxRow + InboxRowExpanded i18n

**Files:**

- Modify: `src/components/inbox/InboxRow.tsx`
- Modify: `src/components/inbox/InboxRowExpanded.tsx`
- Test: `src/__tests__/components/inbox/InboxRow-i18n.test.tsx` (new)
- Test: `src/__tests__/components/inbox/InboxRowExpanded-i18n.test.tsx` (new)

- [ ] **Step 1: Write failing tests**

Create `src/__tests__/components/inbox/InboxRow-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxRow from '@/components/inbox/InboxRow';

import type { InboxItem } from '@/types/inbox';

const item: InboxItem = {
  id: 1,
  summary: 'sum',
  recommended_action: 'act',
  severity_effective: 'high',
  is_unread: true,
  status: 'open',
  rationale: 'r',
  next_steps: [],
  source_signal_id: 9,
  batch_size: 2,
  target_session_id: 't',
  target_session_exists: true,
};

describe('InboxRow i18n', () => {
  it('renders "new" badge via t()', () => {
    render(
      <InboxRow item={item} onHandle={() => {}} onDismiss={() => {}} onGotoSession={() => {}} />
    );
    expect(screen.getByText('new')).toBeInTheDocument();
  });
});
```

Create `src/__tests__/components/inbox/InboxRowExpanded-i18n.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@/i18n/config';

import InboxRowExpanded from '@/components/inbox/InboxRowExpanded';

import type { InboxItem } from '@/types/inbox';

const baseItem: InboxItem = {
  id: 1,
  summary: 's',
  recommended_action: 'a',
  severity_effective: 'high',
  is_unread: true,
  status: 'open',
  rationale: 'r',
  next_steps: [{ owner: 'me', urgency: 'high', step: 'do it' }],
  source_signal_id: 42,
  batch_size: 3,
  target_session_id: 'sess-x',
  target_session_exists: false,
};

describe('InboxRowExpanded i18n', () => {
  it('renders Next steps + Source + Session removed + actions via t()', () => {
    render(
      <InboxRowExpanded
        item={baseItem}
        onHandle={() => {}}
        onDismiss={() => {}}
        onGotoSession={() => {}}
      />
    );
    expect(screen.getByText('Next steps')).toBeInTheDocument();
    expect(screen.getByText('Source: sig_42 (batch of 3)')).toBeInTheDocument();
    expect(screen.getByText('Session removed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark handled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to session →' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Sentinel-flip**

- [ ] **Step 3: Edit both files per the mapping**

In InboxRowExpanded.tsx the Source line interpolation is:

```typescript
{
  t('inbox.row.source', { sigId: item.source_signal_id, batchSize: item.batch_size });
}
```

which replaces:

```typescript
        Source: sig_{item.source_signal_id} (batch of {item.batch_size})
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/__tests__/components/inbox/`
Expected: ALL PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/inbox/InboxRow.tsx src/components/inbox/InboxRowExpanded.tsx src/__tests__/components/inbox/
git commit -m "feat(i18n): InboxRow + InboxRowExpanded use conductor.inbox.row keys [F10]"
```

### Feature 11 (F11): InboxHistoryList + final smoke

**Files:**

- Modify: `src/components/inbox/InboxHistoryList.tsx`
- Test: `src/__tests__/components/inbox/InboxHistoryList-i18n.test.tsx` (new)
- Smoke artifacts: `docs/superpowers/trial/conductor-i18n-default-on-f11-*.png`

- [ ] **Step 1: Write failing test**

Create `src/__tests__/components/inbox/InboxHistoryList-i18n.test.tsx`:

```typescript
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200 })),
}));

import InboxHistoryList from '@/components/inbox/InboxHistoryList';

describe('InboxHistoryList i18n', () => {
  it('renders empty state via t()', async () => {
    render(<InboxHistoryList onGotoSession={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('No history yet.')).toBeInTheDocument();
    });
  });
});
```

- [ ] **Step 2: Sentinel-flip**

- [ ] **Step 3: Edit InboxHistoryList.tsx**

Add import + hook. Replace L96:

```typescript
{
  loading ? 'Loading…' : 'Load more';
}
```

with:

```typescript
{
  loading ? t('inbox.history.loading') : t('inbox.history.loadMore');
}
```

Replace L100 `No history yet.` with `{t('inbox.history.empty')}`.

- [ ] **Step 4: Run all conductor-related tests**

Run: `npx vitest run src/__tests__/components/hub/ src/__tests__/components/inbox/ src/__tests__/components/FloatingHub-i18n.test.tsx src/__tests__/pages/Inbox-i18n.test.tsx src/__tests__/i18n/ src/__tests__/regressions/`
Expected: ALL PASS.

- [ ] **Step 5: Full repo `npm run check`**

Run: `npm run check`
Expected: exit 0 (typecheck + eslint max-warnings 0 + prettier).

- [ ] **Step 6: Grep for any remaining raw conductor English**

Run: `grep -rn "Conductor Hub\|Ranked tasks\|Triage Inbox\|No active triages\|Conductor-flagged\|View all\|Mark handled\|Mark seen\|Next steps\|Session removed\|Go to session\|Open inbox\|Open Hub in a new tab\|No history yet\|Load more\|Loading\|No rationale\|Collapse row\|Expand row\|View window" src/components/hub/ src/components/inbox/ src/components/FloatingHub.tsx src/pages/Inbox.tsx src/pages/Hub.tsx`
Expected: zero matches in JSX (matches in comments are fine; matches in test files are fine). If any remain, address them.

- [ ] **Step 7: Switch language to zh-CN in browser via agent-browser smoke**

Use `agent-browser` skill to:

1. Login as `test` / `test1234`
2. Switch language via the language selector to `zh-CN`
3. Capture: `docs/superpowers/trial/conductor-i18n-default-on-f11-hub-zh.png` (open FAB Hub button + floating Hub window)
4. Capture: `docs/superpowers/trial/conductor-i18n-default-on-f11-inbox-zh.png` (header inbox button → click → popover; then navigate to /inbox)
5. Switch back to English
6. Capture: `docs/superpowers/trial/conductor-i18n-default-on-f11-hub-en.png` + `docs/superpowers/trial/conductor-i18n-default-on-f11-inbox-en.png`

Always pass `--session conductor-i18n-default-on-smoke` to every agent-browser command, and close the session at the end.

Sanity check the PNGs visually before committing: zh-CN should show "Conductor Hub" (untranslated) + "今天 / 本周 / 全部" segment buttons + "待处理收件箱" page title. English should match the canonical English keys.

- [ ] **Step 8: Final commit**

```bash
git add src/components/inbox/InboxHistoryList.tsx src/__tests__/components/inbox/InboxHistoryList-i18n.test.tsx docs/superpowers/trial/
git commit -m "feat(i18n): InboxHistoryList uses conductor.inbox.history keys + F11 smoke artifacts [F11]"
```

---

## Acceptance Criteria (vc-\*)

Each must pass for Evaluator approval.

| ID    | Criterion                                                                                                                                                        | Verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vc-01 | `defaultValue: 1` for `conductor.enabled` and `conductor_hub.enabled` in `server/utils/knowledge-config.ts`                                                      | `grep -A1 "CONDUCTOR_ENABLED" server/utils/knowledge-config.ts \| grep "defaultValue: 1"` returns a match; same for `CONDUCTOR_HUB_ENABLED`                                                                                                                                                                                                                                                                                                                                                                                                   |
| vc-02 | `getConductorConfig().enabled === true` and `getHubAgentConfig().enabled === true` when no DB row and no env var                                                 | `npx vitest run server/__tests__/regressions/conductor-config.test.ts server/__tests__/regressions/hub-config.test.ts` ALL PASS                                                                                                                                                                                                                                                                                                                                                                                                               |
| vc-03 | Full server regression suite passes                                                                                                                              | `npx vitest run server/__tests__/` exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| vc-04 | New `conductor` namespace registered with en + zh-CN                                                                                                             | `npx vitest run src/__tests__/i18n/conductor-namespace.test.tsx` 4/4 PASS                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| vc-05 | en/conductor.json + zh-CN/conductor.json have IDENTICAL key shape                                                                                                | Same vitest above asserts this                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| vc-06 | All 14 conductor UI files import `useTranslation` AND call `t('conductor.<...>')` (except where `t('fab.hub')` uses default common namespace from ChatInterface) | `grep -L "useTranslation" src/components/hub/HubBoard.tsx src/components/hub/HotCard.tsx src/components/hub/WarmRow.tsx src/components/hub/CoolRow.tsx src/components/hub/ViewSegment.tsx src/components/FloatingHub.tsx src/pages/Inbox.tsx src/components/inbox/InboxTabs.tsx src/components/inbox/InboxEmpty.tsx src/components/inbox/InboxHeaderEntry.tsx src/components/inbox/InboxPopover.tsx src/components/inbox/InboxRow.tsx src/components/inbox/InboxRowExpanded.tsx src/components/inbox/InboxHistoryList.tsx` returns ZERO files |
| vc-07 | Zero raw English UI strings remain in conductor JSX                                                                                                              | The grep in F11 Step 6 returns zero JSX matches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| vc-08 | All i18n component tests pass                                                                                                                                    | `npx vitest run src/__tests__/components/hub/ src/__tests__/components/inbox/ src/__tests__/components/FloatingHub-i18n.test.tsx src/__tests__/pages/Inbox-i18n.test.tsx` ALL PASS                                                                                                                                                                                                                                                                                                                                                            |
| vc-09 | All previously-existing component tests STILL pass                                                                                                               | Same vitest invocation; no test that pre-existed (e.g., inbox-toast-snapshot-race.test.tsx) regresses                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| vc-10 | `npm run check` passes                                                                                                                                           | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| vc-11 | No raw `console.*` introduced in any new code                                                                                                                    | `grep -rn 'console\.\(log\|warn\|error\|debug\|info\)' src/components/hub/ src/components/inbox/ src/components/FloatingHub.tsx src/pages/Inbox.tsx` returns zero matches in TS files (test files allowed if any)                                                                                                                                                                                                                                                                                                                             |
| vc-12 | Smoke artifacts present                                                                                                                                          | 4 PNGs under `docs/superpowers/trial/conductor-i18n-default-on-f11-*.png`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| vc-13 | Language switcher round-trip works                                                                                                                               | F11 Step 7 demonstrates en → zh-CN → en transitions render correctly                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| vc-14 | `out-of-scope` files not modified                                                                                                                                | `git diff main..HEAD --name-only` includes ONLY the files listed in "File Structure" section above; no surprise files                                                                                                                                                                                                                                                                                                                                                                                                                         |

---

## Self-Review

**Spec coverage**: every section of the user's request mapped to features.

- "全部补上" (i18n all conductor UI) → F4-F11 cover all 14 files exhaustively per "Per-component string mapping".
- "两个启动配置默认开" (default-on) → F1 + F2.
- "在当前 worktree 续做" → no worktree creation; commits land on existing `feature/hub-fab-inbox-header`.
- "独立 commit 集" → 11 commits (F1+F2 bundled = 10 commits + F3 skeleton), all prefixed with `[F<N>]` for clean separation from prior PGE cycle.

**Placeholder scan**: every step has concrete code, file paths, exact substitutions, expected outputs. No "TODO", "TBD", "similar to". The "Per-component string mapping" section gives line-number hints; Generator MUST re-grep current line numbers (files may drift) and use literal-block context for edits, not blind line numbers.

**Type consistency**: i18n keys are uniform — every component uses `useTranslation('conductor')` except ChatInterface (uses default `common` namespace for `fab.hub`). All `t()` calls use the canonical key paths from the "i18n Key Convention" section.

**JSON conflict avoidance**: G2 modifies hub._ + floatingHub._ + fab._; G3 modifies inbox._. G3 depends on G2 sequentially so cherry-pick into the worktree base sees G2's commits before G3 starts.

**Risk callouts:**

- ChatInterface.tsx already calls `t('fab.hub', 'Hub')` using DEFAULT `common` namespace. F3 adds the key to common.json (en + zh-CN). G2 does NOT touch ChatInterface — the existing call resolves correctly once the common key exists.
- The `LABEL` constant in ViewSegment.tsx cannot use `t` at module scope. F4 explicitly refactors this to a function inside the component body.
- Some pre-existing tests may match raw English (e.g., `screen.getByText('Conductor Hub')`). These keep working via `fallbackLng: 'en'` + populated en/conductor.json. Sentinel-flip discipline in each TDD step verifies this.
