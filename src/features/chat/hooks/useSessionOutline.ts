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
import { OutlineResponseDtoSchema } from '@shared/models/api/messages';

import type { ConvertedMessage } from '@/utils/messageConverter';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineForestResponse,
} from '@shared/models/api/messages';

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
          console.error('[outline] Failed to fetch outline:', res.status);
          setEntries([]);
          return;
        }
        const raw = await res.json();
        const parsed = OutlineResponseDtoSchema.safeParse(raw);
        if (!parsed.success) {
          console.error('[outline] Invalid response:', parsed.error);
          setEntries([]);
          return;
        }

        // Store raw entries and remap IDs to match frontend DOM element IDs
        rawEntriesRef.current = parsed.data.entries;
        const remapped = remapEntryIds(parsed.data.entries, convertedRef.current);
        if (!cancelled) {
          setEntries(remapped);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('[outline] Failed to fetch outline:', err);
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
    const remapped = remapEntryIds(rawEntriesRef.current, convertedMessages);
    setEntries(remapped);
  }, [convertedMessages]);

  // ======== Tree mode (forest view) ========
  const [treeData, setTreeData] = useState<OutlineForestResponse | null>(null);
  const [collapseState, setCollapseState] = useState<Map<string, boolean>>(new Map());
  const [viewingBranch, setViewingBranch] = useState<ViewingBranch | null>(null);
  const [isTreeLoading, setIsTreeLoading] = useState(false);
  const prevSessionIdRef = useRef(sessionId);

  // Reset viewingBranch when session changes
  useEffect(() => {
    if (sessionId !== prevSessionIdRef.current) {
      prevSessionIdRef.current = sessionId;
      setViewingBranch(null);
      setCollapseState(new Map());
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
          console.error('[outline-tree] Failed to fetch tree:', res.status);
          setTreeData(null);
          return;
        }
        const data = (await res.json()) as OutlineForestResponse;
        if (!cancelled) {
          setTreeData(data);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('[outline-tree] Failed to fetch tree:', err);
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
  };
}

/**
 * Remap backend outline entry IDs to frontend convertedMessage IDs.
 *
 * Backend IDs use JSONL global index; frontend IDs use grouped array index.
 * We match by timestamp + role to find the corresponding convertedMessage,
 * then use its ID so that scrollToMessage can find the DOM element.
 */
function remapEntryIds(
  backendEntries: OutlineEntryDto[],
  convertedMessages: ConvertedMessage[]
): OutlineEntryDto[] {
  if (convertedMessages.length === 0) return backendEntries;

  // Build a lookup: timestamp+role -> convertedMessage.id
  // Use a Map of arrays to handle multiple messages with the same timestamp+role
  const lookup = new Map<string, string[]>();
  for (const msg of convertedMessages) {
    if (!msg.timestamp || !msg.id) continue;
    const role = msg.type === 'user' ? 'user' : msg.type === 'assistant' ? 'assistant' : '';
    if (!role) continue;
    const key = `${msg.timestamp}|${role}`;
    const arr = lookup.get(key);
    if (arr) {
      arr.push(msg.id);
    } else {
      lookup.set(key, [msg.id]);
    }
  }

  // Track which IDs we've used to handle multiple entries with same timestamp+role
  const usedCounts = new Map<string, number>();

  return backendEntries.map((entry) => {
    const key = `${entry.timestamp}|${entry.role}`;
    const ids = lookup.get(key);
    if (!ids || ids.length === 0) return entry;

    const usedIdx = usedCounts.get(key) || 0;
    const domId = ids[Math.min(usedIdx, ids.length - 1)];
    usedCounts.set(key, usedIdx + 1);

    return { ...entry, id: domId };
  });
}
