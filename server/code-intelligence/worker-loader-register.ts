/**
 * Register the custom ESM loader hook via module.register().
 * Replaces the deprecated --loader CLI flag.
 */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('./worker-loader.ts', pathToFileURL(import.meta.url));
