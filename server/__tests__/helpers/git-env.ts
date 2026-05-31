/**
 * F-U1 (Sprint 4): re-export of the canonical implementation in
 * `server/utils/git-env.ts`. Kept here so existing test imports
 * (`@root/server/__tests__/helpers/git-env`) continue to work without
 * churn. The ESLint rule in `eslint.config.mjs` still recognises this
 * path as an acceptable import source.
 */
export { scrubbedGitEnv } from '@server/utils/git-env';
