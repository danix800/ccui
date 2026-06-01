import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { harnessDb } = await import('@server/harness/database/harness-db');

/**
 * Regression: MI-016 — getDependenciesByFeatureList only looked at
 * source/depends_on of type 'feature_item'. FL-level deps were invisible
 * in the UI Dependencies tab. UNION now covers FL-level rows too.
 */
describe('MI-016: getDependenciesByFeatureList covers FL-level deps', () => {
  it('returns FL-level dep when FL is the source', () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const flAId = `fl-a-mi016-${suffix}`;
    const flBId = `fl-b-mi016-${suffix}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-a-mi016',
      maxIterations: 3,
      features: [],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-b-mi016',
      maxIterations: 3,
      features: [],
    });
    const depId = `dep-mi016-${suffix}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'notify');

    const depsA = harnessDb.getDependenciesByFeatureList(flAId);
    expect(depsA.length).toBe(1);
    expect(depsA[0].sourceId).toBe(flAId);
    expect(depsA[0].dependsOnId).toBe(flBId);

    const depsB = harnessDb.getDependenciesByFeatureList(flBId);
    expect(depsB.length).toBe(1);
    expect(depsB[0].dependsOnId).toBe(flBId);
  });

  it('returns FL-level deps even when FL has zero items', () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const flAId = `fl-empty-mi016-${suffix}`;
    const flBId = `fl-other-mi016-${suffix}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-empty-mi016',
      maxIterations: 3,
      features: [],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-other-mi016',
      maxIterations: 3,
      features: [],
    });
    const depId = `dep-empty-mi016-${suffix}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'notify');
    expect(harnessDb.getDependenciesByFeatureList(flAId).length).toBe(1);
  });

  it('mixes FL-level and item-level deps without duplicates', () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const flAId = `fl-mix-mi016-${suffix}`;
    const flBId = `fl-mix-other-mi016-${suffix}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-mix-mi016',
      maxIterations: 3,
      features: [{ name: 'a1', acceptanceCriteria: 'a' }],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-mix-other-mi016',
      maxIterations: 3,
      features: [{ name: 'b1', acceptanceCriteria: 'a' }],
    });
    const itemA1 = harnessDb.getFeatureList(flAId)!.items[0];
    const itemB1 = harnessDb.getFeatureList(flBId)!.items[0];

    const itemDepId = `dep-item-mi016-${suffix}`;
    harnessDb.addDependency(
      itemDepId,
      'feature_item',
      itemA1.id,
      'feature_item',
      itemB1.id,
      'notify'
    );
    const flDepId = `dep-fl-mi016-${suffix}`;
    harnessDb.addDependency(flDepId, 'feature_list', flAId, 'feature_list', flBId, 'notify');

    const deps = harnessDb.getDependenciesByFeatureList(flAId);
    expect(deps.length).toBe(2);
    const ids = new Set(deps.map((d) => d.id));
    expect(ids.size).toBe(2); // no dupes
  });
});
