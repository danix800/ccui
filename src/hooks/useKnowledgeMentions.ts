import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';
import type React from 'react';

interface UseKnowledgeMentionsReturn {
  showKnowledgeDropdown: boolean;
  filteredEntries: KnowledgeEntry[];
  selectedIndex: number;
  hashPosition: number;
  knowledgeMentions: Array<{ label: string; entryId: string }>;
  knowledgeMentionRegex: RegExp | null;
  knowledgeMentionSet: Set<string>;
  setShowKnowledgeDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>;
  addMention: (entry: { id: string; content: string }) => string;
}

export function useKnowledgeMentions(
  input: string,
  cursorPosition: number
): UseKnowledgeMentionsReturn {
  const [showKnowledgeDropdown, setShowKnowledgeDropdown] = useState(false);
  const [filteredEntries, setFilteredEntries] = useState<KnowledgeEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [hashPosition, setHashPosition] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  // Detect # and search
  useEffect(() => {
    const textBeforeCursor = input.slice(0, cursorPosition);
    const lastHash = textBeforeCursor.lastIndexOf('#');

    if (lastHash !== -1) {
      const textAfterHash = textBeforeCursor.slice(lastHash + 1);
      // Must have at least 1 char after # and no spaces
      if (textAfterHash.length >= 1 && !textAfterHash.includes(' ')) {
        setHashPosition(lastHash);

        // Debounce API call
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
          try {
            const res = await authenticatedFetch(
              `/api/internal/knowledge?q=${encodeURIComponent(textAfterHash)}&limit=8`
            );
            if (res.ok) {
              const data = await res.json();
              setFilteredEntries(data.entries ?? []);
              setShowKnowledgeDropdown(true);
              setSelectedIndex(-1);
            }
          } catch {
            setShowKnowledgeDropdown(false);
          }
        }, 300);
        return;
      }
    }

    setShowKnowledgeDropdown(false);
    setHashPosition(-1);
  }, [input, cursorPosition]);

  // Extract existing mentions from input
  const knowledgeMentions = useMemo(() => {
    const regex = /#\[([^\]]*)\]\(([a-f0-9-]+)\)/g;
    const mentions: Array<{ label: string; entryId: string }> = [];
    let match;
    while ((match = regex.exec(input)) !== null) {
      mentions.push({ label: match[1], entryId: match[2] });
    }
    return mentions;
  }, [input]);

  const knowledgeMentionRegex = useMemo(() => {
    if (knowledgeMentions.length === 0) return null;
    return /(#\[[^\]]*\]\([a-f0-9-]+\))/g;
  }, [knowledgeMentions]);

  const knowledgeMentionSet = useMemo(
    () => new Set(knowledgeMentions.map((m) => `#[${m.label}](${m.entryId})`)),
    [knowledgeMentions]
  );

  const addMention = useCallback((entry: { id: string; content: string }): string => {
    const label = entry.content.slice(0, 20) + (entry.content.length > 20 ? '...' : '');
    return `#[${label}](${entry.id})`;
  }, []);

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return {
    showKnowledgeDropdown,
    filteredEntries,
    selectedIndex,
    hashPosition,
    knowledgeMentions,
    knowledgeMentionRegex,
    knowledgeMentionSet,
    setShowKnowledgeDropdown,
    setSelectedIndex,
    addMention,
  };
}
