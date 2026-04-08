// src/features/presentation/contentFilter.ts
import type { FilterLevel, FilteredMessage } from '@/features/presentation/types';
import type { AppChatMessage } from '@/types/ui-message';

/** Tools whose calls are always hidden in 'smart' mode */
const HIDDEN_TOOLS = new Set(['TodoWrite', 'TodoRead']);

/** Generate a one-line summary for a tool call */
function getToolSummary(msg: AppChatMessage): string {
  const name = msg.toolName || 'Tool';
  const input = msg.toolInput || '';

  // Try to parse input for well-known tools
  try {
    const parsed = typeof input === 'string' ? JSON.parse(input) : input;

    switch (name) {
      case 'Bash': {
        const cmd = parsed.command || '';
        const short = cmd.length > 60 ? cmd.slice(0, 57) + '...' : cmd;
        return `$ ${short}`;
      }
      case 'Read':
        return `📄 ${parsed.file_path || 'file'}`;
      case 'Edit':
        return `✏️ ${parsed.file_path || 'file'}`;
      case 'Write':
        return `📝 ${parsed.file_path || 'file'}`;
      case 'Grep':
        return `🔍 "${parsed.pattern || ''}"`;
      case 'Glob':
        return `📂 ${parsed.pattern || ''}`;
      case 'Agent':
        return `🤖 ${parsed.description || 'subagent'}`;
      default:
        return name;
    }
  } catch {
    return name;
  }
}

/** Filter and annotate messages for presentation */
export function filterMessages(messages: AppChatMessage[], level: FilterLevel): FilteredMessage[] {
  if (level === 'all') {
    return messages.map((m) => ({ message: m, collapsed: false, summary: '' }));
  }

  if (level === 'conversation') {
    return messages
      .filter((m) => m.type === 'user' || (m.type === 'assistant' && !m.isToolUse && !m.isThinking))
      .map((m) => ({ message: m, collapsed: false, summary: '' }));
  }

  // 'smart' level
  return messages
    .filter((m) => {
      // Hide thinking blocks
      if (m.isThinking) return false;
      // Hide certain tools entirely
      if (m.isToolUse && m.toolName && HIDDEN_TOOLS.has(m.toolName)) return false;
      return true;
    })
    .map((m) => {
      if (m.isToolUse) {
        return { message: m, collapsed: true, summary: getToolSummary(m) };
      }
      return { message: m, collapsed: false, summary: '' };
    });
}
