# Feature Item Dependency DAG Visualization

**Date**: 2026-04-28
**Status**: Draft
**Scope**: FloatingHarness detail panel — new "dependency graph" tab

## Problem

The PGE workflow supports dependency tracking between feature items (via `harness_dependencies` table, MCP tools `add_dependency`/`get_dependencies`, and REST endpoints). However, the frontend has zero dependency visualization — feature items are displayed as a flat list with no indication of dependency relationships.

## Solution

Add a DAG (Directed Acyclic Graph) visualization tab to the FloatingHarness detail panel using `@xyflow/react` + `dagre` for auto layout. Read-only, item-level granularity, top-to-bottom direction.

## Architecture

```
Backend: GET /harness/feature-lists/:id/dependencies (NEW batch endpoint)
    ↓
Frontend API: api.harness.dependenciesByFeatureList(featureListId)
    ↓
Data Hook: useHarnessData → dependencies field (parallel fetch, 10s poll)
    ↓
Component: DependencyGraph.tsx (@xyflow/react + dagre)
    ↓
Custom Node: FeatureNode — status badge + item name
```

## Detailed Design

### 1. Backend — New Batch Endpoint

**File**: `server/harness/routes/harness.ts`

```
GET /api/internal/harness/feature-lists/:featureListId/dependencies
Response: HarnessDependency[]
```

**Implementation in `server/harness/database/harness-db.ts`**:

New method `getDependenciesByFeatureList(featureListId: string)`:

1. Query all item IDs belonging to the feature list from `harness_feature_items`
2. Query `harness_dependencies` WHERE `(sourceType='feature_item' AND sourceId IN (...)) OR (dependsOnType='feature_item' AND dependsOnId IN (...))`
3. Return combined dependency list

No new table or schema changes needed — leverages existing `harness_dependencies` table.

### 2. Frontend API Client

**File**: `src/utils/api.ts`

Add to `harness` namespace:

```ts
dependenciesByFeatureList(featureListId: string): Promise<HarnessDependency[]>
```

Maps to `GET /api/internal/harness/feature-lists/${featureListId}/dependencies`.

### 3. Data Hook Integration

**File**: `src/hooks/useHarnessData.ts`

Add `dependencies: HarnessDependency[]` to return value. Fetch in parallel with existing stats/events/reports calls. Same 10-second polling interval.

### 4. DAG Component — `DependencyGraph.tsx`

**File**: `src/components/DependencyGraph.tsx` (new)

**Dependencies**: `@xyflow/react`, `dagre`, `@types/dagre`

**Layout**:

- Direction: TB (top to bottom)
- dagre options: `rankdir: 'TB'`, `ranksep: 50`, `nodesep: 30`
- Auto-fit on mount via `fitView`

**Nodes** — Custom `FeatureNode` component:

- Size: ~180px wide, ~44px tall
- Content: sequence number + name (e.g., "P0-1: Watcher glob")
- Background color by status:
  - `completed` → green (bg-green-100/border-green-500, dark: bg-green-900/border-green-400)
  - `in_progress` → blue
  - `blocked` → red
  - `pending` → gray
  - `skipped` → yellow
- Compact design matching existing FloatingHarness aesthetics

**Edges**:

- Arrow from dependency source → dependency target (A depends on B → edge from B to A, showing flow direction)
- `pending` dependency: dashed stroke, orange color
- `resolved` dependency: solid stroke, muted gray
- Animated edges for `in_progress` items

**Interactions**:

- Zoom/pan (React Flow built-in)
- Click node → highlight upstream/downstream dependency chain
- Minimap for large graphs (React Flow MiniMap component)

**Empty state**: When no dependencies exist for the feature list, show centered message "No dependencies defined" with a brief explanation.

**Isolated nodes**: Feature items with no dependencies appear at the bottom, arranged horizontally.

### 5. Tab Integration

**File**: `src/components/FloatingHarness.tsx`

Add new tab "Dependencies" (i18n key: `harness.tabs.dependencies`) between "Timeline" and "Sessions" tabs. Content renders `<DependencyGraph>` when:

- A feature list is selected
- dependencies data is loaded

Tab shows dependency count badge (e.g., "3") when dependencies exist.

### 6. New NPM Dependencies

| Package         | Version | Size (gzip) | Purpose                  |
| --------------- | ------- | ----------- | ------------------------ |
| `@xyflow/react` | ^12.x   | ~45KB       | React Flow DAG rendering |
| `dagre`         | ^0.8.x  | ~10KB       | Auto layout engine       |
| `@types/dagre`  | ^0.7.x  | dev only    | TypeScript types         |

### 7. i18n

Add keys to existing i18n files:

```json
{
  "harness.tabs.dependencies": "Dependencies" / "依赖图",
  "harness.dependencies.empty": "No dependencies defined" / "暂无依赖关系",
  "harness.dependencies.emptyHint": "Dependencies are created by the Planner during PGE orchestration" / "依赖关系由 Planner 在 PGE 编排时创建",
  "harness.dependencies.pending": "Pending" / "待解决",
  "harness.dependencies.resolved": "Resolved" / "已解决"
}
```

## Out of Scope

- UI-based dependency editing (create/delete via drag)
- Feature list-level dependency visualization
- Dependency conflict detection or cycle detection
- Critical path analysis
- Export/share dependency graph

## Verification Plan

### Backend

- `curl GET /api/internal/harness/feature-lists/:id/dependencies` returns correct dependency list
- Empty list when no dependencies exist
- Only returns dependencies involving items within the specified feature list

### Frontend

- New tab appears in FloatingHarness detail panel
- DAG renders correctly with nodes and edges for a feature list with dependencies
- Empty state shown for feature lists without dependencies
- Node colors match feature item status
- Edge styles differentiate pending vs resolved
- Zoom/pan works
- `npm run check` passes (typecheck + lint + format)

## File Change Summary

| File                                    | Change                                          |
| --------------------------------------- | ----------------------------------------------- |
| `server/harness/database/harness-db.ts` | Add `getDependenciesByFeatureList()` method     |
| `server/harness/routes/harness.ts`      | Add `GET /feature-lists/:id/dependencies` route |
| `src/utils/api.ts`                      | Add `harness.dependenciesByFeatureList()`       |
| `src/hooks/useHarnessData.ts`           | Add `dependencies` to return value              |
| `src/components/DependencyGraph.tsx`    | **New** — DAG visualization component           |
| `src/components/FloatingHarness.tsx`    | Add "Dependencies" tab                          |
| `src/i18n/en.json`                      | Add dependency-related keys                     |
| `src/i18n/zh.json`                      | Add dependency-related keys                     |
| `package.json`                          | Add `@xyflow/react`, `dagre`, `@types/dagre`    |
