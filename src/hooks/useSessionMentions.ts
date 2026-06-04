import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type React from 'react';

const log = createLogger('useSessionMentions');

export interface SessionPickerItem {
  id: string;
  summary: string;
  projectPath: string;
  projectName: string;
  lastActivity: string;
  provider: string;
  lastUserMessage: string | null;
  branch: string | null;
}

export interface SessionMentionRef {
  label: string;
  projectPath: string;
  appSessionId: string;
}

interface UseSessionMentionsOptions {
  currentProjectPath: string;
  excludeIds?: string[];
}

interface UseSessionMentionsReturn {
  showSessionDropdown: boolean;
  filteredSessions: SessionPickerItem[];
  selectedIndex: number;
  starPosition: number;
  sessionMentions: SessionMentionRef[];
  sessionMentionRegex: RegExp | null;
  sessionMentionSet: Set<string>;
  setShowSessionDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>;
  addMention: (session: { id: string; projectPath: string; title: string }) => string;
}

const SESSION_MENTION_RE = /\*\[([^\]]+)\]\(([^)]+)::(app-[a-zA-Z0-9-]+)\)/g;

export function useSessionMentions(
  input: string,
  cursorPosition: number,
  options: UseSessionMentionsOptions
): UseSessionMentionsReturn {
  const { currentProjectPath, excludeIds } = options;
  const [showSessionDropdown, setShowSessionDropdown] = useState(false);
  const [filteredSessions, setFilteredSessions] = useState<SessionPickerItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [starPosition, setStarPosition] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const excludeKey = (excludeIds ?? []).join(',');

  // Detect `*` and search.
  useEffect(() => {
    const textBeforeCursor = input.slice(0, cursorPosition);
    const lastStar = textBeforeCursor.lastIndexOf('*');

    if (lastStar !== -1) {
      const textAfterStar = textBeforeCursor.slice(lastStar + 1);
      // Open immediately with no query, keep open while no whitespace.
      if (!/[\s\n]/.test(textAfterStar)) {
        setStarPosition(lastStar);

        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
          const params = new URLSearchParams();
          params.set('q', textAfterStar);
          if (currentProjectPath) params.set('projectPath', currentProjectPath);
          if (excludeKey) params.set('excludeIds', excludeKey);

          try {
            const res = await authenticatedFetch(
              `/api/internal/knowledge/session-links/search?${params.toString()}`
            );
            if (res.ok) {
              const data = (await res.json()) as { sessions: SessionPickerItem[] };
              setFilteredSessions(data.sessions ?? []);
              setShowSessionDropdown(true);
              setSelectedIndex(-1);
            } else {
              setShowSessionDropdown(false);
            }
          } catch (err) {
            log.warn('session search failed', { err });
            setShowSessionDropdown(false);
          }
        }, 300);
        return;
      }
    }

    setShowSessionDropdown(false);
    setStarPosition(-1);
  }, [input, cursorPosition, currentProjectPath, excludeKey]);

  const sessionMentions = useMemo(() => {
    const refs: SessionMentionRef[] = [];
    SESSION_MENTION_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SESSION_MENTION_RE.exec(input)) !== null) {
      refs.push({ label: match[1], projectPath: match[2], appSessionId: match[3] });
    }
    return refs;
  }, [input]);

  const sessionMentionRegex = useMemo(() => {
    if (sessionMentions.length === 0) return null;
    return /(\*\[[^\]]+\]\([^)]+::app-[a-zA-Z0-9-]+\))/g;
  }, [sessionMentions]);

  const sessionMentionSet = useMemo(
    () => new Set(sessionMentions.map((m) => `*[${m.label}](${m.projectPath}::${m.appSessionId})`)),
    [sessionMentions]
  );

  const addMention = useCallback(
    (session: { id: string; projectPath: string; title: string }): string => {
      const safeTitle = session.title.replace(/[\r\n[\]]+/g, ' ').trim();
      const label = safeTitle.length > 20 ? `${safeTitle.slice(0, 20)}...` : safeTitle;
      return `*[${label}](${session.projectPath}::${session.id})`;
    },
    []
  );

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );

  return {
    showSessionDropdown,
    filteredSessions,
    selectedIndex,
    starPosition,
    sessionMentions,
    sessionMentionRegex,
    sessionMentionSet,
    setShowSessionDropdown,
    setSelectedIndex,
    addMention,
  };
}
