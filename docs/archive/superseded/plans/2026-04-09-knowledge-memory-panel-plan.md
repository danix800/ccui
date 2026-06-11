---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-knowledge-memory-panel-plan.md
---

# Knowledge Memory Panel Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the MEMORY.md floating panel with a CKS knowledge browser providing observability metrics, entry browsing/search, and manual entry creation.

**Architecture:** Rewrite `FloatingMemory.tsx` to consume a new `useKnowledge` hook (replacing `useMemory`) that calls the existing `/api/internal/knowledge` and `/api/internal/knowledge/metrics` REST endpoints. The panel uses a top-down split layout: collapsible metrics overview on top, filterable/paginated entry list below, with an inline add-entry form. All subcomponents are local to `FloatingMemory.tsx`.

**Tech Stack:** React 18, Tailwind CSS, i18next, lucide-react icons, `authenticatedFetch` for API calls.

---

## Task 1: Create `useKnowledge` Hook

**Files:**

- Create: `src/hooks/useKnowledge.ts`

### Step 1: Write the hook

Create `src/hooks/useKnowledge.ts` with all CRUD operations and metrics fetching:

```typescript
import { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useKnowledge');

export type KnowledgeCategory = 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact';
export type KnowledgeStatus = 'active' | 'deprecated' | 'contested';

export interface KnowledgeEntry {
  id: string;
  content: string;
  category: KnowledgeCategory;
  scope: string;
  project_id: string | null;
  branch: string | null;
  tags: string;
  confidence: number;
  status: KnowledgeStatus;
  source_type: string;
  source_id: string | null;
  use_count: number;
  evidence: string;
  supersedes: string;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface KnowledgeMetrics {
  inventory: {
    total: number;
    byStatus: Record<string, number>;
    byCategory: Record<string, number>;
    bySourceType: Record<string, number>;
    confidenceHistogram: Record<string, number>;
  };
  activity: {
    recentCreated: number;
    recentUpdated: number;
    recentUsed: number;
    staleCount: number;
    topEntries: { id: string; content: string; useCount: number; confidence: number }[];
  };
  lifecycle: {
    avgConfidence: number;
    contestedCount: number;
    autoExtractedCount: number;
    manualCount: number;
  };
}

export interface KnowledgeFilters {
  category: KnowledgeCategory | '';
  status: string;
  q: string;
}

const PAGE_SIZE = 20;

export interface UseKnowledgeReturn {
  // Data
  entries: KnowledgeEntry[];
  metrics: KnowledgeMetrics | null;
  // State
  isLoading: boolean;
  isMetricsLoading: boolean;
  filters: KnowledgeFilters;
  page: number;
  totalEstimate: number;
  // Actions
  setFilters: (filters: KnowledgeFilters) => void;
  setPage: (page: number) => void;
  refresh: () => Promise<void>;
  refreshMetrics: () => Promise<void>;
  addEntry: (content: string, category: KnowledgeCategory, tags: string[]) => Promise<boolean>;
  deprecateEntry: (id: string) => Promise<boolean>;
  deleteEntry: (id: string) => Promise<boolean>;
}

export function useKnowledge(): UseKnowledgeReturn {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [metrics, setMetrics] = useState<KnowledgeMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMetricsLoading, setIsMetricsLoading] = useState(false);
  const [filters, setFilters] = useState<KnowledgeFilters>({ category: '', status: '', q: '' });
  const [page, setPage] = useState(0);
  const [totalEstimate, setTotalEstimate] = useState(0);

  const fetchEntries = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String(page * PAGE_SIZE));
      if (filters.category) params.set('category', filters.category);
      if (filters.status === 'deprecated') params.set('includeDeprecated', 'true');
      if (filters.q) params.set('q', filters.q);

      const res = await authenticatedFetch(`/api/internal/knowledge?${params}`);
      const data = await res.json();
      if (data.success) {
        let filtered = data.entries as KnowledgeEntry[];
        // Client-side status filter for contested/deprecated
        if (filters.status && filters.status !== 'all') {
          filtered = filtered.filter((e) => e.status === filters.status);
        }
        setEntries(filtered);
        // Estimate total from first page
        if (page === 0) {
          setTotalEstimate(filtered.length < PAGE_SIZE ? filtered.length : filtered.length * 3);
        }
      }
    } catch (error) {
      log.error('Failed to fetch knowledge entries', { err: error });
    } finally {
      setIsLoading(false);
    }
  }, [filters, page]);

  const fetchMetrics = useCallback(async () => {
    setIsMetricsLoading(true);
    try {
      const res = await authenticatedFetch('/api/internal/knowledge/metrics?days=7');
      const data = await res.json();
      if (data.success) {
        setMetrics({
          inventory: data.inventory,
          activity: data.activity,
          lifecycle: data.lifecycle,
        });
        setTotalEstimate(data.inventory.total);
      }
    } catch (error) {
      log.error('Failed to fetch knowledge metrics', { err: error });
    } finally {
      setIsMetricsLoading(false);
    }
  }, []);

  const addEntry = useCallback(
    async (content: string, category: KnowledgeCategory, tags: string[]): Promise<boolean> => {
      try {
        const res = await authenticatedFetch('/api/internal/knowledge', {
          method: 'POST',
          body: JSON.stringify({
            content,
            category,
            tags,
            scope: 'global',
            confidence: 0.7,
            sourceType: 'human',
          }),
        });
        const data = await res.json();
        return data.success === true;
      } catch (error) {
        log.error('Failed to add knowledge entry', { err: error });
        return false;
      }
    },
    []
  );

  const deprecateEntry = useCallback(async (id: string): Promise<boolean> => {
    try {
      const res = await authenticatedFetch(`/api/internal/knowledge/${id}/link`, {
        method: 'POST',
        body: JSON.stringify({ action: 'deprecate' }),
      });
      const data = await res.json();
      return data.success === true;
    } catch (error) {
      log.error('Failed to deprecate knowledge entry', { err: error });
      return false;
    }
  }, []);

  const deleteEntry = useCallback(async (id: string): Promise<boolean> => {
    try {
      const res = await authenticatedFetch(`/api/internal/knowledge/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      return data.success === true;
    } catch (error) {
      log.error('Failed to delete knowledge entry', { err: error });
      return false;
    }
  }, []);

  // Auto-fetch on mount and filter/page change
  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  // Reset page when filters change
  useEffect(() => {
    setPage(0);
  }, [filters.category, filters.status, filters.q]);

  return {
    entries,
    metrics,
    isLoading,
    isMetricsLoading,
    filters,
    page,
    totalEstimate,
    setFilters,
    setPage,
    refresh: fetchEntries,
    refreshMetrics: fetchMetrics,
    addEntry,
    deprecateEntry,
    deleteEntry,
  };
}
```

### Step 2: Verify TypeScript compiles

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No errors related to `useKnowledge.ts`

### Step 3: Commit

```bash
git add src/hooks/useKnowledge.ts
git commit -m "feat: add useKnowledge hook for CKS knowledge browser"
```

---

## Task 2: Update i18n Translation Files

**Files:**

- Modify: `src/i18n/locales/en/chat.json:322-345` (replace `memory` section)
- Modify: `src/i18n/locales/zh-CN/chat.json:322-345` (replace `memory` section)

### Step 1: Update English translations

Replace the `"memory"` section (lines 322-345) in `src/i18n/locales/en/chat.json` with:

```json
"memory": {
  "title": "Knowledge",
  "refresh": "Refresh",
  "minimized": "Knowledge minimized - click to expand",
  "window": {
    "close": "Close",
    "minimize": "Minimize",
    "expand": "Expand",
    "maximize": "Maximize",
    "restore": "Restore"
  },
  "metrics": {
    "title": "Metrics Overview",
    "total": "Total",
    "active": "Active",
    "avgConfidence": "Avg Confidence",
    "recentCreated": "Recent (7d)",
    "sources": "Sources",
    "confidence": "Confidence Distribution",
    "collapse": "Collapse metrics",
    "expand": "Expand metrics"
  },
  "entries": {
    "title": "Knowledge Entries",
    "active": "active",
    "empty": "No knowledge entries yet",
    "expand": "Show details",
    "collapse": "Hide details",
    "deprecate": "Deprecate",
    "delete": "Delete",
    "confirmDelete": "Delete this entry?",
    "used": "used {count}x",
    "search": "Search knowledge...",
    "allCategories": "All Categories",
    "allStatuses": "All Statuses"
  },
  "add": {
    "button": "Add",
    "title": "Add Knowledge Entry",
    "content": "Content",
    "contentPlaceholder": "Describe the knowledge...",
    "category": "Category",
    "tags": "Tags",
    "tagsPlaceholder": "comma separated",
    "save": "Save",
    "cancel": "Cancel"
  },
  "pagination": {
    "prev": "Previous",
    "next": "Next",
    "page": "Page {current} / {total}"
  },
  "status": {
    "active": "active",
    "deprecated": "deprecated",
    "contested": "contested"
  },
  "category": {
    "pattern": "pattern",
    "decision": "decision",
    "gotcha": "gotcha",
    "preference": "preference",
    "fact": "fact"
  }
}
```

### Step 2: Update Chinese translations

Replace the `"memory"` section (lines 322-345) in `src/i18n/locales/zh-CN/chat.json` with:

```json
"memory": {
  "title": "知识库",
  "refresh": "刷新",
  "minimized": "知识库已最小化 - 点击展开",
  "window": {
    "close": "关闭",
    "minimize": "最小化",
    "expand": "展开",
    "maximize": "最大化",
    "restore": "还原"
  },
  "metrics": {
    "title": "指标概览",
    "total": "总数",
    "active": "活跃",
    "avgConfidence": "平均置信度",
    "recentCreated": "近7天新增",
    "sources": "来源分布",
    "confidence": "置信度分布",
    "collapse": "收起概览",
    "expand": "展开概览"
  },
  "entries": {
    "title": "知识条目",
    "active": "活跃",
    "empty": "暂无知识条目",
    "expand": "展开详情",
    "collapse": "收起",
    "deprecate": "废弃",
    "delete": "删除",
    "confirmDelete": "确认删除此条目？",
    "used": "使用 {count} 次",
    "search": "搜索知识...",
    "allCategories": "所有分类",
    "allStatuses": "所有状态"
  },
  "add": {
    "button": "添加",
    "title": "添加知识条目",
    "content": "内容",
    "contentPlaceholder": "描述知识内容...",
    "category": "分类",
    "tags": "标签",
    "tagsPlaceholder": "逗号分隔",
    "save": "保存",
    "cancel": "取消"
  },
  "pagination": {
    "prev": "上一页",
    "next": "下一页",
    "page": "第 {current} / {total} 页"
  },
  "status": {
    "active": "活跃",
    "deprecated": "已废弃",
    "contested": "争议"
  },
  "category": {
    "pattern": "模式",
    "decision": "决策",
    "gotcha": "陷阱",
    "preference": "偏好",
    "fact": "事实"
  }
}
```

### Step 3: Commit

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: update i18n keys for knowledge panel"
```

---

## Task 3: Rewrite `FloatingMemory.tsx`

**Files:**

- Modify: `src/components/FloatingMemory.tsx` (full rewrite)

This is the largest task. The component keeps its existing window chrome (title bar, draggable/resizable/minimize/maximize) but replaces the sidebar+markdown content with the knowledge browser layout.

### Step 1: Rewrite the component

Replace the **entire** content of `src/components/FloatingMemory.tsx`. The key structural changes:

1. **Remove** imports: `FileText`, `ChevronLeft`, `ChevronRight`, `ReactMarkdown`, `remarkGfm`, `useMemory`
2. **Add** imports: `Plus`, `ChevronDown`, `ChevronUp`, `Search`, `Trash2`, `Archive` from lucide-react; `useKnowledge` from `@/hooks/useKnowledge`
3. **Remove** sidebar state (`sidebarCollapsed`), file selection logic, sidebar JSX, markdown preview JSX
4. **Add** local state: `metricsExpanded`, `addFormOpen`, `expandedEntryId`, `addContent`, `addCategory`, `addTags`
5. **Replace** content area with: MetricsOverview (collapsible) + Toolbar (filters + search + add button) + EntryList (cards with expand) + Pagination + AddForm (inline)

The full component code:

```tsx
import {
  Archive,
  Brain,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useDraggable, useResizable } from '@/hooks/useDraggable';
import { useKnowledge } from '@/hooks/useKnowledge';
import { bringToFront } from '@/utils/windowZIndex';

import type { KnowledgeCategory, KnowledgeEntry } from '@/hooks/useKnowledge';
import type { CSSProperties } from 'react';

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

// ── Category badge colors ──
const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

// ── Confidence color ──
function confidenceColor(c: number): string {
  if (c >= 0.7) return 'text-green-600 dark:text-green-400';
  if (c >= 0.4) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

// ── Status border ──
function statusBorder(status: string): string {
  if (status === 'contested') return 'border-amber-400 dark:border-amber-500';
  if (status === 'deprecated') return 'border-gray-300 dark:border-gray-600 opacity-60';
  return 'border-gray-200 dark:border-gray-700';
}

const CATEGORIES: KnowledgeCategory[] = ['pattern', 'decision', 'gotcha', 'preference', 'fact'];

const FloatingMemory: React.FC<FloatingMemoryProps> = ({ onClose, visible = true }) => {
  const { t } = useTranslation('chat');

  // ── Window state (preserved from original) ──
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

  // ── Knowledge panel state ──
  const [metricsExpanded, setMetricsExpanded] = useState(true);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [addContent, setAddContent] = useState('');
  const [addCategory, setAddCategory] = useState<KnowledgeCategory>('pattern');
  const [addTags, setAddTags] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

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
    isLoading,
    isMetricsLoading,
    filters,
    page,
    totalEstimate,
    setFilters,
    setPage,
    refresh,
    refreshMetrics,
    addEntry,
    deprecateEntry,
    deleteEntry,
  } = useKnowledge();

  const handleFocus = useCallback(() => {
    setZIndex(bringToFront());
  }, []);

  const defaultPosition: Position = {
    x: Math.max(50, (window.innerWidth - 700) / 2),
    y: Math.max(50, (window.innerHeight - 500) / 2),
  };
  const defaultSize: Size = { width: 700, height: 500 };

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

  // ── Debounced search ──
  const handleSearchChange = useCallback(
    (value: string) => {
      setSearchInput(value);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(() => {
        setFilters({ ...filters, q: value });
      }, 300);
    },
    [filters, setFilters]
  );

  // ── Add entry handler ──
  const handleAddEntry = useCallback(async () => {
    if (!addContent.trim()) return;
    const tags = addTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const success = await addEntry(addContent.trim(), addCategory, tags);
    if (success) {
      setAddContent('');
      setAddCategory('pattern');
      setAddTags('');
      setAddFormOpen(false);
      refresh();
      refreshMetrics();
    }
  }, [addContent, addCategory, addTags, addEntry, refresh, refreshMetrics]);

  // ── Action handlers ──
  const handleDeprecate = useCallback(
    async (id: string) => {
      const success = await deprecateEntry(id);
      if (success) {
        refresh();
        refreshMetrics();
      }
    },
    [deprecateEntry, refresh, refreshMetrics]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!window.confirm(t('memory.entries.confirmDelete'))) return;
      const success = await deleteEntry(id);
      if (success) {
        refresh();
        refreshMetrics();
      }
    },
    [deleteEntry, refresh, refreshMetrics, t]
  );

  // ── Refresh all ──
  const handleRefreshAll = useCallback(() => {
    refresh();
    refreshMetrics();
  }, [refresh, refreshMetrics]);

  const totalPages = Math.max(1, Math.ceil(totalEstimate / 20));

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
      {/* Title Bar — same window chrome as before */}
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
          <div className="flex items-center space-x-2">
            <Brain size={14} className="text-gray-500 dark:text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {t('memory.title')}
            </span>
          </div>
        </div>
        <div className="flex items-center space-x-1 window-controls">
          <button
            onClick={handleRefreshAll}
            className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-white transition-colors"
            title={t('memory.refresh')}
          >
            <RefreshCw size={14} />
          </button>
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
          {/* ── Metrics Overview (collapsible) ── */}
          <div className="flex-shrink-0 border-b border-gray-200 dark:border-gray-700">
            <button
              onClick={() => setMetricsExpanded((v) => !v)}
              className="w-full px-3 py-1.5 flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800/50"
            >
              <span>{t('memory.metrics.title')}</span>
              {metricsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            {metricsExpanded && metrics && (
              <div className="px-3 pb-2 space-y-2">
                {/* Stat cards row */}
                <div className="grid grid-cols-4 gap-2">
                  <div className="bg-gray-50 dark:bg-gray-800 rounded p-2 text-center">
                    <div className="text-lg font-bold text-gray-800 dark:text-gray-100">
                      {metrics.inventory.total}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400">
                      {t('memory.metrics.total')}
                    </div>
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-800 rounded p-2 text-center">
                    <div className="text-lg font-bold text-green-600 dark:text-green-400">
                      {metrics.inventory.byStatus.active ?? 0}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400">
                      {t('memory.metrics.active')}
                    </div>
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-800 rounded p-2 text-center">
                    <div
                      className={`text-lg font-bold ${confidenceColor(metrics.lifecycle.avgConfidence)}`}
                    >
                      {metrics.lifecycle.avgConfidence.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400">
                      {t('memory.metrics.avgConfidence')}
                    </div>
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-800 rounded p-2 text-center">
                    <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                      {metrics.activity.recentCreated}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400">
                      {t('memory.metrics.recentCreated')}
                    </div>
                  </div>
                </div>
                {/* Source distribution + confidence histogram */}
                <div className="flex items-center gap-4 text-[10px] text-gray-500 dark:text-gray-400">
                  <span className="font-medium">{t('memory.metrics.sources')}:</span>
                  {Object.entries(metrics.inventory.bySourceType).map(([type, count]) => (
                    <span key={type}>
                      {type} <span className="font-mono">{count}</span>
                    </span>
                  ))}
                </div>
                <div className="flex items-end gap-1 h-6">
                  <span className="text-[10px] text-gray-400 mr-1">
                    {t('memory.metrics.confidence')}:
                  </span>
                  {['0.0-0.2', '0.2-0.4', '0.4-0.6', '0.6-0.8', '0.8-1.0'].map((bucket) => {
                    const count = metrics.inventory.confidenceHistogram[bucket] ?? 0;
                    const max = Math.max(
                      ...Object.values(metrics.inventory.confidenceHistogram),
                      1
                    );
                    const height = Math.max(4, (count / max) * 24);
                    return (
                      <div
                        key={bucket}
                        className="w-8 bg-blue-400 dark:bg-blue-600 rounded-t"
                        style={{ height: `${height}px` }}
                        title={`${bucket}: ${count}`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
            {metricsExpanded && isMetricsLoading && (
              <div className="px-3 pb-2 text-xs text-gray-400">{t('memory.metrics.title')}...</div>
            )}
          </div>

          {/* ── Toolbar: filters + search + add ── */}
          <div className="flex-shrink-0 px-3 py-1.5 flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <select
              value={filters.category}
              onChange={(e) =>
                setFilters({ ...filters, category: e.target.value as KnowledgeCategory | '' })
              }
              className="text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 text-gray-700 dark:text-gray-200"
            >
              <option value="">{t('memory.entries.allCategories')}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`memory.category.${c}`)}
                </option>
              ))}
            </select>
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 text-gray-700 dark:text-gray-200"
            >
              <option value="">{t('memory.entries.allStatuses')}</option>
              <option value="active">{t('memory.status.active')}</option>
              <option value="deprecated">{t('memory.status.deprecated')}</option>
              <option value="contested">{t('memory.status.contested')}</option>
            </select>
            <div className="flex-1 relative">
              <Search
                size={12}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={t('memory.entries.search')}
                className="w-full text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded pl-6 pr-2 py-1 text-gray-700 dark:text-gray-200 placeholder-gray-400"
              />
            </div>
            <button
              onClick={() => setAddFormOpen((v) => !v)}
              className="flex items-center gap-1 text-xs px-2 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded transition-colors"
            >
              <Plus size={12} />
              {t('memory.add.button')}
            </button>
          </div>

          {/* ── Add Entry Form (inline, collapsible) ── */}
          {addFormOpen && (
            <div className="flex-shrink-0 px-3 py-2 border-b border-gray-200 dark:border-gray-700 bg-blue-50 dark:bg-blue-900/10 space-y-2">
              <div className="text-xs font-medium text-gray-700 dark:text-gray-200">
                {t('memory.add.title')}
              </div>
              <textarea
                value={addContent}
                onChange={(e) => setAddContent(e.target.value)}
                placeholder={t('memory.add.contentPlaceholder')}
                className="w-full text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded p-2 text-gray-700 dark:text-gray-200 placeholder-gray-400 resize-none"
                rows={3}
              />
              <div className="flex items-center gap-2">
                <select
                  value={addCategory}
                  onChange={(e) => setAddCategory(e.target.value as KnowledgeCategory)}
                  className="text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded px-1.5 py-1 text-gray-700 dark:text-gray-200"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`memory.category.${c}`)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={addTags}
                  onChange={(e) => setAddTags(e.target.value)}
                  placeholder={t('memory.add.tagsPlaceholder')}
                  className="flex-1 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded px-2 py-1 text-gray-700 dark:text-gray-200 placeholder-gray-400"
                />
                <button
                  onClick={() => {
                    setAddFormOpen(false);
                    setAddContent('');
                    setAddTags('');
                  }}
                  className="text-xs px-2 py-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  {t('memory.add.cancel')}
                </button>
                <button
                  onClick={handleAddEntry}
                  disabled={!addContent.trim()}
                  className="text-xs px-3 py-1 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-gray-600 text-white rounded transition-colors"
                >
                  {t('memory.add.save')}
                </button>
              </div>
            </div>
          )}

          {/* ── Entry List ── */}
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-2">
            {isLoading && entries.length === 0 && (
              <div className="text-center text-xs text-gray-400 py-8">Loading...</div>
            )}
            {!isLoading && entries.length === 0 && (
              <div className="text-center py-8">
                <Brain size={32} className="mx-auto mb-2 text-gray-300 dark:text-gray-600" />
                <p className="text-xs text-gray-400">{t('memory.entries.empty')}</p>
              </div>
            )}
            {entries.map((entry: KnowledgeEntry) => {
              const isExpanded = expandedEntryId === entry.id;
              const tags = entry.tags ? (JSON.parse(entry.tags) as string[]) : [];
              const evidence = entry.evidence ? (JSON.parse(entry.evidence) as string[]) : [];
              return (
                <div
                  key={entry.id}
                  className={`border rounded-lg p-2.5 ${statusBorder(entry.status)} transition-colors`}
                >
                  {/* Card header */}
                  <div className="flex items-start gap-2">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${CATEGORY_COLORS[entry.category] ?? CATEGORY_COLORS.fact}`}
                    >
                      {entry.category}
                    </span>
                    <div
                      className="flex-1 min-w-0 cursor-pointer"
                      onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                    >
                      <p className="text-xs text-gray-800 dark:text-gray-200 leading-relaxed">
                        {isExpanded ? entry.content : entry.content.slice(0, 120)}
                        {!isExpanded && entry.content.length > 120 && '...'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-mono flex-shrink-0 ${confidenceColor(entry.confidence)}`}
                    >
                      {entry.confidence.toFixed(2)}
                    </span>
                  </div>
                  {/* Card meta */}
                  <div className="flex items-center gap-2 mt-1.5 text-[10px] text-gray-400 dark:text-gray-500">
                    {entry.status !== 'active' && (
                      <span
                        className={`px-1 py-0.5 rounded ${
                          entry.status === 'contested'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                            : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                        }`}
                      >
                        {t(`memory.status.${entry.status}`)}
                      </span>
                    )}
                    {tags.length > 0 && (
                      <span>
                        {tags.map((tag: string) => (
                          <span key={tag} className="mr-1">
                            #{tag}
                          </span>
                        ))}
                      </span>
                    )}
                    <span>{t('memory.entries.used', { count: entry.use_count })}</span>
                    <span>{new Date(entry.updated_at).toLocaleDateString()}</span>
                    <span className="flex-1" />
                    {entry.status === 'active' && (
                      <button
                        onClick={() => handleDeprecate(entry.id)}
                        className="hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
                        title={t('memory.entries.deprecate')}
                      >
                        <Archive size={12} />
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(entry.id)}
                      className="hover:text-red-600 dark:hover:text-red-400 transition-colors"
                      title={t('memory.entries.delete')}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  {/* Expanded details */}
                  {isExpanded && (
                    <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-800 space-y-1 text-[10px] text-gray-500 dark:text-gray-400">
                      <div>
                        <span className="font-medium">ID:</span>{' '}
                        <span className="font-mono">{entry.id}</span>
                      </div>
                      <div>
                        <span className="font-medium">Scope:</span> {entry.scope}
                      </div>
                      <div>
                        <span className="font-medium">Source:</span> {entry.source_type}
                        {entry.source_id && ` (${entry.source_id.slice(0, 12)}...)`}
                      </div>
                      <div>
                        <span className="font-medium">Created:</span>{' '}
                        {new Date(entry.created_at).toLocaleString()}
                      </div>
                      {evidence.length > 0 && (
                        <div>
                          <span className="font-medium">Evidence:</span>
                          <ul className="ml-3 list-disc">
                            {evidence.map((e: string, i: number) => (
                              <li key={i}>{e}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* ── Pagination ── */}
          {totalEstimate > 20 && (
            <div className="flex-shrink-0 px-3 py-1.5 flex items-center justify-between border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 text-xs text-gray-500">
              <button
                onClick={() => setPage(Math.max(0, page - 1))}
                disabled={page === 0}
                className="px-2 py-0.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"
              >
                {t('memory.pagination.prev')}
              </button>
              <span>{t('memory.pagination.page', { current: page + 1, total: totalPages })}</span>
              <button
                onClick={() => setPage(page + 1)}
                disabled={entries.length < 20}
                className="px-2 py-0.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"
              >
                {t('memory.pagination.next')}
              </button>
            </div>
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
            className="absolute top-8 right-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'right', position)}
          />
          <div
            className="absolute left-0 right-0 bottom-0 h-2 cursor-ns-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom', position)}
          />
          <div
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'bottom-right', position)}
          />
          <div
            className="absolute top-8 left-0 bottom-0 w-2 cursor-ew-resize resize-handle hover:bg-blue-500/30"
            onPointerDown={(e) => handleResizePointerDown(e, 'left', position)}
          />
          <div
            className="absolute left-0 right-0 top-8 h-1 cursor-ns-resize resize-handle hover:bg-blue-500/30"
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
    </div>
  );
};

export default FloatingMemory;
```

### Step 2: Verify TypeScript compiles

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No errors

### Step 3: Visual verification

Open the app in browser, click the Memory (记忆) button:

- Metrics overview should show stat cards, source distribution, confidence histogram
- Entry list should show knowledge entries with category badges, confidence, tags
- Filters and search should work
- Add button should expand inline form
- Expand/collapse, deprecate, delete actions should work

### Step 4: Commit

```bash
git add src/components/FloatingMemory.tsx
git commit -m "feat: rewrite Memory panel as CKS knowledge browser"
```

---

## Task 4: Cleanup — Remove Old `useMemory` Hook

**Files:**

- Delete: `src/hooks/useMemory.ts`

### Step 1: Verify no other imports

Run: `grep -r "useMemory" src/ --include='*.ts' --include='*.tsx'`
Expected: Only `useMemory.ts` itself (no imports from other files after Task 3 rewrite)

### Step 2: Delete the file

```bash
rm src/hooks/useMemory.ts
```

### Step 3: Verify build still passes

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit --pretty 2>&1 | head -30`
Expected: No errors

### Step 4: Commit

```bash
git add -u src/hooks/useMemory.ts
git commit -m "chore: remove unused useMemory hook"
```

---

## Verification Checklist

After all tasks are complete:

1. `npx tsc --noEmit` — zero errors
2. Open app in browser, open the Memory panel:
   - [ ] Metrics overview shows 4 stat cards with correct numbers
   - [ ] Source distribution line shows session/extraction/human counts
   - [ ] Confidence histogram renders 5 bars
   - [ ] Metrics section collapses/expands
   - [ ] Entry list shows knowledge entries with category badges
   - [ ] Category and status filters work
   - [ ] Search input filters entries (debounced)
   - [ ] Click entry to expand/collapse details
   - [ ] Add button opens inline form
   - [ ] Adding an entry works and refreshes list
   - [ ] Deprecate button marks entry as deprecated
   - [ ] Delete button with confirmation deletes entry
   - [ ] Pagination works when >20 entries
   - [ ] Window chrome (drag, resize, minimize, maximize, close) still works
   - [ ] Dark mode compatible
3. No console errors
