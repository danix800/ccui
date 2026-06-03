import React from 'react';
import { useTranslation } from 'react-i18next';

import { formatRelativeTime } from '@/utils/fileUtils';

import type { SessionPickerItem } from '@/hooks/useSessionMentions';

interface SessionMentionDropdownProps {
  sessions: SessionPickerItem[];
  selectedIndex: number;
  onSelect: (session: SessionPickerItem) => void;
  onHover: (index: number) => void;
}

const SHORT_ID_LEN = 'app-XXXXXXXX'.length; // 12

/** Strip leading `app-` then take first 8 hex-ish chars. */
function shortId(appSessionId: string): string {
  return appSessionId.slice(0, SHORT_ID_LEN);
}

/** Convert a project path into a short, human label. */
function projectLabel(projectPath: string): string {
  const m = projectPath.match(/^(.*)\/\.worktrees\/([^/]+)$/);
  if (m) {
    const parent = m[1].split('/').pop() ?? m[1];
    return `${parent}/${m[2]}`;
  }
  return projectPath.split('/').pop() ?? projectPath;
}

function title(s: SessionPickerItem): string {
  const t = s.lastUserMessage?.trim() || s.summary?.trim();
  if (!t) return '(无标题)';
  return t.length > 60 ? `${t.slice(0, 60)}...` : t;
}

const SessionMentionDropdown: React.FC<SessionMentionDropdownProps> = ({
  sessions,
  selectedIndex,
  onSelect,
  onHover,
}) => {
  const { t } = useTranslation();

  if (sessions.length === 0) {
    return (
      <div className="absolute bottom-full mb-1 left-0 w-[28rem] max-w-[90vw] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg px-3 py-2 text-sm text-gray-500">
        无匹配会话
      </div>
    );
  }

  return (
    <div
      role="listbox"
      className="absolute bottom-full mb-1 left-0 w-[28rem] max-w-[90vw] max-h-72 overflow-y-auto rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg"
    >
      {sessions.map((s, i) => {
        const selected = i === selectedIndex;
        const label = projectLabel(s.projectPath);
        const branchSeg = s.branch ? ` · ${s.branch}` : '';
        const time = formatRelativeTime(s.lastActivity, t as never);

        return (
          <button
            type="button"
            key={s.id}
            data-session-item
            data-selected={selected ? 'true' : 'false'}
            onClick={() => onSelect(s)}
            onMouseEnter={() => onHover(i)}
            className={`w-full text-left px-3 py-2 border-b border-gray-100 dark:border-gray-700 last:border-b-0 ${
              selected
                ? 'bg-purple-50 dark:bg-purple-900/30'
                : 'hover:bg-gray-50 dark:hover:bg-gray-700/40'
            }`}
          >
            <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{title(s)}</div>
            <div className="flex items-center justify-between mt-0.5">
              <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                📁 {label}
                {branchSeg}
                {' · '}
                {time}
              </div>
              <div className="text-[10px] font-mono text-gray-400 dark:text-gray-500 shrink-0 ml-2">
                {shortId(s.id)}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default SessionMentionDropdown;
