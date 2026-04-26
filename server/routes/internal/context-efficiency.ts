/**
 * Context Efficiency API Routes
 *
 * Mounted at /api/internal/context-efficiency/
 */

import express from 'express';

import { contextEfficiencyDb } from '@server/database/context-efficiency';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ContextEfficiencyDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

const log = createLogger(import.meta.url);

// ── Trend judgment algorithm ───────────────────────────────────────────────

interface DayMetric {
  avgMessagesPerSegment: number;
  compactionsPerDay: number;
  cacheHitRate: number;
  avgInputTokensPerTurn: number;
}

function mean(arr: DayMetric[], key: keyof DayMetric): number {
  if (arr.length === 0) return 0;
  return arr.reduce((sum, item) => sum + item[key], 0) / arr.length;
}

function computeTrend(timeline: DayMetric[]): 'improving' | 'stable' | 'degrading' {
  if (timeline.length < 4) return 'stable';

  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);

  const avgFirst = mean(firstHalf, 'avgMessagesPerSegment');
  const avgSecond = mean(secondHalf, 'avgMessagesPerSegment');

  if (avgFirst === 0) return 'stable';
  const changeRate = (avgSecond - avgFirst) / avgFirst;

  if (changeRate < -0.15) return 'degrading';
  if (changeRate > 0.15) return 'improving';
  return 'stable';
}

interface DegradationSignal {
  metric: string;
  direction: 'up' | 'down';
  changePercent: number;
}

function computeDegradationSignals(timeline: DayMetric[]): DegradationSignal[] {
  if (timeline.length < 4) return [];

  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);

  const signals: DegradationSignal[] = [];

  // Input tokens per turn increase > 15%
  const avgInputFirst = mean(firstHalf, 'avgInputTokensPerTurn');
  const avgInputSecond = mean(secondHalf, 'avgInputTokensPerTurn');
  if (avgInputFirst > 0) {
    const change = (avgInputSecond - avgInputFirst) / avgInputFirst;
    if (change > 0.15) {
      signals.push({
        metric: 'inputTokensPerTurn',
        direction: 'up',
        changePercent: Math.round(change * 100),
      });
    }
  }

  // Cache hit rate decrease > 5 percentage points
  const cacheFirst = mean(firstHalf, 'cacheHitRate');
  const cacheSecond = mean(secondHalf, 'cacheHitRate');
  const cacheDiff = cacheFirst - cacheSecond;
  if (cacheDiff > 0.05) {
    signals.push({
      metric: 'cacheHitRate',
      direction: 'down',
      changePercent: Math.round(cacheDiff * 100),
    });
  }

  // Compactions per day increase > 20%
  const compFirst = mean(firstHalf, 'compactionsPerDay');
  const compSecond = mean(secondHalf, 'compactionsPerDay');
  if (compFirst > 0) {
    const change = (compSecond - compFirst) / compFirst;
    if (change > 0.2) {
      signals.push({
        metric: 'compactionsPerDay',
        direction: 'up',
        changePercent: Math.round(change * 100),
      });
    }
  }

  return signals;
}

// ── Router ─────────────────────────────────────────────────────────────────

export default function createContextEfficiencyRouter(
  dependencies: ContextEfficiencyDependencies
): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // GET /api/internal/context-efficiency/trends?days=7
  router.get('/context-efficiency/trends', localhostOnly, (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      const rows = contextEfficiencyDb.getTrends(days);

      const timeline = rows.map((row) => {
        const cacheHitRate =
          row.total_input > 0 ? row.total_cache_read / (row.total_cache_read + row.total_input) : 0;
        return {
          date: row.date,
          sessionCount: row.session_count,
          compactionCount: row.compaction_count,
          avgMessagesPerSegment: Math.round(row.avg_messages_per_segment * 10) / 10,
          avgTurnsPerSegment: Math.round(row.avg_turns_per_segment * 10) / 10,
          avgSegmentDurationSec: Math.round(row.avg_segment_duration_sec),
          avgInputTokensPerTurn: Math.round(row.avg_input_tokens_per_turn),
          avgOutputTokensPerTurn: Math.round(row.avg_output_tokens_per_turn),
          cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
          avgPreTokens: Math.round(row.avg_pre_tokens || 0),
        };
      });

      // Compute summary
      const totalSessions = rows.reduce((sum, r) => sum + r.session_count, 0);
      const totalCompactions = rows.reduce((sum, r) => sum + r.compaction_count, 0);
      const avgMessagesPerSegment =
        rows.length > 0
          ? rows.reduce((sum, r) => sum + r.avg_messages_per_segment, 0) / rows.length
          : 0;

      const totalCacheRead = rows.reduce((sum, r) => sum + r.total_cache_read, 0);
      const totalInput = rows.reduce((sum, r) => sum + r.total_input, 0);
      const avgCacheHitRate = totalInput > 0 ? totalCacheRead / (totalCacheRead + totalInput) : 0;

      const dayMetrics: DayMetric[] = timeline.map((t) => ({
        avgMessagesPerSegment: t.avgMessagesPerSegment,
        compactionsPerDay: t.compactionCount,
        cacheHitRate: t.cacheHitRate,
        avgInputTokensPerTurn: t.avgInputTokensPerTurn,
      }));

      const trend = computeTrend(dayMetrics);
      const degradationSignals =
        trend === 'degrading' ? computeDegradationSignals(dayMetrics) : undefined;

      res.json({
        timeline,
        summary: {
          totalSessions,
          totalCompactions,
          avgMessagesPerSegment: Math.round(avgMessagesPerSegment * 10) / 10,
          avgCacheHitRate: Math.round(avgCacheHitRate * 1000) / 1000,
          trend,
          degradationSignals,
        },
      });
    } catch (err) {
      log.error('Failed to get context efficiency trends', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/context-efficiency/sessions?days=7&limit=20
  router.get('/context-efficiency/sessions', localhostOnly, (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      const limit = parseInt(req.query.limit as string) || 20;
      const rows = contextEfficiencyDb.getSessions(days, limit);

      const sessions = rows.map((row) => {
        const cacheHitRate =
          row.total_input > 0 ? row.total_cache_read / (row.total_cache_read + row.total_input) : 0;
        return {
          sessionId: row.session_id,
          projectPath: row.project_path || '',
          createdAt: row.created_at || '',
          compactionCount: row.compaction_count,
          totalTurns: row.total_turns,
          avgMessagesPerSegment: Math.round(row.avg_messages_per_segment * 10) / 10,
          avgInputTokensPerTurn: Math.round(row.avg_input_tokens_per_turn),
          cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
          totalDurationSec: Math.round(row.total_duration_sec),
        };
      });

      res.json({ sessions });
    } catch (err) {
      log.error('Failed to get context efficiency sessions', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/context-efficiency/segments/:sessionId
  router.get(
    '/context-efficiency/segments/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        const { compactions, turns } = contextEfficiencyDb.getSegments(sessionId);

        // Group turns by segment
        const turnsBySegment = new Map<number, typeof turns>();
        for (const turn of turns) {
          const seg = turn.segment_index;
          if (!turnsBySegment.has(seg)) turnsBySegment.set(seg, []);
          turnsBySegment.get(seg)!.push(turn);
        }

        const segments = compactions.map((c) => {
          const segTurns = turnsBySegment.get(c.segment_index) || [];

          const fileReadTurns = segTurns.filter((t) => t.has_file_read === 1);
          const agentCallTurns = segTurns.filter((t) => t.has_agent_call === 1);
          const otherTurns = segTurns.filter(
            (t) => t.has_file_read === 0 && t.has_agent_call === 0
          );

          const sumInput = (arr: typeof segTurns) =>
            arr.reduce(
              (s, t) => s + t.input_tokens + t.cache_read_tokens + t.cache_creation_tokens,
              0
            );

          const totalInputTokens = sumInput(segTurns);
          const totalOutputTokens = segTurns.reduce((s, t) => s + t.output_tokens, 0);
          const totalCacheRead = segTurns.reduce((s, t) => s + t.cache_read_tokens, 0);

          const cacheHitRate = totalInputTokens > 0 ? totalCacheRead / totalInputTokens : 0;

          const topTurns = [...segTurns]
            .sort(
              (a, b) =>
                b.input_tokens +
                b.cache_read_tokens +
                b.cache_creation_tokens -
                (a.input_tokens + a.cache_read_tokens + a.cache_creation_tokens)
            )
            .slice(0, 3)
            .map((t) => ({
              turnIndex: t.turn_index,
              inputTokens: t.input_tokens + t.cache_read_tokens + t.cache_creation_tokens,
              outputTokens: t.output_tokens,
              hasFileRead: t.has_file_read === 1,
              hasAgentCall: t.has_agent_call === 1,
              toolCallCount: t.tool_call_count,
            }));

          const lastTurn = segTurns[segTurns.length - 1];
          const endTime = lastTurn ? lastTurn.timestamp : c.timestamp;

          return {
            segmentIndex: c.segment_index,
            startTime: segTurns[0]?.timestamp || c.timestamp,
            endTime,
            trigger: c.trigger_type,
            preTokens: c.pre_tokens,
            messageCount: c.segment_message_count,
            turnCount: c.segment_turn_count,
            durationSec: Math.round(c.segment_duration_sec),
            totalInputTokens,
            totalOutputTokens,
            cacheHitRate: Math.round(cacheHitRate * 1000) / 1000,
            attribution: {
              fileReadTurns: fileReadTurns.length,
              fileReadTokens: sumInput(fileReadTurns),
              agentCallTurns: agentCallTurns.length,
              agentCallTokens: sumInput(agentCallTurns),
              otherTurns: otherTurns.length,
              otherTokens: sumInput(otherTurns),
            },
            topTurns,
          };
        });

        res.json({ segments });
      } catch (err) {
        log.error('Failed to get context efficiency segments', { err });
        res.status(500).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}
