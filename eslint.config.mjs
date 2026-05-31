import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import unusedImports from 'eslint-plugin-unused-imports';
import importPlugin from 'eslint-plugin-import';
import globals from 'globals';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
  // Global ignores
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '*.config.js',
      '*.config.mjs',
      'jest.globalSetup.js',
      'jest.globalTeardown.js',
      'mcp-server/**',
      'e2e/**',
      'nl-tests/**',
      'scripts/**',
      'public/**',
    ],
  },

  // Base ESLint recommended rules
  eslint.configs.recommended,

  // TypeScript recommended rules (without type checking for now to avoid overwhelming errors)
  ...tseslint.configs.recommended,

  // Frontend (React) specific configuration
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // React hooks rules
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',

      // React refresh (for HMR)
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },

  // Backend (Node.js) specific configuration
  {
    files: ['server/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2022,
      },
    },
  },

  // Shared TypeScript rules for all files
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'unused-imports': unusedImports,
      import: importPlugin,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
        },
      },
    },
    rules: {
      // TypeScript specific rules - start lenient, tighten over time
      '@typescript-eslint/no-explicit-any': 'warn', // Warn for now, error later
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-require-imports': 'off', // Allow require for compatibility

      // Consistent type imports (use `import type` for types)
      '@typescript-eslint/consistent-type-imports': [
        'warn',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports',
        },
      ],

      // Unused imports - auto-remove
      'unused-imports/no-unused-imports': 'error',

      // Import ordering and grouping
      'import/order': [
        'warn',
        {
          groups: [
            'builtin', // Node.js built-in modules
            'external', // npm packages
            'internal', // Project aliases (@/*)
            'parent', // Parent directory imports (../)
            'sibling', // Same directory imports (./)
            'index', // Index file imports
            'type', // Type imports
          ],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],

      // Prevent duplicate imports
      'import/no-duplicates': 'warn',

      // Enforce alias-based internal imports (no ./ or ../)
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['./*', '../*'],
              message:
                'Use alias imports (`@/`, `@server/`, `@shared/`, `@root/`) instead of relative paths.',
            },
          ],
        },
      ],

      // Guard dynamic imports as well (no relative import())
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportExpression[source.type='Literal'][source.value=/^\\.{1,2}\\//]",
          message:
            'Use alias imports (`@/`, `@server/`, `@shared/`, `@root/`) instead of relative paths.',
        },
      ],

      // Disable rules that conflict with TypeScript
      'no-undef': 'off', // TypeScript handles this
      'no-unused-vars': 'off', // Use @typescript-eslint/no-unused-vars instead

      // General code quality
      'no-console': ['error'], // Enforced: use createLogger() instead of raw console.*
      'prefer-const': 'warn',
      'no-var': 'error',
    },
  },

  // Frontend logger is the only src/ file allowed to use raw console.*
  {
    files: ['src/utils/logger.ts'],
    rules: {
      'no-console': 'off',
    },
  },

  // Test files configuration
  {
    files: ['**/__tests__/**/*.ts', '**/*.test.ts', '**/*.spec.ts'],
    languageOptions: {
      globals: {
        ...globals.jest,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off', // Allow any in tests
      'no-console': 'off', // Allow console in tests
    },
  },

  // Sprint 3 F-N3 / Sprint 4 F-U1: jest tests spawning `git` MUST pass
  // env: scrubbedGitEnv() so husky-injected GIT_INDEX_FILE / GIT_WORK_TREE /
  // GIT_AUTHOR_* cannot bleed into tmpdir git operations and mutate the outer
  // repo (Sprint 2 F-I4 incident: README nearly wiped on real branch).
  // Sprint 4 F-U1 consolidated the helper into `server/utils/git-env.ts`; the
  // legacy `server/__tests__/helpers/git-env.ts` re-exports from there so
  // existing test imports continue to work. Scoped to __tests__ only —
  // product code under server/ and src/ is exempt.
  {
    files: ['**/__tests__/**/*.{ts,js}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        // Keep the existing alias-imports guard from the shared TS rule block
        // alive inside the test scope too.
        {
          selector: "ImportExpression[source.type='Literal'][source.value=/^\\.{1,2}\\//]",
          message:
            'Use alias imports (`@/`, `@server/`, `@shared/`, `@root/`) instead of relative paths.',
        },
        {
          selector:
            "CallExpression[callee.name=/^(execFileSync|spawnSync|spawn)$/][arguments.0.value='git']:not(:has(Property[key.name='env']))",
          message:
            'Every git spawn must include env: scrubbedGitEnv() — import from `@server/utils/git-env` (canonical, Sprint 4 F-U1) or `@server/__tests__/helpers/git-env` (legacy re-export). See Sprint 3 F-N3.',
        },
      ],
    },
  },

  // Sprint 5: ban loopback HTTP self-calls from server/harness/ to
  // /api/internal/sessions/*. Use sessionOrchestrator from
  // '@server/services/session-orchestrator' instead. See
  // docs/superpowers/specs/2026-05-31-session-orchestrator-extraction-design.md.
  {
    files: ['server/harness/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        // Keep the existing alias-imports guard alive inside harness.
        {
          selector: "ImportExpression[source.type='Literal'][source.value=/^\\.{1,2}\\//]",
          message:
            'Use alias imports (`@/`, `@server/`, `@shared/`, `@root/`) instead of relative paths.',
        },
        {
          selector: "Literal[value=/http:\\/\\/localhost.*api\\/internal\\/sessions/]",
          message:
            'Loopback HTTP self-call to /api/internal/sessions/* is forbidden in server/harness/. Use `getSessionOrchestrator()` from @server/services/session-orchestrator instead.',
        },
        {
          // Catches `http://localhost:${PORT}/api/internal/sessions/...` (interpolated)
          // AND `http://localhost:3000/api/internal/sessions/...` (single-quasi backtick).
          // Two :has clauses can be satisfied by the same TemplateElement in the
          // single-quasi case, or by separate quasis in the interpolated case.
          selector:
            "TemplateLiteral:has(TemplateElement[value.raw=/http:\\/\\/localhost/]):has(TemplateElement[value.raw=/api\\/internal\\/sessions/])",
          message:
            'Loopback HTTP self-call to /api/internal/sessions/* is forbidden in server/harness/. Use `getSessionOrchestrator()` from @server/services/session-orchestrator instead.',
        },
      ],
    },
  },

  // Prettier config - must be last to override other formatting rules
  eslintConfigPrettier
);
