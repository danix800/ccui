---
kind: convention
status: accepted
owner: dingfei
created: 2026-02-10
updated: 2026-04-23
---

# TypeScript & Code Quality Improvement Plan

## Overview

This document outlines the plan to enhance code quality, maintainability, and developer experience in the Claude Code UI project through better TypeScript configuration, static analysis tools, and development workflows.

**Created**: 2026-02-10
**Updated**: 2026-04-23
**Status**: In Progress (Phase 3 Completed)

---

## Current State Analysis

### TypeScript Configuration (tsconfig.json)

Current configuration has strict mode enabled:

- `strict: true`
- `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`
- `noImplicitAny: true`, `noImplicitThis: true`

**However, these rules are not being effectively enforced.** Running `tsc --noEmit` reveals **3133 type errors**:

| Error Code | Count | Description                               |
| ---------- | ----- | ----------------------------------------- |
| TS7006     | 580   | Parameter implicitly has 'any' type       |
| TS2322     | 428   | Type assignment mismatch                  |
| TS2339     | 222   | Property does not exist                   |
| TS7031     | 185   | Binding element implicitly has 'any' type |
| TS2722     | 149   | Cannot invoke possibly undefined          |
| TS2554     | 125   | Wrong number of arguments                 |
| TS2307     | 122   | Cannot find module                        |
| TS18048    | 114   | Possibly undefined                        |
| TS2345     | 82    | Argument type mismatch                    |
| TS18046    | 46    | Possibly null                             |
| TS7053     | 36    | Element implicitly has 'any' type         |
| Others     | ~200  | Various other errors                      |

### Missing Configurations

- ~~**No ESLint configuration**~~ - ✅ Added `eslint.config.mjs`
- ~~**No Prettier configuration**~~ - ✅ Added `.prettierrc`
- ~~**No Git Hooks**~~ - ✅ Added Husky + lint-staged
- ~~**No CI/CD**~~ - ✅ Added `.github/workflows/ci.yml` (2026-04-23)
- ~~**Missing type definitions**~~ - ✅ Installed `@types/supertest`, `@types/better-sqlite3`, `@types/shell-quote`

---

## Improvement Plan

### Phase 1: High Priority (Immediate)

#### 1.1 Install Missing Type Definitions

```bash
npm install -D @types/supertest @types/better-sqlite3 @types/pngjs
```

**Impact**: Fixes ~10 TS7016 errors in test files

#### 1.2 Add ESLint Configuration

Create `eslint.config.mjs` with TypeScript and React support:

```js
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  }
);
```

**Dependencies**:

```bash
npm install -D eslint @eslint/js typescript-eslint eslint-plugin-react-hooks eslint-plugin-react-refresh
```

**Scripts to add to package.json**:

```json
{
  "scripts": {
    "lint": "eslint src server --ext .ts,.tsx",
    "lint:fix": "eslint src server --ext .ts,.tsx --fix"
  }
}
```

---

### Phase 2: Medium Priority (Week 1-2)

#### 2.1 Enhance tsconfig.json

Add additional strict checks:

```json
{
  "compilerOptions": {
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "useUnknownInCatchVariables": true
  }
}
```

**Note**: Enable these incrementally as existing code is fixed.

#### 2.2 Configure Git Hooks

Install and configure husky + lint-staged:

```bash
npm install -D husky lint-staged
npx husky init
```

Add to `package.json`:

```json
{
  "lint-staged": {
    "*.{ts,tsx}": ["eslint --fix"],
    "*.{js,jsx,ts,tsx,json,md}": "prettier --write"
  }
}
```

Create `.husky/pre-commit`:

```bash
npx lint-staged
```

#### 2.3 Add Prettier Configuration

Create `.prettierrc`:

```json
{
  "semi": true,
  "singleQuote": true,
  "tabWidth": 2,
  "trailingComma": "es5",
  "printWidth": 100
}
```

**Dependencies**:

```bash
npm install -D prettier
```

---

### Phase 3: Medium-Low Priority (Week 2-4)

#### 3.1 Add CI/CD Pipeline

Create `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main, feature/*]
  pull_request:
    branches: [main]

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run test
```

#### 3.2 Incremental Type Error Resolution

Create a separate strict config for new/refactored code:

`tsconfig.strict.json`:

```json
{
  "extends": "./tsconfig.json",
  "include": ["server/repositories/**/*", "server/services/**/*", "src/features/**/*"]
}
```

Add script:

```json
{
  "scripts": {
    "typecheck:strict": "tsc --noEmit -p tsconfig.strict.json"
  }
}
```

---

### Phase 4: Low Priority (Ongoing)

#### 4.1 Gradual Type Error Fixes

Prioritize fixing errors by module importance:

1. **Core modules first**:
   - `server/repositories/`
   - `server/services/`
   - `server/database/`

2. **Shared utilities**:
   - `src/utils/`
   - `src/hooks/`

3. **Feature modules**:
   - `src/features/`
   - `src/components/`

#### 4.2 Documentation

- Add JSDoc comments to public APIs
- Create type documentation for domain models
- Document coding standards in CONTRIBUTING.md

---

## Success Metrics

| Metric            | Initial | After Phase 1 | Target (Final) |
| ----------------- | ------- | ------------- | -------------- |
| TypeScript errors | 3133    | ~3123         | 0              |
| ESLint errors     | N/A     | 146           | 0              |
| ESLint warnings   | N/A     | 2265          | <100           |
| Missing @types    | 10      | 0             | 0              |
| Test coverage     | Unknown | Unknown       | >80%           |
| CI pipeline       | None    | None          | Full           |

---

## Implementation Tracking

### Completed

- [x] Initial analysis and documentation (2026-02-10)
- [x] Fixed syntax errors in repository files
- [x] Install @types/supertest, @types/better-sqlite3, @types/shell-quote
- [x] Add ESLint configuration (eslint.config.mjs)
- [x] Add lint scripts to package.json (lint, lint:fix, check)
- [x] Add Prettier configuration (.prettierrc, .prettierignore)
- [x] Add format scripts to package.json (format, format:check)
- [x] Integrate eslint-config-prettier to avoid conflicts
- [x] Configure Husky for Git hooks (.husky/pre-commit)
- [x] Configure lint-staged for pre-commit validation
- [x] Add CI/CD pipeline `.github/workflows/ci.yml` (2026-04-23)
- [x] Fix 6 failing test suites to enable CI gate (2026-04-23)

### In Progress

- Phase 4: Gradual type fixes

### Pending

- Phase 4: Gradual type fixes

---

## References

- [TypeScript Strict Mode](https://www.typescriptlang.org/tsconfig#strict)
- [ESLint + TypeScript](https://typescript-eslint.io/)
- [Husky Git Hooks](https://typicode.github.io/husky/)
- [lint-staged](https://github.com/lint-staged/lint-staged)
