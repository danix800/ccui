import type { UnknownRecord } from '@shared/models/core/common';

type CommandMetadata = { type?: string; provider?: string; execution?: string } & UnknownRecord;

interface ProviderCommand {
  name: string;
  description: string;
  namespace: string;
  metadata: CommandMetadata;
}

/**
 * Provider-specific command definitions.
 * These commands are only shown when the matching provider is active.
 * 'passthrough' execution means the command text is sent as a message to the CLI session.
 */
const providerCommands: Record<string, ProviderCommand[]> = {
  claude: [
    {
      name: '/compact',
      description: 'Compress conversation context to free tokens',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/diff',
      description: 'View uncommitted changes in the working directory',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/doctor',
      description: 'Diagnose and verify Claude Code installation and settings',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/init',
      description: 'Initialize project with a CLAUDE.md guide',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/add-dir',
      description: 'Add a new working directory to the current session',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/pr-comments',
      description: 'Fetch and display comments from a GitHub pull request',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
  ],

  opencode: [
    {
      name: '/undo',
      description: 'Revert changes made by OpenCode',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/redo',
      description: 'Restore changes after using undo',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/connect',
      description: 'Configure and connect to LLM providers',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/share',
      description: 'Create a shareable link to your current conversation',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
  ],

  cursor: [],
  codex: [],
};

/**
 * Get commands for a specific provider
 */
export function getProviderCommands(provider: string): ProviderCommand[] {
  return providerCommands[provider] || [];
}

/**
 * Get all registered provider names
 */
export function getRegisteredProviders(): string[] {
  return Object.keys(providerCommands);
}
