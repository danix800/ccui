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

function findSessionDirs(): string[] {
  const claudeDir = path.join(os.homedir(), '.claude', 'projects');
  const dirs: string[] = [];

  if (!fs.existsSync(claudeDir)) {
    console.log(`No .claude/projects directory found at ${claudeDir}`);
    return dirs;
  }

  // Walk project directories to find session JSONL files
  const projects = fs.readdirSync(claudeDir, { withFileTypes: true });
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const sessionsDir = path.join(claudeDir, project.name, 'sessions');
    if (!fs.existsSync(sessionsDir)) continue;

    const sessions = fs.readdirSync(sessionsDir, { withFileTypes: true });
    for (const session of sessions) {
      if (!session.isDirectory()) continue;
      const jsonlPath = path.join(sessionsDir, session.name);
      dirs.push(jsonlPath);
    }
  }

  return dirs;
}

interface ParsedSession {
  sessionId: string;
  compactions: CompactionEventInsert[];
  turns: TurnMetricInsert[];
}

async function parseSessionJsonl(sessionDir: string): Promise<ParsedSession | null> {
  const mainJsonl = path.join(sessionDir, 'main.jsonl');
  if (!fs.existsSync(mainJsonl)) return null;

  const sessionId = path.basename(sessionDir);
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
    input: fs.createReadStream(mainJsonl),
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
    const timestamp =
      typeof entry.timestamp === 'string' ? new Date(entry.timestamp).getTime() : Date.now();

    if (segmentStartTime === 0) segmentStartTime = timestamp;

    // Detect compact_boundary
    if (entryType === 'summary' && entry.isCompactSummary === true) {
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

  const sessionDirs = findSessionDirs();
  console.log(`Found ${sessionDirs.length} session directories`);

  let totalCompactions = 0;
  let totalTurns = 0;
  let processedSessions = 0;

  for (const dir of sessionDirs) {
    const result = await parseSessionJsonl(dir);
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
      console.log(`  Processed ${processedSessions}/${sessionDirs.length} sessions...`);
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
