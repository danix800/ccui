// server/utils/knowledge-config.ts
import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface InjectionConfig {
  enabled: boolean;
  catalogSize: number;
  llmSelection: boolean;
  llmThreshold: number;
  minConfidence: number;
  autoExtract: boolean;
}

export interface ConfigItemDef {
  key: string;
  envVar: string | null;
  defaultValue: number;
  minBound: number;
  maxBound: number;
  step: number;
  isBoolean: boolean;
}

export const CONFIG_ITEMS: ConfigItemDef[] = [
  {
    key: 'injection.enabled',
    envVar: null,
    defaultValue: 1,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'injection.catalog_size',
    envVar: 'KNOWLEDGE_CATALOG_SIZE',
    defaultValue: 10,
    minBound: 1,
    maxBound: 50,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'injection.llm_selection',
    envVar: 'KNOWLEDGE_LLM_SELECTION',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'injection.llm_threshold',
    envVar: 'KNOWLEDGE_LLM_THRESHOLD',
    defaultValue: 3,
    minBound: 1,
    maxBound: 20,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'injection.min_confidence',
    envVar: null,
    defaultValue: 0.5,
    minBound: 0,
    maxBound: 1,
    step: 0.05,
    isBoolean: false,
  },
  {
    key: 'extraction.auto_extract',
    envVar: 'KNOWLEDGE_AUTO_EXTRACT',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
];

const CONFIG_MAP = new Map(CONFIG_ITEMS.map((item) => [item.key, item]));

// --- Cache ---
let cachedConfig: InjectionConfig | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 30_000;

export function invalidateConfigCache(): void {
  cachedConfig = null;
  cacheTimestamp = 0;
}

function readValue(def: ConfigItemDef): number {
  // 1. Config table
  try {
    const row = knowledgeDb.getConfig(def.key);
    if (row !== null) return row.value;
  } catch (err) {
    log.warn('Failed to read knowledge config from DB', { key: def.key, err });
  }

  // 2. Environment variable
  if (def.envVar && process.env[def.envVar] !== undefined) {
    const envVal = process.env[def.envVar]!;
    if (def.isBoolean) {
      return envVal === 'true' || envVal === '1' ? 1 : 0;
    }
    const parsed = parseFloat(envVal);
    if (!isNaN(parsed)) return parsed;
  }

  // 3. Hardcoded default
  return def.defaultValue;
}

export function getInjectionConfig(): InjectionConfig {
  const now = Date.now();
  if (cachedConfig && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedConfig;
  }

  const config: InjectionConfig = {
    enabled: readValue(CONFIG_MAP.get('injection.enabled')!) === 1,
    catalogSize: readValue(CONFIG_MAP.get('injection.catalog_size')!),
    llmSelection: readValue(CONFIG_MAP.get('injection.llm_selection')!) === 1,
    llmThreshold: readValue(CONFIG_MAP.get('injection.llm_threshold')!),
    minConfidence: readValue(CONFIG_MAP.get('injection.min_confidence')!),
    autoExtract: readValue(CONFIG_MAP.get('extraction.auto_extract')!) === 1,
  };

  cachedConfig = config;
  cacheTimestamp = now;

  log.debug('Knowledge injection config loaded', { config });
  return config;
}

/** Get all config items with their current values and metadata (for API) */
export function getAllConfigWithDefaults(): Array<{
  key: string;
  value: number;
  minBound: number;
  maxBound: number;
  step: number;
  isBoolean: boolean;
  updatedAt: string | null;
  updatedBy: string;
}> {
  const dbConfigs = new Map<
    string,
    { value: number; updatedAt: string; updatedBy: string | null }
  >();
  try {
    for (const row of knowledgeDb.getAllConfig()) {
      dbConfigs.set(row.key, {
        value: row.value,
        updatedAt: row.updatedAt,
        updatedBy: row.updatedBy,
      });
    }
  } catch (err) {
    log.warn('Failed to read all knowledge configs from DB', { err });
  }

  return CONFIG_ITEMS.map((def) => {
    const dbRow = dbConfigs.get(def.key);
    return {
      key: def.key,
      value: dbRow ? dbRow.value : readValue(def),
      minBound: def.minBound,
      maxBound: def.maxBound,
      step: def.step,
      isBoolean: def.isBoolean,
      updatedAt: dbRow?.updatedAt ?? null,
      updatedBy: dbRow?.updatedBy ?? 'default',
    };
  });
}

/** Validate and save a config value. Returns error string or null. */
export function setConfigValue(key: string, value: number): string | null {
  const def = CONFIG_MAP.get(key);
  if (!def) return `Unknown config key: ${key}`;
  if (value < def.minBound || value > def.maxBound) {
    return `Value ${value} out of bounds [${def.minBound}, ${def.maxBound}] for ${key}`;
  }
  knowledgeDb.setConfig(key, value, 'human');
  return null;
}

/** Delete all config rows so values fall back to env/defaults. */
export function resetAllConfig(): void {
  const keys = CONFIG_ITEMS.map((item) => item.key);
  knowledgeDb.deleteConfigKeys(keys);
  invalidateConfigCache();
  log.info('Knowledge config reset to defaults', { keys });
}
