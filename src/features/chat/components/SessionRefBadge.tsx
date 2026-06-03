import React from 'react';

interface SessionRefBadgeProps {
  title: string;
  projectPath: string;
  appSessionId: string;
  onNavigate?: (projectPath: string, appSessionId: string) => void;
}

function projectLabel(projectPath: string): string {
  const m = projectPath.match(/^(.*)\/\.worktrees\/([^/]+)$/);
  if (m) {
    const parent = m[1].split('/').pop() ?? m[1];
    return `${parent}/${m[2]}`;
  }
  return projectPath.split('/').pop() ?? projectPath;
}

const BADGE_CLASS =
  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 align-baseline';

const SessionRefBadge: React.FC<SessionRefBadgeProps> = ({
  title,
  projectPath,
  appSessionId,
  onNavigate,
}) => {
  const label = projectLabel(projectPath);
  const content = (
    <>
      <span aria-hidden="true">📁</span>
      <span className="opacity-75">{label}</span>
      <span className="opacity-50">·</span>
      <span>{title}</span>
    </>
  );

  if (!onNavigate) {
    return <span className={BADGE_CLASS}>{content}</span>;
  }

  return (
    <button
      type="button"
      className={`${BADGE_CLASS} hover:bg-purple-200 dark:hover:bg-purple-800/60 cursor-pointer`}
      title={`${projectPath} · ${appSessionId}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onNavigate(projectPath, appSessionId);
      }}
    >
      {content}
    </button>
  );
};

export default SessionRefBadge;
