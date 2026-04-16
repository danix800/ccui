# Knowledge Injection Config UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Knowledge" tab to the Settings modal with frontend-configurable injection parameters backed by the existing `knowledge_config` table.

**Architecture:** New `knowledge-config.ts` utility provides a cached `getInjectionConfig()` that reads config table → env var → hardcoded default. Two new REST endpoints (GET/PUT) expose config to the frontend. A new `KnowledgeTab` component in the Settings modal renders toggle switches and sliders for 7 config items in a two-tier layout.

**Tech Stack:** React 18, TailwindCSS, Express, better-sqlite3, lucide-react, react-i18next

**Spec:** `docs/superpowers/specs/2026-04-16-knowledge-injection-config-ui-design.md`

---

## File Structure

### New files

| File                                                | Responsibility                                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `server/utils/knowledge-config.ts`                  | Config defaults, env-var mapping, cached `getInjectionConfig()` + `invalidateConfigCache()` |
| `src/features/settings/components/KnowledgeTab.tsx` | Settings tab UI (toggles, sliders, save button)                                             |
| `src/features/settings/hooks/useKnowledgeConfig.ts` | `useKnowledgeConfig()` hook: GET/PUT API calls, local state, save status                    |

### Modified files

| File                                                 | Change                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `server/routes/settings.ts`                          | Add `GET /api/settings/knowledge` and `PUT /api/settings/knowledge` endpoints         |
| `server/utils/knowledge-injection.ts`                | Replace `process.env.*` reads with `getInjectionConfig()`; early return when disabled |
| `server/utils/knowledge-formatter.ts`                | Accept `maxChars` parameter instead of hardcoded `MAX_KNOWLEDGE_CHARS`                |
| `server/claude-sdk/core.ts`                          | Replace `process.env.KNOWLEDGE_LLM_SELECTION` with `config.llmSelection`              |
| `server/jobs/knowledge-extraction.ts`                | Replace `process.env.KNOWLEDGE_AUTO_EXTRACT` with `config.autoExtract`                |
| `src/features/settings/components/TabNavigation.tsx` | Add `knowledge` tab entry with `Brain` icon                                           |
| `src/features/settings/components/Settings.tsx`      | Render `<KnowledgeTab>` when `activeTab === 'knowledge'`                              |

---

## Acceptance Criteria

### Functional

- [ ] AC1: Settings modal shows "Knowledge" tab with Brain icon
- [ ] AC2: `injection.enabled` OFF → new sessions inject no knowledge (server log: no injection event)
- [ ] AC3: `injection.enabled` OFF → all other controls disabled + reduced opacity
- [ ] AC4: `injection.catalog_size` change → new session respects the limit
- [ ] AC5: `injection.llm_selection` ON → injection log shows "LLM selection applied"
- [ ] AC6: Advanced section collapsed by default, expandable
- [ ] AC7: Sliders respect min/max bounds
- [ ] AC8: Save button shows saving → saved feedback
- [ ] AC9: Save failure shows error, preserves local values

### API

- [ ] AC10: `GET /api/settings/knowledge` returns all 7 keys with defaults for unconfigured keys
- [ ] AC11: `PUT /api/settings/knowledge` with out-of-bounds value returns 400
- [ ] AC12: PUT then GET reflects updated values

### Backend

- [ ] AC13: `getInjectionConfig()` three-level fallback: config table → env var → default
- [ ] AC14: No remaining `process.env.KNOWLEDGE_*` reads in injection pipeline
- [ ] AC15: `npm run check` passes

---

## Task 1: Backend — `knowledge-config.ts`

**Files:**

- Create: `server/utils/knowledge-config.ts`

- [ ] **Step 1: Create the config utility with defaults and types**

```typescript
// server/utils/knowledge-config.ts
import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface InjectionConfig {
  enabled: boolean;
  catalogSize: number;
  llmSelection: boolean;
  llmThreshold: number;
  maxChars: number;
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
    key: 'injection.max_chars',
    envVar: null,
    defaultValue: 4000,
    minBound: 500,
    maxBound: 10000,
    step: 500,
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
    maxChars: readValue(CONFIG_MAP.get('injection.max_chars')!),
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
```

- [ ] **Step 2: Verify the file compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/knowledge-injection-config && npx tsc --noEmit server/utils/knowledge-config.ts --skipLibCheck 2>&1 | head -20`

If there are import resolution issues, verify with full project check: `npm run check`

- [ ] **Step 3: Commit**

```bash
git add server/utils/knowledge-config.ts
git commit -m "feat(knowledge): add centralized injection config utility

Three-level fallback: knowledge_config table → env var → hardcoded default.
30s in-memory cache to avoid per-session DB queries."
```

---

## Task 2: Backend — API endpoints

**Files:**

- Modify: `server/routes/settings.ts` (add before `export default router` at line ~653)

- [ ] **Step 1: Add import and GET/PUT endpoints**

Add at top of `server/routes/settings.ts`, after existing imports:

```typescript
import {
  getAllConfigWithDefaults,
  setConfigValue,
  invalidateConfigCache,
} from '@server/utils/knowledge-config';
```

Add before the final `export default router;`:

```typescript
// ===============================
// Knowledge Injection Config
// ===============================

router.get('/knowledge', async (_req: Request, res: Response): Promise<void> => {
  try {
    const configs = getAllConfigWithDefaults();
    res.json({ configs });
  } catch (error) {
    log.error('Error fetching knowledge config', { err: error });
    res.status(500).json({ error: 'Failed to fetch knowledge config' });
  }
});

router.put('/knowledge', async (req: Request, res: Response): Promise<void> => {
  try {
    const { configs } = req.body as { configs?: Record<string, number> };
    if (!configs || typeof configs !== 'object') {
      res.status(400).json({ error: 'Missing configs object in request body' });
      return;
    }

    for (const [key, value] of Object.entries(configs)) {
      if (typeof value !== 'number' || isNaN(value)) {
        res.status(400).json({ error: `Invalid value for ${key}: must be a number`, key, value });
        return;
      }
      const err = setConfigValue(key, value);
      if (err) {
        res.status(400).json({ error: err, key, value });
        return;
      }
    }

    invalidateConfigCache();
    const updated = getAllConfigWithDefaults();
    res.json({ configs: updated });
  } catch (error) {
    log.error('Error updating knowledge config', { err: error });
    res.status(500).json({ error: 'Failed to update knowledge config' });
  }
});
```

- [ ] **Step 2: Verify compilation**

Run: `npm run check`

- [ ] **Step 3: Commit**

```bash
git add server/routes/settings.ts
git commit -m "feat(knowledge): add GET/PUT /api/settings/knowledge endpoints

GET returns all 7 config keys with defaults. PUT validates bounds
and invalidates the in-memory cache."
```

---

## Task 3: Backend — Replace env var reads in injection pipeline

**Files:**

- Modify: `server/utils/knowledge-injection.ts` (lines 312, 429, 447, 533)
- Modify: `server/utils/knowledge-formatter.ts` (line 10)
- Modify: `server/claude-sdk/core.ts` (line 299)
- Modify: `server/jobs/knowledge-extraction.ts` (line 15)

- [ ] **Step 1: Update `knowledge-injection.ts`**

Add import at top:

```typescript
import { getInjectionConfig } from '@server/utils/knowledge-config';
```

At the start of `buildKnowledgeBlock()` (after line 252, the function opening), add early return:

```typescript
const injectionConfig = getInjectionConfig();
if (!injectionConfig.enabled) {
  return { block: null, entryIds: [] };
}
```

Replace line 312 (`minConfidence: 0.5`) with:

```typescript
minConfidence: injectionConfig.minConfidence,
```

Replace line 429 (`const llmThreshold = parseInt(process.env.KNOWLEDGE_LLM_THRESHOLD ?? '3', 10);`) with:

```typescript
const llmThreshold = injectionConfig.llmThreshold;
```

Replace line 447 (`const KNOWLEDGE_CATALOG_SIZE = parseInt(process.env.KNOWLEDGE_CATALOG_SIZE ?? '10', 10);`) with:

```typescript
const KNOWLEDGE_CATALOG_SIZE = injectionConfig.catalogSize;
```

In `buildKnowledgeInjectionForMessage()`, replace line 533 (`const useLLMSelection = process.env.KNOWLEDGE_LLM_SELECTION !== 'false';`) with:

```typescript
const injConfig = getInjectionConfig();
if (!injConfig.enabled) return message;
const useLLMSelection = injConfig.llmSelection;
```

- [ ] **Step 2: Update `knowledge-formatter.ts`**

Replace line 10 (`const MAX_KNOWLEDGE_CHARS = 4000;`) with:

```typescript
const DEFAULT_MAX_KNOWLEDGE_CHARS = 4000; // ~1000 tokens
```

Update the `formatKnowledgeForContext()` function signature at line 78 to use the new constant name:

```typescript
export function formatKnowledgeForContext(
  entries: KnowledgeEntry[],
  agentType: AgentType = 'claude',
  maxChars: number = DEFAULT_MAX_KNOWLEDGE_CHARS,
  totalAvailable?: number
): string;
```

In `buildKnowledgeBlock()` in `knowledge-injection.ts`, when calling `formatKnowledgeForContext()`, pass `injectionConfig.maxChars` as the `maxChars` argument. Find the call and add the parameter.

- [ ] **Step 3: Update `core.ts`**

Add import at top of `server/claude-sdk/core.ts`:

```typescript
import { getInjectionConfig } from '@server/utils/knowledge-config';
```

Replace line 299 (`const useLLMSelection = process.env.KNOWLEDGE_LLM_SELECTION === 'true';`) with:

```typescript
const injConfig = getInjectionConfig();
const useLLMSelection = injConfig.llmSelection;
```

Also add early return before the injection block if `!injConfig.enabled`.

- [ ] **Step 4: Update `knowledge-extraction.ts`**

Add import at top of `server/jobs/knowledge-extraction.ts`:

```typescript
import { getInjectionConfig } from '@server/utils/knowledge-config';
```

Replace line 15 (`if (process.env.KNOWLEDGE_AUTO_EXTRACT !== 'true') return;`) with:

```typescript
if (!getInjectionConfig().autoExtract) return;
```

- [ ] **Step 5: Verify no remaining `process.env.KNOWLEDGE_*` in injection pipeline**

Run: `grep -rn 'process.env.KNOWLEDGE_' server/utils/knowledge-injection.ts server/utils/knowledge-formatter.ts server/claude-sdk/core.ts server/routes/internal/sessions.ts server/jobs/knowledge-extraction.ts`

Expected: No matches (the `sessions.ts` usage is inside `buildKnowledgeInjectionForMessage()` which we already updated).

- [ ] **Step 6: Verify compilation**

Run: `npm run check`

- [ ] **Step 7: Commit**

```bash
git add server/utils/knowledge-injection.ts server/utils/knowledge-formatter.ts server/claude-sdk/core.ts server/jobs/knowledge-extraction.ts
git commit -m "refactor(knowledge): replace env var reads with getInjectionConfig()

All injection pipeline files now use the centralized config utility.
injection.enabled=false short-circuits injection entirely."
```

---

## Task 4: Frontend — `useKnowledgeConfig` hook

**Files:**

- Create: `src/features/settings/hooks/useKnowledgeConfig.ts`

- [ ] **Step 1: Create the hook**

```typescript
// src/features/settings/hooks/useKnowledgeConfig.ts
import { useCallback, useEffect, useState } from 'react';

import { createLogger } from '@/utils/logger';
import { authenticatedFetch } from '@/utils/api';

const log = createLogger('useKnowledgeConfig');

export interface ConfigItem {
  key: string;
  value: number;
  minBound: number;
  maxBound: number;
  step: number;
  isBoolean: boolean;
  updatedAt: string | null;
  updatedBy: string;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export function useKnowledgeConfig() {
  const [configs, setConfigs] = useState<ConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const fetchConfigs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await authenticatedFetch('/api/settings/knowledge');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { configs: ConfigItem[] };
      setConfigs(data.configs);
      setError(null);
    } catch (err) {
      log.error('Failed to fetch knowledge config', { err });
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfigs();
  }, [fetchConfigs]);

  const updateLocal = useCallback((key: string, value: number) => {
    setConfigs((prev) => prev.map((c) => (c.key === key ? { ...c, value } : c)));
    setSaveStatus('idle');
  }, []);

  const save = useCallback(async () => {
    try {
      setSaveStatus('saving');
      const payload: Record<string, number> = {};
      for (const c of configs) {
        payload[c.key] = c.value;
      }
      const res = await authenticatedFetch('/api/settings/knowledge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ configs: payload }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { configs: ConfigItem[] };
      setConfigs(data.configs);
      setSaveStatus('saved');
      setError(null);
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch (err) {
      log.error('Failed to save knowledge config', { err });
      setError(err instanceof Error ? err.message : 'Save failed');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  }, [configs]);

  const getConfig = useCallback(
    (key: string): ConfigItem | undefined => configs.find((c) => c.key === key),
    [configs]
  );

  return { configs, loading, saveStatus, error, updateLocal, save, getConfig };
}
```

- [ ] **Step 2: Verify compilation**

Run: `npm run check`

Note: `authenticatedFetch` should already be available. If not, check `src/utils/api.ts` for the correct import path.

- [ ] **Step 3: Commit**

```bash
git add src/features/settings/hooks/useKnowledgeConfig.ts
git commit -m "feat(settings): add useKnowledgeConfig hook

Handles GET/PUT for knowledge injection config with optimistic
local updates and save status feedback."
```

---

## Task 5: Frontend — `KnowledgeTab` component

**Files:**

- Create: `src/features/settings/components/KnowledgeTab.tsx`

- [ ] **Step 1: Create the tab component**

```tsx
// src/features/settings/components/KnowledgeTab.tsx
import { useState } from 'react';
import { ChevronDown, ChevronRight, Save, Loader2, Check, AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useKnowledgeConfig } from '../hooks/useKnowledgeConfig';
import type { ConfigItem } from '../hooks/useKnowledgeConfig';

function ToggleSwitch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors focus:ring-2 focus:ring-blue-500 ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-700'}`}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
    >
      <span
        className={`${
          checked ? 'translate-x-6' : 'translate-x-1'
        } inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform`}
      />
    </button>
  );
}

function SliderInput({
  config,
  onChange,
  disabled,
}: {
  config: ConfigItem;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={config.minBound}
        max={config.maxBound}
        step={config.step}
        value={config.value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        disabled={disabled}
        className={`flex-1 h-2 rounded-lg appearance-none bg-gray-200 dark:bg-gray-700 ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      />
      <input
        type="number"
        min={config.minBound}
        max={config.maxBound}
        step={config.step}
        value={config.value}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!isNaN(v) && v >= config.minBound && v <= config.maxBound) onChange(v);
        }}
        disabled={disabled}
        className={`w-20 px-2 py-1 text-sm rounded border border-border bg-background text-foreground text-center ${
          disabled ? 'opacity-50 cursor-not-allowed' : ''
        }`}
      />
    </div>
  );
}

function ConfigRow({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between py-4 border-b border-border last:border-b-0">
      <div className="flex-1 pr-4">
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{description}</div>
      </div>
      <div className="flex-shrink-0 w-48">{children}</div>
    </div>
  );
}

const BASIC_KEYS = [
  'injection.enabled',
  'injection.catalog_size',
  'injection.llm_selection',
  'extraction.auto_extract',
];

const ADVANCED_KEYS = [
  'injection.llm_threshold',
  'injection.max_chars',
  'injection.min_confidence',
];

export default function KnowledgeTab() {
  const { t } = useTranslation('settings');
  const { configs, loading, saveStatus, error, updateLocal, save, getConfig } =
    useKnowledgeConfig();
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const enabled = getConfig('injection.enabled');
  const isDisabled = enabled ? enabled.value === 0 : false;

  const renderConfig = (key: string) => {
    const config = getConfig(key);
    if (!config) return null;

    const disabled = key !== 'injection.enabled' && isDisabled;
    const label = t(`knowledge.${key}.label`, key);
    const description = t(`knowledge.${key}.description`, '');

    if (config.isBoolean) {
      return (
        <ConfigRow key={key} label={label} description={description}>
          <div className="flex justify-end">
            <ToggleSwitch
              checked={config.value === 1}
              onChange={(v) => updateLocal(key, v ? 1 : 0)}
              disabled={disabled}
            />
          </div>
        </ConfigRow>
      );
    }

    return (
      <ConfigRow key={key} label={label} description={description}>
        <SliderInput config={config} onChange={(v) => updateLocal(key, v)} disabled={disabled} />
      </ConfigRow>
    );
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Basic Section */}
      <div className="space-y-0">{BASIC_KEYS.map(renderConfig)}</div>

      {/* Advanced Section */}
      <div>
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          {showAdvanced ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
          {t('knowledge.advanced', 'Advanced')}
        </button>
        {showAdvanced && (
          <div className={`mt-2 space-y-0 ${isDisabled ? 'opacity-50' : ''}`}>
            {ADVANCED_KEYS.map(renderConfig)}
          </div>
        )}
      </div>

      {/* Save Button + Status */}
      <div className="flex items-center gap-3 pt-2">
        <button
          onClick={save}
          disabled={saveStatus === 'saving'}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {saveStatus === 'saving' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : saveStatus === 'saved' ? (
            <Check className="w-4 h-4" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {saveStatus === 'saving'
            ? t('knowledge.saving', 'Saving...')
            : saveStatus === 'saved'
              ? t('knowledge.saved', 'Saved')
              : t('knowledge.save', 'Save Settings')}
        </button>
        {error && (
          <div className="flex items-center gap-1 text-sm text-red-500">
            <AlertCircle className="w-4 h-4" />
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify compilation**

Run: `npm run check`

- [ ] **Step 3: Commit**

```bash
git add src/features/settings/components/KnowledgeTab.tsx
git commit -m "feat(settings): add KnowledgeTab component

Two-tier layout: basic toggles/sliders always visible, advanced
section collapsible. Disabled state when injection.enabled is OFF."
```

---

## Task 6: Frontend — Wire up tab navigation and Settings

**Files:**

- Modify: `src/features/settings/components/TabNavigation.tsx`
- Modify: `src/features/settings/components/Settings.tsx`

- [ ] **Step 1: Add Knowledge tab to TabNavigation**

In `TabNavigation.tsx`, add `Brain` to imports:

```typescript
import { Bell, Brain, GitBranch, Key, Keyboard, Volume2 } from 'lucide-react';
```

Add the knowledge tab entry in the `tabs` array, after the `tasks` entry and before `notifications`:

```typescript
{
  id: 'knowledge',
  label: (
    <>
      <Brain className="w-4 h-4 inline mr-2" />
      {t('mainTabs.knowledge', 'Knowledge')}
    </>
  ),
},
```

- [ ] **Step 2: Add KnowledgeTab rendering in Settings.tsx**

Add import at the top of `Settings.tsx`:

```typescript
import KnowledgeTab from './KnowledgeTab';
```

Add conditional rendering alongside the other tabs (after the `tasks` tab block, before `notifications`):

```tsx
{
  /* Knowledge Tab */
}
{
  activeTab === 'knowledge' && <KnowledgeTab />;
}
```

- [ ] **Step 3: Verify compilation and visual check**

Run: `npm run check`

Start the dev server and open Settings → verify the Knowledge tab appears with Brain icon.

- [ ] **Step 4: Commit**

```bash
git add src/features/settings/components/TabNavigation.tsx src/features/settings/components/Settings.tsx
git commit -m "feat(settings): wire Knowledge tab into Settings modal

Adds Brain icon tab between Tasks and Notifications."
```

---

## Task 7: i18n — Add translation keys

**Files:**

- Modify: the i18n settings namespace file (find with `grep -rn 'mainTabs' src/` to locate the correct locale file)

- [ ] **Step 1: Find and update the i18n file**

Locate the settings translation file. Add under the `mainTabs` section:

```json
"knowledge": "Knowledge"
```

Add a new `knowledge` section:

```json
"knowledge": {
  "injection.enabled": {
    "label": "Auto Injection",
    "description": "Enable knowledge auto-injection into session context"
  },
  "injection.catalog_size": {
    "label": "Catalog Size",
    "description": "Max entries per injection (1-50)"
  },
  "injection.llm_selection": {
    "label": "LLM Selection",
    "description": "Use LLM to filter relevant entries"
  },
  "extraction.auto_extract": {
    "label": "Auto Extract",
    "description": "Extract knowledge from session completions"
  },
  "injection.llm_threshold": {
    "label": "LLM Threshold",
    "description": "Min candidates before LLM selection activates (1-20)"
  },
  "injection.max_chars": {
    "label": "Max Characters",
    "description": "Max chars in injection block (500-10000)"
  },
  "injection.min_confidence": {
    "label": "Min Confidence",
    "description": "Minimum entry confidence for injection (0.0-1.0)"
  },
  "advanced": "Advanced",
  "save": "Save Settings",
  "saving": "Saving...",
  "saved": "Saved"
}
```

If there are both English and Chinese locale files, add translations for both.

- [ ] **Step 2: Verify compilation**

Run: `npm run check`

- [ ] **Step 3: Commit**

```bash
git add <i18n-file-path>
git commit -m "feat(i18n): add Knowledge tab translation keys"
```

---

## Task 8: Verification

- [ ] **Step 1: Full quality check**

Run: `npm run check`

Expected: All pass (typecheck + lint + format).

- [ ] **Step 2: Verify acceptance criteria**

Start the dev server:

```bash
npm run dev
```

Manual verification checklist:

1. Open Settings → "Knowledge" tab appears with Brain icon (AC1)
2. Toggle `injection.enabled` OFF → other controls become disabled + dimmed (AC3)
3. Toggle `injection.enabled` OFF → create a new session → check server logs for NO injection event (AC2)
4. Change `catalog_size` to 5 → save → create session → verify injection has ≤5 entries in logs (AC4)
5. Enable `llm_selection` → save → create session → check logs for "LLM selection applied" (AC5)
6. Advanced section starts collapsed, click to expand (AC6)
7. Try dragging sliders to min/max → values clamped (AC7)
8. Click Save → button shows Saving... → Saved (AC8)
9. (Optional) Disconnect network → Save → error displayed, values preserved (AC9)

API verification:

```bash
# AC10: GET returns all 7 keys
curl -s http://localhost:<port>/api/settings/knowledge | jq '.configs | length'
# Expected: 7

# AC11: PUT with out-of-bounds returns 400
curl -s -X PUT http://localhost:<port>/api/settings/knowledge \
  -H 'Content-Type: application/json' \
  -d '{"configs": {"injection.catalog_size": 999}}' | jq .
# Expected: 400 with error message

# AC12: PUT then GET reflects value
curl -s -X PUT http://localhost:<port>/api/settings/knowledge \
  -H 'Content-Type: application/json' \
  -d '{"configs": {"injection.catalog_size": 20}}'
curl -s http://localhost:<port>/api/settings/knowledge | jq '.configs[] | select(.key == "injection.catalog_size")'
# Expected: value = 20
```

Backend verification:

```bash
# AC14: No remaining process.env.KNOWLEDGE_* in pipeline
grep -rn 'process.env.KNOWLEDGE_' server/utils/knowledge-injection.ts server/utils/knowledge-formatter.ts server/claude-sdk/core.ts server/routes/internal/sessions.ts server/jobs/knowledge-extraction.ts
# Expected: No matches
```

- [ ] **Step 3: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix: address issues found during verification"
```
