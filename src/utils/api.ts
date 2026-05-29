// Utility function for authenticated API calls

import { pathToProjectName } from '@shared/utils/project-name';

import type { UnknownRecord } from '@shared/models/core/common';

export interface FetchOptions extends RequestInit {
  headers?: Record<string, string>;
  body?: string | FormData;
}

export const authenticatedFetch = (url: string, options: FetchOptions = {}): Promise<Response> => {
  const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
  const token = localStorage.getItem('auth-token');

  const defaultHeaders: Record<string, string> = {};

  // Only set Content-Type for non-FormData requests
  if (!(options.body instanceof FormData)) {
    defaultHeaders['Content-Type'] = 'application/json';
  }

  if (!isPlatform && token) {
    defaultHeaders['Authorization'] = `Bearer ${token}`;
  }

  return fetch(url, {
    ...options,
    headers: {
      ...defaultHeaders,
      ...options.headers,
    },
  });
};

// TaskMaster types
export interface TaskMasterTask {
  prompt: string;
  title?: string;
  description?: string;
  priority?: string;
  dependencies?: string[];
}

export interface TaskMasterPRDRequest {
  fileName: string;
  numTasks?: number;
  append?: boolean;
}

export interface TaskMasterTemplate {
  templateId: string;
  fileName: string;
  customizations?: UnknownRecord;
}

export type TaskUpdateData = UnknownRecord;

export type WorkspaceData = UnknownRecord;

export interface BrowseFilesystemResponse {
  directories: Array<{
    name: string;
    path: string;
    isDirectory: boolean;
  }>;
  currentPath: string;
}

// API endpoints
export const api = {
  // Auth endpoints (no token required)
  auth: {
    status: (): Promise<Response> => fetch('/api/auth/status'),
    login: (username: string, password: string): Promise<Response> =>
      fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }),
    register: (username: string, password: string): Promise<Response> =>
      fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }),
    user: (): Promise<Response> => authenticatedFetch('/api/auth/user'),
    logout: (): Promise<Response> => authenticatedFetch('/api/auth/logout', { method: 'POST' }),
  },

  // Protected endpoints
  // config endpoint removed - no longer needed (frontend uses window.location)
  projects: (): Promise<Response> => authenticatedFetch('/api/projects'),
  activeSessions: (): Promise<Response> => authenticatedFetch('/api/active-sessions'),
  acknowledgeSession: (sessionId: string): Promise<Response> =>
    authenticatedFetch(`/api/sessions/${sessionId}/acknowledge`, {
      method: 'POST',
    }),
  sessions: (projectPath: string, limit: number = 5, offset: number = 0): Promise<Response> =>
    authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions?limit=${limit}&offset=${offset}`
    ),
  sessionMessages: (
    projectPath: string,
    sessionId: string,
    limit: number | null = null,
    offset: number = 0,
    provider: string = 'claude'
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (limit !== null) {
      params.append('limit', limit.toString());
      params.append('offset', offset.toString());
    }
    const queryString = params.toString();
    const encodedName = pathToProjectName(projectPath);

    // App-session IDs must use unified project endpoint so backend can resolve
    // provider_session_id and merge indexed/provider messages correctly.
    if (sessionId.startsWith('app-')) {
      return authenticatedFetch(
        `/api/projects/${encodedName}/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`
      );
    }

    // Route to the correct endpoint based on provider
    let url: string;
    if (provider === 'codex') {
      url = `/api/codex/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    } else if (provider === 'cursor') {
      url = `/api/cursor/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    } else {
      url = `/api/projects/${encodedName}/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    }
    return authenticatedFetch(url);
  },
  sessionOutline: (
    projectPath: string,
    sessionId: string,
    detail: string = 'user_only'
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (detail) params.set('detail', detail);
    return authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/outline?${params.toString()}`
    );
  },
  sessionOutlineTree: (
    projectPath: string,
    sessionId: string,
    detail: string = 'full'
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (detail) params.set('detail', detail);
    return authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/outline/tree?${params.toString()}`
    );
  },
  sessionOutlineRaw: (
    projectPath: string,
    sessionId: string,
    options: { file?: string; types?: string[]; offset?: number; limit?: number } = {}
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (options.file) params.set('file', options.file);
    if (options.types && options.types.length > 0) params.set('types', options.types.join(','));
    if (options.offset) params.set('offset', String(options.offset));
    if (options.limit) params.set('limit', String(options.limit));
    return authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/outline/raw?${params.toString()}`
    );
  },
  sessionChangedFiles: (projectPath: string, sessionId: string): Promise<Response> => {
    return authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/outline/changed-files`
    );
  },
  renameProject: (projectPath: string, displayName: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/rename`, {
      method: 'PUT',
      body: JSON.stringify({ displayName }),
    }),
  deleteSession: (projectPath: string, sessionId: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  updateSessionTitle: (projectPath: string, sessionId: string, title: string): Promise<Response> =>
    authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/title`,
      {
        method: 'PUT',
        body: JSON.stringify({ title }),
      }
    ),
  deleteAllSessions: (projectPath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/sessions`, {
      method: 'DELETE',
    }),
  deleteCodexSession: (sessionId: string): Promise<Response> =>
    authenticatedFetch(`/api/codex/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  deleteProject: (projectPath: string, force: boolean = false): Promise<Response> =>
    authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}${force ? '?force=true' : ''}`,
      {
        method: 'DELETE',
      }
    ),
  createProject: (path: string): Promise<Response> =>
    authenticatedFetch('/api/projects/create', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),
  createWorkspace: (workspaceData: WorkspaceData): Promise<Response> =>
    authenticatedFetch('/api/projects/create-workspace', {
      method: 'POST',
      body: JSON.stringify(workspaceData),
    }),
  readFile: (projectPath: string, filePath: string): Promise<Response> =>
    authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/file?filePath=${encodeURIComponent(filePath)}`
    ),
  saveFile: (projectPath: string, filePath: string, content: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/file`, {
      method: 'PUT',
      body: JSON.stringify({ filePath, content }),
    }),
  getFiles: (projectPath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/files`),
  renameFile: (projectPath: string, oldPath: string, newPath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/file/rename`, {
      method: 'POST',
      body: JSON.stringify({ oldPath, newPath }),
    }),
  deleteFile: (projectPath: string, filePath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${pathToProjectName(projectPath)}/file/delete`, {
      method: 'POST',
      body: JSON.stringify({ filePath }),
    }),
  transcribe: (formData: FormData): Promise<Response> =>
    authenticatedFetch('/api/transcribe', {
      method: 'POST',
      body: formData,
      headers: {}, // Let browser set Content-Type for FormData
    }),

  // TaskMaster endpoints
  taskmaster: {
    // Initialize TaskMaster in a project
    init: (projectPath: string): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/init/${pathToProjectName(projectPath)}`, {
        method: 'POST',
      }),

    // Add a new task
    addTask: (projectPath: string, task: TaskMasterTask): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/add-task/${pathToProjectName(projectPath)}`, {
        method: 'POST',
        body: JSON.stringify(task),
      }),

    // Parse PRD to generate tasks
    parsePRD: (projectPath: string, prdRequest: TaskMasterPRDRequest): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/parse-prd/${pathToProjectName(projectPath)}`, {
        method: 'POST',
        body: JSON.stringify(prdRequest),
      }),

    // Get available PRD templates
    getTemplates: (): Promise<Response> => authenticatedFetch('/api/taskmaster/prd-templates'),

    // Apply a PRD template
    applyTemplate: (projectPath: string, templateRequest: TaskMasterTemplate): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/apply-template/${pathToProjectName(projectPath)}`, {
        method: 'POST',
        body: JSON.stringify(templateRequest),
      }),

    // Update a task
    updateTask: (projectPath: string, taskId: string, updates: TaskUpdateData): Promise<Response> =>
      authenticatedFetch(
        `/api/taskmaster/update-task/${pathToProjectName(projectPath)}/${taskId}`,
        {
          method: 'PUT',
          body: JSON.stringify(updates),
        }
      ),
  },

  // Browse filesystem for project suggestions
  browseFilesystem: (dirPath: string | null = null): Promise<Response> => {
    const params = new URLSearchParams();
    if (dirPath) params.append('path', dirPath);

    return authenticatedFetch(`/api/browse-filesystem?${params}`);
  },

  createFolder: (folderPath: string): Promise<Response> =>
    authenticatedFetch('/api/create-folder', {
      method: 'POST',
      body: JSON.stringify({ path: folderPath }),
    }),

  // User endpoints
  user: {
    gitConfig: (): Promise<Response> => authenticatedFetch('/api/user/git-config'),
    updateGitConfig: (gitName: string, gitEmail: string): Promise<Response> =>
      authenticatedFetch('/api/user/git-config', {
        method: 'POST',
        body: JSON.stringify({ gitName, gitEmail }),
      }),
    onboardingStatus: (): Promise<Response> => authenticatedFetch('/api/user/onboarding-status'),
    completeOnboarding: (): Promise<Response> =>
      authenticatedFetch('/api/user/complete-onboarding', {
        method: 'POST',
      }),
  },

  // Notebook endpoints
  notebooks: {
    list: (): Promise<Response> => authenticatedFetch('/api/notebooks'),
    get: (id: number): Promise<Response> => authenticatedFetch(`/api/notebooks/${id}`),
    create: (title: string, content: string): Promise<Response> =>
      authenticatedFetch('/api/notebooks', {
        method: 'POST',
        body: JSON.stringify({ title, content }),
      }),
    update: (id: number, fields: { title?: string; content?: string }): Promise<Response> =>
      authenticatedFetch(`/api/notebooks/${id}`, {
        method: 'PUT',
        body: JSON.stringify(fields),
      }),
    delete: (id: number): Promise<Response> =>
      authenticatedFetch(`/api/notebooks/${id}`, {
        method: 'DELETE',
      }),
  },

  // Harness endpoints
  harness: {
    featureLists: (options?: {
      status?: 'active' | 'completed';
      limit?: number;
      offset?: number;
    }): Promise<Response> => {
      const params = new URLSearchParams();
      if (options?.status) params.set('status', options.status);
      if (options?.limit) params.set('limit', String(options.limit));
      if (options?.offset) params.set('offset', String(options.offset));
      const qs = params.toString();
      return authenticatedFetch(`/api/internal/harness/feature-lists${qs ? `?${qs}` : ''}`);
    },
    featureList: (listId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/${listId}`),
    featureListBySession: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/by-session/${sessionId}`),
    featureListsBySession: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/by-session/${sessionId}/all`),
    featureStats: (listId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/${listId}/stats`),
    reportsBySession: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/reports/by-session/${sessionId}`),
    reportsByFeatureList: (listId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/reports/by-feature-list/${listId}`),
    eventsByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/events/${featureListId}`),
    sessionsByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/sessions/by-feature-list/${featureListId}`),
    featureListSummary: (listId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/${listId}/summary`),
    hasData: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/has-data/${sessionId}`),
    dependenciesByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/feature-lists/${featureListId}/dependencies`),
    metricsByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/metrics/by-feature-list/${featureListId}`),
  },

  // Archive endpoints
  archives: {
    list: (params?: {
      projectPath?: string;
      limit?: number;
      offset?: number;
    }): Promise<Response> => {
      const searchParams = new URLSearchParams();
      if (params?.projectPath) searchParams.set('project_path', params.projectPath);
      if (params?.limit) searchParams.set('limit', String(params.limit));
      if (params?.offset) searchParams.set('offset', String(params.offset));
      const qs = searchParams.toString();
      return authenticatedFetch(`/api/archives/sessions${qs ? `?${qs}` : ''}`);
    },
    get: (sessionId: string, params?: { limit?: number; offset?: number }): Promise<Response> => {
      const searchParams = new URLSearchParams();
      if (params?.limit) searchParams.set('limit', String(params.limit));
      if (params?.offset) searchParams.set('offset', String(params.offset));
      const qs = searchParams.toString();
      return authenticatedFetch(`/api/archives/sessions/${sessionId}${qs ? `?${qs}` : ''}`);
    },
    search: (query: string, projectPath?: string): Promise<Response> => {
      const searchParams = new URLSearchParams({ q: query });
      if (projectPath) searchParams.set('project_path', projectPath);
      return authenticatedFetch(`/api/archives/search?${searchParams.toString()}`);
    },
    delete: (sessionId: string): Promise<Response> =>
      authenticatedFetch(`/api/archives/sessions/${sessionId}`, {
        method: 'DELETE',
      }),
  },

  // Generic GET method for any endpoint
  get: (endpoint: string): Promise<Response> => authenticatedFetch(`/api${endpoint}`),

  // Generic POST method for any endpoint
  post: (endpoint: string, body?: unknown): Promise<Response> =>
    authenticatedFetch(`/api${endpoint}`, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    }),
};
