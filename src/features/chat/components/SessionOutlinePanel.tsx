import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { RawFileSelector, RawJsonlView } from '@/features/chat/components/OutlineRaw';
import { OutlineTreeNode } from '@/features/chat/components/OutlineTree';
import { BranchSelector } from '@/features/chat/components/OutlineTree/BranchSelector';
import {
  computeBranchLabels,
  extractBranchOptions,
  type BranchOption,
} from '@/features/chat/utils/branchOptions';

import type { RawJsonlViewHandle } from '@/features/chat/components/OutlineRaw';
import type { ViewingBranch } from '@/features/chat/hooks/useSessionOutline';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
  RawOutlineResponse,
} from '@shared/models/api/messages';

type OutlineViewMode = 'linear' | 'tree' | 'raw';

interface SessionOutlinePanelProps {
  visible: boolean;
  entries: OutlineEntryDto[];
  detail: OutlineDetail;
  onDetailChange: (detail: OutlineDetail) => void;
  onNavigate: (messageId: string, messageIndex?: number) => void;
  isLoading?: boolean;
  loadedCount?: number;
  totalCount?: number;
  sessionId?: string | null;
  activeMessageIds?: Set<string>;
  width?: number;
  // Tree mode props
  treeData?: OutlineForestResponse | null;
  collapseState?: Map<string, boolean>;
  onToggleNode?: (nodeId: string) => void;
  onSwitchBranch?: (path: string[], segmentIndex: number, label?: string) => void;
  viewingBranch?: ViewingBranch | null;
  isTreeLoading?: boolean;
  // Raw mode props
  rawData?: RawOutlineResponse | null;
  isRawLoading?: boolean;
  onFetchRaw?: (options?: {
    file?: string;
    types?: string[];
    offset?: number;
    limit?: number;
  }) => void;
  onLoadMoreRaw?: () => void;
  onClose?: () => void;
}

const DETAIL_VALUES: OutlineDetail[] = ['user_only', 'with_reply', 'with_all_text', 'full'];

// ---------------------------------------------------------------------------
// DetailSelector – custom dropdown matching RawFileSelector style
// ---------------------------------------------------------------------------

const DetailSelector: React.FC<{
  value: OutlineDetail;
  labels: Record<OutlineDetail, string>;
  onChange: (v: OutlineDetail) => void;
}> = ({ value, labels, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="text-[10px] px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex items-center gap-0.5"
      >
        <span className="truncate max-w-[10rem]">{labels[value]}</span>
        <span className="text-[8px]">▼</span>
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1 z-20 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded shadow-lg min-w-[10rem] max-h-[16rem] overflow-y-auto">
          {DETAIL_VALUES.map((v) => {
            const isSelected = v === value;
            return (
              <button
                key={v}
                onClick={() => {
                  onChange(v);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-1 text-[10px] transition-colors ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'
                }`}
              >
                {labels[v]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SessionOutlinePanelInner: React.FC<SessionOutlinePanelProps> = ({
  visible,
  entries,
  detail,
  onDetailChange,
  onNavigate,
  isLoading,
  loadedCount,
  totalCount,
  sessionId,
  activeMessageIds,
  width,
  treeData,
  collapseState,
  onToggleNode,
  onSwitchBranch,
  viewingBranch,
  isTreeLoading,
  rawData,
  isRawLoading,
  onFetchRaw,
  onLoadMoreRaw,
  onClose,
}) => {
  const { t } = useTranslation('chat');
  const [viewMode, setViewMode] = useState<OutlineViewMode>('linear');
  const detailLabels: Record<OutlineDetail, string> = useMemo(
    () => ({
      user_only: t('outline.detail.userMessages'),
      with_reply: t('outline.detail.lastReply'),
      with_all_text: t('outline.detail.allText'),
      full: t('outline.detail.full'),
    }),
    [t]
  );
  const listRef = useRef<HTMLDivElement>(null);
  const prevEntriesLengthRef = useRef(0);
  const prevSessionIdRef = useRef<string | null | undefined>(sessionId);
  const [selectedBranch, setSelectedBranch] = useState<BranchOption | null>(null);

  // Ref for Raw view expand/collapse all
  const rawViewRef = useRef<RawJsonlViewHandle>(null);

  // Raw file selector state (local, synced from rawData)
  const [rawCurrentFile, setRawCurrentFile] = useState<string>('main');
  const [copyToastMsg, setCopyToastMsg] = useState<string | null>(null);

  // Sync rawCurrentFile from rawData
  useEffect(() => {
    if (rawData?.currentFile) {
      setRawCurrentFile(rawData.currentFile);
    }
  }, [rawData?.currentFile]);

  // Handle raw file change
  const handleRawFileChange = useCallback(
    (fileId: string) => {
      setRawCurrentFile(fileId);
      onFetchRaw?.({ file: fileId });
    },
    [onFetchRaw]
  );

  // Extract branch options from tree data
  const branchOptions = useMemo(() => {
    if (!treeData || treeData.segments.length === 0) return [];
    return extractBranchOptions(treeData);
  }, [treeData]);

  // Compute hierarchical branch labels for Tree view
  const branchLabels = useMemo(() => {
    if (!treeData || treeData.segments.length === 0) return new Map<string, string>();
    return computeBranchLabels(treeData);
  }, [treeData]);

  // Re-select branch when branchOptions change (new session / new tree data)
  useEffect(() => {
    if (branchOptions.length > 0) {
      const active = [...branchOptions].reverse().find((b) => b.isActive && !b.disabled);
      setSelectedBranch(active || branchOptions.find((b) => !b.disabled) || branchOptions[0]);
    } else {
      setSelectedBranch(null);
    }
  }, [branchOptions]);

  // Sync dropdown when BranchBanner "return to active" is clicked
  useEffect(() => {
    if (!viewingBranch && branchOptions.length > 0) {
      const active = [...branchOptions].reverse().find((b) => b.isActive && !b.disabled);
      if (active && selectedBranch?.id !== active.id) {
        setSelectedBranch(active);
      }
    }
  }, [viewingBranch, branchOptions, selectedBranch]);

  // Handle branch selection — trigger switchBranch for non-active branches
  const handleBranchSelect = (branch: BranchOption) => {
    setSelectedBranch(branch);
    if (branch.isActive) {
      // Return to active branch view
      onSwitchBranch?.([], 0);
    } else {
      onSwitchBranch?.(branch.path, branch.segmentIndex, branch.label);
    }
  };

  // Reset tracking when session changes so the next entries load triggers scroll-to-bottom.
  useEffect(() => {
    if (sessionId !== prevSessionIdRef.current) {
      prevSessionIdRef.current = sessionId;
      prevEntriesLengthRef.current = 0;
      setSelectedBranch(null);
      setViewMode('linear');
      setRawCurrentFile('main');
    }
  }, [sessionId]);

  // Auto-scroll to bottom when entries first load for a session.
  useEffect(() => {
    const wasEmpty = prevEntriesLengthRef.current === 0;
    prevEntriesLengthRef.current = entries.length;

    if (wasEmpty && entries.length > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries]);

  // Build a set of outline entry IDs that correspond to currently visible messages.
  const activeEntryIds = useMemo(() => {
    if (!activeMessageIds || activeMessageIds.size === 0 || entries.length === 0) {
      return new Set<string>();
    }

    const result = new Set<string>();
    for (const visibleId of activeMessageIds) {
      let found = false;
      for (const entry of entries) {
        if (entry.id === visibleId) {
          result.add(entry.id);
          found = true;
          break;
        }
      }
      if (found) continue;

      let best: string | null = null;
      for (const entry of entries) {
        if (entry.id <= visibleId) {
          best = entry.id;
        } else {
          break;
        }
      }
      if (best) result.add(best);
    }
    return result;
  }, [activeMessageIds, entries]);

  // Auto-scroll the outline panel to keep the entire highlighted region visible.
  // Scroll to the last highlighted entry so the bottom of the range is always shown.
  // With `block: 'nearest'`, this only scrolls when the entry is outside the viewport.
  useEffect(() => {
    if (activeEntryIds.size === 0 || !listRef.current) return;

    const buttons = listRef.current.querySelectorAll('button');
    let lastActiveBtn: Element | null = null;
    for (const btn of buttons) {
      const entryId = btn.getAttribute('data-entry-id');
      if (entryId && activeEntryIds.has(entryId)) {
        lastActiveBtn = btn;
      }
    }
    if (lastActiveBtn) {
      lastActiveBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeEntryIds]);

  // Auto-fetch raw data on first switch to raw mode
  const rawFetchedRef = useRef(false);
  useEffect(() => {
    if (viewMode === 'raw' && !rawFetchedRef.current && onFetchRaw) {
      rawFetchedRef.current = true;
      onFetchRaw();
    }
  }, [viewMode, onFetchRaw]);

  // Reset raw fetch flag when session changes
  useEffect(() => {
    rawFetchedRef.current = false;
  }, [sessionId]);

  if (!visible) return null;

  // Cap the displayed loaded count so it never exceeds the total
  const displayedLoaded =
    loadedCount != null && totalCount != null ? Math.min(loadedCount, totalCount) : loadedCount;

  return (
    <div
      className="relative flex-shrink-0 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"
      style={{ width: width ?? 288 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="flex rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
            <button
              onClick={() => setViewMode('linear')}
              className={`text-[10px] px-1.5 py-0.5 ${
                viewMode === 'linear'
                  ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              title="List"
            >
              L
            </button>
            <button
              onClick={() => setViewMode('tree')}
              className={`text-[10px] px-1.5 py-0.5 ${
                viewMode === 'tree'
                  ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              title="Tree"
            >
              T
            </button>
            <button
              onClick={() => setViewMode('raw')}
              className={`text-[10px] px-1.5 py-0.5 ${
                viewMode === 'raw'
                  ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              title="Raw"
            >
              R
            </button>
          </div>
        </div>

        {/* Right side: mode-specific controls */}
        <div className="flex items-center gap-2 ml-auto">
          {viewMode === 'raw' ? (
            <>
              {/* File selector */}
              {rawData && rawData.files.length > 1 && (
                <RawFileSelector
                  files={rawData.files}
                  currentFile={rawCurrentFile}
                  onFileChange={handleRawFileChange}
                />
              )}

              {/* Copy file path */}
              {rawData &&
                (() => {
                  const currentFileInfo = rawData.files.find((f) => f.id === rawCurrentFile);
                  const filePath = currentFileInfo?.path;
                  return filePath ? (
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(filePath);
                        setCopyToastMsg('Copied');
                        setTimeout(() => setCopyToastMsg(null), 1500);
                      }}
                      className="text-[10px] p-1 rounded border border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                      title={filePath}
                    >
                      <svg className="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor">
                        <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z" />
                        <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z" />
                      </svg>
                    </button>
                  ) : null;
                })()}

              {/* Expand/collapse all */}
              {rawData && (
                <div className="flex rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
                  <button
                    onClick={() => rawViewRef.current?.expandAll()}
                    className="text-[10px] px-1 py-0.5 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    title="Expand all"
                  >
                    +
                  </button>
                  <button
                    onClick={() => rawViewRef.current?.collapseAll()}
                    className="text-[10px] px-1 py-0.5 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors border-l border-gray-300 dark:border-gray-600"
                    title="Collapse all"
                  >
                    −
                  </button>
                </div>
              )}

              {/* Stats */}
              {rawData && (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums">
                  {rawData.entries.length}/{rawData.total}
                </span>
              )}
            </>
          ) : (
            <>
              {/* Branch selector */}
              {viewMode === 'linear' && branchOptions.length > 1 && (
                <BranchSelector
                  options={branchOptions}
                  selected={selectedBranch}
                  onSelect={handleBranchSelect}
                />
              )}

              {/* Detail level selector */}
              {viewMode === 'linear' && (
                <DetailSelector value={detail} labels={detailLabels} onChange={onDetailChange} />
              )}

              {/* Stats */}
              {totalCount != null && totalCount > 0 && (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums">
                  {displayedLoaded ?? '?'}/{totalCount}
                </span>
              )}
            </>
          )}
        </div>

        {/* Close button */}
        {onClose && (
          <button
            onClick={onClose}
            className="text-[10px] p-1 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ml-1 flex-shrink-0"
            title="Close"
          >
            ×
          </button>
        )}
      </div>

      {/* Tree stats bar - pinned below header */}
      {viewMode === 'tree' && treeData && treeData.segments.length > 0 && (
        <div className="px-3 py-1 text-[10px] text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          {t('outline.stats.segments', { count: treeData.totalSegments })}
          {' · '}
          {t('outline.stats.branches', { count: treeData.totalBranches })}
          {' · '}
          {t('outline.stats.messages', { count: treeData.totalMessages })}
        </div>
      )}

      {/* Content area */}
      <div ref={listRef} className="flex-1 overflow-y-auto">
        {viewMode === 'raw' ? (
          // Raw JSONL view
          <RawJsonlView
            ref={rawViewRef}
            data={rawData ?? null}
            isLoading={isRawLoading ?? false}
            onFetch={(opts) => onFetchRaw?.(opts)}
            onLoadMore={onLoadMoreRaw}
          />
        ) : viewMode === 'tree' ? (
          // Tree view
          isTreeLoading ? (
            <div className="p-4 text-center text-sm text-gray-400">Loading tree...</div>
          ) : !treeData || treeData.segments.length === 0 ? (
            <div className="p-4 text-center text-sm text-gray-400">No tree data</div>
          ) : (
            <div>
              {treeData.segments.map((segment) => (
                <OutlineTreeNode
                  key={segment.id}
                  node={segment}
                  collapseState={collapseState ?? new Map()}
                  onToggle={onToggleNode ?? (() => {})}
                  onNavigate={onNavigate}
                  onSwitchBranch={onSwitchBranch ?? (() => {})}
                  activeMessageIds={activeMessageIds}
                  detail={detail}
                  branchLabels={branchLabels}
                />
              ))}
            </div>
          )
        ) : (
          // Linear view (existing)
          (() => {
            // Only filter by branch when there are multiple branches (forks exist).
            // For single-branch sessions (including OpenCode which has no forking),
            // show all entries without filtering.
            const filteredEntries =
              branchOptions.length > 1 && selectedBranch && selectedBranch.path.length > 0
                ? entries.filter(
                    (entry) =>
                      entry.messageType === 'compact_boundary' ||
                      (entry.uuid && selectedBranch.path.includes(entry.uuid))
                  )
                : entries;
            return (
              <>
                {isLoading ? (
                  <div className="p-4 text-center text-sm text-gray-400">Loading...</div>
                ) : filteredEntries.length === 0 ? (
                  <div className="p-4 text-center text-sm text-gray-400">No entries</div>
                ) : (
                  filteredEntries.map((entry) => {
                    // Render compact_boundary as a divider
                    if (entry.messageType === 'compact_boundary') {
                      return (
                        <div
                          key={`${entry.id}-${entry.globalIndex}`}
                          className="flex items-center gap-2 px-3 py-1 border-b border-dashed border-gray-100 dark:border-gray-800"
                        >
                          <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 whitespace-nowrap">
                            {entry.content || 'compact'}
                          </span>
                          <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
                        </div>
                      );
                    }

                    const isActive = activeEntryIds.has(entry.id);
                    return (
                      <button
                        key={`${entry.id}-${entry.globalIndex}`}
                        data-entry-id={entry.id}
                        onClick={() => onNavigate(entry.id, entry.messageIndex)}
                        className={`w-full text-left px-3 py-1 border-b transition-colors ${
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-100 dark:border-blue-500/30'
                            : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-100 dark:border-gray-800'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-medium flex-shrink-0 ${
                              entry.role === 'user'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-green-600 dark:text-green-400'
                            }`}
                          >
                            {entry.role === 'user' ? 'U' : 'A'}
                          </span>
                          {entry.messageType === 'tool_use' && (
                            <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300 flex-shrink-0">
                              {entry.toolName || 'tool'}
                            </span>
                          )}
                          {entry.messageType === 'thinking' && (
                            <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300 flex-shrink-0">
                              thinking
                            </span>
                          )}
                          {entry.content && (
                            <span className="text-xs text-gray-500 dark:text-gray-400 truncate min-w-0">
                              {entry.content}
                            </span>
                          )}
                          <span className="text-[10px] text-gray-400 ml-auto flex-shrink-0">
                            {formatTime(entry.timestamp)}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            );
          })()
        )}
      </div>

      {/* Status bar */}
      <div className="flex-shrink-0 border-t border-gray-200 dark:border-gray-700 px-3 py-1.5 text-[10px] text-gray-400 dark:text-gray-500">
        &nbsp;
      </div>

      {/* Copy toast */}
      {copyToastMsg && (
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-3 py-1 rounded shadow-lg z-50 animate-in fade-in slide-in-from-bottom-2 pointer-events-none">
          {copyToastMsg}
        </div>
      )}
    </div>
  );
};

function formatTime(timestamp: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const SessionOutlinePanel = React.memo(SessionOutlinePanelInner);
