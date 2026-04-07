import { promises as fs } from 'fs';
import * as path from 'path';

import * as express from 'express';

import { addProjectManually } from '@server/projects';
import {
  validateWorkspacePath,
  cloneGitHubRepository,
  getGithubTokenById,
} from '@server/routes/projects/utils';
import projectService from '@server/services/project-service';
import { createLogger } from '@server/utils/logger';

import type { ProjectListItem } from '@shared/models/index';
import type { Request, Response, RequestHandler } from 'express';

const log = createLogger(import.meta.url);
const router: express.Router = express.Router();

// Define interfaces for request body types
interface CreateWorkspaceRequest {
  workspaceType: 'existing' | 'new';
  path: string;
  githubUrl?: string;
  githubTokenId?: number;
  newGithubToken?: string;
}

interface UserInfo {
  id: number;
  username?: string;
}

async function resolveCreatedProject(
  projectName: string | undefined,
  projectPath: string | undefined
): Promise<ProjectListItem | null> {
  const projects = await projectService.listProjects({ refresh: true });
  const byName = projectName ? projects.find((p) => p.name === projectName) : undefined;
  if (byName) return byName;
  const byPath = projectPath ? projects.find((p) => p.path === projectPath) : undefined;
  return byPath ?? null;
}

/**
 * Create a new workspace
 * POST /api/projects/create-workspace
 *
 * Body:
 * - workspaceType: 'existing' | 'new'
 * - path: string (workspace path)
 * - githubUrl?: string (optional, for new workspaces)
 * - githubTokenId?: number (optional, ID of stored token)
 * - newGithubToken?: string (optional, one-time token)
 */
router.post('/create-workspace', (async (req: Request, res: Response): Promise<void> => {
  const user = (req as Request & { user: UserInfo }).user;
  try {
    const {
      workspaceType,
      path: workspacePath,
      githubUrl,
      githubTokenId,
      newGithubToken,
    } = req.body as CreateWorkspaceRequest;

    // Validate required fields
    if (!workspaceType || !workspacePath) {
      res.status(400).json({ error: 'workspaceType and path are required' });
      return;
    }

    if (!['existing', 'new'].includes(workspaceType)) {
      res.status(400).json({ error: 'workspaceType must be "existing" or "new"' });
      return;
    }

    // Validate path safety before any operations
    const validation = await validateWorkspacePath(workspacePath);
    if (!validation.valid) {
      res.status(400).json({
        error: 'Invalid workspace path',
        details: validation.error,
      });
      return;
    }

    const absolutePath = validation.resolvedPath;
    if (!absolutePath) {
      res.status(400).json({ error: 'Could not resolve workspace path' });
      return;
    }

    // Handle existing workspace
    if (workspaceType === 'existing') {
      // Check if the path exists
      try {
        await fs.access(absolutePath, fs.constants.F_OK);
        const stats = await fs.stat(absolutePath);

        if (!stats.isDirectory()) {
          res.status(400).json({ error: 'Path exists but is not a directory' });
          return;
        }
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          res.status(404).json({ error: 'Workspace path does not exist' });
          return;
        }
        throw error;
      }

      // Add the existing workspace to the project list
      const project = await addProjectManually(absolutePath);
      const strictProject =
        (await resolveCreatedProject(project.name, project.path)) ??
        ({
          id: project.name,
          name: project.name,
          displayName: project.displayName,
          path: project.path,
          type: 'workspace',
          created_at: new Date().toISOString(),
          sessions: [],
          sessionMeta: { hasMore: false, totalCount: 0 },
        } satisfies ProjectListItem);

      res.json({
        success: true,
        project: strictProject,
        message: 'Existing workspace added successfully',
      });
      return;
    }

    // Handle new workspace creation
    if (workspaceType === 'new') {
      // Create the directory if it doesn't exist
      await fs.mkdir(absolutePath, { recursive: true });

      // If GitHub URL is provided, clone the repository
      if (githubUrl) {
        let githubToken: string | null = null;

        // Get GitHub token if needed
        if (githubTokenId) {
          // Fetch token from database
          const token = await getGithubTokenById(githubTokenId, user.id);
          if (!token) {
            // Clean up created directory
            await fs.rm(absolutePath, { recursive: true, force: true });
            res.status(404).json({ error: 'GitHub token not found' });
            return;
          }
          githubToken = token.github_token;
        } else if (newGithubToken) {
          githubToken = newGithubToken;
        }

        // Extract repo name from URL for the clone destination
        const normalizedUrl = githubUrl.replace(/\/+$/, '').replace(/\.git$/, '');
        const repoName = normalizedUrl.split('/').pop() || 'repository';
        const clonePath = path.join(absolutePath, repoName);

        // Check if clone destination already exists to prevent data loss
        try {
          await fs.access(clonePath);
          res.status(409).json({
            error: 'Directory already exists',
            details: `The destination path "${clonePath}" already exists. Please choose a different location or remove the existing directory.`,
          });
          return;
        } catch (_err) {
          // Directory doesn't exist, which is what we want
        }

        // Clone the repository into a subfolder
        try {
          await cloneGitHubRepository(githubUrl, clonePath, githubToken);
        } catch (error: unknown) {
          // Only clean up if clone created partial data (check if dir exists and is empty or partial)
          try {
            const stats = await fs.stat(clonePath);
            if (stats.isDirectory()) {
              await fs.rm(clonePath, { recursive: true, force: true });
            }
          } catch (_cleanupError) {
            // Directory doesn't exist or cleanup failed - ignore
          }
          throw new Error(`Failed to clone repository: ${(error as Error).message}`);
        }

        // Add the cloned repo path to the project list
        const project = await addProjectManually(clonePath);
        const strictProject =
          (await resolveCreatedProject(project.name, project.path)) ??
          ({
            id: project.name,
            name: project.name,
            displayName: project.displayName,
            path: project.path,
            type: 'workspace',
            created_at: new Date().toISOString(),
            sessions: [],
            sessionMeta: { hasMore: false, totalCount: 0 },
          } satisfies ProjectListItem);

        res.json({
          success: true,
          project: strictProject,
          message: 'New workspace created and repository cloned successfully',
        });
        return;
      }

      // Add the new workspace to the project list (no clone)
      const project = await addProjectManually(absolutePath);
      const strictProject =
        (await resolveCreatedProject(project.name, project.path)) ??
        ({
          id: project.name,
          name: project.name,
          displayName: project.displayName,
          path: project.path,
          type: 'workspace',
          created_at: new Date().toISOString(),
          sessions: [],
          sessionMeta: { hasMore: false, totalCount: 0 },
        } satisfies ProjectListItem);

      res.json({
        success: true,
        project: strictProject,
        message: 'New workspace created successfully',
      });
      return;
    }
  } catch (error: unknown) {
    log.error('error creating workspace', { err: error });
    res.status(500).json({
      error: (error as Error).message || 'Failed to create workspace',
      details: process.env.NODE_ENV === 'development' ? (error as Error).stack : undefined,
    });
  }
}) as RequestHandler);

export default router;
