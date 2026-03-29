import React, { useState } from 'react';

import type { SessionIdentity } from '@/utils/sessionIdentityParser';

interface SessionIdentityCardProps {
  identity: SessionIdentity;
  variant?: 'default' | 'bubble';
}

function truncateId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}...${id.slice(-4)}`;
}

const SessionIdentityCard: React.FC<SessionIdentityCardProps> = ({
  identity,
  variant = 'default',
}) => {
  const [expanded, setExpanded] = useState(false);

  const isParent = identity.type === 'parent';
  const isBubble = variant === 'bubble';

  const colorClosed = isBubble
    ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
    : isParent
      ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-300'
      : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300';

  const colorExpanded = isBubble
    ? 'bg-white/15 border-white/25'
    : isParent
      ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700'
      : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-700';

  const borderDivider = isBubble
    ? 'border-white/25'
    : isParent
      ? 'border-blue-200 dark:border-blue-700'
      : 'border-emerald-200 dark:border-emerald-700';

  const labelText = isParent ? 'Parent' : 'From';
  const icon = isParent ? '🔗' : '↩';

  return (
    <div className={`my-1.5 rounded-lg border text-xs font-mono ${colorExpanded}`}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ${colorClosed} transition-opacity cursor-pointer`}
      >
        <span className="shrink-0">{icon}</span>
        <span className="font-semibold shrink-0">{labelText}:</span>
        <span className="truncate">{truncateId(identity.sessionId)}</span>
        <span className="ml-auto shrink-0 text-[10px] opacity-60">{expanded ? '▼' : '▶'}</span>
      </button>

      {expanded && (
        <div className={`px-3 py-2 border-t ${borderDivider}`}>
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
