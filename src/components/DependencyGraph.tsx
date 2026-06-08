import {
  Background,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  ReactFlowProvider,
} from '@xyflow/react';
import ELK, { type ElkNode, type LayoutOptions } from 'elkjs/lib/elk.bundled.js';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useTheme } from '@/contexts/useTheme';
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
  // Render all 4 handles (hidden) so edges can connect from any side regardless
  // of ELK layout direction (DOWN vs RIGHT). ReactFlow picks the right one via
  // each node's sourcePosition/targetPosition.
  return (
    <div
      className={`rounded-md border-2 px-3 py-1.5 text-xs font-medium shadow-sm ${colors.bg} ${colors.border} ${colors.text}`}
      style={{ minWidth: 160, maxWidth: 220 }}
    >
      <Handle type="target" position={Position.Top} style={{ visibility: 'hidden' }} />
      <Handle type="target" position={Position.Left} style={{ visibility: 'hidden' }} />
      <div className="truncate">{data.label}</div>
      <Handle type="source" position={Position.Bottom} style={{ visibility: 'hidden' }} />
      <Handle type="source" position={Position.Right} style={{ visibility: 'hidden' }} />
    </div>
  );
}

const nodeTypes = { feature: FeatureNode };

// --- Layout with ELK ---

const NODE_WIDTH = 220;
const NODE_HEIGHT = 44;
const LAYOUT_DIRECTION: 'DOWN' | 'RIGHT' = 'DOWN';

const elk = new ELK();

const elkLayoutOptions: LayoutOptions = {
  'elk.algorithm': 'layered',
  'elk.direction': LAYOUT_DIRECTION,
  // BRANDES_KOEPF gives compact, well-aligned node placement
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  // LAYER_SWEEP (the default) is the strongest crossing-minimization heuristic
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '80',
  'elk.layered.spacing.edgeNodeBetweenLayers': '20',
};

// For DOWN, edges flow top→bottom: source handle is Bottom, target is Top.
// For RIGHT, edges flow left→right: source handle is Right, target is Left.
const sourcePos = LAYOUT_DIRECTION === 'DOWN' ? Position.Bottom : Position.Right;
const targetPos = LAYOUT_DIRECTION === 'DOWN' ? Position.Top : Position.Left;

async function layoutGraph(
  nodes: Node[],
  edges: Edge[]
): Promise<{ nodes: Node[]; edges: Edge[] }> {
  if (nodes.length === 0) {
    return { nodes, edges };
  }

  const elkGraph: ElkNode = {
    id: 'root',
    layoutOptions: elkLayoutOptions,
    children: nodes.map((n) => ({
      id: n.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
    })),
  };

  const layouted = await elk.layout(elkGraph);
  const positionMap = new Map<string, { x: number; y: number }>();
  for (const child of layouted.children ?? []) {
    positionMap.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
  }

  const layoutedNodes = nodes.map((node) => ({
    ...node,
    position: positionMap.get(node.id) ?? { x: 0, y: 0 },
    sourcePosition: sourcePos,
    targetPosition: targetPos,
  }));

  return { nodes: layoutedNodes, edges };
}

// --- Build raw graph data (no positions yet) ---

function buildRawGraphData(
  items: FeatureItem[],
  dependencies: HarnessDependency[]
): { nodes: Node[]; edges: Edge[] } {
  const itemMap = new Map(items.map((item) => [item.id, item]));

  // If there are dependencies, show all items (including isolated ones)
  const itemsToShow = dependencies.length > 0 ? items : [];

  const nodes: Node[] = itemsToShow.map((item) => ({
    id: item.id,
    type: 'feature',
    position: { x: 0, y: 0 }, // ELK will set this after async layout
    data: {
      label: item.name,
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
      type: 'smoothstep',
      style: {
        stroke: dep.status === 'pending' ? '#f97316' : '#6b7280',
        strokeDasharray: dep.status === 'pending' ? '5 5' : undefined,
        strokeWidth: 2,
      },
      animated: dep.status === 'pending',
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: dep.status === 'pending' ? '#f97316' : '#6b7280',
        width: 20,
        height: 20,
      },
    }));

  return { nodes, edges };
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
  const { isDarkMode } = useTheme();
  const rawGraph = useMemo(() => buildRawGraphData(items, dependencies), [items, dependencies]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isLayouting, setIsLayouting] = useState(false);

  // Run async ELK layout whenever the raw graph changes
  useEffect(() => {
    let cancelled = false;
    setIsLayouting(true);

    layoutGraph(rawGraph.nodes, rawGraph.edges)
      .then((laidOut) => {
        if (cancelled) return;
        setNodes(laidOut.nodes);
        setEdges(laidOut.edges);
        setIsLayouting(false);
        // Fit view after layout settles
        setTimeout(() => fitView({ padding: 0.2 }), 50);
      })
      .catch((err) => {
        if (cancelled) return;
        log.error('ELK layout failed', { error: err });
        // Fallback: render with zero positions so the user still sees something
        setNodes(rawGraph.nodes);
        setEdges(rawGraph.edges);
        setIsLayouting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawGraph, setNodes, setEdges, fitView]);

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
        for (const e of rawGraph.edges) {
          if (e.target === id && !connectedIds.has(e.source)) {
            connectedIds.add(e.source);
            connectedEdgeIds.add(e.id);
            walkUp(e.source);
          }
        }
      };

      // Walk downstream (find all dependents)
      const walkDown = (id: string) => {
        for (const e of rawGraph.edges) {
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
      for (const e of rawGraph.edges) {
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
    [selectedNodeId, rawGraph.edges, setNodes, setEdges]
  );

  if (dependencies.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-sm text-muted-foreground">
        <p>{emptyMessage}</p>
        <p className="mt-1 text-xs opacity-70">{emptyHint}</p>
      </div>
    );
  }

  // While ELK is computing the initial layout, show a placeholder rather
  // than flashing nodes piled on top of each other at (0,0).
  if (isLayouting && nodes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <p>Computing graph layout…</p>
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
      <MiniMap
        nodeStrokeWidth={3}
        pannable
        zoomable
        nodeColor={(node) => {
          const status = (node.data as FeatureNodeData | undefined)?.status ?? 'pending';
          const map: Record<string, string> = {
            completed: '#22c55e',
            in_progress: '#3b82f6',
            blocked: '#ef4444',
            pending: '#6b7280',
            skipped: '#eab308',
          };
          return map[status] ?? '#6b7280';
        }}
        maskColor={isDarkMode ? 'rgba(0, 0, 0, 0.6)' : 'rgba(0, 0, 0, 0.15)'}
        style={{
          height: 80,
          width: 120,
          backgroundColor: isDarkMode ? '#1e293b' : '#f1f5f9',
        }}
      />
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
