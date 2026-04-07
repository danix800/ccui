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
      'coverage/**',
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

  // Frontend: no-console migration pending — keep off until src/ files are migrated
  {
    files: ['src/**/*.{ts,tsx}'],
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

  // Prettier config - must be last to override other formatting rules
  eslintConfigPrettier
);
