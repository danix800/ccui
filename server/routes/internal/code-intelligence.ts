import fs from 'fs';
import path from 'path';

import express from 'express';

import { getCodeIntelligenceService } from '@server/code-intelligence/index';
import { createLogger } from '@server/utils/logger';

import type { QueryEngine } from '@server/code-intelligence/query';
import type { Request, Response, Router } from 'express';

interface CodeIntelligenceDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

const log = createLogger(import.meta.url);

// The query engine is set after the service initializes
let queryEngine: QueryEngine | null = null;

export function setQueryEngine(engine: QueryEngine): void {
  queryEngine = engine;
  log.info('Code intelligence query engine registered');
}

export default function createCodeIntelligenceRouter(
  dependencies: CodeIntelligenceDependencies
): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // Helper to check if the service is available
  function ensureReady(res: Response): boolean {
    if (!queryEngine) {
      res.status(503).json({
        status: 'unavailable',
        hint: 'Code intelligence service is not yet initialized. It starts in the background after server launch.',
      });
      return false;
    }
    return true;
  }

  /**
   * Auto-register + watch a project on first query.
   * This is fire-and-forget — the query still proceeds against whatever data exists.
   */
  function ensureProjectWatched(projectPath: string): void {
    const service = getCodeIntelligenceService();
    if (service) {
      service.ensureProject(projectPath).catch((err) => {
        log.error('Failed to auto-register project', { projectPath, err });
      });
    }
  }

  // ── GET /api/internal/code-intelligence/skeleton ──────────────────────────

  router.get('/code-intelligence/skeleton', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const tokenBudget = parseInt(req.query.token_budget as string) || 2000;
    const format = (req.query.format as string) === 'detailed' ? 'detailed' : 'compact';

    if (!projectPath) {
      res.status(400).json({ error: 'project_path is required' });
      return;
    }

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getSkeleton(projectPath, { tokenBudget, format });
    res.json(result);
  });

  // ── GET /api/internal/code-intelligence/outline ───────────────────────────

  router.get('/code-intelligence/outline', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const rawFilePath = (req.query.path as string) || '';
    const includePrivate = req.query.include_private === 'true';
    const includeBodyPreview = req.query.include_body_preview === 'true';

    if (!projectPath || !rawFilePath) {
      res.status(400).json({ error: 'project_path and path are required' });
      return;
    }

    // Normalize absolute paths to project-relative paths (DB stores relative paths)
    const filePath =
      path.isAbsolute(rawFilePath) && rawFilePath.startsWith(projectPath + path.sep)
        ? path.relative(projectPath, rawFilePath)
        : rawFilePath;

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getOutline(projectPath, filePath, includePrivate);

    // Format as text output for MCP tool consumption
    if (result.status !== 'unavailable' && result.data) {
      const formatted = formatOutline(filePath, result.data, projectPath, includeBodyPreview);
      res.json({ ...result, formatted });
    } else {
      res.json(result);
    }
  });

  // ── GET /api/internal/code-intelligence/references ────────────────────────

  router.get(
    '/code-intelligence/references',
    localhostOnly,
    (req: Request, res: Response): void => {
      if (!ensureReady(res)) return;

      const projectPath = (req.query.project_path as string) || '';
      const symbol = (req.query.symbol as string) || '';
      const rawKind = (req.query.kind as string) || 'all';
      const limit = parseInt(req.query.limit as string) || 20;

      // Map user-friendly "assignment" to internal ref_kind "write"
      const kind = rawKind === 'assignment' ? 'write' : rawKind;

      if (!projectPath || !symbol) {
        res.status(400).json({ error: 'project_path and symbol are required' });
        return;
      }

      ensureProjectWatched(projectPath);
      const result = queryEngine!.getReferences(projectPath, symbol, kind, limit);
      res.json(result);
    }
  );

  // ── GET /api/internal/code-intelligence/dependencies ──────────────────────

  router.get(
    '/code-intelligence/dependencies',
    localhostOnly,
    (req: Request, res: Response): void => {
      if (!ensureReady(res)) return;

      const projectPath = (req.query.project_path as string) || '';
      const rawFilePath = (req.query.path as string) || '';
      const direction = (req.query.direction as string) || 'both';
      const depth = Math.max(1, Math.min(parseInt(req.query.depth as string) || 1, 5));

      if (!projectPath || !rawFilePath) {
        res.status(400).json({ error: 'project_path and path are required' });
        return;
      }

      // Normalize absolute paths to project-relative paths (DB stores relative paths)
      const filePath =
        path.isAbsolute(rawFilePath) && rawFilePath.startsWith(projectPath + path.sep)
          ? path.relative(projectPath, rawFilePath)
          : rawFilePath;

      const validDirections = ['imports', 'imported_by', 'both'] as const;
      const dir = validDirections.includes(direction as (typeof validDirections)[number])
        ? (direction as 'imports' | 'imported_by' | 'both')
        : 'both';

      ensureProjectWatched(projectPath);
      const result = queryEngine!.getDependencies(projectPath, filePath, dir, depth);
      res.json(result);
    }
  );

  // ── GET /api/internal/code-intelligence/search ────────────────────────────

  router.get('/code-intelligence/search', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const query = (req.query.query as string) || '';
    const kind = (req.query.kind as string) || 'all';
    const exportedOnly = req.query.exported_only === 'true';
    const limit = parseInt(req.query.limit as string) || 20;

    if (!projectPath || !query) {
      res.status(400).json({ error: 'project_path and query are required' });
      return;
    }

    ensureProjectWatched(projectPath);
    const result = queryEngine!.searchSymbols(projectPath, query, kind, exportedOnly, limit);
    res.json(result);
  });

  // ── GET /api/internal/code-intelligence/stats ──────────────────────────────

  router.get('/code-intelligence/stats', localhostOnly, (req: Request, res: Response): void => {
    const service = getCodeIntelligenceService();
    if (!service || !service.isReady()) {
      res.status(503).json({
        status: 'unavailable',
        hint: 'Code intelligence service is not yet initialized.',
      });
      return;
    }

    const projectPath = req.query.project_path as string | undefined;

    try {
      // DB file size
      let dbSizeBytes: number | null = null;
      try {
        const stat = fs.statSync(service.getDbPath());
        dbSizeBytes = stat.size;
      } catch {
        // DB file may not exist yet
      }

      const store = service.getStore();

      if (projectPath) {
        // Project-specific stats
        const project = store.getProject(projectPath);
        if (!project) {
          res.json({
            dbSizeBytes,
            dbSizeHuman: dbSizeBytes !== null ? formatBytes(dbSizeBytes) : null,
            project: null,
            hint: `Project not indexed: ${projectPath}`,
          });
          return;
        }

        const stats = store.getProjectStats(project.id);
        res.json({
          dbSizeBytes,
          dbSizeHuman: dbSizeBytes !== null ? formatBytes(dbSizeBytes) : null,
          project: {
            path: project.path,
            name: project.name,
            ...stats,
          },
        });
      } else {
        // Global stats
        const globalStats = store.getGlobalStats();
        res.json({
          dbSizeBytes,
          dbSizeHuman: dbSizeBytes !== null ? formatBytes(dbSizeBytes) : null,
          ...globalStats,
        });
      }
    } catch (err) {
      log.error('Error fetching code intelligence stats', { err });
      res.status(500).json({ error: 'Failed to fetch stats' });
    }
  });

  // ── GET /api/internal/code-intelligence/impact ────────────────────────────

  router.get('/code-intelligence/impact', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const symbol = (req.query.symbol as string) || '';
    const direction = (req.query.direction as string) || 'downstream';
    const maxDepth = Math.max(1, Math.min(parseInt(req.query.max_depth as string) || 3, 10));
    const minConfidence = Math.max(
      0,
      Math.min(parseFloat(req.query.min_confidence as string) || 0.5, 1)
    );
    const includeTests = req.query.include_tests === 'true';
    const file = (req.query.file as string) || undefined;

    if (!projectPath || !symbol) {
      res.status(400).json({ error: 'project_path and symbol are required' });
      return;
    }

    const validDirections = ['upstream', 'downstream'] as const;
    const dir = validDirections.includes(direction as 'upstream' | 'downstream')
      ? (direction as 'upstream' | 'downstream')
      : 'downstream';

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getImpact(projectPath, symbol, {
      direction: dir,
      maxDepth,
      minConfidence,
      includeTests,
      file,
    });
    res.json(result);
  });

  // ── GET /api/internal/code-intelligence/detect-changes ────────────────────

  router.get(
    '/code-intelligence/detect-changes',
    localhostOnly,
    (req: Request, res: Response): void => {
      if (!ensureReady(res)) return;

      const projectPath = (req.query.project_path as string) || '';
      const scope = (req.query.scope as string) || 'all';
      const baseRef = (req.query.base_ref as string) || undefined;
      const expandImpact = req.query.expand_impact !== 'false';
      const impactDepth = Math.max(1, Math.min(parseInt(req.query.impact_depth as string) || 1, 5));

      if (!projectPath) {
        res.status(400).json({ error: 'project_path is required' });
        return;
      }

      if (scope === 'compare' && !baseRef) {
        res.status(400).json({ error: 'base_ref is required when scope=compare' });
        return;
      }

      if (scope !== 'compare' && baseRef) {
        res.status(400).json({
          error: `base_ref is only used when scope="compare". Current scope="${scope}" ignores base_ref. Change scope to "compare" or remove base_ref.`,
        });
        return;
      }

      const validScopes = ['unstaged', 'staged', 'all', 'compare'] as const;
      const validScope = validScopes.includes(scope as (typeof validScopes)[number])
        ? (scope as 'unstaged' | 'staged' | 'all' | 'compare')
        : 'all';

      ensureProjectWatched(projectPath);
      const result = queryEngine!.getDetectChanges(projectPath, {
        scope: validScope,
        baseRef,
        expandImpact,
        impactDepth,
      });
      res.json(result);
    }
  );

  // ── GET /api/internal/code-intelligence/callgraph ─────────────────────────

  router.get('/code-intelligence/callgraph', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const symbol = (req.query.symbol as string) || '';
    const direction = (req.query.direction as string) || 'both';
    const depth = Math.max(1, Math.min(parseInt(req.query.depth as string) || 2, 5));
    const includeTests = req.query.include_tests === 'true';
    const file = (req.query.file as string) || undefined;

    if (!projectPath || !symbol) {
      res.status(400).json({ error: 'project_path and symbol are required' });
      return;
    }

    const validDirections = ['callers', 'callees', 'both'] as const;
    const dir = validDirections.includes(direction as (typeof validDirections)[number])
      ? (direction as 'callers' | 'callees' | 'both')
      : 'both';

    ensureProjectWatched(projectPath);
    const result = queryEngine!.getCallGraph(projectPath, symbol, {
      direction: dir,
      depth,
      includeTests,
      file,
    });
    res.json(result);
  });

  // ── POST /api/internal/code-intelligence/rename ───────────────────────────

  router.post(
    '/code-intelligence/rename',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      if (!ensureReady(res)) return;

      const { projectPath, symbol, newName, dryRun, includeTextSearch, file } = req.body ?? {};

      if (!projectPath || !symbol || !newName) {
        res.status(400).json({ error: 'projectPath, symbol, and newName are required' });
        return;
      }

      if (typeof symbol !== 'string' || typeof newName !== 'string') {
        res.status(400).json({ error: 'symbol and newName must be strings' });
        return;
      }

      ensureProjectWatched(projectPath);
      const result = queryEngine!.getRename(projectPath, symbol, newName, {
        dryRun: dryRun !== false,
        includeTextSearch: includeTextSearch !== false,
        file: typeof file === 'string' ? file : undefined,
      });
      res.json(result);
    }
  );

  return router;
}

// ── Formatting helpers ──────────────────────────────────────────────────────

export interface OutlineSymbol {
  name: string;
  kind: string;
  signature: string | null;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
  parentName: string | null;
}

export function formatOutline(
  filePath: string,
  symbols: OutlineSymbol[],
  projectPath?: string,
  includeBodyPreview = false
): string {
  const lines: string[] = [];
  lines.push(`${filePath} (${symbols.length} symbols)`);
  lines.push('');

  // Lazily read file content for body preview
  let fileLines: string[] | null = null;
  if (includeBodyPreview && projectPath) {
    try {
      const absPath = path.join(projectPath, filePath);
      fileLines = fs.readFileSync(absPath, 'utf-8').split('\n');
    } catch {
      // File not readable, skip preview
    }
  }

  let currentParent: string | null = null;

  for (const sym of symbols) {
    const exportTag = sym.exported ? 'export ' : '';
    const lineRange =
      sym.lineStart === sym.lineEnd ? `L${sym.lineStart}` : `L${sym.lineStart}-L${sym.lineEnd}`;
    const readHint = `[read: offset=${sym.lineStart}, limit=${sym.lineEnd - sym.lineStart + 1}]`;

    if (sym.parentName && sym.parentName !== currentParent) {
      currentParent = sym.parentName;
    }

    const indent = sym.parentName ? '  ' : '';
    if (sym.signature) {
      lines.push(`${indent}${exportTag}${sym.signature}  // ${lineRange}  ${readHint}`);
    } else {
      lines.push(`${indent}${exportTag}${sym.kind} ${sym.name}  // ${lineRange}  ${readHint}`);
    }

    // Add body preview for functions/methods (first 3 lines after declaration)
    if (
      includeBodyPreview &&
      fileLines &&
      (sym.kind === 'function' || sym.kind === 'method' || sym.kind === 'constructor')
    ) {
      const bodyStart = sym.lineStart; // 1-indexed; body starts on or after this line
      const bodyEnd = Math.min(sym.lineEnd, bodyStart + 3); // at most 3 lines
      const previewLines = fileLines.slice(bodyStart, bodyEnd); // 0-indexed slice
      for (const pl of previewLines) {
        const trimmed = pl.trimEnd();
        if (trimmed) {
          lines.push(`${indent}  | ${trimmed}`);
        }
      }
    }
  }

  return lines.join('\n');
}

/** P2-5: Format bytes as human-readable string */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
