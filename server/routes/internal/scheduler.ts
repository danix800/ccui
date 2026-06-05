// server/routes/internal/scheduler.ts
import express from 'express';

import {
  createJob,
  deleteJob,
  getJob,
  getJobRuns,
  listJobs,
  setJobStatus,
  updateJob,
  updateNextFireTime,
} from '@server/database/scheduler';
import scheduler from '@server/services/scheduler';
import { getSessionSummaryById } from '@server/services/session-summary-lookup';
import { cronToHuman, getNextFireTime } from '@server/utils/cron';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

const log = createLogger(import.meta.url);

interface SchedulerRouterDeps {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createSchedulerRouter(deps: SchedulerRouterDeps): Router {
  const { localhostOnly } = deps;
  const router = express.Router();

  // POST /scheduler/jobs — Create a job
  router.post('/scheduler/jobs', localhostOnly, express.json(), (req: Request, res: Response) => {
    try {
      const job = createJob(req.body);
      res.status(201).json({ job });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      log.warn('create job failed', { error: msg });
      res.status(400).json({ error: msg });
    }
  });

  // GET /scheduler/jobs — List jobs
  router.get('/scheduler/jobs', localhostOnly, async (req: Request, res: Response) => {
    const projectPath = req.query.project_path as string | undefined;
    const baseJobs = listJobs(projectPath).map((j) => ({
      ...j,
      cron_human: j.cron_expr ? cronToHuman(j.cron_expr) : null,
      skip_if_running: Boolean(j.skip_if_running),
    }));

    const jobs = await Promise.all(
      baseJobs.map(async (j) => {
        if (j.execution_mode !== 'target_session' || !j.target_session_id) {
          return j;
        }
        const summary = await getSessionSummaryById(j.project_path, j.target_session_id);
        return summary ? { ...j, target_session_summary: summary } : j;
      })
    );

    res.json({ jobs });
  });

  // GET /scheduler/jobs/:id — Get a job
  router.get('/scheduler/jobs/:id', localhostOnly, (req: Request, res: Response) => {
    const job = getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.json({
      job: {
        ...job,
        cron_human: job.cron_expr ? cronToHuman(job.cron_expr) : null,
        skip_if_running: Boolean(job.skip_if_running),
      },
    });
  });

  // PATCH /scheduler/jobs/:id — Update a job
  router.patch(
    '/scheduler/jobs/:id',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const job = updateJob(req.params.id, req.body);
        if (!job) return res.status(404).json({ error: 'Job not found' });
        res.json({ job });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        res.status(400).json({ error: msg });
      }
    }
  );

  // DELETE /scheduler/jobs/:id — Delete a job
  router.delete('/scheduler/jobs/:id', localhostOnly, (req: Request, res: Response) => {
    const deleted = deleteJob(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Job not found' });
    res.json({ success: true });
  });

  // POST /scheduler/jobs/:id/pause — Pause a job
  router.post('/scheduler/jobs/:id/pause', localhostOnly, (req: Request, res: Response) => {
    const job = getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (job.status !== 'active') {
      return res.status(400).json({ error: `Cannot pause job with status '${job.status}'` });
    }
    setJobStatus(job.id, 'paused', 'manual');
    res.json({ success: true, status: 'paused' });
  });

  // POST /scheduler/jobs/:id/resume — Resume a job
  router.post('/scheduler/jobs/:id/resume', localhostOnly, (req: Request, res: Response) => {
    const job = getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (job.status !== 'paused') {
      return res.status(400).json({ error: `Cannot resume job with status '${job.status}'` });
    }
    // Recalculate next_fire_time from now
    if (job.cron_expr) {
      const next = getNextFireTime(job.cron_expr);
      if (next) {
        updateNextFireTime(job.id, next.toISOString());
      }
    }
    setJobStatus(job.id, 'active');
    res.json({ success: true, status: 'active' });
  });

  // POST /scheduler/jobs/:id/trigger — Manual trigger (works for active and paused jobs)
  router.post('/scheduler/jobs/:id/trigger', localhostOnly, (req: Request, res: Response) => {
    const job = getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (job.status === 'completed') {
      return res.status(400).json({ error: 'Cannot trigger a completed job' });
    }
    log.info('manual trigger: executing job directly', { jobId: job.id, status: job.status });
    scheduler.triggerJob(job.id).catch((err) => {
      log.error('manual trigger failed', { jobId: job.id, error: String(err) });
    });
    res.json({
      success: true,
      message: 'Job triggered immediately',
    });
  });

  // GET /scheduler/jobs/:id/runs — Get execution history
  router.get('/scheduler/jobs/:id/runs', localhostOnly, (req: Request, res: Response) => {
    const job = getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const limit = parseInt(req.query.limit as string, 10) || 20;
    const offset = parseInt(req.query.offset as string, 10) || 0;
    const runs = getJobRuns(job.id, limit, offset);
    res.json({ runs });
  });

  return router;
}
