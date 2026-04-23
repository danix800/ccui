# Regression Tests

Every bug fix MUST include a regression test that:

1. Reproduces the original bug (test fails without fix)
2. Verifies the fix (test passes with fix)

## Naming Convention

`<module>-<issue-summary>.test.ts`

Examples:

- `session-flow.test.ts` — session navigation regressions
- `knowledge-search-empty-query.test.ts` — empty query crash

## Structure

Each test should document:

- What broke (describe block name)
- How to reproduce (test setup)
- Expected vs actual behavior (assertions)
