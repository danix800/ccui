import express from 'express';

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

    const result = queryEngine!.getSkeleton(projectPath, { tokenBudget, format });
    res.json(result);
  });

  // ── GET /api/internal/code-intelligence/outline ───────────────────────────

  router.get('/code-intelligence/outline', localhostOnly, (req: Request, res: Response): void => {
    if (!ensureReady(res)) return;

    const projectPath = (req.query.project_path as string) || '';
    const filePath = (req.query.path as string) || '';
    const includePrivate = req.query.include_private === 'true';

    if (!projectPath || !filePath) {
      res.status(400).json({ error: 'project_path and path are required' });
      return;
    }

    const result = queryEngine!.getOutline(projectPath, filePath, includePrivate);

    // Format as text output for MCP tool consumption
    if (result.status === 'fresh' && result.data) {
      const formatted = formatOutline(filePath, result.data);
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
      const kind = (req.query.kind as string) || 'all';
      const limit = parseInt(req.query.limit as string) || 20;

      if (!projectPath || !symbol) {
        res.status(400).json({ error: 'project_path and symbol are required' });
        return;
      }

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
      const filePath = (req.query.path as string) || '';
      const direction = (req.query.direction as string) || 'both';

      if (!projectPath || !filePath) {
        res.status(400).json({ error: 'project_path and path are required' });
        return;
      }

      const validDirections = ['imports', 'imported_by', 'both'] as const;
      const dir = validDirections.includes(direction as (typeof validDirections)[number])
        ? (direction as 'imports' | 'imported_by' | 'both')
        : 'both';

      const result = queryEngine!.getDependencies(projectPath, filePath, dir);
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

    const result = queryEngine!.searchSymbols(projectPath, query, kind, exportedOnly, limit);
    res.json(result);
  });

  return router;
}

// ── Formatting helpers ──────────────────────────────────────────────────────

interface OutlineSymbol {
  name: string;
  kind: string;
  signature: string | null;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
  parentName: string | null;
}

function formatOutline(filePath: string, symbols: OutlineSymbol[]): string {
  const lines: string[] = [];
  lines.push(`${filePath} (${symbols.length} symbols)`);
  lines.push('');

  let currentParent: string | null = null;

  for (const sym of symbols) {
    const exportTag = sym.exported ? 'export ' : '';
    const lineRange =
      sym.lineStart === sym.lineEnd ? `L${sym.lineStart}` : `L${sym.lineStart}-L${sym.lineEnd}`;

    if (sym.parentName && sym.parentName !== currentParent) {
      currentParent = sym.parentName;
    }

    const indent = sym.parentName ? '  ' : '';
    if (sym.signature) {
      lines.push(`${indent}${exportTag}${sym.signature}  // ${lineRange}`);
    } else {
      lines.push(`${indent}${exportTag}${sym.kind} ${sym.name}  // ${lineRange}`);
    }
  }

  return lines.join('\n');
}
