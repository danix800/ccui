import { useCallback, useEffect, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useKnowledge');

// ── Types ──────────────────────────────────────────────────────────────────

export type KnowledgeCategory = 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact';
export type KnowledgeStatus = 'active' | 'deprecated' | 'contested' | 'deleted';

export interface KnowledgeEntry {
  id: string;
  content: string;
  title: string;
  category: KnowledgeCategory;
  scope: string;
  projectId: string | null;
  branch: string | null;
  tags: string[];
  confidence: number;
  status: KnowledgeStatus;
  sourceType: string;
  sourceId: string | null;
  useCount: number;
  evidence: string[];
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  injectionCount: number;
  dropCount: number;
  lastInjectedAt: string | null;
  feedbackPositive: number;
  feedbackNegative: number;
}

export interface KnowledgeMetrics {
  inventory: {
    total: number;
    byStatus: Record<string, number>;
    byCategory: Record<string, number>;
    bySourceType: Record<string, number>;
    byScope: Record<string, number>;
    confidenceHistogram: Record<string, number>;
  };
  activity: {
    recentCreated: number;
    recentUpdated: number;
    recentUsed: number;
    staleCount: number;
    topEntries: Array<{ id: string; content: string; useCount: number }>;
  };
  lifecycle: {
    avgConfidence: number;
    contestedCount: number;
    autoExtractedCount: number;
    manualCount: number;
  };
}

export type KnowledgeSortBy =
  | 'updated_at'
  | 'confidence'
  | 'use_count'
  | 'injection_count'
  | 'drop_count';

export interface KnowledgeFilters {
  category: KnowledgeCategory | '';
  status: '' | 'active' | 'deprecated' | 'contested';
  sourceType: string;
  scope: string;
  q: string;
  sortBy: KnowledgeSortBy;
}

interface UseKnowledgeReturn {
  // Data
  entries: KnowledgeEntry[];
  metrics: KnowledgeMetrics | null;
  totalCount: number;
  // Loading
  isLoadingEntries: boolean;
  isLoadingMetrics: boolean;
  // Pagination
  page: number;
  pageSize: number;
  setPage: (p: number) => void;
  // Filters
  filters: KnowledgeFilters;
  setFilters: (f: KnowledgeFilters) => void;
  // Actions
  refresh: () => Promise<void>;
  addEntry: (
    title: string,
    content: string,
    category: KnowledgeCategory,
    tags: string[]
  ) => Promise<boolean>;
  deleteEntry: (id: string) => Promise<boolean>;
  deprecateEntry: (id: string) => Promise<boolean>;
  clearAll: () => Promise<{ deleted: Record<string, number>; seeded: number } | null>;
  reseed: () => Promise<{ deleted: number; seeded: number } | null>;
}

const PAGE_SIZE = 20;
const API_BASE = '/api/internal';

export function useKnowledge(): UseKnowledgeReturn {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [metrics, setMetrics] = useState<KnowledgeMetrics | null>(null);
  const [isLoadingEntries, setIsLoadingEntries] = useState(false);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(false);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<KnowledgeFilters>({
    category: '',
    status: '',
    sourceType: '',
    scope: '',
    q: '',
    sortBy: 'updated_at',
  });

  // ── Fetch metrics ────────────────────────────────────────────────────────

  const fetchMetrics = useCallback(async () => {
    setIsLoadingMetrics(true);
    try {
      const res = await authenticatedFetch(`${API_BASE}/knowledge/metrics?days=7`);
      const data = await res.json();
      if (data.success) {
        setMetrics({
          inventory: data.inventory,
          activity: data.activity,
          lifecycle: data.lifecycle,
        });
      }
    } catch (error) {
      log.error('Failed to fetch knowledge metrics', { err: error });
    } finally {
      setIsLoadingMetrics(false);
    }
  }, []);

  // ── Fetch entries ────────────────────────────────────────────────────────

  const fetchEntries = useCallback(async () => {
    setIsLoadingEntries(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String((page - 1) * PAGE_SIZE));
      if (filters.category) params.set('category', filters.category);
      if (filters.sourceType) params.set('sourceType', filters.sourceType);
      if (filters.scope) params.set('scope', filters.scope);
      if (filters.status) {
        params.set('status', filters.status);
      } else {
        // "All statuses" — include everything
        params.set('includeDeprecated', 'true');
      }
      if (filters.q) params.set('q', filters.q);
      if (filters.sortBy && filters.sortBy !== 'updated_at') {
        params.set('sortBy', filters.sortBy);
      }

      const res = await authenticatedFetch(`${API_BASE}/knowledge?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        const fetchedEntries = data.entries ?? [];
        setEntries(fetchedEntries);
        if (data.totalCount !== undefined) {
          setTotalCount(data.totalCount);
        } else {
          // Fallback: if server doesn't return totalCount, estimate from results.
          // If we got a full page, assume there are more; otherwise this is the last page.
          const currentOffset = (page - 1) * PAGE_SIZE;
          if (fetchedEntries.length >= PAGE_SIZE) {
            // At least one more page exists
            setTotalCount((prev) => Math.max(prev, currentOffset + fetchedEntries.length + 1));
          } else {
            setTotalCount(currentOffset + fetchedEntries.length);
          }
        }
      }
    } catch (error) {
      log.error('Failed to fetch knowledge entries', { err: error });
    } finally {
      setIsLoadingEntries(false);
    }
  }, [page, filters]);

  // ── Refresh all ──────────────────────────────────────────────────────────

  const refresh = useCallback(async () => {
    await Promise.all([fetchMetrics(), fetchEntries()]);
  }, [fetchMetrics, fetchEntries]);

  // ── Add entry ────────────────────────────────────────────────────────────

  const addEntry = useCallback(
    async (
      title: string,
      content: string,
      category: KnowledgeCategory,
      tags: string[]
    ): Promise<boolean> => {
      try {
        const res = await authenticatedFetch(`${API_BASE}/knowledge`, {
          method: 'POST',
          body: JSON.stringify({
            title,
            content,
            category,
            tags,
            scope: 'global',
            confidence: 0.7,
            sourceType: 'human',
          }),
        });
        const data = await res.json();
        if (data.success) {
          await refresh();
          return true;
        }
        return false;
      } catch (error) {
        log.error('Failed to add knowledge entry', { err: error });
        return false;
      }
    },
    [refresh]
  );

  // ── Delete entry ─────────────────────────────────────────────────────────

  const deleteEntry = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await authenticatedFetch(`${API_BASE}/knowledge/${id}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (data.success) {
          await refresh();
          return true;
        }
        return false;
      } catch (error) {
        log.error('Failed to delete knowledge entry', { err: error });
        return false;
      }
    },
    [refresh]
  );

  // ── Deprecate entry ──────────────────────────────────────────────────────

  const deprecateEntry = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const res = await authenticatedFetch(`${API_BASE}/knowledge/${id}/link`, {
          method: 'POST',
          body: JSON.stringify({ action: 'deprecate' }),
        });
        const data = await res.json();
        if (data.success) {
          await refresh();
          return true;
        }
        return false;
      } catch (error) {
        log.error('Failed to deprecate knowledge entry', { err: error });
        return false;
      }
    },
    [refresh]
  );

  // ── Clear all (factory reset) ─────────────────────────────────────────────

  const clearAll = useCallback(async (): Promise<{
    deleted: Record<string, number>;
    seeded: number;
  } | null> => {
    try {
      const res = await authenticatedFetch(`${API_BASE}/knowledge/all`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        await refresh();
        return { deleted: data.deleted, seeded: data.seeded };
      }
      return null;
    } catch (error) {
      log.error('Failed to clear all knowledge', { err: error });
      return null;
    }
  }, [refresh]);

  // ── Reseed ────────────────────────────────────────────────────────────────

  const reseed = useCallback(async (): Promise<{
    deleted: number;
    seeded: number;
  } | null> => {
    try {
      const res = await authenticatedFetch(`${API_BASE}/knowledge/reseed`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        await refresh();
        return { deleted: data.deleted, seeded: data.seeded };
      }
      return null;
    } catch (error) {
      log.error('Failed to reseed knowledge', { err: error });
      return null;
    }
  }, [refresh]);

  // ── Effects ──────────────────────────────────────────────────────────────

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  // Reset page on filter change
  useEffect(() => {
    setPage(1);
  }, [
    filters.category,
    filters.status,
    filters.sourceType,
    filters.scope,
    filters.q,
    filters.sortBy,
  ]);

  return {
    entries,
    metrics,
    totalCount,
    isLoadingEntries,
    isLoadingMetrics,
    page,
    pageSize: PAGE_SIZE,
    setPage,
    filters,
    setFilters,
    refresh,
    addEntry,
    deleteEntry,
    deprecateEntry,
    clearAll,
    reseed,
  };
}
