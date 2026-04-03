/**
 * Channel-specific notification formatters.
 * DingTalk: Markdown (Chinese). ntfy: plain text (English).
 */

// ─── Types ───────────────────────────────────────────────────────

type NotificationEventType = 'permission_request' | 'session_completed' | 'session_error';

interface NotificationEvent {
  type: NotificationEventType;
  sessionTitle: string;
  projectName: string;
  timestamp: Date;
  // permission_request
  toolName?: string;
  toolInput?: string;
  // session_completed / session_error
  summary?: string;
  error?: string;
  costUsd?: number;
  durationMs?: number;
}

// ─── Helpers ─────────────────────────────────────────────────────

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '...';
}

/**
 * Format a duration in milliseconds to a human-readable Chinese string.
 * < 60s  → "X 秒"
 * < 1h   → "X 分 Y 秒"
 * ≥ 1h   → "X 小时 Y 分"
 */
function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分`;
  }
  const hours = Math.floor(minutes / 60);
  const remainMinutes = minutes % 60;
  return remainMinutes > 0 ? `${hours} 小时 ${remainMinutes} 分` : `${hours} 小时`;
}

/**
 * Format a duration in milliseconds to a human-readable English string.
 * < 60s  → "Xs"
 * < 1h   → "Xm Ys"
 * ≥ 1h   → "Xh Ym"
 */
function formatDurationEn(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainMinutes = minutes % 60;
  return remainMinutes > 0 ? `${hours}h ${remainMinutes}m` : `${hours}h`;
}

/**
 * Extract a human-readable summary from a tool's input object.
 * - Bash → input.command
 * - Write / Edit / Read → input.file_path
 * - Others → JSON.stringify(input) truncated
 */
function extractToolInputSummary(toolName: string, input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const obj = input as Record<string, unknown>;

  switch (toolName) {
    case 'Bash':
      return typeof obj.command === 'string' ? obj.command : '';
    case 'Write':
    case 'Edit':
    case 'Read':
      return typeof obj.file_path === 'string' ? obj.file_path : '';
    default: {
      try {
        return JSON.stringify(input);
      } catch {
        return '';
      }
    }
  }
}

// ─── DingTalk Markdown (Chinese) ─────────────────────────────────

interface DingTalkFormatted {
  title: string;
  text: string;
}

function formatDingTalk(event: NotificationEvent): DingTalkFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatDingTalkPermission(event);
    case 'session_completed':
      return formatDingTalkCompleted(event);
    case 'session_error':
      return formatDingTalkError(event);
  }
}

function formatDingTalkPermission(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ⚠️ 需要审批',
    `> **会话**: ${event.sessionTitle}`,
    `> **项目**: ${event.projectName}`,
    `> **工具**: ${event.toolName || 'unknown'}`,
  ];

  if (event.toolInput) {
    lines.push(`> **内容**: \`${truncate(event.toolInput, 80)}\``);
  }

  return {
    title: `${event.sessionTitle} — 需要审批`,
    text: lines.join('\n'),
  };
}

function formatDingTalkCompleted(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ✅ 会话完成',
    `> **会话**: ${event.sessionTitle}`,
    `> **项目**: ${event.projectName}`,
  ];

  if (event.durationMs != null && event.durationMs > 0) {
    lines.push(`> **耗时**: ${formatDuration(event.durationMs)}`);
  }
  if (event.costUsd != null && event.costUsd > 0) {
    lines.push(`> **费用**: $${event.costUsd.toFixed(2)}`);
  }
  if (event.summary) {
    lines.push(`> **摘要**: ${truncate(event.summary, 200)}`);
  }

  return {
    title: event.sessionTitle,
    text: lines.join('\n'),
  };
}

function formatDingTalkError(event: NotificationEvent): DingTalkFormatted {
  const lines = [
    '### ❌ 会话出错',
    `> **会话**: ${event.sessionTitle}`,
    `> **项目**: ${event.projectName}`,
  ];

  if (event.durationMs != null && event.durationMs > 0) {
    lines.push(`> **耗时**: ${formatDuration(event.durationMs)}`);
  }
  if (event.costUsd != null && event.costUsd > 0) {
    lines.push(`> **费用**: $${event.costUsd.toFixed(2)}`);
  }
  if (event.error) {
    lines.push(`> **错误**: ${truncate(event.error, 200)}`);
  }

  return {
    title: `${event.sessionTitle} — 出错`,
    text: lines.join('\n'),
  };
}

// ─── ntfy plain text (English) ───────────────────────────────────

interface NtfyFormatted {
  title: string;
  message: string;
  priority: 1 | 2 | 3 | 4 | 5;
  tags: string[];
}

function formatNtfy(event: NotificationEvent): NtfyFormatted {
  switch (event.type) {
    case 'permission_request':
      return formatNtfyPermission(event);
    case 'session_completed':
      return formatNtfyCompleted(event);
    case 'session_error':
      return formatNtfyError(event);
  }
}

function formatNtfyPermission(event: NotificationEvent): NtfyFormatted {
  let message = `Approve: ${event.toolName || 'unknown'}`;
  if (event.toolInput) {
    message += ` — ${truncate(event.toolInput, 80)}`;
  }
  return {
    title: `${event.sessionTitle} — needs approval`,
    message,
    priority: 4,
    tags: ['warning'],
  };
}

function formatNtfyCompleted(event: NotificationEvent): NtfyFormatted {
  const parts: string[] = [];
  if (event.durationMs != null && event.durationMs > 0) {
    parts.push(`Done in ${formatDurationEn(event.durationMs)}`);
  } else {
    parts.push('Done');
  }
  if (event.costUsd != null && event.costUsd > 0) {
    parts.push(`$${event.costUsd.toFixed(2)}`);
  }
  if (event.summary) {
    parts.push(truncate(event.summary, 120));
  }
  return {
    title: event.sessionTitle,
    message: parts.join(' · '),
    priority: 3,
    tags: ['white_check_mark'],
  };
}

function formatNtfyError(event: NotificationEvent): NtfyFormatted {
  const parts: string[] = [];
  if (event.durationMs != null && event.durationMs > 0) {
    parts.push(`Error after ${formatDurationEn(event.durationMs)}`);
  } else {
    parts.push('Error');
  }
  if (event.costUsd != null && event.costUsd > 0) {
    parts.push(`$${event.costUsd.toFixed(2)}`);
  }
  if (event.error) {
    parts.push(truncate(event.error, 120));
  }
  return {
    title: `${event.sessionTitle} — error`,
    message: parts.join(' · '),
    priority: 4,
    tags: ['x'],
  };
}

export {
  formatDingTalk,
  formatNtfy,
  formatDuration,
  formatDurationEn,
  truncate,
  extractToolInputSummary,
};

export type { NotificationEvent, NotificationEventType, DingTalkFormatted, NtfyFormatted };
