import React from 'react';

import { cn } from '@/utils/twUtils';

import type { GitStatus } from '@shared/models/core/project';

interface GitStatusMarkersProps {
  gitStatus?: GitStatus;
  isGitRepo?: boolean;
}

const markerConfig = [
  {
    key: 'U' as const,
    label: 'U',
    color: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  },
  { key: 'M' as const, label: 'M', color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  { key: 'A' as const, label: 'A', color: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' },
  { key: 'D' as const, label: 'D', color: 'bg-red-500/15 text-red-600 dark:text-red-400' },
] as const;

const GitStatusMarkers: React.FC<GitStatusMarkersProps> = ({ gitStatus, isGitRepo }) => {
  // Non-git project: show N/A badge
  if (isGitRepo === false) {
    return (
      <span className="inline-flex items-center ml-1.5 flex-shrink-0">
        <span className="inline-flex items-center justify-center rounded px-1 text-[10px] font-medium leading-4 bg-muted text-muted-foreground/60">
          N/A
        </span>
      </span>
    );
  }

  if (!gitStatus) return null;

  return (
    <span className="inline-flex items-center gap-0.5 ml-1.5 flex-shrink-0">
      {markerConfig.map(
        ({ key, label, color }) =>
          gitStatus[key] && (
            <span
              key={key}
              className={cn(
                'inline-flex items-center justify-center rounded px-1 text-[10px] font-semibold leading-4',
                color
              )}
            >
              {label}
            </span>
          )
      )}
    </span>
  );
};

export default GitStatusMarkers;
