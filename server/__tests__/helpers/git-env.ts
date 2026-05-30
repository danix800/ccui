/**
 * Returns process.env stripped of every GIT_* variable except GIT_TERMINAL_PROMPT=0.
 * Use this for every jest test that spawns `git` so husky-injected
 * GIT_INDEX_FILE / GIT_AUTHOR_NAME / GIT_WORK_TREE cannot bleed into the
 * test's git operations and mutate the surrounding repo
 * (Sprint 2 F-I4 incident: GIT_INDEX_FILE leak nearly wiped README).
 */
export function scrubbedGitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_')) continue;
    if (v !== undefined) out[k] = v;
  }
  out.GIT_TERMINAL_PROMPT = '0';
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}
