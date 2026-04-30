/**
 * Debug API Routes
 *
 * Memory diagnostics and debugging endpoints.
 * Available in all environments.
 */

import { exec } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import v8 from 'v8';

import express from 'express';

import { getProjectRoot, getServerDir } from '@server/index/config';
import { getConnectedClients, getPtySessionsMap, getWss } from '@server/index/shared-state';
import {
  getCurrentMemory,
  getMemorySamples,
  startMemoryMonitor,
} from '@server/middleware/memory-monitor';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const logger = createLogger(import.meta.url);

// Declare global.gc that may be exposed via --expose-gc
declare const gc: (() => void) | undefined;

const router = express.Router();

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory — current memory snapshot
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory', (_req: Request, res: Response): void => {
  const memUsage = process.memoryUsage();
  const heapStats = v8.getHeapStatistics();

  res.json({
    timestamp: Date.now(),
    processMemory: {
      rss: memUsage.rss,
      heapTotal: memUsage.heapTotal,
      heapUsed: memUsage.heapUsed,
      external: memUsage.external,
      arrayBuffers: memUsage.arrayBuffers,
    },
    v8Heap: {
      totalHeapSize: heapStats.total_heap_size,
      totalHeapSizeExecutable: heapStats.total_heap_size_executable,
      totalPhysicalSize: heapStats.total_physical_size,
      totalAvailableSize: heapStats.total_available_size,
      usedHeapSize: heapStats.used_heap_size,
      heapSizeLimit: heapStats.heap_size_limit,
      mallocedMemory: heapStats.malloced_memory,
      peakMallocedMemory: heapStats.peak_malloced_memory,
      numberOfNativeContexts: heapStats.number_of_native_contexts,
      numberOfDetachedContexts: heapStats.number_of_detached_contexts,
    },
    uptime: process.uptime(),
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/samples — time-series from background monitor
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/samples', (_req: Request, res: Response): void => {
  res.json({
    samples: getMemorySamples(),
    current: getCurrentMemory(),
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/sample — on-demand sampling over a duration
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/sample', (req: Request, res: Response): void => {
  const duration = Math.min(Number(req.query.duration) || 60, 300); // max 5 min
  const interval = Math.max(Number(req.query.interval) || 5, 1); // min 1s
  const totalSamples = Math.floor(duration / interval);

  const collected: { timestamp: number; rss: number; heapUsed: number; heapTotal: number }[] = [];

  let count = 0;
  const timer = setInterval(() => {
    const mem = process.memoryUsage();
    collected.push({
      timestamp: Date.now(),
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
    });
    count++;
    if (count >= totalSamples) {
      clearInterval(timer);
      res.json({
        duration,
        interval,
        samplesCollected: collected.length,
        samples: collected,
      });
    }
  }, interval * 1000);

  // Safety: ensure response is sent even if something goes wrong
  req.on('close', () => {
    clearInterval(timer);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debug/memory/gc — trigger manual garbage collection
// ──────────────────────────────────────────────────────────────────────────────

router.post('/memory/gc', (_req: Request, res: Response): void => {
  if (typeof gc !== 'function') {
    res.status(400).json({
      error: 'GC not exposed. Start the server with --expose-gc flag.',
      hint: 'Add NODE_OPTIONS="--expose-gc" to your environment or modify the start script.',
    });
    return;
  }

  const before = process.memoryUsage();
  gc();
  const after = process.memoryUsage();

  res.json({
    before: {
      rss: before.rss,
      heapUsed: before.heapUsed,
      heapTotal: before.heapTotal,
    },
    after: {
      rss: after.rss,
      heapUsed: after.heapUsed,
      heapTotal: after.heapTotal,
    },
    freed: {
      rss: before.rss - after.rss,
      heapUsed: before.heapUsed - after.heapUsed,
      heapTotal: before.heapTotal - after.heapTotal,
    },
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/debug/memory/heap-snapshot — write V8 heap snapshot to file
// ──────────────────────────────────────────────────────────────────────────────

router.post('/memory/heap-snapshot', (_req: Request, res: Response): void => {
  try {
    const snapshotDir = path.join(getServerDir(), '../.debug');
    if (!fs.existsSync(snapshotDir)) {
      fs.mkdirSync(snapshotDir, { recursive: true });
    }

    const filename = `heap-${Date.now()}.heapsnapshot`;
    const filepath = path.join(snapshotDir, filename);

    v8.writeHeapSnapshot(filepath);

    logger.info(`Heap snapshot written to ${filepath}`);

    res.json({
      path: filepath,
      filename,
      size: fs.statSync(filepath).size,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to write heap snapshot', details: message });
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/debug/memory/event-listeners — EventEmitter listener stats
// ──────────────────────────────────────────────────────────────────────────────

router.get('/memory/event-listeners', (_req: Request, res: Response): void => {
  const stats: Record<string, unknown> = {};

  // Process-level listeners
  const processEvents = process.eventNames();
  stats.process = {
    totalListeners: processEvents.reduce((sum, evt) => sum + process.listenerCount(evt), 0),
    events: Object.fromEntries(processEvents.map((evt) => [evt, process.listenerCount(evt)])),
    maxListeners: process.getMaxListeners(),
  };

  // WebSocket server listeners
  const wss = getWss();
  if (wss) {
    const wssEvents = wss.eventNames();
    stats.websocketServer = {
      totalListeners: wssEvents.reduce((sum, evt) => sum + wss.listenerCount(evt), 0),
      events: Object.fromEntries(wssEvents.map((evt) => [evt, wss.listenerCount(evt)])),
      connectedClients: getConnectedClients().size,
    };
  }

  // PTY session count
  const ptySessions = getPtySessionsMap();
  stats.ptySessions = {
    activeCount: ptySessions.size,
    sessions: Array.from(ptySessions.entries()).map(([key, info]) => ({
      key,
      status: info.status ?? 'unknown',
      hasWebSocket: !!info.ws,
    })),
  };

  // Global EventEmitter default max listeners
  stats.defaultMaxListeners = EventEmitter.defaultMaxListeners;

  res.json(stats);
});

// ──────────────────────────────────────────────────────────────────────────────
// Worktree management endpoints
// ──────────────────────────────────────────────────────────────────────────────

const execAsync = promisify(exec);

/**
 * Environment variables for read-only git operations.
 * Prevents index.lock creation during status/rev-parse calls.
 */
const GIT_READONLY_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };

interface DevServerState {
  server?: {
    pid: number;
    port: number;
    startedAt: string;
    worktree?: string;
    mode?: 'development' | 'production';
    commitSha?: string;
  };
  client?: {
    pid: number;
    port: number;
  };
}

interface WorktreeGitInfo {
  headCommit: string;
  dirty: boolean;
  startedCommit: string | null;
  drifted: boolean;
}

interface WorktreeInfo {
  name: string;
  path: string;
  branch: string;
  isMain: boolean;
  hasLog: boolean;
  server: {
    running: boolean;
    pid: number;
    port: number;
    startedAt: string;
    mode: string;
    clientPort: number | null;
    commitSha: string | null;
  } | null;
  git: WorktreeGitInfo | null;
}

function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse `git worktree list --porcelain` output into structured data.
 * Works from any worktree — always returns the full list.
 */
async function listGitWorktrees(): Promise<
  Array<{ path: string; branch: string; isMain: boolean }>
> {
  const { stdout } = await execAsync('git worktree list --porcelain', {
    cwd: getProjectRoot(),
    timeout: 5000,
    env: GIT_READONLY_ENV,
  });

  const result: Array<{ path: string; branch: string; isMain: boolean }> = [];
  let current: { path: string; branch: string } | null = null;
  let isFirst = true;

  for (const line of stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current) {
        result.push({ ...current, isMain: isFirst && result.length === 0 });
        isFirst = false;
      }
      current = { path: line.slice('worktree '.length), branch: '' };
    } else if (line.startsWith('branch ') && current) {
      // e.g. "branch refs/heads/feature/foo" -> "feature/foo"
      current.branch = line.slice('branch '.length).replace('refs/heads/', '');
    } else if (line === '' && current) {
      result.push({ ...current, isMain: result.length === 0 });
      current = null;
      isFirst = false;
    }
  }
  if (current) {
    result.push({ ...current, isMain: result.length === 0 });
  }

  return result;
}

/**
 * Read server status from a worktree's .claude-code-ui/dev-server.json,
 * matching the logic in dev-manager.js's status() function.
 */
function readServerStatus(wtPath: string): WorktreeInfo['server'] {
  const stateFile = path.join(wtPath, '.claude-code-ui', 'dev-server.json');
  if (!fs.existsSync(stateFile)) return null;

  try {
    const raw = fs.readFileSync(stateFile, 'utf8');
    const state = JSON.parse(raw) as DevServerState;
    if (!state.server?.pid || !state.server?.port) return null;

    const serverAlive = isProcessRunning(state.server.pid);
    const clientAlive = state.client?.pid ? isProcessRunning(state.client.pid) : false;
    const running = serverAlive || clientAlive;

    return {
      running,
      pid: state.server.pid,
      port: state.server.port,
      startedAt: state.server.startedAt ?? '',
      mode: state.server.mode ?? 'development',
      clientPort: running && state.client?.port ? state.client.port : null,
      commitSha: state.server.commitSha ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Get git HEAD commit and dirty status for a worktree path.
 */
async function getWorktreeGitInfo(
  wtPath: string,
  startedCommit: string | null
): Promise<WorktreeGitInfo | null> {
  try {
    const [headResult, statusResult] = await Promise.all([
      execAsync('git rev-parse --short=7 HEAD', { cwd: wtPath, env: GIT_READONLY_ENV }),
      execAsync('git status --porcelain', { cwd: wtPath, env: GIT_READONLY_ENV }).catch(() => ({
        stdout: '',
        stderr: '',
      })),
    ]);
    const headCommit = headResult.stdout.trim();
    const dirty = statusResult.stdout.trim().length > 0;
    const drifted = startedCommit !== null && startedCommit !== headCommit;
    return { headCommit, dirty, startedCommit, drifted };
  } catch {
    return null;
  }
}

// GET /api/debug/worktrees — list all worktrees and their server status
router.get('/worktrees', async (_req: Request, res: Response): Promise<void> => {
  try {
    const gitWorktrees = await listGitWorktrees();
    const currentPath = path.resolve(getProjectRoot());
    const worktrees: WorktreeInfo[] = await Promise.all(
      gitWorktrees.map(async (wt) => {
        const server = readServerStatus(wt.path);
        const startedCommit = server?.running ? (server.commitSha ?? null) : null;
        const git = await getWorktreeGitInfo(wt.path, startedCommit);

        return {
          name: path.basename(wt.path),
          path: wt.path,
          branch: wt.branch,
          isMain: wt.isMain,
          hasLog: fs.existsSync(path.join(wt.path, '.claude-code-ui', 'server.log')),
          server,
          git,
        };
      })
    );

    res.json({ worktrees, currentPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to list worktrees', details: message });
  }
});

// POST /api/debug/worktrees/:name/start — start server in a worktree
// Main worktree uses prod:start, other worktrees use dev:start
router.post('/worktrees/:name/start', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.params;
    const worktrees = await listGitWorktrees();
    const match = worktrees.find((wt) => path.basename(wt.path) === name);

    if (!match) {
      res.status(404).json({ error: `Worktree "${name}" not found` });
      return;
    }

    const cmd = match.isMain ? 'npm run prod:start' : 'npm run dev:start';
    const { stdout, stderr } = await execAsync(cmd, {
      cwd: match.path,
      timeout: 30000,
    });

    res.json({ success: true, stdout: stdout.trim(), stderr: stderr.trim() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to start server', details: message });
  }
});

// POST /api/debug/worktrees/:name/stop — stop server in a worktree
// Main worktree uses prod:stop, other worktrees use dev:stop
router.post('/worktrees/:name/stop', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.params;
    const worktrees = await listGitWorktrees();
    const match = worktrees.find((wt) => path.basename(wt.path) === name);

    if (!match) {
      res.status(404).json({ error: `Worktree "${name}" not found` });
      return;
    }

    const cmd = match.isMain ? 'npm run prod:stop' : 'npm run dev:stop';
    const { stdout, stderr } = await execAsync(cmd, {
      cwd: match.path,
      timeout: 15000,
    });

    res.json({ success: true, stdout: stdout.trim(), stderr: stderr.trim() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to stop server', details: message });
  }
});

// GET /api/debug/worktrees/:name/log — read tail of .claude-code-ui/server.log
router.get('/worktrees/:name/log', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.params;
    const lines = parseInt(String(req.query.lines ?? '100'), 10);
    const worktrees = await listGitWorktrees();
    const match = worktrees.find((wt) => path.basename(wt.path) === name);

    if (!match) {
      res.status(404).json({ error: `Worktree "${name}" not found` });
      return;
    }

    const logPath = path.join(match.path, '.claude-code-ui', 'server.log');
    if (!fs.existsSync(logPath)) {
      res.json({ content: '', exists: false });
      return;
    }

    const content = fs.readFileSync(logPath, 'utf8');
    const allLines = content.split('\n');
    const tail = allLines.slice(-lines).join('\n');

    res.json({ content: tail, exists: true, totalLines: allLines.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: 'Failed to read log', details: message });
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// Initialization: start background memory monitor
// ──────────────────────────────────────────────────────────────────────────────

startMemoryMonitor();

export default router;
