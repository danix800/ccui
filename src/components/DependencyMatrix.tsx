import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/utils/twUtils';

import type { FeatureItem, HarnessDependency } from '@shared/types/harness';

// Status badge color (same palette as DependencyGraph for visual consistency).
const statusBadgeClass: Record<string, string> = {
  completed: 'bg-green-500',
  in_progress: 'bg-blue-500',
  blocked: 'bg-red-500',
  pending: 'bg-slate-400',
  skipped: 'bg-yellow-500',
};

interface DependencyMatrixProps {
  items: FeatureItem[];
  dependencies: HarnessDependency[];
  emptyMessage?: string;
  emptyHint?: string;
}

interface MatrixData {
  order: FeatureItem[];
  // matrix[i][j] = dependency where order[i] depends on order[j], or null.
  matrix: (HarnessDependency | null)[][];
  cycleCount: number;
}

const MAX_NODES = 80; // above this the matrix has >6400 cells — visually useless
const MIN_CELL = 18;
const MAX_CELL = 40;
const MIN_LABEL_WIDTH = 100;
const MAX_LABEL_WIDTH = 240;
const COL_HEADER_HEIGHT = 180;

export function DependencyMatrix({
  items,
  dependencies,
  emptyMessage,
  emptyHint,
}: DependencyMatrixProps) {
  const { t } = useTranslation('chat');
  const [hoverRow, setHoverRow] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<number | null>(null);

  const { order, matrix, cycleCount } = useMemo<MatrixData>(
    () => buildMatrix(items, dependencies),
    [items, dependencies]
  );

  // --- Auto-fit container width via ResizeObserver ---
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setContainerWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const N = order.length;
  // Label column shrinks together with cells when space is tight.
  const labelWidth = useMemo(() => {
    if (N === 0 || containerWidth === 0) return MAX_LABEL_WIDTH;
    const maxLabel = Math.max(
      MIN_LABEL_WIDTH,
      Math.min(MAX_LABEL_WIDTH, containerWidth - MIN_CELL * N)
    );
    return Math.floor(maxLabel);
  }, [containerWidth, N]);

  const cellSize = useMemo(() => {
    if (N === 0 || containerWidth === 0) return MAX_CELL;
    const available = containerWidth - labelWidth;
    const ideal = available / N;
    return Math.max(MIN_CELL, Math.min(MAX_CELL, Math.floor(ideal)));
  }, [containerWidth, labelWidth, N]);

  if (items.length === 0 || dependencies.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <p className="text-sm font-medium text-muted-foreground">
          {emptyMessage ?? t('harness.dependenciesEmpty')}
        </p>
        {emptyHint && <p className="mt-2 text-xs text-muted-foreground">{emptyHint}</p>}
      </div>
    );
  }

  if (items.length > MAX_NODES) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <p className="text-sm font-medium text-muted-foreground">
          {t('harness.matrixTooLarge', {
            count: items.length,
            cells: items.length * items.length,
          })}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">{t('harness.matrixTooLargeHint')}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/30 px-3 py-1.5 text-[10px]">
        <LegendChip color="bg-orange-500" label={t('harness.matrixLegendPending')} />
        <LegendChip color="bg-slate-400" label={t('harness.matrixLegendResolved')} />
        <LegendChip
          color="bg-slate-200 dark:bg-slate-700"
          label={t('harness.matrixLegendDiagonal')}
        />
        {cycleCount > 0 && (
          <LegendChip
            color="bg-red-500"
            label={t('harness.matrixLegendCycle', { count: cycleCount })}
            danger
          />
        )}
        <div className="ml-auto truncate text-muted-foreground">{t('harness.matrixHint')}</div>
      </div>

      {/* Matrix (scrollable when too large; auto-fits when there's room) */}
      <div ref={scrollRef} className="flex-1 overflow-auto bg-background">
        <div
          className="grid"
          style={{
            gridTemplateColumns: `${labelWidth}px repeat(${N}, ${cellSize}px)`,
            gridTemplateRows: `${COL_HEADER_HEIGHT}px repeat(${N}, ${cellSize}px)`,
          }}
          onMouseLeave={() => {
            setHoverRow(null);
            setHoverCol(null);
          }}
        >
          {/* Top-left corner */}
          <div className="sticky left-0 top-0 z-30 border-b border-r border-border bg-background" />

          {/* Column headers — vertical text via writing-mode (CJK chars stay upright). */}
          {order.map((item, j) => (
            <div
              key={`ch-${item.id}`}
              className={cn(
                'sticky top-0 z-20 flex flex-col items-center justify-end overflow-hidden border-b border-l border-border/60 px-0.5 pb-1',
                hoverCol === j ? 'bg-muted' : 'bg-background'
              )}
              style={{ height: COL_HEADER_HEIGHT }}
              onMouseEnter={() => setHoverCol(j)}
              title={item.name}
            >
              <span
                className={cn(
                  'mb-1 inline-block h-2 w-2 shrink-0 rounded-full',
                  statusBadgeClass[item.status] ?? 'bg-slate-400'
                )}
              />
              <div
                className="text-[10px] leading-tight text-muted-foreground"
                style={{
                  writingMode: 'vertical-rl',
                  // Flip 180° so reading direction goes bottom→top, which aligns
                  // with the row direction below (labels start near the matrix).
                  transform: 'rotate(180deg)',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  maxHeight: COL_HEADER_HEIGHT - 24,
                }}
              >
                {item.name}
              </div>
            </div>
          ))}

          {/* Rows */}
          {order.map((rowItem, i) => (
            <Fragment key={rowItem.id}>
              {/* Row label (sticky left) */}
              <div
                className={cn(
                  'sticky left-0 z-10 flex items-center gap-1.5 border-b border-r border-border px-2 text-xs',
                  hoverRow === i ? 'bg-muted' : 'bg-background'
                )}
                onMouseEnter={() => setHoverRow(i)}
              >
                <span
                  className={cn(
                    'inline-block h-2 w-2 shrink-0 rounded-full',
                    statusBadgeClass[rowItem.status] ?? 'bg-slate-400'
                  )}
                />
                <span className="truncate" title={rowItem.name}>
                  {rowItem.name}
                </span>
              </div>

              {/* Cells in this row */}
              {order.map((colItem, j) => {
                const dep = matrix[i][j];
                const isDiagonal = i === j;
                const isCycle = !isDiagonal && dep != null && j >= i;
                const isHovered = hoverRow === i || hoverCol === j;

                let bgClass = 'bg-transparent';
                if (isDiagonal) {
                  bgClass = 'bg-slate-200/60 dark:bg-slate-700/40';
                } else if (dep) {
                  if (isCycle) {
                    bgClass = 'bg-red-500';
                  } else {
                    bgClass = dep.status === 'pending' ? 'bg-orange-500' : 'bg-slate-400';
                  }
                }

                const cellTitle = isDiagonal
                  ? rowItem.name
                  : dep
                    ? `${rowItem.name}\n${isCycle ? t('harness.matrixCycleTitle') : '→'} ${colItem.name}\nstatus: ${dep.status}`
                    : '';

                return (
                  <div
                    key={`${rowItem.id}-${colItem.id}`}
                    className={cn(
                      'border-b border-l border-border/30 transition-colors',
                      bgClass,
                      isHovered && !dep && !isDiagonal && 'bg-blue-500/10',
                      isHovered && dep != null && 'ring-2 ring-inset ring-blue-400'
                    )}
                    onMouseEnter={() => {
                      setHoverRow(i);
                      setHoverCol(j);
                    }}
                    title={cellTitle}
                  />
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function LegendChip({ color, label, danger }: { color: string; label: string; danger?: boolean }) {
  return (
    <div className={cn('flex items-center gap-1.5', danger && 'text-red-500')}>
      <div className={cn('h-2.5 w-2.5 rounded-sm border border-border', color)} />
      <span className={danger ? '' : 'text-muted-foreground'}>{label}</span>
    </div>
  );
}

// --- Topological sort & matrix construction ---

function buildMatrix(items: FeatureItem[], deps: HarnessDependency[]): MatrixData {
  const order = topoSort(items, deps);
  const idToIndex = new Map(order.map((it, i) => [it.id, i] as const));
  const N = order.length;
  const matrix: (HarnessDependency | null)[][] = Array.from({ length: N }, () =>
    Array<HarnessDependency | null>(N).fill(null)
  );
  let cycleCount = 0;

  for (const d of deps) {
    if (d.sourceType !== 'feature_item' || d.dependsOnType !== 'feature_item') {
      continue;
    }
    const i = idToIndex.get(d.sourceId);
    const j = idToIndex.get(d.dependsOnId);
    if (i == null || j == null) continue;
    matrix[i][j] = d;
    // After topo sort, "i depends on j" should mean j was placed before i (j < i).
    // If j >= i, this edge is part of a cycle.
    if (j >= i && i !== j) cycleCount++;
  }

  return { order, matrix, cycleCount };
}

/**
 * Kahn's algorithm. Edge direction: dependsOn → source (base node has no incoming).
 * Stable: when multiple nodes have indegree 0, pick the one that came first in `items`.
 * Falls back to appending unsorted (cycle) nodes at the end.
 */
function topoSort(items: FeatureItem[], deps: HarnessDependency[]): FeatureItem[] {
  const itemMap = new Map(items.map((it) => [it.id, it] as const));
  const itemOrder = new Map(items.map((it, idx) => [it.id, idx] as const));
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const it of items) {
    indeg.set(it.id, 0);
    adj.set(it.id, []);
  }

  for (const d of deps) {
    if (d.sourceType !== 'feature_item' || d.dependsOnType !== 'feature_item') continue;
    if (!itemMap.has(d.sourceId) || !itemMap.has(d.dependsOnId)) continue;
    if (d.sourceId === d.dependsOnId) continue; // ignore self-loops for the sort
    adj.get(d.dependsOnId)!.push(d.sourceId);
    indeg.set(d.sourceId, (indeg.get(d.sourceId) ?? 0) + 1);
  }

  // Min-heap by original item order (stable presentation).
  const ready: string[] = [];
  for (const [id, deg] of indeg) {
    if (deg === 0) ready.push(id);
  }
  ready.sort((a, b) => (itemOrder.get(a) ?? 0) - (itemOrder.get(b) ?? 0));

  const sorted: FeatureItem[] = [];
  const visited = new Set<string>();
  while (ready.length > 0) {
    const id = ready.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    sorted.push(itemMap.get(id)!);
    const nexts = adj.get(id) ?? [];
    for (const next of nexts) {
      const newDeg = (indeg.get(next) ?? 0) - 1;
      indeg.set(next, newDeg);
      if (newDeg === 0) {
        ready.push(next);
      }
    }
    // Maintain stable order in the ready queue.
    ready.sort((a, b) => (itemOrder.get(a) ?? 0) - (itemOrder.get(b) ?? 0));
  }

  // Append any remaining (cycle) items.
  for (const it of items) {
    if (!visited.has(it.id)) sorted.push(it);
  }

  return sorted;
}
