export const copyMCPConfig = () => {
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

export const getMCPConfigText = () => {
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