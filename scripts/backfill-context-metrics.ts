#!/usr/bin/env npx tsx
/**
 * Backfill Context Metrics
 *
 * One-time script to populate compaction_events and turn_metrics tables
 * from historical session JSONL files.
 *
 * Usage: npx tsx scripts/backfill-context-metrics.ts
 *
 * NOTE: Run with dev server stopped, or rely on SQLite WAL mode for concurrent access.
 */

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import os from 'os';

import { contextEfficiencyDb } from '../server/database/context-efficiency';
import type {
  CompactionEventInsert,
  TurnMetricInsert,
} from '../server/database/context-efficiency';

// ── Helpers ────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Find session JSONL files.
 * Claude Code CLI stores sessions as flat `<session-id>.jsonl` files
 * directly inside each project directory under `~/.claude/projects/`.
 */
function findSessionJsonlFiles(): string[] {
  const claudeDir = path.join(os.homedir(), '.claude', 'projects');
  const files: string[] = [];

  if (!fs.existsSync(claudeDir)) {
    console.log(`No .claude/projects directory found at ${claudeDir}`);
    return files;
  }

  const projects = fs.readdirSync(claudeDir, { withFileTypes: true });
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const projectDir = path.join(claudeDir, project.name);
    const entries = fs.readdirSync(projectDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(projectDir, entry.name));
      }
    }
  }

  return files;
}

interface ParsedSession {
  sessionId: string;
  compactions: CompactionEventInsert[];
  turns: TurnMetricInsert[];
}

async function parseSessionJsonl(jsonlFile: string): Promise<ParsedSession | null> {
  if (!fs.existsSync(jsonlFile)) return null;

  // Session ID = filename without .jsonl extension
  const sessionId = path.basename(jsonlFile, '.jsonl');
  const compactions: CompactionEventInsert[] = [];
  const turns: TurnMetricInsert[] = [];

  let segmentIndex = 0;
  let turnIndex = 0;
  let segmentStartTime = 0;
  let segmentMessageCount = 0;
  let segmentTurnCount = 0;
  let cumulativeInput = 0;
  let cumulativeOutput = 0;
  let cumulativeCacheRead = 0;
  let cumulativeCacheCreation = 0;

  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlFile),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;

    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }

    if (!isRecord(entry)) continue;

    const entryType = entry.type;
    const timestampStr = typeof entry.timestamp === 'string' ? entry.timestamp : new Date().toISOString();
    const timestamp = new Date(timestampStr).getTime();

    if (segmentStartTime === 0) segmentStartTime = timestamp;

    // Detect compaction boundary — CLI writes isCompactSummary on a type:"user" entry
    if (entry.isCompactSummary === true) {
      const preTokens =
        isRecord(entry.compactMetadata) && typeof entry.compactMetadata.preTokens === 'number'
          ? entry.compactMetadata.preTokens
          : null;

      const durationSec = (timestamp - segmentStartTime) / 1000;

      compactions.push({
        sessionId,
        segmentIndex,
        triggerType: 'auto',
        preTokens,
        timestamp: timestampStr,
        segmentMessageCount,
        segmentTurnCount,
        segmentDurationSec: durationSec > 0 ? durationSec : 0,
        cumulativeInputTokens: cumulativeInput,
        cumulativeOutputTokens: cumulativeOutput,
        cumulativeCacheReadTokens: cumulativeCacheRead,
        cumulativeCacheCreationTokens: cumulativeCacheCreation,
      });

      segmentIndex++;
      segmentStartTime = timestamp;
      segmentMessageCount = 0;
      segmentTurnCount = 0;
    }

    // Detect assistant messages with usage
    if (entryType === 'assistant') {
      segmentMessageCount++;

      const message = isRecord(entry.message) ? entry.message : null;
      const usage = message && isRecord(message.usage) ? message.usage : null;

      if (usage) {
        const inputTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens : 0;
        const outputTokens = typeof usage.output_tokens === 'number' ? usage.output_tokens : 0;
        const cacheReadTokens =
          typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0;
        const cacheCreationTokens =
          typeof usage.cache_creation_input_tokens === 'number'
            ? usage.cache_creation_input_tokens
            : 0;

        // Check for file-read and agent tool uses in content blocks
        let hasFileRead = false;
        let hasAgentCall = false;
        let toolCallCount = 0;

        if (Array.isArray(message?.content)) {
          for (const block of message.content as unknown[]) {
            if (isRecord(block) && block.type === 'tool_use') {
              toolCallCount++;
              const toolName = typeof block.name === 'string' ? block.name : '';
              if (['Read', 'Glob', 'Grep'].includes(toolName)) hasFileRead = true;
              if (toolName === 'Agent') hasAgentCall = true;
            }
          }
        }

        cumulativeInput += inputTokens;
        cumulativeOutput += outputTokens;
        cumulativeCacheRead += cacheReadTokens;
        cumulativeCacheCreation += cacheCreationTokens;

        turns.push({
          sessionId,
          segmentIndex,
          turnIndex,
          timestamp: timestampStr,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheCreationTokens,
          toolCallCount,
          hasFileRead,
          hasAgentCall,
        });

        turnIndex++;
        segmentTurnCount++;
      }
    }

    // Count user messages
    if (entryType === 'human' || entryType === 'user') {
      segmentMessageCount++;
    }
  }

  if (compactions.length === 0 && turns.length === 0) return null;

  return { sessionId, compactions, turns };
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('Backfill Context Metrics — Starting');

  const sessionFiles = findSessionJsonlFiles();
  console.log(`Found ${sessionFiles.length} session JSONL files`);

  let totalCompactions = 0;
  let totalTurns = 0;
  let processedSessions = 0;

  for (const file of sessionFiles) {
    const result = await parseSessionJsonl(file);
    if (!result) continue;

    if (result.compactions.length > 0) {
      contextEfficiencyDb.insertCompactionEventBatch(result.compactions);
      totalCompactions += result.compactions.length;
    }

    if (result.turns.length > 0) {
      contextEfficiencyDb.insertTurnMetricBatch(result.turns);
      totalTurns += result.turns.length;
    }

    processedSessions++;
    if (processedSessions % 50 === 0) {
      console.log(`  Processed ${processedSessions}/${sessionFiles.length} sessions...`);
    }
  }

  console.log(`\nBackfill complete:`);
  console.log(`  Sessions processed: ${processedSessions}`);
  console.log(`  Compaction events: ${totalCompactions}`);
  console.log(`  Turn metrics: ${totalTurns}`);
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
