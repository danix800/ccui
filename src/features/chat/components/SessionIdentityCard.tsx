import React, { useState } from 'react';

import type { SessionIdentity } from '@/utils/sessionIdentityParser';

interface SessionIdentityCardProps {
  identity: SessionIdentity;
}

function truncateId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}...${id.slice(-4)}`;
}

const SessionIdentityCard: React.FC<SessionIdentityCardProps> = ({ identity }) => {
  const [expanded, setExpanded] = useState(false);

  const styleMap = {
    parent: {
      closed:
        'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-300',
      expanded: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700',
      border: 'border-blue-200 dark:border-blue-700',
      label: 'Parent',
      icon: '🔗',
    },
    child: {
      closed:
        'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300',
      expanded: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-700',
      border: 'border-emerald-200 dark:border-emerald-700',
      label: 'From',
      icon: '↩',
    },
    master: {
      closed:
        'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-300',
      expanded: 'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-700',
      border: 'border-purple-200 dark:border-purple-700',
      label: 'Master',
      icon: '👑',
    },
  };

  const s = styleMap[identity.type];

  return (
    <div className={`my-1.5 rounded-lg border text-xs font-mono ${s.expanded}`}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ${s.closed} hover:opacity-80 transition-opacity cursor-pointer`}
      >
        <span className="shrink-0">{s.icon}</span>
        <span className="font-semibold shrink-0">{s.label}:</span>
        <span className="truncate">{truncateId(identity.sessionId)}</span>
        <span className="ml-auto shrink-0 text-[10px] opacity-60">{expanded ? '▼' : '▶'}</span>
      </button>

      {expanded && (
        <div className={`px-3 py-2 border-t ${s.border}`}>
          <div className="flex flex-col gap-1 text-gray-600 dark:text-gray-400">
            <div className="flex gap-2">
              <span className="shrink-0 text-gray-400 dark:text-gray-500">Session:</span>
              <span className="break-all">{identity.sessionId}</span>
            </div>
            <div className="flex gap-2">
              <span className="shrink-0 text-gray-400 dark:text-gray-500">Project:</span>
              <span className="break-all">{identity.projectPath}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SessionIdentityCard;
