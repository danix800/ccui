/**
 * Built-in command handlers
 * Processes results from built-in slash commands
 */

/**
 * Chat message interface
 */
export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

/**
 * Command result interface
 */
export interface CommandResult {
  action: string;
  data?: any;
}

/**
 * Command handlers interface
 */
export interface CommandHandlers {
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setSessionMessages: React.Dispatch<React.SetStateAction<any[]>>;
  onFileOpen?: (path: string) => void;
  onShowSettings?: () => void;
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
}

/**
 * Rewind data
 */
interface RewindData {
  error?: boolean;
  message: string;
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

  switch (action) {
    case 'clear':
      // Clear conversation history
      setChatMessages([]);
      setSessionMessages([]);
      break;

    case 'help':
      // Show help content
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.content,
          timestamp: Date.now(),
        },
      ]);
      break;

    case 'model': {
      // Show model information
      const modelData = data as ModelInfoData;
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `**Current Model**: ${modelData.current.model}\n\n**Available Models**:\n\nClaude: ${modelData.available.claude.join(', ')}\n\nCursor: ${modelData.available.cursor.join(', ')}`,
          timestamp: Date.now(),
        },
      ]);
      break;
    }

    case 'cost': {
      const costData = data as TokenUsageData;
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
      const statusData = data as SystemStatusData;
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
      const memoryData = data as MemoryFileData;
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
      const rewindData = data as RewindData;
      if (rewindData.error) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `⚠️ ${rewindData.message}`,
            timestamp: Date.now(),
          },
        ]);
      } else {
        // Remove last N messages
        const steps = rewindData.steps || 1;
        setChatMessages((prev) => prev.slice(0, -steps * 2)); // Remove user + assistant pairs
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

    default:
      console.warn('Unknown built-in command action:', action);
  }
}
