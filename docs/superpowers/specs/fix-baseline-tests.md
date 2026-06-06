# Spec: Fix 3 baseline test failures (environment brittleness)

## Problem

After rebasing `feature/s6-triage-inbox` onto `main` in `/private/tmp/s6-rebase-exec-74772`, the upstream session reported **3 backend tests failing** matching the "main baseline":

```
server/__tests__/files.test.ts
  › GET /api/projects/:projectName/files/content
    › should serve binary file content                       FAIL

server/__tests__/regressions/mcp-config-stale-mcp-json-override.test.ts
  › loadMcpConfig — project .mcp.json must not override auto-injected claude-code-ui
    › auto-injected claude-code-ui (live URL from env) wins  FAIL
    › project .mcp.json can still ADD new (non-conflicting)  FAIL
```

MCP failure assertions:

```
Expected: "http://localhost:3000"
Received: "http://localhost:9999"   // test 1 — stale URL wins
Received: undefined                  // test 2 — no auto-injected entry at all
```

When I ran the same tests on the main worktree (`/Users/dingfei/Sources/claudecodeui`, HEAD = 3ce6cfd8): **22 passed / 0 failed**.

## Root cause analysis

### Failure 1+2: MCP tests

`server/claude-sdk/mcp-config.ts:getClaudeCodeUIMcpConfig()` checks whether `${cwd}/mcp-server/.venv/bin/python` exists. If it doesn't, it returns `null` and **the auto-injected `claude-code-ui` entry is never added**:

```ts
// mcp-config.ts:64-70
try {
  await fs.access(mcpServerPath);
  await fs.access(venvPythonPath); // ← fails in fresh worktrees
} catch {
  log.debug('claude-code-ui MCP server not found, skipping auto-injection');
  return null;
}
```

In `/private/tmp/s6-rebase-exec-74772/` the venv is missing (it is not in git; only created via `npm install` post-checkout, which the rebase exec worktree never ran). Consequence:

- `mcpServers` starts empty.
- Project `.mcp.json` (test fixture in `tmpDir`) is loaded second; its STALE entry `claude-code-ui` → `http://localhost:9999` becomes the only `claude-code-ui` entry.
- Assertion `expect(servers['claude-code-ui'].env.CLAUDE_CODE_UI_URL).toBe(LIVE_URL)` fails:
  - Test 1: receives `"http://localhost:9999"` (project STALE entry).
  - Test 2: receives `undefined` (no `claude-code-ui` in project .mcp.json fixture, no auto-injected, none present).

**The product fix in 7e802359 is correct and unchanged.** The regression test simply isn't hermetic against the venv-missing environment.

### Failure 3: Binary file test

`server/__tests__/files.test.ts:370` sends `path: 'binary.bin'` (relative) in the query. The route at `server/index/api-routes.ts:1516` does:

```ts
const resolved = path.resolve(filePath);            // resolves vs SERVER cwd
const allowedTempPaths = ['/tmp/', '/private/tmp/', ...];
const isInAllowedTemp = allowedTempPaths.some((p) => resolved.startsWith(p));
if (!isInProjectRoot && !isInAllowedTemp) {
  return res.status(403).json(...);
}
// ... fs.access(resolved) → 404 if missing
```

Two scenarios:

| Server cwd                            | `path.resolve('binary.bin')`                   | `isInAllowedTemp` | `fs.access` | Status     |
| ------------------------------------- | ---------------------------------------------- | ----------------- | ----------- | ---------- |
| `/Users/dingfei/Sources/claudecodeui` | `/Users/.../claudecodeui/binary.bin`           | false             | (skipped)   | **403** ✅ |
| `/private/tmp/s6-rebase-exec-74772`   | `/private/tmp/s6-rebase-exec-74772/binary.bin` | **true**          | **ENOENT**  | **404** ❌ |

The test asserts `[200, 403]` — accidentally passes in the first env (always 403), fails in `/tmp/`-rooted envs (404). It never actually exercises the 200 path because the relative path never resolves to the file the test wrote.

The test is **also semantically broken**: it does not actually test "serve binary file content" — it only tests the permission rejection path.

## Fix scope

Two test-level fixes that make the tests hermetic without changing production code.

### Fix A — MCP regression test

Ensure `mcp-server/.venv/bin/python` exists for the test by:

- Detecting missing stub.
- Creating a stub Python shim file in `beforeAll`.
- Cleaning up only files/dirs we created in `afterAll`.

This preserves the test's intent: exercise the REAL `getClaudeCodeUIMcpConfig` + `loadMcpConfig` precedence logic.

### Fix B — Binary file test

Change `.query({ path: 'binary.bin' })` to use the ABSOLUTE binary path (`binaryPath`), so the route's path resolution finds the file the test actually wrote. Then assert `200` and verify the binary body content.

This converts an accidental no-op into a real test of binary content serving.

## Out of scope

- Fixing the `path.resolve(filePath)` route bug (relative paths against cwd instead of projectRoot) — pre-existing; not what was reported; would be a product behavior change.
- Re-running tests in `/private/tmp/s6-rebase-exec-74772` (user instructed not to touch it).
- Any change to `server/claude-sdk/mcp-config.ts` production code (the 7e802359 fix is correct).

## Acceptance criteria

- AC-1: Both tests in `mcp-config-stale-mcp-json-override.test.ts` PASS in any worktree, including one without `mcp-server/.venv/`.
- AC-2: The binary file test in `files.test.ts` PASSES regardless of test-server cwd (verified by chdir-into-`/tmp` simulation).
- AC-3: Stub venv files created during tests are cleaned up; no leftover files in repo.
- AC-4: Full backend test suite passes with 0 regressions vs current main.
- AC-5: `npm run check` passes (typecheck + lint + format).
