/**
 * MCP Tool Usage Statistics API
 *
 * Scans ~/.claude/projects/ JSONL files and computes per-tool
 * size statistics for MCP tool calls (names starting with "mcp__").
 */

import { createReadStream, promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import express, { type Router, type Request, type Response } from 'express';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── Types ─────────────────────────────────────────────────────────────────

interface ToolCallRecord {
  toolName: string;
  resultBytes: number;
  timestamp: string;
}

interface ToolStats {
  toolName: string;
  callCount: number;
  avgBytes: number;
  medianBytes: number;
  p90Bytes: number;
  maxBytes: number;
  totalBytes: number;
}

interface McpToolsDependencies {
  localhostOnly: express.RequestHandler;
}

// ── JSONL Scanning ────────────────────────────────────────────────────────

const CLAUDE_PROJECTS_PATH = path.join(os.homedir(), '.claude', 'projects');

/** Get all JSONL files across all project directories */
async function getAllJsonlFiles(): Promise<string[]> {
  const files: string[] = [];
  try {
    const projectDirs = await fs.readdir(CLAUDE_PROJECTS_PATH, { withFileTypes: true });
    for (const dir of projectDirs) {
      if (!dir.isDirectory()) continue;
      const projectPath = path.join(CLAUDE_PROJECTS_PATH, dir.name);
      try {
        const entries = await fs.readdir(projectPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isFile() && entry.name.endsWith('.jsonl')) {
            files.push(path.join(projectPath, entry.name));
          }
        }
      } catch {
        // Skip inaccessible project dirs
      }
    }
  } catch (err) {
    log.error('Failed to read claude projects directory', { err });
  }
  return files;
}

/**
 * Parse a single JSONL file and extract MCP tool call records.
 *
 * Strategy:
 * 1. Scan assistant messages for tool_use blocks with name starting "mcp__"
 * 2. Scan user messages for corresponding tool_result blocks
 * 3. Match tool_use → tool_result by tool_use_id to measure result size
 */
async function extractMcpToolCalls(
  filePath: string,
  fromDate?: string,
  toDate?: string
): Promise<ToolCallRecord[]> {
  const records: ToolCallRecord[] = [];

  // Maps tool_use_id → { toolName, timestamp }
  const pendingToolUses = new Map<string, { toolName: string; timestamp: string }>();

  const fileStream = createReadStream(filePath);
  const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      const timestamp: string = entry.timestamp || '';

      // Time range filter
      if (fromDate && timestamp < fromDate) continue;
      if (toDate && timestamp > toDate + 'T23:59:59') continue;

      const message = entry.message;
      if (!message || !Array.isArray(message.content)) continue;

      if (entry.type === 'assistant') {
        // Find tool_use blocks with mcp__ prefix
        for (const block of message.content) {
          if (
            block.type === 'tool_use' &&
            typeof block.name === 'string' &&
            block.name.startsWith('mcp__')
          ) {
            pendingToolUses.set(block.id, { toolName: block.name, timestamp });
          }
        }
      } else if (entry.type === 'user') {
        // Find tool_result blocks and match to pending tool_uses
        for (const block of message.content) {
          if (block.type === 'tool_result' && block.tool_use_id) {
            const pending = pendingToolUses.get(block.tool_use_id);
            if (pending) {
              // Measure size of the tool_result content
              const resultBytes = Buffer.byteLength(JSON.stringify(block.content || ''), 'utf8');
              records.push({
                toolName: pending.toolName,
                resultBytes,
                timestamp: pending.timestamp,
              });
              pendingToolUses.delete(block.tool_use_id);
            }
          }
        }
      }
    } catch {
      // Skip malformed lines
    }
  }

  // For tool_use with no matching tool_result (e.g. still pending), record with 0 bytes
  for (const [, pending] of pendingToolUses) {
    records.push({ toolName: pending.toolName, resultBytes: 0, timestamp: pending.timestamp });
  }

  return records;
}

/** Compute percentile from sorted array */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

/** Aggregate tool call records into per-tool stats */
function computeStats(records: ToolCallRecord[]): ToolStats[] {
  const byTool = new Map<string, number[]>();

  for (const rec of records) {
    if (!byTool.has(rec.toolName)) byTool.set(rec.toolName, []);
    byTool.get(rec.toolName)!.push(rec.resultBytes);
  }

  const stats: ToolStats[] = [];
  for (const [toolName, sizes] of byTool) {
    sizes.sort((a, b) => a - b);
    const total = sizes.reduce((s, v) => s + v, 0);
    stats.push({
      toolName,
      callCount: sizes.length,
      avgBytes: Math.round(total / sizes.length),
      medianBytes: percentile(sizes, 50),
      p90Bytes: percentile(sizes, 90),
      maxBytes: sizes[sizes.length - 1],
      totalBytes: total,
    });
  }

  // Sort by totalBytes descending
  stats.sort((a, b) => b.totalBytes - a.totalBytes);
  return stats;
}

// ── Exports for testing ───────────────────────────────────────────────────

export { computeStats, percentile, extractMcpToolCalls, getAllJsonlFiles };
export type { ToolCallRecord, ToolStats };

// ── Router ─────────────────────────────────────────────────────────────────

export default function createMcpToolsRouter(dependencies: McpToolsDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // GET /api/internal/mcp-tools/stats?from=YYYY-MM-DD&to=YYYY-MM-DD
  router.get('/mcp-tools/stats', localhostOnly, async (req: Request, res: Response) => {
    try {
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;

      const jsonlFiles = await getAllJsonlFiles();
      log.debug('Scanning JSONL files for MCP tool calls', { fileCount: jsonlFiles.length });

      const allRecords: ToolCallRecord[] = [];
      // Process files concurrently in batches
      const BATCH_SIZE = 20;
      for (let i = 0; i < jsonlFiles.length; i += BATCH_SIZE) {
        const batch = jsonlFiles.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(batch.map((f) => extractMcpToolCalls(f, from, to)));
        for (const records of results) {
          allRecords.push(...records);
        }
      }

      const stats = computeStats(allRecords);

      res.json({
        stats,
        meta: {
          totalCalls: allRecords.length,
          totalFiles: jsonlFiles.length,
          from: from || null,
          to: to || null,
        },
      });
    } catch (err) {
      log.error('Failed to compute MCP tool stats', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
