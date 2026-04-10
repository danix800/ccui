import { promises as fs } from 'fs';
import path from 'path';

import express from 'express';

import {
  getActualProjectPath,
  validateGitRepository,
  stripDiffHeaders,
  execAsync,
  GIT_READONLY_ENV,
} from '@server/routes/git/shared';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const router = express.Router();

const log = createLogger(import.meta.url);

// Get git status for a project
router.get('/status', async (req: Request, res: Response) => {
  const { project } = req.query as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Get current branch - handle case where there are no commits yet
    let branch = 'main';
    let hasCommits = true;
    try {
      const { stdout: branchOutput } = await execAsync('git rev-parse --abbrev-ref HEAD', {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      branch = branchOutput.trim();
    } catch (error) {
      // No HEAD exists - repository has no commits yet
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      if (errorMsg.includes('unknown revision') || errorMsg.includes('ambiguous argument')) {
        hasCommits = false;
        branch = 'main';
      } else {
        throw error;
      }
    }

    // Get git status
    const { stdout: statusOutput } = await execAsync('git status --porcelain', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });

    const modified: string[] = [];
    const added: string[] = [];
    const deleted: string[] = [];
    const untracked: string[] = [];

    statusOutput.split('\n').forEach((line) => {
      if (!line.trim()) return;

      const status = line.substring(0, 2);
      const file = line.substring(3);

      if (status === 'M ' || status === ' M' || status === 'MM') {
        modified.push(file);
      } else if (status === 'A ' || status === 'AM') {
        added.push(file);
      } else if (status === 'D ' || status === ' D') {
        deleted.push(file);
      } else if (status === '??') {
        untracked.push(file);
      }
    });

    res.json({
      branch,
      hasCommits,
      modified,
      added,
      deleted,
      untracked,
    });
  } catch (error) {
    log.error('Git status error:', { err: error });
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    res.json({
      error:
        errorMsg.includes('not a git repository') ||
        errorMsg.includes('Project directory is not a git repository')
          ? errorMsg
          : 'Git operation failed',
      details:
        errorMsg.includes('not a git repository') ||
        errorMsg.includes('Project directory is not a git repository')
          ? errorMsg
          : `Failed to get git status: ${errorMsg}`,
    });
  }
});

// Get diff for a specific file
router.get('/diff', async (req: Request, res: Response) => {
  const { project, file } = req.query as {
    project?: string;
    file?: string;
  };

  if (!project || !file) {
    return res.status(400).json({ error: 'Project name and file path are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Check if file is untracked or deleted
    const { stdout: statusOutput } = await execAsync(`git status --porcelain "${file}"`, {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const isUntracked = statusOutput.startsWith('??');
    const isDeleted = statusOutput.trim().startsWith('D ') || statusOutput.trim().startsWith(' D');

    let diff: string;
    if (isUntracked) {
      // For untracked files, show the entire file content as additions
      const filePath = path.join(projectPath, file);
      const stats = await fs.stat(filePath);

      if (stats.isDirectory()) {
        // For directories, show a simple message
        diff = `Directory: ${file}\n(Cannot show diff for directories)`;
      } else {
        const fileContent = await fs.readFile(filePath, 'utf-8');
        const lines = fileContent.split('\n');
        diff =
          `--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n` +
          lines.map((line) => `+${line}`).join('\n');
      }
    } else if (isDeleted) {
      // For deleted files, show the entire file content from HEAD as deletions
      const { stdout: fileContent } = await execAsync(`git show HEAD:"${file}"`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      const lines = fileContent.split('\n');
      diff =
        `--- a/${file}\n+++ /dev/null\n@@ -1,${lines.length} +0,0 @@\n` +
        lines.map((line) => `-${line}`).join('\n');
    } else {
      // Get diff for tracked files
      // First check for unstaged changes (working tree vs index)
      const { stdout: unstagedDiff } = await execAsync(`git diff -- "${file}"`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });

      if (unstagedDiff) {
        // Show unstaged changes if they exist
        diff = stripDiffHeaders(unstagedDiff);
      } else {
        // If no unstaged changes, check for staged changes (index vs HEAD)
        const { stdout: stagedDiff } = await execAsync(`git diff --cached -- "${file}"`, {
          cwd: projectPath,
          env: GIT_READONLY_ENV,
        });
        diff = stripDiffHeaders(stagedDiff) || '';
      }
    }

    res.json({ diff });
  } catch (error) {
    log.error('Git diff error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Get file content with diff information for CodeEditor
router.get('/file-with-diff', async (req: Request, res: Response) => {
  const { project, file } = req.query as {
    project?: string;
    file?: string;
  };

  if (!project || !file) {
    return res.status(400).json({ error: 'Project name and file path are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Check file status
    const { stdout: statusOutput } = await execAsync(`git status --porcelain "${file}"`, {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const isUntracked = statusOutput.startsWith('??');
    const isDeleted = statusOutput.trim().startsWith('D ') || statusOutput.trim().startsWith(' D');

    let currentContent = '';
    let oldContent = '';

    if (isDeleted) {
      // For deleted files, get content from HEAD
      const { stdout: headContent } = await execAsync(`git show HEAD:"${file}"`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      oldContent = headContent;
      currentContent = headContent; // Show the deleted content in editor
    } else {
      // Get current file content
      const filePath = path.join(projectPath, file);
      const stats = await fs.stat(filePath);

      if (stats.isDirectory()) {
        // Cannot show content for directories
        return res.status(400).json({ error: 'Cannot show diff for directories' });
      }

      currentContent = await fs.readFile(filePath, 'utf-8');

      if (!isUntracked) {
        // Get the old content from HEAD for tracked files
        try {
          const { stdout: headContent } = await execAsync(`git show HEAD:"${file}"`, {
            cwd: projectPath,
            env: GIT_READONLY_ENV,
          });
          oldContent = headContent;
        } catch (_error) {
          // File might be newly added to git (staged but not committed)
          oldContent = '';
        }
      }
    }

    res.json({
      currentContent,
      oldContent,
      isDeleted,
      isUntracked,
    });
  } catch (error) {
    log.error('Git file-with-diff error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Get remote status (ahead/behind commits with smart remote detection)
router.get('/remote-status', async (req: Request, res: Response) => {
  const { project } = req.query as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Get current branch
    const { stdout: currentBranch } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });
    const branch = currentBranch.trim();

    // Check if there's a remote tracking branch (smart detection)
    let trackingBranch;
    let remoteName;
    try {
      const { stdout } = await execAsync(`git rev-parse --abbrev-ref ${branch}@{upstream}`, {
        cwd: projectPath,
        env: GIT_READONLY_ENV,
      });
      trackingBranch = stdout.trim();
      remoteName = trackingBranch.split('/')[0]; // Extract remote name (e.g., "origin/main" -> "origin")
    } catch (_error) {
      // No upstream branch configured - but check if we have remotes
      let hasRemote = false;
      let remoteName = null;
      try {
        const { stdout } = await execAsync('git remote', {
          cwd: projectPath,
          env: GIT_READONLY_ENV,
        });
        const remotes = stdout
          .trim()
          .split('\n')
          .filter((r) => r.trim());
        if (remotes.length > 0) {
          hasRemote = true;
          remoteName = remotes.includes('origin') ? 'origin' : remotes[0];
        }
      } catch (_remoteError) {
        // No remotes configured
      }

      return res.json({
        hasRemote,
        hasUpstream: false,
        branch,
        remoteName,
        message: 'No remote tracking branch configured',
      });
    }

    // Get ahead/behind counts
    const { stdout: countOutput } = await execAsync(
      `git rev-list --count --left-right ${trackingBranch}...HEAD`,
      { cwd: projectPath, env: GIT_READONLY_ENV }
    );

    const [behind, ahead] = countOutput.trim().split('\t').map(Number);

    res.json({
      hasRemote: true,
      hasUpstream: true,
      branch,
      remoteBranch: trackingBranch,
      remoteName,
      ahead: ahead || 0,
      behind: behind || 0,
      isUpToDate: ahead === 0 && behind === 0,
    });
  } catch (error) {
    log.error('Git remote status error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

export default router;
