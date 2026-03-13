/**
 * useSessionOutline.ts - Hook for fetching and building session outline entries
 *
 * Handles:
 * - Fetching outline from the API on mount and when detail level changes
 * - Appending new entries from real-time messages beyond the last fetch
 */

import { useState, useEffect, useMemo, useCallback } from 'react';

import { api } from '@/utils/api';

import type { ConvertedMessage } from '@/utils/messageConverter';
import type {
  OutlineDetail,
  OutlineEntryDto,
  OutlineResponseDto,
} from '@shared/models/api/messages';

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
  const [detail, setDetailState] = useState<OutlineDetail>(
    () => (localStorage.getItem('outlineDetail') as OutlineDetail) || 'user_only'
  );
  const setDetail = useCallback((d: OutlineDetail) => {
    setDetailState(d);
    localStorage.setItem('outlineDetail', d);
  }, []);
  const [isLoading, setIsLoading] = useState(false);
  const [lastFetchedMessageCount, setLastFetchedMessageCount] = useState(0);

  const fetchOutline = useCallback(async () => {
    if (!sessionId || !projectName || !enabled) return;
    setIsLoading(true);
    try {
      const response = await api.sessionOutline(projectName, sessionId, detail);
      if (response.ok) {
        const data: OutlineResponseDto = await response.json();
        setEntries(data.entries);
        setLastFetchedMessageCount(convertedMessages.length);
      }
    } catch (err) {
      console.error('[outline] Failed to fetch outline:', err);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId, projectName, detail, enabled, convertedMessages.length]);

  useEffect(() => {
    fetchOutline();
  }, [fetchOutline]);

  // Append new entries from real-time messages beyond what was fetched
  const allEntries = useMemo(() => {
    if (!enabled) return [];
    const newMessages = convertedMessages.slice(lastFetchedMessageCount);
    const newEntries = buildEntriesFromMessages(newMessages, detail, lastFetchedMessageCount);
    return [...entries, ...newEntries];
  }, [entries, convertedMessages, lastFetchedMessageCount, detail, enabled]);

  return {
    entries: allEntries,
    detail,
    setDetail,
    isLoading,
    refetch: fetchOutline,
  };
}

function buildEntriesFromMessages(
  messages: ConvertedMessage[],
  detail: OutlineDetail,
  baseIndex: number
): OutlineEntryDto[] {
  const result: OutlineEntryDto[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const globalIndex = baseIndex + i;

    if (msg.type === 'user') {
      result.push({
        id: msg.id || `msg-${globalIndex}`,
        content: truncateFirstSentence(msg.content),
        role: 'user',
        timestamp: msg.timestamp || '',
        globalIndex,
        messageType: 'text',
      });
    } else if (msg.type === 'assistant') {
      if (detail === 'user_only') continue;

      const messageType: OutlineEntryDto['messageType'] = msg.isToolUse
        ? 'tool_use'
        : msg.isThinking
          ? 'thinking'
          : 'text';

      if (detail === 'with_all_text' && messageType !== 'text') continue;

      result.push({
        id: msg.id || `msg-${globalIndex}`,
        content: msg.isToolUse ? msg.toolName || 'tool' : truncateFirstSentence(msg.content),
        role: 'assistant',
        timestamp: msg.timestamp || '',
        globalIndex,
        messageType,
        toolName: msg.isToolUse ? msg.toolName : undefined,
      });
    }
  }
  return result;
}

function truncateFirstSentence(text: string, maxLen = 80): string {
  const cleaned = text.replace(/\n+/g, ' ').trim();
  const sentenceEnd = cleaned.search(/[.。!！?？\n]/);
  const end = sentenceEnd > 0 && sentenceEnd < maxLen ? sentenceEnd + 1 : maxLen;
  const truncated = cleaned.slice(0, end);
  return truncated.length < cleaned.length ? truncated.trimEnd() + '\u2026' : truncated;
}
