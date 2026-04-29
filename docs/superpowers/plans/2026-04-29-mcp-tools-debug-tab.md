# MCP Tools Debug Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "MCP Tools" tab to the Debug panel that shows per-tool statistics (call count, avg/median/P90/max/total bytes) from JSONL session data, with time range filtering.

**Architecture:** New backend route scans `~/.claude/projects/**/*.jsonl` files, extracts MCP tool_use/tool_result blocks (names starting with `mcp__`), computes size statistics per tool. Frontend tab renders a sorted table with time range selector matching existing tabs.

**Tech Stack:** Express route (server-side JSONL parsing), React component with `authenticatedFetch`, TailwindCSS dark theme, i18n.

---

## File Structure

| Action | Path                                         | Responsibility                       |
| ------ | -------------------------------------------- | ------------------------------------ |
| Create | `server/routes/internal/mcp-tools.ts`        | Backend API route for MCP tool stats |
| Create | `src/components/debug/McpToolsTab.tsx`       | Frontend tab component               |
| Modify | `server/routes/internal/index.ts`            | Register new router                  |
| Modify | `src/components/debug/MemoryDebugWindow.tsx` | Add tab to TabId union and TAB_IDS   |
| Modify | `src/i18n/locales/en/chat.json`              | English i18n keys                    |
| Modify | `src/i18n/locales/zh-CN/chat.json`           | Chinese i18n keys                    |

---

### Task 1: Backend API Route

**Files:**

- Create: `server/routes/internal/mcp-tools.ts`
- Modify: `server/routes/internal/index.ts:16,74` (import + register)

- [ ] **Step 1: Create the MCP tools route file**

Create `server/routes/internal/mcp-tools.ts`:

```typescript
/**
 * MCP Tool Usage Statistics API
 *
 * Scans ~/.claude/projects/ JSONL files and computes per-tool
 * size statistics for MCP tool calls (names starting with "mcp__").
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { createReadStream } from 'fs';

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
```

- [ ] **Step 2: Register the router in internal/index.ts**

In `server/routes/internal/index.ts`, add the import and register:

At the imports section (after existing route imports), add:

```typescript
import createMcpToolsRouter from '@server/routes/internal/mcp-tools';
```

In the `createInternalRouter` function body (after the last `router.use('/', ...Router);` line), add:

```typescript
const mcpToolsRouter = createMcpToolsRouter({ localhostOnly });
router.use('/', mcpToolsRouter);
```

- [ ] **Step 3: Verify backend compiles**

Run: `npx tsc --noEmit --pretty`
Expected: No errors related to mcp-tools.ts

- [ ] **Step 4: Commit**

```bash
git add server/routes/internal/mcp-tools.ts server/routes/internal/index.ts
git commit -m "feat(debug): add MCP tools stats backend API"
```

---

### Task 2: Frontend Tab Component

**Files:**

- Create: `src/components/debug/McpToolsTab.tsx`

- [ ] **Step 1: Create the McpToolsTab component**

Create `src/components/debug/McpToolsTab.tsx`:

```typescript
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('McpToolsTab');

// ── Types ────────────────────────────────────────────────────────────

interface ToolStats {
  toolName: string;
  callCount: number;
  avgBytes: number;
  medianBytes: number;
  p90Bytes: number;
  maxBytes: number;
  totalBytes: number;
}

interface McpToolsData {
  stats: ToolStats[];
  meta: {
    totalCalls: number;
    totalFiles: number;
    from: string | null;
    to: string | null;
  };
}

type TimeRange = 'today' | '7d' | '30d' | 'all';

// ── Utilities ─────────────────────────────────────────────────────────

function getDateRange(range: TimeRange): { from?: string; to?: string } {
  if (range === 'all') return {};
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (range === 'today') return { from: to, to };
  const d = new Date(now);
  d.setDate(d.getDate() - (range === '7d' ? 7 : 30));
  return { from: d.toISOString().slice(0, 10), to };
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Strip 'mcp__' prefix and server name for display: mcp__server__tool → server/tool */
function shortToolName(name: string): string {
  const stripped = name.replace(/^mcp__/, '');
  return stripped.replace(/__/g, '/');
}

// ── Component ─────────────────────────────────────────────────────────

const McpToolsTab: React.FC = () => {
  const { t } = useTranslation('chat');
  const { isDarkMode } = useTheme();
  const [data, setData] = useState<McpToolsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<TimeRange>('7d');

  const ranges: { label: string; value: TimeRange }[] = [
    { label: t('debug.mcpTools.ranges.today'), value: 'today' },
    { label: t('debug.mcpTools.ranges.7d'), value: '7d' },
    { label: t('debug.mcpTools.ranges.30d'), value: '30d' },
    { label: t('debug.mcpTools.ranges.all'), value: 'all' },
  ];

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        headerBg: '#1f2937',
        rowHover: '#374151',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        headerBg: '#f3f4f6',
        rowHover: '#f9fafb',
      };

  const fetchData = useCallback(async (timeRange: TimeRange) => {
    setLoading(true);
    try {
      const dateParams = getDateRange(timeRange);
      const qs = new URLSearchParams();
      if (dateParams.from) qs.set('from', dateParams.from);
      if (dateParams.to) qs.set('to', dateParams.to);

      const res = await authenticatedFetch(`/api/internal/mcp-tools/stats?${qs.toString()}`);
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      log.error('Failed to fetch MCP tools stats', { err });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(range);
  }, [range, fetchData]);

  return (
    <div className="h-full overflow-auto p-4">
      {/* Header with range selector */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span
            className="text-[10px] uppercase tracking-wider font-semibold"
            style={{ color: colors.textSecondary }}
          >
            {t('debug.mcpTools.title')}
          </span>
          {data && (
            <span className="text-[10px]" style={{ color: colors.textSecondary }}>
              ({data.meta.totalCalls} {t('debug.mcpTools.calls')}, {data.stats.length}{' '}
              {t('debug.mcpTools.tools')})
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => setRange(r.value)}
              className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
                range === r.value
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="text-center py-8" style={{ color: colors.textSecondary }}>
          {t('debug.mcpTools.loading')}
        </div>
      )}

      {/* Empty state */}
      {!loading && data && data.stats.length === 0 && (
        <div className="text-center py-8" style={{ color: colors.textSecondary }}>
          {t('debug.mcpTools.noData')}
        </div>
      )}

      {/* Stats table */}
      {!loading && data && data.stats.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]" style={{ color: colors.text }}>
            <thead>
              <tr style={{ backgroundColor: colors.headerBg }}>
                <th className="text-left px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colTool')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colCalls')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colAvg')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colMedian')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colP90')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colMax')}
                </th>
                <th className="text-right px-2 py-1.5 font-medium" style={{ borderBottom: `1px solid ${colors.border}` }}>
                  {t('debug.mcpTools.colTotal')}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.stats.map((tool) => (
                <tr
                  key={tool.toolName}
                  className="hover:bg-gray-800/30 transition-colors"
                >
                  <td
                    className="px-2 py-1.5 font-mono truncate max-w-[200px]"
                    style={{ borderBottom: `1px solid ${colors.border}` }}
                    title={tool.toolName}
                  >
                    {shortToolName(tool.toolName)}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {tool.callCount}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {formatBytes(tool.avgBytes)}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {formatBytes(tool.medianBytes)}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {formatBytes(tool.p90Bytes)}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {formatBytes(tool.maxBytes)}
                  </td>
                  <td className="text-right px-2 py-1.5 tabular-nums font-semibold" style={{ borderBottom: `1px solid ${colors.border}` }}>
                    {formatBytes(tool.totalBytes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default McpToolsTab;
```

- [ ] **Step 2: Verify component compiles**

Run: `npx tsc --noEmit --pretty`
Expected: No errors related to McpToolsTab.tsx (i18n keys may warn — addressed in Task 3)

- [ ] **Step 3: Commit**

```bash
git add src/components/debug/McpToolsTab.tsx
git commit -m "feat(debug): add McpToolsTab frontend component"
```

---

### Task 3: Wire Tab into Debug Panel + i18n

**Files:**

- Modify: `src/components/debug/MemoryDebugWindow.tsx:4,20,26,68-76,393`
- Modify: `src/i18n/locales/en/chat.json:546-554`
- Modify: `src/i18n/locales/zh-CN/chat.json:546-554`

- [ ] **Step 1: Update MemoryDebugWindow.tsx**

1. Add import (after existing debug tab imports, around line 4):

```typescript
import McpToolsTab from '@/components/debug/McpToolsTab';
```

2. Update the `TabId` type (line 20):

```typescript
type TabId = 'memory' | 'gc' | 'listeners' | 'stress' | 'dev' | 'costs' | 'context' | 'mcpTools';
```

3. Update `TAB_IDS` array (line 26):

```typescript
const TAB_IDS: TabId[] = [
  'dev',
  'memory',
  'gc',
  'listeners',
  'stress',
  'costs',
  'context',
  'mcpTools',
];
```

4. Add label to `tabLabels` object (inside the component, around line 76):

```typescript
mcpTools: t('debug.tabs.mcpTools'),
```

5. Add tab content rendering (after the `{tab === 'context' && <ContextTab />}` line):

```typescript
{tab === 'mcpTools' && <McpToolsTab />}
```

- [ ] **Step 2: Add English i18n keys**

In `src/i18n/locales/en/chat.json`, in the `debug.tabs` object, add:

```json
"mcpTools": "MCP Tools"
```

In the `debug` object (after the `context` section), add a new `mcpTools` section:

```json
"mcpTools": {
  "title": "MCP TOOL USAGE",
  "calls": "calls",
  "tools": "tools",
  "loading": "Scanning sessions...",
  "noData": "No MCP tool calls found",
  "ranges": {
    "today": "Today",
    "7d": "7 Days",
    "30d": "30 Days",
    "all": "All"
  },
  "colTool": "Tool",
  "colCalls": "Calls",
  "colAvg": "Avg",
  "colMedian": "Median",
  "colP90": "P90",
  "colMax": "Max",
  "colTotal": "Total"
}
```

- [ ] **Step 3: Add Chinese i18n keys**

In `src/i18n/locales/zh-CN/chat.json`, in the `debug.tabs` object, add:

```json
"mcpTools": "MCP 工具"
```

In the `debug` object (after the `context` section), add:

```json
"mcpTools": {
  "title": "MCP 工具使用统计",
  "calls": "次调用",
  "tools": "个工具",
  "loading": "扫描会话中...",
  "noData": "未发现 MCP 工具调用",
  "ranges": {
    "today": "今天",
    "7d": "7 天",
    "30d": "30 天",
    "all": "全部"
  },
  "colTool": "工具",
  "colCalls": "调用次数",
  "colAvg": "平均",
  "colMedian": "中位数",
  "colP90": "P90",
  "colMax": "最大",
  "colTotal": "总计"
}
```

- [ ] **Step 4: Verify full project compiles**

Run: `npx tsc --noEmit --pretty`
Expected: PASS with no errors

- [ ] **Step 5: Run lint/format check**

Run: `npm run check`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/components/debug/MemoryDebugWindow.tsx src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat(debug): wire MCP Tools tab into debug panel with i18n"
```
