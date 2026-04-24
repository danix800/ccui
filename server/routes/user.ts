import { exec } from 'child_process';
import { promisify } from 'util';

import express from 'express';

import { userDb } from '@server/database/db';
import { authenticateToken } from '@server/middleware/auth';
import { getSystemGitConfig } from '@server/utils/gitConfig';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, RequestHandler } from 'express';

const execAsync = promisify(exec);
const log = createLogger(import.meta.url);
const router = express.Router();

// Helper type to access user from request (set by auth middleware)
type UserInfo = {
  id: number;
  username: string;
};

// interface AuthenticatedRequest<P = any, ResBody = any, ReqBody = any> extends Request<
//   P,
//   ResBody,
//   ReqBody
// > {
//   user: {
//     id: number;
//     username: string;
//   };
// }

// interface GitConfigRequestBody {
//   gitName: string;
//   gitEmail: string;
// }

interface GitConfig {
  git_name: string | null;
  git_email: string | null;
}

router.get(
  '/git-config',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const userId = user.id;
      let gitConfig: GitConfig | null = userDb.getGitConfig(userId) as GitConfig | null;

      // If database is empty, try to get from system git config
      if (!gitConfig || (!gitConfig.git_name && !gitConfig.git_email)) {
        const systemConfig = await getSystemGitConfig();

        // If system has values, save them to database for this user
        if (systemConfig.git_name || systemConfig.git_email) {
          userDb.updateGitConfig(userId, systemConfig.git_name || '', systemConfig.git_email || '');
          gitConfig = systemConfig as GitConfig;
          log.info(
            `Auto-populated git config from system for user ${userId}: ${systemConfig.git_name} <${systemConfig.git_email}>`
          );
        }
      }

      res.json({
        success: true,
        gitName: gitConfig?.git_name || null,
        gitEmail: gitConfig?.git_email || null,
      });
    } catch (error) {
      log.error('Error getting git config', { err: error });
      res.status(500).json({ error: 'Failed to get git configuration' });
    }
  }
);

// Apply git config globally via git config --global
router.post(
  '/git-config',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const userId = user.id;
      const { gitName, gitEmail } = req.body as { gitName?: string; gitEmail?: string };

      if (!gitName || !gitEmail) {
        res.status(400).json({ error: 'Git name and email are required' });
        return;
      }

      // Validate email format
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(gitEmail)) {
        res.status(400).json({ error: 'Invalid email format' });
        return;
      }

      userDb.updateGitConfig(userId, gitName, gitEmail);

      // Skip global git config in test environment to avoid contaminating the host
      if (process.env.NODE_ENV !== 'test') {
        try {
          await execAsync(`git config --global user.name "${gitName.replace(/"/g, '\\"')}"`);
          await execAsync(`git config --global user.email "${gitEmail.replace(/"/g, '\\"')}"`);
          log.info(`Applied git config globally: ${gitName} <${gitEmail}>`);
        } catch (gitError) {
          log.error('Error applying git config', { err: gitError });
        }
      }

      res.json({
        success: true,
        gitName,
        gitEmail,
      });
    } catch (error) {
      log.error('Error updating git config', { err: error });
      res.status(500).json({ error: 'Failed to update git configuration' });
    }
  }
);

router.post(
  '/complete-onboarding',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const userId = user.id;
      userDb.completeOnboarding(userId);

      res.json({
        success: true,
        message: 'Onboarding completed successfully',
      });
    } catch (error) {
      log.error('Error completing onboarding', { err: error });
      res.status(500).json({ error: 'Failed to complete onboarding' });
    }
  }
);

router.get(
  '/onboarding-status',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const userId = user.id;
      const hasCompleted = userDb.hasCompletedOnboarding(userId);

      res.json({
        success: true,
        hasCompletedOnboarding: hasCompleted,
      });
    } catch (error) {
      log.error('Error checking onboarding status', { err: error });
      res.status(500).json({ error: 'Failed to check onboarding status' });
    }
  }
);

export default router;
