/**
 * Provider Factory
 *
 * Factory for creating and managing AI provider instances.
 * Provides a unified interface to get providers by name.
 *
 * @module providers
 */

import ClaudeProvider from '@server/providers/claude/index';
import CodexProvider from '@server/providers/codex/index';
import CursorProvider from '@server/providers/cursor/index';
import DshProvider from '@server/providers/dsh/index';
import OpencodeProvider from '@server/providers/opencode/index';

import type { BaseProvider, ProviderCapabilities } from '@server/providers/base-provider';
import type { UnknownRecord } from '@shared/models/core/common';

/**
 * Provider constructor interface
 */
interface ProviderConstructor {
  new (config?: UnknownRecord): BaseProvider;
}

/**
 * Available provider classes keyed by name
 */
const providers: Record<string, ProviderConstructor> = {
  claude: ClaudeProvider,
  cursor: CursorProvider,
  codex: CodexProvider,
  opencode: OpencodeProvider,
  dsh: DshProvider,
};

/**
 * Cache of provider instances (singleton pattern for each provider)
 */
const providerInstances = new Map<string, BaseProvider>();

/**
 * Provider information interface
 */
interface ProviderInfo {
  name: string;
  capabilities: ProviderCapabilities;
}

/**
 * Gets a provider instance by name
 *
 * @param name - Provider name ('claude', 'cursor', 'codex')
 * @param config - Provider configuration options
 * @param fresh - If true, creates a new instance instead of using cached
 * @returns Provider instance
 * @throws If provider name is unknown
 *
 * @example
 * const claude = getProvider('claude');
 * const sessions = await claude.listSessions('/path/to/project');
 */
function getProvider(
  name: string,
  config: UnknownRecord = {},
  fresh: boolean = false
): BaseProvider {
  const normalizedName = name.toLowerCase();
  const Provider = providers[normalizedName];

  if (!Provider) {
    const available = Object.keys(providers).join(', ');
    throw new Error(`Unknown provider: '${name}'. Available providers: ${available}`);
  }

  // Return cached instance if available and not requesting fresh
  if (!fresh && providerInstances.has(normalizedName)) {
    return providerInstances.get(normalizedName)!;
  }

  // Create new instance
  const instance = new Provider(config);

  // Cache the instance (unless fresh was requested)
  if (!fresh) {
    providerInstances.set(normalizedName, instance);
  }

  return instance;
}

/**
 * Lists all available provider names
 *
 * @returns Array of provider names
 *
 * @example
 * const names = listProviders(); // ['claude', 'cursor', 'codex']
 */
function listProviders(): string[] {
  return Object.keys(providers);
}

/**
 * Gets information about all available providers including their capabilities
 *
 * @returns Array of provider info objects
 *
 * @example
 * const info = getProvidersInfo();
 * // [
 * //   { name: 'claude', capabilities: { streaming: true, ... } },
 * //   { name: 'cursor', capabilities: { readOnly: true, ... } },
 * //   ...
 * // ]
 */
function getProvidersInfo(): ProviderInfo[] {
  return listProviders().map((name) => {
    const provider = getProvider(name);
    return {
      name: provider.getName(),
      capabilities: provider.getCapabilities(),
    };
  });
}

/**
 * Checks if a provider is available and properly configured
 *
 * @param name - Provider name
 * @returns True if provider is available
 */
async function isProviderAvailable(name: string): Promise<boolean> {
  try {
    const provider = getProvider(name);
    return await provider.isAvailable();
  } catch (_error) {
    return false;
  }
}

/**
 * Gets all available (properly configured) providers
 *
 * @returns Array of available provider names
 */
async function getAvailableProviders(): Promise<string[]> {
  const available: string[] = [];
  for (const name of listProviders()) {
    if (await isProviderAvailable(name)) {
      available.push(name);
    }
  }
  return available;
}

/**
 * Clears the provider instance cache
 * Useful for testing or when configuration changes
 */
function clearProviderCache(): void {
  providerInstances.clear();
}

export {
  getProvider,
  listProviders,
  getProvidersInfo,
  isProviderAvailable,
  getAvailableProviders,
  clearProviderCache,
  providers,
};

export type { ProviderInfo, ProviderConstructor };

// Default export for convenience
export default {
  getProvider,
  listProviders,
  getProvidersInfo,
  isProviderAvailable,
  getAvailableProviders,
  clearProviderCache,
  providers,
};
