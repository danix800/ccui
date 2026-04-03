/**
 * Send DingTalk interactive cards (ActionCard) via webhook.
 * Reuses the existing webhook URL but sends ActionCard instead of Markdown.
 */

import crypto from 'crypto';

import { buildAskUserCard, buildPermissionCard } from '@server/notifications/card-templates';
import { createLogger } from '@server/utils/logger';

import type { AskUserCardData, PermissionCardData } from '@server/notifications/card-templates';
import type { DingTalkConfig } from '@server/notifications/dingtalk';

const log = createLogger(import.meta.url);

type CardRequest =
  | (PermissionCardData & { type: 'permission' })
  | (AskUserCardData & { type: 'askUser' });

function computeSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(stringToSign);
  return encodeURIComponent(hmac.digest('base64'));
}

/**
 * Send an interactive card to DingTalk via the webhook URL.
 */
async function sendDingTalkCard(
  config: DingTalkConfig,
  data: CardRequest
): Promise<{ success: boolean; error?: string }> {
  let url = config.webhookUrl;

  if (config.secret) {
    const timestamp = Date.now();
    const sign = computeSign(timestamp, config.secret);
    url = `${url}&timestamp=${timestamp}&sign=${sign}`;
  }

  let body: unknown;
  if (data.type === 'permission') {
    body = buildPermissionCard(data);
  } else {
    body = buildAskUserCard(data);
  }

  if (!body) {
    return { success: false, error: 'Failed to build card' };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as { errcode?: number; errmsg?: string };
    if (json.errcode && json.errcode !== 0) {
      return { success: false, error: `DingTalk error ${json.errcode}: ${json.errmsg}` };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    log.warn('DingTalk card send failed', { error: msg });
    return { success: false, error: msg };
  }
}

export { sendDingTalkCard };
