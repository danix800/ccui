/**
 * DingTalk group robot HTTP client for sending notifications.
 * Supports signed webhooks via HmacSHA256.
 * Webhook URL and secret are treated as credentials and never logged.
 */

import crypto from 'crypto';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface DingTalkConfig {
  webhookUrl: string;
  secret?: string | null;
}

interface DingTalkResult {
  success: boolean;
  error?: string;
}

/**
 * Compute the DingTalk sign parameter.
 * Algorithm: HmacSHA256(timestamp + "\n" + secret) → Base64
 */
function computeSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(stringToSign);
  return encodeURIComponent(hmac.digest('base64'));
}

/**
 * Send a Markdown notification to a DingTalk group robot.
 * Async, non-blocking — errors are silently caught so they never
 * disrupt the caller's flow.
 */
async function sendDingTalkNotification(
  config: DingTalkConfig,
  title: string,
  message: string
): Promise<DingTalkResult> {
  let url = config.webhookUrl;

  if (config.secret) {
    const timestamp = Date.now();
    const sign = computeSign(timestamp, config.secret);
    url = `${url}&timestamp=${timestamp}&sign=${sign}`;
  }

  const body = {
    msgtype: 'markdown',
    markdown: {
      title,
      text: message,
    },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        // ignore
      }
      const errorMsg = `HTTP ${response.status}${detail ? ': ' + detail.slice(0, 200) : ''}`;
      log.warn(`DingTalk push failed (${errorMsg})`);
      return { success: false, error: errorMsg };
    }

    // DingTalk returns 200 even on logical errors; check errcode
    const json = (await response.json()) as { errcode?: number; errmsg?: string };
    if (json.errcode && json.errcode !== 0) {
      const errorMsg = `DingTalk error ${json.errcode}: ${json.errmsg || 'unknown'}`;
      log.warn(`DingTalk push failed (${errorMsg})`);
      return { success: false, error: errorMsg };
    }

    return { success: true };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'network error';
    log.warn(`DingTalk push failed (${errorMsg})`);
    return { success: false, error: errorMsg };
  }
}

export { sendDingTalkNotification };
export type { DingTalkResult };
