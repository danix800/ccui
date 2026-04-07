/**
 * Built-in command handlers
 * Processes results from built-in slash commands
 */

import { createLogger } from '@/utils/logger';
import { isRecord } from '@shared/utils/record';

import type { UiMessage } from '@/types/ui-message';

const log = createLogger('builtInCommands');

/**
 * Chat message interface
 */
export type ChatMessage = Pick<UiMessage, 'role' | 'content'> & { timestamp: number };

/**
 * Command result interface
 */
export interface CommandResult {
  action: string;
  data?: unknown;
}

/**
 * Command handlers interface
 */
export interface CommandHandlers {
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setSessionMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onFileOpen?: (path: string) => void;
  onShowSettings?: () => void;
  getChatMessages?: () => ChatMessage[];
  addSystemMessage?: (text: string) => void;
  toggleFastMode?: (mode: string) => void;
  setEffortLevel?: (level: string) => void;
  setModel?: (model: string) => void;
  onShowRewindSelector?: () => void;
}

/**
 * Token usage data
 */
interface TokenUsageData {
  tokenUsage: {
    used: number;
    total: number;
    percentage: string;
  };
  cost: {
    input: string;
    output: string;
    total: string;
  };
  model: string;
}

/**
 * System status data
 */
interface SystemStatusData {
  version: string;
  uptime: string;
  model: string;
  provider: string;
  nodeVersion: string;
  platform: string;
}

/**
 * Memory file data
 */
interface MemoryFileData {
  error?: boolean;
  message: string;
  path?: string;
  exists?: boolean;
}

/**
 * Model info data
 */
interface ModelInfoData {
  current: {
    model: string;
  };
  available: {
    claude: string[];
    cursor: string[];
  };
  requestedModel?: string;
  message?: string;
}

/**
 * Rewind data
 */
interface RewindData {
  error?: boolean;
  message: string;
  mode?: 'select' | 'steps';
  steps?: number;
}

/**
 * Handle built-in command execution results
 * @param result - Command execution result
 * @param handlers - Handler callbacks
 */
export function handleBuiltInCommand(result: CommandResult, handlers: CommandHandlers): void {
  const { action, data } = result;
  const { setChatMessages, setSessionMessages, onFileOpen, onShowSettings } = handlers;

  const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');

  const parseModelInfoData = (value: unknown): ModelInfoData | null => {
    if (!isRecord(value)) return null;
    const current = value['current'];
    const available = value['available'];
    if (!isRecord(current) || typeof current['model'] !== 'string') return null;
    if (!isRecord(available)) return null;
    const claude = available['claude'];
    const cursor = available['cursor'];
    if (!isStringArray(claude) || !isStringArray(cursor)) return null;
    return { current: { model: current['model'] }, available: { claude, cursor } };
  };

  const parseTokenUsageData = (value: unknown): TokenUsageData | null => {
    if (!isRecord(value)) return null;
    const tokenUsage = value['tokenUsage'];
    const cost = value['cost'];
    const model = value['model'];
    if (!isRecord(tokenUsage)) return null;
    if (typeof tokenUsage['used'] !== 'number') return null;
    if (typeof tokenUsage['total'] !== 'number') return null;
    if (typeof tokenUsage['percentage'] !== 'string') return null;
    if (!isRecord(cost)) return null;
    if (typeof cost['input'] !== 'string') return null;
    if (typeof cost['output'] !== 'string') return null;
    if (typeof cost['total'] !== 'string') return null;
    if (typeof model !== 'string') return null;
    return {
      tokenUsage: {
        used: tokenUsage['used'],
        total: tokenUsage['total'],
        percentage: tokenUsage['percentage'],
      },
      cost: { input: cost['input'], output: cost['output'], total: cost['total'] },
      model,
    };
  };

  const parseSystemStatusData = (value: unknown): SystemStatusData | null => {
    if (!isRecord(value)) return null;
    const version = value['version'];
    const uptime = value['uptime'];
    const model = value['model'];
    const provider = value['provider'];
    const nodeVersion = value['nodeVersion'];
    const platform = value['platform'];
    if (
      typeof version !== 'string' ||
      typeof uptime !== 'string' ||
      typeof model !== 'string' ||
      typeof provider !== 'string' ||
      typeof nodeVersion !== 'string' ||
      typeof platform !== 'string'
    ) {
      return null;
    }
    return { version, uptime, model, provider, nodeVersion, platform };
  };

  const parseMemoryFileData = (value: unknown): MemoryFileData | null => {
    if (!isRecord(value)) return null;
    const message = value['message'];
    if (typeof message !== 'string') return null;
    const error = value['error'];
    const path = value['path'];
    const exists = value['exists'];
    return {
      message,
      ...(typeof error === 'boolean' ? { error } : {}),
      ...(typeof path === 'string' ? { path } : {}),
      ...(typeof exists === 'boolean' ? { exists } : {}),
    };
  };

  const parseRewindData = (value: unknown): RewindData | null => {
    if (!isRecord(value)) return null;
    const message = value['message'];
    if (typeof message !== 'string') return null;
    const error = value['error'];
    const steps = value['steps'];
    const mode = value['mode'];
    return {
      message,
      ...(typeof error === 'boolean' ? { error } : {}),
      ...(typeof steps === 'number' ? { steps } : {}),
      ...(mode === 'select' || mode === 'steps' ? { mode } : {}),
    };
  };

  switch (action) {
    case 'clear':
      // Clear conversation history
      setChatMessages([]);
      setSessionMessages([]);
      break;

    case 'help': {
      // Show help content
      if (!isRecord(data)) {
        log.warn('invalid help command payload', { data });
        break;
      }
      const content = data['content'];
      if (typeof content !== 'string') {
        log.warn('invalid help command payload', { data });
        break;
      }
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content,
          timestamp: Date.now(),
        },
      ]);
      break;
    }

    case 'model': {
      // Show model information and optionally switch model
      const modelData = parseModelInfoData(data);
      if (!modelData) {
        log.warn('invalid model command payload', { data });
        break;
      }
      // If a model switch was requested and resolved, apply it
      if (modelData.requestedModel && handlers.setModel) {
        handlers.setModel(modelData.requestedModel);
      }
      const displayMessage =
        modelData.message ||
        `**Current Model**: ${modelData.current.model}\n\n**Available Models**:\n\nClaude: ${modelData.available.claude.join(', ')}\n\nCursor: ${modelData.available.cursor.join(', ')}`;
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: displayMessage,
          timestamp: Date.now(),
        },
      ]);
      break;
    }

    case 'cost': {
      const costData = parseTokenUsageData(data);
      if (!costData) {
        log.warn('invalid cost command payload', { data });
        break;
      }
      const costMessage = `**Token Usage**: ${costData.tokenUsage.used.toLocaleString()} / ${costData.tokenUsage.total.toLocaleString()} (${costData.tokenUsage.percentage}%)\n\n**Estimated Cost**:\n- Input: $${costData.cost.input}\n- Output: $${costData.cost.output}\n- **Total**: $${costData.cost.total}\n\n**Model**: ${costData.model}`;
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: costMessage,
          timestamp: Date.now(),
        },
      ]);
      break;
    }

    case 'status': {
      const statusData = parseSystemStatusData(data);
      if (!statusData) {
        log.warn('invalid status command payload', { data });
        break;
      }
      const statusMessage = `**System Status**\n\n- Version: ${statusData.version}\n- Uptime: ${statusData.uptime}\n- Model: ${statusData.model}\n- Provider: ${statusData.provider}\n- Node.js: ${statusData.nodeVersion}\n- Platform: ${statusData.platform}`;
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: statusMessage,
          timestamp: Date.now(),
        },
      ]);
      break;
    }

    case 'memory': {
      // Show memory file info
      const memoryData = parseMemoryFileData(data);
      if (!memoryData) {
        log.warn('invalid memory command payload', { data });
        break;
      }
      if (memoryData.error) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `⚠️ ${memoryData.message}`,
            timestamp: Date.now(),
          },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `📝 ${memoryData.message}\n\nPath: \`${memoryData.path}\``,
            timestamp: Date.now(),
          },
        ]);
        // Optionally open file in editor
        if (memoryData.exists && onFileOpen && memoryData.path) {
          onFileOpen(memoryData.path);
        }
      }
      break;
    }

    case 'config':
      // Open settings
      if (onShowSettings) {
        onShowSettings();
      }
      break;

    case 'rewind': {
      // Rewind conversation
      const rewindData = parseRewindData(data);
      if (!rewindData) {
        log.warn('invalid rewind command payload', { data });
        break;
      }
      if (rewindData.error) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `⚠️ ${rewindData.message}`,
            timestamp: Date.now(),
          },
        ]);
      } else if (rewindData.mode === 'select') {
        // Open message selection UI
        if (handlers.onShowRewindSelector) {
          handlers.onShowRewindSelector();
        }
      } else {
        // Step-based rewind: remove last N message pairs
        const steps = rewindData.steps || 1;
        setChatMessages((prev) => prev.slice(0, -steps * 2));
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `⏪ ${rewindData.message}`,
            timestamp: Date.now(),
          },
        ]);
      }
      break;
    }

    case 'export': {
      // Export conversation as text
      const messages = handlers.getChatMessages?.() || [];
      const text = messages
        .map(
          (m) =>
            `[${m.role}]: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`
        )
        .join('\n\n---\n\n');

      // Copy to clipboard
      navigator.clipboard
        .writeText(text)
        .then(() => {
          handlers.addSystemMessage?.('Conversation exported to clipboard.');
        })
        .catch(() => {
          // Fallback: create download
          const blob = new Blob([text], { type: 'text/plain' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `conversation-${new Date().toISOString().slice(0, 10)}.txt`;
          a.click();
          URL.revokeObjectURL(url);
          handlers.addSystemMessage?.('Conversation exported as file.');
        });
      break;
    }

    case 'fast': {
      const mode = isRecord(data) && typeof data['mode'] === 'string' ? data['mode'] : 'toggle';
      handlers.toggleFastMode?.(mode);
      break;
    }

    case 'effort': {
      const level = isRecord(data) && typeof data['level'] === 'string' ? data['level'] : 'show';
      handlers.setEffortLevel?.(level);
      break;
    }

    default:
      log.warn('unknown built-in command action', { action });
  }
}
