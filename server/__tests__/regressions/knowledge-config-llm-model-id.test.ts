/**
 * Regression test: knowledge injection.llm_model enum must not list stale
 * dated model IDs that the upstream API rejects.
 *
 * Background:
 *   `claude-sonnet-4-6-20250514` returns HTTP 503 `model_not_found` from
 *   the configured Anthropic-compatible endpoint, while the dateless
 *   `claude-sonnet-4-6` succeeds. The 4.6-series Opus and Sonnet drop the
 *   date suffix; only Haiku 4.5 keeps `-20251001`.
 *
 *   The enum in knowledge-config.ts previously offered the dated ID, so
 *   selecting "Claude Sonnet 4.6" in the UI persisted a bad value into
 *   `knowledge_config` and caused repeated 503s from the knowledge LLM
 *   selector and the suggestion generator.
 *
 * This test guards the enum shape so we never re-introduce a dated 4.6 ID.
 */
import { CONFIG_ITEMS } from '@server/utils/knowledge-config';

describe('knowledge_config injection.llm_model enum', () => {
  const def = CONFIG_ITEMS.find((item) => item.key === 'injection.llm_model');

  it('exposes an enum definition for injection.llm_model', () => {
    expect(def).toBeDefined();
    expect(def!.type).toBe('enum');
    expect(Array.isArray(def!.enumOptions)).toBe(true);
    expect(def!.enumOptions!.length).toBeGreaterThan(0);
  });

  it('does not list any 4.6-series model with a date suffix', () => {
    const offenders = def!.enumOptions!.filter((opt) =>
      /^claude-(?:opus|sonnet)-4-6-\d{8}$/.test(opt.value)
    );
    expect(offenders).toEqual([]);
  });

  it('uses dateless IDs for Claude Opus/Sonnet 4.6 options', () => {
    for (const opt of def!.enumOptions!) {
      if (/claude-(?:opus|sonnet)-4-6/.test(opt.value)) {
        expect(opt.value).not.toMatch(/-\d{8}$/);
      }
    }
  });

  it('includes the known-good Sonnet 4.6 and Haiku 4.5 IDs', () => {
    const values = def!.enumOptions!.map((opt) => opt.value);
    expect(values).toContain('claude-sonnet-4-6');
    expect(values).toContain('claude-haiku-4-5-20251001');
  });
});
