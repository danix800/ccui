// server/harness/index.ts
// Unified Harness Engineering module entry point

export { harnessDb } from '@server/harness/database/harness-db';
export type {
  CreateFeatureListInput,
  UpdateFeatureInput,
} from '@server/harness/database/harness-db';
export { injectRolePrompt } from '@server/harness/role-injector';
export type { HarnessInjectionResult } from '@server/harness/role-injector';
export { default as createHarnessRouter } from '@server/harness/routes/harness';
export { HarnessWatchdog } from '@server/harness/watchdog';
