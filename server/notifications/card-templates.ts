/**
 * DingTalk interactive card templates for permission approval and AskUserQuestion.
 * Constructs ActionCard message payloads for the webhook API.
 */

import { truncate } from '@server/notifications/formatters';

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

/**
 * Build an ActionCard for permission approval.
 * Shows tool info with Allow/Deny buttons.
 */
function buildPermissionCard(data: PermissionCardData) {
  const inputDisplay = data.toolInput ? `\n\n**内容**: \`${truncate(data.toolInput, 200)}\`` : '';

  const markdown = [
    `### ⚠️ 工具审批`,
    `**会话**: ${truncate(data.sessionTitle, 60)}`,
    `**项目**: ${data.projectName}`,
    `**工具**: ${data.toolName}${inputDisplay}`,
    ``,
    `> 请在钉钉中审批，或在 CCUI 网页中操作`,
  ].join('\n');

  return {
    msgtype: 'actionCard' as const,
    actionCard: {
      title: `⚠️ 工具审批 - ${data.toolName}`,
      text: markdown,
      btnOrientation: '1', // horizontal buttons
      btns: [
        {
          title: '✅ 允许',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=allow:${data.requestId}`,
        },
        {
          title: '❌ 拒绝',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=deny:${data.requestId}`,
        },
      ],
    },
  };
}

/**
 * Build an ActionCard for AskUserQuestion.
 * Shows question with option buttons.
 */
function buildAskUserCard(data: AskUserCardData) {
  const question = data.questions[0]; // MVP: handle first question
  if (!question) return null;

  const lines = [
    `### ❓ AI 需要你的输入`,
    `**会话**: ${truncate(data.sessionTitle, 60)}`,
    `**项目**: ${data.projectName}`,
    ``,
    `**${question.question}**`,
  ];

  if (question.options?.length) {
    lines.push('');
    question.options.forEach((opt, i) => {
      lines.push(`${i + 1}. **${opt.label}**${opt.description ? ` — ${opt.description}` : ''}`);
    });
  }

  lines.push('', '> 请在钉钉中回复选项，或在 CCUI 网页中操作');

  const btns = question.options?.length
    ? question.options.map((opt, i) => ({
        title: opt.label,
        actionURL: `dtmd://dingtalkclient/sendMessage?content=answer:${data.requestId}:${i}`,
      }))
    : [
        {
          title: '📝 回到 CCUI 回答',
          actionURL: `dtmd://dingtalkclient/sendMessage?content=ccui:${data.requestId}`,
        },
      ];

  return {
    msgtype: 'actionCard' as const,
    actionCard: {
      title: `❓ ${truncate(question.question, 40)}`,
      text: lines.join('\n'),
      btnOrientation: '0', // vertical for multiple options
      btns,
    },
  };
}

/**
 * Build a status update card (after approval/denial).
 */
function buildStatusCard(
  originalTitle: string,
  status: 'allowed' | 'denied' | 'answered' | 'expired',
  detail?: string
) {
  const statusMap = {
    allowed: '✅ 已允许',
    denied: '❌ 已拒绝',
    answered: '✅ 已回答',
    expired: '⏰ 已过期',
  };

  const text = detail ? `### ${statusMap[status]}\n\n${detail}` : `### ${statusMap[status]}`;

  return {
    msgtype: 'markdown' as const,
    markdown: {
      title: `${statusMap[status]} - ${originalTitle}`,
      text,
    },
  };
}

export { buildPermissionCard, buildAskUserCard, buildStatusCard };
export type { PermissionCardData, AskUserCardData };
