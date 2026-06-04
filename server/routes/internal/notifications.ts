import express from 'express';

import { sendDingTalkStreamImage, sendDingTalkStreamMarkdown } from '@server/notifications';
import { createLogger } from '@server/utils/logger';

import type { Router } from 'express';

const log = createLogger(import.meta.url);

interface NotificationsDependencies {
  localhostOnly: express.RequestHandler;
}

export default function createNotificationsRouter(deps: NotificationsDependencies): Router {
  const router = express.Router();

  router.post(
    '/notifications/dingtalk/send',
    deps.localhostOnly,
    async (req, res): Promise<void> => {
      const body = (req.body ?? {}) as {
        title?: unknown;
        text?: unknown;
        image_path?: unknown;
      };
      const { title, text, image_path } = body;

      // Image branch: image_path is a non-empty string. Title/text are ignored.
      if (typeof image_path === 'string' && image_path.length > 0) {
        log.info('ding_send invoked (image)', { imagePath: image_path });
        const result = await sendDingTalkStreamImage(image_path);
        if (result.success) {
          res.status(200).json({ success: true });
        } else {
          log.warn('ding_send image downstream failure', { error: result.error });
          res.status(200).json({ success: false, error: result.error });
        }
        return;
      }

      // Markdown branch (existing behavior): both title and text required.
      if (
        typeof title !== 'string' ||
        title.length === 0 ||
        typeof text !== 'string' ||
        text.length === 0
      ) {
        log.debug('ding_send rejected: missing title or text', {
          hasTitle: typeof title === 'string' && title.length > 0,
          hasText: typeof text === 'string' && text.length > 0,
          hasImagePath: typeof image_path === 'string' && image_path.length > 0,
        });
        res.status(400).json({ error: 'title and text are required' });
        return;
      }

      log.info('ding_send invoked (markdown)', { titleLen: title.length, textLen: text.length });
      const result = await sendDingTalkStreamMarkdown(title, text);

      // Failure mode (Stream not configured, DingTalk OpenAPI error, etc.) is reported
      // to the agent as a 200 with {success: false, error}, NOT as a 4xx/5xx — the HTTP
      // call itself succeeded; only the downstream send failed.
      if (result.success) {
        res.status(200).json({ success: true });
      } else {
        log.warn('ding_send downstream failure', { error: result.error });
        res.status(200).json({ success: false, error: result.error });
      }
    }
  );

  return router;
}
