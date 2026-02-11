import { useMemo } from 'react';

// AI Master project path marker
const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

// Type definitions
interface Project {
  path?: string;
  projectPath?: string;
  fullPath?: string;
  displayName?: string;
  isVirtual?: boolean;
}

interface ProjectDisplay {
  isAIMaster: boolean;
  displayName: string;
}

type TranslationFunction = (key: string, params?: Record<string, any>) => string;

/**
 * Check if project is AI Master
 */
export const isAIMasterProject = (project: Project): boolean => {
  const path = project.path || project.projectPath || project.fullPath || '';
  if (path.includes(AI_MASTER_PATH_MARKER)) return true;
  if (project.isVirtual && project.displayName === 'AI Master') return true;
  return false;
};

/**
 * Format time ago helper
 */
export const formatTimeAgo = (
  dateString: string,
  currentTime: number,
  t?: TranslationFunction
): string => {
  const date = new Date(dateString);
  const now = currentTime;

  if (isNaN(date.getTime())) {
    return t ? t('status.unknown') : 'Unknown';
  }

  const diffInMs = now - date.getTime();
  const diffInSeconds = Math.floor(diffInMs / 1000);
  const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
  const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

  if (diffInSeconds < 60) return t ? t('time.justNow') : 'Just now';
  if (diffInMinutes === 1) return t ? t('time.oneMinuteAgo') : '1 min ago';
  if (diffInMinutes < 60)
    return t ? t('time.minutesAgo', { count: diffInMinutes }) : `${diffInMinutes} mins ago`;
  if (diffInHours === 1) return t ? t('time.oneHourAgo') : '1 hour ago';
  if (diffInHours < 24)
    return t ? t('time.hoursAgo', { count: diffInHours }) : `${diffInHours} hours ago`;
  if (diffInDays === 1) return t ? t('time.oneDayAgo') : '1 day ago';
  if (diffInDays < 7)
    return t ? t('time.daysAgo', { count: diffInDays }) : `${diffInDays} days ago`;
  return date.toLocaleDateString();
};

/**
 * Custom hook for project display utilities
 */
export const useProjectDisplay = (project: Project): ProjectDisplay => {
  const isAIMaster = useMemo(() => isAIMasterProject(project), [project]);
  const displayName = useMemo(
    () => (isAIMaster ? 'AI Master' : project.displayName || ''),
    [isAIMaster, project.displayName]
  );

  return {
    isAIMaster,
    displayName,
  };
};
