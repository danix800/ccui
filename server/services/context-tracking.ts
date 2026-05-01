/**
 * Context Tracking Service
 *
 * Maintains in-memory per-session segment state for context efficiency observability.
 * Bridges real-time WS events to persistent DB records.
 */

import {
  contextEfficiencyDb,
  type CompactionEventInsert,
  type TurnMetricInsert,
} from '@server/database/context-efficiency';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── In-memory state ────────────────────────────────────────────────────────

interface SegmentState {
  segmentIndex: number;
  turnIndex: number;
  segmentStartTime: number; // epoch ms
  segmentMessageCount: number;
  segmentTurnCount: number;
}

const sessionSegmentState = new Map<string, SegmentState>();

// ── Pending compaction (two-phase capture) ─────────────────────────────────

interface PendingCompaction {
  segmentState: SegmentState;
  cumulativeInputTokens: number;
  cumulativeOutputTokens: number;
  cumulativeCacheReadTokens: number;
  cumulativeCacheCreationTokens: number;
  startTime: number;
}

const pendingCompactions = new Map<string, PendingCompaction>();

// ── Turn tool tracking ─────────────────────────────────────────────────────

interface TurnToolState {
  toolCallCount: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
}

const currentTurnTools = new Map<string, TurnToolState>();

// ── Public API ─────────────────────────────────────────────────────────────

function getOrCreateState(sessionId: string): SegmentState {
  let state = sessionSegmentState.get(sessionId);
  if (!state) {
    // Query DB for existing max indices to avoid UNIQUE constraint conflicts after restart
    const { maxTurnIndex, maxSegmentIndex } = contextEfficiencyDb.getSessionMaxIndices(sessionId);

    state = {
      segmentIndex: maxSegmentIndex + 1,
      turnIndex: maxTurnIndex + 1,
      segmentStartTime: Date.now(),
      segmentMessageCount: 0,
      segmentTurnCount: 0,
    };
    sessionSegmentState.set(sessionId, state);
    log.debug('Initialized segment state from DB', {
      sessionId,
      turnIndex: state.turnIndex,
      segmentIndex: state.segmentIndex,
    });
  }
  return state;
}

/**
 * Record a tool call in the current turn.
 * Called from WS adapter when a tool_call event is detected.
 */
export function recordToolCall(sessionId: string, toolName: string): void {
  let tools = currentTurnTools.get(sessionId);
  if (!tools) {
    tools = { toolCallCount: 0, hasFileRead: false, hasAgentCall: false };
    currentTurnTools.set(sessionId, tools);
  }
  tools.toolCallCount++;

  const fileReadTools = ['Read', 'Glob', 'Grep'];
  if (fileReadTools.includes(toolName)) {
    tools.hasFileRead = true;
  }
  if (toolName === 'Agent') {
    tools.hasAgentCall = true;
  }
}

/**
 * Increment the session message count (called for each user/assistant message).
 */
export function recordMessage(sessionId: string): void {
  const state = getOrCreateState(sessionId);
  state.segmentMessageCount++;
}

/**
 * Record a turn completion. Writes to turn_metrics DB and increments counters.
 */
export function recordTurnComplete(
  sessionId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  }
): void {
  const state = getOrCreateState(sessionId);
  const tools = currentTurnTools.get(sessionId) || {
    toolCallCount: 0,
    hasFileRead: false,
    hasAgentCall: false,
  };

  const metric: TurnMetricInsert = {
    sessionId,
    segmentIndex: state.segmentIndex,
    turnIndex: state.turnIndex,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheCreationTokens: usage.cacheCreationTokens,
    toolCallCount: tools.toolCallCount,
    hasFileRead: tools.hasFileRead,
    hasAgentCall: tools.hasAgentCall,
  };

  contextEfficiencyDb.insertTurnMetric(metric);
  log.debug('Turn metric recorded', {
    sessionId,
    turnIndex: state.turnIndex,
    segmentIndex: state.segmentIndex,
    inputTokens: usage.inputTokens,
  });

  state.turnIndex++;
  state.segmentTurnCount++;

  currentTurnTools.delete(sessionId);
}

/**
 * Phase 1 of compaction capture: snapshot current segment state.
 * Called when isCompacting becomes true.
 */
export function onCompactionStart(
  sessionId: string,
  cumulativeTokens: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  }
): void {
  const state = getOrCreateState(sessionId);

  pendingCompactions.set(sessionId, {
    segmentState: { ...state },
    cumulativeInputTokens: cumulativeTokens.inputTokens,
    cumulativeOutputTokens: cumulativeTokens.outputTokens,
    cumulativeCacheReadTokens: cumulativeTokens.cacheReadTokens,
    cumulativeCacheCreationTokens: cumulativeTokens.cacheCreationTokens,
    startTime: Date.now(),
  });

  log.debug('Compaction start captured', {
    sessionId,
    segmentIndex: state.segmentIndex,
  });
}

/**
 * Phase 2 of compaction capture: write compaction_events row, reset segment.
 * Called when isCompacting becomes false.
 */
export function onCompactionEnd(sessionId: string, preTokens?: number | null): void {
  const pending = pendingCompactions.get(sessionId);
  if (!pending) {
    log.warn('Compaction end without pending start', { sessionId });
    return;
  }

  const segState = pending.segmentState;
  const now = Date.now();
  const durationSec = (now - segState.segmentStartTime) / 1000;

  // Skip empty compaction events (sessions that have compaction status changes
  // but no recorded turns, e.g. AI Master sessions)
  if (segState.segmentTurnCount === 0 && segState.segmentMessageCount === 0) {
    log.warn('Skipping empty compaction event', { sessionId, segmentIndex: segState.segmentIndex });
    pendingCompactions.delete(sessionId);
    return;
  }

  const event: CompactionEventInsert = {
    sessionId,
    segmentIndex: segState.segmentIndex,
    triggerType: 'auto',
    preTokens: preTokens ?? null,
    segmentMessageCount: segState.segmentMessageCount,
    segmentTurnCount: segState.segmentTurnCount,
    segmentDurationSec: durationSec,
    cumulativeInputTokens: pending.cumulativeInputTokens,
    cumulativeOutputTokens: pending.cumulativeOutputTokens,
    cumulativeCacheReadTokens: pending.cumulativeCacheReadTokens,
    cumulativeCacheCreationTokens: pending.cumulativeCacheCreationTokens,
  };

  contextEfficiencyDb.insertCompactionEvent(event);
  log.info('Compaction event recorded', {
    sessionId,
    segmentIndex: segState.segmentIndex,
    segmentTurnCount: segState.segmentTurnCount,
    durationSec: Math.round(durationSec),
  });

  // Reset segment state for next segment
  const state = getOrCreateState(sessionId);
  state.segmentIndex++;
  state.segmentStartTime = now;
  state.segmentMessageCount = 0;
  state.segmentTurnCount = 0;

  pendingCompactions.delete(sessionId);
}

/**
 * Clean up session state (called on session end/archive).
 */
export function cleanupSession(sessionId: string): void {
  sessionSegmentState.delete(sessionId);
  pendingCompactions.delete(sessionId);
  currentTurnTools.delete(sessionId);
  log.debug('Session context tracking cleaned up', { sessionId });
}

/**
 * Get current segment state for a session (for diagnostics).
 */
export function getSessionState(sessionId: string): SegmentState | undefined {
  return sessionSegmentState.get(sessionId);
}
