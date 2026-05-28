import { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';

import { getActiveClaudeSDKSessions } from '@server/claude-sdk';
import { cronToHuman, getNextFireTime } from '@server/utils/cron';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

const log = createLogger(import.meta.url);

interface ScheduledTasksDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

interface RawScheduledTask {
  id?: string;
  cron?: string;
  prompt?: string;
  recurring?: boolean;
  durable?: boolean;
  createdAt?: string;
  lastFiredAt?: string;
  sessionId?: string;
  [key: string]: unknown;
}

export interface ScheduledTaskInfo {
  id: string;
  cron: string;
  cronHuman: string;
  prompt: string;
  promptPreview: string;
  recurring: boolean;
  durable: boolean;
  createdAt: string | null;
  lastFiredAt: string | null;
  sessionId: string | null;
  sessionActive: boolean;
  nextFireTime: string | null;
}

export default function createScheduledTasksRouter(deps: ScheduledTasksDependencies): Router {
  const { localhostOnly } = deps;
  const router = express.Router();

  router.get('/scheduled-tasks', localhostOnly, async (req: Request, res: Response) => {
    const projectPath = req.query.projectPath as string | undefined;

    if (!projectPath) {
      return res.status(400).json({ error: 'projectPath query parameter is required' });
    }

    const tasksFile = path.join(projectPath, '.claude', 'scheduled_tasks.json');

    try {
      let rawContent: string;
      try {
        rawContent = await fsPromises.readFile(tasksFile, 'utf8');
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          log.debug('scheduled_tasks.json not found', { projectPath });
          return res.json({ tasks: [] });
        }
        throw err;
      }

      let rawTasks: RawScheduledTask[];
      try {
        const parsed: unknown = JSON.parse(rawContent);
        // Support both formats: bare array [] or object wrapper { tasks: [] }
        if (Array.isArray(parsed)) {
          rawTasks = parsed as RawScheduledTask[];
        } else if (
          parsed &&
          typeof parsed === 'object' &&
          'tasks' in parsed &&
          Array.isArray((parsed as { tasks: unknown }).tasks)
        ) {
          rawTasks = (parsed as { tasks: RawScheduledTask[] }).tasks;
        } else {
          log.warn('scheduled_tasks.json has unexpected format', { projectPath });
          return res.json({ tasks: [] });
        }
      } catch {
        log.warn('scheduled_tasks.json contains invalid JSON', { projectPath });
        return res.json({ tasks: [] });
      }

      // Build a set of active session IDs for quick lookup
      const activeSessions = getActiveClaudeSDKSessions();
      const activeSessionIds = new Set(activeSessions.map((s) => s.sessionId));

      const now = new Date();
      const tasks: ScheduledTaskInfo[] = rawTasks
        .filter((t) => t && typeof t === 'object')
        .map((raw) => {
          const cron = typeof raw.cron === 'string' ? raw.cron : '';
          const prompt = typeof raw.prompt === 'string' ? raw.prompt : '';
          const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId : null;

          const nextFire = cron ? getNextFireTime(cron, now) : null;

          return {
            id: typeof raw.id === 'string' ? raw.id : crypto.randomUUID(),
            cron,
            cronHuman: cron ? cronToHuman(cron) : '',
            prompt,
            promptPreview: prompt.length > 80 ? prompt.slice(0, 80) + '...' : prompt,
            recurring: raw.recurring !== false,
            durable: raw.durable === true,
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
            lastFiredAt: typeof raw.lastFiredAt === 'string' ? raw.lastFiredAt : null,
            sessionId,
            sessionActive: sessionId ? activeSessionIds.has(sessionId) : false,
            nextFireTime: nextFire ? nextFire.toISOString() : null,
          };
        });

      log.debug('returning scheduled tasks', { projectPath, count: tasks.length });
      res.json({ tasks });
    } catch (err) {
      log.error('failed to read scheduled tasks', { projectPath, err });
      res.status(500).json({ error: 'Failed to read scheduled tasks' });
    }
  });

  return router;
}
