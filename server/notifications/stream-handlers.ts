/**
 * DingTalk Stream callback handlers.
 * Processes @bot messages and card action callbacks,
 * then calls resolveToolApproval() to unblock the Claude SDK.
 */

import { resolveToolApproval } from '@server/claude-sdk/permission-approval';
import { createLogger } from '@server/utils/logger';

import type { DWClient, DWClientDownStream } from 'dingtalk-stream';

const log = createLogger(import.meta.url);

interface RobotMessageData {
  text?: { content?: string };
  senderStaffId?: string;
  sessionWebhook?: string;
  conversationId?: string;
  msgtype?: string;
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
 * Handle card action callbacks (button clicks on interactive cards).
 * For MVP, card buttons trigger @bot text messages via dtmd:// deep links,
 * so this handler is a placeholder for future native card callback support.
 */
function handleCardCallback(message: DWClientDownStream): void {
  // In MVP, card buttons use dtmd://dingtalkclient/sendMessage which
  // routes through handleRobotMessage as a regular @bot text message.
  // This function is reserved for future native interactive card callbacks.
  log.debug('Stream event received', { data: JSON.stringify(message).slice(0, 200) });
}

export { handleRobotMessage, handleCardCallback };
