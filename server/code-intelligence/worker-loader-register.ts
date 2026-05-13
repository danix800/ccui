/**
 * Register the custom ESM loader hook via module.register().
 * Replaces the deprecated --loader CLI flag.
 */
import { register } from 'node:module';

register('./worker-loader.ts', import.meta.url);
