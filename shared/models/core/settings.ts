import { z } from 'zod';

// ============================================================================
// ENUMS
// ============================================================================

export const ThemeSchema = z.enum(['light', 'dark', 'system']);
export type Theme = z.infer<typeof ThemeSchema>;

export const PermissionModeSchema = z.enum(['strict', 'normal', 'bypass_all']);
export type PermissionMode = z.infer<typeof PermissionModeSchema>;

export const ProviderTypeSchema = z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']);
export type ProviderType = z.infer<typeof ProviderTypeSchema>;

export const CredentialTypeSchema = z.enum([
  'github_token',
  'gitlab_token',
  'api_key',
  'oauth_token',
]);
export type CredentialType = z.infer<typeof CredentialTypeSchema>;

export const TransportTypeSchema = z.enum(['stdio', 'sse', 'websocket']);
export type TransportType = z.infer<typeof TransportTypeSchema>;

// ============================================================================
// USER PREFERENCES (UI/UX Settings)
// ============================================================================

export const UserPreferencesSchema = z.object({
  // Display preferences
  theme: ThemeSchema.default('system'),
  autoExpandTools: z.boolean().default(false),
  showRawParameters: z.boolean().default(false),
  showThinking: z.boolean().default(true),

  // Interaction preferences
  autoScrollToBottom: z.boolean().default(true),
  sendByCtrlEnter: z.boolean().default(false),
  enableNotifications: z.boolean().default(true),

  // Layout preferences
  sidebarVisible: z.boolean().default(true),
  sidebarWidth: z.number().min(200).max(600).default(320),
  isSplitEnabled: z.boolean().default(false),

  // Project preferences
  projectSortOrder: z.enum(['name', 'date', 'usage']).default('name'),

  // Last updated timestamp
  lastUpdated: z.string().optional(),
});

export type UserPreferences = z.infer<typeof UserPreferencesSchema>;

// ============================================================================
// PROVIDER SETTINGS
// ============================================================================

export const ClaudeSettingsSchema = z.object({
  allowedTools: z.array(z.string()).default([]),
  disallowedTools: z.array(z.string()).default([]),
  skipPermissions: z.boolean().default(false),
  lastUpdated: z.string().optional(),
});

export type ClaudeSettings = z.infer<typeof ClaudeSettingsSchema>;

export const CursorSettingsSchema = z.object({
  allowedCommands: z.array(z.string()).default([]),
  disallowedCommands: z.array(z.string()).default([]),
  skipPermissions: z.boolean().default(false),
  lastUpdated: z.string().optional(),
});

export type CursorSettings = z.infer<typeof CursorSettingsSchema>;

export const CodexSettingsSchema = z.object({
  permissionMode: PermissionModeSchema.default('normal'),
  lastUpdated: z.string().optional(),
});

export type CodexSettings = z.infer<typeof CodexSettingsSchema>;

export const ProviderSettingsSchema = z.object({
  claude: ClaudeSettingsSchema.optional(),
  cursor: CursorSettingsSchema.optional(),
  codex: CodexSettingsSchema.optional(),
});

export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>;

// ============================================================================
// API KEYS
// ============================================================================

export const APIKeySchema = z.object({
  id: z.union([z.string(), z.number()]),
  user_id: z.number(),
  key_name: z.string(),
  api_key: z.string(),
  created_at: z.string(),
  last_used: z.string().nullable().optional(),
  is_active: z.boolean().default(true),
});

export type APIKey = z.infer<typeof APIKeySchema>;

// View model for API keys (sanitized for frontend)
export const APIKeyViewModelSchema = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  maskedKey: z.string(), // Only shows first 10 chars + "..."
  isActive: z.boolean(),
  createdAt: z.string(),
  lastUsed: z.string().nullable().optional(),
});

export type APIKeyViewModel = z.infer<typeof APIKeyViewModelSchema>;

// ============================================================================
// USER CREDENTIALS
// ============================================================================

export const UserCredentialSchema = z.object({
  id: z.union([z.string(), z.number()]),
  user_id: z.number(),
  credential_name: z.string(),
  credential_type: CredentialTypeSchema,
  credential_value: z.string(),
  description: z.string().nullable().optional(),
  created_at: z.string(),
  is_active: z.boolean().default(true),
});

export type UserCredential = z.infer<typeof UserCredentialSchema>;

// View model for credentials (sanitized for frontend)
export const UserCredentialViewModelSchema = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  key_name: z.string().optional(), // For API keys that use "key_name" instead of "credential_name"
  credential_name: z.string().optional(), // For backward compatibility
  type: CredentialTypeSchema,
  description: z.string().optional(),
  isActive: z.boolean(),
  createdAt: z.string(),
  lastUsed: z.string().optional(),
  // Credential value is never exposed in view model for security
});

export type UserCredentialViewModel = z.infer<typeof UserCredentialViewModelSchema>;

// ============================================================================
// MCP SERVER SETTINGS
// ============================================================================

export const MCPServerSettingsSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  name: z.string(),
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  transport: TransportTypeSchema.default('stdio'),
  url: z.string().url().optional(), // For SSE/WebSocket transports
  enabled: z.boolean().default(true),
  scope: z.enum(['global', 'project']).default('global'),
  type: z.string().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export type MCPServerSettings = z.infer<typeof MCPServerSettingsSchema>;

// ============================================================================
// APP CONFIGURATION
// ============================================================================

export const AppConfigurationSchema = z.object({
  // Application-level settings
  debugMode: z.boolean().default(false),
  logLevel: z.enum(['error', 'warn', 'info', 'debug']).default('info'),

  // Feature flags
  enableExperimentalFeatures: z.boolean().default(false),
  enableTelemetry: z.boolean().default(true),

  // Performance settings
  maxConcurrentSessions: z.number().positive().default(10),
  sessionTimeoutMinutes: z.number().positive().default(60),

  // Storage settings
  retainMessagesForDays: z.number().positive().default(30),
  maxStorageMB: z.number().positive().default(1000),

  // Version info
  version: z.string().optional(),
  buildDate: z.string().optional(),
  lastUpdated: z.string().optional(),
});

export type AppConfiguration = z.infer<typeof AppConfigurationSchema>;

// ============================================================================
// UNIFIED SETTINGS
// ============================================================================

export const SettingsSchema = z.object({
  userPreferences: UserPreferencesSchema.optional(),
  providerSettings: ProviderSettingsSchema.optional(),
  appConfiguration: AppConfigurationSchema.optional(),
});

export type Settings = z.infer<typeof SettingsSchema>;

// ============================================================================
// DATABASE ROW TYPES
// ============================================================================

// API Key database row (snake_case)
export const APIKeyDatabaseRowSchema = z.object({
  id: z.number(),
  user_id: z.number(),
  key_name: z.string(),
  api_key: z.string(),
  created_at: z.string(),
  last_used: z.string().nullable().optional(),
  is_active: z.number(), // SQLite uses integers for booleans
});

export type APIKeyDatabaseRow = z.infer<typeof APIKeyDatabaseRowSchema>;

// User Credential database row (snake_case)
export const UserCredentialDatabaseRowSchema = z.object({
  id: z.number(),
  user_id: z.number(),
  credential_name: z.string(),
  credential_type: z.string(),
  credential_value: z.string(),
  description: z.string().nullable().optional(),
  created_at: z.string(),
  is_active: z.number(), // SQLite uses integers for booleans
});

export type UserCredentialDatabaseRow = z.infer<typeof UserCredentialDatabaseRowSchema>;

// ============================================================================
// VIEW MODEL SCHEMAS (for UI)
// ============================================================================

export const SettingsViewModelSchema = z.object({
  // UI preferences for immediate consumption
  ui: z.object({
    theme: ThemeSchema,
    autoExpandTools: z.boolean(),
    showRawParameters: z.boolean(),
    showThinking: z.boolean(),
    autoScrollToBottom: z.boolean(),
    sendByCtrlEnter: z.boolean(),
    enableNotifications: z.boolean(),
    sidebarVisible: z.boolean(),
    sidebarWidth: z.number(),
    isSplitEnabled: z.boolean(),
  }),

  // Provider configurations
  providers: z.object({
    claude: ClaudeSettingsSchema,
    cursor: CursorSettingsSchema,
    codex: CodexSettingsSchema,
  }),

  // Feature flags and app config for UI
  features: z.object({
    enableExperimentalFeatures: z.boolean(),
    debugMode: z.boolean(),
  }),
});

export type SettingsViewModel = z.infer<typeof SettingsViewModelSchema>;

// ============================================================================
// TRANSFORMATION FUNCTIONS
// ============================================================================

/**
 * Convert API key database row to domain model
 */
export function toAPIKeyFromDB(row: APIKeyDatabaseRow): APIKey {
  return {
    id: row.id,
    user_id: row.user_id,
    key_name: row.key_name,
    api_key: row.api_key,
    created_at: row.created_at,
    last_used: row.last_used,
    is_active: Boolean(row.is_active),
  };
}

/**
 * Convert API key domain model to database row
 */
export function toAPIKeyDatabaseRow(apiKey: APIKey): Omit<APIKeyDatabaseRow, 'created_at'> {
  return {
    id: Number(apiKey.id),
    user_id: apiKey.user_id,
    key_name: apiKey.key_name,
    api_key: apiKey.api_key,
    last_used: apiKey.last_used || null,
    is_active: apiKey.is_active ? 1 : 0,
  };
}

/**
 * Convert API key to view model (sanitized)
 */
export function toAPIKeyViewModel(apiKey: APIKey): APIKeyViewModel {
  return {
    id: apiKey.id,
    name: apiKey.key_name,
    maskedKey: apiKey.api_key.substring(0, 10) + '...',
    isActive: apiKey.is_active,
    createdAt: apiKey.created_at,
    lastUsed: apiKey.last_used || null,
  };
}

/**
 * Convert user credential database row to domain model
 */
export function toUserCredentialFromDB(row: UserCredentialDatabaseRow): UserCredential {
  return {
    id: row.id,
    user_id: row.user_id,
    credential_name: row.credential_name,
    credential_type: row.credential_type as CredentialType,
    credential_value: row.credential_value,
    description: row.description,
    created_at: row.created_at,
    is_active: Boolean(row.is_active),
  };
}

/**
 * Convert user credential domain model to database row
 */
export function toUserCredentialDatabaseRow(
  credential: UserCredential
): Omit<UserCredentialDatabaseRow, 'created_at'> {
  return {
    id: Number(credential.id),
    user_id: credential.user_id,
    credential_name: credential.credential_name,
    credential_type: credential.credential_type,
    credential_value: credential.credential_value,
    description: credential.description || null,
    is_active: credential.is_active ? 1 : 0,
  };
}

/**
 * Convert user credential to view model (sanitized)
 */
export function toUserCredentialViewModel(credential: UserCredential): UserCredentialViewModel {
  return {
    id: credential.id,
    name: credential.credential_name,
    type: credential.credential_type,
    description: credential.description || undefined,
    isActive: credential.is_active,
    createdAt: credential.created_at,
  };
}

/**
 * Convert settings to view model for UI consumption
 */
export function toSettingsViewModel(settings: Settings): SettingsViewModel {
  const userPrefs = settings.userPreferences || UserPreferencesSchema.parse({});
  const providers = settings.providerSettings || {};
  const appConfig = settings.appConfiguration || AppConfigurationSchema.parse({});

  return {
    ui: {
      theme: userPrefs.theme,
      autoExpandTools: userPrefs.autoExpandTools,
      showRawParameters: userPrefs.showRawParameters,
      showThinking: userPrefs.showThinking,
      autoScrollToBottom: userPrefs.autoScrollToBottom,
      sendByCtrlEnter: userPrefs.sendByCtrlEnter,
      enableNotifications: userPrefs.enableNotifications,
      sidebarVisible: userPrefs.sidebarVisible,
      sidebarWidth: userPrefs.sidebarWidth,
      isSplitEnabled: userPrefs.isSplitEnabled,
    },
    providers: {
      claude: providers.claude || ClaudeSettingsSchema.parse({}),
      cursor: providers.cursor || CursorSettingsSchema.parse({}),
      codex: providers.codex || CodexSettingsSchema.parse({}),
    },
    features: {
      enableExperimentalFeatures: appConfig.enableExperimentalFeatures,
      debugMode: appConfig.debugMode,
    },
  };
}

/**
 * Load settings from localStorage with validation and defaults
 */
export function loadSettingsFromStorage(): Settings {
  try {
    // Load user preferences
    const userPrefsRaw = localStorage.getItem('userPreferences');
    const userPreferences = userPrefsRaw
      ? UserPreferencesSchema.parse(JSON.parse(userPrefsRaw))
      : UserPreferencesSchema.parse({});

    // Load provider settings
    const claudeRaw = localStorage.getItem('claude-settings');
    const cursorRaw = localStorage.getItem('cursor-tools-settings');
    const codexRaw = localStorage.getItem('codex-settings');

    const claude = claudeRaw
      ? ClaudeSettingsSchema.parse(JSON.parse(claudeRaw))
      : ClaudeSettingsSchema.parse({});
    const cursor = cursorRaw
      ? CursorSettingsSchema.parse(JSON.parse(cursorRaw))
      : CursorSettingsSchema.parse({});
    const codex = codexRaw
      ? CodexSettingsSchema.parse(JSON.parse(codexRaw))
      : CodexSettingsSchema.parse({});

    // Load app configuration
    const appConfigRaw = localStorage.getItem('appConfiguration');
    const appConfiguration = appConfigRaw
      ? AppConfigurationSchema.parse(JSON.parse(appConfigRaw))
      : AppConfigurationSchema.parse({});

    return {
      userPreferences,
      providerSettings: { claude, cursor, codex },
      appConfiguration,
    };
  } catch (error) {
    console.warn('Error loading settings from storage, using defaults:', error);
    return {
      userPreferences: UserPreferencesSchema.parse({}),
      providerSettings: {
        claude: ClaudeSettingsSchema.parse({}),
        cursor: CursorSettingsSchema.parse({}),
        codex: CodexSettingsSchema.parse({}),
      },
      appConfiguration: AppConfigurationSchema.parse({}),
    };
  }
}

/**
 * Save settings to localStorage with validation
 */
export function saveSettingsToStorage(settings: Settings): boolean {
  try {
    // Get defaults for any missing sections
    const userPreferences = settings.userPreferences || UserPreferencesSchema.parse({});
    const providerSettings = settings.providerSettings || {};
    const claude = providerSettings.claude || ClaudeSettingsSchema.parse({});
    const cursor = providerSettings.cursor || CursorSettingsSchema.parse({});
    const codex = providerSettings.codex || CodexSettingsSchema.parse({});
    const appConfiguration = settings.appConfiguration || AppConfigurationSchema.parse({});

    // Add timestamps
    const now = new Date().toISOString();
    userPreferences.lastUpdated = now;
    claude.lastUpdated = now;
    cursor.lastUpdated = now;
    codex.lastUpdated = now;
    appConfiguration.lastUpdated = now;

    // Save to localStorage
    localStorage.setItem('userPreferences', JSON.stringify(userPreferences));
    localStorage.setItem('claude-settings', JSON.stringify(claude));
    localStorage.setItem('cursor-tools-settings', JSON.stringify(cursor));
    localStorage.setItem('codex-settings', JSON.stringify(codex));
    localStorage.setItem('appConfiguration', JSON.stringify(appConfiguration));

    return true;
  } catch (error) {
    console.error('Error saving settings to storage:', error);
    return false;
  }
}

/**
 * Merge partial settings with existing settings
 */
export function mergeSettings(existing: Settings, updates: Partial<Settings>): Settings {
  const existingUserPrefs = existing.userPreferences || UserPreferencesSchema.parse({});
  const existingProviders = existing.providerSettings || {};
  const existingAppConfig = existing.appConfiguration || AppConfigurationSchema.parse({});

  return {
    userPreferences: { ...existingUserPrefs, ...updates.userPreferences },
    providerSettings: {
      claude: {
        ...(existingProviders.claude || ClaudeSettingsSchema.parse({})),
        ...updates.providerSettings?.claude,
      },
      cursor: {
        ...(existingProviders.cursor || CursorSettingsSchema.parse({})),
        ...updates.providerSettings?.cursor,
      },
      codex: {
        ...(existingProviders.codex || CodexSettingsSchema.parse({})),
        ...updates.providerSettings?.codex,
      },
    },
    appConfiguration: { ...existingAppConfig, ...updates.appConfiguration },
  };
}

// ============================================================================
// VALIDATION HELPERS
// ============================================================================

/**
 * Validate API key format
 */
export function isValidAPIKey(key: string): boolean {
  return /^ck_[0-9a-f]{64}$/.test(key);
}

/**
 * Validate credential type
 */
export function isValidCredentialType(type: string): type is CredentialType {
  return CredentialTypeSchema.safeParse(type).success;
}

/**
 * Validate provider type
 */
export function isValidProviderType(type: string): type is ProviderType {
  return ProviderTypeSchema.safeParse(type).success;
}
