import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { ScrollArea } from './ui/scroll-area';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { useTranslation } from 'react-i18next';

import { FolderOpen, Folder, Plus, MessageSquare, Clock, ChevronDown, ChevronRight, Edit3, Check, X, Trash2, Settings, FolderPlus, RefreshCw, Sparkles, Edit2, Star, Search, AlertTriangle, Brain } from 'lucide-react';
import { cn } from '../lib/utils';
import ClaudeLogo from './ClaudeLogo';
import CursorLogo from './CursorLogo.jsx';
import CodexLogo from './CodexLogo.jsx';
import TaskIndicator from './TaskIndicator';
import SessionStatusIndicator from './SessionStatusIndicator';
import ProjectCreationWizard from './ProjectCreationWizard';
import { api } from '../utils/api';
import { useTaskMaster } from '../contexts/TaskMasterContext';
import { useTasksSettings } from '../contexts/TasksSettingsContext';

// Sidebar components
import DeleteConfirmationModal from './sidebar/DeleteConfirmationModal';
import ProjectContextMenu from './sidebar/ProjectContextMenu';
import CopyToast from './sidebar/CopyToast';
import SessionDeleteConfirmationModal from './sidebar/SessionDeleteConfirmationModal';
import DeleteAllSessionsConfirmationModal from './sidebar/DeleteAllSessionsConfirmationModal';
import SearchFilter from './sidebar/SearchFilter';
import VersionUpdateNotification from './sidebar/VersionUpdateNotification';
import ProjectItem from './sidebar/ProjectItem';

// AI Master 项目路径标识
const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

// 检测是否为 AI Master 项目
const isAIMasterProject = (project) => {
  // Check by path
  const path = project.path || project.projectPath || project.fullPath || '';
  if (path.includes(AI_MASTER_PATH_MARKER)) return true;
  // Check by virtual flag and name
  if (project.isVirtual && project.displayName === 'AI Master') return true;
  return false;
};

// Move formatTimeAgo outside component to avoid recreation on every render
const formatTimeAgo = (dateString, currentTime, t) => {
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

function Sidebar({
  projects,
  selectedProject,
  selectedSession,
  onProjectSelect,
  onSessionSelect,
  onNewSession,
  onSessionDelete,
  onProjectDelete,
  isLoading,
  loadingProgress,
  onRefresh,
  onShowSettings,
  updateAvailable,
  latestVersion,
  currentVersion,
  releaseInfo,
  onShowVersionModal,
  isPWA,
  isMobile,
  onToggleSidebar
}) {
  const { t } = useTranslation('sidebar');
  const [expandedProjects, setExpandedProjects] = useState(new Set());
  const [editingProject, setEditingProject] = useState(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [editingName, setEditingName] = useState('');
  const [loadingSessions, setLoadingSessions] = useState({});
  const [additionalSessions, setAdditionalSessions] = useState({});
  const [initialSessionsLoaded, setInitialSessionsLoaded] = useState(new Set());
  const [currentTime, setCurrentTime] = useState(new Date());
  const [projectSortOrder, setProjectSortOrder] = useState('name');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [editingSession, setEditingSession] = useState(null);
  const [editingSessionName, setEditingSessionName] = useState('');
  const [generatingSummary, setGeneratingSummary] = useState({});
  const [searchFilter, setSearchFilter] = useState('');
  const [deletingProjects, setDeletingProjects] = useState(new Set());
  const [deleteConfirmation, setDeleteConfirmation] = useState(null); // { project, sessionCount }
  const [sessionDeleteConfirmation, setSessionDeleteConfirmation] = useState(null); // { projectName, sessionId, sessionTitle, provider }
  const [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation] = useState(null); // { project, sessionCount }
  const [activeSessions, setActiveSessions] = useState({}); // { sessionId: { status, projectPath } }

  // Context menu state
  const [contextMenu, setContextMenu] = useState(null); // { project, x, y }
  const [copyToast, setCopyToast] = useState(null); // { message } - for copy feedback

  // TaskMaster context
  const { setCurrentProject, mcpServerStatus } = useTaskMaster();
  const { tasksEnabled } = useTasksSettings();

  
  // Starred projects state - persisted in localStorage
  const [starredProjects, setStarredProjects] = useState(() => {
    try {
      const saved = localStorage.getItem('starredProjects');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch (error) {
      console.error('Error loading starred projects:', error);
      return new Set();
    }
  });

  // Touch handler to prevent double-tap issues on iPad (only for buttons, not scroll areas)
  const handleTouchClick = (callback) => {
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

  // Auto-update timestamps every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000); // Update every 60 seconds

    return () => clearInterval(timer);
  }, []);

  // Fetch active sessions status periodically
  useEffect(() => {
    const fetchActiveSessions = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId for quick lookup
          const sessionsMap = {};
          data.sessions.forEach(session => {
            if (session.sessionId) {
              sessionsMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity
              };
            }
          });
          setActiveSessions(sessionsMap);
        }
      } catch (error) {
        console.error('Error fetching active sessions:', error);
      }
    };

    // Fetch immediately and then every 2 seconds
    fetchActiveSessions();
    const timer = setInterval(fetchActiveSessions, 2000);

    return () => clearInterval(timer);
  }, []);

  // Ref to track previous project names for stable comparison
  const prevProjectNamesRef = useRef(null);

  // Clear additional sessions when projects list changes (e.g., after refresh)
  useEffect(() => {
    // Create a stable identifier for current projects
    const currentProjectNames = projects.map(p => p.name).sort().join(',');

    // Only reset if projects actually changed (not just reference)
    if (prevProjectNamesRef.current !== null && prevProjectNamesRef.current !== currentProjectNames) {
      setAdditionalSessions({});
      setInitialSessionsLoaded(new Set());
    }

    prevProjectNamesRef.current = currentProjectNames;
  }, [projects]);

  // Auto-expand project folder when a session is selected
  useEffect(() => {
    if (selectedSession && selectedProject) {
      setExpandedProjects(prev => {
        // Only create a new Set if the project is not already expanded
        if (prev.has(selectedProject.name)) {
          return prev; // Return same reference to avoid re-render
        }
        return new Set([...prev, selectedProject.name]);
      });
    }
  }, [selectedSession?.id, selectedProject?.name]); // Use stable properties instead of objects

  // Mark sessions as loaded when projects come in
  useEffect(() => {
    if (projects.length > 0 && !isLoading) {
      setInitialSessionsLoaded(prev => {
        // Build list of project names that should be marked as loaded
        const projectNamesToAdd = [];
        projects.forEach(project => {
          if (project.sessions && project.sessions.length >= 0 && !prev.has(project.name)) {
            projectNamesToAdd.push(project.name);
          }
        });

        // Only create new Set if there are new projects to add
        if (projectNamesToAdd.length === 0) {
          return prev; // Return same reference to avoid re-render
        }

        const newLoaded = new Set(prev);
        projectNamesToAdd.forEach(name => newLoaded.add(name));
        return newLoaded;
      });
    }
  }, [projects, isLoading]);

  // Load project sort order from settings
  useEffect(() => {
    const loadSortOrder = () => {
      try {
        const savedSettings = localStorage.getItem('claude-settings');
        if (savedSettings) {
          const settings = JSON.parse(savedSettings);
          setProjectSortOrder(settings.projectSortOrder || 'name');
        }
      } catch (error) {
        console.error('Error loading sort order:', error);
      }
    };

    // Load initially
    loadSortOrder();

    // Listen for storage changes
    const handleStorageChange = (e) => {
      if (e.key === 'claude-settings') {
        loadSortOrder();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    
    // Also check periodically when component is focused (for same-tab changes)
    const checkInterval = setInterval(() => {
      if (document.hasFocus()) {
        loadSortOrder();
      }
    }, 1000);
    
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      clearInterval(checkInterval);
    };
  }, []);


  const toggleProject = (projectName) => {
    const newExpanded = new Set();
    // If clicking the already-expanded project, collapse it (newExpanded stays empty)
    // If clicking a different project, expand only that one
    if (!expandedProjects.has(projectName)) {
      newExpanded.add(projectName);
    }
    setExpandedProjects(newExpanded);
  };

  // Wrapper to attach project context when session is clicked
  const handleSessionClick = (session, projectName) => {
    // If the session has a completed/failed status, acknowledge it to clear the indicator
    const sessionStatus = activeSessions[session.id];
    if (sessionStatus && (sessionStatus.status === 'completed' || sessionStatus.status === 'failed')) {
      // Call API to acknowledge and remove from active sessions
      api.acknowledgeSession(session.id).catch(err => {
        console.error('Error acknowledging session:', err);
      });
      // Optimistically remove from local state
      setActiveSessions(prev => {
        const updated = { ...prev };
        delete updated[session.id];
        return updated;
      });
    }
    onSessionSelect({ ...session, __projectName: projectName });
  };

  // Starred projects utility functions
  const toggleStarProject = (projectName) => {
    const newStarred = new Set(starredProjects);
    if (newStarred.has(projectName)) {
      newStarred.delete(projectName);
    } else {
      newStarred.add(projectName);
    }
    setStarredProjects(newStarred);
    
    // Persist to localStorage
    try {
      localStorage.setItem('starredProjects', JSON.stringify([...newStarred]));
    } catch (error) {
      console.error('Error saving starred projects:', error);
    }
  };

  const isProjectStarred = (projectName) => {
    return starredProjects.has(projectName);
  };

  // Context menu handlers
  const handleContextMenu = (e, project) => {
    e.preventDefault();
    e.stopPropagation();
    // Don't show context menu for AI Master projects
    if (isAIMasterProject(project)) return;
    setContextMenu({
      project,
      x: e.clientX,
      y: e.clientY
    });
  };

  const closeContextMenu = () => {
    setContextMenu(null);
  };

  // Close context menu when clicking outside
  useEffect(() => {
    if (contextMenu) {
      const handleClickOutside = () => closeContextMenu();
      document.addEventListener('click', handleClickOutside);
      document.addEventListener('contextmenu', handleClickOutside);
      return () => {
        document.removeEventListener('click', handleClickOutside);
        document.removeEventListener('contextmenu', handleClickOutside);
      };
    }
  }, [contextMenu]);

  // Copy to clipboard with toast feedback
  const copyToClipboard = async (text, message) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast({ message });
      setTimeout(() => setCopyToast(null), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  // Context menu item handlers
  const handleContextMenuRename = (project) => {
    closeContextMenu();
    startEditing(project);
  };

  const handleContextMenuCopyName = (project) => {
    closeContextMenu();
    const name = project.displayName || project.name;
    copyToClipboard(name, t('messages.copiedName'));
  };

  const handleContextMenuCopyPath = (project) => {
    closeContextMenu();
    copyToClipboard(project.fullPath, t('messages.copiedPath'));
  };

  const handleContextMenuDelete = (project) => {
    closeContextMenu();
    deleteProject(project);
  };

  const handleContextMenuDeleteAllSessions = (project) => {
    closeContextMenu();
    const sessionCount = getAllSessions(project).length;
    setDeleteAllSessionsConfirmation({ project, sessionCount });
  };

  const confirmDeleteAllSessions = async () => {
    if (!deleteAllSessionsConfirmation) return;

    const { project } = deleteAllSessionsConfirmation;
    setDeleteAllSessionsConfirmation(null);

    try {
      const response = await api.deleteAllSessions(project.name);

      if (response.ok) {
        // Refresh projects to update the UI
        if (window.refreshProjects) {
          window.refreshProjects();
        }
      } else {
        const error = await response.json();
        console.error('Failed to delete all sessions');
        alert(error.error || t('messages.deleteAllSessionsFailed'));
      }
    } catch (error) {
      console.error('Error deleting all sessions:', error);
      alert(t('messages.deleteAllSessionsError'));
    }
  };

  // Helper function to get all sessions for a project (initial + additional)
  const getAllSessions = (project) => {
    // Combine Claude, Cursor, and Codex sessions; Sidebar will display icon per row
    const claudeSessions = [...(project.sessions || []), ...(additionalSessions[project.name] || [])].map(s => ({ ...s, __provider: 'claude' }));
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
  const getProjectLastActivity = (project) => {
    const allSessions = getAllSessions(project);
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
  const sortedProjects = [...projects].sort((a, b) => {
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
      return getProjectLastActivity(b) - getProjectLastActivity(a);
    } else {
      // Sort by display name (user-defined) or fallback to name (ascending)
      const nameA = a.displayName || a.name;
      const nameB = b.displayName || b.name;
      return nameA.localeCompare(nameB);
    }
  });

  const startEditing = (project) => {
    setEditingProject(project.name);
    setEditingName(project.displayName);
  };

  const cancelEditing = () => {
    setEditingProject(null);
    setEditingName('');
  };

  const saveProjectName = async (projectName) => {
    try {
      const response = await api.renameProject(projectName, editingName);

      if (response.ok) {
        // Refresh projects to get updated data
        if (window.refreshProjects) {
          window.refreshProjects();
        } else {
          window.location.reload();
        }
      } else {
        console.error('Failed to rename project');
      }
    } catch (error) {
      console.error('Error renaming project:', error);
    }
    
    setEditingProject(null);
    setEditingName('');
  };

  const showDeleteSessionConfirmation = (projectName, sessionId, sessionTitle, provider = 'claude') => {
    setSessionDeleteConfirmation({ projectName, sessionId, sessionTitle, provider });
  };

  const confirmDeleteSession = async () => {
    if (!sessionDeleteConfirmation) return;

    const { projectName, sessionId, provider } = sessionDeleteConfirmation;
    setSessionDeleteConfirmation(null);

    try {
      console.log('[Sidebar] Deleting session:', { projectName, sessionId, provider });

      // Call the appropriate API based on provider
      let response;
      if (provider === 'codex') {
        response = await api.deleteCodexSession(sessionId);
      } else {
        response = await api.deleteSession(projectName, sessionId);
      }

      console.log('[Sidebar] Delete response:', { ok: response.ok, status: response.status });

      if (response.ok) {
        console.log('[Sidebar] Session deleted successfully, calling callback');
        // Call parent callback if provided
        if (onSessionDelete) {
          onSessionDelete(sessionId);
        } else {
          console.warn('[Sidebar] No onSessionDelete callback provided');
        }
      } else {
        const errorText = await response.text();
        console.error('[Sidebar] Failed to delete session:', { status: response.status, error: errorText });
        alert(t('messages.deleteSessionFailed'));
      }
    } catch (error) {
      console.error('[Sidebar] Error deleting session:', error);
      alert(t('messages.deleteSessionError'));
    }
  };

  const deleteProject = (project) => {
    const sessionCount = getAllSessions(project).length;
    setDeleteConfirmation({ project, sessionCount });
  };

  const confirmDeleteProject = async () => {
    if (!deleteConfirmation) return;

    const { project, sessionCount } = deleteConfirmation;
    const isEmpty = sessionCount === 0;

    setDeleteConfirmation(null);
    setDeletingProjects(prev => new Set([...prev, project.name]));

    try {
      const response = await api.deleteProject(project.name, !isEmpty);

      if (response.ok) {
        if (onProjectDelete) {
          onProjectDelete(project.name);
        }
      } else {
        const error = await response.json();
        console.error('Failed to delete project');
        alert(error.error || t('messages.deleteProjectFailed'));
      }
    } catch (error) {
      console.error('Error deleting project:', error);
      alert(t('messages.deleteProjectError'));
    } finally {
      setDeletingProjects(prev => {
        const next = new Set(prev);
        next.delete(project.name);
        return next;
      });
    }
  };

  const createNewProject = async () => {
    if (!newProjectPath.trim()) {
      alert(t('messages.enterProjectPath'));
      return;
    }

    setCreatingProject(true);

    try {
      const response = await api.createProject(newProjectPath.trim());

      if (response.ok) {
        const result = await response.json();

        // Save the path to recent paths before clearing
        saveToRecentPaths(newProjectPath.trim());

        setShowNewProject(false);
        setNewProjectPath('');

        // Refresh projects to show the new one
        if (window.refreshProjects) {
          window.refreshProjects();
        } else {
          window.location.reload();
        }
      } else {
        const error = await response.json();
        alert(error.error || t('messages.createProjectFailed'));
      }
    } catch (error) {
      console.error('Error creating project:', error);
      alert(t('messages.createProjectError'));
    } finally {
      setCreatingProject(false);
    }
  };

  const cancelNewProject = () => {
    setShowNewProject(false);
    setNewProjectPath('');
  };

  const loadMoreSessions = async (project) => {
    // Check if we can load more sessions
    const canLoadMore = project.sessionMeta?.hasMore !== false;
    
    if (!canLoadMore || loadingSessions[project.name]) {
      return;
    }

    setLoadingSessions(prev => ({ ...prev, [project.name]: true }));

    try {
      const currentSessionCount = (project.sessions?.length || 0) + (additionalSessions[project.name]?.length || 0);
      const response = await api.sessions(project.name, 5, currentSessionCount);
      
      if (response.ok) {
        const result = await response.json();
        
        // Store additional sessions locally
        setAdditionalSessions(prev => ({
          ...prev,
          [project.name]: [
            ...(prev[project.name] || []),
            ...result.sessions
          ]
        }));
        
        // Update project metadata if needed
        if (result.hasMore === false) {
          // Mark that there are no more sessions to load
          project.sessionMeta = { ...project.sessionMeta, hasMore: false };
        }
      }
    } catch (error) {
      console.error('Error loading more sessions:', error);
    } finally {
      setLoadingSessions(prev => ({ ...prev, [project.name]: false }));
    }
  };

  // Filter projects based on search input
  const filteredProjects = sortedProjects.filter(project => {
    if (!searchFilter.trim()) return true;
    
    const searchLower = searchFilter.toLowerCase();
    const displayName = (project.displayName || project.name).toLowerCase();
    const projectName = project.name.toLowerCase();
    
    // Search in both display name and actual project name/path
    return displayName.includes(searchLower) || projectName.includes(searchLower);
  });

  // Enhanced project selection that updates both the main UI and TaskMaster context
  const handleProjectSelect = (project) => {
    // Call the original project select handler
    onProjectSelect(project);
    
    // Update TaskMaster context with the selected project
    setCurrentProject(project);
  };

  return (
    <>
      {/* Project Creation Wizard Modal - Rendered via Portal at document root for full-screen on mobile */}
      {showNewProject && ReactDOM.createPortal(
        <ProjectCreationWizard
          onClose={() => setShowNewProject(false)}
          onProjectCreated={(project) => {
            // Refresh projects list after creation
            if (window.refreshProjects) {
              window.refreshProjects();
            } else {
              window.location.reload();
            }
          }}
        />,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmationModal
        deleteConfirmation={deleteConfirmation}
        onCancel={() => setDeleteConfirmation(null)}
        onConfirm={confirmDeleteProject}
      />

      {/* Project Context Menu */}
      <ProjectContextMenu
        contextMenu={contextMenu}
        onRename={handleContextMenuRename}
        onCopyName={handleContextMenuCopyName}
        onCopyPath={handleContextMenuCopyPath}
        onDeleteAllSessions={handleContextMenuDeleteAllSessions}
        onDelete={handleContextMenuDelete}
        getAllSessions={getAllSessions}
      />

      {/* Copy Toast Notification */}
      <CopyToast copyToast={copyToast} />

      {/* Session Delete Confirmation Modal */}
      <SessionDeleteConfirmationModal
        sessionDeleteConfirmation={sessionDeleteConfirmation}
        onCancel={() => setSessionDeleteConfirmation(null)}
        onConfirm={confirmDeleteSession}
      />

      {/* Delete All Sessions Confirmation Modal */}
      <DeleteAllSessionsConfirmationModal
        deleteAllSessionsConfirmation={deleteAllSessionsConfirmation}
        onCancel={() => setDeleteAllSessionsConfirmation(null)}
        onConfirm={confirmDeleteAllSessions}
      />

      <div
        className="h-full flex flex-col bg-card md:select-none"
        style={isPWA && isMobile ? { paddingTop: '44px' } : {}}
      >
      {/* Header */}
      <div className="md:p-4 md:border-b md:border-border">
        {/* Desktop Header */}
        <div className="hidden md:flex items-center justify-between">
          {import.meta.env.VITE_IS_PLATFORM === 'true' ? (
            <a
              href="https://cloudcli.ai/dashboard"
              className="flex items-center gap-3 hover:opacity-80 transition-opacity group"
              title={t('tooltips.viewEnvironments')}
            >
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow">
                <MessageSquare className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-foreground">{t('app.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('app.subtitle')}</p>
              </div>
            </a>
          ) : (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-sm">
                <MessageSquare className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-foreground">{t('app.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('app.subtitle')}</p>
              </div>
            </div>
          )}
          {onToggleSidebar && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 px-0 hover:bg-accent transition-colors duration-200"
              onClick={onToggleSidebar}
              title={t('tooltips.hideSidebar')}
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
          )}
        </div>
        
        {/* Mobile Header */}
        <div
          className="md:hidden p-3 border-b border-border"
          style={isPWA && isMobile ? { paddingTop: '16px' } : {}}
        >
          <div className="flex items-center justify-between">
            {import.meta.env.VITE_IS_PLATFORM === 'true' ? (
              <a
                href="https://cloudcli.ai/dashboard"
                className="flex items-center gap-3 active:opacity-70 transition-opacity"
                title={t('tooltips.viewEnvironments')}
              >
                <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                  <MessageSquare className="w-4 h-4 text-primary-foreground" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-foreground">{t('app.title')}</h1>
                  <p className="text-sm text-muted-foreground">{t('projects.title')}</p>
                </div>
              </a>
            ) : (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                  <MessageSquare className="w-4 h-4 text-primary-foreground" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-foreground">{t('app.title')}</h1>
                  <p className="text-sm text-muted-foreground">{t('projects.title')}</p>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <button
                className="w-8 h-8 rounded-md bg-background border border-border flex items-center justify-center active:scale-95 transition-all duration-150"
                onClick={async () => {
                  setIsRefreshing(true);
                  try {
                    await onRefresh();
                  } finally {
                    setIsRefreshing(false);
                  }
                }}
                disabled={isRefreshing}
              >
                <RefreshCw className={`w-4 h-4 text-foreground ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                className="w-8 h-8 rounded-md bg-primary text-primary-foreground flex items-center justify-center active:scale-95 transition-all duration-150"
                onClick={() => setShowNewProject(true)}
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Action Buttons - Desktop only - Always show when not loading */}
      {!isLoading && !isMobile && (
        <div className="px-3 md:px-4 py-2 border-b border-border">
          <div className="flex gap-2">
            <Button
              variant="default"
              size="sm"
              className="flex-1 h-8 text-xs bg-primary hover:bg-primary/90 transition-all duration-200"
              onClick={() => setShowNewProject(true)}
              title={t('tooltips.createProject')}
            >
              <FolderPlus className="w-3.5 h-3.5 mr-1.5" />
              {t('projects.newProject')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 px-0 hover:bg-accent transition-colors duration-200 group"
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setIsRefreshing(false);
                }
              }}
              disabled={isRefreshing}
              title={t('tooltips.refresh')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''} group-hover:rotate-180 transition-transform duration-300`} />
            </Button>
          </div>
        </div>
      )}

      {/* Search Filter - Only show when there are projects */}
      {projects.length > 0 && !isLoading && (
        <SearchFilter searchFilter={searchFilter} onSearchChange={setSearchFilter} />
      )}
      
      {/* Projects List */}
      <ScrollArea className="flex-1 md:px-2 md:py-3 overflow-y-auto overscroll-contain">
        <div className="md:space-y-1 pb-safe-area-inset-bottom">
          {isLoading ? (
            <div className="text-center py-12 md:py-8 px-4">
              <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-4 md:mb-3">
                <div className="w-6 h-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
              </div>
              <h3 className="text-base font-medium text-foreground mb-2 md:mb-1">{t('projects.loadingProjects')}</h3>
              <p className="text-sm text-muted-foreground">
                {t('projects.fetchingProjects')}
              </p>
              {loadingProgress && loadingProgress.total > 0 ? (
                <div className="space-y-2">
                  <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-primary h-full transition-all duration-300 ease-out"
                      style={{ width: `${(loadingProgress.current / loadingProgress.total) * 100}%` }}
                    />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {loadingProgress.current}/{loadingProgress.total} {t('projects.projects')}
                  </p>
                  {loadingProgress.currentProject && (
                    <p className="text-xs text-muted-foreground/70 truncate max-w-[200px] mx-auto" title={loadingProgress.currentProject}>
                      {loadingProgress.currentProject.split('-').slice(-2).join('/')}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t('projects.fetchingProjects')}
                </p>
              )}
            </div>
          ) : projects.length === 0 ? (
            <div className="text-center py-12 md:py-8 px-4">
              <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-4 md:mb-3">
                <Folder className="w-6 h-6 text-muted-foreground" />
              </div>
              <h3 className="text-base font-medium text-foreground mb-2 md:mb-1">{t('projects.noProjects')}</h3>
              <p className="text-sm text-muted-foreground">
                {t('projects.runClaudeCli')}
              </p>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="text-center py-12 md:py-8 px-4">
              <div className="w-12 h-12 bg-muted rounded-lg flex items-center justify-center mx-auto mb-4 md:mb-3">
                <Search className="w-6 h-6 text-muted-foreground" />
              </div>
              <h3 className="text-base font-medium text-foreground mb-2 md:mb-1">{t('projects.noMatchingProjects')}</h3>
              <p className="text-sm text-muted-foreground">
                {t('projects.tryDifferentSearch')}
              </p>
            </div>
          ) : (
            filteredProjects.map((project) => {
              const isExpanded = expandedProjects.has(project.name);
              const isSelected = selectedProject?.name === project.name;
              const isStarred = isProjectStarred(project.name);
              const isDeleting = deletingProjects.has(project.name);

              return (
                <ProjectItem
                  key={project.name}
                  project={project}
                  isExpanded={isExpanded}
                  isSelected={isSelected}
                  isStarred={isStarred}
                  isDeleting={isDeleting}
                  editingProject={editingProject}
                  editingName={editingName}
                  editingSession={editingSession}
                  editingSessionName={editingSessionName}
                  activeSessions={activeSessions}
                  selectedSession={selectedSession}
                  tasksEnabled={tasksEnabled}
                  mcpServerStatus={mcpServerStatus}
                  currentTime={currentTime}
                  getAllSessions={getAllSessions}
                  onToggleProject={toggleProject}
                  onProjectSelect={handleProjectSelect}
                  onSessionClick={handleSessionClick}
                  onEditingNameChange={setEditingName}
                  onSaveProjectName={saveProjectName}
                  onCancelEditing={cancelEditing}
                  onToggleStarProject={toggleStarProject}
                  onDeleteProject={deleteProject}
                  onStartEditing={startEditing}
                  onContextMenu={handleContextMenu}
                  handleTouchClick={handleTouchClick}
                  onNewSession={onNewSession}
                  loadingSessions={loadingSessions}
                  showDeleteSessionConfirmation={showDeleteSessionConfirmation}
                  initialSessionsLoaded={initialSessionsLoaded}
                  loadMoreSessions={loadMoreSessions}
                  onEditingSessionNameChange={setEditingSessionName}
                  onUpdateSessionSummary={updateSessionSummary}
                  onStartEditingSession={(session) => {
                    setEditingSession(session.id);
                    setEditingSessionName(session.summary || t('projects.newSession'));
                  }}
                  onCancelEditingSession={() => {
                    setEditingSession(null);
                    setEditingSessionName('');
                  }}
                  selectedProject={selectedProject}
                  isMobile={isMobile}
                />
              );
            })
          )}
        </div>
      </ScrollArea>
      
      {/* Version Update Notification */}
      <VersionUpdateNotification
        updateAvailable={updateAvailable}
        onShowVersionModal={onShowVersionModal}
        releaseInfo={releaseInfo}
        latestVersion={latestVersion}
      />
      
      {/* Settings Section */}
      <div className="md:p-2 md:border-t md:border-border flex-shrink-0">
        {/* Mobile Settings */}
        <div className="md:hidden p-4 pb-20 border-t border-border/50 space-y-2">
          {/* Settings Button - Mobile */}
          <button
            className="w-full h-14 bg-muted/50 hover:bg-muted/70 rounded-2xl flex items-center justify-start gap-4 px-4 active:scale-[0.98] transition-all duration-150"
            onClick={onShowSettings}
          >
            <div className="w-10 h-10 rounded-2xl bg-background/80 flex items-center justify-center">
              <Settings className="w-5 h-5 text-muted-foreground" />
            </div>
            <span className="text-lg font-medium text-foreground">{t('actions.settings')}</span>
          </button>
        </div>

        {/* Desktop Settings */}
        <div className="hidden md:flex flex-col gap-1">
          {/* Settings Button - Desktop */}
          <Button
            variant="ghost"
            className="w-full justify-start gap-2 p-2 h-auto font-normal text-muted-foreground hover:text-foreground hover:bg-accent transition-colors duration-200"
            onClick={onShowSettings}
          >
            <Settings className="w-3 h-3" />
            <span className="text-xs">{t('actions.settings')}</span>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}

export default Sidebar;
