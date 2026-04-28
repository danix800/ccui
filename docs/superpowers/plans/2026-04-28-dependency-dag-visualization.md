# Dependency DAG Visualization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a DAG (Directed Acyclic Graph) tab to FloatingHarness that visualizes dependency relationships between feature items using React Flow + dagre auto-layout.

**Architecture:** New backend endpoint returns all dependencies for a feature list. Frontend hook fetches this data alongside existing harness data. A new `DependencyGraph` component uses `@xyflow/react` with `dagre` layout to render items as nodes and dependencies as directed edges, integrated as a new tab in `FloatingHarness`.

**Tech Stack:** `@xyflow/react` (v12), `dagre` (auto-layout), existing React/TypeScript/TailwindCSS stack.

**Design Spec:** `docs/superpowers/specs/2026-04-28-dependency-dag-visualization-design.md`

---

### Task 1: Install NPM Dependencies

**Files:**

- Modify: `package.json`

- [ ] **Step 1: Install @xyflow/react and dagre**

```bash
npm install @xyflow/react dagre
npm install -D @types/dagre
```

- [ ] **Step 2: Verify installation**

Run: `npm ls @xyflow/react dagre`
Expected: Both packages listed without errors

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "deps: add @xyflow/react and dagre for DAG visualization"
```

---

### Task 2: Backend — Add `getDependenciesByFeatureList` to Database

**Files:**

- Modify: `server/harness/database/harness-db.ts`

- [ ] **Step 1: Add the `getDependenciesByFeatureList` method**

Add a new method to the `harnessDb` object (after the existing `getDependents` method around line 1216). This method queries all items in a feature list, then finds all dependencies involving those items.

```typescript
getDependenciesByFeatureList(featureListId: string): HarnessDependency[] {
  // Get all item IDs in this feature list
  const itemRows = db
    .prepare(
      'SELECT id FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL'
    )
    .all(featureListId) as { id: string }[];

  if (itemRows.length === 0) return [];

  const itemIds = itemRows.map((r) => r.id);
  const placeholders = itemIds.map(() => '?').join(',');

  // Find all dependencies where either source or target is in this feature list
  const rows = db
    .prepare(
      `SELECT * FROM harness_dependencies
       WHERE deleted_at IS NULL
         AND (
           (source_type = 'feature_item' AND source_id IN (${placeholders}))
           OR (depends_on_type = 'feature_item' AND depends_on_id IN (${placeholders}))
         )
       ORDER BY created_at`
    )
    .all(...itemIds, ...itemIds) as DependencyRow[];

  return rows.map(toDependency);
},
```

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness-db): add getDependenciesByFeatureList batch query"
```

---

### Task 3: Backend — Add GET Route for Feature List Dependencies

**Files:**

- Modify: `server/harness/routes/harness.ts`

- [ ] **Step 1: Add the route**

Add after the existing feature list routes (around line 160, after the `/harness/feature-lists/:id/stats` route). Follow the existing pattern used by other feature-list routes (e.g., the GET `/harness/feature-lists/:id` at line 99):

```typescript
// GET dependencies for all items in a feature list
router.get(
  '/harness/feature-lists/:featureListId/dependencies',
  localhostOnly,
  (req: Request, res: Response) => {
    try {
      const { featureListId } = req.params;
      const dependencies = harnessDb.getDependenciesByFeatureList(featureListId);
      res.json({ success: true, data: dependencies });
    } catch (error) {
      log.error('get feature list dependencies error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add server/harness/routes/harness.ts
git commit -m "feat(harness-routes): add GET feature-lists/:id/dependencies endpoint"
```

---

### Task 4: Frontend API — Add `dependenciesByFeatureList`

**Files:**

- Modify: `src/utils/api.ts`

- [ ] **Step 1: Add method to harness namespace**

In `src/utils/api.ts`, add after the existing `hasData` method (around line 373) inside the `harness` object:

```typescript
dependenciesByFeatureList: (featureListId: string): Promise<Response> =>
  authenticatedFetch(
    `/api/internal/harness/feature-lists/${featureListId}/dependencies`
  ),
```

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/utils/api.ts
git commit -m "feat(api): add harness.dependenciesByFeatureList client method"
```

---

### Task 5: Frontend Hook — Add Dependencies to `useHarnessData`

**Files:**

- Modify: `src/hooks/useHarnessData.ts`

- [ ] **Step 1: Add HarnessDependency to type imports**

At line 6 in the import block, add `HarnessDependency` to the imported types:

```typescript
import type {
  CycleSummary,
  FeatureList,
  FeatureStats,
  HarnessDependency,
  HarnessEvent,
  HarnessReport,
  HarnessSession,
} from '@shared/types/harness';
```

- [ ] **Step 2: Add dependencies to return interface**

In the `UseHarnessDataReturn` interface (around line 17), add:

```typescript
interface UseHarnessDataReturn {
  featureList: FeatureList | null;
  featureStats: FeatureStats | null;
  cycleSummary: CycleSummary | null;
  reports: HarnessReport[];
  events: HarnessEvent[];
  sessions: HarnessSession[];
  dependencies: HarnessDependency[];
  isLoading: boolean;
  error: string | null;
  hasData: boolean;
  refresh: () => Promise<void>;
}
```

- [ ] **Step 3: Add state and fetch logic**

Add state declaration after the existing `sessions` state (around line 39):

```typescript
const [dependencies, setDependencies] = useState<HarnessDependency[]>([]);
```

Add `api.harness.dependenciesByFeatureList(featureListId).catch(() => null)` to the existing `Promise.all` call (around line 60). The updated parallel fetch becomes:

```typescript
const [statsRes, eventsRes, reportsRes, summaryRes, sessionsRes, depsRes] = await Promise.all([
  api.harness.featureStats(featureListId),
  api.harness.eventsByFeatureList(featureListId).catch(() => null),
  api.harness.reportsByFeatureList(featureListId).catch(() => null),
  api.harness.featureListSummary(featureListId).catch(() => null),
  api.harness.sessionsByFeatureList(featureListId).catch(() => null),
  api.harness.dependenciesByFeatureList(featureListId).catch(() => null),
]);
```

After the existing sessions handling block (around line 93), add:

```typescript
if (depsRes?.ok) {
  const depsData = (await depsRes.json()) as { data: HarnessDependency[] };
  setDependencies(depsData.data);
} else {
  setDependencies([]);
}
```

In the 404 reset block (around line 99), add `setDependencies([]);`.

In the return statement, add `dependencies`:

```typescript
return {
  featureList,
  featureStats,
  cycleSummary,
  reports,
  events,
  sessions,
  dependencies,
  isLoading,
  error,
  hasData,
  refresh: fetchData,
};
```

- [ ] **Step 4: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useHarnessData.ts
git commit -m "feat(useHarnessData): add dependencies to harness data hook"
```

---

### Task 6: i18n — Add Dependency-Related Keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

- [ ] **Step 1: Add English keys**

In `src/i18n/locales/en/chat.json`, inside the `"harness"` object (around line 257), add after the existing `"skipped": "Skipped"` entry:

```json
"dependencies": "Dependencies",
"dependenciesEmpty": "No dependencies defined",
"dependenciesEmptyHint": "Dependencies are created by the Planner during PGE orchestration",
"dependencyPending": "Pending",
"dependencyResolved": "Resolved"
```

- [ ] **Step 2: Add Chinese keys**

In `src/i18n/locales/zh-CN/chat.json`, inside the `"harness"` object (around line 257), add after the existing `"skipped": "已跳过"` entry:

```json
"dependencies": "依赖图",
"dependenciesEmpty": "暂无依赖关系",
"dependenciesEmptyHint": "依赖关系由 Planner 在 PGE 编排时创建",
"dependencyPending": "待解决",
"dependencyResolved": "已解决"
```

- [ ] **Step 3: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "i18n: add dependency graph related keys (en + zh-CN)"
```

---

### Task 7: Component — Create `DependencyGraph.tsx`

**Files:**

- Create: `src/components/DependencyGraph.tsx`

- [ ] **Step 1: Create the DependencyGraph component**

Create `src/components/DependencyGraph.tsx` with the following implementation. This component:

- Accepts feature items and dependencies as props
- Builds React Flow nodes/edges from the data
- Uses dagre for automatic TB layout
- Renders custom FeatureNode with status-colored styling
- Shows empty state when no dependencies exist

```tsx
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  Background,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  ReactFlowProvider,
} from '@xyflow/react';
import dagre from 'dagre';

import { createLogger } from '@/utils/logger';

import type { FeatureItem, HarnessDependency } from '@shared/types/harness';

import '@xyflow/react/dist/style.css';

const log = createLogger('DependencyGraph');

// --- Status color map ---

const statusColors: Record<string, { bg: string; border: string; text: string }> = {
  completed: {
    bg: 'bg-green-100 dark:bg-green-900/40',
    border: 'border-green-500 dark:border-green-400',
    text: 'text-green-800 dark:text-green-200',
  },
  in_progress: {
    bg: 'bg-blue-100 dark:bg-blue-900/40',
    border: 'border-blue-500 dark:border-blue-400',
    text: 'text-blue-800 dark:text-blue-200',
  },
  blocked: {
    bg: 'bg-red-100 dark:bg-red-900/40',
    border: 'border-red-500 dark:border-red-400',
    text: 'text-red-800 dark:text-red-200',
  },
  pending: {
    bg: 'bg-gray-100 dark:bg-gray-800/40',
    border: 'border-gray-400 dark:border-gray-500',
    text: 'text-gray-700 dark:text-gray-300',
  },
  skipped: {
    bg: 'bg-yellow-100 dark:bg-yellow-900/40',
    border: 'border-yellow-500 dark:border-yellow-400',
    text: 'text-yellow-800 dark:text-yellow-200',
  },
};

// --- Custom node ---

interface FeatureNodeData {
  label: string;
  status: string;
  [key: string]: unknown;
}

function FeatureNode({ data }: NodeProps<Node<FeatureNodeData>>) {
  const colors = statusColors[data.status] ?? statusColors.pending;
  return (
    <div
      className={`rounded-md border-2 px-3 py-1.5 text-xs font-medium shadow-sm ${colors.bg} ${colors.border} ${colors.text}`}
      style={{ minWidth: 160, maxWidth: 220 }}
    >
      <div className="truncate">{data.label}</div>
    </div>
  );
}

const nodeTypes = { feature: FeatureNode };

// --- Layout with dagre ---

const NODE_WIDTH = 180;
const NODE_HEIGHT = 44;

function layoutGraph(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', ranksep: 50, nodesep: 30 });

  for (const node of nodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  const layoutedNodes = nodes.map((node) => {
    const pos = g.node(node.id);
    return {
      ...node,
      position: {
        x: pos.x - NODE_WIDTH / 2,
        y: pos.y - NODE_HEIGHT / 2,
      },
    };
  });

  return { nodes: layoutedNodes, edges };
}

// --- Build graph data ---

function buildGraphData(
  items: FeatureItem[],
  dependencies: HarnessDependency[]
): { nodes: Node[]; edges: Edge[] } {
  const itemMap = new Map(items.map((item) => [item.id, item]));

  // Only include items that participate in dependencies
  const participatingIds = new Set<string>();
  for (const dep of dependencies) {
    if (dep.sourceType === 'feature_item') participatingIds.add(dep.sourceId);
    if (dep.dependsOnType === 'feature_item') participatingIds.add(dep.dependsOnId);
  }

  // If there are dependencies, show all items (including isolated ones)
  const itemsToShow = dependencies.length > 0 ? items : [];

  const nodes: Node[] = itemsToShow.map((item) => ({
    id: item.id,
    type: 'feature',
    position: { x: 0, y: 0 }, // dagre will set this
    data: {
      label: `${item.name}`,
      status: item.status,
    },
  }));

  // Edge: from dependsOn → source (B → A means A depends on B, arrow shows "enables")
  const edges: Edge[] = dependencies
    .filter(
      (dep) =>
        dep.sourceType === 'feature_item' &&
        dep.dependsOnType === 'feature_item' &&
        itemMap.has(dep.sourceId) &&
        itemMap.has(dep.dependsOnId)
    )
    .map((dep) => ({
      id: dep.id,
      source: dep.dependsOnId,
      target: dep.sourceId,
      style: {
        stroke: dep.status === 'pending' ? '#f97316' : '#9ca3af',
        strokeDasharray: dep.status === 'pending' ? '5 5' : undefined,
        strokeWidth: 2,
      },
      animated: dep.status === 'pending',
      markerEnd: {
        type: 'arrowclosed' as const,
        color: dep.status === 'pending' ? '#f97316' : '#9ca3af',
      },
    }));

  return layoutGraph(nodes, edges);
}

// --- Inner component (needs ReactFlowProvider) ---

interface DependencyGraphInnerProps {
  items: FeatureItem[];
  dependencies: HarnessDependency[];
  emptyMessage: string;
  emptyHint: string;
}

function DependencyGraphInner({
  items,
  dependencies,
  emptyMessage,
  emptyHint,
}: DependencyGraphInnerProps) {
  const { fitView } = useReactFlow();
  const graphData = useMemo(() => buildGraphData(items, dependencies), [items, dependencies]);

  const [nodes, setNodes, onNodesChange] = useNodesState(graphData.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(graphData.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Update when data changes
  useEffect(() => {
    setNodes(graphData.nodes);
    setEdges(graphData.edges);
    // Fit view after layout
    setTimeout(() => fitView({ padding: 0.2 }), 50);
  }, [graphData, setNodes, setEdges, fitView]);

  // Highlight upstream/downstream on click
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (selectedNodeId === node.id) {
        // Deselect — reset all styles
        setSelectedNodeId(null);
        setEdges((eds) =>
          eds.map((e) => ({
            ...e,
            style: {
              ...e.style,
              opacity: 1,
            },
          }))
        );
        setNodes((nds) =>
          nds.map((n) => ({
            ...n,
            style: { ...n.style, opacity: 1 },
          }))
        );
        return;
      }

      setSelectedNodeId(node.id);

      // Find connected node IDs (upstream + downstream)
      const connectedIds = new Set<string>([node.id]);
      const connectedEdgeIds = new Set<string>();

      // Walk upstream (find all ancestors)
      const walkUp = (id: string) => {
        for (const e of graphData.edges) {
          if (e.target === id && !connectedIds.has(e.source)) {
            connectedIds.add(e.source);
            connectedEdgeIds.add(e.id);
            walkUp(e.source);
          }
        }
      };

      // Walk downstream (find all dependents)
      const walkDown = (id: string) => {
        for (const e of graphData.edges) {
          if (e.source === id && !connectedIds.has(e.target)) {
            connectedIds.add(e.target);
            connectedEdgeIds.add(e.id);
            walkDown(e.target);
          }
        }
      };

      walkUp(node.id);
      walkDown(node.id);

      // Also include edges directly connected to node
      for (const e of graphData.edges) {
        if (connectedIds.has(e.source) && connectedIds.has(e.target)) {
          connectedEdgeIds.add(e.id);
        }
      }

      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          style: {
            ...n.style,
            opacity: connectedIds.has(n.id) ? 1 : 0.2,
          },
        }))
      );
      setEdges((eds) =>
        eds.map((e) => ({
          ...e,
          style: {
            ...e.style,
            opacity: connectedEdgeIds.has(e.id) ? 1 : 0.1,
          },
        }))
      );
    },
    [selectedNodeId, graphData.edges, setNodes, setEdges]
  );

  if (dependencies.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-sm text-muted-foreground">
        <p>{emptyMessage}</p>
        <p className="mt-1 text-xs opacity-70">{emptyHint}</p>
      </div>
    );
  }

  log.debug('rendering dependency graph', {
    nodes: nodes.length,
    edges: edges.length,
  });

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={onNodeClick}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={true}
      minZoom={0.3}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={16} size={1} />
      <MiniMap nodeStrokeWidth={3} pannable zoomable style={{ height: 80, width: 120 }} />
    </ReactFlow>
  );
}

// --- Public component ---

interface DependencyGraphProps {
  items: FeatureItem[];
  dependencies: HarnessDependency[];
  emptyMessage: string;
  emptyHint: string;
}

export function DependencyGraph(props: DependencyGraphProps) {
  return (
    <div className="h-full w-full" style={{ minHeight: 300 }}>
      <ReactFlowProvider>
        <DependencyGraphInner {...props} />
      </ReactFlowProvider>
    </div>
  );
}
```

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/components/DependencyGraph.tsx
git commit -m "feat: add DependencyGraph component with React Flow + dagre layout"
```

---

### Task 8: Integration — Add Dependencies Tab to FloatingHarness

**Files:**

- Modify: `src/components/FloatingHarness.tsx`

- [ ] **Step 1: Add import for DependencyGraph**

Add to the import section at the top of `FloatingHarness.tsx`:

```typescript
import { DependencyGraph } from '@/components/DependencyGraph';
```

- [ ] **Step 2: Update HarnessTab type**

At line 40, update the type to include the new tab:

```typescript
export type HarnessTab = 'features' | 'reports' | 'timeline' | 'dependencies' | 'sessions';
```

- [ ] **Step 3: Add tab to tabs array**

In the `tabs` array definition (around line 906-911), add the dependencies tab between 'timeline' and 'sessions':

```typescript
const tabs: { key: HarnessTab; label: string }[] = [
  { key: 'features', label: t('harness.features', 'Features') },
  { key: 'reports', label: t('harness.reports', 'Reports') },
  { key: 'timeline', label: t('harness.timeline', 'Timeline') },
  { key: 'dependencies', label: t('harness.dependencies', 'Dependencies') },
  { key: 'sessions', label: t('harness.sessions', 'Sessions') },
];
```

- [ ] **Step 4: Add dependencies data from hook**

Find where `useHarnessData` is called (in the component that uses it). Add `dependencies` to the destructured return value. The hook call already returns it from Task 5; just destructure it:

```typescript
const {
  featureList,
  featureStats,
  cycleSummary,
  reports,
  events,
  sessions,
  dependencies,
  // ... rest
} = useHarnessData(selectedFeatureListId);
```

- [ ] **Step 5: Add tab content rendering**

In the tab content section (around line 970-982), add the dependencies tab content between timeline and sessions:

```typescript
{activeTab === 'dependencies' && (
  <div className="h-full" style={{ minHeight: 300 }}>
    <DependencyGraph
      items={featureList?.items ?? []}
      dependencies={dependencies}
      emptyMessage={t('harness.dependenciesEmpty', 'No dependencies defined')}
      emptyHint={t(
        'harness.dependenciesEmptyHint',
        'Dependencies are created by the Planner during PGE orchestration'
      )}
    />
  </div>
)}
```

- [ ] **Step 6: Verify typecheck passes**

Run: `npm run typecheck`
Expected: No errors

- [ ] **Step 7: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(FloatingHarness): add Dependencies tab with DAG visualization"
```

---

### Task 9: Quality Check and Final Verification

- [ ] **Step 1: Run full quality check**

Run: `npm run check`
Expected: typecheck + lint + format all pass

- [ ] **Step 2: Fix any lint/format issues**

If `npm run check` reports issues, fix them. Common issues:

- Unused imports
- Missing semicolons or trailing commas (auto-fixed by prettier)
- Any `any` types that slipped in

- [ ] **Step 3: Verify build succeeds**

Run: `npm run build`
Expected: Build completes without errors

- [ ] **Step 4: Final commit if needed**

```bash
git add -A
git commit -m "fix: address lint and format issues for dependency DAG feature"
```
