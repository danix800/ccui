/**
 * API Routes Module
 *
 * Route mounting and API endpoint configuration.
 */

import path from 'path';
import fs from 'fs';
import { promises as fsPromises } from 'fs';
import os from 'os';
import mime from 'mime-types';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { Application, Request, Response, NextFunction, Router } from 'express';
import { Server as WebSocketServer } from 'ws';
import { Readable } from 'stream';

// Route imports
import gitRoutes from '../routes/git.js';
import authRoutes from '../routes/auth.js';
import mcpRoutes from '../routes/mcp.js';
import cursorRoutes from '../routes/cursor.js';
import taskmasterRoutes from '../routes/taskmaster.js';
import mcpUtilsRoutes from '../routes/mcp-utils.js';
import commandsRoutes from '../routes/commands.js';
import settingsRoutes from '../routes/settings.js';
import agentRoutes from '../routes/agent.js';
import projectsRoutes, { WORKSPACES_ROOT, validateWorkspacePath } from '../routes/projects.js';
import cliAuthRoutes from '../routes/cli-auth.js';
import userRoutes from '../routes/user.js';
import codexRoutes from '../routes/codex.js';
import searchRoutes from '../routes/search.js';
import systemRoutes from '../routes/system.js';
import internalApiRoutes from '../routes/internal-api.js';

// Project imports
import {
    getProjects,
    getSessions,
    getSessionMessages,
    renameProject,
    deleteSession,
    deleteAllSessions,
    deleteProject,
    addProjectManually,
    extractProjectDirectory
} from '../projects.js';
import { getActiveClaudeSDKSessions, acknowledgeSessionCompletion } from '../claude-sdk.js';
import { validateApiKey, authenticateToken } from '../middleware/auth.js';

// Local imports
import { SESSION_STATUS, AI_MASTER_WORKSPACE } from './config.js';
import { getPtySessionsMap, getWss, generateLoadId, setCurrentLoadId } from './shared-state.js';
import { broadcastProgress } from './projects-watcher.js';
import { getFileTree } from './file-tree.js';

// Types and Interfaces
interface PtySession {
    projectPath: string;
    sessionId: string;
    status: string;
    lastActivity: Date | string;
    exitCode?: number | null;
}

interface ActiveSessionInfo {
    key: string;
    projectPath: string;
    sessionId: string;
    status: string;
    lastActivity: Date | string;
    exitCode?: number | null;
    lastUserInput?: string | null;
    source?: string;
}

interface SDKSession {
    sessionId: string;
    projectPath: string;
    status: string;
    startTime: Date | string;
    lastUserInput?: string | null;
}

interface FileTreeItem {
    path: string;
    name: string;
    type: 'file' | 'directory';
    size?: number;
    lastModified?: Date;
}

interface DirectorySuggestion {
    path: string;
    name: string;
    type: 'directory';
}

interface ProjectRequest extends Request {
    params: {
        projectName: string;
        sessionId?: string;
    };
    query: {
        limit?: string;
        offset?: string;
        force?: string;
        filePath?: string;
        path?: string;
    };
    body: {
        displayName?: string;
        path?: string;
        filePath?: string;
        content?: string;
    };
}

interface BrowseFilesystemResponse {
    path: string;
    suggestions: DirectorySuggestion[];
}

interface SessionMessagesResponse {
    messages: any[];
    total?: number;
    limit?: number;
    offset?: number;
}

interface InternalApiRouterOptions {
    ptySessionsMap: Map<string, PtySession>;
    AI_MASTER_WORKSPACE: string;
    SESSION_STATUS: Record<string, string>;
    wss: WebSocketServer;
}

// Extend Express Application interface to include locals
declare module 'express-serve-static-core' {
    interface Application {
        locals: {
            wss?: WebSocketServer;
            [key: string]: any;
        };
    }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Get active PTY sessions info for API/broadcast
 */
function getActiveSessions(): ActiveSessionInfo[] {
    const ptySessionsMap = getPtySessionsMap();
    const sessions: ActiveSessionInfo[] = [];
    for (const [key, session] of ptySessionsMap) {
        sessions.push({
            key,
            projectPath: session.projectPath,
            sessionId: session.sessionId,
            status: session.status,
            lastActivity: session.lastActivity,
            exitCode: session.exitCode
        });
    }
    return sessions;
}

/**
 * Expand workspace path (handle ~ prefix)
 */
const expandWorkspacePath = (inputPath: string | undefined): string | undefined => {
    if (!inputPath) return inputPath;
    if (inputPath === '~') {
        return WORKSPACES_ROOT;
    }
    if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
        return path.join(WORKSPACES_ROOT, inputPath.slice(2));
    }
    return inputPath;
};

/**
 * Mount all API routes on the Express app
 */
export function mountRoutes(app: Application, PORT: number): void {
    const wss = getWss();
    const ptySessionsMap = getPtySessionsMap();

    // Make WebSocket server available to routes
    app.locals.wss = wss;

    // Mount Internal MCP API Routes (localhost only, no auth required)
    // These endpoints are for local MCP servers like AI Master
    // IMPORTANT: Must be defined BEFORE validateApiKey middleware
    const internalApiRouter = internalApiRoutes({
        ptySessionsMap,
        AI_MASTER_WORKSPACE,
        SESSION_STATUS,
        wss
    } as InternalApiRouterOptions);
    app.use('/api/internal', internalApiRouter);

    // Optional API key validation (if configured)
    app.use('/api', validateApiKey);

    // Authentication routes (public)
    app.use('/api/auth', authRoutes);

    // Projects API Routes (protected)
    app.use('/api/projects', authenticateToken, projectsRoutes);

    // Git API Routes (protected)
    app.use('/api/git', authenticateToken, gitRoutes);

    // MCP API Routes (protected)
    app.use('/api/mcp', authenticateToken, mcpRoutes);

    // Cursor API Routes (protected)
    app.use('/api/cursor', authenticateToken, cursorRoutes);

    // TaskMaster API Routes (protected)
    app.use('/api/taskmaster', authenticateToken, taskmasterRoutes);

    // MCP utilities
    app.use('/api/mcp-utils', authenticateToken, mcpUtilsRoutes);

    // Commands API Routes (protected)
    app.use('/api/commands', authenticateToken, commandsRoutes);

    // Settings API Routes (protected)
    app.use('/api/settings', authenticateToken, settingsRoutes);

    // CLI Authentication API Routes (protected)
    app.use('/api/cli', authenticateToken, cliAuthRoutes);

    // User API Routes (protected)
    app.use('/api/user', authenticateToken, userRoutes);

    // Codex API Routes (protected)
    app.use('/api/codex', authenticateToken, codexRoutes);

    // Search API Routes (protected)
    app.use('/api', authenticateToken, searchRoutes);

    // Agent API Routes (uses API key authentication)
    app.use('/api/agent', agentRoutes);

    // System routes (health check is public, update is protected)
    app.use('/', systemRoutes);

    // AI Master workspace info endpoint (protected)
    app.get('/api/ai-master/workspace', authenticateToken, (req: Request, res: Response) => {
        res.json({
            workspacePath: AI_MASTER_WORKSPACE,
            // The encoded project name that Claude Code will use
            projectName: AI_MASTER_WORKSPACE.replace(/[\\/.\s~_]/g, '-').replace(/^-/, '')
        });
    });

    // Active sessions API endpoint (protected)
    app.get('/api/active-sessions', authenticateToken, (req: Request, res: Response) => {
        // Get PTY sessions
        const ptySessions = getActiveSessions();

        // Get SDK sessions (Claude chat sessions)
        const sdkSessions: SDKSession[] = getActiveClaudeSDKSessions();
        const formattedSdkSessions: ActiveSessionInfo[] = sdkSessions.map((session: SDKSession) => ({
            key: `sdk_${session.sessionId}`,
            projectPath: session.projectPath,
            sessionId: session.sessionId,
            status: session.status,
            lastActivity: session.startTime,
            lastUserInput: session.lastUserInput || null,
            source: 'sdk'
        }));

        // Merge both session types
        const allSessions = [...ptySessions, ...formattedSdkSessions];

        res.json({
            sessions: allSessions,
            statuses: SESSION_STATUS
        });
    });

    // Acknowledge a completed/failed session (removes it from active sessions)
    // Called when user views the session after completion
    app.post('/api/sessions/:sessionId/acknowledge', authenticateToken, (req: Request, res: Response) => {
        const { sessionId } = req.params;
        const removed = acknowledgeSessionCompletion(sessionId);
        res.json({ success: true, removed });
    });

    // API Routes (protected)
    app.get('/api/projects', authenticateToken, async (req: Request, res: Response) => {
        try {
            // Generate new load ID for this operation
            const newLoadId = generateLoadId();
            setCurrentLoadId(newLoadId);

            const projects = await getProjects(broadcastProgress);
            res.json(projects);
        } catch (error: any) {
            res.status(500).json({ error: error.message });
        }
    });

    app.get('/api/projects/:projectName/sessions', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { limit = '5', offset = '0' } = req.query;
            const result = await getSessions(req.params.projectName, parseInt(limit), parseInt(offset));
            res.json(result);
        } catch (error: any) {
            res.status(500).json({ error: error.message });
        }
    });

    // Get messages for a specific session
    app.get('/api/projects/:projectName/sessions/:sessionId/messages', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName, sessionId } = req.params;
            const { limit, offset } = req.query;

            // Parse limit and offset if provided
            const parsedLimit = limit ? parseInt(limit, 10) : null;
            const parsedOffset = offset ? parseInt(offset, 10) : 0;

            const result = await getSessionMessages(projectName, sessionId!, parsedLimit, parsedOffset);

            // Handle both old and new response formats
            if (Array.isArray(result)) {
                // Backward compatibility: no pagination parameters were provided
                res.json({ messages: result } as SessionMessagesResponse);
            } else {
                // New format with pagination info
                res.json(result as SessionMessagesResponse);
            }
        } catch (error: any) {
            res.status(500).json({ error: error.message });
        }
    });

    // Rename project endpoint
    app.put('/api/projects/:projectName/rename', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { displayName } = req.body;
            if (!displayName) {
                return res.status(400).json({ error: 'Display name is required' });
            }
            await renameProject(req.params.projectName, displayName);
            res.json({ success: true });
        } catch (error: any) {
            res.status(500).json({ error: error.message });
        }
    });

    // Delete session endpoint
    app.delete('/api/projects/:projectName/sessions/:sessionId', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName, sessionId } = req.params;
            console.log(`[API] Deleting session: ${sessionId} from project: ${projectName}`);
            await deleteSession(projectName, sessionId!);
            console.log(`[API] Session ${sessionId} deleted successfully`);
            res.json({ success: true });
        } catch (error: any) {
            console.error(`[API] Error deleting session ${req.params.sessionId}:`, error);
            res.status(500).json({ error: error.message });
        }
    });

    // Delete all sessions from a project endpoint
    app.delete('/api/projects/:projectName/sessions', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName } = req.params;
            console.log(`[API] Deleting all sessions from project: ${projectName}`);
            await deleteAllSessions(projectName);
            console.log(`[API] All sessions deleted from project ${projectName}`);
            res.json({ success: true });
        } catch (error: any) {
            console.error(`[API] Error deleting all sessions from project ${req.params.projectName}:`, error);
            res.status(500).json({ error: error.message });
        }
    });

    // Delete project endpoint (force=true to delete with sessions)
    app.delete('/api/projects/:projectName', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName } = req.params;
            const force = req.query.force === 'true';
            await deleteProject(projectName, force);
            res.json({ success: true });
        } catch (error: any) {
            res.status(500).json({ error: error.message });
        }
    });

    // Create project endpoint
    app.post('/api/projects/create', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { path: projectPath } = req.body;

            if (!projectPath || !projectPath.trim()) {
                return res.status(400).json({ error: 'Project path is required' });
            }

            const project = await addProjectManually(projectPath.trim());
            res.json({ success: true, project });
        } catch (error: any) {
            console.error('Error creating project:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Browse filesystem endpoint for project suggestions
    app.get('/api/browse-filesystem', authenticateToken, async (req: Request, res: Response) => {
        try {
            const { path: dirPath } = req.query as { path?: string };

            console.log('[API] Browse filesystem request for path:', dirPath);
            console.log('[API] WORKSPACES_ROOT is:', WORKSPACES_ROOT);
            // Default to home directory if no path provided
            const defaultRoot = WORKSPACES_ROOT;
            let targetPath = dirPath ? expandWorkspacePath(dirPath) : defaultRoot;

            if (!targetPath) {
                return res.status(400).json({ error: 'Invalid path' });
            }

            // Resolve and normalize the path
            targetPath = path.resolve(targetPath);

            // Security check - ensure path is within allowed workspace root
            const validation = await validateWorkspacePath(targetPath);
            if (!validation.valid) {
                return res.status(403).json({ error: validation.error });
            }
            const resolvedPath = validation.resolvedPath || targetPath;

            // Security check - ensure path is accessible
            try {
                await fs.promises.access(resolvedPath);
                const stats = await fs.promises.stat(resolvedPath);

                if (!stats.isDirectory()) {
                    return res.status(400).json({ error: 'Path is not a directory' });
                }
            } catch (err) {
                return res.status(404).json({ error: 'Directory not accessible' });
            }

            // Use existing getFileTree function with shallow depth (only direct children)
            const fileTree = await getFileTree(resolvedPath, 1, 0, false); // maxDepth=1, showHidden=false

            // Filter only directories and format for suggestions
            const directories: DirectorySuggestion[] = fileTree
                .filter((item: FileTreeItem) => item.type === 'directory')
                .map((item: FileTreeItem) => ({
                    path: item.path,
                    name: item.name,
                    type: 'directory' as const
                }))
                .sort((a: DirectorySuggestion, b: DirectorySuggestion) => {
                    const aHidden = a.name.startsWith('.');
                    const bHidden = b.name.startsWith('.');
                    if (aHidden && !bHidden) return 1;
                    if (!aHidden && bHidden) return -1;
                    return a.name.localeCompare(b.name);
                });

            // Add common directories if browsing home directory
            const suggestions: DirectorySuggestion[] = [];
            let resolvedWorkspaceRoot = defaultRoot;
            try {
                resolvedWorkspaceRoot = await fsPromises.realpath(defaultRoot);
            } catch (error) {
                // Use default root as-is if realpath fails
            }
            if (resolvedPath === resolvedWorkspaceRoot) {
                const commonDirs = ['Desktop', 'Documents', 'Projects', 'Development', 'Dev', 'Code', 'workspace'];
                const existingCommon = directories.filter(dir => commonDirs.includes(dir.name));
                const otherDirs = directories.filter(dir => !commonDirs.includes(dir.name));

                suggestions.push(...existingCommon, ...otherDirs);
            } else {
                suggestions.push(...directories);
            }

            const response: BrowseFilesystemResponse = {
                path: resolvedPath,
                suggestions: suggestions
            };

            res.json(response);

        } catch (error) {
            console.error('Error browsing filesystem:', error);
            res.status(500).json({ error: 'Failed to browse filesystem' });
        }
    });

    app.post('/api/create-folder', authenticateToken, async (req: Request, res: Response) => {
        try {
            const { path: folderPath } = req.body as { path?: string };
            if (!folderPath) {
                return res.status(400).json({ error: 'Path is required' });
            }
            const expandedPath = expandWorkspacePath(folderPath);
            if (!expandedPath) {
                return res.status(400).json({ error: 'Invalid path' });
            }
            const resolvedInput = path.resolve(expandedPath);
            const validation = await validateWorkspacePath(resolvedInput);
            if (!validation.valid) {
                return res.status(403).json({ error: validation.error });
            }
            const targetPath = validation.resolvedPath || resolvedInput;
            const parentDir = path.dirname(targetPath);
            try {
                await fs.promises.access(parentDir);
            } catch (err) {
                return res.status(404).json({ error: 'Parent directory does not exist' });
            }
            try {
                await fs.promises.access(targetPath);
                return res.status(409).json({ error: 'Folder already exists' });
            } catch (err) {
                // Folder doesn't exist, which is what we want
            }
            try {
                await fs.promises.mkdir(targetPath, { recursive: false });
                res.json({ success: true, path: targetPath });
            } catch (mkdirError: any) {
                if (mkdirError.code === 'EEXIST') {
                    return res.status(409).json({ error: 'Folder already exists' });
                }
                throw mkdirError;
            }
        } catch (error) {
            console.error('Error creating folder:', error);
            res.status(500).json({ error: 'Failed to create folder' });
        }
    });

    // Read file content endpoint
    app.get('/api/projects/:projectName/file', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName } = req.params;
            const { filePath } = req.query;

            console.log('[DEBUG] File read request:', projectName, filePath);

            // Security: ensure the requested path is inside the project root or allowed directories
            if (!filePath) {
                return res.status(400).json({ error: 'Invalid file path' });
            }

            const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
            if (!projectRoot) {
                return res.status(404).json({ error: 'Project not found' });
            }

            // Handle both absolute and relative paths
            const resolved = path.isAbsolute(filePath)
                ? path.resolve(filePath)
                : path.resolve(projectRoot, filePath);
            const normalizedRoot = path.resolve(projectRoot) + path.sep;

            // Allow access to system temp directories (for screenshots, etc.)
            // and centralized storage for images and other UI data
            const centralizedStoragePath = path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
            const allowedTempPaths = [
                '/tmp/',
                '/private/tmp/',
                '/var/folders/',
                os.tmpdir() + path.sep,
                path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
                centralizedStoragePath, // Centralized image storage
            ];
            const isInProjectRoot = resolved.startsWith(normalizedRoot);
            const isInAllowedTemp = allowedTempPaths.some(p => resolved.startsWith(p));

            if (!isInProjectRoot && !isInAllowedTemp) {
                return res.status(403).json({ error: 'Path must be under project root or temp directory' });
            }

            const content = await fsPromises.readFile(resolved, 'utf8');
            res.json({ content, path: resolved });
        } catch (error: any) {
            console.error('Error reading file:', error);
            if (error.code === 'ENOENT') {
                res.status(404).json({ error: 'File not found' });
            } else if (error.code === 'EACCES') {
                res.status(403).json({ error: 'Permission denied' });
            } else {
                res.status(500).json({ error: error.message });
            }
        }
    });

    // Serve binary file content endpoint (for images, etc.)
    app.get('/api/projects/:projectName/files/content', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName } = req.params;
            const { path: filePath } = req.query;

            console.log('[DEBUG] Binary file serve request:', projectName, filePath);

            // Security: ensure the requested path is inside the project root or allowed directories
            if (!filePath) {
                return res.status(400).json({ error: 'Invalid file path' });
            }

            const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
            if (!projectRoot) {
                return res.status(404).json({ error: 'Project not found' });
            }

            const resolved = path.resolve(filePath);
            const normalizedRoot = path.resolve(projectRoot) + path.sep;

            // Allow access to system temp directories (for screenshots, etc.)
            // and centralized storage for images
            const centralizedStoragePath = path.join(process.cwd(), '.claude-code-ui', 'projects') + path.sep;
            const allowedTempPaths = [
                '/tmp/',
                '/private/tmp/',
                '/var/folders/',
                os.tmpdir() + path.sep,
                path.join(os.homedir(), '.agent-browser', 'tmp') + path.sep,
                centralizedStoragePath, // Centralized image storage
            ];
            const isInProjectRoot = resolved.startsWith(normalizedRoot);
            const isInAllowedTemp = allowedTempPaths.some(p => resolved.startsWith(p));

            if (!isInProjectRoot && !isInAllowedTemp) {
                return res.status(403).json({ error: 'Path must be under project root or temp directory' });
            }

            // Check if file exists
            try {
                await fsPromises.access(resolved);
            } catch (error) {
                return res.status(404).json({ error: 'File not found' });
            }

            // Get file extension and set appropriate content type
            const mimeType = mime.lookup(resolved) || 'application/octet-stream';
            res.setHeader('Content-Type', mimeType);

            // Stream the file
            const fileStream: Readable = fs.createReadStream(resolved);
            fileStream.pipe(res);

            fileStream.on('error', (error: Error) => {
                console.error('Error streaming file:', error);
                if (!res.headersSent) {
                    res.status(500).json({ error: 'Error reading file' });
                }
            });

        } catch (error: any) {
            console.error('Error serving binary file:', error);
            if (!res.headersSent) {
                res.status(500).json({ error: error.message });
            }
        }
    });

    // Save file content endpoint
    app.put('/api/projects/:projectName/file', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            const { projectName } = req.params;
            const { filePath, content } = req.body;

            console.log('[DEBUG] File save request:', projectName, filePath);

            // Security: ensure the requested path is inside the project root
            if (!filePath) {
                return res.status(400).json({ error: 'Invalid file path' });
            }

            if (content === undefined) {
                return res.status(400).json({ error: 'Content is required' });
            }

            const projectRoot = await extractProjectDirectory(projectName).catch(() => null);
            if (!projectRoot) {
                return res.status(404).json({ error: 'Project not found' });
            }

            // Handle both absolute and relative paths
            const resolved = path.isAbsolute(filePath)
                ? path.resolve(filePath)
                : path.resolve(projectRoot, filePath);
            const normalizedRoot = path.resolve(projectRoot) + path.sep;
            if (!resolved.startsWith(normalizedRoot)) {
                return res.status(403).json({ error: 'Path must be under project root' });
            }

            // Write the new content
            await fsPromises.writeFile(resolved, content, 'utf8');

            res.json({
                success: true,
                path: resolved,
                message: 'File saved successfully'
            });
        } catch (error: any) {
            console.error('Error saving file:', error);
            if (error.code === 'ENOENT') {
                res.status(404).json({ error: 'File or directory not found' });
            } else if (error.code === 'EACCES') {
                res.status(403).json({ error: 'Permission denied' });
            } else {
                res.status(500).json({ error: error.message });
            }
        }
    });

    app.get('/api/projects/:projectName/files', authenticateToken, async (req: ProjectRequest, res: Response) => {
        try {
            // Use extractProjectDirectory to get the actual project path
            let actualPath: string | null;
            try {
                actualPath = await extractProjectDirectory(req.params.projectName);
            } catch (error) {
                console.error('Error extracting project directory:', error);
                // Fallback to simple dash replacement
                actualPath = req.params.projectName.replace(/-/g, '/');
            }

            if (!actualPath) {
                return res.status(404).json({ error: 'Project not found' });
            }

            // Check if path exists
            try {
                await fsPromises.access(actualPath);
            } catch (e) {
                return res.status(404).json({ error: `Project path not found: ${actualPath}` });
            }

            const files = await getFileTree(actualPath, 10, 0, true);
            res.json(files);
        } catch (error: any) {
            console.error('[ERROR] File tree error:', error.message);
            res.status(500).json({ error: error.message });
        }
    });

}

/**
 * Mount catch-all route for serving React app
 * This must be called LAST to avoid blocking API routes
 */
export function mountCatchAllRoute(app: Application): void {
    // Serve React app for all other routes (excluding static files)
    app.get('*', (req: Request, res: Response) => {
        // Skip requests for static assets (files with extensions)
        if (path.extname(req.path)) {
            return res.status(404).send('Not found');
        }

        // Only serve index.html for HTML routes, not for static assets
        const indexPath = path.join(__dirname, '../../dist/index.html');

        // Check if dist/index.html exists (production build available)
        if (fs.existsSync(indexPath)) {
            // Set no-cache headers for HTML to prevent service worker issues
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.sendFile(indexPath);
        } else {
            // In development, redirect to Vite dev server only if dist doesn't exist
            res.redirect(`http://localhost:${process.env.VITE_PORT || 5173}`);
        }
    });
}

// Export for backward compatibility
export { getActiveSessions, expandWorkspacePath };