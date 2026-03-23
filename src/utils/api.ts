// Utility function for authenticated API calls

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
  sessions: (projectName: string, limit: number = 5, offset: number = 0): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/sessions?limit=${limit}&offset=${offset}`),
  sessionMessages: (
    projectName: string,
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

    // App-session IDs must use unified project endpoint so backend can resolve
    // provider_session_id and merge indexed/provider messages correctly.
    if (sessionId.startsWith('app-')) {
      return authenticatedFetch(
        `/api/projects/${projectName}/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`
      );
    }

    // Route to the correct endpoint based on provider
    let url: string;
    if (provider === 'codex') {
      url = `/api/codex/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    } else if (provider === 'cursor') {
      url = `/api/cursor/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    } else {
      url = `/api/projects/${projectName}/sessions/${sessionId}/messages${queryString ? `?${queryString}` : ''}`;
    }
    return authenticatedFetch(url);
  },
  sessionOutline: (
    projectName: string,
    sessionId: string,
    detail: string = 'user_only'
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (detail) params.set('detail', detail);
    return authenticatedFetch(
      `/api/projects/${projectName}/sessions/${sessionId}/outline?${params.toString()}`
    );
  },
  sessionOutlineTree: (
    projectName: string,
    sessionId: string,
    detail: string = 'full'
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (detail) params.set('detail', detail);
    return authenticatedFetch(
      `/api/projects/${projectName}/sessions/${sessionId}/outline/tree?${params.toString()}`
    );
  },
  sessionOutlineRaw: (
    projectName: string,
    sessionId: string,
    options: { file?: string; types?: string[]; offset?: number; limit?: number } = {}
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (options.file) params.set('file', options.file);
    if (options.types && options.types.length > 0) params.set('types', options.types.join(','));
    if (options.offset) params.set('offset', String(options.offset));
    if (options.limit) params.set('limit', String(options.limit));
    return authenticatedFetch(
      `/api/projects/${projectName}/sessions/${sessionId}/outline/raw?${params.toString()}`
    );
  },
  renameProject: (projectName: string, displayName: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/rename`, {
      method: 'PUT',
      body: JSON.stringify({ displayName }),
    }),
  deleteSession: (projectName: string, sessionId: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  updateSessionSummary: (
    projectName: string,
    sessionId: string,
    summary: string
  ): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/sessions/${sessionId}/summary`, {
      method: 'PUT',
      body: JSON.stringify({ summary }),
    }),
  deleteAllSessions: (projectName: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/sessions`, {
      method: 'DELETE',
    }),
  deleteCodexSession: (sessionId: string): Promise<Response> =>
    authenticatedFetch(`/api/codex/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  deleteProject: (projectName: string, force: boolean = false): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}${force ? '?force=true' : ''}`, {
      method: 'DELETE',
    }),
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
  readFile: (projectName: string, filePath: string): Promise<Response> =>
    authenticatedFetch(
      `/api/projects/${projectName}/file?filePath=${encodeURIComponent(filePath)}`
    ),
  saveFile: (projectName: string, filePath: string, content: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/file`, {
      method: 'PUT',
      body: JSON.stringify({ filePath, content }),
    }),
  getFiles: (projectName: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/files`),
  renameFile: (projectName: string, oldPath: string, newPath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/file/rename`, {
      method: 'POST',
      body: JSON.stringify({ oldPath, newPath }),
    }),
  deleteFile: (projectName: string, filePath: string): Promise<Response> =>
    authenticatedFetch(`/api/projects/${projectName}/file/delete`, {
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
    init: (projectName: string): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/init/${projectName}`, {
        method: 'POST',
      }),

    // Add a new task
    addTask: (projectName: string, task: TaskMasterTask): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/add-task/${projectName}`, {
        method: 'POST',
        body: JSON.stringify(task),
      }),

    // Parse PRD to generate tasks
    parsePRD: (projectName: string, prdRequest: TaskMasterPRDRequest): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/parse-prd/${projectName}`, {
        method: 'POST',
        body: JSON.stringify(prdRequest),
      }),

    // Get available PRD templates
    getTemplates: (): Promise<Response> => authenticatedFetch('/api/taskmaster/prd-templates'),

    // Apply a PRD template
    applyTemplate: (projectName: string, templateRequest: TaskMasterTemplate): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/apply-template/${projectName}`, {
        method: 'POST',
        body: JSON.stringify(templateRequest),
      }),

    // Update a task
    updateTask: (projectName: string, taskId: string, updates: TaskUpdateData): Promise<Response> =>
      authenticatedFetch(`/api/taskmaster/update-task/${projectName}/${taskId}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      }),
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
