---
kind: plan
status: done
owner: dingfei
created: 2026-04-07
updated: 2026-04-07
archived_from: docs/plans/2026-04-07-logging-system-design.md
---

# Logging System Design

**Date**: 2026-04-07
**Branch**: feature/logging-system
**Status**: Approved

## Problem

1. Backend has ~200+ raw `console.log/warn/error` calls with no runtime filtering or structured module tagging.
2. No ESLint enforcement — AI agents routinely add temporary `console.log` for debugging, then either forget to remove them or remove them prematurely (losing valuable diagnostic infrastructure).
3. Frontend has zero logging — no way to diagnose issues in production without manually injecting `console.log` via browser devtools.
4. AGENT.md lacks logging conventions, so AI-written code ships without sufficient observability.

## Design

### Log Levels

4 standard levels, ordered by severity:

| Level   | Purpose                                          | Example                                        |
| ------- | ------------------------------------------------ | ---------------------------------------------- |
| `DEBUG` | Diagnostic tracing, cache hits/misses, data flow | `log.debug('cache check', { key, hit: true })` |
| `INFO`  | Notable events, lifecycle, success               | `log.info('server started', { port })`         |
| `WARN`  | Recoverable issues, deprecations                 | `log.warn('deprecated field used', { field })` |
| `ERROR` | Failures, exceptions                             | `log.error('failed to read JSONL', { err })`   |

Previous 6-level system (DEBUG/INFO/OK/WARN/ERROR/TIP) consolidated: OK and TIP merge into INFO.

### API

#### Backend (`server/utils/logger.ts`)

```typescript
import { createLogger } from '@server/utils/logger';
const log = createLogger(import.meta.url);

log.debug('cache hit', { key, age });
log.info('server started', { port });
log.warn('deprecated API called');
log.error('failed to read', { err, filePath });
```

Module name auto-derived from `import.meta.url`:

- `file:///...server/services/message-service.ts` → `message-service`
- `file:///...server/index/projects-watcher.ts` → `projects-watcher`

#### Frontend (`src/utils/logger.ts`)

```typescript
import { createLogger } from '@/utils/logger';
const log = createLogger('useSessionLoader');

log.debug('external update', { counter });
log.warn('stale session detected');
```

Frontend module names are passed manually (no `import.meta.url` file path in browser builds).

### Runtime Filtering

#### Backend (environment variables)

```bash
LOG_LEVEL=info                        # Only output info/warn/error (default: debug in dev, info in prod)
LOG_MODULES=ws-*,entry-cache          # Optional: only output matching modules (glob support)
```

#### Frontend (localStorage)

```javascript
localStorage.setItem('ccui-log-level', 'debug'); // Enable all levels
localStorage.setItem('ccui-log-modules', 'useSessionLoader,ws-*'); // Optional module filter
// Unset = silent in production, debug in development
```

### Output Format

```
// Backend (colored + timestamp)
[2026-04-07T11:20:00.000Z] [INFO]  [projects-watcher] broadcasting update clients=4

// Frontend (browser console, no timestamp — browser provides its own)
[DEBUG] [useSessionLoader] external update counter=3
```

Context data (`{ key: value }`) appended as `key=value` pairs, not JSON. Human-readable.

### ESLint Enforcement

```javascript
// eslint.config.js
'no-console': ['error']
```

All `console.*` calls produce ESLint errors. Only `server/utils/logger.ts` internal implementation is exempt via `// eslint-disable-next-line no-console`.

This is enforced by:

- `npm run lint` (CI/manual)
- Pre-commit hook (Husky + lint-staged)
- `npm run check` (full quality gate)

### Migration

All existing `console.*` calls replaced in one pass:

| Existing Pattern               | Replacement                                  |
| ------------------------------ | -------------------------------------------- |
| `console.log('[INFO] ...')`    | `log.info('...')`                            |
| `console.log('[DEBUG] ...')`   | `log.debug('...')`                           |
| `console.log('[OK] ...')`      | `log.info('...')`                            |
| `console.log('[TIP] ...')`     | `log.info('...')`                            |
| `console.warn('[WARN] ...')`   | `log.warn('...')`                            |
| `console.error('[ERROR] ...')` | `log.error('...')`                           |
| `console.log(no tag)`          | `log.debug` or `log.info` based on semantics |

Post-migration: remove monkey-patch from `logger.ts` (no longer needed).

### AGENT.md Logging Conventions

New `## Logging Guidelines` section added to AGENT.md:

1. **Required logging points**: module boundaries, state transitions, error paths, data flow boundaries
2. **Mandatory usage**: `createLogger(import.meta.url)` for backend, `createLogger('Name')` for frontend
3. **No raw console**: enforced by ESLint, not just convention
4. **Logs are infrastructure**: never remove logs during cleanup — they are permanent, not temporary diagnostics
5. **Context as object**: `log.info('msg', { key, value })`, not string interpolation

## Implementation Phases

1. **Phase 1**: Refactor `server/utils/logger.ts` — new `createLogger` API, 4-level filtering, auto module name, `LOG_LEVEL`/`LOG_MODULES` support
2. **Phase 2**: Create `src/utils/logger.ts` — frontend version with localStorage control
3. **Phase 3**: One-pass migration of all backend `console.*` → `log.*` (~200+ call sites)
4. **Phase 4**: Enable ESLint `no-console: error` + verify `npm run check` passes
5. **Phase 5**: Update AGENT.md with Logging Guidelines section

## Non-Goals

- Structured JSON logging (not needed for this project scale)
- Log rotation / file output (stdout-only is sufficient; file redirect is manual)
- Remote log aggregation
- Source maps for frontend log line numbers
