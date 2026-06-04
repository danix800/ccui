/**
 * Send DingTalk interactive cards.
 * Supports two modes:
 *   1. Interactive Card API — uses createAndDeliver with Stream callback (preferred)
 *   2. Webhook — uses existing webhook URL with signing (legacy, non-interactive)
 *
 * Also supports sending plain markdown messages via OpenAPI for non-interactive notifications.
 */

import crypto from 'crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  getAccessToken,
  getCardTemplateId,
  getGroupConversationId,
  getStreamConfig,
} from '@server/notifications/stream-client';
import { createLogger } from '@server/utils/logger';

import type { DingTalkConfig } from '@server/notifications/dingtalk';

const log = createLogger(import.meta.url);

interface PermissionCardData {
  requestId: string;
  sessionTitle: string;
  projectName: string;
  toolName: string;
  toolInput?: string;
}

interface AskUserCardData {
  requestId: string;
  sessionTitle: string;
  projectName: string;
  questions: Array<{
    question: string;
    options?: Array<{ label: string; description?: string }>;
  }>;
}

type CardRequest =
  | (PermissionCardData & { type: 'permission' })
  | (AskUserCardData & { type: 'askUser' });

/**
 * In-memory cache of pending card requests, keyed by requestId.
 * Used by the callback handler to reconstruct the proper updatedInput
 * (e.g., AskUserQuestion answers need the original question text and option labels).
 * Entries are auto-cleaned after 30 minutes.
 */
const pendingCardRequests = new Map<string, { data: CardRequest; createdAt: number }>();
const CARD_REQUEST_TTL_MS = 30 * 60 * 1000;

function cachePendingCardRequest(requestId: string, data: CardRequest): void {
  pendingCardRequests.set(requestId, { data, createdAt: Date.now() });
  // Lazy cleanup
  if (pendingCardRequests.size > 100) {
    const now = Date.now();
    for (const [key, entry] of pendingCardRequests) {
      if (now - entry.createdAt > CARD_REQUEST_TTL_MS) {
        pendingCardRequests.delete(key);
      }
    }
  }
}

function getPendingCardRequest(requestId: string): CardRequest | undefined {
  const entry = pendingCardRequests.get(requestId);
  if (!entry) return undefined;
  if (Date.now() - entry.createdAt > CARD_REQUEST_TTL_MS) {
    pendingCardRequests.delete(requestId);
    return undefined;
  }
  return entry.data;
}

function removePendingCardRequest(requestId: string): void {
  pendingCardRequests.delete(requestId);
}

function computeSign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(stringToSign);
  return encodeURIComponent(hmac.digest('base64'));
}

/**
 * Build cardParamMap for the createAndDeliver API.
 * Maps card template variables to values based on the card type.
 *
 * Expected card template variables:
 *   - title: Card title text
 *   - content: Markdown content (session info, tool details, question text)
 *   - btn_0_text ~ btn_3_text: Button labels
 *   - btn_0_visible ~ btn_3_visible: Button visibility (boolean as string "true"/"false")
 */
function buildCardParamMap(data: CardRequest): Record<string, string> {
  if (data.type === 'permission') {
    const inputDisplay = data.toolInput ? `\n\n**内容**: ${data.toolInput.slice(0, 200)}` : '';
    const content = [
      `**会话**: ${data.sessionTitle.slice(0, 60)}`,
      `**项目**: ${data.projectName}`,
      `**工具**: ${data.toolName}${inputDisplay}`,
      '',
      '请点击按钮审批',
    ].join('\n\n');

    return {
      title: `⚠️ 工具审批 — ${data.toolName}`,
      content,
      btn_0_text: '✅ 允许',
      btn_0_visible: 'true',
      btn_1_text: '❌ 拒绝',
      btn_1_visible: 'true',
      btn_2_text: '',
      btn_2_visible: 'false',
      btn_3_text: '',
      btn_3_visible: 'false',
    };
  }

  // AskUserQuestion
  const question = data.questions[0];
  if (!question) {
    return { title: '❓ AI 需要你的输入', content: '无问题内容' };
  }

  const lines = [
    `**会话**: ${data.sessionTitle.slice(0, 60)}`,
    `**项目**: ${data.projectName}`,
    '',
    `**${question.question}**`,
  ];

  if (question.options?.length) {
    lines.push('');
    question.options.forEach((opt, i) => {
      lines.push(`${i + 1}. **${opt.label}**${opt.description ? ` — ${opt.description}` : ''}`);
    });
  }

  const params: Record<string, string> = {
    title: '❓ AI 需要你的输入',
    content: lines.join('\n\n'),
  };

  // Set button text and visibility for options.
  // Reserve the last visible slot for "其他" (Other) so the user can go to CCUI for free-text input.
  // With 4 button slots: up to 3 options (btn_0..btn_2) + 1 "Other" (btn_3).
  const maxOptionButtons = 3;
  const options = question.options || [];
  for (let i = 0; i < maxOptionButtons; i++) {
    const opt = options[i];
    params[`btn_${i}_text`] = opt?.label || '';
    params[`btn_${i}_visible`] = opt ? 'true' : 'false';
  }
  // "Other" button — always shown when there are options
  if (options.length > 0) {
    params[`btn_3_text`] = '其他…';
    params[`btn_3_visible`] = 'true';
  } else {
    params[`btn_3_text`] = '';
    params[`btn_3_visible`] = 'false';
  }

  return params;
}

/**
 * Send an interactive card via DingTalk createAndDeliver API.
 * Uses Stream callback mode for button clicks.
 */
async function sendViaCreateAndDeliver(
  data: CardRequest
): Promise<{ success: boolean; error?: string }> {
  const streamConfig = getStreamConfig();
  const conversationId = getGroupConversationId();
  const cardTemplateId = getCardTemplateId();

  log.debug('sendViaCreateAndDeliver', {
    hasStreamConfig: !!streamConfig,
    conversationId: conversationId?.slice(0, 12) || null,
    cardTemplateId: cardTemplateId || null,
  });

  if (!streamConfig || !conversationId) {
    const error = !streamConfig
      ? 'Stream not configured'
      : 'No group conversationId — @bot once in the group first';
    log.warn('sendViaCreateAndDeliver skipped', { error });
    return { success: false, error };
  }

  if (!cardTemplateId) {
    return { success: false, error: 'Card template ID not configured' };
  }

  const accessToken = await getAccessToken();
  if (!accessToken) {
    return { success: false, error: 'Failed to get DingTalk access token' };
  }

  const cardParamMap = buildCardParamMap(data);

  // Cache request data for callback handler to reconstruct proper updatedInput
  cachePendingCardRequest(data.requestId, data);

  // outTrackId must be unique per card instance. Encode cardType for callback routing.
  // Format: ccui_<cardType>_<requestId>_<timestamp>
  const outTrackId = `ccui_${data.type}_${data.requestId}_${Date.now()}`;

  // Build the openSpaceId for group chat delivery
  const openSpaceId = `dtv1.card//IM_GROUP.${conversationId}`;

  const body = {
    cardTemplateId,
    outTrackId,
    callbackType: 'STREAM',
    cardData: { cardParamMap },
    imGroupOpenSpaceModel: {
      supportForward: false,
    },
    imGroupOpenDeliverModel: {
      robotCode: streamConfig.appKey,
      extension: {
        requestId: data.requestId,
        cardType: data.type,
      },
    },
    openSpaceId,
  };

  try {
    const response = await fetch('https://api.dingtalk.com/v1.0/card/instances/createAndDeliver', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': accessToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      log.warn('DingTalk createAndDeliver failed', {
        status: response.status,
        detail: detail.slice(0, 300),
      });
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as {
      success?: boolean;
      result?: { outTrackId?: string };
      code?: string;
      message?: string;
    };
    if (json.code) {
      log.warn('DingTalk createAndDeliver error', { code: json.code, message: json.message });
      return { success: false, error: `DingTalk error ${json.code}: ${json.message}` };
    }

    log.info('DingTalk interactive card sent', { outTrackId });
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    log.warn('DingTalk createAndDeliver failed', { error: msg });
    return { success: false, error: msg };
  }
}

/**
 * Send a card to DingTalk via the webhook URL (legacy, non-interactive fallback).
 */
async function sendViaWebhook(
  config: DingTalkConfig,
  data: CardRequest
): Promise<{ success: boolean; error?: string }> {
  // Webhook fallback: send as markdown (no interactive buttons)
  const params = buildCardParamMap(data);

  let url = config.webhookUrl;
  if (!url) return { success: false, error: 'No webhook URL' };

  if (config.secret) {
    const timestamp = Date.now();
    const sign = computeSign(timestamp, config.secret);
    url = `${url}&timestamp=${timestamp}&sign=${sign}`;
  }

  const body = {
    msgtype: 'markdown',
    markdown: {
      title: params.title,
      text: `### ${params.title}\n\n${params.content}`,
    },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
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
    log.warn('DingTalk webhook card send failed', { error: msg });
    return { success: false, error: msg };
  }
}

/**
 * Send a DingTalk interactive card.
 * Tries createAndDeliver API first (Stream mode), falls back to webhook if available.
 */
async function sendDingTalkCard(
  config: DingTalkConfig | null,
  data: CardRequest
): Promise<{ success: boolean; error?: string }> {
  // Try Interactive Card API first (uses Stream credentials + stored conversationId)
  const streamConfig = getStreamConfig();
  let createAndDeliverError: string | undefined;

  if (streamConfig && getGroupConversationId() && getCardTemplateId()) {
    const result = await sendViaCreateAndDeliver(data);
    if (result.success) return result;
    createAndDeliverError = result.error;
    log.warn('createAndDeliver failed, trying webhook fallback', { error: result.error });
  }

  // Fallback to webhook if configured
  if (config?.webhookUrl) {
    return sendViaWebhook(config, data);
  }

  // Return the most specific error available
  if (createAndDeliverError) {
    return { success: false, error: `createAndDeliver failed: ${createAndDeliverError}` };
  }
  if (!streamConfig) {
    return { success: false, error: 'DingTalk not configured (no Stream or Webhook)' };
  }
  if (!getGroupConversationId()) {
    return {
      success: false,
      error: 'No group conversationId registered — please @bot once in the DingTalk group first',
    };
  }
  if (!getCardTemplateId()) {
    return {
      success: false,
      error: 'Card template ID not configured — create a template in DingTalk card platform',
    };
  }
  return { success: false, error: 'Unknown error' };
}

/**
 * Send a markdown message via DingTalk OpenAPI (Stream robot).
 * Used for non-interactive notifications like session_completed / session_error.
 */
async function sendDingTalkStreamMarkdown(
  title: string,
  text: string
): Promise<{ success: boolean; error?: string }> {
  const streamConfig = getStreamConfig();
  const conversationId = getGroupConversationId();
  if (!streamConfig || !conversationId) {
    const reason = !streamConfig ? 'Stream not configured' : 'no conversationId';
    log.debug('sendDingTalkStreamMarkdown skipped', { reason });
    return { success: false, error: `Stream not configured or no conversationId` };
  }

  const accessToken = await getAccessToken();
  if (!accessToken) {
    return { success: false, error: 'Failed to get DingTalk access token' };
  }

  try {
    const response = await fetch('https://api.dingtalk.com/v1.0/robot/groupMessages/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': accessToken,
      },
      body: JSON.stringify({
        robotCode: streamConfig.appKey,
        openConversationId: conversationId,
        msgKey: 'sampleMarkdown',
        msgParam: JSON.stringify({ title, text }),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as {
      processQueryKey?: string;
      code?: string;
      message?: string;
    };
    if (json.code) {
      return { success: false, error: `DingTalk error ${json.code}: ${json.message}` };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    return { success: false, error: msg };
  }
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Send an image message via DingTalk OpenAPI (Stream robot).
 *
 * Pipeline: validate file → upload via oapi.dingtalk.com/media/upload (multipart) →
 * receive media_id → post msgKey=sampleImageMsg with msgParam={photoURL: mediaId}.
 *
 * Note: oapi.dingtalk.com is the legacy domain but accepts the same v1.0 access token
 * that getAccessToken() returns (DingTalk's new and old tokens are interchangeable).
 */
async function sendDingTalkStreamImage(
  imagePath: string
): Promise<{ success: boolean; error?: string }> {
  const streamConfig = getStreamConfig();
  const conversationId = getGroupConversationId();
  if (!streamConfig || !conversationId) {
    const reason = !streamConfig ? 'Stream not configured' : 'no conversationId';
    log.debug('sendDingTalkStreamImage skipped', { reason });
    return { success: false, error: 'Stream not configured or no conversationId' };
  }

  // File existence + size check
  let stat;
  try {
    stat = await fs.stat(imagePath);
  } catch {
    return { success: false, error: `Image not found: ${imagePath}` };
  }
  if (!stat.isFile()) {
    return { success: false, error: `Not a file: ${imagePath}` };
  }
  if (stat.size > MAX_IMAGE_BYTES) {
    return {
      success: false,
      error: `Image too large: ${stat.size} bytes (max ${MAX_IMAGE_BYTES})`,
    };
  }
  if (stat.size === 0) {
    return { success: false, error: 'Image is empty' };
  }

  const accessToken = await getAccessToken();
  if (!accessToken) {
    return { success: false, error: 'Failed to get DingTalk access token' };
  }

  // Step 1: Upload to legacy media endpoint to obtain mediaId
  let mediaId: string;
  try {
    const buffer = await fs.readFile(imagePath);
    const form = new FormData();
    form.append('media', new Blob([buffer]), path.basename(imagePath));
    const uploadUrl = `https://oapi.dingtalk.com/media/upload?access_token=${encodeURIComponent(
      accessToken
    )}&type=image`;
    log.info('sendDingTalkStreamImage uploading', {
      sizeBytes: stat.size,
      basename: path.basename(imagePath),
    });
    const uploadResp = await fetch(uploadUrl, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!uploadResp.ok) {
      const detail = await uploadResp.text().catch(() => '');
      return {
        success: false,
        error: `Upload HTTP ${uploadResp.status}: ${detail.slice(0, 200)}`,
      };
    }
    const uploadJson = (await uploadResp.json()) as {
      errcode?: number;
      errmsg?: string;
      media_id?: string;
    };
    if (typeof uploadJson.errcode === 'number' && uploadJson.errcode !== 0) {
      return {
        success: false,
        error: `Upload error ${uploadJson.errcode}: ${uploadJson.errmsg}`,
      };
    }
    if (!uploadJson.media_id) {
      return { success: false, error: 'Upload response missing media_id' };
    }
    mediaId = uploadJson.media_id;
    log.info('sendDingTalkStreamImage uploaded', { mediaIdPrefix: mediaId.slice(0, 16) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'upload failed';
    log.warn('sendDingTalkStreamImage upload exception', { error: msg });
    return { success: false, error: msg };
  }

  // Step 2: Send the image message
  try {
    const response = await fetch('https://api.dingtalk.com/v1.0/robot/groupMessages/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': accessToken,
      },
      body: JSON.stringify({
        robotCode: streamConfig.appKey,
        openConversationId: conversationId,
        msgKey: 'sampleImageMsg',
        msgParam: JSON.stringify({ photoURL: mediaId }),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { success: false, error: `HTTP ${response.status}: ${detail.slice(0, 200)}` };
    }

    const json = (await response.json()) as {
      processQueryKey?: string;
      code?: string;
      message?: string;
    };
    if (json.code) {
      return { success: false, error: `DingTalk error ${json.code}: ${json.message}` };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    log.warn('sendDingTalkStreamImage send exception', { error: msg });
    return { success: false, error: msg };
  }
}

export {
  sendDingTalkCard,
  sendDingTalkStreamMarkdown,
  sendDingTalkStreamImage,
  getPendingCardRequest,
  removePendingCardRequest,
};
export type { PermissionCardData, AskUserCardData };
