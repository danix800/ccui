import {
  Brain,
  BrushCleaning,
  ChevronLeft,
  ChevronRight,
  Leaf,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import EfficiencyMonitor from '@/components/EfficiencyMonitor';
import Markdown from '@/features/chat/components/Markdown';
import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useKnowledge } from '@/hooks/useKnowledge';
import { createLogger } from '@/utils/logger';
import { bringToFront } from '@/utils/windowZIndex';

import type {
  KnowledgeCategory,
  KnowledgeEntry,
  KnowledgeMetrics,
  KnowledgeSortBy,
} from '@/hooks/useKnowledge';
import type { CSSProperties } from 'react';

const log = createLogger('FloatingMemory');

// ── Constants ──────────────────────────────────────────────────────────────

const CATEGORIES: KnowledgeCategory[] = ['pattern', 'decision', 'gotcha', 'preference', 'fact'];

const CATEGORY_COLORS: Record<KnowledgeCategory, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

const SOURCE_COLORS: Record<string, string> = {
  seed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  human: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300',
  extraction: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  session: 'bg-amber-800/10 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
};

function confidenceColor(c: number): string {
  if (c >= 0.7) return 'text-green-600 dark:text-green-400';
  if (c >= 0.4) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// ── Sub-components ─────────────────────────────────────────────────────────

interface MetricsBarProps {
  metrics: KnowledgeMetrics;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

const MetricsBar: React.FC<MetricsBarProps> = ({ metrics, t }) => {
  const { inventory, activity, lifecycle } = metrics;
  const activeCount = inventory.byStatus?.active ?? 0;
  const deprecatedCount = inventory.byStatus?.deprecated ?? 0;
  const contestedCount = inventory.byStatus?.contested ?? 0;

  return (
    <div className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 px-3 py-2 flex-shrink-0">
      <div className="flex flex-wrap gap-2">
        <StatCard
          value={inventory.total}
          label={t('memory.metrics.total')}
          color="from-blue-50 to-blue-100 dark:from-blue-950 dark:to-blue-900/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300"
        />
        <StatCard
          value={activeCount}
          label={t('memory.metrics.active')}
          color="from-green-50 to-green-100 dark:from-green-950 dark:to-green-900/60 border-green-200 dark:border-green-800 text-green-700 dark:text-green-300"
        />
        <StatCard
          value={contestedCount}
          label={t('memory.metrics.contested')}
          color="from-red-50 to-red-100 dark:from-red-950 dark:to-red-900/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
        />
        <StatCard
          value={deprecatedCount}
          label={t('memory.metrics.deprecated')}
          color="from-gray-50 to-gray-100 dark:from-gray-950 dark:to-gray-900/60 border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-400"
        />
        <StatCard
          value={lifecycle.avgConfidence.toFixed(2)}
          label={t('memory.metrics.avgConfidence')}
          color="from-amber-50 to-amber-100 dark:from-amber-950 dark:to-amber-900/60 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300"
        />
        <StatCard
          value={activity.recentCreated}
          label={t('memory.metrics.recentCreated')}
          color="from-purple-50 to-purple-100 dark:from-purple-950 dark:to-purple-900/60 border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300"
        />
      </div>
    </div>
  );
};

const StatCard: React.FC<{ value: string | number; label: string; color?: string }> = ({
  value,
  label,
  color = 'from-gray-50 to-white dark:from-gray-800 dark:to-gray-900 border-gray-200 dark:border-gray-700',
}) => (
  <div
    className={`bg-gradient-to-br ${color} rounded-lg border px-2 py-1.5 text-center flex-1 min-w-[80px]`}
  >
    <div className="text-lg font-semibold">{value}</div>
    <div className="text-[10px] opacity-70 truncate">{label}</div>
  </div>
);

interface EntryCardProps {
  index: number;
  entry: KnowledgeEntry;
  expanded: boolean;
  onToggle: () => void;
  onDeprecate: () => void;
  onDelete: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

const EntryCard: React.FC<EntryCardProps> = ({
  index,
  entry,
  expanded,
  onToggle,
  onDeprecate,
  onDelete,
  t,
}) => {
  const isContested = entry.status === 'contested';
  const isDeprecated = entry.status === 'deprecated';

  return (
    <div
      className={`
        border rounded-md mb-1.5 transition-colors flex
        ${isContested ? 'border-amber-400 dark:border-amber-600' : 'border-gray-200 dark:border-gray-700'}
        ${isDeprecated ? 'opacity-60' : ''}
      `}
    >
      {/* Row number */}
      <div className="flex-shrink-0 w-8 flex items-start justify-center pt-2.5 text-[10px] font-mono text-gray-400 dark:text-gray-500 border-r border-gray-100 dark:border-gray-800">
        {index}
      </div>

      {/* Card body */}
      <div className="flex-1 min-w-0">
        {/* Card header — clickable */}
        <button onClick={onToggle} className="w-full text-left px-2.5 py-2 flex items-start gap-2">
          {/* Content preview */}
          <span className="flex-1 text-sm text-gray-800 dark:text-gray-200 line-clamp-2 min-w-0">
            {entry.title || entry.content}
          </span>

          {/* Category badge */}
          <span
            className={`inline-block px-1.5 rounded text-[10px] font-medium flex-shrink-0 ${CATEGORY_COLORS[entry.category]}`}
          >
            {entry.category}
          </span>

          {/* Confidence */}
          <span className={`text-xs font-mono flex-shrink-0 ${confidenceColor(entry.confidence)}`}>
            {entry.confidence.toFixed(2)}
          </span>
        </button>

        {/* Meta row */}
        <div className="px-2.5 pb-1.5 flex items-center text-[10px] text-gray-500 dark:text-gray-400">
          {/* Left: tags + status */}
          <div className="flex items-center gap-1 flex-wrap min-w-0">
            {entry.tags.length > 0 && (
              <span>
                {entry.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-block bg-gray-100 dark:bg-gray-800 rounded px-1 py-0.5 mr-0.5"
                  >
                    {tag}
                  </span>
                ))}
              </span>
            )}
            {isContested && (
              <span className="text-amber-600 dark:text-amber-400 font-medium">contested</span>
            )}
            {isDeprecated && (
              <span className="text-gray-400 dark:text-gray-500 font-medium">deprecated</span>
            )}
          </div>

          {/* Right: source badge + stats */}
          <div className="flex items-center gap-2 ml-auto flex-shrink-0">
            {entry.sourceType && (
              <span
                className={`px-1 py-0.5 rounded ${SOURCE_COLORS[entry.sourceType] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}
              >
                {entry.sourceType}
              </span>
            )}
            <span
              className="text-blue-600 dark:text-blue-400"
              title={
                entry.lastUsedAt
                  ? t('memory.entries.lastUsed', { date: formatDate(entry.lastUsedAt) })
                  : undefined
              }
            >
              {t('memory.entries.used', { count: entry.useCount })}
            </span>
            <span
              className="text-green-600 dark:text-green-400"
              title={
                entry.lastInjectedAt
                  ? t('memory.entries.lastInjected', { date: formatDate(entry.lastInjectedAt) })
                  : undefined
              }
            >
              {t('memory.entries.injected', { count: entry.injectionCount })}
            </span>
            <span className="text-orange-500 dark:text-orange-400">
              {t('memory.entries.dropped', { count: entry.dropCount })}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <span className="inline-flex items-center text-green-600 dark:text-green-400">
                <ThumbsUp className="w-2.5 h-2.5 mr-px" />
                {entry.feedbackPositive}
              </span>
              <span className="inline-flex items-center pl-1.5 text-red-500 dark:text-red-400">
                <ThumbsDown className="w-2.5 h-2.5 mr-px" />
                {entry.feedbackNegative}
              </span>
            </span>
            <span>{formatDate(entry.updatedAt)}</span>
          </div>
        </div>

        {/* Expanded details */}
        {expanded && (
          <div className="px-2.5 pb-2 border-t border-gray-100 dark:border-gray-800 pt-2 space-y-1">
            <div className="text-sm text-gray-700 dark:text-gray-300 prose prose-sm dark:prose-invert max-w-none">
              <Markdown>{entry.content}</Markdown>
            </div>
            {entry.evidence.length > 0 && (
              <div className="text-xs text-gray-500 dark:text-gray-400">
                <span className="font-medium">Evidence:</span>
                <ul className="list-disc list-inside">
                  {entry.evidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="text-[10px] text-gray-400 dark:text-gray-500 space-x-3">
              <span>ID: {entry.id.slice(0, 8)}</span>
              <span>Source: {entry.sourceType}</span>
              <span>Scope: {entry.scope}</span>
              <span>Created: {entry.createdAt}</span>
            </div>
            {/* Actions */}
            <div className="flex items-center gap-2 pt-1">
              {entry.status === 'active' && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeprecate();
                  }}
                  className="text-xs px-2 py-0.5 rounded border border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 transition-colors"
                >
                  {t('memory.entries.deprecate')}
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(t('memory.entries.confirmDelete'))) {
                    onDelete();
                  }
                }}
                className="text-xs px-2 py-0.5 rounded border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
              >
                <Trash2 size={10} className="inline mr-0.5" />
                {t('memory.entries.delete')}
              </button>
            </div>
          </div>
        )}
      </div>
      {/* end card body */}
    </div>
  );
};

interface AddFormProps {
  onSave: (
    title: string,
    content: string,
    category: KnowledgeCategory,
    tags: string[]
  ) => Promise<boolean>;
  onCancel: () => void;
  t: (key: string) => string;
}

const AddForm: React.FC<AddFormProps> = ({ onSave, onCancel, t }) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<KnowledgeCategory>('pattern');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (): Promise<void> => {
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const ok = await onSave(title.trim(), content.trim(), category, tags);
    setSaving(false);
    if (ok) {
      setTitle('');
      setContent('');
      setCategory('pattern');
      setTagsInput('');
      onCancel();
    }
  };

  return (
    <div className="border-b border-gray-200 dark:border-gray-700 bg-blue-50/50 dark:bg-blue-900/10 px-3 py-2 space-y-2">
      <div className="text-xs font-medium text-gray-600 dark:text-gray-300">
        {t('memory.add.title')}
      </div>
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('memory.add.titlePlaceholder')}
        className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-1 focus:ring-blue-400"
      />
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={t('memory.add.contentPlaceholder')}
        className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 resize-none focus:outline-none focus:ring-1 focus:ring-blue-400"
        rows={3}
      />
      <div className="flex items-center gap-2">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}
          className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder={t('memory.add.tagsPlaceholder')}
          className="flex-1 text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
        />
        <button
          onClick={onCancel}
          className="text-xs px-2 py-1 rounded text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
        >
          {t('memory.add.cancel')}
        </button>
        <button
          onClick={handleSave}
          disabled={saving || !title.trim() || !content.trim()}
          className="text-xs px-2 py-1 rounded bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : t('memory.add.save')}
        </button>
      </div>
    </div>
  );
};

// ── Main Component ─────────────────────────────────────────────────────────

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface FloatingMemoryProps {
  projectName?: string;
  onClose?: () => void;
  visible?: boolean;
}

function ReseedModal({
  onConfirm,
  onCancel,
  seedCount,
}: {
  onConfirm: () => void;
  onCancel: () => void;
  seedCount: number;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999]">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-5 max-w-md w-full mx-4">
        <h3 className="text-base font-semibold text-blue-600 dark:text-blue-400 mb-3">
          重置种子知识
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          将清除所有来源为 seed 的条目（{seedCount}{' '}
          条），并从种子文件重新加载。用户添加的条目不受影响。
        </p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 text-sm rounded-md font-medium bg-blue-600 text-white hover:bg-blue-700"
          >
            确认
          </button>
        </div>
      </div>
    </div>
  );
}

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

const FloatingMemory: React.FC<FloatingMemoryProps> = ({ onClose, visible = true }) => {
  const { t } = useTranslation('chat');
  const [isMinimized, setIsMinimized] = useState(
    () => localStorage.getItem('floatingMemoryMinimized') === 'true'
  );
  const [isMaximized, setIsMaximized] = useState(
    () => localStorage.getItem('floatingMemoryMaximized') === 'true'
  );
  const [beforeMaximize, setBeforeMaximize] = useState<{
    position: Position;
    size: Size;
  } | null>(null);
  const [zIndex, setZIndex] = useState(() => bringToFront());
  const [showAddForm, setShowAddForm] = useState(false);
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const searchTimer = useRef<NodeJS.Timeout | null>(null);

  type MemoryTab = 'knowledge' | 'efficiency';

  const [activeTab, setActiveTab] = useState<MemoryTab>(() => {
    try {
      const saved = localStorage.getItem('floatingMemoryTab') as MemoryTab | null;
      if (saved && ['knowledge', 'efficiency'].includes(saved)) return saved;
    } catch {
      /* ignore */
    }
    return 'knowledge';
  });

  const setTab = useCallback((tab: MemoryTab) => {
    setActiveTab(tab);
    try {
      localStorage.setItem('floatingMemoryTab', tab);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('floatingMemoryMinimized', String(isMinimized));
  }, [isMinimized]);
  useEffect(() => {
    localStorage.setItem('floatingMemoryMaximized', String(isMaximized));
  }, [isMaximized]);

  const windowRef = useRef<HTMLDivElement>(null);

  const {
    entries,
    metrics,
    totalCount,
    isLoadingEntries,
    page,
    pageSize,
    setPage,
    filters,
    setFilters,
    addEntry,
    deleteEntry,
    deprecateEntry,
    clearAll,
    reseed,
  } = useKnowledge();

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [showReseedModal, setShowReseedModal] = useState(false);

  const handleReseed = useCallback(async () => {
    setShowReseedModal(false);
    const result = await reseed();
    if (result) {
      log.info('Knowledge reseed complete', result);
    }
  }, [reseed]);

  const handleClearAll = useCallback(async () => {
    setShowClearAllModal(false);
    const result = await clearAll();
    if (result) {
      log.info('Knowledge factory reset complete', result);
    }
  }, [clearAll]);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 520) / 2),
    y: Math.max(50, (window.innerHeight - 550) / 2),
  };
  const defaultSize: Size = { width: 520, height: 550 };

  const { isDragging, position, setPosition, handlePointerDown, adjustPositionForViewport } =
    useDraggable(defaultPosition, isMaximized, 'floatingMemoryPosition');

  const { isResizing, size, setSize, handleResizePointerDown, handleResizeMove } = useResizable(
    defaultSize,
    isMaximized,
    'floatingMemorySize'
  );

  useEffect(() => {
    if (!visible || isMaximized) return;
    const handleResize = (): void => {
      adjustPositionForViewport(size);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [visible, isMaximized, size, adjustPositionForViewport]);

  useEffect(() => {
    if (!isResizing) return;
    const handlePointerMove = (e: PointerEvent): void => {
      handleResizeMove(e, setPosition);
    };
    document.addEventListener('pointermove', handlePointerMove);
    return () => document.removeEventListener('pointermove', handlePointerMove);
  }, [isResizing, handleResizeMove, setPosition]);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((v) => !v);
  }, []);

  const toggleMaximize = useCallback(() => {
    if (isMaximized) {
      setIsMaximized(false);
      if (beforeMaximize) {
        setPosition(beforeMaximize.position);
        setSize(beforeMaximize.size);
      }
    } else {
      setBeforeMaximize({ position, size });
      setIsMaximized(true);
    }
  }, [isMaximized, position, size, beforeMaximize, setPosition, setSize]);

  const handleTitleDoubleClick = useCallback(() => {
    toggleMaximize();
  }, [toggleMaximize]);

  // Debounced search
  const handleSearchChange = useCallback(
    (value: string) => {
      setSearchInput(value);
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        setFilters({ ...filters, q: value });
      }, 300);
    },
    [filters, setFilters]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  if (!visible) return null;

  const windowStyle: CSSProperties = isMaximized
    ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', zIndex }
    : {
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
        zIndex,
      };

  return (
    <div
      ref={windowRef}
      style={windowStyle}
      onMouseDown={handleFocus}
      className={`
        bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-lg shadow-2xl
        flex flex-col overflow-hidden
        ${isDragging ? 'opacity-90' : ''}
        ${isMaximized ? 'rounded-none border-0' : ''}
      `}
    >
      {/* Title Bar */}
      <div
        className={`
          bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-3 py-2
          flex items-center justify-between select-none flex-shrink-0
          ${!isMaximized ? 'cursor-grab' : ''}
          ${isDragging ? 'cursor-grabbing' : ''}
        `}
        onPointerDown={(e) => handlePointerDown(e, windowRef)}
        style={{ touchAction: 'none' }}
        onDoubleClick={handleTitleDoubleClick}
      >
        <div className="flex items-center space-x-3">
          {/* macOS window buttons */}
          <div className="flex items-center space-x-1.5 window-controls">
            <button
              onClick={onClose}
              className="w-3 h-3 bg-red-500 hover:bg-red-600 rounded-full transition-colors flex items-center justify-center group"
              title={t('memory.window.close')}
            >
              <X size={8} className="text-red-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMinimize}
              className="w-3 h-3 bg-yellow-500 hover:bg-yellow-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMinimized ? t('memory.window.expand') : t('memory.window.minimize')}
            >
              <Minimize2 size={8} className="text-yellow-900 opacity-0 group-hover:opacity-100" />
            </button>
            <button
              onClick={toggleMaximize}
              className="w-3 h-3 bg-green-500 hover:bg-green-600 rounded-full transition-colors flex items-center justify-center group"
              title={isMaximized ? t('memory.window.restore') : t('memory.window.maximize')}
            >
              <Maximize2 size={8} className="text-green-900 opacity-0 group-hover:opacity-100" />
            </button>
          </div>

          {/* Title */}
          <div className="flex items-center space-x-2">
            <Brain size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('memory.title')}
            </span>
          </div>
        </div>

        {/* Tab buttons — right-aligned, adjacent to controls */}
        {!isMinimized && (
          <div className="flex ml-auto window-controls">
            {(['knowledge', 'efficiency'] as const).map((tabId) => (
              <button
                key={tabId}
                onClick={(e) => {
                  e.stopPropagation();
                  setTab(tabId);
                }}
                className={`px-2.5 py-1 text-[11px] border-b-2 transition-colors ${
                  activeTab === tabId
                    ? 'text-gray-700 dark:text-gray-200 border-blue-500'
                    : 'text-gray-400 dark:text-gray-500 border-transparent hover:text-gray-600 dark:hover:text-gray-300'
                }`}
              >
                {t(`memory.tabs.${tabId}`)}
              </button>
            ))}
          </div>
        )}

        {/* Right controls */}
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={toggleMinimize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMinimized ? t('memory.window.expand') : t('memory.window.minimize')}
          >
            <Minimize2 size={14} />
          </button>
          <button
            onClick={toggleMaximize}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={isMaximized ? t('memory.window.restore') : t('memory.window.maximize')}
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-red-600 rounded text-gray-500 dark:text-gray-400 hover:text-white transition-colors"
            title={t('memory.window.close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      {!isMinimized && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'efficiency' ? (
            <EfficiencyMonitor enabled={activeTab === 'efficiency'} />
          ) : (
            <>
              {/* Toolbar: filters + search + add */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 flex-shrink-0">
                {/* Category filter */}
                <select
                  value={filters.category}
                  onChange={(e) =>
                    setFilters({ ...filters, category: e.target.value as KnowledgeCategory | '' })
                  }
                  className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 min-w-[7rem] bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                >
                  <option value="">{t('memory.entries.allCategories')}</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                {/* Status filter */}
                <select
                  value={filters.status}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      status: e.target.value as '' | 'active' | 'deprecated' | 'contested',
                    })
                  }
                  className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 min-w-[7rem] bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                >
                  <option value="">{t('memory.entries.allStatuses')}</option>
                  <option value="active">active</option>
                  <option value="contested">contested</option>
                  <option value="deprecated">deprecated</option>
                </select>

                {/* Source filter */}
                <select
                  value={filters.sourceType}
                  onChange={(e) => setFilters({ ...filters, sourceType: e.target.value })}
                  className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 min-w-[7rem] bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                >
                  <option value="">{t('memory.entries.allSources')}</option>
                  <option value="seed">seed</option>
                  <option value="session">session</option>
                  <option value="human">human</option>
                  <option value="extraction">extraction</option>
                </select>

                {/* Scope filter */}
                <select
                  value={filters.scope}
                  onChange={(e) => setFilters({ ...filters, scope: e.target.value })}
                  className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 min-w-[5rem] max-w-[8rem] truncate bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                >
                  <option value="">{t('memory.entries.allScopes')}</option>
                  {metrics?.inventory?.byScope &&
                    Object.keys(metrics.inventory.byScope).map((s) => (
                      <option key={s} value={s}>
                        {s === 'global' ? 'global' : s.replace('project:', '')}
                      </option>
                    ))}
                </select>

                {/* Sort */}
                <select
                  value={filters.sortBy}
                  onChange={(e) =>
                    setFilters({ ...filters, sortBy: e.target.value as KnowledgeSortBy })
                  }
                  className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 min-w-[5rem] max-w-[8rem] truncate bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                >
                  <option value="updated_at">{t('memory.entries.sortUpdated')}</option>
                  <option value="confidence">{t('memory.entries.sortConfidence')}</option>
                  <option value="use_count">{t('memory.entries.sortUseCount')}</option>
                  <option value="injection_count">{t('memory.entries.sortInjection')}</option>
                  <option value="drop_count">{t('memory.entries.sortDrop')}</option>
                </select>

                {/* Search */}
                <div className="flex-1 relative">
                  <Search
                    size={12}
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 text-gray-400"
                  />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder={t('memory.entries.search')}
                    className="w-full text-xs border border-gray-300 dark:border-gray-600 rounded pl-5 pr-5 py-1 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-400"
                  />
                  {searchInput && (
                    <button
                      onClick={() => handleSearchChange('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <XCircle size={12} />
                    </button>
                  )}
                </div>

                {/* Add button */}
                <button
                  onClick={() => setShowAddForm(!showAddForm)}
                  className={`p-1 rounded transition-colors ${
                    showAddForm
                      ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400'
                      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                  title={t('memory.add.button')}
                >
                  <Plus size={14} />
                </button>
                <button
                  onClick={() => setShowReseedModal(true)}
                  className="p-1 rounded transition-colors text-green-500 hover:bg-green-100 dark:hover:bg-green-900/40 hover:text-green-600"
                  title="重置种子知识"
                >
                  <Leaf size={14} />
                </button>
                <button
                  onClick={() => setShowClearAllModal(true)}
                  className="p-1 rounded transition-colors text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 hover:text-red-600"
                  title={t('memory.clearAll.button')}
                >
                  <BrushCleaning size={14} />
                </button>
              </div>

              {/* Add form (inline) */}
              {showAddForm && (
                <AddForm onSave={addEntry} onCancel={() => setShowAddForm(false)} t={t} />
              )}

              {/* Metrics overview (collapsible) */}
              {metrics && <MetricsBar metrics={metrics} t={t} />}

              {/* Entry list */}
              <div className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5">
                {isLoadingEntries && entries.length === 0 ? (
                  <div className="flex items-center justify-center h-full">
                    <Loader2 size={24} className="animate-spin text-gray-400" />
                  </div>
                ) : entries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500">
                    <Brain size={36} className="mb-2 opacity-50" />
                    <span className="text-sm">{t('memory.entries.empty')}</span>
                  </div>
                ) : (
                  entries.map((entry, idx) => (
                    <EntryCard
                      key={entry.id}
                      index={(page - 1) * pageSize + idx + 1}
                      entry={entry}
                      expanded={expandedEntryId === entry.id}
                      onToggle={() =>
                        setExpandedEntryId(expandedEntryId === entry.id ? null : entry.id)
                      }
                      onDeprecate={() => deprecateEntry(entry.id)}
                      onDelete={() => deleteEntry(entry.id)}
                      t={t}
                    />
                  ))
                )}
              </div>

              {/* Footer: category badges + source distribution + pagination */}
              <div className="flex items-center gap-1.5 px-2 py-1.5 pr-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 flex-shrink-0 flex-wrap">
                {/* Category badges */}
                {metrics &&
                  Object.entries(metrics.inventory.byCategory ?? {}).map(([cat, count]) => (
                    <span
                      key={cat}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium ${CATEGORY_COLORS[cat as KnowledgeCategory] ?? 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'}`}
                    >
                      {cat} <strong>{count as number}</strong>
                    </span>
                  ))}

                {/* Confidence histogram (sparkline) */}
                {metrics &&
                  (() => {
                    const histValues = Object.values(metrics.inventory.confidenceHistogram ?? {});
                    const maxH = histValues.length > 0 ? Math.max(...histValues, 1) : 1;
                    return (
                      <div
                        className="inline-flex items-end gap-px h-3 ml-0.5"
                        title={t('memory.metrics.confidence')}
                      >
                        {Object.entries(metrics.inventory.confidenceHistogram ?? {}).map(
                          ([bucket, val]) => (
                            <div
                              key={bucket}
                              className="w-2 bg-blue-400 dark:bg-blue-500 rounded-sm"
                              style={{ height: `${Math.max((val / maxH) * 100, 10)}%` }}
                              title={`${bucket}: ${val}`}
                            />
                          )
                        )}
                      </div>
                    );
                  })()}

                {/* Spacer */}
                <div className="flex-1" />

                {/* Source distribution (right-aligned) */}
                {metrics &&
                  Object.entries(metrics.inventory.bySourceType ?? {}).map(([type, count]) => (
                    <span
                      key={type}
                      className={`inline-flex items-center gap-0.5 text-[10px] rounded px-1.5 py-0.5 ${SOURCE_COLORS[type] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}
                    >
                      {type} <strong>{count as number}</strong>
                    </span>
                  ))}

                {/* Pagination */}
                {totalCount > 0 && (
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      onClick={() => setPage(Math.max(1, page - 1))}
                      disabled={page <= 1}
                      className="p-0.5 rounded text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {t('memory.pagination.page', { current: page, total: totalPages })}
                    </span>
                    <button
                      onClick={() => setPage(Math.min(totalPages, page + 1))}
                      disabled={page >= totalPages}
                      className="p-0.5 rounded text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Minimized placeholder */}
      {isMinimized && (
        <div className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
          {t('memory.minimized')}
        </div>
      )}

      {/* Resize handles */}
      {!isMaximized && !isMinimized && (
        <>
          <div
            className="absolute top-8 right-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-3 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            style={{ top: '32px' }}
            onPointerDown={(e) => handleResizePointerDown(e, 'top', position)}
          />
          <div
            className="absolute top-8 left-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-left', position)}
          />
          <div
            className="absolute top-8 right-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'top-right', position)}
          />
          <div
            className="absolute bottom-0 left-0 w-4 h-4 cursor-nesw-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-left', position)}
          />
        </>
      )}
      {showReseedModal && (
        <ReseedModal
          onConfirm={handleReseed}
          onCancel={() => setShowReseedModal(false)}
          seedCount={metrics?.inventory?.bySourceType?.['seed'] ?? 0}
        />
      )}
      {showClearAllModal && (
        <ClearAllModal
          onConfirm={handleClearAll}
          onCancel={() => setShowClearAllModal(false)}
          t={t}
        />
      )}
    </div>
  );
};

export default FloatingMemory;
