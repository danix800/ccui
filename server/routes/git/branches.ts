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

// Get list of branches
router.get('/branches', async (req: Request, res: Response) => {
  const { project } = req.query as { project?: string };

  if (!project) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Validate git repository
    await validateGitRepository(projectPath);

    // Get all branches
    const { stdout } = await execAsync('git branch -a', {
      cwd: projectPath,
      env: GIT_READONLY_ENV,
    });

    // Parse branches
    const branches = stdout
      .split('\n')
      .map((branch) => branch.trim())
      .filter((branch) => branch && !branch.includes('->')) // Remove empty lines and HEAD pointer
      .map((branch) => {
        // Remove asterisk from current branch
        if (branch.startsWith('* ')) {
          return branch.substring(2);
        }
        // Remove remotes/ prefix
        if (branch.startsWith('remotes/origin/')) {
          return branch.substring(15);
        }
        return branch;
      })
      .filter((branch, index, self) => self.indexOf(branch) === index); // Remove duplicates

    res.json({ branches });
  } catch (error) {
    log.error('Git branches error:', { err: error });
    res.json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Checkout branch
router.post('/checkout', async (req: Request, res: Response) => {
  const { project, branch } = req.body as { project?: string; branch?: string };

  if (!project || !branch) {
    return res.status(400).json({ error: 'Project name and branch are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Checkout the branch
    const { stdout } = await execAsync(`git checkout "${branch}"`, { cwd: projectPath });

    res.json({ success: true, output: stdout });
  } catch (error) {
    log.error('Git checkout error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

// Create new branch
router.post('/create-branch', async (req: Request, res: Response) => {
  const { project, branch } = req.body as { project?: string; branch?: string };

  if (!project || !branch) {
    return res.status(400).json({ error: 'Project name and branch name are required' });
  }

  try {
    const projectPath = await getActualProjectPath(project);

    // Create and checkout new branch
    const { stdout } = await execAsync(`git checkout -b "${branch}"`, { cwd: projectPath });

    res.json({ success: true, output: stdout });
  } catch (error) {
    log.error('Git create branch error:', { err: error });
    res.status(500).json({ error: error instanceof Error ? error.message : 'Unknown error' });
  }
});

export default router;
