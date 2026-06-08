/**
 * Coverage smoke test for DependencyGraph (elkjs migration).
 *
 * Exercises buildRawGraphData, layoutGraph (mocked ELK), the async useEffect
 * layout flow, onNodeClick highlight, FeatureNode rendering for every status,
 * the empty/loading branches, and the MiniMap nodeColor mapper.
 */
import { render, screen, act } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { DependencyGraph } from '@/components/DependencyGraph';

import type { FeatureItem, HarnessDependency } from '@shared/types/harness';

// ── Mocks ─────────────────────────────────────────────────────────────────

// Capture ELK layout calls so we can assert they ran.
const layoutMock = vi.fn();

vi.mock('elkjs/lib/elk.bundled.js', () => {
  class FakeELK {
    layout = (graph: { children?: Array<{ id: string }> }) => {
      layoutMock(graph);
      // Assign deterministic positions so we can verify the result is consumed.
      const children = (graph.children ?? []).map((c, i) => ({
        ...c,
        x: i * 100,
        y: i * 50,
      }));
      return Promise.resolve({ ...graph, children });
    };
  }
  return { default: FakeELK };
});

vi.mock('@/contexts/useTheme', () => ({
  useTheme: () => ({ isDarkMode: false, setIsDarkMode: vi.fn() }),
}));

// Lightweight ReactFlow stand-in: invokes the registered "feature" node type
// for every node so FeatureNode's render path (and all 4 handles) is covered,
// and exposes onNodeClick + nodeColor (MiniMap) for direct interaction.
let lastOnNodeClick: ((e: React.MouseEvent, n: { id: string }) => void) | undefined;
let lastNodeColor: ((node: { data: { status: string } }) => string) | undefined;

vi.mock('@xyflow/react', async () => {
  const React = await import('react');
  return {
    Background: () => React.createElement('div', { 'data-testid': 'rf-bg' }),
    MiniMap: (props: { nodeColor?: (n: { data: { status: string } }) => string }) => {
      lastNodeColor = props.nodeColor;
      return React.createElement('div', { 'data-testid': 'rf-minimap' });
    },
    Handle: (props: { type: string; position: string }) =>
      React.createElement('span', {
        'data-testid': `rf-handle-${props.type}-${String(props.position)}`,
      }),
    Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
    MarkerType: { ArrowClosed: 'arrow-closed' },
    ReactFlowProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    ReactFlow: (props: {
      nodes: Array<{ id: string; type?: string; data: unknown }>;
      onNodeClick?: (e: React.MouseEvent, n: { id: string }) => void;
      nodeTypes?: Record<string, React.ComponentType<{ data: unknown }>>;
      children?: React.ReactNode;
    }) => {
      lastOnNodeClick = props.onNodeClick;
      const NodeComp = props.nodeTypes?.feature;
      return React.createElement(
        'div',
        { 'data-testid': 'rf-root' },
        props.children,
        props.nodes.map((n) =>
          React.createElement(
            'div',
            { key: n.id, 'data-testid': `rf-node-${n.id}` },
            NodeComp ? React.createElement(NodeComp, { data: n.data }) : null
          )
        )
      );
    },
    useReactFlow: () => {
      // Stable fitView ref — otherwise the layout effect re-fires forever.
      const fitView = React.useRef(vi.fn()).current;
      return { fitView };
    },
    useNodesState: <T,>(initial: T) => {
      const [s, setS] = React.useState<T>(initial);
      return [s, setS, vi.fn()] as const;
    },
    useEdgesState: <T,>(initial: T) => {
      const [s, setS] = React.useState<T>(initial);
      return [s, setS, vi.fn()] as const;
    },
  };
});

// ── Helpers ───────────────────────────────────────────────────────────────

const makeItem = (id: string, status: FeatureItem['status'] = 'pending', name = id): FeatureItem =>
  ({
    id,
    featureListId: 'fl-x',
    seq: 1,
    name,
    description: null,
    status,
    acceptanceCriteria: null,
    notes: null,
    brief: null,
    scopeFiles: null,
    assignedSessionId: null,
    lockedBy: null,
    // Cast to satisfy remaining required fields not relevant to layout.
  }) as unknown as FeatureItem;

const makeDep = (
  id: string,
  sourceId: string,
  dependsOnId: string,
  status: HarnessDependency['status'] = 'resolved'
): HarnessDependency => ({
  id,
  sourceType: 'feature_item',
  sourceId,
  dependsOnType: 'feature_item',
  dependsOnId,
  status,
  createdAt: '2026-01-01T00:00:00.000Z',
});

// Resolve all pending microtasks/state updates inside act() so async ELK
// layout completes before assertions.
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('DependencyGraph (elkjs)', () => {
  beforeEach(() => {
    layoutMock.mockClear();
    lastOnNodeClick = undefined;
    lastNodeColor = undefined;
  });

  it('renders empty state when there are no dependencies', () => {
    render(
      <DependencyGraph
        items={[]}
        dependencies={[]}
        emptyMessage="no deps yet"
        emptyHint="add some"
      />
    );
    expect(screen.getByText('no deps yet')).toBeInTheDocument();
    expect(screen.getByText('add some')).toBeInTheDocument();
    expect(layoutMock).not.toHaveBeenCalled();
  });

  it('runs ELK layout and renders nodes for every status', async () => {
    const items: FeatureItem[] = [
      makeItem('a', 'completed'),
      makeItem('b', 'in_progress'),
      makeItem('c', 'blocked'),
      makeItem('d', 'pending'),
      makeItem('e', 'skipped'),
    ];
    const deps: HarnessDependency[] = [
      makeDep('e1', 'b', 'a'), // a → b (resolved, solid)
      makeDep('e2', 'c', 'b', 'pending'), // b → c (pending, dashed/animated)
      makeDep('e3', 'd', 'c'),
      makeDep('e4', 'e', 'd'),
      // self-referential or unknown ids should be filtered out
      makeDep('e5', 'b', 'unknown-id'),
    ];

    render(
      <DependencyGraph items={items} dependencies={deps} emptyMessage="empty" emptyHint="hint" />
    );

    await flush();

    expect(layoutMock).toHaveBeenCalledTimes(1);
    const graph = layoutMock.mock.calls[0][0];
    expect(graph.children).toHaveLength(5);
    // Filtered to 4 valid edges (e5 dropped because target id missing).
    expect(graph.edges).toHaveLength(4);
    expect(graph.layoutOptions['elk.algorithm']).toBe('layered');
    expect(graph.layoutOptions['elk.direction']).toBe('DOWN');
    expect(graph.layoutOptions['elk.layered.nodePlacement.strategy']).toBe('BRANDES_KOEPF');

    // Each FeatureNode rendered with its label, and the 4 handles are emitted.
    for (const item of items) {
      expect(screen.getByText(item.name)).toBeInTheDocument();
    }
    expect(screen.getAllByTestId(/^rf-handle-/)).toHaveLength(items.length * 4);
    expect(screen.getByTestId('rf-minimap')).toBeInTheDocument();
    expect(screen.getByTestId('rf-bg')).toBeInTheDocument();
  });

  it('highlights upstream + downstream on node click, then resets on second click', async () => {
    // chain: a -> b -> c -> d
    const items = ['a', 'b', 'c', 'd'].map((id) => makeItem(id, 'pending'));
    const deps = [makeDep('e1', 'b', 'a'), makeDep('e2', 'c', 'b'), makeDep('e3', 'd', 'c')];

    render(
      <DependencyGraph items={items} dependencies={deps} emptyMessage="empty" emptyHint="hint" />
    );
    await flush();

    expect(lastOnNodeClick).toBeDefined();

    // Click middle node → all 4 nodes are on the chain so all stay opaque,
    // but the code path that walks up/down and recomputes styles still runs.
    await act(async () => {
      lastOnNodeClick!(
        { stopPropagation: () => {} } as unknown as React.MouseEvent,
        { id: 'b' } as { id: string }
      );
    });

    // Click the same node again → deselect branch runs.
    await act(async () => {
      lastOnNodeClick!(
        { stopPropagation: () => {} } as unknown as React.MouseEvent,
        { id: 'b' } as { id: string }
      );
    });

    // MiniMap nodeColor mapper covers all status branches + the fallback.
    expect(lastNodeColor).toBeDefined();
    expect(lastNodeColor!({ data: { status: 'completed' } })).toBe('#22c55e');
    expect(lastNodeColor!({ data: { status: 'in_progress' } })).toBe('#3b82f6');
    expect(lastNodeColor!({ data: { status: 'blocked' } })).toBe('#ef4444');
    expect(lastNodeColor!({ data: { status: 'pending' } })).toBe('#6b7280');
    expect(lastNodeColor!({ data: { status: 'skipped' } })).toBe('#eab308');
    expect(lastNodeColor!({ data: { status: 'unknown' } })).toBe('#6b7280');
  });
});
