/**
 * useSessionOutline.ts - Hook for fetching session outline from backend API
 *
 * Fetches outline entries from the /outline endpoint, then remaps entry IDs
 * to match the frontend convertedMessages so that scrollToMessage navigation
 * works correctly with the DOM element IDs.
 *
 * Also supports tree mode (forest view) via the /outline/tree endpoint.
 */

import { useState, useEffect, useCallback, useRef } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { ChangedFilesResponseSchema } from '@shared/models/api/changed-files';
import { OutlineResponseDtoSchema } from '@shared/models/api/messages';

import type { ConvertedMessage } from '@/utils/messageConverter';
import type { ChangedFilesResponse } from '@shared/models/api/changed-files';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
  RawOutlineResponse,
} from '@shared/models/api/messages';

const log = createLogger('useSessionOutline');

export interface ViewingBranch {
  path: string[];
  segmentIndex: number;
  isActive: boolean;
  label?: string;
}

interface UseSessionOutlineOptions {
  projectName: string;
  sessionId: string | null;
  convertedMessages: ConvertedMessage[];
  enabled?: boolean;
}

export function useSessionOutline({
  projectName,
  sessionId,
  convertedMessages,
  enabled = false,
}: UseSessionOutlineOptions) {
  const [entries, setEntries] = useState<OutlineEntryDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [detail, setDetailState] = useState<OutlineDetail>(
    () => (localStorage.getItem('outlineDetail') as OutlineDetail) || 'user_only'
  );
  const setDetail = useCallback((d: OutlineDetail) => {
    setDetailState(d);
    localStorage.setItem('outlineDetail', d);
  }, []);

  // Keep a ref to convertedMessages so the remap step always uses latest
  const convertedRef = useRef(convertedMessages);
  convertedRef.current = convertedMessages;

  // Raw (un-remapped) entries from the backend, used for re-remapping
  const rawEntriesRef = useRef<OutlineEntryDto[]>([]);

  useEffect(() => {
    if (!enabled || !projectName || !sessionId) {
      setEntries([]);
      return;
    }

    let cancelled = false;

    async function fetchOutline() {
      setIsLoading(true);
      try {
        const res = await api.sessionOutline(projectName, sessionId!, detail);
        if (cancelled) return;
        if (!res.ok) {
          log.error('failed to fetch outline', { status: res.status });
          setEntries([]);
          return;
        }
        const raw = await res.json();
        const parsed = OutlineResponseDtoSchema.safeParse(raw);
        if (!parsed.success) {
          log.error('invalid outline response', { err: parsed.error });
          setEntries([]);
          return;
        }

        // Store raw entries and remap IDs to match frontend DOM element IDs
        rawEntriesRef.current = parsed.data.entries;
        const remapped = enrichOutlineEntries(parsed.data.entries, convertedRef.current);
        if (!cancelled) {
          setEntries(remapped);
        }
      } catch (err) {
        if (!cancelled) {
          log.error('failed to fetch outline', { err });
          setEntries([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    fetchOutline();
    return () => {
      cancelled = true;
    };
  }, [enabled, projectName, sessionId, detail]);

  // Re-remap when convertedMessages change (e.g. new messages stream in)
  useEffect(() => {
    if (rawEntriesRef.current.length === 0 || convertedMessages.length === 0) return;
    const remapped = enrichOutlineEntries(rawEntriesRef.current, convertedMessages);
    setEntries(remapped);
  }, [convertedMessages]);

  // Re-fetch outline from backend when new messages arrive (convertedMessages.length changes).
  // This ensures the outline picks up new entries that the backend cache now has.
  const prevMessageCountRef = useRef(0);

  useEffect(() => {
    if (!enabled || !projectName || !sessionId) return;
    if (convertedMessages.length === prevMessageCountRef.current) return;
    log.debug('convertedMessages.length changed, triggering list re-fetch', {
      prev: prevMessageCountRef.current,
      current: convertedMessages.length,
    });
    prevMessageCountRef.current = convertedMessages.length;

    // Skip initial render (the main useEffect handles the first fetch)
    if (convertedMessages.length === 0) return;

    // Debounce: wait 500ms after last message count change before re-fetching
    const timer = setTimeout(async () => {
      try {
        const res = await api.sessionOutline(projectName, sessionId, detail);
        if (!res.ok) return;
        const raw = await res.json();
        const parsed = OutlineResponseDtoSchema.safeParse(raw);
        if (!parsed.success) return;

        rawEntriesRef.current = parsed.data.entries;
        const remapped = enrichOutlineEntries(parsed.data.entries, convertedRef.current);
        setEntries(remapped);
      } catch {
        // Silently ignore refresh errors
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [convertedMessages.length, enabled, projectName, sessionId, detail]);

  // ======== Tree mode (forest view) ========
  const [treeData, setTreeData] = useState<OutlineForestResponse | null>(null);
  const [collapseState, setCollapseState] = useState<Map<string, boolean>>(new Map());
  const [viewingBranch, setViewingBranch] = useState<ViewingBranch | null>(null);
  const [isTreeLoading, setIsTreeLoading] = useState(false);
  const prevSessionIdRef = useRef(sessionId);

  // ======== Raw mode (JSONL debugging view) ========
  const [rawData, setRawData] = useState<RawOutlineResponse | null>(null);
  const [isRawLoading, setIsRawLoading] = useState(false);
  const rawOffsetRef = useRef(0);
  const rawFileRef = useRef('main');
  const rawActivatedRef = useRef(false);

  // ======== Files mode refs (declared early for session reset) ========
  const changedFilesActivatedRef = useRef(false);
  const prevFilesMessageCountRef = useRef(0);

  // Reset viewingBranch and raw state when session changes
  useEffect(() => {
    if (sessionId !== prevSessionIdRef.current) {
      prevSessionIdRef.current = sessionId;
      setViewingBranch(null);
      setCollapseState(new Map());
      setRawData(null);
      rawOffsetRef.current = 0;
      rawFileRef.current = 'main';
      rawActivatedRef.current = false;
      changedFilesActivatedRef.current = false;
      prevFilesMessageCountRef.current = 0;
      setChangedFilesData(null);
    }
  }, [sessionId]);

  // Fetch tree data
  useEffect(() => {
    if (!enabled || !projectName || !sessionId) {
      setTreeData(null);
      return;
    }

    let cancelled = false;

    async function fetchTree() {
      setIsTreeLoading(true);
      try {
        const res = await api.sessionOutlineTree(projectName, sessionId!, detail);
        if (cancelled) return;
        if (!res.ok) {
          log.error('failed to fetch tree', { status: res.status });
          setTreeData(null);
          return;
        }
        const data = (await res.json()) as OutlineForestResponse;
        if (!cancelled) {
          setTreeData(data);
        }
      } catch (err) {
        if (!cancelled) {
          log.error('failed to fetch tree', { err });
          setTreeData(null);
        }
      } finally {
        if (!cancelled) {
          setIsTreeLoading(false);
        }
      }
    }

    fetchTree();
    return () => {
      cancelled = true;
    };
  }, [enabled, projectName, sessionId, detail]);

  // Re-fetch tree data when new messages arrive (convertedMessages.length changes)
  const prevTreeMessageCountRef = useRef(0);

  useEffect(() => {
    if (!enabled || !projectName || !sessionId) return;
    if (convertedMessages.length === prevTreeMessageCountRef.current) return;
    prevTreeMessageCountRef.current = convertedMessages.length;
    if (convertedMessages.length === 0) return;

    const timer = setTimeout(async () => {
      try {
        const res = await api.sessionOutlineTree(projectName, sessionId, detail);
        if (!res.ok) return;
        const data = (await res.json()) as OutlineForestResponse;
        setTreeData(data);
      } catch {
        // Silently ignore refresh errors
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [convertedMessages.length, enabled, projectName, sessionId, detail]);

  // Collapse/expand toggle
  const toggleNode = useCallback((nodeId: string) => {
    setCollapseState((prev) => {
      const next = new Map(prev);
      next.set(nodeId, !prev.get(nodeId));
      return next;
    });
  }, []);

  // Branch switching
  const switchBranch = useCallback((path: string[], segmentIndex: number, label?: string) => {
    if (path.length === 0) {
      // Empty path = return to active branch
      setViewingBranch(null);
    } else {
      setViewingBranch({ path, segmentIndex, isActive: false, label });
    }
  }, []);

  const returnToActiveBranch = useCallback(() => {
    setViewingBranch(null);
  }, []);

  // ======== Raw mode fetch logic ========
  const fetchRawEntries = useCallback(
    async (options: { file?: string; types?: string[]; offset?: number; limit?: number } = {}) => {
      if (!projectName || !sessionId) return;

      const file = options.file ?? rawFileRef.current;
      const offset = options.offset ?? 0;
      const limit = options.limit ?? 200;

      rawFileRef.current = file;
      rawOffsetRef.current = offset;

      setIsRawLoading(true);
      try {
        const res = await api.sessionOutlineRaw(projectName, sessionId, {
          file,
          types: options.types,
          offset,
          limit,
        });
        if (!res.ok) {
          log.error('failed to fetch raw outline', { status: res.status });
          setRawData(null);
          return;
        }
        const data = (await res.json()) as RawOutlineResponse;
        log.debug('fetchRawEntries received', {
          entries: data.entries.length,
          total: data.total,
          totalUnfiltered: data.totalUnfiltered,
          hasMore: data.hasMore,
          files: data.files?.map((f) => ({ id: f.id, entryCount: f.entryCount })),
        });
        if (offset > 0) {
          // Append for load-more
          setRawData((prev) => {
            if (!prev) return data;
            return {
              ...data,
              entries: [...prev.entries, ...data.entries],
            };
          });
        } else {
          setRawData(data);
        }
        rawActivatedRef.current = true;
      } catch (err) {
        log.error('failed to fetch raw outline', { err });
        setRawData(null);
      } finally {
        setIsRawLoading(false);
      }
    },
    [projectName, sessionId]
  );

  // Re-fetch raw entries when new messages arrive (convertedMessages.length changes)
  // Only re-fetches if raw tab has been activated (user opened it at least once)
  const prevRawMessageCountRef = useRef(0);

  useEffect(() => {
    log.debug('outline raw refresh effect entered', {
      hasProjectName: !!projectName,
      hasSessionId: !!sessionId,
      rawActivated: rawActivatedRef.current,
      messageCount: convertedMessages.length,
      prevCount: prevRawMessageCountRef.current,
    });
    if (!projectName || !sessionId || !rawActivatedRef.current) {
      return;
    }
    if (convertedMessages.length === prevRawMessageCountRef.current) return;
    log.debug('convertedMessages.length changed, triggering raw re-fetch', {
      prev: prevRawMessageCountRef.current,
      current: convertedMessages.length,
    });
    prevRawMessageCountRef.current = convertedMessages.length;
    if (convertedMessages.length === 0) return;

    const timer = setTimeout(() => {
      fetchRawEntries({ offset: 0 });
    }, 500);

    return () => clearTimeout(timer);
  }, [convertedMessages.length, projectName, sessionId, fetchRawEntries]);

  const loadMoreRawEntries = useCallback(() => {
    if (!rawData?.hasMore || isRawLoading) return;
    const nextOffset = rawOffsetRef.current + 200;
    fetchRawEntries({ offset: nextOffset, limit: 200 });
  }, [rawData?.hasMore, isRawLoading, fetchRawEntries]);

  // ======== Files mode (changed files) ========
  const [changedFilesData, setChangedFilesData] = useState<ChangedFilesResponse | null>(null);
  const [isChangedFilesLoading, setIsChangedFilesLoading] = useState(false);

  const fetchChangedFiles = useCallback(async () => {
    if (!sessionId || !projectName) return;
    setIsChangedFilesLoading(true);
    try {
      const res = await api.sessionChangedFiles(projectName, sessionId);
      if (!res.ok) {
        log.error('failed to fetch changed files', { status: res.status });
        setChangedFilesData(null);
        return;
      }
      const raw = await res.json();
      const parsed = ChangedFilesResponseSchema.safeParse(raw);
      if (!parsed.success) {
        log.error('invalid changed files response', { err: parsed.error });
        setChangedFilesData(null);
        return;
      }
      setChangedFilesData(parsed.data);
    } catch (err) {
      log.error('failed to fetch changed files', { err });
      setChangedFilesData(null);
    } finally {
      setIsChangedFilesLoading(false);
    }
  }, [sessionId, projectName]);

  // Re-fetch changed files when new messages arrive (convertedMessages.length changes)
  // Only re-fetches if files tab has been activated (user opened it at least once)

  useEffect(() => {
    if (!projectName || !sessionId || !changedFilesActivatedRef.current) {
      return;
    }
    if (convertedMessages.length === prevFilesMessageCountRef.current) return;
    prevFilesMessageCountRef.current = convertedMessages.length;
    if (convertedMessages.length === 0) return;

    const timer = setTimeout(() => {
      fetchChangedFiles();
    }, 500);

    return () => clearTimeout(timer);
  }, [convertedMessages.length, projectName, sessionId, fetchChangedFiles]);

  // Wrapper that marks files as activated on first call
  const fetchChangedFilesAndActivate = useCallback(() => {
    changedFilesActivatedRef.current = true;
    fetchChangedFiles();
  }, [fetchChangedFiles]);

  return {
    // Linear mode
    entries,
    detail,
    setDetail,
    isLoading,
    // Tree mode
    treeData,
    collapseState,
    toggleNode,
    viewingBranch,
    switchBranch,
    returnToActiveBranch,
    isTreeLoading,
    // Raw mode
    rawData,
    isRawLoading,
    fetchRawEntries,
    loadMoreRawEntries,
    // Files mode (changed files)
    changedFilesData,
    isChangedFilesLoading,
    fetchChangedFiles: fetchChangedFilesAndActivate,
  };
}

/**
 * Enrich backend outline entries with frontend convertedMessage IDs and indices.
 *
 * Backend IDs use JSONL global index; frontend IDs use grouped array index.
 * We match by timestamp + role to find the corresponding convertedMessage,
 * then store both its ID (for DOM queries) and its array index (for virtuoso
 * scrollToIndex navigation).
 */
function enrichOutlineEntries(
  backendEntries: OutlineEntryDto[],
  convertedMessages: ConvertedMessage[]
): OutlineEntryDto[] {
  if (convertedMessages.length === 0) return backendEntries;

  // Build a lookup: timestamp+role -> [{ id, index }]
  // Use a Map of arrays to handle multiple messages with the same timestamp+role
  const lookup = new Map<string, { id: string; index: number }[]>();
  for (let idx = 0; idx < convertedMessages.length; idx++) {
    const msg = convertedMessages[idx];
    if (!msg.timestamp || !msg.id) continue;
    const role = msg.type === 'user' ? 'user' : msg.type === 'assistant' ? 'assistant' : '';
    if (!role) continue;
    const key = `${msg.timestamp}|${role}`;
    const arr = lookup.get(key);
    if (arr) {
      arr.push({ id: msg.id, index: idx });
    } else {
      lookup.set(key, [{ id: msg.id, index: idx }]);
    }
  }

  // Track which entries we've used to handle multiple entries with same timestamp+role
  const usedCounts = new Map<string, number>();

  return backendEntries.map((entry) => {
    const key = `${entry.timestamp}|${entry.role}`;
    const matches = lookup.get(key);
    if (!matches || matches.length === 0) return entry;

    const usedIdx = usedCounts.get(key) || 0;
    const match = matches[Math.min(usedIdx, matches.length - 1)];
    usedCounts.set(key, usedIdx + 1);

    return { ...entry, id: match.id, messageIndex: match.index };
  });
}
