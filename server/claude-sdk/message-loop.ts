/**
 * Message processing loops for Claude SDK
 * Handles both persistent and regular query iteration
 */

import { transformMessage, extractTokenBudget } from '@server/claude-sdk/message-handling';
import { resetQueryTimeout, renamePersistentQuery } from '@server/claude-sdk/persistent-queries';
import { extractAndSaveSessionKnowledge } from '@server/claude-sdk/session-knowledge-extractor';
import {
  addSession,
  getSession,
  removeSession,
  updateSessionStatus,
  scheduleSessionRemoval,
  isSessionAborted,
  clearSessionInput,
} from '@server/claude-sdk/session-management';
import { registerActiveAgent, deregisterSession } from '@server/claude-sdk/sidechain-poller';
import {
  generateSuggestion,
  abortSuggestion,
  trackAssistantMessage,
} from '@server/claude-sdk/suggestion';
import { appSessionDb } from '@server/database/app-sessions';
import { responseMetricsDb } from '@server/database/response-metrics';
import { tokenUsageDb } from '@server/database/token-usage';
import { autoExtractSessionKnowledge } from '@server/jobs/knowledge-extraction';
import { autoExtractSessionTasks } from '@server/jobs/task-extraction';
import { notifySessionCompleted, notifySessionError } from '@server/notifications/events';
import knowledgeRepo from '@server/repositories/knowledge';
import { sessionEntryCache, cwdToProjectName } from '@server/services/session-entry-cache';
import { emitSessionCompleted } from '@server/services/session-events';
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';
import { createLogger } from '@server/utils/logger';
import { resolveModelPricing, calculateCost } from '@shared/pricing';
import { isPlainRecord } from '@shared/utils/record';

import type { ClaudeOptions, MessageWriter } from '@server/claude-sdk/core';
import type { ResultMessage } from '@server/claude-sdk/message-handling';
import type { PersistentQueryWrapper } from '@server/claude-sdk/persistent-queries';
import type { QueryInstance } from '@server/claude-sdk/session-management';
import type { RawEntry } from '@server/services/session-entry-cache';
import type { UnknownRecord } from '@shared/models/core/common';
import type { TokenCounts } from '@shared/pricing';
import type { WebSocket } from 'ws';

const log = createLogger(import.meta.url);

// Combined writer type that accepts both WebSocket and MessageWriter
type WriterType = (WebSocket | MessageWriter) & {
  send?: (data: unknown) => void;
  setSessionId?: (id: string) => void;
};

// Type definitions
export interface MessageLoopParams {
  queryInstance: unknown;
  ws: WriterType;
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
}

export interface PersistentMessageLoopParams extends MessageLoopParams {
  persistentWrapper: unknown;
  tempSessionKey?: string | null;
}

export interface SessionCaptureParams {
  message: unknown;
  ws: WriterType;
  queryInstance: unknown;
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
}

export interface ProcessMessageParams {
  message: unknown;
  ws: WriterType;
  queryInstance: unknown;
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
  isPersistent: boolean;
}

export interface SessionState {
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
}

export interface ProcessMessageResult extends SessionState {
  shouldBreak: boolean;
}

export interface MessageLoopResult extends SessionState {
  loopCompleted: boolean;
}

// SDK message type for type guards
type SDKMessage = {
  session_id?: string;
  type?: string;
} & UnknownRecord;

function isResultMessage(value: unknown): value is ResultMessage {
  if (!isPlainRecord(value)) return false;
  if (typeof value.type !== 'string') return false;
  const modelUsage = (value as { modelUsage?: unknown }).modelUsage;
  if (modelUsage === undefined) return true;
  return isPlainRecord(modelUsage);
}

export interface QueryCompletionParams {
  isPersistent: boolean;
  persistentWrapper: PersistentQueryWrapper | null;
  capturedSessionId?: string | null;
  sessionId?: string | null;
  options: ClaudeOptions;
}

export interface QueryErrorParams {
  isPersistent: boolean;
  capturedSessionId?: string | null;
  sessionId?: string | null;
  options: ClaudeOptions;
}

/**
 * Sends a transformed message to the WebSocket client
 */
function sendTransformedMessage(
  ws: { send?: (data: unknown) => void },
  message: unknown,
  sessionId: string | null
): void {
  const transformedMessage = transformMessage(message);
  ws.send?.({
    type: 'claude-response',
    data: transformedMessage,
    sessionId: sessionId || null,
  });
}

/**
 * In-memory map of last-known cumulative token counts per session.
 * Used to compute deltas for incremental writes to token_usage_daily.
 * Key: provider sessionId (or appSessionId)
 */
const lastKnownTokens = new Map<string, TokenCounts>();

// --- Response metrics timing tracking ---

/** Minimum stream duration (ms) to consider streaming data valid for TPS calc. */
const MIN_STREAM_DURATION_MS = 1000;

/**
 * Compute tokens-per-second.
 * Exported for unit testing.
 */
export function computeTps(
  outputTokens: number,
  streamDurationMs: number,
  totalLatencyMs: number
): number {
  if (outputTokens <= 0) return 0;
  // If stream duration is >= threshold, we have real streaming data; otherwise
  // fall back to totalLatency as effective throughput denominator.
  const durationMs = streamDurationMs >= MIN_STREAM_DURATION_MS ? streamDurationMs : totalLatencyMs;
  if (durationMs <= 0) return 0;
  return outputTokens / (durationMs / 1000);
}

interface QueryTimingState {
  queryStartTime: number;
  firstTokenTime: number | null;
  /** First token from any message (including subagent). Fallback for TTFT. */
  anyFirstTokenTime: number | null;
  completionTime: number | null;
  model: string | null;
}
const queryTimings = new Map<string, QueryTimingState>();

/**
 * Mark the start of a new query for a session (called on `user` message).
 */
function startQueryTiming(sessionId: string): void {
  queryTimings.set(sessionId, {
    queryStartTime: Date.now(),
    firstTokenTime: null,
    anyFirstTokenTime: null,
    completionTime: null,
    model: null,
  });
}

/**
 * Mark the first token arrival for a session (called on first top-level `assistant` message).
 */
function markFirstToken(sessionId: string): void {
  const timing = queryTimings.get(sessionId);
  if (timing && timing.firstTokenTime === null) {
    timing.firstTokenTime = Date.now();
  }
}

/**
 * Mark first token from ANY message (including subagent).
 * Used as TTFT fallback when top-level firstTokenTime is never set.
 */
function markAnyFirstToken(sessionId: string): void {
  const timing = queryTimings.get(sessionId);
  if (timing && timing.anyFirstTokenTime === null) {
    timing.anyFirstTokenTime = Date.now();
  }
}

/**
 * Mark the completion time (called at end_turn) without finalizing.
 * Returns preliminary metrics (TTFT + latency, no TPS).
 */
function markCompletion(sessionId: string): { ttftMs: number; totalLatencyMs: number } | null {
  const timing = queryTimings.get(sessionId);
  if (!timing) return null;

  timing.completionTime = Date.now();
  const totalLatencyMs = timing.completionTime - timing.queryStartTime;
  // Use firstTokenTime (top-level) > anyFirstTokenTime (subagent) > totalLatency
  const effectiveFirstToken = timing.firstTokenTime || timing.anyFirstTokenTime;
  const ttftMs = effectiveFirstToken ? effectiveFirstToken - timing.queryStartTime : totalLatencyMs;

  return { ttftMs, totalLatencyMs };
}

/**
 * Finalize metrics on result message: compute TPS from output tokens and record to DB.
 * Returns the computed metrics or null if timing data is incomplete.
 */
function finalizeQueryMetrics(
  sessionId: string,
  outputTokensDelta: number,
  inputTokensDelta: number,
  model: string
): { ttftMs: number; tps: number; totalLatencyMs: number } | null {
  const timing = queryTimings.get(sessionId);
  if (!timing) return null;

  const endTime = timing.completionTime || Date.now();
  const totalLatencyMs = endTime - timing.queryStartTime;
  // Use firstTokenTime (top-level) > anyFirstTokenTime (subagent) > totalLatency
  const effectiveFirstToken = timing.firstTokenTime || timing.anyFirstTokenTime;
  const ttftMs = effectiveFirstToken ? effectiveFirstToken - timing.queryStartTime : totalLatencyMs;

  // TPS = outputTokens / generationDuration
  // The Claude Agent SDK delivers complete messages (not streaming chunks),
  // so firstTokenTime ≈ completionTime (within a few ms). When that happens,
  // we cannot measure true streaming speed. Instead, compute "effective
  // throughput" = outputTokens / totalLatency (includes network + queue + gen).
  const streamDurationMs = timing.firstTokenTime ? endTime - timing.firstTokenTime : 0;
  const tps = computeTps(outputTokensDelta, streamDurationMs, totalLatencyMs);

  // Record to database
  responseMetricsDb.record({
    sessionId,
    model,
    ttftMs,
    tps,
    totalLatencyMs,
    outputTokens: outputTokensDelta,
    inputTokens: inputTokensDelta,
  });

  // Clean up timing state
  queryTimings.delete(sessionId);

  log.debug('Finalized response metrics', {
    session: sessionId.slice(0, 12),
    ttftMs,
    tps: Math.round(tps),
    totalLatencyMs,
  });

  return { ttftMs, tps, totalLatencyMs };
}

/**
 * Clean up timing state for a session.
 */
export function cleanupQueryTiming(sessionId: string): void {
  queryTimings.delete(sessionId);
}

/**
 * Remove cached token counters for a session to prevent memory leaks.
 * Called when a session is deleted.
 */
export function cleanupSessionTokens(sessionId: string): void {
  lastKnownTokens.delete(sessionId);
}

/**
 * Handles token budget extraction, DB persistence, and sending to frontend.
 */
function handleTokenBudget(
  ws: { send?: (data: unknown) => void },
  message: unknown,
  sessionId: string | null,
  options: ClaudeOptions
): void {
  if (!isResultMessage(message)) return;
  const tokenBudget = extractTokenBudget(message);
  if (!tokenBudget) return;

  log.debug(`Token budget from modelUsage: ${JSON.stringify(tokenBudget)}`);

  // --- Persist to app_sessions (cumulative snapshot) ---
  let appSessionId = options.appSessionId;

  // If appSessionId is not in options, try to resolve it from the provider session ID
  if (!appSessionId && sessionId) {
    try {
      const row = appSessionDb.getAppSessionByProviderSession(sessionId);
      if (row) {
        appSessionId = row.app_session_id;
      }
    } catch {
      // Ignore lookup errors — token tracking is best-effort
    }
  }

  if (appSessionId) {
    try {
      appSessionDb.updateTokenUsage(appSessionId, {
        inputTokens: tokenBudget.cumulative.inputTokens,
        outputTokens: tokenBudget.cumulative.outputTokens,
        cacheReadTokens: tokenBudget.cumulative.cacheReadTokens,
        cacheCreationTokens: tokenBudget.cumulative.cacheCreationTokens,
        totalTokens: tokenBudget.used,
        costUsd: tokenBudget.costUsd,
        model: tokenBudget.model,
      });
    } catch (err) {
      log.error('Failed to persist token usage to app_sessions:', {
        err: err instanceof Error ? err : new Error(String(err)),
      });
    }
  }

  // --- Compute delta and persist to token_usage_daily ---
  const sessionKey = sessionId || appSessionId;
  if (sessionKey) {
    try {
      const current: TokenCounts = {
        inputTokens: tokenBudget.cumulative.inputTokens,
        outputTokens: tokenBudget.cumulative.outputTokens,
        cacheReadTokens: tokenBudget.cumulative.cacheReadTokens,
        cacheCreationTokens: tokenBudget.cumulative.cacheCreationTokens,
      };

      const last = lastKnownTokens.get(sessionKey);
      const delta: TokenCounts = last
        ? {
            inputTokens: Math.max(0, current.inputTokens - last.inputTokens),
            outputTokens: Math.max(0, current.outputTokens - last.outputTokens),
            cacheReadTokens: Math.max(0, current.cacheReadTokens - last.cacheReadTokens),
            cacheCreationTokens: Math.max(
              0,
              current.cacheCreationTokens - last.cacheCreationTokens
            ),
          }
        : current;

      lastKnownTokens.set(sessionKey, current);

      const deltaTotal =
        delta.inputTokens + delta.outputTokens + delta.cacheReadTokens + delta.cacheCreationTokens;

      if (deltaTotal > 0) {
        const pricing = resolveModelPricing(tokenBudget.model);
        const deltaCost = calculateCost(delta, pricing);

        tokenUsageDb.recordDelta({
          model: tokenBudget.model,
          projectPath: options.cwd || null,
          inputTokens: delta.inputTokens,
          outputTokens: delta.outputTokens,
          cacheReadTokens: delta.cacheReadTokens,
          cacheCreationTokens: delta.cacheCreationTokens,
          totalTokens: deltaTotal,
          costUsd: deltaCost,
        });
      }
    } catch (err) {
      log.error('Failed to persist token delta to token_usage_daily:', {
        err: err instanceof Error ? err : new Error(String(err)),
      });
    }
  }

  // --- Send extended event to frontend ---
  ws.send?.({
    type: 'token.budget',
    used: tokenBudget.used,
    limit: tokenBudget.total,
    remaining: Math.max(0, tokenBudget.total - tokenBudget.used),
    inputTokens: tokenBudget.inputTokens,
    outputTokens: tokenBudget.outputTokens,
    cacheReadTokens: tokenBudget.cacheReadTokens,
    cacheCreationTokens: tokenBudget.cacheCreationTokens,
    model: tokenBudget.model,
    costUsd: tokenBudget.costUsd,
    sessionId: sessionId || undefined,
    timestamp: Date.now(),
  });
}

/**
 * Handles session ID capture from first message
 */
function handleSessionCapture({
  message,
  ws,
  queryInstance,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir,
}: SessionCaptureParams): SessionState {
  const msg = message as SDKMessage;
  if (!msg.session_id || capturedSessionId) {
    return { capturedSessionId, sessionCreatedSent };
  }

  const newCapturedSessionId = msg.session_id;

  // Carry over the Pushable input from the early-registered session (app-xxx key)
  // so that send_msg can still push to the input stream after re-registration.
  const previousSession = options.appSessionId ? getSession(options.appSessionId) : null;
  const previousInput = previousSession?.input;

  addSession(
    newCapturedSessionId,
    queryInstance as QueryInstance,
    tempImagePaths,
    tempDir,
    options.cwd || null,
    finalCommand,
    options.permissionPolicy || null,
    previousInput
  );

  // Remove the early-registered app-session-id entry now that the real
  // provider session ID is known.  Without this, abort only removes the
  // provider-uuid key and the stale app-xxx key keeps the session
  // visible in getActiveClaudeSDKSessions() → sidebar blue dot.
  if (options.appSessionId && options.appSessionId !== newCapturedSessionId) {
    removeSession(options.appSessionId);
  }

  if (ws.setSessionId && typeof ws.setSessionId === 'function') {
    ws.setSessionId(newCapturedSessionId);
  }

  let newSessionCreatedSent = sessionCreatedSent;
  if (!sessionId && !sessionCreatedSent) {
    newSessionCreatedSent = true;
    (ws as { send?: (data: unknown) => void }).send?.({
      type: 'session.created',
      sessionId: newCapturedSessionId,
      provider: 'claude',
      timestamp: Date.now(),
    });
  }

  return {
    capturedSessionId: newCapturedSessionId,
    sessionCreatedSent: newSessionCreatedSent,
  };
}

/**
 * Processes a single message from the query stream
 */
export function processMessage({
  message,
  ws,
  queryInstance,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir,
  isPersistent,
}: ProcessMessageParams): ProcessMessageResult {
  const msg = message as SDKMessage;

  // Abort any in-flight suggestion when a new user message comes in
  {
    const earlySessionId = capturedSessionId || sessionId || null;
    if (isPersistent && msg.type === 'user' && earlySessionId) {
      abortSuggestion(earlySessionId);
      // Start response metrics timing for this query
      startQueryTiming(earlySessionId);
    }
  }

  // Register sidechain poller when we detect a subagent message
  {
    const ptui = typeof msg.parent_tool_use_id === 'string' ? msg.parent_tool_use_id : null;
    const sid = capturedSessionId || sessionId;
    if (ptui && sid && options.cwd) {
      registerActiveAgent(sid, ptui, options.cwd, ws as { send?: (data: unknown) => void });
    }
  }

  // Handle session capture
  const sessionState = handleSessionCapture({
    message,
    ws,
    queryInstance,
    options,
    finalCommand,
    sessionId,
    capturedSessionId,
    sessionCreatedSent,
    tempImagePaths,
    tempDir,
  });

  const currentSessionId = sessionState.capturedSessionId || sessionId;

  // Ensure timing is started: for new sessions, sessionId is null when the first
  // user message arrives, so startQueryTiming is missed. Once session_id is captured
  // (or on the first processMessage call with a known sessionId), initialize timing
  // if it hasn't been started yet.
  if (isPersistent && currentSessionId && !queryTimings.has(currentSessionId)) {
    startQueryTiming(currentSessionId);
  }

  // Check if session has been aborted - stop sending messages to the frontend
  // but still persist token data from result messages so cost is recorded
  if (currentSessionId && isSessionAborted(currentSessionId)) {
    if (msg.type === 'result') {
      handleTokenBudget(
        ws as { send?: (data: unknown) => void },
        message,
        currentSessionId || null,
        options
      );
    }
    // Clean up stale timing state to prevent memory leaks
    cleanupQueryTiming(currentSessionId);
    return {
      capturedSessionId: sessionState.capturedSessionId,
      sessionCreatedSent: sessionState.sessionCreatedSent,
      shouldBreak: true,
    };
  }

  // Extract and strip <session_knowledge> blocks from assistant text before sending.
  // This auto-saves session-scoped knowledge entries and removes the blocks from
  // the message so they don't appear in the frontend chat.
  if (isPersistent && msg.type === 'assistant' && options.appSessionId) {
    const assistantMsg = msg as {
      message?: { content?: Array<{ type: string; text?: string }> };
    };
    if (assistantMsg.message?.content) {
      for (const block of assistantMsg.message.content) {
        if (block.type === 'text' && block.text) {
          const result = extractAndSaveSessionKnowledge(
            block.text,
            options.appSessionId,
            options.cwd
          );
          // Always update text — empty blocks also need stripping
          block.text = result.strippedText;
          if (result.savedCount > 0) {
            // Record extracted entries as session refs so they are excluded
            // from re-injection (they're already in the visible context).
            try {
              knowledgeRepo.addSessionRefs(
                options.appSessionId,
                result.savedEntryIds,
                'extraction'
              );
            } catch {
              // best-effort — never block message delivery
            }
          }
        }
      }
    }
  }

  // Send transformed message
  sendTransformedMessage(
    ws as { send?: (data: unknown) => void },
    message,
    currentSessionId || null
  );

  // Append raw entry to session cache so outline/messages APIs can serve it
  // without re-reading the JSONL from disk.
  if (currentSessionId && options.cwd) {
    const projectName = cwdToProjectName(options.cwd);
    const sdkMsg = msg as Record<string, unknown>;
    sessionEntryCache.appendFromStream(projectName, currentSessionId, {
      sessionId: currentSessionId,
      type: sdkMsg.type as string | undefined,
      message: sdkMsg.message as RawEntry['message'],
      timestamp: new Date().toISOString(),
      parent_tool_use_id: sdkMsg.parent_tool_use_id as string | null | undefined,
      uuid: sdkMsg.uuid as string | undefined,
      parentUuid: sdkMsg.parentUuid as string | null | undefined,
    });
  }

  // S0 — capture TodoWrite items into session_tasks (best-effort, never blocks stream).
  // Runs AFTER appendFromStream so the JSONL is already safe even if the DAO throws.
  if (currentSessionId && options.cwd && options.appSessionId) {
    recordTodoWriteIfPresent(msg, options.appSessionId, options.cwd);
  }

  // For persistent queries, detect the end of a turn as early as possible.
  // An assistant message with stop_reason 'end_turn' means the LLM finished
  // its reply and won't invoke any more tools — we can signal completion
  // immediately instead of waiting for the delayed 'result' summary message.
  const shouldBreak = false;
  if (isPersistent && msg.type === 'assistant') {
    // Mark first token for response metrics (only top-level messages)
    const parentToolUseId = (msg as { parent_tool_use_id?: string | null }).parent_tool_use_id;
    if (currentSessionId && !parentToolUseId) {
      markFirstToken(currentSessionId);
    }
    // Always track anyFirstTokenTime (including subagent messages) as TTFT fallback
    if (currentSessionId) {
      markAnyFirstToken(currentSessionId);
    }
    // Track assistant message text for suggestion context
    const assistantMsg = msg as {
      message?: { stop_reason?: string; content?: Array<{ type: string; text?: string }> };
    };
    if (currentSessionId && assistantMsg.message?.content) {
      const textBlock = assistantMsg.message.content.find((b) => b.type === 'text');
      if (textBlock?.text) {
        trackAssistantMessage(currentSessionId, textBlock.text);
      }
    }

    if (assistantMsg.message?.stop_reason === 'end_turn' && currentSessionId) {
      updateSessionStatus(currentSessionId, 'completed');
      notifySessionCompleted(currentSessionId, options.cwd || process.cwd());
      const maybeSender = ws as { send?: (data: unknown) => void };

      // Snapshot completion time for response metrics (finalized at 'result' with token data)
      const prelimMetrics = markCompletion(currentSessionId);

      maybeSender.send?.({
        type: 'claude-complete',
        sessionId: currentSessionId,
        exitCode: 0,
        isNewSession: false,
        ...(prelimMetrics && { responseMetrics: prelimMetrics }),
      });

      // Generate prompt suggestion asynchronously (best-effort)
      generateSuggestion(currentSessionId, maybeSender).catch(() => {});
    }
  }

  // Handle result messages (token accounting)
  if (msg.type === 'result') {
    // Capture pre-update token state for response metrics delta computation
    const preResultTokens = currentSessionId ? lastKnownTokens.get(currentSessionId) : undefined;

    handleTokenBudget(
      ws as { send?: (data: unknown) => void },
      message,
      currentSessionId || null,
      options
    );

    // Finalize response metrics with token data from result message
    if (isPersistent && currentSessionId && queryTimings.has(currentSessionId)) {
      const tokenBudget = isResultMessage(message) ? extractTokenBudget(message) : null;
      if (tokenBudget) {
        // When in-memory baseline is missing (e.g. server restart), fall back to
        // the sum of previously recorded deltas in the DB to avoid treating the
        // entire cumulative count as this query's delta (which causes TPS explosion).
        let baseline = preResultTokens;
        if (!baseline) {
          const dbCumulative = responseMetricsDb.getCumulativeTokens(currentSessionId);
          if (dbCumulative.outputTokens > 0 || dbCumulative.inputTokens > 0) {
            baseline = {
              outputTokens: dbCumulative.outputTokens,
              inputTokens: dbCumulative.inputTokens,
              cacheReadTokens: 0,
              cacheCreationTokens: 0,
            };
          }
        }
        const outputDelta = baseline
          ? Math.max(0, tokenBudget.cumulative.outputTokens - baseline.outputTokens)
          : tokenBudget.cumulative.outputTokens;
        const inputDelta = baseline
          ? Math.max(0, tokenBudget.cumulative.inputTokens - baseline.inputTokens)
          : tokenBudget.cumulative.inputTokens;

        const metrics = finalizeQueryMetrics(
          currentSessionId,
          outputDelta,
          inputDelta,
          tokenBudget.model
        );

        // Send response-metrics event with full data (including TPS)
        if (metrics) {
          const maybeSender = ws as { send?: (data: unknown) => void };
          maybeSender.send?.({
            type: 'response.metrics',
            sessionId: currentSessionId,
            ttftMs: metrics.ttftMs,
            tps: metrics.tps,
            totalLatencyMs: metrics.totalLatencyMs,
          });
        }
      }
    }

    if (isPersistent && currentSessionId) {
      // Ensure status is completed even if we didn't see an end_turn assistant
      // message (e.g. error results, max turns, etc.)
      const session = getSession(currentSessionId);
      if (session?.status === 'running') {
        updateSessionStatus(currentSessionId, 'completed');
        notifySessionCompleted(currentSessionId, options.cwd || process.cwd());
        const maybeSender = ws as { send?: (data: unknown) => void };
        maybeSender.send?.({
          type: 'claude-complete',
          sessionId: currentSessionId,
          exitCode: 0,
          isNewSession: false,
        });

        // Generate prompt suggestion asynchronously (fallback)
        generateSuggestion(currentSessionId, maybeSender).catch(() => {});
      }
    }
  }

  return {
    capturedSessionId: sessionState.capturedSessionId,
    sessionCreatedSent: sessionState.sessionCreatedSent,
    shouldBreak,
  };
}

/**
 * Runs the message processing loop for persistent queries
 * Uses manual iteration to avoid auto-cleanup
 */
export async function runPersistentMessageLoop({
  queryInstance,
  ws,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir,
  persistentWrapper: _persistentWrapper,
  tempSessionKey,
}: PersistentMessageLoopParams): Promise<MessageLoopResult> {
  log.debug('Using manual iteration for persistent Query');

  let currentCapturedSessionId = capturedSessionId;
  let currentSessionCreatedSent = sessionCreatedSent;
  let loopCompleted = false;

  // Cast queryInstance to async iterator
  const iterator = queryInstance as AsyncIterator<SDKMessage>;

  while (true) {
    const { value: message, done } = await iterator.next();

    // Reset keep-alive timeout on every iteration: as long as the SDK
    // yields messages the CLI child process is alive and the persistent
    // query must not be reaped by the idle timer.
    if (currentCapturedSessionId) {
      const sessionKey = `${options.cwd || 'global'}-${currentCapturedSessionId}`;
      resetQueryTimeout(sessionKey);
    }

    if (done || !message) {
      loopCompleted = true;
      break;
    }

    const result = processMessage({
      message,
      ws,
      queryInstance,
      options,
      finalCommand,
      sessionId,
      capturedSessionId: currentCapturedSessionId,
      sessionCreatedSent: currentSessionCreatedSent,
      tempImagePaths,
      tempDir,
      isPersistent: true,
    });

    currentCapturedSessionId = result.capturedSessionId;
    currentSessionCreatedSent = result.sessionCreatedSent;

    // Remap persistent Query from temporary key to real sessionId if needed
    if (tempSessionKey && result.capturedSessionId && !capturedSessionId) {
      const realSessionKey = `${options.cwd || 'global'}-${result.capturedSessionId}`;
      log.debug(`Remapping persistent Query from ${tempSessionKey} to ${realSessionKey}`);
      renamePersistentQuery(tempSessionKey, realSessionKey, result.capturedSessionId);
    }

    if (result.shouldBreak) {
      loopCompleted = true;
      break;
    }
  }

  return {
    capturedSessionId: currentCapturedSessionId,
    sessionCreatedSent: currentSessionCreatedSent,
    loopCompleted,
  };
}

/**
 * Handles completion logic for both persistent and regular queries
 */
export function handleQueryCompletion({
  isPersistent,
  persistentWrapper,
  capturedSessionId,
  sessionId,
  options,
}: QueryCompletionParams): void {
  // Stop sidechain pollers for this session
  const sid = capturedSessionId || sessionId;
  if (sid) deregisterSession(sid);

  if (isPersistent && persistentWrapper) {
    // For persistent queries, don't cleanup - just reset timeout
    log.debug('Keeping persistent Query alive for session');
    const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
    resetQueryTimeout(sessionKey);

    // Mark session as completed but don't remove
    if (capturedSessionId) {
      updateSessionStatus(capturedSessionId, 'completed');
      clearSessionInput(capturedSessionId);
      notifySessionCompleted(capturedSessionId, options.cwd || process.cwd());
      autoExtractSessionKnowledge(capturedSessionId, options.cwd);
      void autoExtractSessionTasks(capturedSessionId, options.cwd || process.cwd());
      // S3 Event Bus — emit session_completed for persistent path.
      emitSessionCompleted({
        appSessionId: capturedSessionId,
        projectPath: options.cwd ?? null,
        model: options.model ?? null,
      });
    }
  } else {
    // Mark session as completed and schedule delayed cleanup
    // This allows frontend to see 'completed' status before removal
    if (capturedSessionId) {
      scheduleSessionRemoval(capturedSessionId, 'completed');
      notifySessionCompleted(capturedSessionId, options.cwd || process.cwd());
      autoExtractSessionKnowledge(capturedSessionId, options.cwd);
      void autoExtractSessionTasks(capturedSessionId, options.cwd || process.cwd());
      // S3 Event Bus — emit session_completed for one-shot path.
      emitSessionCompleted({
        appSessionId: capturedSessionId,
        projectPath: options.cwd ?? null,
        model: options.model ?? null,
      });
    }
  }
}

/**
 * Handles error completion logic
 */
export function handleQueryError({
  isPersistent,
  capturedSessionId,
  sessionId,
  options,
}: QueryErrorParams): void {
  // Stop sidechain pollers for this session
  const sid = capturedSessionId || sessionId;
  if (sid) deregisterSession(sid);

  if (isPersistent) {
    // For persistent queries, keep them alive even after error
    log.debug('Error occurred, but keeping persistent Query alive for session');
    const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
    resetQueryTimeout(sessionKey);

    // Mark session as failed but don't remove
    if (capturedSessionId) {
      updateSessionStatus(capturedSessionId, 'failed');
      clearSessionInput(capturedSessionId);
      notifySessionError(capturedSessionId, options.cwd || process.cwd());
    }
  } else {
    // Mark session as failed and schedule delayed cleanup
    // This allows frontend to see 'failed' status before removal
    if (capturedSessionId) {
      scheduleSessionRemoval(capturedSessionId, 'failed');
      notifySessionError(capturedSessionId, options.cwd || process.cwd());
    }
  }
}
