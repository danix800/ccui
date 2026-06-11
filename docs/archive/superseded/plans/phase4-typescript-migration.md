---
kind: plan
status: done
owner: dingfei
created: 2026-02-08
updated: 2026-02-08
archived_from: docs/phase4-typescript-migration.md
---

# Phase 4: TypeScript Migration - Detailed Task Breakdown

This document provides a comprehensive task breakdown for the TypeScript migration, designed for parallel execution with AI Master orchestration.

## Overview

- **Total Estimated Time**: 6-8 hours (parallel) / 19 hours (serial)
- **Total Files**: ~120+ files
- **Parallel Waves**: 5 (Wave 0-4)
- **Max Concurrent Sessions**: 7

## Dependency Graph

```
┌─────────────────────────────────────────────────────────────────┐
│                    Wave 0: Foundation (BLOCKING)                 │
│  tsconfig.json, vite config, types/ base definitions            │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌───────────────────────────────┬───────────────────────────────┐
│      Backend Modules          │      Frontend Modules          │
│      (No frontend deps)       │      (No backend deps)         │
│                               │                                │
│  Wave 1A: repositories/       │  Wave 1B: contexts/            │
│  Wave 1C: database/           │  Wave 1D: features/shared/     │
│  Wave 1E: utils/              │  Wave 1F: src/utils/           │
│           │                   │           │                    │
│           ▼                   │           ▼                    │
│  Wave 2A: services/           │  Wave 2B: features/*/services/ │
│  Wave 2C: providers/          │  Wave 2D: features/*/hooks/    │
│           │                   │           │                    │
│           ▼                   │           ▼                    │
│  Wave 3A: routes/             │  Wave 3B: features/*/components│
│  Wave 3C: index/              │                                │
│  Wave 3D: claude-sdk/         │                                │
└───────────────────────────────┴───────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Wave 4: Final (Entry + Strict)                │
│  server/index.ts, src/App.tsx, strict mode                      │
└─────────────────────────────────────────────────────────────────┘
```

---

## Wave 0: Foundation (BLOCKING)

**Must complete before all other waves.**

| Task ID | Description | Files | Est. Time |
|---------|-------------|-------|-----------|
| W0-T1 | Create tsconfig.json with allowJs:true | 1 | 15min |
| W0-T2 | Update vite.config.js → vite.config.ts | 1 | 15min |
| W0-T3 | Create types/domain.d.ts | 1 | 30min |
| W0-T4 | Create types/api.d.ts | 1 | 30min |
| W0-T5 | Create types/components.d.ts | 1 | 30min |
| W0-T6 | Update package.json with TS deps | 1 | 15min |

**Total**: 6 files, ~2 hours

---

## Wave 1: Base Layer (6 Parallel Tasks)

**Dependencies**: Wave 0 complete

### Group A: Backend Base

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W1-A1 | server/repositories/*.ts | 6 | W0 |
| W1-A2 | server/database/*.ts | 7 | W0 |

### Group B: Frontend Base

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W1-B1 | src/contexts/*.tsx | 3 | W0 |
| W1-B2 | src/features/shared/**/*.ts | ~10 | W0 |

### Group C: Utilities

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W1-C1 | server/utils/*.ts | 9 | W0 |
| W1-C2 | src/utils/*.ts | ~15 | W0 |

---

## Wave 2: Service Layer (5 Parallel Tasks)

**Dependencies**: Wave 1 complete

### Group D: Backend Services

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W2-D1 | server/services/*.ts | 5 | W1-A1, W1-A2 |
| W2-D2 | server/providers/*.ts | 4+ | W1-A1 |

### Group E: Frontend Services

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W2-E1 | src/features/chat/services/*.ts | ~3 | W1-B1, W1-B2 |
| W2-E2 | src/features/taskmaster/services/*.ts | ~3 | W1-B1, W1-B2 |
| W2-E3 | src/features/*/hooks/*.ts | ~15 | W1-B1, W1-B2 |

---

## Wave 3: API & Component Layer (7 Parallel Tasks)

**Dependencies**: Wave 2 complete

### Group F: Backend API

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W3-F1 | server/routes/internal-api/*.ts | ~5 | W2-D1 |
| W3-F2 | server/routes/git/*.ts | ~3 | W2-D1 |
| W3-F3 | server/routes/taskmaster/*.ts | ~4 | W2-D1 |
| W3-F4 | server/routes/cursor/*.ts | ~3 | W2-D1, W2-D2 |
| W3-F5 | server/routes/agent/*.ts | ~3 | W2-D1 |
| W3-F6 | server/index/*.ts | 10 | W2-D1, W2-D2 |
| W3-F7 | server/claude-sdk/*.ts | 11 | W2-D2 |

### Group G: Frontend Components

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W3-G1 | src/features/chat/components/*.tsx | ~15 | W2-E1, W2-E3 |
| W3-G2 | src/features/settings/components/*.tsx | ~35 | W2-E3 |
| W3-G3 | src/features/taskmaster/components/*.tsx | ~10 | W2-E2, W2-E3 |
| W3-G4 | src/features/git/components/*.tsx | ~5 | W2-E3 |

---

## Wave 4: Final (3 Parallel Tasks)

**Dependencies**: Wave 3 complete

| Task ID | Description | Files | Depends On |
|---------|-------------|-------|------------|
| W4-T1 | server/index.ts (main entry) | 1 | W3-F* |
| W4-T2 | src/App.tsx + src/main.tsx | 2 | W3-G* |
| W4-T3 | Enable strict mode + fix errors | config | W4-T1, W4-T2 |

---

## Verification Checklist

After each wave, verify:

- [ ] `npm run build` passes
- [ ] `npm test` passes (115 tests)
- [ ] `npm run dev` starts without errors
- [ ] No TypeScript errors in IDE

### Final Verification (After Wave 4)

- [ ] `npx tsc --noEmit` with strict mode passes
- [ ] All 115 backend tests pass
- [ ] All 25 nl-tests E2E tests pass
- [ ] Build size not significantly increased
- [ ] Dev server hot reload works

---

## AI Master Orchestration Protocol

### Execution Rules

1. **Wave 0 is BLOCKING** - No other tasks start until W0 complete
2. **Within each wave** - All tasks can run in parallel
3. **Between waves** - Wait for ALL tasks in previous wave to complete
4. **Verification** - Run build + test after each wave before proceeding

### Session Naming Convention

```
ts-migration-W{wave}-{task-id}
```

### Completion Criteria

Phase 4 is complete when:
1. All waves (0-4) completed successfully
2. `strict: true` enabled without errors
3. All tests pass (backend + E2E)
4. Build successful
5. Documentation updated with TypeScript usage