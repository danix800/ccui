import { promises as fs } from 'fs';
import path from 'path';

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

// Discard changes for a specific file
router.post('/discard', async (req: Request, res: Response) => {
  const { project, file } = req.body as {
    project?: string;
    file?: string;
  };

  if (!project || !file) {
    return res.status(400).json({ error: 'Project name and file path are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Check file status to determine correct discard command
    const { stdout: statusOutput } = await execAsync(`git status --porcelain "${file}"`, {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });

    if (!statusOutput.trim()) {
      return res.status(400).json({ error: 'No changes to discard for this file' });
    }

    const status = statusOutput.substring(0, 2);

    if (status === '??') {
      // Untracked file or directory - delete it
      const filePath = path.join(projectPath, file);
      const stats = await fs.stat(filePath);

      if (stats.isDirectory()) {
        await fs.rm(filePath, { recursive: true, force: true });
      } else {
        await fs.unlink(filePath);
      }
    } else if (status.includes('M') || status.includes('D')) {
      // Modified or deleted file - restore from HEAD
      await execAsync(`git restore "${file}"`, { cwd: projectPath });
    } else if (status.includes('A')) {
      // Added file - unstage it
      await execAsync(`git reset HEAD "${file}"`, { cwd: projectPath });
    }

    res.json({ success: true, message: `Changes discarded for ${file}` });
  } catch (error) {
    log.error('Git discard error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Delete untracked file
router.post('/delete-untracked', async (req: Request, res: Response) => {
  const { project, file } = req.body as {
    project?: string;
    file?: string;
  };

  if (!project || !file) {
    return res.status(400).json({ error: 'Project name and file path are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);
    await validateGitRepository(projectPath);

    // Check if file is actually untracked
    const { stdout: statusOutput } = await execAsync(`git status --porcelain "${file}"`, {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });

    if (!statusOutput.trim()) {
      return res.status(400).json({ error: 'File is not untracked or does not exist' });
    }

    const status = statusOutput.substring(0, 2);

    if (status !== '??') {
      return res
        .status(400)
        .json({ error: 'File is not untracked. Use discard for tracked files.' });
    }

    // Delete the untracked file or directory
    const filePath = path.join(projectPath, file);
    const stats = await fs.stat(filePath);

    if (stats.isDirectory()) {
      // Use rm with recursive option for directories
      await fs.rm(filePath, { recursive: true, force: true });
      res.json({ success: true, message: `Untracked directory ${file} deleted successfully` });
    } else {
      await fs.unlink(filePath);
      res.json({ success: true, message: `Untracked file ${file} deleted successfully` });
    }
  } catch (error) {
    log.error('Git delete untracked error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

export default router;
