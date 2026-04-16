# PGE Frontend: Feature List + Report Floating Window Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a floating window to the chat interface that displays Feature List progress, Completion/Evaluation Reports, and PGE event timeline.

**Architecture:** A `FloatingHarness` component follows the `FloatingNotebook` pattern (draggable, resizable, min/max/close). Data is fetched via a `useHarnessData` hook calling REST endpoints. The window has three tabs: Features, Reports, Timeline.

**Depends on:** P1-P3 (harness_sessions, harness_events, events REST route). P4+P5 (soft delete). Feature List and Report endpoints already exist.

**Tech Stack:** React 18, TailwindCSS, lucide-react, authenticatedFetch, useDraggable/useResizable hooks

---

### Task 1: API Layer — Add harness endpoints to api.ts

**Files:**

- Modify: `src/utils/api.ts`

- [ ] **Step 1: Add harness API namespace**

After the existing `notebooks` namespace (around line 337), add:

```typescript
  // Harness endpoints
  harness: {
    featureListBySession: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/by-session/${sessionId}`),
    featureStats: (listId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/${listId}/stats`),
    reportsBySession: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/reports/by-session/${sessionId}`),
    eventsByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/events/${featureListId}`),
  },
```

- [ ] **Step 2: Commit**

```bash
git add src/utils/api.ts
git commit -m "feat(harness): add harness API endpoints to frontend api.ts"
```

---

### Task 2: Data Hook — Create useHarnessData

**Files:**

- Create: `src/hooks/useHarnessData.ts`

- [ ] **Step 1: Create the hook**

```typescript
import { useCallback, useEffect, useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { FeatureList, FeatureStats, HarnessEvent, HarnessReport } from '@shared/types/harness';

const log = createLogger('useHarnessData');

interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
  reports: HarnessReport[];
  events: HarnessEvent[];
  isLoading: boolean;
  error: string | null;
  hasData: boolean;
  refresh: () => Promise<void>;
}

export function useHarnessData(sessionId: string | null): UseHarnessDataReturn {
  const [featureList, setFeatureList] = useState<FeatureList | null>(null);
  const [featureStats, setFeatureStats] = useState<FeatureStats | null>(null);
  const [reports, setReports] = useState<HarnessReport[]>([]);
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setError(null);

    try {
      // Fetch feature list and reports in parallel
      const [listRes, reportsRes] = await Promise.all([
        api.harness.featureListBySession(sessionId),
        api.harness.reportsBySession(sessionId),
      ]);

      // Process feature list
      if (listRes.ok) {
        const listData = await listRes.json();
        const list = listData.data as FeatureList;
        setFeatureList(list);

        // Fetch stats and events for this feature list
        const [statsRes, eventsRes] = await Promise.all([
          api.harness.featureStats(list.id),
          api.harness.eventsByFeatureList(list.id),
        ]);

        if (statsRes.ok) {
          const statsData = await statsRes.json();
          setFeatureStats(statsData.data as FeatureStats);
        }

        if (eventsRes.ok) {
          const eventsData = await eventsRes.json();
          setEvents(eventsData.data as HarnessEvent[]);
        }
      } else if (listRes.status === 404) {
        setFeatureList(null);
        setFeatureStats(null);
        setEvents([]);
      } else {
        log.warn('failed to fetch feature list', { status: listRes.status });
      }

      // Process reports
      if (reportsRes.ok) {
        const reportsData = await reportsRes.json();
        setReports(reportsData.data as HarnessReport[]);
      } else {
        setReports([]);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      log.error('failed to fetch harness data', { err });
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const hasData = featureList !== null || reports.length > 0;

  return {
    featureList,
    featureStats,
    reports,
    events,
    isLoading,
    error,
    hasData,
    refresh: fetchData,
  };
}
```

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useHarnessData.ts
git commit -m "feat(harness): add useHarnessData hook for frontend data fetching"
```

---

### Task 3: Component — Create FloatingHarness

**Files:**

- Create: `src/components/FloatingHarness.tsx`

This is the main floating window component. It follows the FloatingNotebook pattern (draggable, resizable, minimize/maximize/close). Uses three tabs: Features, Reports, Timeline.

- [ ] **Step 1: Create FloatingHarness.tsx**

Create `src/components/FloatingHarness.tsx` with the full component implementation. Key structure:

```typescript
import { ClipboardList, RefreshCw, X, Minimize2, Maximize2 } from 'lucide-react';
import React, { useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useHarnessData } from '@/hooks/useHarnessData';
import { bringToFront } from '@/utils/windowZIndex';

import type { FeatureItem, HarnessReport, HarnessEvent, FeatureStats } from '@shared/types/harness';

type HarnessTab = 'features' | 'reports' | 'timeline';

interface FloatingHarnessProps {
  sessionId: string | null;
  onClose?: () => void;
  visible?: boolean;
}
```

**Window shell**: Same pattern as FloatingNotebook — header bar with title, tab buttons, min/max/close controls. Body renders active tab content.

**Features tab** content:

- Progress bar showing completed/total (colored segments for each status)
- Stats row: `5/8 completed · 1 in progress · 2 pending`
- Item list with status badges and notes

**Reports tab** content:

- Section for each report, grouped by type (completion / evaluation)
- Completion: task description, self-evaluation results (3 checks with pass/fail icons), outputs, known issues
- Evaluation: overall badge, recommendation badge, phase 1/2/3 details, issues table, summary

**Timeline tab** content:

- Vertical timeline with event_type labels, timestamps, session IDs
- Color-coded dots by event type

**Empty state**: "No harness data for this session" message with ClipboardList icon.

The full component implementation should be approximately 400-500 lines following the FloatingNotebook structure for window management (drag, resize, minimize, maximize, z-index) and TailwindCSS for styling.

- [ ] **Step 2: Add i18n keys**

Add translation keys for harness labels. Check which i18n files exist and add keys for:

- `fab.harness` → "Harness"
- `harness.features` → "Features"
- `harness.reports` → "Reports"
- `harness.timeline` → "Timeline"
- `harness.noData` → "No harness data for this session"
- `harness.completed` / `harness.inProgress` / `harness.pending` / `harness.blocked` / `harness.skipped`
- `harness.completionReport` / `harness.evaluationReport`
- `harness.selfEval` / `harness.outputs` / `harness.knownIssues`
- `harness.recommendation` / `harness.phase1` / `harness.phase2` / `harness.phase3`

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 4: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(harness): add FloatingHarness component with Features/Reports/Timeline tabs"
```

---

### Task 4: Integration — Wire FloatingHarness into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

- [ ] **Step 1: Add import**

After the existing floating component imports (line 25-27), add:

```typescript
import FloatingHarness from '@/components/FloatingHarness';
```

- [ ] **Step 2: Add showHarness state**

After the existing `showMemory` state (around line 426), add:

```typescript
const [showHarness, setShowHarness] = useState(
  () => localStorage.getItem('showHarness') === 'true'
);
useEffect(() => {
  localStorage.setItem('showHarness', String(showHarness));
}, [showHarness]);
```

- [ ] **Step 3: Add FAB button**

After the Canvas FAB button (around line 1887), before the Split View button, add:

```tsx
{
  /* Harness */
}
<button
  onClick={() => setShowHarness((v) => !v)}
  className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
    showHarness
      ? 'bg-blue-500 border-blue-500 text-white'
      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
  }`}
  title="Toggle harness panel"
>
  <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
    {t('fab.harness', 'Harness')}
  </span>
  <ClipboardList className="w-4 h-4 flex-shrink-0" />
</button>;
```

Add `ClipboardList` to the existing lucide-react imports at the top of ChatInterface (or use inline SVG if other FAB buttons use inline SVG).

- [ ] **Step 4: Add floating window render**

After the FloatingCanvas render block (around line 2013), add:

```tsx
{
  /* Floating Harness */
}
{
  showHarness && (
    <FloatingHarness
      visible={showHarness}
      sessionId={currentAppSessionId || null}
      onClose={() => setShowHarness(false)}
    />
  );
}
```

Note: Find the variable name for the current app session ID in ChatInterface. It may be `currentAppSessionId`, `sessionId`, or derived from props/context. Check the component's props and state.

- [ ] **Step 5: Run typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 6: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat(harness): integrate FloatingHarness into ChatInterface FAB"
```

---

### Task 5: Quality Check + Visual Verification

- [ ] **Step 1: Run full quality check**

```bash
npm run check
```

Expected: 0 errors.

- [ ] **Step 2: Start dev server and verify**

Start `npm run dev` and verify:

1. FAB area shows Harness button (ClipboardList icon)
2. Clicking opens the floating window
3. Window is draggable and resizable
4. Minimize/maximize/close work
5. Features/Reports/Timeline tabs switch correctly
6. Empty state shows when no harness data
7. State persists across page refreshes (localStorage)

- [ ] **Step 3: Test with data**

If a Feature List exists (via MCP tool), verify:

1. Features tab shows progress bar and item list with correct status badges
2. Reports tab shows completion/evaluation report details
3. Timeline tab shows events (if P1-P3 is implemented)

- [ ] **Step 4: Final commit (if any fixes)**

```bash
npm run check && git add -A && git commit -m "fix(harness): address P6 frontend verification issues"
```
