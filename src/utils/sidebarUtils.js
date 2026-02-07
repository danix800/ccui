// Utility functions for Sidebar component

// AI Master 项目路径标识
export const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

// 检测是否为 AI Master 项目
export const isAIMasterProject = (project) => {
  // Check by path
  const path = project.path || project.projectPath || project.fullPath || '';
  if (path.includes(AI_MASTER_PATH_MARKER)) return true;
  // Check by virtual flag and name
  if (project.isVirtual && project.displayName === 'AI Master') return true;
  return false;
};

// Move formatTimeAgo outside component to avoid recreation on every render
export const formatTimeAgo = (dateString, currentTime, t) => {
  const date = new Date(dateString);
  const now = currentTime;

  // Check if date is valid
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

// Helper function to get all sessions for a project (initial + additional)
export const getAllSessions = (project, additionalSessions) => {
  // Combine Claude, Cursor, and Codex sessions; Sidebar will display icon per row
  // Deduplicate Claude sessions by id (additionalSessions may overlap with project.sessions)
  const initialSessions = project.sessions || [];
  const additionalSessionsList = additionalSessions[project.name] || [];
  const seenIds = new Set(initialSessions.map(s => s.id));
  const uniqueAdditional = additionalSessionsList.filter(s => !seenIds.has(s.id));
  const claudeSessions = [...initialSessions, ...uniqueAdditional].map(s => ({ ...s, __provider: 'claude' }));

  const cursorSessions = (project.cursorSessions || []).map(s => ({ ...s, __provider: 'cursor' }));
  const codexSessions = (project.codexSessions || []).map(s => ({ ...s, __provider: 'codex' }));
  // Sort by most recent activity/date
  const normalizeDate = (s) => {
    if (s.__provider === 'cursor') return new Date(s.createdAt);
    if (s.__provider === 'codex') return new Date(s.createdAt || s.lastActivity);
    return new Date(s.lastActivity);
  };
  return [...claudeSessions, ...cursorSessions, ...codexSessions].sort((a, b) => normalizeDate(b) - normalizeDate(a));
};

// Helper function to get the last activity date for a project
export const getProjectLastActivity = (project, additionalSessions) => {
  const allSessions = getAllSessions(project, additionalSessions);
  if (allSessions.length === 0) {
    return new Date(0); // Return epoch date for projects with no sessions
  }

  // Find the most recent session activity
  const mostRecentDate = allSessions.reduce((latest, session) => {
    const sessionDate = new Date(session.lastActivity);
    return sessionDate > latest ? sessionDate : latest;
  }, new Date(0));

  return mostRecentDate;
};

// Combined sorting: AI Master first, then starred projects, then by selected order
export const sortProjects = (projects, projectSortOrder, isProjectStarred, additionalSessions) => {
  return [...projects].sort((a, b) => {
    const aIsAIMaster = isAIMasterProject(a);
    const bIsAIMaster = isAIMasterProject(b);

    // AI Master always first
    if (aIsAIMaster && !bIsAIMaster) return -1;
    if (!aIsAIMaster && bIsAIMaster) return 1;

    const aStarred = isProjectStarred(a.name);
    const bStarred = isProjectStarred(b.name);

    // Then sort by starred status
    if (aStarred && !bStarred) return -1;
    if (!aStarred && bStarred) return 1;

    // For projects with same starred status, sort by selected order
    if (projectSortOrder === 'date') {
      // Sort by most recent activity (descending)
      return getProjectLastActivity(b, additionalSessions) - getProjectLastActivity(a, additionalSessions);
    } else {
      // Sort by display name (user-defined) or fallback to name (ascending)
      const nameA = a.displayName || a.name;
      const nameB = b.displayName || b.name;
      return nameA.localeCompare(nameB);
    }
  });
};

// Filter projects based on search input
export const filterProjects = (projects, searchFilter) => {
  if (!searchFilter.trim()) return projects;

  const searchLower = searchFilter.toLowerCase();

  return projects.filter(project => {
    const displayName = (project.displayName || project.name).toLowerCase();
    const projectName = project.name.toLowerCase();

    // Search in both display name and actual project name/path
    return displayName.includes(searchLower) || projectName.includes(searchLower);
  });
};

// Touch handler to prevent double-tap issues on iPad (only for buttons, not scroll areas)
export const createTouchHandler = (callback) => {
  return (e) => {
    // Only prevent default for buttons/clickable elements, not scrollable areas
    if (e.target.closest('.overflow-y-auto') || e.target.closest('[data-scroll-container]')) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    callback();
  };
};