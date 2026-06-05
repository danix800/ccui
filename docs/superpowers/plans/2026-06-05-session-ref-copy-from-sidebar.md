# Copy Session Reference from Sidebar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "复制会话引用 / Copy session reference" item to the sidebar session right-click menu that writes the canonical `*[title](path::app-id)` markdown to the clipboard.

**Architecture:** Extract the existing inline format logic from `useSessionMentions.ts` into a shared pure util `src/utils/sessionRef.ts`. Both the `*` mention picker and the new menu item call this single util, guaranteeing byte-identical output. Sidebar reuses its existing `copyToast` state for feedback.

**Tech Stack:** React 18 + TypeScript, Vitest + React Testing Library, lucide-react (`Asterisk` icon), i18next.

**Spec:** `docs/superpowers/specs/2026-06-05-session-ref-copy-from-sidebar-design.md`

---

## Task 1: Extract `formatSessionRef` pure util

**Files:**

- Create: `src/utils/sessionRef.ts`
- Create: `src/__tests__/utils/sessionRef.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/__tests__/utils/sessionRef.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { formatSessionRef } from '@/utils/sessionRef';

const id = 'app-1234abcd-ffff-0000-1111-222233334444';
const projectPath = '/Users/u/repo';

describe('formatSessionRef', () => {
  it('emits the canonical markdown for a normal title', () => {
    expect(formatSessionRef({ id, projectPath, title: 'My session' })).toBe(
      `*[My session](${projectPath}::${id})`
    );
  });

  it('truncates titles longer than 20 chars with an ellipsis', () => {
    // 21 chars
    const title = 'abcdefghijklmnopqrstu';
    expect(formatSessionRef({ id, projectPath, title })).toBe(
      `*[abcdefghijklmnopqrst...](${projectPath}::${id})`
    );
  });

  it('keeps exactly 20-char titles without an ellipsis', () => {
    const title = 'abcdefghijklmnopqrst'; // 20 chars
    expect(formatSessionRef({ id, projectPath, title })).toBe(
      `*[abcdefghijklmnopqrst](${projectPath}::${id})`
    );
  });

  it('replaces brackets and newlines with spaces, then trims', () => {
    expect(formatSessionRef({ id, projectPath, title: '  [Hello]\nworld\r  ' })).toBe(
      `*[Hello world](${projectPath}::${id})`
    );
  });

  it('renders empty label for whitespace-only titles', () => {
    expect(formatSessionRef({ id, projectPath, title: '   \n\r  ' })).toBe(
      `*[](${projectPath}::${id})`
    );
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/utils/sessionRef.test.ts`
Expected: FAIL — `Cannot find module '@/utils/sessionRef'`.

- [ ] **Step 3: Implement the util**

Create `src/utils/sessionRef.ts`:

```ts
/**
 * Canonical session-reference markdown produced by both the `*` mention picker
 * (see `useSessionMentions.addMention`) and the sidebar context-menu "Copy
 * session reference" action (see `SessionItem.handleCopySessionRef`).
 *
 * Output format: `*[<label>](<projectPath>::<id>)`
 *
 * `label` is `title` with brackets/newlines stripped, trimmed, and truncated
 * to 20 chars with an ellipsis. Matches the regex in
 * `TextareaWithHighlight` / `Markdown.tsx` for chip rendering.
 */
export function formatSessionRef({
  id,
  projectPath,
  title,
}: {
  id: string;
  projectPath: string;
  title: string;
}): string {
  const safeTitle = title.replace(/[\r\n[\]]+/g, ' ').trim();
  const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
  return `*[${label}](${projectPath}::${id})`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/utils/sessionRef.test.ts`
Expected: PASS, 5/5.

- [ ] **Step 5: Commit**

```bash
git add src/utils/sessionRef.ts src/__tests__/utils/sessionRef.test.ts
git commit -m "feat(util): add formatSessionRef shared helper"
```

---

## Task 2: Refactor `useSessionMentions.addMention` to consume the util

**Files:**

- Modify: `src/hooks/useSessionMentions.ts` (lines 123-130)

- [ ] **Step 1: Inspect the existing implementation**

Run: `npx grep -n "addMention" src/hooks/useSessionMentions.ts`
Expected: Lines 42 (interface), 123 (callback definition).

Open `src/hooks/useSessionMentions.ts` and confirm the existing block matches:

```ts
const addMention = useCallback(
  (session: { id: string; projectPath: string; title: string }): string => {
    const safeTitle = session.title.replace(/[\r\n[\]]+/g, ' ').trim();
    const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
    return `*[${label}](${session.projectPath}::${session.id})`;
  },
  []
);
```

- [ ] **Step 2: Add the import**

At the top of `src/hooks/useSessionMentions.ts`, in the local-imports group (after the existing `@/utils/api`, `@/utils/logger` lines), add:

```ts
import { formatSessionRef } from '@/utils/sessionRef';
```

- [ ] **Step 3: Replace the implementation**

Replace the `addMention` block with:

```ts
const addMention = useCallback(
  (session: { id: string; projectPath: string; title: string }): string =>
    formatSessionRef(session),
  []
);
```

- [ ] **Step 4: Run the typecheck + util test to confirm nothing regressed**

Run: `npx tsc --noEmit -p tsconfig.json && npx vitest run src/__tests__/utils/sessionRef.test.ts`
Expected: typecheck passes, 5/5 tests pass.

- [ ] **Step 5: Run any existing hook test that exercises addMention**

Run: `npx vitest run src/hooks 2>/dev/null; echo "(no useSessionMentions tests exist yet — that's fine)"`
Expected: no failures attributable to this refactor (output of byte-identical string is unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useSessionMentions.ts
git commit -m "refactor(useSessionMentions): use shared formatSessionRef util"
```

---

## Task 3: Add i18n strings

**Files:**

- Modify: `src/i18n/locales/zh-CN/sidebar.json` (the `contextMenu` block, after `manageLinks`)
- Modify: `src/i18n/locales/en/sidebar.json` (the `contextMenu` block, after `manageLinks`)

- [ ] **Step 1: Add the zh-CN key**

In `src/i18n/locales/zh-CN/sidebar.json`, locate the `contextMenu` block and append a new key after `"manageLinks": "关联会话..."`:

```json
    "manageLinks": "关联会话...",
    "copySessionRef": "复制会话引用"
```

- [ ] **Step 2: Add the en key**

In `src/i18n/locales/en/sidebar.json`, locate the `contextMenu` block and append after `"manageLinks": "Linked sessions..."`:

```json
    "manageLinks": "Linked sessions...",
    "copySessionRef": "Copy session reference"
```

- [ ] **Step 3: Verify JSON is valid**

Run: `node -e "JSON.parse(require('fs').readFileSync('src/i18n/locales/zh-CN/sidebar.json','utf8')); JSON.parse(require('fs').readFileSync('src/i18n/locales/en/sidebar.json','utf8')); console.log('ok')"`
Expected: `ok`.

- [ ] **Step 4: Commit**

```bash
git add src/i18n/locales/zh-CN/sidebar.json src/i18n/locales/en/sidebar.json
git commit -m "i18n(sidebar): add copySessionRef string"
```

---

## Task 4: Add the menu item to `SessionItem`

**Files:**

- Modify: `src/components/sidebar/components/SessionItem.tsx`
- Create: `src/__tests__/components/sidebar/SessionItem.copy-ref.test.tsx`

- [ ] **Step 1: Write the failing component test**

Create `src/__tests__/components/sidebar/SessionItem.copy-ref.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import SessionItem from '@/components/sidebar/components/SessionItem';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { SessionData } from '@/types/hooks';

// Stub react-i18next so we can assert on keys directly.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-CN', changeLanguage: () => Promise.resolve() },
  }),
  Trans: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const project: ProjectViewModel = {
  name: 'repo',
  displayName: 'repo',
  path: '/u/repo',
  fullPath: '/u/repo',
  sessions: [],
  sessionMeta: { total: 0 },
} as unknown as ProjectViewModel;

const session: SessionListItem = {
  id: 'app-1234abcd-ffff-0000-1111-222233334444',
  provider_session_id: 'raw-xyz',
  provider: 'claude',
  projectPath: '/u/repo',
  summary: 'Hello world',
  lastActivity: new Date().toISOString(),
} as unknown as SessionListItem;

const sessionData: SessionData = {
  isCursorSession: false,
  isCodexSession: false,
  isOpencodeSession: false,
  sessionName: 'Hello world',
  sessionTime: session.lastActivity!,
  sessionStatus: 'idle',
  hasActiveStatus: false,
  messageCount: 0,
} as unknown as SessionData;

const noop = () => {};

function renderItem() {
  return render(
    <SessionItem
      currentTime={new Date()}
      formatTimeAgo={() => 'just now'}
      handleTouchClick={() => () => {}}
      isPinned={false}
      onCancelEditingSession={noop}
      onDeleteSession={noop}
      onEditingSessionNameChange={noop}
      onProjectSelect={noop}
      onSessionClick={noop}
      onStartEditingSession={noop}
      onTogglePin={noop}
      onUpdateSessionTitle={noop}
      project={project}
      session={session}
      sessionData={sessionData}
      t={((k: string) => k) as never}
    />
  );
}

describe('SessionItem — Copy session reference', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('writes the formatSessionRef payload to clipboard and shows the copied toast', async () => {
    renderItem();

    // Open the context menu on the desktop variant.
    const desktopButton = screen
      .getAllByRole('button')
      .find((el) => el.className.includes('hover:bg-accent/50'))!;
    fireEvent.contextMenu(desktopButton);

    // Click the new menu item.
    const item = await screen.findByText('contextMenu.copySessionRef');
    fireEvent.click(item);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      '*[Hello world](/u/repo::app-1234abcd-ffff-0000-1111-222233334444)'
    );

    expect(await screen.findByText('contextMenu.copied')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/__tests__/components/sidebar/SessionItem.copy-ref.test.tsx`
Expected: FAIL with `Unable to find an element with the text: contextMenu.copySessionRef`.

- [ ] **Step 3: Update the imports in `SessionItem.tsx`**

In `src/components/sidebar/components/SessionItem.tsx` line 1, add `Asterisk` to the existing lucide import:

```tsx
import { Asterisk, Clock, Trash2, Check, X, Copy, Pin, FileText, Link2, Tag } from 'lucide-react';
```

In the local-imports group, add:

```tsx
import { formatSessionRef } from '@/utils/sessionRef';
```

- [ ] **Step 4: Add the `handleCopySessionRef` callback**

In `SessionItem.tsx`, immediately after `handleCopyAppId` (around line 142–151), insert:

```tsx
const handleCopySessionRef = useCallback(async () => {
  try {
    const ref = formatSessionRef({
      id: session.id,
      projectPath: session.projectPath,
      title: sessionName,
    });
    await navigator.clipboard.writeText(ref);
    closeContextMenu();
    setCopyToast(tSidebar('contextMenu.copied'));
    setTimeout(() => setCopyToast(null), 2000);
  } catch (_error) {
    log.error('failed to copy session ref', { err: _error });
  }
}, [session.id, session.projectPath, sessionName, closeContextMenu, tSidebar]);
```

- [ ] **Step 5: Bump the `menuHeight` estimates**

In `renderContextMenu`, change:

```tsx
const menuHeight = isClaudeSession ? 346 : 256;
```

to:

```tsx
const menuHeight = isClaudeSession ? 380 : 290;
```

- [ ] **Step 6: Render the new menu button**

In `renderContextMenu`, find the block:

```tsx
{
  /* Separator */
}
<div className="border-t border-border my-1" />;

{
  /* Copy App ID */
}
<button
  className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
  onClick={handleCopyAppId}
>
  <Copy className="w-4 h-4" />
  {tSidebar('contextMenu.copyAppId')}
</button>;
```

Insert the new button between the separator and Copy App ID so it becomes the first item in the copy group:

```tsx
{
  /* Separator */
}
<div className="border-t border-border my-1" />;

{
  /* Copy session reference — first copy item, paste into any ChatInput */
}
<button
  className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
  onClick={handleCopySessionRef}
>
  <Asterisk className="w-4 h-4" />
  {tSidebar('contextMenu.copySessionRef')}
</button>;

{
  /* Copy App ID */
}
<button
  className="w-full px-3 py-2 text-sm text-left hover:bg-accent flex items-center gap-2"
  onClick={handleCopyAppId}
>
  <Copy className="w-4 h-4" />
  {tSidebar('contextMenu.copyAppId')}
</button>;
```

- [ ] **Step 7: Run the component test to verify it passes**

Run: `npx vitest run src/__tests__/components/sidebar/SessionItem.copy-ref.test.tsx`
Expected: PASS, 1/1.

- [ ] **Step 8: Run the util test again to confirm nothing drifted**

Run: `npx vitest run src/__tests__/utils/sessionRef.test.ts`
Expected: PASS, 5/5.

- [ ] **Step 9: Run the full quality gate**

Run: `npm run check`
Expected: typecheck + lint + format all pass.

- [ ] **Step 10: Commit**

```bash
git add src/components/sidebar/components/SessionItem.tsx \
        src/__tests__/components/sidebar/SessionItem.copy-ref.test.tsx
git commit -m "feat(sidebar): add Copy session reference context-menu item"
```

---

## Task 5: Manual verification

**Files:** none (manual)

- [ ] **Step 1: Start the dev server (if not already running)**

Run: `npm run dev:status`
If not running: `npm run dev:start`

- [ ] **Step 2: Open the app and verify the menu item**

Use the `agent-browser` skill (session `session-quick-ref-manual`) OR open the dev URL manually:

1. Right-click any session in the left sidebar (use a non-current session).
2. Confirm a new "复制会话引用" item appears as the first item below the `删除` separator with the `*` (Asterisk) icon.
3. Click it. Confirm the "已复制！" toast appears.
4. Switch to any open ChatInput and paste (`Cmd+V` / `Ctrl+V`).
5. Confirm the textarea renders a purple chip (not raw `*[...]` text).
6. Send the message; confirm `SessionRefBadge` renders in the bubble and clicking it navigates to the referenced session.

- [ ] **Step 3: Verify provider coverage**

Repeat Step 2 against:

- a Cursor session (right-click should still NOT show any menu — pre-existing behavior, the early-return on `isCursorSession` still applies);
- a Codex session (new item should appear; `JSONL file path` row is correctly hidden because `isClaudeSession === false`);
- a Claude session (new item appears, JSONL row also visible).

- [ ] **Step 4: Close agent-browser session (if used)**

Run via agent-browser: `close --session session-quick-ref-manual`

- [ ] **Step 5: Final commit (only if manual verification surfaced doc fixes)**

If everything worked, no extra commit is needed.

---

## Self-Review Summary

- **Spec coverage:** Menu item (Task 4), label formatting (Task 1), `sessionName` source (Task 4 step 4), Asterisk icon (Task 4 step 3 & 6), all-provider visibility (Task 5 step 3), toast reuse (Task 4 step 4), format de-duplication via util (Tasks 1 + 2), i18n keys (Task 3) — all mapped.
- **Out of scope:** No direct-insertion path, no Markdown/SessionRefBadge changes, no backend change — none of these appear in any task.
- **Type consistency:** `formatSessionRef({ id, projectPath, title })` signature is identical in Tasks 1, 2, and 4.
- **No placeholders:** Every code block is complete and copy-paste ready.
