# Knowledge Injection Config UI Design

**Date**: 2026-04-16
**Status**: Draft

## Problem

Knowledge auto-injection has ~7 tunable parameters scattered across environment variables and hardcoded constants. Users cannot adjust them without restarting the server. There is no feature toggle to disable injection entirely.

## Solution

Add a **Knowledge** tab to the Settings modal with a two-tier layout (basic + advanced collapsible). Persist all config in the existing `knowledge_config` table with a new REST API. Backend injection code reads from config table with env-var and hardcoded fallbacks.

## Configuration Items

### Basic Section (always visible)

| Key                       | Type          | Default | Min | Max | UI Control     | Description                                     |
| ------------------------- | ------------- | ------- | --- | --- | -------------- | ----------------------------------------------- |
| `injection.enabled`       | boolean (0/1) | `1`     | 0   | 1   | Toggle switch  | Global injection on/off                         |
| `injection.catalog_size`  | int           | `10`    | 1   | 50  | Slider + input | Max entries injected per session turn           |
| `injection.llm_selection` | boolean (0/1) | `0`     | 0   | 1   | Toggle switch  | Enable LLM-assisted entry selection (Layer B)   |
| `extraction.auto_extract` | boolean (0/1) | `0`     | 0   | 1   | Toggle switch  | Auto-extract knowledge from session completions |

### Advanced Section (collapsed by default, expand via "Advanced" toggle)

| Key                        | Type  | Default | Min | Max   | Step | UI Control     | Description                                        |
| -------------------------- | ----- | ------- | --- | ----- | ---- | -------------- | -------------------------------------------------- |
| `injection.llm_threshold`  | int   | `3`     | 1   | 20    | 1    | Slider + input | Min candidate count before invoking LLM selection  |
| `injection.max_chars`      | int   | `4000`  | 500 | 10000 | 500  | Slider + input | Max chars in formatted injection block (~tokens/4) |
| `injection.min_confidence` | float | `0.5`   | 0.0 | 1.0   | 0.05 | Slider + input | Minimum entry confidence for injection candidates  |

> **Note**: Per-category BM25 score thresholds (Layer C2 in early design docs) were never implemented in the injection pipeline. The current pipeline uses IDF filtering + multi-keyword hit count + BM25 sort + top-N truncation. No per-category config is needed.

## Architecture

### Data Flow

```
Frontend (KnowledgeTab)
  ──GET /api/settings/knowledge──▶  settings.ts route
  ◀── configs[] with defaults ────  ├─ knowledgeDb.getAllConfig()
                                    └─ merge with DEFAULTS
  ──PUT /api/settings/knowledge──▶  settings.ts route
                                    ├─ bounds validation
                                    └─ knowledgeDb.setConfig(key, value, 'human')

Backend injection (core.ts / knowledge-injection.ts)
  ──getInjectionConfig()──▶  knowledge-config.ts
                             ├─ 1. knowledge_config table
                             ├─ 2. process.env fallback
                             └─ 3. hardcoded DEFAULTS
```

### Read Priority

1. `knowledge_config` table value (if key exists)
2. Environment variable (e.g. `KNOWLEDGE_LLM_SELECTION`)
3. Hardcoded default constant

### Storage

Reuse the existing `knowledge_config` table in `server/database/knowledge.ts`:

```sql
CREATE TABLE IF NOT EXISTS knowledge_config (
  key TEXT PRIMARY KEY,
  value REAL NOT NULL,
  min_bound REAL,
  max_bound REAL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'system'
)
```

All config items stored as numeric values. Booleans are 0/1. The `min_bound`/`max_bound` columns enforce server-side validation. `updated_by` is `'human'` for UI changes, `'auto'` for system changes, `'default'` for unfilled keys.

## Backend Changes

### New file: `server/utils/knowledge-config.ts`

```typescript
interface InjectionConfig {
  enabled: boolean;
  catalogSize: number;
  llmSelection: boolean;
  llmThreshold: number;
  maxChars: number;
  minConfidence: number;
  autoExtract: boolean;
}

// In-memory cache with 30s TTL
function getInjectionConfig(): InjectionConfig;
```

Reads from `knowledge_config` table → env var fallback → hardcoded default. Cached for 30 seconds to avoid per-session DB queries.

### Modified files

| File                                  | Change                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/routes/settings.ts`           | Add `GET /api/settings/knowledge` and `PUT /api/settings/knowledge`                                                                                                 |
| `server/utils/knowledge-injection.ts` | Replace `process.env.KNOWLEDGE_CATALOG_SIZE`, `process.env.KNOWLEDGE_LLM_THRESHOLD` reads with `getInjectionConfig()` calls. Early return when `enabled === false`. |
| `server/utils/knowledge-formatter.ts` | Replace hardcoded `MAX_KNOWLEDGE_CHARS = 4000` with `config.maxChars`                                                                                               |
| `server/claude-sdk/core.ts`           | Replace `process.env.KNOWLEDGE_LLM_SELECTION` read with `config.llmSelection`                                                                                       |
| `server/routes/internal/sessions.ts`  | Replace `process.env.KNOWLEDGE_LLM_SELECTION` read with `config.llmSelection`                                                                                       |
| `server/jobs/knowledge-extraction.ts` | Replace `process.env.KNOWLEDGE_AUTO_EXTRACT` read with `config.autoExtract`                                                                                         |

### API Endpoints

**GET `/api/settings/knowledge`**

Response:

```json
{
  "configs": [
    {
      "key": "injection.enabled",
      "value": 1,
      "minBound": 0,
      "maxBound": 1,
      "updatedAt": "2026-04-16T10:00:00Z",
      "updatedBy": "human"
    },
    {
      "key": "injection.catalog_size",
      "value": 10,
      "minBound": 1,
      "maxBound": 50,
      "updatedAt": null,
      "updatedBy": "default"
    }
  ]
}
```

Always returns all 7 config keys. Keys not present in DB get default values with `updatedBy: "default"`.

**PUT `/api/settings/knowledge`**

Request:

```json
{
  "configs": {
    "injection.enabled": 1,
    "injection.catalog_size": 15
  }
}
```

- Validates each value against `minBound`/`maxBound`
- Returns 400 with `{ error: "...", key: "...", value: ..., min: ..., max: ... }` on validation failure
- Sets `updatedBy = 'human'`
- Invalidates the in-memory config cache

## Frontend Changes

### New files

| File                                                | Purpose                                    |
| --------------------------------------------------- | ------------------------------------------ |
| `src/features/settings/components/KnowledgeTab.tsx` | Settings tab component                     |
| `src/features/settings/hooks/useKnowledgeConfig.ts` | Fetch/save logic with loading/error states |

### Modified files

| File                                                 | Change                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `src/features/settings/components/TabNavigation.tsx` | Add `knowledge` tab with `Brain` icon (lucide-react)        |
| `src/features/settings/components/Settings.tsx`      | Render `<KnowledgeTab>` when `activeTab === 'knowledge'`    |
| i18n settings namespace                              | Add `mainTabs.knowledge` and all config labels/descriptions |

### UI Layout

```
┌─────────────────────────────────────────────┐
│ Knowledge Injection Settings                │
├─────────────────────────────────────────────┤
│                                             │
│  ● Auto Injection          [====ON====]     │
│    Enable knowledge auto-injection into     │
│    session context                          │
│                                             │
│  ● Catalog Size            ──●────── [10]   │
│    Max entries per injection (1-50)         │
│                                             │
│  ● LLM Selection           [===OFF===]     │
│    Use LLM to filter relevant entries       │
│                                             │
│  ● Auto Extract            [===OFF===]     │
│    Extract knowledge from completions       │
│                                             │
│  ▸ Advanced                                 │
│  ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐  │
│  │ LLM Threshold         ──●────── [3]  │  │
│  │ Max Characters         ──●──── [4000] │  │
│  │ Min Confidence         ──●────── [0.5]│  │
│  └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘  │
│                                             │
│                          [ Save Settings ]  │
│                                             │
└─────────────────────────────────────────────┘
```

When `injection.enabled` is OFF, all other controls are disabled with reduced opacity.

### Interaction Pattern

- **Load**: `useKnowledgeConfig` calls `GET /api/settings/knowledge` on mount
- **Edit**: Local state updates immediately (optimistic UI)
- **Save**: Click "Save Settings" → `PUT /api/settings/knowledge` → show status feedback (`saving → saved → idle`)
- **Error**: Toast message, local state preserved (no rollback)
- **Cache**: Backend cache invalidated on PUT; next injection picks up new values within 30s or immediately if cache was just cleared

## Error Handling

| Layer                  | Error                | Behavior                                                          |
| ---------------------- | -------------------- | ----------------------------------------------------------------- |
| API GET                | DB read fails        | Return defaults for all keys (200, not 500)                       |
| API PUT                | Bounds violation     | 400 with specific key + reason                                    |
| API PUT                | DB write fails       | 500                                                               |
| `getInjectionConfig()` | DB read fails        | warn log + fallback to env/defaults; never block session creation |
| Frontend save          | Network/server error | Toast error, preserve local state                                 |

## Testing Strategy

- **Backend unit**: `getInjectionConfig()` three-level fallback; bounds validation on PUT
- **API integration**: GET returns defaults; PUT persists and GET reflects; PUT with out-of-bounds returns 400
- **Frontend**: Manual verification — tab renders, toggles/sliders work, save feedback shows correctly

## Non-Goals

- Per-project or per-user config scoping (all config is global for now)
- Real-time push of config changes (30s cache TTL is acceptable)
- Per-category BM25 score thresholds (not implemented in current pipeline)
