import express from 'express';

import {
  getActualProjectPath,
  validateGitRepository,
  execAsync,
  GIT_READONLY_ENV,
} from '@server/routes/git/shared';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const router = express.Router();

const log = createLogger(import.meta.url);

// Fetch from remote (using smart remote detection)
router.post('/fetch', async (req: Request, res: Response) => {
  const { project } = req.body as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Get current branch and its upstream remote
    const { stdout: currentBranch } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const branch = currentBranch.trim();

    let remoteName = 'origin'; // fallback
    try {
      const { stdout } = await execAsync(`git rev-parse --abbrev-ref ${branch}@{upstream}`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      remoteName = stdout.trim().split('/')[0]; // Extract remote name
    } catch (_error) {
      // No upstream, try to fetch from origin anyway
      log.debug('No upstream configured, using origin as fallback');
    }

    const { stdout } = await execAsync(`git fetch ${remoteName}`, { cwd: projectPath });

    res.json({ success: true, output: stdout || 'Fetch completed successfully', remoteName });
  } catch (error) {
    log.error('Git fetch error:', { err: error });
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    res.status(500).json({
      error: 'Fetch failed',
      details: errorMsg.includes('Could not resolve hostname')
        ? 'Unable to connect to remote repository. Check your internet connection.'
        : errorMsg.includes("fatal: 'origin' does not appear to be a git repository")
          ? 'No remote repository configured. Add a remote with: git remote add origin <url>'
          : errorMsg,
    });
  }
});

// Pull from remote (fetch + merge using smart remote detection)
router.post('/pull', async (req: Request, res: Response) => {
  const { project } = req.body as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Get current branch and its upstream remote
    const { stdout: currentBranch } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
    });
    const branch = currentBranch.trim();

    let remoteName = 'origin'; // fallback
    let remoteBranch = branch; // fallback
    try {
      const { stdout } = await execAsync(`git rev-parse --abbrev-ref ${branch}@{upstream}`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      const tracking = stdout.trim();
      remoteName = tracking.split('/')[0]; // Extract remote name
      remoteBranch = tracking.split('/').slice(1).join('/'); // Extract branch name
    } catch (_error) {
      // No upstream, use fallback
      log.debug('No upstream configured, using origin/branch as fallback');
    }

    const { stdout } = await execAsync(`git pull ${remoteName} ${remoteBranch}`, {
      cwd: projectPath,
    });

    res.json({
      success: true,
      output: stdout || 'Pull completed successfully',
      remoteName,
      remoteBranch,
    });
  } catch (error) {
    log.error('Git pull error:', { err: error });

    // Enhanced error handling for common pull scenarios
    let errorMessage = 'Pull failed';
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    let details = errorMsg;

    if (errorMsg.includes('CONFLICT')) {
      errorMessage = 'Merge conflicts detected';
      details =
        'Pull created merge conflicts. Please resolve conflicts manually in the editor, then commit the changes.';
    } else if (errorMsg.includes('Please commit your changes or stash them')) {
      errorMessage = 'Uncommitted changes detected';
      details = 'Please commit or stash your local changes before pulling.';
    } else if (errorMsg.includes('Could not resolve hostname')) {
      errorMessage = 'Network error';
      details = 'Unable to connect to remote repository. Check your internet connection.';
    } else if (errorMsg.includes("fatal: 'origin' does not appear to be a git repository")) {
      errorMessage = 'Remote not configured';
      details = 'No remote repository configured. Add a remote with: git remote add origin <url>';
    } else if (errorMsg.includes('diverged')) {
      errorMessage = 'Branches have diverged';
      details =
        'Your local branch and remote branch have diverged. Consider fetching first to review changes.';
    }

    res.status(500).json({
      error: errorMessage,
      details: details,
    });
  }
});

// Push commits to remote repository
router.post('/push', async (req: Request, res: Response) => {
  const { project } = req.body as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Get current branch and its upstream remote
    const { stdout: currentBranch } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
    });
    const branch = currentBranch.trim();

    let remoteName = 'origin'; // fallback
    let remoteBranch = branch; // fallback
    try {
      const { stdout } = await execAsync(`git rev-parse --abbrev-ref ${branch}@{upstream}`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      const tracking = stdout.trim();
      remoteName = tracking.split('/')[0]; // Extract remote name
      remoteBranch = tracking.split('/').slice(1).join('/'); // Extract branch name
    } catch (_error) {
      // No upstream, use fallback
      log.debug('No upstream configured, using origin/branch as fallback');
    }

    const { stdout } = await execAsync(`git push ${remoteName} ${remoteBranch}`, {
      cwd: projectPath,
    });

    res.json({
      success: true,
      output: stdout || 'Push completed successfully',
      remoteName,
      remoteBranch,
    });
  } catch (error) {
    log.error('Git push error:', { err: error });

    // Enhanced error handling for common push scenarios
    let errorMessage = 'Push failed';
    let details = error instanceof Error ? error.message : 'Unknown error';

    if (details.includes('rejected')) {
      errorMessage = 'Push rejected';
      details = 'The remote has newer commits. Pull first to merge changes before pushing.';
    } else if (details.includes('non-fast-forward')) {
      errorMessage = 'Non-fast-forward push';
      details = 'Your branch is behind the remote. Pull the latest changes first.';
    } else if (details.includes('Could not resolve hostname')) {
      errorMessage = 'Network error';
      details = 'Unable to connect to remote repository. Check your internet connection.';
    } else if (details.includes("fatal: 'origin' does not appear to be a git repository")) {
      errorMessage = 'Remote not configured';
      details = 'No remote repository configured. Add a remote with: git remote add origin <url>';
    } else if (details.includes('Permission denied')) {
      errorMessage = 'Authentication failed';
      details = 'Permission denied. Check your credentials or SSH keys.';
    } else if (details.includes('no upstream branch')) {
      errorMessage = 'No upstream branch';
      details = 'No upstream branch configured. Use: git push --set-upstream origin <branch>';
    }

    res.status(500).json({
      error: errorMessage,
      details: details,
    });
  }
});

// Publish branch to remote (set upstream and push)
router.post('/publish', async (req: Request, res: Response) => {
  const { project, branch } = req.body as {
    project?: string;
    branch?: string;
  };

  if (!project || !branch) {
    return res.status(400).json({ error: 'Project name and branch are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Get current branch to verify it matches the requested branch
    const { stdout: currentBranch } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const currentBranchName = currentBranch.trim();

    if (currentBranchName !== branch) {
      return res.status(400).json({
        error: `Branch mismatch. Current branch is ${currentBranchName}, but trying to publish ${branch}`,
      });
    }

    // Check if remote exists
    let remoteName = 'origin';
    try {
      const { stdout } = await execAsync('git remote', { cwd: projectPath, env: GIT_READONLY_ENV });
      const remotes = stdout
        .trim()
        .split('\n')
        .filter((r) => r.trim());
      if (remotes.length === 0) {
        return res.status(400).json({
          error: 'No remote repository configured. Add a remote with: git remote add origin <url>',
        });
      }
      remoteName = remotes.includes('origin') ? 'origin' : remotes[0];
    } catch (_error) {
      return res.status(400).json({
        error: 'No remote repository configured. Add a remote with: git remote add origin <url>',
      });
    }

    // Publish the branch (set upstream and push)
    const { stdout } = await execAsync(`git push --set-upstream ${remoteName} ${branch}`, {
      cwd: projectPath,
    });

    res.json({
      success: true,
      output: stdout || 'Branch published successfully',
      remoteName,
      branch,
    });
  } catch (error) {
    log.error('Git publish error:', { err: error });

    // Enhanced error handling for common publish scenarios
    let errorMessage = 'Publish failed';
    let details = error instanceof Error ? error.message : 'Unknown error';

    if (details.includes('rejected')) {
      errorMessage = 'Publish rejected';
      details = 'The remote branch already exists and has different commits. Use push instead.';
    } else if (details.includes('Could not resolve hostname')) {
      errorMessage = 'Network error';
      details = 'Unable to connect to remote repository. Check your internet connection.';
    } else if (details.includes('Permission denied')) {
      errorMessage = 'Authentication failed';
      details = 'Permission denied. Check your credentials or SSH keys.';
    } else if (
      details.includes('fatal:') &&
      details.includes('does not appear to be a git repository')
    ) {
      errorMessage = 'Remote not configured';
      details = 'Remote repository not properly configured. Check your remote URL.';
    }

    res.status(500).json({
      error: errorMessage,
      details: details,
    });
  }
});

export default router;
