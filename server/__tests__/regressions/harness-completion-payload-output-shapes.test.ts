/**
 * Regression: `normalizeCompletionPayload` blind-cast `outputs` and
 * `knownIssues` to `string[]` without per-element validation. When a
 * Generator submitted `outputs: [{file, commit}, ...]` (real shape observed
 * from the muleteam-orval Generator app-99196fe4-4b4c-4ae9-ae68-4f659d124db8),
 * the bad shape persisted to the DB and crashed the React UI with
 * error #31 ("Objects are not valid as a React child").
 *
 * Fix: normalizer now coerces each element via shared/utils/harnessOutputs,
 * accepting string + {file, commit?, commits?} and JSON-stringifying any
 * other shape so the UI can always render.
 */
import { normalizeCompletionPayload } from '@server/harness/database/harness-db';

function norm(raw: unknown) {
  return normalizeCompletionPayload(raw as Record<string, unknown>);
}

describe('normalizeCompletionPayload — outputs/knownIssues element shapes', () => {
  it('keeps plain string outputs intact (legacy form)', () => {
    const out = norm({
      outputs: ['a.ts', 'b.ts'],
    });
    expect(out.outputs).toEqual(['a.ts', 'b.ts']);
  });

  it('preserves {file, commit} object outputs', () => {
    const out = norm({
      outputs: [
        { file: 'src/x.ts', commit: '5b5a0a4e9b' },
        { file: 'src/y.ts', commits: ['6cce417797', 'ef0e91ef9a'] },
      ],
    });
    expect(out.outputs).toEqual([
      { file: 'src/x.ts', commit: '5b5a0a4e9b' },
      { file: 'src/y.ts', commits: ['6cce417797', 'ef0e91ef9a'] },
    ]);
  });

  it('mixes strings and {file, commit} objects in a single array', () => {
    const out = norm({
      outputs: ['plain.ts', { file: 'with-commit.ts', commit: 'abc1234' }],
    });
    expect(out.outputs).toHaveLength(2);
    expect(out.outputs[0]).toBe('plain.ts');
    expect(out.outputs[1]).toEqual({ file: 'with-commit.ts', commit: 'abc1234' });
  });

  it('JSON-stringifies wholly unknown shapes instead of crashing later', () => {
    const out = norm({
      outputs: [{ random: 'shape', nested: { x: 1 } }, 42],
    });
    expect(out.outputs.every((o) => typeof o === 'string')).toBe(true);
    expect(out.outputs[0]).toContain('"random":"shape"');
    expect(out.outputs[1]).toBe('42');
  });

  it('falls back to `changedFiles` when `outputs` is missing', () => {
    const out = norm({
      changedFiles: ['legacy.ts', { file: 'newer.ts', commit: 'deadbee' }],
    });
    expect(out.outputs).toEqual(['legacy.ts', { file: 'newer.ts', commit: 'deadbee' }]);
  });

  it('coerces non-string knownIssues entries to strings', () => {
    const out = norm({
      knownIssues: ['ok', { severity: 'high', note: 'object form' }, 99],
    });
    expect(out.knownIssues).toHaveLength(3);
    expect(out.knownIssues[0]).toBe('ok');
    expect(out.knownIssues[1]).toContain('"severity":"high"');
    expect(out.knownIssues[2]).toBe('99');
  });

  it('round-trips the real muleteam-orval payload without throwing', () => {
    // Verbatim slice of rpt-6829f2815389 (2026-06-05 08:38:32) outputs.
    const real = {
      outputs: [
        {
          file: 'src/muleteam/docs/superpowers/handoffs/2026-06-05-muleteam-route-shapes.md',
          commit: '5b5a0a4e9b',
        },
        {
          file: 'src/muleteam/scripts/generate-openapi.ts',
          commits: [
            '5de93098ee',
            'ca3ca68cd3',
            'ef0e91ef9a',
            '53de4832fe',
            'a6ec4c7a0f',
            '05a138d9f9',
            'ae740e9f91',
            '11f7171f2f',
            '47d5c92871',
          ],
        },
        { file: 'src/muleteam/src/lib/schemas/responses.ts', commit: '6cce417797' },
        {
          file: 'src/muleteam/src/lib/schemas/index.ts',
          commits: ['6cce417797', 'ef0e91ef9a'],
        },
        { file: 'src/muleteam/scripts/check-openapi-coverage.sh', commit: '11f7171f2f' },
        { file: '.gitlab/muleteam.yml', commit: '9525b4547f' },
      ],
    };
    expect(() => norm(real)).not.toThrow();
    const out = norm(real);
    expect(out.outputs).toHaveLength(6);
  });
});
