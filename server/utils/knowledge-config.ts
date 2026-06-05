// server/utils/knowledge-config.ts
import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface InjectionConfig {
  enabled: boolean;
  catalogSize: number;
  llmSelection: boolean;
  llmModel: string;
  llmTimeout: number;
  minConfidence: number;
  autoExtract: boolean;
}

/**
 * S5 Conductor — 8 knobs read once per drain. DB row > env var > in-code
 * default; numeric values are clamped at read time.
 */
export interface ConductorConfig {
  enabled: boolean;
  debounce_seconds: number;
  dedup_window_seconds: number;
  model_high: string;
  model_normal: string;
  max_context_events: number;
  max_context_chat_messages: number;
  shutdown_grace_seconds: number;
}

/**
 * S5b Conductor Hub — 12 knobs read on every batch-router fire. DB row >
 * env var > in-code default; numeric values are clamped at read time. The
 * three model_* keys route by batch severity (hot/warm/cool → opus/sonnet/haiku).
 */
export interface HubAgentConfig {
  enabled: boolean;
  merge_window_seconds: number;
  min_gap_seconds: number;
  history_lookback_n: number;
  max_tasks_in_prompt: number;
  hot_bucket_max: number;
  warm_bucket_max: number;
  mark_seen_ttl_minutes: number;
  shutdown_grace_seconds: number;
  model_hot: string;
  model_warm: string;
  model_cool: string;
}

/**
 * Task extractor (S2) — opt-in LLM-driven extraction of ad-hoc tasks from
 * sessions that lack TodoWrite frames. Three knobs gate behavior.
 *
 * Read-time clamping: even if a stale DB value or env var pushes past the cap,
 * the runtime clamps to the hard bounds. This protects against accidental cost
 * explosions if someone edits the config table directly.
 */
export interface TaskExtractorConfig {
  enabled: boolean; // default false
  lookback_days: number; // default 14, hard cap 30
  max_sessions_per_tick: number; // default 20, hard cap 100
}

/**
 * S4 Stuck Signals — six thresholds, read every detector tick.
 * Read-time clamping protects against out-of-range DB or env values.
 */
export interface StuckSignalsConfig {
  idle_minutes: number;
  retry_loop_k: number;
  retry_loop_window_minutes: number;
  timeout_minutes: number;
  error_storm_count: number;
  error_storm_window_minutes: number;
}

export interface ConfigItemDef {
  key: string;
  envVar: string | null;
  defaultValue: number;
  minBound: number;
  maxBound: number;
  step: number;
  isBoolean: boolean;
  type?: 'number' | 'enum';
  enumOptions?: Array<{ value: string; label: string }>;
  defaultStringValue?: string;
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
    key: 'injection.llm_model',
    envVar: 'KNOWLEDGE_LLM_MODEL',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
    ],
    defaultStringValue: 'claude-haiku-4-5-20251001',
  },
  {
    key: 'injection.llm_timeout',
    envVar: 'KNOWLEDGE_LLM_TIMEOUT',
    defaultValue: 10,
    minBound: 3,
    maxBound: 30,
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
  // ---------------------------------------------------------------------------
  // S2 — Task Extractor (opt-in)
  // ---------------------------------------------------------------------------
  {
    key: 'extractor.enabled',
    envVar: 'TASK_EXTRACTOR_ENABLED',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'extractor.lookback_days',
    envVar: 'TASK_EXTRACTOR_LOOKBACK_DAYS',
    defaultValue: 14,
    minBound: 0,
    maxBound: 30,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'extractor.max_sessions_per_tick',
    envVar: 'TASK_EXTRACTOR_MAX_SESSIONS_PER_TICK',
    defaultValue: 20,
    minBound: 1,
    maxBound: 100,
    step: 1,
    isBoolean: false,
  },
  // ---------------------------------------------------------------------------
  // S4 — Stuck Signals (always on; thresholds tunable)
  // ---------------------------------------------------------------------------
  {
    key: 'stuck_signals.idle_minutes',
    envVar: 'STUCK_SIGNALS_IDLE_MINUTES',
    defaultValue: 30,
    minBound: 1,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.retry_loop_k',
    envVar: 'STUCK_SIGNALS_RETRY_LOOP_K',
    defaultValue: 3,
    minBound: 2,
    maxBound: 20,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.retry_loop_window_minutes',
    envVar: 'STUCK_SIGNALS_RETRY_LOOP_WINDOW_MINUTES',
    defaultValue: 30,
    minBound: 5,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.timeout_minutes',
    envVar: 'STUCK_SIGNALS_TIMEOUT_MINUTES',
    defaultValue: 20,
    minBound: 1,
    maxBound: 240,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.error_storm_count',
    envVar: 'STUCK_SIGNALS_ERROR_STORM_COUNT',
    defaultValue: 5,
    minBound: 2,
    maxBound: 50,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'stuck_signals.error_storm_window_minutes',
    envVar: 'STUCK_SIGNALS_ERROR_STORM_WINDOW_MINUTES',
    defaultValue: 10,
    minBound: 1,
    maxBound: 120,
    step: 1,
    isBoolean: false,
  },
  // ---------------------------------------------------------------------------
  // S5 — Conductor (passive triage; opt-in)
  // ---------------------------------------------------------------------------
  {
    key: 'conductor.enabled',
    envVar: 'CONDUCTOR_ENABLED',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'conductor.debounce_seconds',
    envVar: 'CONDUCTOR_DEBOUNCE_SECONDS',
    defaultValue: 10,
    minBound: 1,
    maxBound: 120,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor.dedup_window_seconds',
    envVar: 'CONDUCTOR_DEDUP_WINDOW_SECONDS',
    defaultValue: 300,
    minBound: 30,
    maxBound: 3600,
    step: 30,
    isBoolean: false,
  },
  {
    key: 'conductor.model_high',
    envVar: 'CONDUCTOR_MODEL_HIGH',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-opus-4-7',
  },
  {
    key: 'conductor.model_normal',
    envVar: 'CONDUCTOR_MODEL_NORMAL',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-sonnet-4-6',
  },
  {
    key: 'conductor.max_context_events',
    envVar: 'CONDUCTOR_MAX_CONTEXT_EVENTS',
    defaultValue: 30,
    minBound: 5,
    maxBound: 200,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor.max_context_chat_messages',
    envVar: 'CONDUCTOR_MAX_CONTEXT_CHAT_MESSAGES',
    defaultValue: 20,
    minBound: 5,
    maxBound: 100,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor.shutdown_grace_seconds',
    envVar: 'CONDUCTOR_SHUTDOWN_GRACE_SECONDS',
    defaultValue: 5,
    minBound: 1,
    maxBound: 60,
    step: 1,
    isBoolean: false,
  },
  // ---------------------------------------------------------------------------
  // S5b — Conductor Hub Agent (active prioritization; opt-in)
  // ---------------------------------------------------------------------------
  {
    key: 'conductor_hub.enabled',
    envVar: 'CONDUCTOR_HUB_ENABLED',
    defaultValue: 0,
    minBound: 0,
    maxBound: 1,
    step: 1,
    isBoolean: true,
  },
  {
    key: 'conductor_hub.merge_window_seconds',
    envVar: 'CONDUCTOR_HUB_MERGE_WINDOW_SECONDS',
    defaultValue: 4,
    minBound: 1,
    maxBound: 30,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.min_gap_seconds',
    envVar: 'CONDUCTOR_HUB_MIN_GAP_SECONDS',
    defaultValue: 5,
    minBound: 1,
    maxBound: 60,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.history_lookback_n',
    envVar: 'CONDUCTOR_HUB_HISTORY_LOOKBACK_N',
    defaultValue: 5,
    minBound: 0,
    maxBound: 50,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.max_tasks_in_prompt',
    envVar: 'CONDUCTOR_HUB_MAX_TASKS_IN_PROMPT',
    defaultValue: 60,
    minBound: 10,
    maxBound: 500,
    step: 10,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.hot_bucket_max',
    envVar: 'CONDUCTOR_HUB_HOT_BUCKET_MAX',
    defaultValue: 5,
    minBound: 1,
    maxBound: 20,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.warm_bucket_max',
    envVar: 'CONDUCTOR_HUB_WARM_BUCKET_MAX',
    defaultValue: 15,
    minBound: 1,
    maxBound: 100,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.mark_seen_ttl_minutes',
    envVar: 'CONDUCTOR_HUB_MARK_SEEN_TTL_MINUTES',
    defaultValue: 240,
    minBound: 5,
    maxBound: 10080,
    step: 5,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.shutdown_grace_seconds',
    envVar: 'CONDUCTOR_HUB_SHUTDOWN_GRACE_SECONDS',
    defaultValue: 5,
    minBound: 1,
    maxBound: 60,
    step: 1,
    isBoolean: false,
  },
  {
    key: 'conductor_hub.model_hot',
    envVar: 'CONDUCTOR_HUB_MODEL_HOT',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-opus-4-7',
  },
  {
    key: 'conductor_hub.model_warm',
    envVar: 'CONDUCTOR_HUB_MODEL_WARM',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
    ],
    defaultStringValue: 'claude-sonnet-4-6',
  },
  {
    key: 'conductor_hub.model_cool',
    envVar: 'CONDUCTOR_HUB_MODEL_COOL',
    defaultValue: 0,
    minBound: 0,
    maxBound: 0,
    step: 0,
    isBoolean: false,
    type: 'enum',
    enumOptions: [
      { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
      { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { value: 'claude-opus-4-7', label: 'Claude Opus 4.6' },
    ],
    defaultStringValue: 'claude-haiku-4-5-20251001',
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
  if (def.type === 'enum') return def.defaultValue; // enum uses readStringValue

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

function readStringValue(def: ConfigItemDef): string {
  // 1. Config table (SQLite dynamic typing — value column stores strings too)
  try {
    const row = knowledgeDb.getConfig(def.key);
    if (row !== null && row.value !== undefined) return String(row.value);
  } catch (err) {
    log.warn('Failed to read knowledge config from DB', { key: def.key, err });
  }

  // 2. Environment variable
  if (def.envVar && process.env[def.envVar] !== undefined) {
    return process.env[def.envVar]!;
  }

  // 3. Hardcoded default
  return def.defaultStringValue ?? '';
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
    llmModel: readStringValue(CONFIG_MAP.get('injection.llm_model')!),
    llmTimeout: readValue(CONFIG_MAP.get('injection.llm_timeout')!),
    minConfidence: readValue(CONFIG_MAP.get('injection.min_confidence')!),
    autoExtract: readValue(CONFIG_MAP.get('extraction.auto_extract')!) === 1,
  };

  cachedConfig = config;
  cacheTimestamp = now;

  log.debug('Knowledge injection config loaded', { config });
  return config;
}

/**
 * Read TaskExtractorConfig with hard-cap clamping at read time.
 *
 * Not cached separately — this is called infrequently (once per archaeology
 * tick, not per request). Reading 3 keys directly keeps the code simple and
 * always reflects the latest DB value without needing a second cache TTL.
 */
export function getTaskExtractorConfig(): TaskExtractorConfig {
  const enabledDef = CONFIG_MAP.get('extractor.enabled')!;
  const lookbackDef = CONFIG_MAP.get('extractor.lookback_days')!;
  const maxPerTickDef = CONFIG_MAP.get('extractor.max_sessions_per_tick')!;

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const config: TaskExtractorConfig = {
    enabled: readValue(enabledDef) === 1,
    lookback_days: clamp(readValue(lookbackDef), lookbackDef),
    max_sessions_per_tick: clamp(readValue(maxPerTickDef), maxPerTickDef),
  };

  log.debug('Task extractor config loaded', { config });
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
  type?: 'number' | 'enum';
  enumOptions?: Array<{ value: string; label: string }>;
  stringValue?: string;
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
    const base = {
      key: def.key,
      value: dbRow ? dbRow.value : readValue(def),
      minBound: def.minBound,
      maxBound: def.maxBound,
      step: def.step,
      isBoolean: def.isBoolean,
      updatedAt: dbRow?.updatedAt ?? null,
      updatedBy: dbRow?.updatedBy ?? 'default',
    };

    if (def.type === 'enum') {
      return {
        ...base,
        type: 'enum' as const,
        enumOptions: def.enumOptions,
        stringValue: dbRow ? String(dbRow.value) : readStringValue(def),
      };
    }

    return base;
  });
}

/** Validate and save a config value. Returns error string or null. */
export function setConfigValue(key: string, value: number | string): string | null {
  const def = CONFIG_MAP.get(key);
  if (!def) return `Unknown config key: ${key}`;

  if (def.type === 'enum') {
    if (typeof value !== 'string') return `Value for ${key} must be a string`;
    const valid = def.enumOptions?.some((opt) => opt.value === value);
    if (!valid) return `Invalid value "${value}" for ${key}`;
    // Store string directly via SQLite dynamic typing
    knowledgeDb.setConfig(key, value as unknown as number, 'human');
    return null;
  }

  if (typeof value !== 'number' || isNaN(value)) return `Value for ${key} must be a number`;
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

/**
 * S4 Stuck Signals — read 6 thresholds with hard-cap clamping. Not cached;
 * called once per 1-min detector tick. DB row > env var > in-code default.
 */
export function getStuckSignalsConfig(): StuckSignalsConfig {
  const defs = {
    idle_minutes: CONFIG_MAP.get('stuck_signals.idle_minutes')!,
    retry_loop_k: CONFIG_MAP.get('stuck_signals.retry_loop_k')!,
    retry_loop_window_minutes: CONFIG_MAP.get('stuck_signals.retry_loop_window_minutes')!,
    timeout_minutes: CONFIG_MAP.get('stuck_signals.timeout_minutes')!,
    error_storm_count: CONFIG_MAP.get('stuck_signals.error_storm_count')!,
    error_storm_window_minutes: CONFIG_MAP.get('stuck_signals.error_storm_window_minutes')!,
  };

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const cfg: StuckSignalsConfig = {
    idle_minutes: clamp(readValue(defs.idle_minutes), defs.idle_minutes),
    retry_loop_k: clamp(readValue(defs.retry_loop_k), defs.retry_loop_k),
    retry_loop_window_minutes: clamp(
      readValue(defs.retry_loop_window_minutes),
      defs.retry_loop_window_minutes
    ),
    timeout_minutes: clamp(readValue(defs.timeout_minutes), defs.timeout_minutes),
    error_storm_count: clamp(readValue(defs.error_storm_count), defs.error_storm_count),
    error_storm_window_minutes: clamp(
      readValue(defs.error_storm_window_minutes),
      defs.error_storm_window_minutes
    ),
  };

  log.debug('Stuck signals config loaded', { cfg });
  return cfg;
}

/**
 * S5 Conductor — read 8 knobs with hard-cap clamping. Not cached; called once
 * per drain (every `debounce_seconds`, typically every 10 s when signals exist).
 * DB row > env var > in-code default.
 */
export function getConductorConfig(): ConductorConfig {
  const defs = {
    enabled: CONFIG_MAP.get('conductor.enabled')!,
    debounce: CONFIG_MAP.get('conductor.debounce_seconds')!,
    dedup: CONFIG_MAP.get('conductor.dedup_window_seconds')!,
    modelHigh: CONFIG_MAP.get('conductor.model_high')!,
    modelNormal: CONFIG_MAP.get('conductor.model_normal')!,
    maxEvents: CONFIG_MAP.get('conductor.max_context_events')!,
    maxChat: CONFIG_MAP.get('conductor.max_context_chat_messages')!,
    grace: CONFIG_MAP.get('conductor.shutdown_grace_seconds')!,
  };

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const cfg: ConductorConfig = {
    enabled: readValue(defs.enabled) === 1,
    debounce_seconds: clamp(readValue(defs.debounce), defs.debounce),
    dedup_window_seconds: clamp(readValue(defs.dedup), defs.dedup),
    model_high: readStringValue(defs.modelHigh),
    model_normal: readStringValue(defs.modelNormal),
    max_context_events: clamp(readValue(defs.maxEvents), defs.maxEvents),
    max_context_chat_messages: clamp(readValue(defs.maxChat), defs.maxChat),
    shutdown_grace_seconds: clamp(readValue(defs.grace), defs.grace),
  };

  log.debug('Conductor config loaded', { cfg });
  return cfg;
}

/**
 * S5b Conductor Hub — read 12 knobs with clamping. Called on every batch
 * fire (typically every 4-5 s when events are arriving). DB row > env var
 * > in-code default.
 */
export function getHubAgentConfig(): HubAgentConfig {
  const defs = {
    enabled: CONFIG_MAP.get('conductor_hub.enabled')!,
    mergeWindow: CONFIG_MAP.get('conductor_hub.merge_window_seconds')!,
    minGap: CONFIG_MAP.get('conductor_hub.min_gap_seconds')!,
    historyN: CONFIG_MAP.get('conductor_hub.history_lookback_n')!,
    maxTasks: CONFIG_MAP.get('conductor_hub.max_tasks_in_prompt')!,
    hotMax: CONFIG_MAP.get('conductor_hub.hot_bucket_max')!,
    warmMax: CONFIG_MAP.get('conductor_hub.warm_bucket_max')!,
    markSeenTtl: CONFIG_MAP.get('conductor_hub.mark_seen_ttl_minutes')!,
    grace: CONFIG_MAP.get('conductor_hub.shutdown_grace_seconds')!,
    modelHot: CONFIG_MAP.get('conductor_hub.model_hot')!,
    modelWarm: CONFIG_MAP.get('conductor_hub.model_warm')!,
    modelCool: CONFIG_MAP.get('conductor_hub.model_cool')!,
  };

  const clamp = (value: number, def: ConfigItemDef): number => {
    if (value < def.minBound) return def.minBound;
    if (value > def.maxBound) return def.maxBound;
    return value;
  };

  const cfg: HubAgentConfig = {
    enabled: readValue(defs.enabled) === 1,
    merge_window_seconds: clamp(readValue(defs.mergeWindow), defs.mergeWindow),
    min_gap_seconds: clamp(readValue(defs.minGap), defs.minGap),
    history_lookback_n: clamp(readValue(defs.historyN), defs.historyN),
    max_tasks_in_prompt: clamp(readValue(defs.maxTasks), defs.maxTasks),
    hot_bucket_max: clamp(readValue(defs.hotMax), defs.hotMax),
    warm_bucket_max: clamp(readValue(defs.warmMax), defs.warmMax),
    mark_seen_ttl_minutes: clamp(readValue(defs.markSeenTtl), defs.markSeenTtl),
    shutdown_grace_seconds: clamp(readValue(defs.grace), defs.grace),
    model_hot: readStringValue(defs.modelHot),
    model_warm: readStringValue(defs.modelWarm),
    model_cool: readStringValue(defs.modelCool),
  };

  log.debug('Hub agent config loaded', { cfg });
  return cfg;
}
