---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-knowledge-clear-all-plan.md
---

# Knowledge Store Clear All + Seed Re-import — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a one-click factory reset to the knowledge store that clears all 6 tables and re-imports seed knowledge from a version-controlled JSON file.

**Architecture:** New `DELETE /api/internal/knowledge/all` endpoint calls `knowledgeDb.clearAll()` (transaction over 6 tables), then reads `server/data/seed-knowledge.json` and inserts each entry via `knowledgeRepo.save()`. Frontend adds a red "Clear All" button in FloatingMemory with a type-to-confirm modal.

**Tech Stack:** Express, better-sqlite3, React, TailwindCSS, i18next

---

### Task 1: Create Seed Knowledge JSON File

**Files:**

- Create: `server/data/seed-knowledge.json`

**Step 1: Create the seed data file**

Create `server/data/seed-knowledge.json` with the 3 meta-knowledge entries from notebooks #8, #9, #10. Each entry has: `content`, `category`, `scope`, `tags`, `confidence`, `source_type`, `source_tool`.

````jsonc
[
  {
    "content": "知识注入诊断方法：\n\n### 1. 服务端日志（默认 info 级别可见）\n\n| 日志消息 | 含义 |\n|---------|------|\n| `Knowledge injection: FTS keyword matching` | 显示提取的 keywords 和 ftsHits 数 |\n| `Knowledge injection: score filtering` | 显示过滤前后条数和被 drop 的条目详情 |\n| `Knowledge injection: final selection` | 显示最终注入的条目摘要 |\n| `Knowledge injection: appended shared knowledge to system prompt`（core.ts） | 确认实际注入成功 |\n\n如果以上日志全部没有出现，说明 `buildKnowledgeBlock()` 根本没被调用（检查 `options.cwd && !sessionId` 条件）。\n\n### 2. knowledge_events 表查询\n\n```sql\nSELECT event_type, keywords, candidates_count, filtered_count, injected_count, dropped, created_at\nFROM knowledge_events WHERE event_type LIKE 'injection%' ORDER BY created_at DESC LIMIT 10;\n```\n\n| event_type | candidates | filtered | 含义 |\n|-----------|-----------|---------|------|\n| `injection_fts` | > 0 | > 0 | 正常注入 |\n| `injection_empty` | > 0 | 0 | 关键词匹配到候选但全部被阈值过滤 |\n| `injection_empty` | 0 | 0 | FTS 完全未命中 |\n\n### 关键陷阱：查对 DB\n\nMCP create_session 默认路由到主服务器，子会话的注入事件记录在主项目的 auth.db 中。Worktree 有独立的 DB 副本，查 worktree 的 DB 会看不到子会话的注入记录。\n\n关键代码位置：\n- server/utils/knowledge-injection.ts:314 — FTS matching log\n- server/utils/knowledge-injection.ts:379 — Score filtering log\n- server/utils/knowledge-injection.ts:434 — Final selection log\n- server/claude-sdk/core.ts:294 — System prompt append confirmation",
    "category": "fact",
    "scope": "project:github.com/danix800/claudecodeui",
    "tags": ["knowledge-injection", "debugging", "diagnostics", "knowledge-events"],
    "confidence": 0.95,
    "source_type": "human",
    "source_tool": "manual",
  },
  {
    "content": "Archaeology Extraction Workflow:\n\n1. 调用 archaeology_get_pending_sessions 获取待处理会话列表\n2. 调用 archaeology_get_unprocessed_messages 获取未处理消息（支持 limit/offset 分页）\n3. 阅读消息内容，识别值得持久化的知识类型：pattern/decision/gotcha/preference/fact\n4. 调用 save_knowledge 保存条目（scope 必须为 project:github.com/danix800/claudecodeui，project_id 必须为 github.com/danix800/claudecodeui）\n5. 调用 archaeology_mark_processed 标记进度（使用最后一条消息的 cursor 值）\n\n注意事项：每条消息自带 cursor 字段直接使用；支持增量处理；大会话建议分批处理（limit=200）。",
    "category": "pattern",
    "scope": "project:github.com/danix800/claudecodeui",
    "tags": ["archaeology", "extraction", "workflow", "knowledge-store"],
    "confidence": 0.95,
    "source_type": "human",
    "source_tool": "manual",
  },
  {
    "content": "Knowledge Extraction Quality Criteria:\n\n应该提取：跨会话可复用的知识、架构决策及理由、踩坑经验、代码模式、项目事实。\n不应该提取：一次性调试信息、过于具体的修复步骤、会话上下文信息、通用编程知识。\n格式要求：内容简洁聚焦一个知识点；包含足够上下文让没读过原始会话的人也能理解；选择准确的 category；添加有意义的 tags；evidence 引用相关源文件和行号。",
    "category": "preference",
    "scope": "project:github.com/danix800/claudecodeui",
    "tags": ["archaeology", "extraction", "quality", "knowledge-store"],
    "confidence": 0.95,
    "source_type": "human",
    "source_tool": "manual",
  },
]
````

**Step 2: Commit**

```bash
git add server/data/seed-knowledge.json
git commit -m "feat: add seed knowledge JSON for factory reset re-import"
```

---

### Task 2: Add `clearAll()` to Database Layer

**Files:**

- Modify: `server/database/knowledge.ts` (after `delete` method, ~line 398)

**Step 1: Add `clearAll` method to `knowledgeDb`**

Add after the existing `delete` method (line 398):

```typescript
  // Clear all knowledge data (factory reset)
  clearAll: (): Record<string, number> => {
    const counts: Record<string, number> = {};
    const transaction = db.transaction(() => {
      // Order matters: delete referencing tables first
      counts.feedback = (db.prepare('DELETE FROM knowledge_feedback').run() as { changes: number }).changes;
      counts.sessionRefs = (db.prepare('DELETE FROM session_knowledge_refs').run() as { changes: number }).changes;
      counts.events = (db.prepare('DELETE FROM knowledge_events').run() as { changes: number }).changes;
      counts.config = (db.prepare('DELETE FROM knowledge_config').run() as { changes: number }).changes;
      counts.extractionProgress = (db.prepare('DELETE FROM extraction_progress').run() as { changes: number }).changes;
      // Entries last — FTS5 triggers auto-sync the knowledge_fts table
      counts.entries = (db.prepare('DELETE FROM knowledge_entries').run() as { changes: number }).changes;
    });
    transaction();
    return counts;
  },
```

**Step 2: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS (no new errors)

**Step 3: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add clearAll() method to knowledge database layer"
```

---

### Task 3: Add `clearAll()` to Repository + Seed Import Logic

**Files:**

- Modify: `server/repositories/knowledge.ts` (add new method)

**Step 1: Add clearAll method with seed import**

Add a new method to the `KnowledgeRepository` class:

```typescript
  /**
   * Factory reset: clear all knowledge tables, then re-import seed entries.
   */
  clearAll(): { deleted: Record<string, number>; seeded: number } {
    const deleted = knowledgeDb.clearAll();
    log.info('Knowledge: cleared all tables', { deleted });

    // Re-import seed knowledge
    let seeded = 0;
    try {
      const seedPath = new URL('../../data/seed-knowledge.json', import.meta.url);
      const seedData = JSON.parse(readFileSync(seedPath, 'utf-8'));
      if (Array.isArray(seedData)) {
        for (const seed of seedData) {
          knowledgeDb.create(seed.content, seed.category, {
            scope: seed.scope,
            tags: seed.tags ?? [],
            confidence: seed.confidence ?? 0.7,
            sourceType: seed.source_type ?? 'human',
            sourceTool: seed.source_tool ?? 'manual',
            projectId: seed.project_id ?? null,
            evidence: seed.evidence ?? [],
          });
          seeded++;
        }
      }
      log.info('Knowledge: re-imported seed entries', { seeded });
    } catch (err) {
      log.warn('Knowledge: failed to load seed data (continuing without seeds)', { err });
    }

    return { deleted, seeded };
  }
```

Add `import { readFileSync } from 'node:fs';` at the top of the file if not already present.

**Step 2: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS

**Step 3: Commit**

```bash
git add server/repositories/knowledge.ts
git commit -m "feat: add clearAll with seed re-import to knowledge repository"
```

---

### Task 4: Add DELETE /api/internal/knowledge/all Endpoint

**Files:**

- Modify: `server/routes/internal/knowledge.ts` (add before the existing `DELETE /:id` route, ~line 352)

**Step 1: Add the endpoint**

Insert before the `DELETE /knowledge/:id` route (line 352). The `/all` route **must** come before `/:id` to avoid Express matching `all` as an `id` param:

```typescript
// ============================================================================
// DELETE /api/internal/knowledge/all — factory reset
// ============================================================================
router.delete('/knowledge/all', localhostOnly, (_req: Request, res: Response): void => {
  try {
    const result = knowledgeRepo.clearAll();
    log.info('Knowledge: factory reset completed', result);
    res.json({ success: true, ...result });
  } catch (error) {
    log.error('Knowledge: factory reset error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

Note: The route uses `knowledgeRepo` which is already available in this file's scope. Check if `knowledgeRepo` is imported — if not, it may need to be instantiated. Looking at the existing delete handler (line 359), it uses `knowledgeRepo.delete(id)`, so `knowledgeRepo` is already in scope.

**Step 2: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS

**Step 3: Verify route order**

Confirm the `/knowledge/all` route is defined BEFORE `/knowledge/:id` in the file, otherwise Express will try to match `all` as an id.

**Step 4: Commit**

```bash
git add server/routes/internal/knowledge.ts
git commit -m "feat: add DELETE /api/internal/knowledge/all endpoint for factory reset"
```

---

### Task 5: Add `clearAll` to Frontend Hook

**Files:**

- Modify: `src/hooks/useKnowledge.ts`

**Step 1: Add clearAll to the interface and implementation**

Add to the `UseKnowledgeReturn` interface (after `deprecateEntry`, line 85):

```typescript
clearAll: () => Promise<{ deleted: Record<string, number>; seeded: number } | null>;
```

Add the implementation (after the `deprecateEntry` callback, ~line 247):

```typescript
// ── Clear all (factory reset) ─────────────────────────────────────────────

const clearAll = useCallback(async (): Promise<{
  deleted: Record<string, number>;
  seeded: number;
} | null> => {
  try {
    const res = await authenticatedFetch(`${API_BASE}/knowledge/all`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (data.success) {
      await refresh();
      return { deleted: data.deleted, seeded: data.seeded };
    }
    return null;
  } catch (error) {
    log.error('Failed to clear all knowledge', { err: error });
    return null;
  }
}, [refresh]);
```

Add `clearAll` to the return object (after `deprecateEntry`, line 278):

```typescript
    clearAll,
```

**Step 2: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS

**Step 3: Commit**

```bash
git add src/hooks/useKnowledge.ts
git commit -m "feat: add clearAll() to useKnowledge hook"
```

---

### Task 6: Add i18n Keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

**Step 1: Add English keys**

In `en/chat.json`, inside the `"memory"` object, add a new `"clearAll"` section (after the `"add"` section, ~line 434):

```json
    "clearAll": {
      "button": "Clear All",
      "title": "Factory Reset Knowledge Store",
      "warning": "This will permanently delete ALL knowledge entries, events, feedback, configuration, and extraction progress. Seed knowledge ({{seedCount}} entries) will be re-imported automatically.",
      "confirmLabel": "Type CLEAR to confirm",
      "confirm": "Clear All",
      "cancel": "Cancel",
      "success": "Cleared {{total}} items, re-seeded {{seeded}} entries"
    }
```

**Step 2: Add Chinese keys**

In `zh-CN/chat.json`, add the corresponding section in the same location:

```json
    "clearAll": {
      "button": "清除全部",
      "title": "知识库恢复出厂",
      "warning": "这将永久删除所有知识条目、事件记录、反馈、配置和提取进度。种子知识（{{seedCount}} 条）将自动重新导入。",
      "confirmLabel": "输入 CLEAR 以确认",
      "confirm": "清除全部",
      "cancel": "取消",
      "success": "已清除 {{total}} 项，重新导入 {{seeded}} 条种子知识"
    }
```

**Step 3: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: add i18n keys for knowledge clear-all"
```

---

### Task 7: Add Clear All Button + Confirmation Modal to FloatingMemory

**Files:**

- Modify: `src/components/FloatingMemory.tsx`

**Step 1: Add ClearAllModal component**

Add a new component before the main `FloatingMemory` component. It renders a modal dialog with:

- Warning text (from i18n)
- Text input that must match `CLEAR`
- Confirm button (disabled until input matches)
- Cancel button

```tsx
function ClearAllModal({
  onConfirm,
  onCancel,
  t,
}: {
  onConfirm: () => void;
  onCancel: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const [input, setInput] = useState('');
  const confirmed = input === 'CLEAR';

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999]">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-5 max-w-md w-full mx-4">
        <h3 className="text-base font-semibold text-red-600 dark:text-red-400 mb-3">
          {t('memory.clearAll.title')}
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          {t('memory.clearAll.warning', { seedCount: 3 })}
        </p>
        <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
          {t('memory.clearAll.confirmLabel')}
        </label>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md
                     bg-white dark:bg-gray-700 text-sm mb-4
                     focus:ring-2 focus:ring-red-500 focus:border-transparent"
          placeholder="CLEAR"
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm rounded-md
                       text-gray-600 dark:text-gray-300
                       hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            {t('memory.clearAll.cancel')}
          </button>
          <button
            onClick={onConfirm}
            disabled={!confirmed}
            className="px-3 py-1.5 text-sm rounded-md font-medium
                       bg-red-600 text-white
                       hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {t('memory.clearAll.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Add Clear All button to the header**

In the header area of FloatingMemory, next to the existing "Add" button (Plus icon, ~line 694-705), add a red Trash2 button:

```tsx
{
  /* Clear all button */
}
<button
  onClick={() => setShowClearAllModal(true)}
  className="p-1 rounded transition-colors text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 hover:text-red-600"
  title={t('memory.clearAll.button')}
>
  <Trash2 size={14} />
</button>;
```

Make sure `Trash2` is imported from `lucide-react` (it's already used elsewhere in the file for single-entry delete).

**Step 3: Add state and handler**

In the main FloatingMemory component, add:

```tsx
const [showClearAllModal, setShowClearAllModal] = useState(false);
```

Get `clearAll` from the hook:

```tsx
const { ..., clearAll } = useKnowledge();
```

Add the handler:

```tsx
const handleClearAll = useCallback(async () => {
  setShowClearAllModal(false);
  const result = await clearAll();
  if (result) {
    // Optional: could show a toast here
    log.info('Knowledge factory reset complete', result);
  }
}, [clearAll]);
```

**Step 4: Render the modal**

At the bottom of the component's return, just before the closing `</div>`, render the modal conditionally:

```tsx
{
  showClearAllModal && (
    <ClearAllModal onConfirm={handleClearAll} onCancel={() => setShowClearAllModal(false)} t={t} />
  );
}
```

**Step 5: Run checks**

```bash
npm run check
```

Expected: PASS (typecheck + lint + format)

**Step 6: Commit**

```bash
git add src/components/FloatingMemory.tsx
git commit -m "feat: add Clear All button with confirmation modal to FloatingMemory"
```

---

### Task 8: Manual Verification

**Step 1: Start dev server**

```bash
npm run dev
```

**Step 2: Open the UI and navigate to the Knowledge panel**

Open FloatingMemory. Verify:

- Red trash icon button visible next to the Add (Plus) button
- Clicking it opens the confirmation modal
- Typing `CLEAR` enables the confirm button
- Clicking confirm clears all entries and shows seed entries (3 entries)
- Metrics refresh to show 3 total entries

**Step 3: Verify seed entries**

Check that the 3 seed entries have correct:

- Content, category, tags
- `source_type = human`, confidence = 0.95
- Scope = `project:github.com/danix800/claudecodeui`

**Step 4: Run full check**

```bash
npm run check
```

Expected: PASS
