/**
 * F-U1 (Sprint 4): canonical scrubbedGitEnv implementation.
 *
 * Returns a copy of `process.env` with every `GIT_*` variable removed,
 * except a small set of safe defaults that are force-set:
 *   - `GIT_TERMINAL_PROMPT=0` suppresses interactive credential prompts.
 *   - `GIT_OPTIONAL_LOCKS=0` disables index/refs lockfile churn that
 *     would otherwise contend with concurrent harness sub-worktree spawns.
 *
 * Use this whenever spawning `git` from server-side TS to isolate the
 * spawn from leaked GIT_DIR / GIT_INDEX_FILE / GIT_WORK_TREE / committer
 * identity overrides — the Sprint 2 F-I4 incident nearly wiped README on
 * the real branch because a jest fixture inherited GIT_INDEX_FILE from
 * husky's pre-commit context. Sprint 3 F-N3 added an ESLint rule that
 * blocks any `child_process.spawn` of `git` in tests that does not pass
 * `env: scrubbedGitEnv()`. Sprint 4 F-U1 consolidates the previously
 * three-way duplicated implementation (helpers + routes + sub-worktree)
 * into this single canonical module.
 *
 * The optional `extra` parameter is merged in last so callers can layer
 * deterministic committer identity (GIT_AUTHOR_NAME / GIT_COMMITTER_EMAIL
 * etc.) on top — those are intentionally preserved.
 */
export function scrubbedGitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_')) continue;
    if (v !== undefined) out[k] = v;
  }
  out.GIT_TERMINAL_PROMPT = '0';
  out.GIT_OPTIONAL_LOCKS = '0';
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}
