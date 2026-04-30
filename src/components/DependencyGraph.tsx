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
import dagre from 'dagre';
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
  return (
    <div
      className={`rounded-md border-2 px-3 py-1.5 text-xs font-medium shadow-sm ${colors.bg} ${colors.border} ${colors.text}`}
      style={{ minWidth: 160, maxWidth: 220 }}
    >
      <Handle type="target" position={Position.Top} style={{ visibility: 'hidden' }} />
      <div className="truncate">{data.label}</div>
      <Handle type="source" position={Position.Bottom} style={{ visibility: 'hidden' }} />
    </div>
  );
}

const nodeTypes = { feature: FeatureNode };

// --- Layout with dagre ---

const NODE_WIDTH = 220;
const NODE_HEIGHT = 44;

function layoutGraph(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', ranksep: 50, nodesep: 50 });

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

  // If there are dependencies, show all items (including isolated ones)
  const itemsToShow = dependencies.length > 0 ? items : [];

  const nodes: Node[] = itemsToShow.map((item) => ({
    id: item.id,
    type: 'feature',
    position: { x: 0, y: 0 }, // dagre will set this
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
  const { isDarkMode } = useTheme();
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
