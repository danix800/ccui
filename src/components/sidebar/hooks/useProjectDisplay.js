import { useMemo } from 'react';

// AI Master project path marker
const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

/**
 * Check if project is AI Master
 * @param {Object} project - The project object
 * @returns {boolean} Whether the project is an AI Master project
 */
export const isAIMasterProject = (project) => {
  const path = project.path || project.projectPath || project.fullPath || '';
  if (path.includes(AI_MASTER_PATH_MARKER)) return true;
  if (project.isVirtual && project.displayName === 'AI Master') return true;
  return false;
};

/**
 * Format time ago helper
 * @param {string} dateString - Date string to format
 * @param {number} currentTime - Current timestamp
 * @param {Function} t - Translation function
 * @returns {string} Formatted time ago string
 */
export const formatTimeAgo = (dateString, currentTime, t) => {
  const date = new Date(dateString);
  const now = currentTime;

  if (isNaN(date.getTime())) {
    return t ? t('status.unknown') : 'Unknown';
  }

  const diffInMs = now - date;
  const diffInSeconds = Math.floor(diffInMs / 1000);
  const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
  const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

  if (diffInSeconds < 60) return t ? t('time.justNow') : 'Just now';
  if (diffInMinutes === 1) return t ? t('time.oneMinuteAgo') : '1 min ago';
  if (diffInMinutes < 60) return t ? t('time.minutesAgo', { count: diffInMinutes }) : `${diffInMinutes} mins ago`;
  if (diffInHours === 1) return t ? t('time.oneHourAgo') : '1 hour ago';
  if (diffInHours < 24) return t ? t('time.hoursAgo', { count: diffInHours }) : `${diffInHours} hours ago`;
  if (diffInDays === 1) return t ? t('time.oneDayAgo') : '1 day ago';
  if (diffInDays < 7) return t ? t('time.daysAgo', { count: diffInDays }) : `${diffInDays} days ago`;
  return date.toLocaleDateString();
};

/**
 * Custom hook for project display utilities
 * @param {Object} project - The project object
 * @returns {Object} Project display utilities
 */
export const useProjectDisplay = (project) => {
  const isAIMaster = useMemo(() => isAIMasterProject(project), [project]);
  const displayName = useMemo(() =>
    isAIMaster ? 'AI Master' : project.displayName,
    [isAIMaster, project.displayName]
  );

  return {
    isAIMaster,
    displayName
  };
};