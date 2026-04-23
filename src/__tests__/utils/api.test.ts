import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api, authenticatedFetch } from '@/utils/api';

function mockResponse(body = '{}', status = 200): Response {
  return new Response(body, { status });
}

describe('authenticatedFetch', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('sets Content-Type: application/json for non-FormData requests', async () => {
    await authenticatedFetch('/api/test');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Content-Type']).toBe('application/json');
  });

  it('does not set Content-Type for FormData body', async () => {
    const formData = new FormData();
    await authenticatedFetch('/api/test', { method: 'POST', body: formData });
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Content-Type']).toBeUndefined();
  });

  it('adds Authorization: Bearer header when token is set (non-platform mode)', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'my-secret-token');
    await authenticatedFetch('/api/test');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Authorization']).toBe('Bearer my-secret-token');
  });

  it('omits Authorization header in platform mode even if token is set', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'true');
    localStorage.setItem('auth-token', 'should-not-appear');
    await authenticatedFetch('/api/test');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Authorization']).toBeUndefined();
  });

  it('omits Authorization header when no token is stored', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    await authenticatedFetch('/api/test');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Authorization']).toBeUndefined();
  });

  it('merges caller headers with generated defaults', async () => {
    await authenticatedFetch('/api/test', { headers: { 'X-Custom': 'custom-value' } });
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(opts.headers['X-Custom']).toBe('custom-value');
  });

  it('caller Content-Type overrides the generated default', async () => {
    await authenticatedFetch('/api/test', { headers: { 'Content-Type': 'text/plain' } });
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Content-Type']).toBe('text/plain');
  });

  it('passes the method option through to fetch', async () => {
    await authenticatedFetch('/api/test', { method: 'DELETE' });
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('DELETE');
  });

  it('passes the body option through to fetch', async () => {
    const body = JSON.stringify({ key: 'value' });
    await authenticatedFetch('/api/test', { method: 'POST', body });
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.body).toBe(body);
  });

  it('returns the Response object from fetch', async () => {
    const mockResp = mockResponse('{"id":1}', 201);
    mockFetch.mockResolvedValue(mockResp);
    const result = await authenticatedFetch('/api/test');
    expect(result).toBe(mockResp);
  });

  it('calls fetch with the exact URL provided', async () => {
    await authenticatedFetch('/api/custom/path');
    expect(mockFetch.mock.calls[0][0]).toBe('/api/custom/path');
  });
});

// ---------------------------------------------------------------------------
// api.auth
// ---------------------------------------------------------------------------

describe('api.auth', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('auth.status() calls /api/auth/status without any extra args', async () => {
    await api.auth.status();
    expect(mockFetch).toHaveBeenCalledWith('/api/auth/status');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('auth.login() sends credentials via POST', async () => {
    await api.auth.login('admin', 'pass123');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'pass123' }),
      })
    );
  });

  it('auth.register() sends credentials via POST', async () => {
    await api.auth.register('newuser', 'newpass');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/auth/register',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ username: 'newuser', password: 'newpass' }),
      })
    );
  });

  it('auth.user() calls /api/auth/user with Authorization header', async () => {
    localStorage.setItem('auth-token', 'user-tok');
    await api.auth.user();
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/auth/user');
    expect(opts.headers['Authorization']).toBe('Bearer user-tok');
  });

  it('auth.logout() sends POST to /api/auth/logout', async () => {
    await api.auth.logout();
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/auth/logout');
    expect(opts.method).toBe('POST');
  });
});

// ---------------------------------------------------------------------------
// api.projects – CRUD operations
// ---------------------------------------------------------------------------

describe('api.projects', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('projects() calls /api/projects', async () => {
    await api.projects();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/projects');
  });

  it('activeSessions() calls /api/active-sessions', async () => {
    await api.activeSessions();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/active-sessions');
  });

  it('acknowledgeSession() sends POST to /acknowledge endpoint', async () => {
    await api.acknowledgeSession('session-abc');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('session-abc');
    expect(url).toContain('/acknowledge');
    expect(opts.method).toBe('POST');
  });

  it('sessions() uses default limit=5 and offset=0', async () => {
    await api.sessions('/test/path');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('limit=5');
    expect(url).toContain('offset=0');
  });

  it('sessions() forwards custom pagination params', async () => {
    await api.sessions('/home/user/project', 20, 40);
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('limit=20');
    expect(url).toContain('offset=40');
  });

  it('sessions() encodes the project path (no raw spaces in URL)', async () => {
    await api.sessions('/home/user/my project');
    const url = mockFetch.mock.calls[0][0];
    expect(url).not.toContain(' ');
  });

  it('deleteSession() sends DELETE with session ID in URL', async () => {
    await api.deleteSession('/test/path', 'session-xyz');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('session-xyz');
    expect(opts.method).toBe('DELETE');
  });

  it('deleteAllSessions() sends DELETE to sessions endpoint', async () => {
    await api.deleteAllSessions('/test/path');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('/sessions');
    expect(opts.method).toBe('DELETE');
  });

  it('createProject() sends the path in the POST body', async () => {
    await api.createProject('/new/project/path');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/projects/create');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({ path: '/new/project/path' });
  });

  it('deleteProject() without force has no force=true in URL', async () => {
    await api.deleteProject('/test/path');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('DELETE');
    expect(url).not.toContain('force=true');
  });

  it('deleteProject() with force=true adds query param', async () => {
    await api.deleteProject('/test/path', true);
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('force=true');
  });

  it('renameProject() sends PUT with displayName in body', async () => {
    await api.renameProject('/test/path', 'My New Name');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('PUT');
    expect(JSON.parse(opts.body as string)).toEqual({ displayName: 'My New Name' });
  });

  it('updateSessionSummary() sends PUT with summary text', async () => {
    await api.updateSessionSummary('/test/path', 'session-1', 'Summary text here');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('PUT');
    expect(JSON.parse(opts.body as string)).toEqual({ summary: 'Summary text here' });
  });

  it('deleteCodexSession() sends DELETE to codex sessions endpoint', async () => {
    await api.deleteCodexSession('codex-sess-123');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('/api/codex/sessions/codex-sess-123');
    expect(opts.method).toBe('DELETE');
  });
});

// ---------------------------------------------------------------------------
// api.sessionMessages – routing logic
// ---------------------------------------------------------------------------

describe('api.sessionMessages routing', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('routes app- prefixed session IDs through the unified project endpoint', async () => {
    await api.sessionMessages('/test/path', 'app-abc123', null, 0);
    const url = mockFetch.mock.calls[0][0];
    expect(url).toMatch(/\/sessions\/app-abc123\/messages/);
  });

  it('routes codex provider to /api/codex/sessions/', async () => {
    await api.sessionMessages('/test/path', 'some-session', null, 0, 'codex');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/codex/sessions/');
  });

  it('routes cursor provider to /api/cursor/sessions/', async () => {
    await api.sessionMessages('/test/path', 'some-session', null, 0, 'cursor');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/cursor/sessions/');
  });

  it('routes claude provider to project sessions endpoint', async () => {
    await api.sessionMessages('/test/path', 'regular-session', null, 0, 'claude');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/sessions/regular-session/messages');
  });

  it('includes limit and offset query params when limit is a number', async () => {
    await api.sessionMessages('/test/path', 'session-1', 50, 10);
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('limit=50');
    expect(url).toContain('offset=10');
  });

  it('omits limit and offset query params when limit is null', async () => {
    await api.sessionMessages('/test/path', 'session-1', null, 0);
    const url = mockFetch.mock.calls[0][0];
    expect(url).not.toContain('limit=');
    expect(url).not.toContain('offset=');
  });
});

// ---------------------------------------------------------------------------
// api.sessionOutline
// ---------------------------------------------------------------------------

describe('api.sessionOutline', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('sessionOutline() includes the detail param and session ID', async () => {
    await api.sessionOutline('/test/path', 'session-abc', 'full');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('detail=full');
    expect(url).toContain('session-abc');
    expect(url).toContain('/outline');
  });

  it('sessionOutlineTree() includes detail param', async () => {
    await api.sessionOutlineTree('/test/path', 'session-abc', 'user_only');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('detail=user_only');
    expect(url).toContain('/outline/tree');
  });

  it('sessionOutlineRaw() includes file and types query params', async () => {
    await api.sessionOutlineRaw('/test/path', 'session-abc', {
      file: 'src/main.ts',
      types: ['function', 'class'],
    });
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('file=');
    expect(url).toContain('types=');
  });

  it('sessionChangedFiles() calls changed-files endpoint', async () => {
    await api.sessionChangedFiles('/test/path', 'session-abc');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/outline/changed-files');
  });
});

// ---------------------------------------------------------------------------
// api file operations
// ---------------------------------------------------------------------------

describe('api file operations', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('readFile() URI-encodes the file path in the query string', async () => {
    await api.readFile('/project/path', '/src/my file.ts');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('filePath=' + encodeURIComponent('/src/my file.ts'));
  });

  it('saveFile() sends PUT with filePath and content', async () => {
    await api.saveFile('/project/path', '/src/file.ts', 'const x = 1;');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('PUT');
    expect(JSON.parse(opts.body as string)).toEqual({
      filePath: '/src/file.ts',
      content: 'const x = 1;',
    });
  });

  it('getFiles() calls files endpoint for the project', async () => {
    await api.getFiles('/project/path');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/files');
  });

  it('renameFile() sends POST with old and new paths', async () => {
    await api.renameFile('/project/path', '/old/name.ts', '/new/name.ts');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({
      oldPath: '/old/name.ts',
      newPath: '/new/name.ts',
    });
  });

  it('deleteFile() sends POST with filePath', async () => {
    await api.deleteFile('/project/path', '/src/unused.ts');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({ filePath: '/src/unused.ts' });
  });

  it('transcribe() with FormData does not set Content-Type (let browser handle boundary)', async () => {
    const formData = new FormData();
    await api.transcribe(formData);
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers['Content-Type']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// api.notebooks CRUD
// ---------------------------------------------------------------------------

describe('api.notebooks', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('list() calls GET /api/notebooks', async () => {
    await api.notebooks.list();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/notebooks');
  });

  it('get() calls GET /api/notebooks/:id', async () => {
    await api.notebooks.get(42);
    expect(mockFetch.mock.calls[0][0]).toBe('/api/notebooks/42');
  });

  it('create() posts title and content to /api/notebooks', async () => {
    await api.notebooks.create('My Title', 'My Content');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/notebooks');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({
      title: 'My Title',
      content: 'My Content',
    });
  });

  it('update() sends PUT /api/notebooks/:id with partial fields', async () => {
    await api.notebooks.update(7, { title: 'Updated Title' });
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/notebooks/7');
    expect(opts.method).toBe('PUT');
    expect(JSON.parse(opts.body as string)).toEqual({ title: 'Updated Title' });
  });

  it('delete() sends DELETE /api/notebooks/:id', async () => {
    await api.notebooks.delete(3);
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/notebooks/3');
    expect(opts.method).toBe('DELETE');
  });
});

// ---------------------------------------------------------------------------
// api.taskmaster
// ---------------------------------------------------------------------------

describe('api.taskmaster', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('init() sends POST to the init endpoint', async () => {
    await api.taskmaster.init('/my/project');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
  });

  it('addTask() sends task data as POST body', async () => {
    const task = { prompt: 'Build feature X', priority: 'high' };
    await api.taskmaster.addTask('/my/project', task);
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual(task);
  });

  it('parsePRD() sends prdRequest as POST body', async () => {
    const req = { fileName: 'requirements.txt', numTasks: 10 };
    await api.taskmaster.parsePRD('/my/project', req);
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual(req);
  });

  it('updateTask() sends task updates as PUT', async () => {
    const updates = { status: 'done', title: 'Updated task' };
    await api.taskmaster.updateTask('/my/project', 'task-1', updates);
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('PUT');
    expect(JSON.parse(opts.body as string)).toEqual(updates);
  });

  it('getTemplates() calls /api/taskmaster/prd-templates', async () => {
    await api.taskmaster.getTemplates();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/taskmaster/prd-templates');
  });

  it('applyTemplate() sends template request as POST', async () => {
    const tmpl = { templateId: 'tmpl-1', fileName: 'output.txt' };
    await api.taskmaster.applyTemplate('/my/project', tmpl);
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual(tmpl);
  });
});

// ---------------------------------------------------------------------------
// api.browseFilesystem
// ---------------------------------------------------------------------------

describe('api.browseFilesystem', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('calls the browse-filesystem endpoint without path param when null', async () => {
    await api.browseFilesystem(null);
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/browse-filesystem');
    expect(url).not.toContain('path=');
  });

  it('includes the path query param when provided', async () => {
    await api.browseFilesystem('/some/dir');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('path=');
  });

  it('createFolder() sends POST with the folder path', async () => {
    await api.createFolder('/my/new/folder');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/create-folder');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({ path: '/my/new/folder' });
  });
});

// ---------------------------------------------------------------------------
// api.harness
// ---------------------------------------------------------------------------

describe('api.harness', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('featureLists() calls the feature-lists endpoint', async () => {
    await api.harness.featureLists();
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/internal/harness/feature-lists');
  });

  it('featureLists() with options adds query params', async () => {
    await api.harness.featureLists({ status: 'active', limit: 10, offset: 5 });
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('status=active');
    expect(url).toContain('limit=10');
    expect(url).toContain('offset=5');
  });

  it('featureList() includes the listId in the URL', async () => {
    await api.harness.featureList('fl-abc123');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('fl-abc123');
  });

  it('featureStats() calls the stats sub-endpoint', async () => {
    await api.harness.featureStats('fl-xyz');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/stats');
    expect(url).toContain('fl-xyz');
  });

  it('reportsBySession() calls the reports endpoint with session ID', async () => {
    await api.harness.reportsBySession('sess-123');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('sess-123');
    expect(url).toContain('/reports/');
  });

  it('hasData() calls the has-data endpoint', async () => {
    await api.harness.hasData('session-id');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/harness/has-data/session-id');
  });
});

// ---------------------------------------------------------------------------
// api.archives
// ---------------------------------------------------------------------------

describe('api.archives', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('list() calls /api/archives/sessions', async () => {
    await api.archives.list();
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/archives/sessions');
  });

  it('list() with projectPath includes query param', async () => {
    await api.archives.list({ projectPath: '/my/project', limit: 20 });
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('project_path=');
    expect(url).toContain('limit=20');
  });

  it('get() calls the specific session archive endpoint', async () => {
    await api.archives.get('archived-session-id');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('/api/archives/sessions/archived-session-id');
  });

  it('search() builds query with q and optional projectPath', async () => {
    await api.archives.search('my query', '/my/project');
    const url = mockFetch.mock.calls[0][0];
    expect(url).toContain('q=my+query');
    expect(url).toContain('project_path=');
  });

  it('delete() sends DELETE to archive session endpoint', async () => {
    await api.archives.delete('session-to-delete');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('session-to-delete');
    expect(opts.method).toBe('DELETE');
  });
});

// ---------------------------------------------------------------------------
// api.user
// ---------------------------------------------------------------------------

describe('api.user', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('gitConfig() calls /api/user/git-config', async () => {
    await api.user.gitConfig();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/user/git-config');
  });

  it('updateGitConfig() sends POST with name and email', async () => {
    await api.user.updateGitConfig('Alice', 'alice@example.com');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({
      gitName: 'Alice',
      gitEmail: 'alice@example.com',
    });
  });

  it('onboardingStatus() calls /api/user/onboarding-status', async () => {
    await api.user.onboardingStatus();
    expect(mockFetch.mock.calls[0][0]).toBe('/api/user/onboarding-status');
  });

  it('completeOnboarding() sends POST to complete-onboarding', async () => {
    await api.user.completeOnboarding();
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/user/complete-onboarding');
    expect(opts.method).toBe('POST');
  });
});

// ---------------------------------------------------------------------------
// api.get / api.post – generic helpers
// ---------------------------------------------------------------------------

describe('api generic helpers', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue(mockResponse());
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('api.get() prepends /api to the endpoint', async () => {
    await api.get('/my-endpoint');
    expect(mockFetch.mock.calls[0][0]).toBe('/api/my-endpoint');
  });

  it('api.post() sends POST with serialised JSON body', async () => {
    await api.post('/my-endpoint', { foo: 'bar' });
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe('/api/my-endpoint');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body as string)).toEqual({ foo: 'bar' });
  });

  it('api.post() sends POST with undefined body when no data passed', async () => {
    await api.post('/my-endpoint');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.body).toBeUndefined();
  });
});
