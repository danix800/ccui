import * as express from 'express';
import { Request, Response } from 'express';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { addProjectManually } from '../../projects.js';
import { validateWorkspacePath, cloneGitHubRepository, getGithubTokenById } from './utils.js';

const router: express.Router = express.Router();

// Define interfaces for request body types
interface CreateWorkspaceRequest {
  workspaceType: 'existing' | 'new';
  path: string;
  githubUrl?: string;
  githubTokenId?: number;
  newGithubToken?: string;
}

interface AuthenticatedRequest extends Request<any, any, CreateWorkspaceRequest> {
  user: {
    id: number;
  };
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
router.post(
  '/create-workspace',
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const {
        workspaceType,
        path: workspacePath,
        githubUrl,
        githubTokenId,
        newGithubToken,
      } = req.body;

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
        } catch (error: any) {
          if (error.code === 'ENOENT') {
            res.status(404).json({ error: 'Workspace path does not exist' });
            return;
          }
          throw error;
        }

        // Add the existing workspace to the project list
        const project = await addProjectManually(absolutePath!);

        res.json({
          success: true,
          project,
          message: 'Existing workspace added successfully',
        });
        return;
      }

      // Handle new workspace creation
      if (workspaceType === 'new') {
        // Create the directory if it doesn't exist
        await fs.mkdir(absolutePath!, { recursive: true });

        // If GitHub URL is provided, clone the repository
        if (githubUrl) {
          let githubToken = null;

          // Get GitHub token if needed
          if (githubTokenId) {
            // Fetch token from database
            const token = await getGithubTokenById(githubTokenId, req.user.id);
            if (!token) {
              // Clean up created directory
              await fs.rm(absolutePath!, { recursive: true, force: true });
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
          const clonePath = path.join(absolutePath!, repoName);

          // Check if clone destination already exists to prevent data loss
          try {
            await fs.access(clonePath);
            res.status(409).json({
              error: 'Directory already exists',
              details: `The destination path "${clonePath}" already exists. Please choose a different location or remove the existing directory.`,
            });
            return;
          } catch (err) {
            // Directory doesn't exist, which is what we want
          }

          // Clone the repository into a subfolder
          try {
            await cloneGitHubRepository(githubUrl, clonePath, githubToken);
          } catch (error: any) {
            // Only clean up if clone created partial data (check if dir exists and is empty or partial)
            try {
              const stats = await fs.stat(clonePath);
              if (stats.isDirectory()) {
                await fs.rm(clonePath, { recursive: true, force: true });
              }
            } catch (cleanupError) {
              // Directory doesn't exist or cleanup failed - ignore
            }
            throw new Error(`Failed to clone repository: ${error.message}`);
          }

          // Add the cloned repo path to the project list
          const project = await addProjectManually(clonePath);

          res.json({
            success: true,
            project,
            message: 'New workspace created and repository cloned successfully',
          });
          return;
        }

        // Add the new workspace to the project list (no clone)
        const project = await addProjectManually(absolutePath!);

        res.json({
          success: true,
          project,
          message: 'New workspace created successfully',
        });
        return;
      }
    } catch (error: any) {
      console.error('Error creating workspace:', error);
      res.status(500).json({
        error: error.message || 'Failed to create workspace',
        details: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      });
    }
  }
);

export default router;
