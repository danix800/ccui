import express from 'express';

import { extractionProgressDb } from '@server/database/knowledge';
import { getSessions } from '@server/projects/claude-sessions';
import messageService from '@server/services/message-service';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ArchaeologyDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createArchaeologyRouter(dependencies: ArchaeologyDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();
  const log = createLogger(import.meta.url);

  // ──────────────────────────────────────────────────────────────────────────
  // GET /api/internal/knowledge/archaeology/pending
  // Returns sessions with unprocessed turns for archaeology extraction.
  // ──────────────────────────────────────────────────────────────────────────
  router.get(
    '/knowledge/archaeology/pending',
    localhostOnly,
    async (req: Request, res: Response): Promise<void> => {
      const { projectName, limit } = req.query;

      if (!projectName || typeof projectName !== 'string') {
        res.status(400).json({ error: 'projectName query parameter is required' });
        return;
      }

      try {
        const limitNum = limit ? parseInt(limit as string) : 20;

        // 1. Get ALL sessions from disk
        const allSessions = await getSessions(projectName, 1000, 0);

        // 2. Cross-reference with extraction_progress to find unprocessed sessions
        const pendingSessions: {
          sessionId: string;
          projectName: string;
          totalMessages: number;
          processedUpTo: number;
          unprocessedCount: number;
          lastProcessedAt: string | null;
          topic: string | null;
        }[] = [];

        for (const session of allSessions.sessions) {
          const totalMessages = session.messageCount ?? 0;
          if (totalMessages === 0) continue;

          const progress = extractionProgressDb.getProgress(session.id);
          const processedUpTo = progress?.processed_up_to ?? 0;

          if (processedUpTo < totalMessages) {
            pendingSessions.push({
              sessionId: session.id,
              projectName,
              totalMessages,
              processedUpTo,
              unprocessedCount: totalMessages - processedUpTo,
              lastProcessedAt: progress?.last_processed_at ?? null,
              topic: null, // populated below after limit
            });
          }
        }

        // 3. Sort by most unprocessed first, apply limit
        pendingSessions.sort((a, b) => b.unprocessedCount - a.unprocessedCount);
        const limited = pendingSessions.slice(0, limitNum);

        // 4. Extract topic hint from first user message for each session
        interface TopicRawMessage {
          type?: string;
          message?: { role?: string; content?: string | Array<{ type: string; text?: string }> };
        }
        await Promise.all(
          limited.map(async (s) => {
            try {
              const first = await messageService.getMessages(s.sessionId, {
                projectName: projectName as string,
                offset: 0,
                limit: 5,
              });
              const userMsg = (first.messages as TopicRawMessage[]).find(
                (m) => (m.type === 'user' || m.type === 'human') && m.message
              );
              if (userMsg?.message) {
                const raw = userMsg.message.content;
                let text = '';
                if (typeof raw === 'string') text = raw;
                else if (Array.isArray(raw)) {
                  text = raw
                    .filter((c) => c.type === 'text' && c.text)
                    .map((c) => c.text)
                    .join(' ');
                }
                s.topic = text.slice(0, 120) || null;
              }
            } catch {
              // Non-critical: leave topic as null
            }
          })
        );

        res.json({ success: true, sessions: limited });
      } catch (error) {
        log.error('Archaeology: pending sessions error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // GET /api/internal/knowledge/archaeology/sessions/:sessionId/unprocessed
  // Returns unprocessed messages for a session (from processed_up_to onward).
  // ──────────────────────────────────────────────────────────────────────────
  router.get(
    '/knowledge/archaeology/sessions/:sessionId/unprocessed',
    localhostOnly,
    async (req: Request, res: Response): Promise<void> => {
      const { sessionId } = req.params;
      const { projectName, limit: queryLimit, offset: queryOffset } = req.query;

      if (!projectName || typeof projectName !== 'string') {
        res.status(400).json({ error: 'projectName query parameter is required' });
        return;
      }

      try {
        const progress = extractionProgressDb.getProgress(sessionId);
        const baseOffset = progress?.processed_up_to ?? 0;

        // Use MessageService for provider-agnostic message access
        const result = await messageService.getMessages(sessionId, {
          projectName,
          offset: baseOffset,
          limit: null, // fetch all remaining, filter/paginate below
        });

        // Filter to conversation messages only and flatten structure.
        // Raw JSONL entries have role/content nested under `message`,
        // and include non-conversation types (last-prompt, progress, queue-operation).
        const conversationTypes = new Set(['user', 'assistant', 'human']);
        interface RawMessage {
          type?: string;
          message?: {
            role?: string;
            content?: string | Array<{ type: string; text?: string }>;
          };
          timestamp?: string;
          uuid?: string;
        }
        const allFiltered = (result.messages as RawMessage[])
          .map((m, i) => ({ raw: m, rawIndex: baseOffset + i }))
          .filter(({ raw }) => raw.type && conversationTypes.has(raw.type) && raw.message)
          .map(({ raw, rawIndex }) => {
            const rawContent = raw.message!.content;
            let text = '';
            if (typeof rawContent === 'string') {
              text = rawContent;
            } else if (Array.isArray(rawContent)) {
              text = rawContent
                .filter((c) => c.type === 'text' && c.text)
                .map((c) => c.text)
                .join('\n');
            }
            return {
              cursor: rawIndex + 1, // opaque cursor: next read position
              role: raw.message!.role ?? raw.type,
              content: text,
              timestamp: raw.timestamp,
              uuid: raw.uuid,
            };
          })
          // Filter out empty-content messages (tool calls, system noise)
          .filter((m) => m.content.trim() !== '');

        // Compute stats before pagination
        let userCount = 0;
        let assistantCount = 0;
        let totalChars = 0;
        for (const m of allFiltered) {
          if (m.role === 'user' || m.role === 'human') userCount++;
          else if (m.role === 'assistant') assistantCount++;
          totalChars += m.content.length;
        }

        // Apply pagination on the filtered set
        const pgOffset = queryOffset ? parseInt(queryOffset as string) : 0;
        const pgLimit = queryLimit ? parseInt(queryLimit as string) : allFiltered.length;
        const paginated = allFiltered.slice(pgOffset, pgOffset + pgLimit);

        res.json({
          success: true,
          sessionId,
          projectName,
          cursor: baseOffset,
          messages: paginated,
          total: result.total,
          filteredTotal: allFiltered.length,
          returnedCount: paginated.length,
          hasMore: pgOffset + pgLimit < allFiltered.length,
          stats: {
            userCount,
            assistantCount,
            totalChars,
            avgLength: allFiltered.length > 0 ? Math.round(totalChars / allFiltered.length) : 0,
          },
        });
      } catch (error) {
        log.error('Archaeology: unprocessed messages error', { err: error, sessionId });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // POST /api/internal/knowledge/archaeology/sessions/:sessionId/mark-processed
  // Marks extraction progress for a session.
  // ──────────────────────────────────────────────────────────────────────────
  router.post(
    '/knowledge/archaeology/sessions/:sessionId/mark-processed',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { sessionId } = req.params;
      const { projectName, cursor, processedUpTo, extractedCount, skippedCount } = req.body;
      const position = cursor ?? processedUpTo; // cursor preferred, processedUpTo for backward compat

      if (!projectName || position === undefined) {
        res.status(400).json({ error: 'projectName and cursor are required' });
        return;
      }

      try {
        // Get total messages to store alongside progress
        const existing = extractionProgressDb.getProgress(sessionId);
        const totalMessages = existing?.total_messages ?? position;

        extractionProgressDb.upsertProgress(
          sessionId,
          projectName,
          position,
          totalMessages,
          extractedCount ?? 0,
          skippedCount ?? 0
        );

        log.info('Archaeology: marked progress', {
          sessionId,
          cursor: position,
          extractedCount,
          skippedCount,
        });

        res.json({
          success: true,
          sessionId,
          cursor: position,
        });
      } catch (error) {
        log.error('Archaeology: mark-processed error', { err: error, sessionId });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ──────────────────────────────────────────────────────────────────────────
  // POST /api/internal/knowledge/archaeology/register
  // Register sessions for archaeology tracking (batch).
  // Called when discovering sessions that should be tracked.
  // ──────────────────────────────────────────────────────────────────────────
  router.post(
    '/knowledge/archaeology/register',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { sessions } = req.body;

      if (!Array.isArray(sessions)) {
        res.status(400).json({ error: 'sessions array is required' });
        return;
      }

      try {
        let registered = 0;
        for (const s of sessions) {
          if (s.sessionId && s.projectName) {
            extractionProgressDb.registerSession(s.sessionId, s.projectName, s.totalMessages ?? 0);
            registered++;
          }
        }

        log.info('Archaeology: registered sessions', { count: registered });
        res.json({ success: true, registered });
      } catch (error) {
        log.error('Archaeology: register error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
