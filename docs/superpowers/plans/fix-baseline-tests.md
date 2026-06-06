# Plan: Fix 3 baseline test failures

Spec: `docs/superpowers/specs/fix-baseline-tests.md`

## Phase 0 — Reproduce failures (read-only)

Goal: confirm the two root-cause patterns in this worktree before patching.

### T0.1 Simulate "missing venv" for MCP test

Temporarily move `mcp-server/.venv/bin/python` symlink out of the way and run:

```
node --experimental-vm-modules node_modules/.bin/jest \
  server/__tests__/regressions/mcp-config-stale-mcp-json-override.test.ts
```

Expect: both tests FAIL with exact assertions from spec (`9999` and `undefined`).
Restore symlink afterward.

### T0.2 Simulate "server cwd in /tmp/" for binary test

Spawn the test server from inside `/private/tmp/ccui-cwd-repro/` (copy of repo or via TEST_CWD env). Or, more surgical: write a focused unit-style test that exercises the route logic with cwd-mocked.

Skip if too disruptive — root cause is already confirmed analytically. Move directly to fix.

## Phase 1 — Implement fixes

### T1.1 MCP test: stub-venv setup

File: `server/__tests__/regressions/mcp-config-stale-mcp-json-override.test.ts`

Add `beforeAll` / `afterAll`:

```ts
let venvStubCreatedAt: string[] = []; // dirs+file we created, leaf→root cleanup order
const venvPython = path.join(process.cwd(), 'mcp-server', '.venv', 'bin', 'python');
const mcpServerPy = path.join(process.cwd(), 'mcp-server', 'server.py');

beforeAll(() => {
  // server.py must exist for getClaudeCodeUIMcpConfig; it's tracked in git
  // so it always exists in any worktree. The venv is .gitignored — create stub.
  if (!fs.existsSync(venvPython)) {
    const venvBinDir = path.dirname(venvPython);
    const venvDir = path.dirname(venvBinDir);
    const mcpDir = path.dirname(venvDir);
    // Track each level we had to create, leaf-first, for clean rollback.
    for (const d of [mcpDir, venvDir, venvBinDir]) {
      if (!fs.existsSync(d)) {
        fs.mkdirSync(d);
        venvStubCreatedAt.push(d);
      }
    }
    fs.writeFileSync(venvPython, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    venvStubCreatedAt.push(venvPython);
  }
});

afterAll(() => {
  // Remove in reverse: file first, then dirs leaf→root.
  for (const p of venvStubCreatedAt.reverse()) {
    try {
      const stat = fs.statSync(p);
      if (stat.isDirectory()) fs.rmdirSync(p);
      else fs.unlinkSync(p);
    } catch {
      /* ignore — leftover from another test, harmless */
    }
  }
});
```

Notes:

- We only create dirs/files that didn't already exist; cleanup is strictly limited to those.
- `process.cwd()` is the test-runner's cwd which is the worktree root — same cwd `getClaudeCodeUIMcpConfig` will read.
- We do NOT touch `mcp-server/server.py` because it's always present in git.

### T1.2 Binary file test: use absolute path + verify content

File: `server/__tests__/files.test.ts:370-392`

Change:

```ts
.query({ path: 'binary.bin' })
```

To:

```ts
.query({ path: binaryPath })          // absolute path under projectRoot
```

Tighten assertions to actually verify binary content:

```ts
expect(response.status).toBe(200);
// supertest gives us a Buffer for application/octet-stream responses
const body = response.body as Buffer;
expect(Buffer.isBuffer(body)).toBe(true);
expect(body.equals(binaryContent)).toBe(true);
```

Why tighter: the original `[200, 403]` accept-either turned this test into a no-op for binary serving. With absolute path under projectRoot, status is deterministically 200 and we should verify the bytes match.

If supertest doesn't auto-buffer .bin responses, fall back to:

```ts
expect(response.status).toBe(200);
expect(Buffer.from(response.body).length).toBe(binaryContent.length);
```

(Confirm during implementation by running the test.)

## Phase 2 — Verify

### T2.1 Local verification

Run target tests:

```
node --experimental-vm-modules node_modules/.bin/jest \
  server/__tests__/files.test.ts \
  server/__tests__/regressions/mcp-config-stale-mcp-json-override.test.ts
```

Expect: 22 passed / 0 failed.

### T2.2 Hermeticity verification (venv-missing)

Temporarily move venv:

```
mv mcp-server/.venv/bin/python /tmp/python-bak
```

Run MCP tests; expect PASS (stub will be created).
Restore:

```
mv /tmp/python-bak mcp-server/.venv/bin/python
```

Verify no stub files left behind in `mcp-server/.venv/bin/`.

### T2.3 Full backend suite

```
npm run test:backend
```

Expect zero new failures vs baseline; any pre-existing flakes not introduced by us.

### T2.4 Quality gate

```
npm run check
```

Expect typecheck + lint + format all clean.

## Phase 3 — Commit & report

- Commit message: `fix(tests): make MCP + binary-file tests hermetic against environment`
- Body: link to spec, list 3 affected tests, describe the brittleness pattern, note product code untouched.
- Send progress reports to parent session at milestones; final report when all of Phase 2 passes.

## Risk register

| Risk                                                                      | Mitigation                                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Stub venv collides with parallel test run                                 | Tests serialized within file; cross-file mkdir is `if !exists` so safe; cleanup `try/catch` |
| `binaryPath` triggers different route path (404 vs 200) on some platforms | Verify in T2.1 / T2.2                                                                       |
| `supertest` body decoding for binary differs by Node version              | Use Buffer-safe assertion or fall back to length check                                      |
| Production code touched accidentally                                      | Only edit files under `server/__tests__/`                                                   |
