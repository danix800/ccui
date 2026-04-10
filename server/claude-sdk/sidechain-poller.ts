/**
 * Sidechain Poller
 * =================
 *
 * During real-time streaming of Agent/Task subagents, the Claude SDK filters
 * out `streamlined_text` messages — so text content between tool calls never
 * arrives via the normal message pipeline.  However, the CLI writes ALL
 * messages (including text) to agent-{agentId}.jsonl sidechain files.
 *
 * This module polls those sidechain files while a subagent is active and
 * forwards text entries to the frontend as synthetic `claude-response` events,
 * filling the gap left by the SDK's filtering.
 *
 * IMPORTANT: Only the new-format path ({sessionId}/subagents/agent-*.jsonl)
 * is polled.  Old-format files (agent-*.jsonl in the project root) belong to
 * many different sessions and must NOT be read during real-time polling.
 */

import fsSync from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

import { sessionEntryCache } from '@server/services/session-entry-cache';
import { createLogger } from '@server/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

import type { RawEntry } from '@server/services/session-entry-cache';

const log = createLogger(import.meta.url);

interface SidechainEntry {
  type?: string;
  message?: {
    role?: string;
    content?: Array<{ type?: string; text?: string }> | string;
  };
  isSidechain?: boolean;
  agentId?: string;
  timestamp?: string;
  parent_tool_use_id?: string | null;
}

interface ActiveAgent {
  sessionId: string;
  parentToolUseId: string;
  projectDir: string;
  /** Known agent-*.jsonl files and their last-read line counts */
  knownFiles: Map<string, number>;
  /** The writer to forward messages through */
  writer: { send?: (data: unknown) => void };
  /** Timer handle for polling */
  timer: ReturnType<typeof setInterval> | null;
}

const activeAgents = new Map<string, ActiveAgent>();

const POLL_INTERVAL_MS = 600;

/**
 * Derive the Claude projects directory path for a given cwd.
 * The CLI stores sessions in ~/.claude/projects/{projectName}/ where
 * projectName is the cwd path with certain characters replaced by hyphens.
 */
function cwdToProjectDir(cwd: string): string {
  const projectName = pathToProjectName(cwd);
  return path.join(os.homedir(), '.claude', 'projects', projectName);
}

/**
 * Register an active subagent for sidechain polling.
 * Call this when the first SDK message with a given `parent_tool_use_id` arrives.
 */
export function registerActiveAgent(
  sessionId: string,
  parentToolUseId: string,
  cwd: string,
  writer: { send?: (data: unknown) => void }
): void {
  // Keyed by sessionId + parentToolUseId to support nested agents
  const key = `${sessionId}:${parentToolUseId}`;
  if (activeAgents.has(key)) return;

  const projectDir = cwdToProjectDir(cwd);

  const agent: ActiveAgent = {
    sessionId,
    parentToolUseId,
    projectDir,
    knownFiles: new Map(),
    writer,
    timer: null,
  };

  activeAgents.set(key, agent);

  // Start polling
  agent.timer = setInterval(() => void pollSidechain(key), POLL_INTERVAL_MS);
  // Also do an immediate first poll
  void pollSidechain(key);
}

/**
 * Deregister all subagent pollers for a session.
 * Call when the session completes or is aborted.
 */
export function deregisterSession(sessionId: string): void {
  for (const [key, agent] of activeAgents) {
    if (agent.sessionId === sessionId) {
      if (agent.timer) clearInterval(agent.timer);
      activeAgents.delete(key);
    }
  }
}

/**
 * Deregister a specific subagent poller.
 * Call when the Agent tool_result arrives.
 */
export function deregisterAgent(sessionId: string, parentToolUseId: string): void {
  const key = `${sessionId}:${parentToolUseId}`;
  const agent = activeAgents.get(key);
  if (agent) {
    // Do one final poll to catch any remaining entries
    void pollSidechain(key);
    if (agent.timer) clearInterval(agent.timer);
    activeAgents.delete(key);
  }
}

/**
 * Poll sidechain JSONL files for new text entries.
 * Only reads the new-format path: {sessionId}/subagents/agent-*.jsonl
 */
async function pollSidechain(key: string): Promise<void> {
  const agent = activeAgents.get(key);
  if (!agent) return;

  try {
    const filesToCheck: Array<{ filePath: string; agentId: string }> = [];

    // ONLY scan the current session's subagents directory (new format).
    // Old-format agent-*.jsonl files in the project root belong to many
    // different sessions and must NOT be polled for real-time data.
    const subagentsDir = path.join(agent.projectDir, agent.sessionId, 'subagents');
    try {
      const files = fsSync.readdirSync(subagentsDir);
      for (const file of files) {
        if (file.startsWith('agent-') && file.endsWith('.jsonl')) {
          filesToCheck.push({
            filePath: path.join(subagentsDir, file),
            agentId: file.replace('agent-', '').replace('.jsonl', ''),
          });
        }
      }
    } catch {
      // subagents directory doesn't exist yet — CLI hasn't created it
    }

    // Read each file from where we left off
    for (const { filePath, agentId } of filesToCheck) {
      const lastLine = agent.knownFiles.get(filePath) || 0;
      const newEntries = await readNewEntries(filePath, lastLine);

      if (newEntries.lines.length === 0) continue;

      // Update read position
      agent.knownFiles.set(filePath, lastLine + newEntries.lines.length);

      // Append all entries to the cache so getSessionMessages() can serve
      // agent sidechain data without re-reading from disk.
      const projectName = path.basename(agent.projectDir);
      for (const entry of newEntries.entries) {
        sessionEntryCache.appendAgentFromStream(
          projectName,
          agent.sessionId,
          agentId,
          entry as RawEntry
        );
      }

      // Forward only text entries (these are the ones filtered by the SDK)
      for (let i = 0; i < newEntries.entries.length; i++) {
        const entry = newEntries.entries[i];

        // Only forward assistant text messages — tool_use and tool_result
        // are already delivered by the SDK
        if (!isTextMessage(entry)) continue;

        // Forward as a synthetic claude-response event
        const syntheticMessage = {
          type: 'assistant' as const,
          session_id: agent.sessionId,
          parent_tool_use_id: agent.parentToolUseId,
          message: entry.message,
        };

        agent.writer.send?.({
          type: 'claude-response',
          data: syntheticMessage,
          sessionId: agent.sessionId,
        });

        log.debug(
          `Forwarded text from ${agentId} line ${lastLine + i} for session ${agent.sessionId}`
        );
      }
    }
  } catch (error) {
    // Non-fatal — log and continue polling
    log.warn(`Error polling for ${key}:`, {
      err: error instanceof Error ? error : new Error(String(error)),
    });
  }
}

/**
 * Check if a sidechain entry is an assistant text message (not tool_use).
 */
function isTextMessage(entry: SidechainEntry): boolean {
  if (entry.message?.role !== 'assistant') return false;
  const content = entry.message?.content;
  if (!Array.isArray(content)) return false;
  // Must have at least one text block and NO tool_use blocks
  let hasText = false;
  for (const block of content) {
    if (block.type === 'tool_use') return false;
    if (block.type === 'text' && block.text) hasText = true;
  }
  return hasText;
}

/**
 * Read new lines from a JSONL file starting from a given line offset.
 */
async function readNewEntries(
  filePath: string,
  startLine: number
): Promise<{ lines: string[]; entries: SidechainEntry[] }> {
  const lines: string[] = [];
  const entries: SidechainEntry[] = [];

  try {
    const fileStream = fsSync.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    let lineIdx = 0;
    for await (const line of rl) {
      if (lineIdx >= startLine && line.trim()) {
        lines.push(line);
        try {
          entries.push(JSON.parse(line));
        } catch {
          // Skip malformed lines
          entries.push({});
        }
      }
      lineIdx++;
    }
  } catch {
    // File might be in the process of being written
  }

  return { lines, entries };
}
