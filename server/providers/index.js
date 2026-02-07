/**
 * Provider Factory
 *
 * Factory for creating and managing AI provider instances.
 * Provides a unified interface to get providers by name.
 *
 * @module providers
 */

import ClaudeProvider from './claude/index.js';
import CursorProvider from './cursor/index.js';
import CodexProvider from './codex/index.js';

/**
 * Available provider classes keyed by name
 */
const providers = {
  claude: ClaudeProvider,
  cursor: CursorProvider,
  codex: CodexProvider
};

/**
 * Cache of provider instances (singleton pattern for each provider)
 */
const providerInstances = new Map();

/**
 * Gets a provider instance by name
 *
 * @param {string} name - Provider name ('claude', 'cursor', 'codex')
 * @param {Object} config - Provider configuration options
 * @param {boolean} [fresh=false] - If true, creates a new instance instead of using cached
 * @returns {BaseProvider} Provider instance
 * @throws {Error} If provider name is unknown
 *
 * @example
 * const claude = getProvider('claude');
 * const sessions = await claude.listSessions('/path/to/project');
 */
function getProvider(name, config = {}, fresh = false) {
  const normalizedName = name.toLowerCase();
  const Provider = providers[normalizedName];

  if (!Provider) {
    const available = Object.keys(providers).join(', ');
    throw new Error(`Unknown provider: '${name}'. Available providers: ${available}`);
  }

  // Return cached instance if available and not requesting fresh
  if (!fresh && providerInstances.has(normalizedName)) {
    return providerInstances.get(normalizedName);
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
 * @returns {string[]} Array of provider names
 *
 * @example
 * const names = listProviders(); // ['claude', 'cursor', 'codex']
 */
function listProviders() {
  return Object.keys(providers);
}

/**
 * Gets information about all available providers including their capabilities
 *
 * @returns {Object[]} Array of provider info objects
 *
 * @example
 * const info = getProvidersInfo();
 * // [
 * //   { name: 'claude', capabilities: { streaming: true, ... } },
 * //   { name: 'cursor', capabilities: { readOnly: true, ... } },
 * //   ...
 * // ]
 */
function getProvidersInfo() {
  return listProviders().map(name => {
    const provider = getProvider(name);
    return {
      name: provider.getName(),
      capabilities: provider.getCapabilities()
    };
  });
}

/**
 * Checks if a provider is available and properly configured
 *
 * @param {string} name - Provider name
 * @returns {Promise<boolean>} True if provider is available
 */
async function isProviderAvailable(name) {
  try {
    const provider = getProvider(name);
    return await provider.isAvailable();
  } catch (error) {
    return false;
  }
}

/**
 * Gets all available (properly configured) providers
 *
 * @returns {Promise<string[]>} Array of available provider names
 */
async function getAvailableProviders() {
  const available = [];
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
function clearProviderCache() {
  providerInstances.clear();
}

export {
  getProvider,
  listProviders,
  getProvidersInfo,
  isProviderAvailable,
  getAvailableProviders,
  clearProviderCache,
  providers
};

// Default export for convenience
export default {
  getProvider,
  listProviders,
  getProvidersInfo,
  isProviderAvailable,
  getAvailableProviders,
  clearProviderCache,
  providers
};
