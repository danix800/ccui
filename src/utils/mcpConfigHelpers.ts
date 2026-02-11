/**
 * MCP configuration helper utilities
 */

/**
 * Copy MCP configuration to clipboard
 */
export const copyMCPConfig = (): void => {
  const mcpConfig = `{
  "mcpServers": {
    "": {
      "command": "npx",
      "args": ["-y", "--package=task-master-ai", "task-master-ai"],
      "env": {
        "ANTHROPIC_API_KEY": "your_anthropic_key_here",
        "PERPLEXITY_API_KEY": "your_perplexity_key_here"
      }
    }
  }
}`;
  navigator.clipboard.writeText(mcpConfig);
};

/**
 * Get MCP configuration text
 * @returns MCP configuration JSON string
 */
export const getMCPConfigText = (): string => {
  return `{
  "mcpServers": {
    "task-master-ai": {
      "command": "npx",
      "args": ["-y", "--package=task-master-ai", "task-master-ai"],
      "env": {
        "ANTHROPIC_API_KEY": "your_anthropic_key_here",
        "PERPLEXITY_API_KEY": "your_perplexity_key_here"
      }
    }
  }
}`;
};
