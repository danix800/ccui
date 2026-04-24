import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useLoadingProgress } from '@/hooks/useAppUtilities';
import { api, authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { createProjectFilter } from '@/utils/projectFilter';
import { isUpdateAdditive, hasActiveSession } from '@/utils/projectUpdateStrategy';
import {
  AiMasterWorkspaceInfoSchema,
  CloneProgressEventSchema,
  CreateWorkspaceResponseSchema,
  ProjectListItemSchema,
  type ProjectListItem,
  type SessionListItem,
} from '@shared/models';
import { isPlainRecord } from '@shared/utils/record';

import type { UnknownRecord } from '@shared/models/core/common';
import type { Dispatch, SetStateAction } from 'react';

const log = createLogger('useProjects');

// Legacy type aliases for components that haven't been migrated yet
type Project = ProjectListItem;
type Session = SessionListItem;

interface UpdateResult {
  shouldUpdate: boolean;
  projects?: ProjectListItem[];
}

interface DeleteConfirmation {
  project: Project;
  sessionCount: number;
}

interface PanelData {
  id: string;
  project: Project | null;
  session: Session | null;
}

type TFunction = (key: string, fallback?: string) => string;

/**
 * Custom hook for managing projects state and operations
 * Handles project loading, refreshing, filtering, and selection logic
 */
export const useProjects = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState<boolean>(true);

  // Use the extracted loading progress hook
  const { loadingProgress, setLoadingProgressWithTimeout } = useLoadingProgress();

  // Ref to store current AI Master workspace path for filtering
  const currentAIMasterPathRef = useRef<string | null>(null);

  // Track loading state and coalesce concurrent fetches
  const isLoadingProjectsRef = useRef<boolean>(true);
  const fetchProjectsPromiseRef = useRef<Promise<ProjectListItem[]> | null>(null);

  // Ref to access current projects without creating callback dependency
  // This prevents infinite loop when updateProjectsFromWebSocket is used in useEffect
  const projectsRef = useRef<Project[]>(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const fetchProjects = useCallback(async (): Promise<ProjectListItem[]> => {
    if (fetchProjectsPromiseRef.current) {
      return fetchProjectsPromiseRef.current;
    }

    const loadPromise = (async (): Promise<ProjectListItem[]> => {
      try {
        setIsLoadingProjects(true);
        isLoadingProjectsRef.current = true;
        const response = await api.projects();
        const raw: unknown = await response.json();
        const parsed = ProjectListItemSchema.array().safeParse(raw);
        if (!parsed.success) {
          log.error('Invalid projects response', { err: parsed.error });
          return [];
        }

        let data: ProjectListItem[] = parsed.data;

        // Get current server's AI Master workspace path
        try {
          const aiMasterResponse = await authenticatedFetch('/api/ai-master/workspace');
          if (aiMasterResponse.ok) {
            const aiMasterRaw: unknown = await aiMasterResponse.json();
            const aiMasterParsed = AiMasterWorkspaceInfoSchema.safeParse(aiMasterRaw);
            if (aiMasterParsed.success) {
              currentAIMasterPathRef.current = aiMasterParsed.data.workspacePath;
            } else {
              log.error('Invalid AI Master workspace response', { err: aiMasterParsed.error });
            }
          }
        } catch (_error) {
          // AI Master workspace not ready yet - this is expected on first load
        }

        const currentAIMasterPath = currentAIMasterPathRef.current;
        const projectFilter = createProjectFilter(currentAIMasterPath);

        // Filter AI Master projects and add virtual entry if needed
        data = projectFilter.filterAIMasterProjects(data);
        if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(data)) {
          const virtualAIMaster = projectFilter.createVirtualAIMaster();
          if (virtualAIMaster) {
            data.unshift(virtualAIMaster);
          }
        }

        // Optimize to preserve object references when data hasn't changed
        setProjects((prevProjects: ProjectListItem[]) => {
          // If no previous projects, just set the new data
          if (prevProjects.length === 0) {
            return data;
          }

          // Check if the projects data has actually changed
          const hasChanges =
            data.some((newProject: ProjectListItem, index: number) => {
              const prevProject = prevProjects[index];
              if (!prevProject) return true;

              // Compare key properties that would affect UI
              return (
                newProject.name !== prevProject.name ||
                newProject.displayName !== prevProject.displayName ||
                newProject.path !== prevProject.path ||
                JSON.stringify(newProject.sessionMeta) !==
                  JSON.stringify(prevProject.sessionMeta) ||
                JSON.stringify(newProject.sessions) !== JSON.stringify(prevProject.sessions)
              );
            }) || data.length !== prevProjects.length;

          // Only update if there are actual changes
          return hasChanges ? data : prevProjects;
        });

        return data;
      } catch (_error) {
        log.error('Error fetching projects', { err: _error });
        return [];
      } finally {
        setIsLoadingProjects(false);
        isLoadingProjectsRef.current = false;
        fetchProjectsPromiseRef.current = null;
      }
    })();

    fetchProjectsPromiseRef.current = loadPromise;
    return loadPromise;
  }, []);

  const refreshProjects = useCallback(async (): Promise<ProjectListItem[]> => {
    if (fetchProjectsPromiseRef.current) {
      return fetchProjectsPromiseRef.current;
    }

    const refreshPromise = (async (): Promise<ProjectListItem[]> => {
      try {
        setIsLoadingProjects(true);
        isLoadingProjectsRef.current = true;
        const response = await api.projects();
        const raw: unknown = await response.json();
        const parsed = ProjectListItemSchema.array().safeParse(raw);
        if (!parsed.success) {
          log.error('Invalid projects response', { err: parsed.error });
          return [];
        }

        let freshProjects: ProjectListItem[] = parsed.data;

        // Apply AI Master filtering (same as fetchProjects)
        const currentAIMasterPath = currentAIMasterPathRef.current;
        const projectFilter = createProjectFilter(currentAIMasterPath);
        freshProjects = projectFilter.filterAIMasterProjects(freshProjects);

        // Add virtual AI Master if needed
        if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(freshProjects)) {
          const virtualAIMaster = projectFilter.createVirtualAIMaster();
          if (virtualAIMaster) {
            freshProjects.unshift(virtualAIMaster);
          }
        }

        setProjects((prevProjects: ProjectListItem[]) => {
          const hasChanges =
            freshProjects.some((newProject: ProjectListItem, index: number) => {
              const prevProject = prevProjects[index];
              if (!prevProject) return true;

              return (
                newProject.name !== prevProject.name ||
                newProject.displayName !== prevProject.displayName ||
                newProject.path !== prevProject.path ||
                JSON.stringify(newProject.sessionMeta) !==
                  JSON.stringify(prevProject.sessionMeta) ||
                JSON.stringify(newProject.sessions) !== JSON.stringify(prevProject.sessions)
              );
            }) || freshProjects.length !== prevProjects.length;

          return hasChanges ? freshProjects : prevProjects;
        });

        return freshProjects;
      } catch (_error) {
        log.error('Error refreshing projects', { err: _error });
        return [];
      } finally {
        setIsLoadingProjects(false);
        isLoadingProjectsRef.current = false;
        fetchProjectsPromiseRef.current = null;
      }
    })();

    fetchProjectsPromiseRef.current = refreshPromise;
    return refreshPromise;
  }, []);

  const deleteProject = useCallback((projectName: string) => {
    setProjects((prevProjects: Project[]) =>
      prevProjects.filter((project) => project.name !== projectName)
    );
  }, []);

  const updateProjectsFromWebSocket = useCallback(
    (
      updatedProjects: ProjectListItem[],
      selectedProject: ProjectListItem | null,
      selectedSession: Session | null,
      activeSessions: Set<string>
    ): UpdateResult => {
      if (isLoadingProjectsRef.current) {
        return { shouldUpdate: false };
      }

      // Session Protection: Allow additions but prevent changes during active conversations
      const hasActive = hasActiveSession(selectedSession, activeSessions);

      if (hasActive) {
        const currentAIMasterPath = currentAIMasterPathRef.current;
        const projectFilter = createProjectFilter(currentAIMasterPath);
        const filteredProjects = projectFilter.filterAIMasterProjects(updatedProjects);
        const currentProjects = projectsRef.current;

        const isAdditiveUpdate = isUpdateAdditive(
          currentProjects,
          filteredProjects,
          selectedProject,
          selectedSession
        );

        if (!isAdditiveUpdate) {
          return { shouldUpdate: false };
        }
      }

      // Update projects state with filtered data from WebSocket
      const currentAIMasterPath = currentAIMasterPathRef.current;
      const projectFilter = createProjectFilter(currentAIMasterPath);
      const filteredUpdatedProjects = projectFilter.filterAIMasterProjects(updatedProjects);

      // Add virtual AI Master if needed (same as fetchProjects/refreshProjects)
      if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(filteredUpdatedProjects)) {
        const virtualAIMaster = projectFilter.createVirtualAIMaster();
        if (virtualAIMaster) {
          filteredUpdatedProjects.unshift(virtualAIMaster);
        }
      }

      setProjects(filteredUpdatedProjects);

      return { shouldUpdate: true, projects: filteredUpdatedProjects };
    },
    []
  ); // Using refs and imported utilities

  // Initialize projects on mount
  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  // In-place session field update (no network call, no loading state).
  // Use for lightweight mutations like title/tag changes.
  const updateSessionInPlace = useCallback(
    (sessionId: string, updates: Partial<SessionListItem>) => {
      setProjects((prev) =>
        prev.map((project) => ({
          ...project,
          sessions: project.sessions.map((s) => (s.id === sessionId ? { ...s, ...updates } : s)),
        }))
      );
    },
    []
  );

  useEffect(() => {
    // Expose the "real" refresh (uses the API + transforms) so callers also get
    // loading/progress UI instead of bypassing it via the raw fetch.
    const w = window as Window & {
      refreshProjects?: () => void;
      updateSessionInPlace?: (sessionId: string, updates: Partial<SessionListItem>) => void;
    };
    w.refreshProjects = refreshProjects;
    w.updateSessionInPlace = updateSessionInPlace;
    return () => {
      if (w.refreshProjects === refreshProjects) {
        delete w.refreshProjects;
      }
      if (w.updateSessionInPlace === updateSessionInPlace) {
        delete w.updateSessionInPlace;
      }
    };
  }, [refreshProjects, updateSessionInPlace]);

  return {
    projects,
    selectedProject,
    setSelectedProject,
    isLoadingProjects,
    loadingProgress: loadingProgress ?? undefined,
    setLoadingProgressWithTimeout,
    fetchProjects,
    refreshProjects,
    deleteProject,
    updateProjectsFromWebSocket,
  };
};

/**
 * useStarredProjects - Manage starred/favorite projects
 */
export const useStarredProjects = () => {
  // Starred projects state - persisted in localStorage
  const [starredProjects, setStarredProjects] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('starredProjects');
      return saved ? new Set(JSON.parse(saved) as string[]) : new Set();
    } catch (_error) {
      log.error('Error loading starred projects', { err: _error });
      return new Set();
    }
  });

  // Starred projects utility functions
  const toggleStarProject = (projectName: string) => {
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
    } catch (_error) {
      log.error('Error saving starred projects', { err: _error });
    }
  };

  const isProjectStarred = (projectName: string) => {
    return starredProjects.has(projectName);
  };

  return {
    starredProjects,
    setStarredProjects,
    toggleStarProject,
    isProjectStarred,
  };
};

/**
 * useProjectCreation - Handle project creation wizard logic
 */
export const useProjectCreation = () => {
  const { t } = useTranslation();
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [cloneProgress, setCloneProgress] = useState<string>('');

  const handleNext = (
    step: number,
    setStep: Dispatch<SetStateAction<number>>,
    setError: (err: string | null) => void,
    workspaceType: string,
    workspacePath: string
  ) => {
    setError(null);

    if (step === 1) {
      if (!workspaceType) {
        setError(t('projectWizard.errors.selectType'));
        return;
      }
      setStep(2);
    } else if (step === 2) {
      if (!workspacePath.trim()) {
        setError(t('projectWizard.errors.providePath'));
        return;
      }

      // No validation for GitHub token - it's optional (only needed for private repos)
      setStep(3);
    }
  };

  const handleBack = (
    step: number,
    setStep: Dispatch<SetStateAction<number>>,
    setError: (err: string | null) => void
  ) => {
    setError(null);
    setStep(step - 1);
  };

  const handleCreate = async ({
    workspaceType,
    workspacePath,
    githubUrl,
    tokenMode,
    selectedGithubToken,
    newGithubToken,
    onProjectCreated,
    onClose,
    setError,
  }: {
    workspaceType: string;
    workspacePath: string;
    githubUrl?: string;
    tokenMode?: string;
    selectedGithubToken?: string;
    newGithubToken?: string;
    onProjectCreated?: (project: Project) => void;
    onClose: () => void;
    setError: (err: string | null) => void;
  }) => {
    setIsCreating(true);
    setError(null);
    setCloneProgress('');

    try {
      if (workspaceType === 'new' && githubUrl) {
        const params = new URLSearchParams({
          path: workspacePath.trim(),
          githubUrl: githubUrl.trim(),
        });

        if (tokenMode === 'stored' && selectedGithubToken) {
          params.append('githubTokenId', selectedGithubToken);
        } else if (tokenMode === 'new' && newGithubToken) {
          params.append('newGithubToken', newGithubToken.trim());
        }

        const token = localStorage.getItem('auth-token');
        const url = `/api/projects/clone-progress?${params}${token ? `&token=${token}` : ''}`;

        await new Promise<void>((resolve, reject) => {
          const eventSource = new EventSource(url);

          eventSource.onmessage = (event) => {
            try {
              const raw: unknown = JSON.parse(event.data);
              const parsed = CloneProgressEventSchema.safeParse(raw);
              if (!parsed.success) {
                log.error('Invalid clone-progress SSE event', { err: parsed.error });
                return;
              }

              const data = parsed.data;
              if (data.type === 'progress') {
                setCloneProgress(data.message ?? '');
              } else if (data.type === 'complete') {
                eventSource.close();
                if (onProjectCreated) {
                  onProjectCreated(data.project);
                }
                onClose();
                resolve();
              } else if (data.type === 'error') {
                eventSource.close();
                reject(new Error(data.message ?? 'Clone failed'));
              }
            } catch (_e) {
              log.error('Error parsing SSE event', { err: _e });
            }
          };

          eventSource.onerror = () => {
            eventSource.close();
            reject(new Error('Connection lost during clone'));
          };
        });
        return;
      }

      const payload = {
        workspaceType,
        path: workspacePath.trim(),
      };

      const response = await api.createWorkspace(payload);
      const raw: unknown = await response.json();

      if (!response.ok) {
        const maybe: UnknownRecord = isPlainRecord(raw) ? raw : {};
        throw new Error(
          (typeof maybe.details === 'string' ? maybe.details : undefined) ||
            (typeof maybe.error === 'string' ? maybe.error : undefined) ||
            t('projectWizard.errors.failedToCreate')
        );
      }

      const parsed = CreateWorkspaceResponseSchema.safeParse(raw);
      if (!parsed.success) {
        log.error('Invalid create-workspace response', { err: parsed.error });
        throw new Error(t('projectWizard.errors.failedToCreate'));
      }

      if (onProjectCreated) {
        onProjectCreated(parsed.data.project);
      }

      onClose();
    } catch (_error) {
      log.error('Error creating workspace', { err: _error });
      setError((_error as Error).message || t('projectWizard.errors.failedToCreate'));
    } finally {
      setIsCreating(false);
    }
  };

  return {
    isCreating,
    cloneProgress,
    handleNext,
    handleBack,
    handleCreate,
  };
};

/**
 * useProjectManagement - Handle project editing, deletion, and organization
 */
export const useProjectManagement = ({
  projects,
  selectedProject: _selectedProject,
  selectedSession,
  expandedProjects: _expandedProjects,
  setExpandedProjects,
  editingProject: _editingProject,
  setEditingProject,
  editingName,
  setEditingName,
  deleteConfirmation,
  setDeleteConfirmation,
  deletingProjects: _deletingProjects,
  setDeletingProjects,
  deleteAllSessionsConfirmation,
  setDeleteAllSessionsConfirmation,
  t,
}: {
  projects: Project[];
  selectedProject: Project | null;
  selectedSession: Session | null;
  expandedProjects: Set<string>;
  setExpandedProjects: Dispatch<SetStateAction<Set<string>>>;
  editingProject: string | null;
  setEditingProject: Dispatch<SetStateAction<string | null>>;
  editingName: string;
  setEditingName: Dispatch<SetStateAction<string>>;
  deleteConfirmation: DeleteConfirmation | null;
  setDeleteConfirmation: Dispatch<SetStateAction<DeleteConfirmation | null>>;
  deletingProjects: Set<string>;
  setDeletingProjects: Dispatch<SetStateAction<Set<string>>>;
  deleteAllSessionsConfirmation: DeleteConfirmation | null;
  setDeleteAllSessionsConfirmation: Dispatch<SetStateAction<DeleteConfirmation | null>>;
  t: TFunction;
}) => {
  // Track projects that user manually collapsed - don't auto-expand these
  const manuallyCollapsedRef = useRef<Set<string>>(new Set());

  // Auto-expand project folder when a session is selected
  // Only expand the project that contains the selected session
  // But respect user's manual collapse preference
  useEffect(() => {
    const selectedSessionId = selectedSession?.id;
    const projectPath = selectedSession?.projectPath;
    if (selectedSessionId && projectPath) {
      const matchingProject = projects.find((p) => p.path === projectPath);
      const projectName = matchingProject?.name;

      if (!projectName) return;

      // Don't auto-expand if user manually collapsed this project
      if (manuallyCollapsedRef.current.has(projectName)) {
        return;
      }
      setExpandedProjects((prev: Set<string>) => {
        // Skip update if already expanded
        if (prev.has(projectName)) {
          return prev; // Return same reference to avoid re-render
        }
        return new Set([...prev, projectName]);
      });
    }
  }, [selectedSession?.id, selectedSession?.projectPath, setExpandedProjects, projects]);

  // Toggle project expand/collapse - supports multiple projects expanded
  const toggleProject = (projectName: string) => {
    setExpandedProjects((prev: Set<string>) => {
      const newExpanded = new Set(prev);
      if (newExpanded.has(projectName)) {
        // User is collapsing - remember this preference
        manuallyCollapsedRef.current.add(projectName);
        newExpanded.delete(projectName);
      } else {
        // User is expanding - clear the manual collapse flag
        manuallyCollapsedRef.current.delete(projectName);
        newExpanded.add(projectName);
      }
      return newExpanded;
    });
  };

  const startEditing = (project: Project) => {
    setEditingProject(project.name);
    setEditingName(project.displayName || project.name);
  };

  const cancelEditing = () => {
    setEditingProject(null);
    setEditingName('');
  };

  const saveProjectName = async (projectPath: string) => {
    try {
      const response = await api.renameProject(projectPath, editingName);

      if (response.ok) {
        // Refresh projects to get updated data
        if (window.refreshProjects) {
          window.refreshProjects();
        }
      } else {
        log.error('Failed to rename project');
      }
    } catch (_error) {
      log.error('Error renaming project', { err: _error });
    }

    setEditingProject(null);
    setEditingName('');
  };

  const deleteProject = (project: Project, getAllSessions: (p: Project) => Session[]) => {
    const sessionCount = getAllSessions(project).length;
    setDeleteConfirmation({ project, sessionCount });
  };

  const confirmDeleteProject = async (onProjectDelete?: (projectName: string) => void) => {
    if (!deleteConfirmation) return;

    const { project, sessionCount } = deleteConfirmation;
    const isEmpty = sessionCount === 0;

    setDeleteConfirmation(null);
    setDeletingProjects((prev: Set<string>) => new Set([...prev, project.name]));

    try {
      const response = await api.deleteProject(project.path, !isEmpty);

      if (response.ok) {
        if (onProjectDelete) {
          onProjectDelete(project.name);
        }
      } else {
        const _error = await response.json();
        log.error('Failed to delete project');
        alert(_error.error || t('messages.deleteProjectFailed'));
      }
    } catch (_error) {
      log.error('Error deleting project', { err: _error });
      alert(t('messages.deleteProjectError'));
    } finally {
      setDeletingProjects((prev: Set<string>) => {
        const next = new Set(prev);
        next.delete(project.name);
        return next;
      });
    }
  };

  const confirmDeleteAllSessions = async () => {
    if (!deleteAllSessionsConfirmation) return;

    const { project } = deleteAllSessionsConfirmation;
    setDeleteAllSessionsConfirmation(null);

    try {
      const response = await api.deleteAllSessions(project.path);

      if (response.ok) {
        // Refresh projects to update the UI
        if (window.refreshProjects) {
          window.refreshProjects();
        }
      } else {
        const _error = await response.json();
        log.error('Failed to delete all sessions');
        alert(_error.error || t('messages.deleteAllSessionsFailed'));
      }
    } catch (_error) {
      log.error('Error deleting all sessions', { err: _error });
      alert(t('messages.deleteAllSessionsError'));
    }
  };

  return {
    toggleProject,
    startEditing,
    cancelEditing,
    saveProjectName,
    deleteProject,
    confirmDeleteProject,
    confirmDeleteAllSessions,
  };
};

/**
 * useProjectSessionSync - Handle external project/session selections from sidebar
 */
export function useProjectSessionSync(
  isSplitEnabled: boolean,
  externalProjectSelect: Project | null,
  externalSessionSelect: Session | null,
  focusedPanelId: string,
  panels: PanelData[][],
  setPanels: Dispatch<SetStateAction<PanelData[][]>>,
  projects: Project[],
  onExternalSelectHandled?: () => void
) {
  // Handle external project selections from sidebar
  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalProjectSelect) {
      // Apply project selection to the focused panel
      setPanels((prev: PanelData[][]) =>
        prev.map((row) =>
          row.map((p) => {
            if (p.id !== focusedPanelId) return p;
            // If selecting the same project, preserve the session
            if (p.project?.name === externalProjectSelect?.name) {
              return { ...p, project: externalProjectSelect };
            }
            // Different project selected, clear the session
            return { ...p, project: externalProjectSelect, session: null };
          })
        )
      );
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [externalProjectSelect, focusedPanelId, isSplitEnabled, onExternalSelectHandled, setPanels]);

  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalSessionSelect) {
      // Apply session selection to the focused panel
      // Also update the project based on the session's project_path
      const sessionProjectPath = externalSessionSelect.projectPath;
      const sessionProject = sessionProjectPath
        ? projects.find((p) => p.path === sessionProjectPath)
        : null;

      setPanels((prev: PanelData[][]) =>
        prev.map((row) =>
          row.map((p) =>
            p.id === focusedPanelId
              ? { ...p, session: externalSessionSelect, project: sessionProject || p.project }
              : p
          )
        )
      );
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [
    externalSessionSelect,
    focusedPanelId,
    isSplitEnabled,
    onExternalSelectHandled,
    projects,
    setPanels,
  ]);
}
