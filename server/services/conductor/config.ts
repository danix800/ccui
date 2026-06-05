// server/services/conductor/config.ts
//
// Conductor module re-exports the global config helper + type so call sites
// can `import { getConductorConfig } from '@server/services/conductor/config'`
// without reaching into knowledge-config directly.

export { getConductorConfig } from '@server/utils/knowledge-config';
export type { ConductorConfig } from '@server/utils/knowledge-config';
