/**
 * Performance regression test: bundle size baselines.
 *
 * Runs `vite build` and checks that the main JS bundle and total output
 * remain within acceptable size thresholds.
 *
 * Note: This test is slower (~30s) because it does a full production build.
 * It should be run as part of CI, not on every file save.
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { describe, expect, it, beforeAll } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const DIST = path.join(ROOT, 'dist');
const ASSETS = path.join(DIST, 'assets');

describe('Bundle size baselines', () => {
  beforeAll(() => {
    // Build only if dist doesn't exist (allow pre-built in CI)
    if (!fs.existsSync(ASSETS)) {
      execSync('npx vite build', {
        cwd: ROOT,
        stdio: 'pipe',
        timeout: 120_000,
      });
    }
  }, 150_000);

  it('main index JS bundle is under 1.5MB', () => {
    const files = fs.readdirSync(ASSETS);
    const indexJs = files.find((f) => f.startsWith('index-') && f.endsWith('.js'));
    expect(indexJs).toBeDefined();

    const stat = fs.statSync(path.join(ASSETS, indexJs!));
    const sizeMB = stat.size / (1024 * 1024);

    // Baseline: main bundle should be under 1.5MB after code splitting
    expect(sizeMB).toBeLessThan(1.5);
  });

  it('total bundle size is under 20MB', () => {
    let totalSize = 0;
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else {
          totalSize += fs.statSync(full).size;
        }
      }
    };
    walk(DIST);

    const totalMB = totalSize / (1024 * 1024);
    expect(totalMB).toBeLessThan(20);
  });
});
