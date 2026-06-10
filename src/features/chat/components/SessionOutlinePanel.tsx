import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DependencyGraph } from '@/components/DependencyGraph';
import { DependencyMatrix } from '@/components/DependencyMatrix';
import {
  FeaturesTab,
  ReportsTab,
  SessionsTab,
  TimelineTab,
  type HarnessTab,
} from '@/components/FloatingHarness';
import { ChangedFilesList } from '@/features/chat/components/OutlineFiles';
import { RawFileSelector, RawJsonlView } from '@/features/chat/components/OutlineRaw';
import { OutlineTreeNode } from '@/features/chat/components/OutlineTree';
import { BranchSelector } from '@/features/chat/components/OutlineTree/BranchSelector';
import {
  computeBranchLabels,
  extractBranchOptions,
  type BranchOption,
} from '@/features/chat/utils/branchOptions';
import { useHarnessData } from '@/hooks/useHarnessData';
import { api } from '@/utils/api';
import { formatOutlineTimestamp } from '@/utils/dateUtils';

import type { RawJsonlViewHandle } from '@/features/chat/components/OutlineRaw';
import type { ViewingBranch } from '@/features/chat/hooks/useSessionOutline';
import type { ChangedFilesResponse } from '@shared/models/api/changed-files';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
  RawOutlineResponse,
} from '@shared/models/api/messages';
import type { FeatureStats } from '@shared/types/harness';

type OutlineViewMode = 'linear' | 'tree' | 'raw' | 'files';

/** Lightweight summary returned by the "all FLs for session" endpoint */
interface FlBriefSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  stats: FeatureStats;
}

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
  onNavigateToSession?: (sessionId: string) => void;
  // Files mode props
  changedFilesData?: ChangedFilesResponse | null;
  isChangedFilesLoading?: boolean;
  onFetchChangedFiles?: () => void;
  onFileClick?: (filePath: string) => void;
}

const DETAIL_VALUES: OutlineDetail[] = ['user_only', 'with_reply', 'with_all_text', 'full'];

// ---------------------------------------------------------------------------
// HighlightText – renders text with matched query segments highlighted
// ---------------------------------------------------------------------------

const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  if (!query) return <>{text}</>;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            className="bg-yellow-200 dark:bg-yellow-700 text-inherit rounded-sm not-italic"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
};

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

// ── Feature-list dropdown selector (upward-opening, compact) ──

const FlSelector: React.FC<{
  summaries: FlBriefSummary[];
  selected: string | null;
  onChange: (id: string) => void;
}> = ({ summaries, selected, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  const current = summaries.find((fl) => fl.id === selected);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="text-[10px] px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex items-center gap-0.5"
      >
        <span className="truncate max-w-[8rem]">{current?.name || 'Select...'}</span>
        <span className="text-[8px]">▼</span>
      </button>

      {isOpen && (
        <div className="absolute bottom-full left-0 mb-1 z-20 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded shadow-lg min-w-[12rem] max-h-[16rem] overflow-y-auto">
          {summaries.map((fl) => {
            const isSel = fl.id === selected;
            return (
              <button
                key={fl.id}
                onClick={() => {
                  onChange(fl.id);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-[10px] transition-colors ${
                  isSel
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{fl.name || fl.id.slice(0, 14)}</span>
                  <span className="text-gray-400 shrink-0">
                    {fl.stats.completed}/{fl.stats.total}
                  </span>
                </div>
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
  onNavigateToSession,
  changedFilesData,
  isChangedFilesLoading,
  onFetchChangedFiles,
  onFileClick,
}) => {
  const { t } = useTranslation('chat');
  const [viewMode, setViewMode] = useState<OutlineViewMode>('linear');
  const [filesView, setFilesView] = useState<'turns' | 'history'>('turns');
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

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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

  // ── Harness Section State ──
  const [flCollapsed, setFlCollapsed] = useState(
    () => localStorage.getItem('outlineFeatureListCollapsed') === 'true'
  );
  const [harnessTab, setHarnessTab] = useState<HarnessTab>('features');
  const [flSummaries, setFlSummaries] = useState<FlBriefSummary[]>([]);
  const [selectedFlId, setSelectedFlId] = useState<string | null>(null);

  // Resizable harness panel height (persisted in localStorage)
  const HARNESS_HEIGHT_KEY = 'outlineHarnessHeight';
  const MIN_HARNESS_H = 120;
  const MAX_HARNESS_H = 600;
  const DEFAULT_HARNESS_H = 280;

  const [harnessHeight, setHarnessHeight] = useState(() => {
    const saved = localStorage.getItem(HARNESS_HEIGHT_KEY);
    if (saved) {
      const n = Number(saved);
      if (n >= MIN_HARNESS_H && n <= MAX_HARNESS_H) return n;
    }
    return DEFAULT_HARNESS_H;
  });

  const isResizingHarness = useRef(false);
  const resizeStartY = useRef(0);
  const resizeStartH = useRef(0);

  const onSplitPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      isResizingHarness.current = true;
      resizeStartY.current = e.clientY;
      resizeStartH.current = harnessHeight;
    },
    [harnessHeight]
  );

  const onSplitPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isResizingHarness.current) return;
    // Dragging up = negative deltaY = increase height
    const deltaY = resizeStartY.current - e.clientY;
    const newH = Math.min(MAX_HARNESS_H, Math.max(MIN_HARNESS_H, resizeStartH.current + deltaY));
    setHarnessHeight(newH);
  }, []);

  const onSplitPointerUp = useCallback(() => {
    if (!isResizingHarness.current) return;
    isResizingHarness.current = false;
    setHarnessHeight((h) => {
      localStorage.setItem(HARNESS_HEIGHT_KEY, String(h));
      return h;
    });
  }, []);

  useEffect(() => {
    localStorage.setItem('outlineFeatureListCollapsed', String(flCollapsed));
  }, [flCollapsed]);

  // Fetch all feature lists for the current session (+ poll every 10s)
  useEffect(() => {
    if (!sessionId) {
      setFlSummaries([]);
      setSelectedFlId(null);
      return;
    }

    let cancelled = false;

    const fetchFLs = async () => {
      try {
        const res = await api.harness.featureListsBySession(sessionId);
        if (cancelled) return;
        if (res.ok) {
          const json = (await res.json()) as { data: FlBriefSummary[] };
          setFlSummaries(json.data);
          // Auto-select first if nothing selected yet (or previous selection gone)
          setSelectedFlId((prev) => {
            if (prev && json.data.some((fl) => fl.id === prev)) return prev;
            return json.data.length > 0 ? json.data[0].id : null;
          });
        } else {
          setFlSummaries([]);
          setSelectedFlId(null);
        }
      } catch {
        if (!cancelled) {
          setFlSummaries([]);
          setSelectedFlId(null);
        }
      }
    };

    fetchFLs();
    const id = setInterval(fetchFLs, 10_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [sessionId]);

  // Full harness data for the selected feature list
  const {
    featureList: selectedFL,
    featureStats,
    cycleSummary,
    reports,
    events,
    sessions: harnessSessions,
    dependencies,
    isLoading: harnessLoading,
    hasData: harnessHasData,
    refresh: refreshHarness,
  } = useHarnessData(selectedFlId);

  // Auto-poll harness detail every 10s
  useEffect(() => {
    if (!selectedFlId) return;
    const id = setInterval(() => {
      if (!harnessLoading) refreshHarness();
    }, 10_000);
    return () => clearInterval(id);
  }, [selectedFlId, harnessLoading, refreshHarness]);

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
      setSearchQuery('');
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

  // Branch-filtered entries for Linear view (all entries shown, not search-filtered).
  const branchFilteredEntries = useMemo(() => {
    if (branchOptions.length > 1 && selectedBranch && selectedBranch.path.length > 0) {
      return entries.filter(
        (entry) =>
          entry.messageType === 'compact_boundary' ||
          (entry.uuid && selectedBranch.path.includes(entry.uuid))
      );
    }
    return entries;
  }, [entries, branchOptions, selectedBranch]);

  // Ordered list of entries matching the search query (for navigation).
  const matchedEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return branchFilteredEntries.filter((entry) => {
      if (entry.messageType === 'compact_boundary') return false;
      const contentMatch = entry.content?.toLowerCase().includes(q) ?? false;
      const toolNameMatch = entry.toolName?.toLowerCase().includes(q) ?? false;
      return contentMatch || toolNameMatch;
    });
  }, [branchFilteredEntries, searchQuery]);

  // Set of matched entry IDs for O(1) lookup during rendering.
  const matchedEntryIdSet = useMemo(
    () => new Set(matchedEntries.map((e) => e.id)),
    [matchedEntries]
  );

  // Clamp currentMatchIndex when matches change.
  useEffect(() => {
    if (matchedEntries.length === 0) {
      setCurrentMatchIndex(0);
    } else if (currentMatchIndex >= matchedEntries.length) {
      setCurrentMatchIndex(0);
    }
  }, [matchedEntries, currentMatchIndex]);

  // Navigation callbacks for cycling through search matches.
  const goToNextMatch = useCallback(() => {
    if (matchedEntries.length === 0) return;
    const next = (currentMatchIndex + 1) % matchedEntries.length;
    setCurrentMatchIndex(next);
    const entry = matchedEntries[next];
    onNavigate(entry.id, entry.messageIndex);
  }, [matchedEntries, currentMatchIndex, onNavigate]);

  const goToPrevMatch = useCallback(() => {
    if (matchedEntries.length === 0) return;
    const prev = (currentMatchIndex - 1 + matchedEntries.length) % matchedEntries.length;
    setCurrentMatchIndex(prev);
    const entry = matchedEntries[prev];
    onNavigate(entry.id, entry.messageIndex);
  }, [matchedEntries, currentMatchIndex, onNavigate]);

  // Auto-scroll outline list to the current search match.
  useEffect(() => {
    if (matchedEntries.length === 0 || !listRef.current) return;
    const entry = matchedEntries[currentMatchIndex];
    if (!entry) return;
    const el = listRef.current.querySelector(`[data-entry-id="${entry.id}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [matchedEntries, currentMatchIndex]);

  // Jump to first match when search query produces results.
  useEffect(() => {
    if (matchedEntries.length > 0) {
      setCurrentMatchIndex(0);
      const entry = matchedEntries[0];
      onNavigate(entry.id, entry.messageIndex);
    }
    // Only trigger when matchedEntries identity changes (query or entries changed).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedEntries]);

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

  // Ctrl+F / Cmd+F to focus search input when panel has keyboard focus
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f' && viewMode === 'linear') {
        e.preventDefault();
        e.stopPropagation();
        searchInputRef.current?.focus();
      }
    };
    panel.addEventListener('keydown', handler);
    return () => panel.removeEventListener('keydown', handler);
  }, [viewMode]);

  // Auto-fetch raw data on first switch to raw mode
  const rawFetchedRef = useRef(false);
  useEffect(() => {
    if (viewMode === 'raw' && !rawFetchedRef.current && onFetchRaw) {
      rawFetchedRef.current = true;
      onFetchRaw();
    }
  }, [viewMode, onFetchRaw]);

  // Auto-fetch changed files on first switch to files mode
  const changedFilesFetchedRef = useRef(false);
  useEffect(() => {
    if (viewMode === 'files' && !changedFilesFetchedRef.current && onFetchChangedFiles) {
      changedFilesFetchedRef.current = true;
      onFetchChangedFiles();
    }
  }, [viewMode, onFetchChangedFiles]);

  // Reset raw fetch flag when session changes
  useEffect(() => {
    rawFetchedRef.current = false;
    changedFilesFetchedRef.current = false;
    setFilesView('turns');
  }, [sessionId]);

  if (!visible) return null;

  // Cap the displayed loaded count so it never exceeds the total
  const displayedLoaded =
    loadedCount != null && totalCount != null ? Math.min(loadedCount, totalCount) : loadedCount;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      className="relative flex-shrink-0 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden outline-none"
      style={{ width: width ?? 288 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700 gap-1.5">
        <div className="flex items-center gap-2 flex-shrink-0">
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
            <button
              onClick={() => setViewMode('files')}
              className={`text-[10px] px-1.5 py-0.5 ${
                viewMode === 'files'
                  ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
              title={t('changedFiles.title')}
            >
              F
            </button>
          </div>
        </div>

        {/* Inline search – Linear view only */}
        {viewMode === 'linear' && (
          <div className="flex items-center gap-0.5 flex-1 min-w-0 px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-transparent focus-within:border-gray-300 dark:focus-within:border-gray-600 transition-colors">
            <svg
              className="w-2.5 h-2.5 text-gray-400 flex-shrink-0"
              viewBox="0 0 16 16"
              fill="currentColor"
            >
              <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.099zm-5.242 1.156a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11z" />
            </svg>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchQuery('');
                  searchInputRef.current?.blur();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) {
                    goToPrevMatch();
                  } else {
                    goToNextMatch();
                  }
                }
              }}
              placeholder="Search..."
              className="flex-1 min-w-0 bg-transparent text-[11px] text-gray-700 dark:text-gray-300 placeholder-gray-400 dark:placeholder-gray-500 outline-none"
            />
            {searchQuery.trim() && matchedEntries.length > 0 && (
              <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums flex-shrink-0">
                {currentMatchIndex + 1}/{matchedEntries.length}
              </span>
            )}
            {searchQuery.trim() && matchedEntries.length === 0 && (
              <span className="text-[10px] text-red-400 dark:text-red-500 flex-shrink-0">0</span>
            )}
            {searchQuery.trim() && (
              <>
                <button
                  onClick={goToPrevMatch}
                  disabled={matchedEntries.length === 0}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 disabled:opacity-30 flex-shrink-0 p-0"
                  title="Previous match (Shift+Enter)"
                >
                  <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M4.427 9.573a.75.75 0 0 1 0-1.06l3.25-3.25a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 1 1-1.06 1.06L8.207 6.853l-2.72 2.72a.75.75 0 0 1-1.06 0z" />
                  </svg>
                </button>
                <button
                  onClick={goToNextMatch}
                  disabled={matchedEntries.length === 0}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 disabled:opacity-30 flex-shrink-0 p-0"
                  title="Next match (Enter)"
                >
                  <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M11.573 6.427a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0l-3.25-3.25a.75.75 0 1 1 1.06-1.06l2.72 2.72 2.72-2.72a.75.75 0 0 1 1.06 0z" />
                  </svg>
                </button>
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 flex-shrink-0 p-0"
                  title="Clear search (Escape)"
                >
                  <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06z" />
                  </svg>
                </button>
              </>
            )}
          </div>
        )}

        {/* Right side: mode-specific controls */}
        <div className="flex items-center gap-2 ml-auto flex-shrink-0">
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
          ) : viewMode === 'files' ? (
            /* Files sub-toggle: Turns / Files */
            <div className="flex rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
              <button
                onClick={() => setFilesView('turns')}
                className={`text-[10px] px-1.5 py-0.5 ${
                  filesView === 'turns'
                    ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                    : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                } transition-colors`}
                title={t('changedFiles.toggle.turnsTitle')}
              >
                {t('changedFiles.toggle.turns')}
              </button>
              <button
                onClick={() => setFilesView('history')}
                className={`text-[10px] px-1.5 py-0.5 border-l border-gray-300 dark:border-gray-600 ${
                  filesView === 'history'
                    ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                    : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                } transition-colors`}
                title={t('changedFiles.toggle.filesTitle')}
              >
                {t('changedFiles.toggle.files')}
              </button>
            </div>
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

      {/* Content area + Feature List */}
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Outline content */}
        <div ref={listRef} className="flex-1 overflow-y-auto min-h-0">
          {viewMode === 'raw' ? (
            // Raw JSONL view
            <RawJsonlView
              ref={rawViewRef}
              data={rawData ?? null}
              isLoading={isRawLoading ?? false}
              onFetch={(opts) => onFetchRaw?.(opts)}
              onLoadMore={onLoadMoreRaw}
            />
          ) : viewMode === 'files' ? (
            // Changed files view
            <ChangedFilesList
              data={changedFilesData ?? null}
              isLoading={isChangedFilesLoading ?? false}
              filesView={filesView}
              onFileClick={onFileClick}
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
            // Linear view – show all entries, highlight search matches
            <>
              {isLoading ? (
                <div className="p-4 text-center text-sm text-gray-400">Loading...</div>
              ) : branchFilteredEntries.length === 0 ? (
                <div className="p-4 text-center text-sm text-gray-400">No entries</div>
              ) : (
                branchFilteredEntries.map((entry, entryIndex) => {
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
                  const isMatch = matchedEntryIdSet.has(entry.id);
                  const isCurrentMatch =
                    isMatch &&
                    matchedEntries.length > 0 &&
                    matchedEntries[currentMatchIndex]?.id === entry.id;
                  return (
                    <button
                      key={`${entry.id}-${entry.globalIndex}`}
                      data-entry-id={entry.id}
                      onClick={() => onNavigate(entry.id, entry.messageIndex)}
                      className={`w-full text-left px-2 py-1 border-b transition-colors ${
                        isCurrentMatch
                          ? 'bg-yellow-50 dark:bg-yellow-500/15 border-yellow-200 dark:border-yellow-500/30'
                          : isMatch
                            ? 'bg-yellow-50/50 dark:bg-yellow-500/5 border-yellow-100 dark:border-yellow-500/10'
                            : isActive
                              ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-100 dark:border-blue-500/30'
                              : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-100 dark:border-gray-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-gray-400 dark:text-gray-500 font-mono tabular-nums flex-shrink-0 w-2 text-left pr-5">
                          #{entryIndex}
                        </span>
                        <span
                          className={`text-xs font-medium flex-shrink-0 pl-2 ${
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
                            {isMatch ? (
                              <HighlightText text={entry.content} query={searchQuery} />
                            ) : (
                              entry.content
                            )}
                          </span>
                        )}
                        <span className="text-[10px] text-gray-400 ml-auto flex-shrink-0">
                          {formatOutlineTimestamp(entry.timestamp, t('common:time.yesterday'))}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Harness Detail — resizable bottom section */}
        {flSummaries.length > 0 && (
          <>
            {/* Drag handle / splitbar */}
            <div
              onPointerDown={onSplitPointerDown}
              onPointerMove={onSplitPointerMove}
              onPointerUp={onSplitPointerUp}
              className="flex-shrink-0 h-1.5 cursor-row-resize group border-t border-gray-200 dark:border-gray-700 hover:bg-primary/30 active:bg-primary/50 transition-colors touch-none"
            >
              <div className="mx-auto mt-0.5 w-8 h-0.5 rounded-full bg-gray-300 dark:bg-gray-600 group-hover:bg-primary/60" />
            </div>
            <div
              className="flex-shrink-0 flex flex-col"
              style={!flCollapsed ? { height: harnessHeight } : undefined}
            >
              {/* Header: collapse toggle + name + FL selector + stats */}
              <div className="flex items-center gap-1.5 w-full px-3 py-1.5">
                <button
                  onClick={() => setFlCollapsed((v) => !v)}
                  className="flex items-center gap-1.5 min-w-0 flex-shrink text-xs text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 transition-colors"
                >
                  <span
                    className={`transition-transform text-[10px] ${flCollapsed ? '-rotate-90' : ''}`}
                  >
                    ▼
                  </span>
                  <span className="font-medium truncate">
                    {selectedFL?.name ||
                      flSummaries.find((fl) => fl.id === selectedFlId)?.name ||
                      t('harness.features', 'Features')}
                  </span>
                </button>

                {/* FL selector dropdown (only when > 1 feature list) */}
                {flSummaries.length > 1 && (
                  <FlSelector
                    summaries={flSummaries}
                    selected={selectedFlId}
                    onChange={setSelectedFlId}
                  />
                )}

                {/* Stats */}
                {featureStats && (
                  <span className="text-[10px] text-gray-400 ml-auto shrink-0">
                    {featureStats.completed}/{featureStats.total}
                  </span>
                )}
              </div>

              {/* Tab bar (visible only when expanded) */}
              {!flCollapsed && (
                <div className="flex items-center gap-0.5 px-3 pb-1.5">
                  {(
                    [
                      {
                        key: 'features' as HarnessTab,
                        label: t('harness.features', 'Features'),
                      },
                      {
                        key: 'dependencies' as HarnessTab,
                        label: t('harness.dependencies', 'Dependencies'),
                      },
                      {
                        key: 'matrix' as HarnessTab,
                        label: t('harness.matrix', 'Matrix'),
                      },
                      { key: 'reports' as HarnessTab, label: t('harness.reports', 'Reports') },
                      {
                        key: 'timeline' as HarnessTab,
                        label: t('harness.timeline', 'Timeline'),
                      },
                      { key: 'sessions' as HarnessTab, label: t('harness.sessions', 'Sessions') },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      onClick={() => setHarnessTab(tab.key)}
                      className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                        harnessTab === tab.key
                          ? 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200'
                          : 'text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Tab content */}
              {!flCollapsed && (
                <div className="flex-1 min-h-0 overflow-y-auto">
                  {harnessLoading && !harnessHasData ? (
                    <div className="flex items-center justify-center py-6">
                      <span className="text-xs text-gray-400">Loading...</span>
                    </div>
                  ) : !harnessHasData ? (
                    <div className="text-center text-xs text-gray-400 dark:text-gray-500 py-6">
                      {t('harness.noData', 'No harness data')}
                    </div>
                  ) : (
                    <>
                      {harnessTab === 'features' && (
                        <FeaturesTab
                          items={selectedFL?.items ?? []}
                          stats={featureStats}
                          featureList={selectedFL ?? null}
                          t={t}
                        />
                      )}
                      {harnessTab === 'reports' && (
                        <ReportsTab
                          reports={reports}
                          cycleSummary={cycleSummary}
                          sessions={harnessSessions}
                        />
                      )}
                      {harnessTab === 'timeline' && <TimelineTab events={events} />}
                      {harnessTab === 'dependencies' && (
                        <div className="h-full min-h-[300px]">
                          <DependencyGraph
                            items={selectedFL?.items ?? []}
                            dependencies={dependencies}
                            emptyMessage={t('harness.dependenciesEmpty', 'No dependencies defined')}
                            emptyHint={t(
                              'harness.dependenciesEmptyHint',
                              'Dependencies are created by the Planner during PGE orchestration'
                            )}
                          />
                        </div>
                      )}
                      {harnessTab === 'matrix' && (
                        <div className="h-full min-h-[300px]">
                          <DependencyMatrix
                            items={selectedFL?.items ?? []}
                            dependencies={dependencies}
                            emptyMessage={t('harness.dependenciesEmpty', 'No dependencies defined')}
                            emptyHint={t(
                              'harness.dependenciesEmptyHint',
                              'Dependencies are created by the Planner during PGE orchestration'
                            )}
                          />
                        </div>
                      )}
                      {harnessTab === 'sessions' && (
                        <SessionsTab
                          sessions={harnessSessions}
                          onNavigateToSession={onNavigateToSession}
                        />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </>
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

export const SessionOutlinePanel = React.memo(SessionOutlinePanelInner);
