// server/services/stuck-signals/config.ts
//
// S4 — thin re-export so detectors / sink / index import from their own
// package. The actual definitions live in knowledge-config.ts to share the
// CONFIG_ITEMS / readValue / clamp machinery with S2 (extractor.*).

export { getStuckSignalsConfig, type StuckSignalsConfig } from '@server/utils/knowledge-config';
