/**
 * Built-in command handlers
 * Processes results from built-in slash commands
 */

/**
 * Handle built-in command execution results
 * @param {Object} result - Command execution result
 * @param {Object} handlers - Handler callbacks
 * @returns {void}
 */
export function handleBuiltInCommand(result, handlers) {
  const { action, data } = result;
  const {
    setChatMessages,
    setSessionMessages,
    onFileOpen,
    onShowSettings
  } = handlers;

  switch (action) {
    case 'clear':
      // Clear conversation history
      setChatMessages([]);
      setSessionMessages([]);
      break;

    case 'help':
      // Show help content
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: data.content,
        timestamp: Date.now()
      }]);
      break;

    case 'model':
      // Show model information
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: `**Current Model**: ${data.current.model}\n\n**Available Models**:\n\nClaude: ${data.available.claude.join(', ')}\n\nCursor: ${data.available.cursor.join(', ')}`,
        timestamp: Date.now()
      }]);
      break;

    case 'cost': {
      const costMessage = `**Token Usage**: ${data.tokenUsage.used.toLocaleString()} / ${data.tokenUsage.total.toLocaleString()} (${data.tokenUsage.percentage}%)\n\n**Estimated Cost**:\n- Input: $${data.cost.input}\n- Output: $${data.cost.output}\n- **Total**: $${data.cost.total}\n\n**Model**: ${data.model}`;
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: costMessage,
        timestamp: Date.now()
      }]);
      break;
    }

    case 'status': {
      const statusMessage = `**System Status**\n\n- Version: ${data.version}\n- Uptime: ${data.uptime}\n- Model: ${data.model}\n- Provider: ${data.provider}\n- Node.js: ${data.nodeVersion}\n- Platform: ${data.platform}`;
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: statusMessage,
        timestamp: Date.now()
      }]);
      break;
    }

    case 'memory':
      // Show memory file info
      if (data.error) {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: `⚠️ ${data.message}`,
          timestamp: Date.now()
        }]);
      } else {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: `📝 ${data.message}\n\nPath: \`${data.path}\``,
          timestamp: Date.now()
        }]);
        // Optionally open file in editor
        if (data.exists && onFileOpen) {
          onFileOpen(data.path);
        }
      }
      break;

    case 'config':
      // Open settings
      if (onShowSettings) {
        onShowSettings();
      }
      break;

    case 'rewind':
      // Rewind conversation
      if (data.error) {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: `⚠️ ${data.message}`,
          timestamp: Date.now()
        }]);
      } else {
        // Remove last N messages
        setChatMessages(prev => prev.slice(0, -data.steps * 2)); // Remove user + assistant pairs
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: `⏪ ${data.message}`,
          timestamp: Date.now()
        }]);
      }
      break;

    default:
      console.warn('Unknown built-in command action:', action);
  }
}