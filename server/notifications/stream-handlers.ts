/**
 * DingTalk Stream callback handlers.
 * Processes @bot messages and interactive card button callbacks,
 * then calls resolveToolApproval() to unblock the Claude SDK.
 */

import { resolveToolApproval } from '@server/claude-sdk/permission-approval';
import {
  getPendingCardRequest,
  removePendingCardRequest,
} from '@server/notifications/stream-card-sender';
import { setGroupConversationId } from '@server/notifications/stream-client';
import { createLogger } from '@server/utils/logger';

import type { DWClient, DWClientDownStream } from 'dingtalk-stream';

const log = createLogger(import.meta.url);

interface RobotMessageData {
  text?: { content?: string };
  senderStaffId?: string;
  sessionWebhook?: string;
  conversationId?: string;
  conversationType?: string;
  msgtype?: string;
}

/**
 * Parsed card callback content from DingTalk.
 */
interface CardCallbackContent {
  outTrackId?: string;
  type?: string;
  userId?: string;
  corpId?: string;
  content?: string; // JSON string with cardPrivateData
}

interface CardPrivateData {
  cardPrivateData?: {
    actionIds?: string[];
    params?: Record<string, string>;
  };
}

/**
 * Handle @bot text messages from DingTalk group.
 * Parses commands like:
 *   allow:<requestId>
 *   deny:<requestId>
 *   answer:<requestId>:<optionIndex>
 */
async function handleRobotMessage(message: DWClientDownStream, client: DWClient): Promise<void> {
  let data: RobotMessageData;
  try {
    data = JSON.parse(message.data) as RobotMessageData;
  } catch {
    log.warn('Stream: failed to parse robot message data');
    return;
  }

  // Capture the group conversationId for proactive messaging via OpenAPI
  if (data.conversationId && data.conversationType === '2') {
    setGroupConversationId(data.conversationId);
  }

  const content = data.text?.content?.trim();
  if (!content) return;

  log.info('Stream robot message received', { content });

  // Parse command format: action:requestId[:params]
  const parts = content.split(':');
  const action = parts[0]?.toLowerCase();
  const requestId = parts[1];

  if (!requestId) {
    // Not a command — could be a general @bot message
    await replyToRobot(
      data,
      client,
      '可用命令:\n- allow:<requestId> — 允许工具执行\n- deny:<requestId> — 拒绝工具执行'
    );
    return;
  }

  switch (action) {
    case 'allow':
      resolveToolApproval(requestId, { allow: true });
      await replyToRobot(data, client, `✅ 已允许 (${requestId.slice(0, 8)}...)`);
      break;

    case 'deny':
      resolveToolApproval(requestId, { allow: false, message: 'Denied via DingTalk' });
      await replyToRobot(data, client, `❌ 已拒绝 (${requestId.slice(0, 8)}...)`);
      break;

    case 'answer': {
      const optionIndex = parseInt(parts[2] || '0', 10);
      resolveToolApproval(requestId, {
        allow: true,
        updatedInput: { selectedOptionIndex: optionIndex, source: 'dingtalk' },
      });
      await replyToRobot(
        data,
        client,
        `✅ 已回答选项 ${optionIndex + 1} (${requestId.slice(0, 8)}...)`
      );
      break;
    }

    default:
      await replyToRobot(data, client, `未知命令: ${action}`);
  }
}

/**
 * Reply to a robot message using the session webhook.
 */
async function replyToRobot(
  data: RobotMessageData,
  _client: DWClient,
  text: string
): Promise<void> {
  if (!data.sessionWebhook) return;

  try {
    await fetch(data.sessionWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'text',
        text: { content: text },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    log.warn('Stream: failed to reply to robot message', { err });
  }
}

/**
 * Handle interactive card button callbacks.
 * Called when a user clicks a button on a card sent via createAndDeliver API.
 *
 * The callback data format from DingTalk:
 * {
 *   "outTrackId": "ccui_<requestId>_<timestamp>",
 *   "type": "actionCallback",
 *   "userId": "xxx",
 *   "content": "{\"cardPrivateData\":{\"actionIds\":[\"btn_0\"],\"params\":{}}}"
 * }
 *
 * Returns a card update response to update the card after the action.
 */
async function handleCardCallback(message: DWClientDownStream): Promise<Record<string, unknown>> {
  let data: CardCallbackContent;
  try {
    data = JSON.parse(message.data) as CardCallbackContent;
  } catch {
    log.warn('Stream: failed to parse card callback data');
    return {};
  }

  log.info('Stream card callback', {
    outTrackId: data.outTrackId,
    type: data.type,
    userId: data.userId,
  });

  if (data.type !== 'actionCallback') {
    log.debug('Stream card event type ignored', { type: data.type });
    return {};
  }

  // Parse the content to get actionIds
  let privateData: CardPrivateData;
  try {
    privateData = JSON.parse(data.content || '{}') as CardPrivateData;
  } catch {
    log.warn('Stream: failed to parse card callback content');
    return {};
  }

  const actionIds = privateData.cardPrivateData?.actionIds || [];
  const actionId = actionIds[0]; // First action button clicked

  if (!actionId) {
    log.warn('Stream card callback: no actionId');
    return {};
  }

  // Extract cardType and requestId from outTrackId: "ccui_<cardType>_<requestId>_<timestamp>"
  const outTrackId = data.outTrackId || '';
  let cardType: string | undefined;
  let requestId: string | undefined;

  const newMatch = outTrackId.match(/^ccui_(permission|askUser)_(.+)_\d+$/);
  if (newMatch) {
    cardType = newMatch[1];
    requestId = newMatch[2];
  } else {
    // Legacy format: "ccui_<requestId>_<timestamp>"
    const legacyMatch = outTrackId.match(/^ccui_(.+)_\d+$/);
    requestId = legacyMatch?.[1];
  }

  if (!requestId) {
    log.warn('Stream card callback: cannot extract requestId', { outTrackId });
    return {};
  }

  log.info('Stream card action', {
    cardType: cardType || 'unknown',
    requestId: requestId.slice(0, 12),
    actionId,
  });

  // Process the action based on cardType and actionId
  let statusText: string;
  const btnIndex = parseInt(actionId.replace('btn_', ''), 10);

  if (cardType === 'permission') {
    // Permission card: btn_0 = allow, btn_1 = deny
    if (btnIndex === 0) {
      resolveToolApproval(requestId, { allow: true });
      statusText = '\u2705 \u5df2\u5141\u8bb8';
    } else {
      resolveToolApproval(requestId, { allow: false, message: 'Denied via DingTalk card' });
      statusText = '\u274c \u5df2\u62d2\u7edd';
    }
    removePendingCardRequest(requestId);
  } else if (cardType === 'askUser') {
    // AskUser card: btn_0..btn_2 = options, btn_3 = "Other" (go to CCUI)
    const cachedRequest = getPendingCardRequest(requestId);

    if (btnIndex === 3) {
      // "Other" button — tell the user to answer in CCUI web UI
      // Don't resolve the approval; leave the question pending in the UI
      removePendingCardRequest(requestId);
      statusText = '\ud83d\udcdd \u8bf7\u5728 CCUI \u7f51\u9875\u4e2d\u8f93\u5165\u56de\u7b54';
    } else {
      // Build proper updatedInput with answers map matching the frontend format
      let updatedInput: Record<string, unknown> = {
        selectedOptionIndex: btnIndex,
        source: 'dingtalk',
      };

      if (cachedRequest && cachedRequest.type === 'askUser') {
        const question = cachedRequest.questions[0];
        if (question) {
          const selectedOption = question.options?.[btnIndex];
          const answerText = selectedOption?.label || `Option ${btnIndex + 1}`;
          updatedInput = {
            questions: cachedRequest.questions,
            answers: { [question.question]: answerText },
          };
        }
      }

      resolveToolApproval(requestId, { allow: true, updatedInput });
      removePendingCardRequest(requestId);
      statusText = `\u2705 \u5df2\u9009\u62e9\u9009\u9879 ${btnIndex + 1}`;
    }
  } else {
    // Unknown cardType (legacy) — guess based on button count
    log.warn('Stream card callback: unknown cardType, guessing', { btnIndex });
    resolveToolApproval(requestId, { allow: btnIndex === 0 });
    statusText = btnIndex === 0 ? '\u2705 \u5df2\u5141\u8bb8' : '\u274c \u5df2\u62d2\u7edd';
  }

  log.info('Stream card action processed', { statusText, requestId: requestId.slice(0, 12) });

  // Return card update to show the action result
  return {
    cardUpdateAction: {
      cardData: {
        cardParamMap: {
          title: statusText,
          content: `${statusText}\n\n\u64cd\u4f5c\u4eba: ${data.userId || 'unknown'}`,
          btn_0_visible: 'false',
          btn_1_visible: 'false',
          btn_2_visible: 'false',
          btn_3_visible: 'false',
        },
      },
    },
  };
}

export { handleRobotMessage, handleCardCallback };
