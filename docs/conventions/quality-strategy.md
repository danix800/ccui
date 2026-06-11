---
kind: convention
status: accepted
owner: dingfei
created: 2026-02-10
updated: 2026-02-10
---

# Code Quality Fix Strategy

## Overview

This document outlines the strategy for fixing existing code quality issues in the codebase. The goal is to systematically reduce TypeScript errors and ESLint violations while maintaining development velocity.

**Created**: 2026-02-10
**Related**: [Quality Improvement Plan](./plan.md)

---

## Error Distribution Analysis

### TypeScript Errors (~2270 total)

| Error Code    | Count | Description                              | Fix Difficulty |
| ------------- | ----- | ---------------------------------------- | -------------- |
| TS7006/TS7031 | 765   | Implicit any type (parameters, bindings) | Medium         |
| TS2322        | 428   | Type assignment mismatch                 | Medium         |
| TS2339        | 223   | Property does not exist                  | Easy           |
| TS2722        | 149   | Cannot invoke possibly undefined         | Easy           |
| TS2554        | 125   | Wrong number of arguments                | Medium         |
| TS2307        | 122   | Cannot find module                       | Needs analysis |
| TS18048       | 114   | Value is possibly undefined              | Easy           |
| TS2345        | 82    | Argument type mismatch                   | Medium         |
| TS18046       | 46    | Value is possibly null                   | Easy           |
| TS7053        | 36    | Element implicitly has any type          | Medium         |
| Others        | ~180  | Various errors                           | Mixed          |

### ESLint Errors (146 total)

| Error Type             | Count | Auto-fixable |
| ---------------------- | ----- | ------------ |
| `{}` empty object type | 36    | No           |
| no-useless-catch       | 42    | No           |
| no-var                 | 6     | Yes          |
| no-namespace           | 6     | No           |
| no-empty               | 11    | No           |
| no-control-regex       | 6     | No           |
| no-case-declarations   | 5     | No           |
| Others                 | ~34   | Mixed        |

---

## Fix Strategies

### Strategy 1: Hotspot-Based Fixing (Recommended)

Focus on files with the most errors for maximum impact.

#### Top 20 Problem Files

| Rank | File                                                        | Errors | Category   |
| ---- | ----------------------------------------------------------- | ------ | ---------- |
| 1    | `src/hooks/useProjects.ts`                                  | 74     | Hooks      |
| 2    | `src/components/git/GitRemoteActions.tsx`                   | 55     | Components |
| 3    | `src/features/chat/components/ChatInput/index.tsx`          | 45     | Features   |
| 4    | `src/features/chat/components/ChatInterface.tsx`            | 44     | Features   |
| 5    | `src/components/Sidebar.tsx`                                | 44     | Components |
| 6    | `src/hooks/useMenuOperations.ts`                            | 40     | Hooks      |
| 7    | `src/hooks/useMcpServers.ts`                                | 39     | Hooks      |
| 8    | `src/components/git/GitFileList.tsx`                        | 39     | Components |
| 9    | `src/features/git/components/GitPanel.tsx`                  | 37     | Features   |
| 10   | `src/features/settings/components/PermissionsContent.tsx`   | 36     | Features   |
| 11   | `src/hooks/useMainContentProps.ts`                          | 32     | Hooks      |
| 12   | `src/components/sidebar/components/MobileProjectHeader.tsx` | 32     | Components |
| 13   | `src/components/FileTree/FileTreeRenderers.tsx`             | 31     | Components |
| 14   | `src/hooks/usePanelManagement.ts`                           | 30     | Hooks      |
| 15   | `src/components/sidebar/components/SessionItem.tsx`         | 30     | Components |
| 16   | `server/routes/taskmaster/prd-routes.ts`                    | 30     | Server     |
| 17   | `src/hooks/useFileOperations.ts`                            | 29     | Hooks      |
| 18   | `src/hooks/useDraggable.ts`                                 | 29     | Hooks      |
| 19   | `src/hooks/useAppUtilities.ts`                              | 29     | Hooks      |
| 20   | `src/features/chat/components/ToolInputRenderers.tsx`       | 29     | Features   |

**Impact**: Fixing these 20 files eliminates ~750 errors (~33% of total)

#### Execution Plan

```
Week 1: Top 5 files (262 errors)
Week 2: Files 6-10 (195 errors)
Week 3: Files 11-15 (155 errors)
Week 4: Files 16-20 (146 errors)
```

---

### Strategy 2: Error-Type Batch Fixing

Fix errors by type across the entire codebase.

#### Quick Fixes (Batch Processing)

1. **no-var → const/let** (6 occurrences)
   - ESLint auto-fix: `npm run lint:fix`
   - Instant resolution

2. **no-useless-catch** (42 occurrences)
   - Remove unnecessary try-catch wrappers
   - Pattern: `try { ... } catch (e) { throw e; }`

3. **Optional chaining for undefined** (~260 occurrences)
   - TS2722: Cannot invoke possibly undefined
   - TS18048: Value is possibly undefined
   - Fix: Add `?.` operator

4. **Nullish coalescing** (~46 occurrences)
   - TS18046: Value is possibly null
   - Fix: Add `?? defaultValue`

#### Medium Difficulty

1. **Implicit any types** (765 occurrences)
   - Requires analyzing code to determine correct types
   - Use `types/domain.d.ts` for common types
   - Consider creating interface files per feature

2. **Type assignment mismatch** (428 occurrences)
   - Often caused by incorrect prop types
   - May require updating interface definitions

#### Complex Fixes

1. **Module not found** (122 occurrences)
   - Check import paths
   - Add missing `@types/*` packages
   - Update tsconfig paths if needed

---

### Strategy 3: Module Priority Fixing

Fix modules based on importance and stability requirements.

```
Priority 1 - Core Infrastructure (Fix First)
├── server/repositories/     ✅ Mostly fixed
├── server/services/
├── server/database/
└── server/middleware/

Priority 2 - Main Features (Fix Second)
├── src/features/chat/
├── src/hooks/
└── src/utils/

Priority 3 - Supporting Features (Fix Third)
├── src/features/settings/
├── src/features/git/
├── src/features/taskmaster/
└── src/components/

Priority 4 - Secondary (Fix Last)
├── src/components/sidebar/
├── src/components/git/
└── Other components
```

---

## Recommended Execution Order

### Phase 1: ESLint Errors (1-2 days)

1. Run `npm run lint:fix` to auto-fix what's possible
2. Manually fix remaining 146 errors:
   - Replace `{}` with proper types or `Record<string, unknown>`
   - Remove useless try-catch blocks
   - Fix empty blocks with comments or logic
   - Convert namespaces to ES modules

**Goal**: Zero ESLint errors, clean pre-commit hooks

### Phase 2: Top 10 Hotspot Files (1-2 weeks)

Fix one file at a time with individual commits:

```bash
# Example workflow
1. Pick file: src/hooks/useProjects.ts
2. Run: npx tsc --noEmit 2>&1 | grep useProjects
3. Fix errors systematically
4. Run: npm run check
5. Commit: git commit -m "fix(hooks): add types to useProjects"
```

**Goal**: Reduce errors by ~450 (20%)

### Phase 3: Batch Type Fixes (1 week)

1. Add optional chaining across codebase
2. Add nullish coalescing where needed
3. Create shared type definitions for common patterns

**Goal**: Reduce errors by ~300 (15%)

### Phase 4: Remaining Files (Ongoing)

Continue fixing files in priority order during regular development.

**Goal**: Zero TypeScript errors

---

## Common Fix Patterns

### Pattern 1: Implicit Any Parameters

```typescript
// Before
function handleClick(event) { ... }

// After
function handleClick(event: React.MouseEvent<HTMLButtonElement>) { ... }
```

### Pattern 2: Possibly Undefined

```typescript
// Before
const value = obj.property.nested;

// After
const value = obj?.property?.nested;
// or with default
const value = obj?.property?.nested ?? defaultValue;
```

### Pattern 3: Type Assignment

```typescript
// Before
const [state, setState] = useState({});

// After
interface MyState {
  field1: string;
  field2: number;
}
const [state, setState] = useState<MyState>({ field1: '', field2: 0 });
```

### Pattern 4: Empty Object Type

```typescript
// Before
function process(data: {}) { ... }

// After
function process(data: Record<string, unknown>) { ... }
// or with specific shape
function process(data: { id: string; name: string }) { ... }
```

### Pattern 5: Useless Try-Catch

```typescript
// Before
try {
  await doSomething();
} catch (error) {
  throw error;
}

// After
await doSomething();
// or with actual error handling
try {
  await doSomething();
} catch (error) {
  logger.error('Failed to do something', error);
  throw new CustomError('Operation failed', { cause: error });
}
```

---

## Progress Tracking

### Metrics to Track

| Metric            | Initial | Current | Target |
| ----------------- | ------- | ------- | ------ |
| TypeScript errors | 2270    | -       | 0      |
| ESLint errors     | 146     | -       | 0      |
| ESLint warnings   | 2265    | -       | <100   |
| Files with errors | ~150    | -       | 0      |

### Weekly Check Command

```bash
# Run this weekly to track progress
echo "=== TypeScript Errors ===" && npx tsc --noEmit 2>&1 | grep -c "error TS"
echo "=== ESLint Errors ===" && npm run lint 2>&1 | grep -c " error "
echo "=== ESLint Warnings ===" && npm run lint 2>&1 | grep -c " warning "
```

---

## References

- [TypeScript Error Codes](https://typescript.tv/errors/)
- [ESLint Rules](https://eslint.org/docs/rules/)
- [typescript-eslint Rules](https://typescript-eslint.io/rules/)
