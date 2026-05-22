import { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';

import { getActiveClaudeSDKSessions } from '@server/claude-sdk';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

const log = createLogger(import.meta.url);

interface ScheduledTasksDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

/** Parsed cron fields (minute, hour, dom, month, dow) */
interface CronFields {
  minute: number[];
  hour: number[];
  dom: number[];
  month: number[];
  dow: number[];
}

/**
 * Parse a single cron field into an array of matching values.
 * Supports: *, specific values, ranges (1-5), steps (star/5, 1-10/2), and lists (1,3,5).
 */
export function parseCronField(field: string, min: number, max: number): number[] {
  const values: number[] = [];

  for (const part of field.split(',')) {
    const trimmed = part.trim();

    // Handle step notation: */5 or 1-10/2
    const stepMatch = trimmed.match(/^(.+)\/(\d+)$/);
    if (stepMatch) {
      const step = parseInt(stepMatch[2], 10);
      let rangeStart = min;
      let rangeEnd = max;

      if (stepMatch[1] !== '*') {
        const rangeParts = stepMatch[1].split('-');
        rangeStart = parseInt(rangeParts[0], 10);
        if (rangeParts.length === 2) {
          rangeEnd = parseInt(rangeParts[1], 10);
        }
      }

      for (let i = rangeStart; i <= rangeEnd; i += step) {
        values.push(i);
      }
      continue;
    }

    // Handle wildcard
    if (trimmed === '*') {
      for (let i = min; i <= max; i++) {
        values.push(i);
      }
      continue;
    }

    // Handle range: 1-5
    const rangeMatch = trimmed.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      for (let i = start; i <= end; i++) {
        values.push(i);
      }
      continue;
    }

    // Specific value
    const val = parseInt(trimmed, 10);
    if (!isNaN(val)) {
      values.push(val);
    }
  }

  return values.sort((a, b) => a - b);
}

/** Parse a 5-field cron expression into structured fields. */
export function parseCronExpression(cron: string): CronFields | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return null;

  try {
    return {
      minute: parseCronField(parts[0], 0, 59),
      hour: parseCronField(parts[1], 0, 23),
      dom: parseCronField(parts[2], 1, 31),
      month: parseCronField(parts[3], 1, 12),
      dow: parseCronField(parts[4], 0, 6),
    };
  } catch {
    return null;
  }
}

/** Calculate the next fire time from a cron expression, starting from `after`. */
export function getNextFireTime(cron: string, after: Date = new Date()): Date | null {
  const fields = parseCronExpression(cron);
  if (!fields) return null;

  // Walk forward minute by minute, up to 366 days
  const maxIterations = 366 * 24 * 60;
  const candidate = new Date(after);
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  for (let i = 0; i < maxIterations; i++) {
    const m = candidate.getMinutes();
    const h = candidate.getHours();
    const dom = candidate.getDate();
    const mon = candidate.getMonth() + 1; // 1-indexed
    const dow = candidate.getDay(); // 0=Sun

    if (
      fields.minute.includes(m) &&
      fields.hour.includes(h) &&
      fields.dom.includes(dom) &&
      fields.month.includes(mon) &&
      fields.dow.includes(dow)
    ) {
      return candidate;
    }

    candidate.setMinutes(candidate.getMinutes() + 1);
  }

  return null;
}

/** Convert a cron expression to a human-readable string. */
export function cronToHuman(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;

  const [minute, hour, dom, month, dow] = parts;

  // Every N minutes: */N * * * *
  if (hour === '*' && dom === '*' && month === '*' && dow === '*') {
    const stepMatch = minute.match(/^\*\/(\d+)$/);
    if (stepMatch) return `Every ${stepMatch[1]} min`;
    if (minute === '*') return 'Every minute';
  }

  // Hourly: M * * * *
  if (/^\d+$/.test(minute) && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    return `Hourly at :${minute.padStart(2, '0')}`;
  }

  // Daily: M H * * *
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && month === '*' && dow === '*') {
    return `Daily at ${hour}:${minute.padStart(2, '0')}`;
  }

  // Weekdays: M H * * 1-5
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && month === '*' && dow === '1-5') {
    return `Weekdays at ${hour}:${minute.padStart(2, '0')}`;
  }

  return cron;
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
