# sub-worktree/create 401 Investigation

> Sprint 4 F-INV1 deliverable. Investigation only — fix deferred to Sprint 5.

## TL;DR

The reported 401 from `POST /api/internal/harness/sub-worktree/create` **does
not reproduce on the current dev server** (commit `e1d7ef4`, branch
`feature/pge-v2-upgrade`, port 3001). All three variants tested — well-formed
loopback request, request with bogus `Authorization` header, request without
`Content-Type` — return **400 / 200**, never 401. The endpoint is gated by
the same `localhostOrAuthenticated` middleware as `sessions/create` (the
control), so the auth chain is symmetric and well-behaved when the request
truly originates from 127.0.0.1 / ::1.

The Sprint 3 design memo's claim ("sub-worktree/create returns 401") is
therefore **either stale or context-specific**. The most plausible
context-specific cause is `req.ip` resolving to something other than the
three accepted loopback strings (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`)
when the request crosses a proxy or when Express trust-proxy is misconfigured
— in which case the request falls through to `authenticateToken`, and an
MCP client without `CLAUDE_CODE_UI_TOKEN` set will indeed see 401.

Recommended next step: capture the real 401 in the wild (server log + offending
client's actual `req.ip`) before committing to a fix. Three candidate fixes are
documented below for when that evidence arrives.

---

## Symptom (as reported)

Per Sprint 4 design (`docs/superpowers/specs/2026-05-31-pge-ux-sprint4-design.md`
§ F-INV1) and Sprint 3 retrospective:

> Sprint 3 实战发现 `POST /api/internal/harness/sub-worktree/create` 返回 401。
> F-I2-2 现在能跑是因为生产代码走另一条路径（new_generator MCP 工具 → Python
> create_generator → harness POST 与 sessions/create 同一 endpoint），但
> sub-worktree/create 的 HTTP 接口本身鉴权链有问题。

Note the report does not include the actual response body, request headers,
or the originating IP, which limits root-cause certainty.

## Reproduction attempted (2026-05-31)

Dev server state (from `.claude-code-ui/dev-server.json`):

```
port:       3001
commitSha:  e1d7ef4
worktree:   pge-v2-upgrade
mode:       development
pid:        79088
```

Worktree HEAD at investigation time: `a2fdcc63` (one commit ahead of the
running server; sub-worktree route source unchanged between the two).

### Variant 1 — well-formed loopback POST

```bash
curl -i -X POST "http://localhost:3001/api/internal/harness/sub-worktree/create" \
  -H "Content-Type: application/json" \
  -d '{"generatorSessionId":"app-test-401","featureListId":"fl-test","baseRef":"HEAD"}'
```

Actual response:

```
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Content-Length: 141

{"success":true,"data":{
  "subPath":"/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade/.subs/g-test-401",
  "subBranch":"g-test-401"
}}
```

(Test sub-worktree and branch were cleaned up afterwards.)

### Variant 2 — empty JSON body

```bash
curl -i -X POST "http://127.0.0.1:3001/api/internal/harness/sub-worktree/create" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Actual response: `HTTP/1.1 400 Bad Request` with body
`{"error":"generatorSessionId required"}` — exactly what the route's input
validation expects (`server/harness/routes/harness.ts:1825-1827`). No 401.

### Variant 3 — bogus Authorization header (forces auth path)

```bash
curl -i -X POST "http://127.0.0.1:3001/api/internal/harness/sub-worktree/create" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer invalidtoken" \
  -d '{"generatorSessionId":"app-test2"}'
```

Actual response: `HTTP/1.1 200 OK` (sub created, then cleaned up).
The loopback short-circuit fires **before** the JWT verifier even sees the
Authorization header — so a wrong header on a localhost request is ignored,
not a 401 trigger.

### Control — sessions/create

```bash
curl -i -X POST "http://localhost:3001/api/internal/sessions/create" \
  -H "Content-Type: application/json" \
  -d '{"projectPath":"/tmp/test","message":"x"}'
```

Actual response: `HTTP/1.1 200 OK`, returns `requestId` + `appSessionId`.
Identical guard, identical outcome.

### Server log spot-check

`.claude-code-ui/server.log` shows **no 401** ever logged for the
`/api/internal/harness/sub-worktree/create` path. Only `[INFO]
[sub-worktree] sub-worktree created: …` lines from successful F-I2-2 runs.
The four most recent successful creations all happened at the time the
controlling MCP `new_generator` calls were issued.

## Auth chain trace

### Express mount order (`server/index/api-routes.ts:545-557`)

```ts
// Mount Internal MCP API Routes (localhost only, no auth required)
// IMPORTANT: Must be defined BEFORE validateApiKey middleware
const internalApiRouter = internalApiRoutes({ ... });
app.use('/api/internal', internalApiRouter);

// Debug routes (development only, no auth)
app.use('/api/debug', debugRoutes);

// Optional API key validation (if configured)
app.use('/api', validateApiKey);
```

`/api/internal/*` is mounted **before** `validateApiKey`, so the global
`x-api-key` gate (which would return 401 — see `server/middleware/auth.ts:35`)
never runs against internal routes. The 401s defined elsewhere in `auth.ts`
are only reachable via `authenticateToken`.

### Internal router auth helper (`server/routes/internal/index.ts:36-49`)

```ts
const isLocalhost = (req: Request): boolean => {
  const ip = req.ip || req.connection.remoteAddress;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
};

const localhostOrAuthenticated = (req: Request, res: Response, next: NextFunction): void => {
  if (isLocalhost(req)) {
    return next();
  }
  void authenticateToken(req, res, next);
};

const authDeps = { ...dependencies, localhostOnly: localhostOrAuthenticated };
```

Every internal sub-router (harness, sessions, knowledge, …) receives this
**same** middleware via `authDeps.localhostOnly`. The name is misleading —
it actually permits authenticated non-loopback requests as well.

### sub-worktree/create middleware stack

(`server/harness/routes/harness.ts:1818-1841`)

```ts
router.post(
  '/harness/sub-worktree/create',
  localhostOnly,           // ← localhostOrAuthenticated
  express.json(),
  async (req: Request, res: Response) => { ... }
);
```

### sessions/create middleware stack

Mounted via the same `createSessionsRouter(authDeps)` factory in
`server/routes/internal/index.ts:53`, with the identical `localhostOnly`
binding. No structural difference from the harness sub-router.

### Difference

**None at the middleware layer.** Routes registered later than 1818 are not
shadowed by any earlier `router.use()` with a conflicting prefix — there
is no `router.use('/harness/sub-worktree', …)` anywhere in the file. The
401 cannot originate from the route table itself when the caller is on
loopback.

## Server bind

`server/index/server-lifecycle.ts:88` binds `0.0.0.0:<PORT>`, so the
server accepts both loopback and LAN connections. A LAN client without a
valid JWT would hit `authenticateToken` and receive
`401 {"error":"Access denied. No token provided."}` — this is the
**only** 401 the endpoint can plausibly emit.

## Root cause hypothesis

Given the above:

1. **Direct loopback calls work.** Both via `curl localhost` and `curl
127.0.0.1`, the endpoint returns 400/200 as expected. The
   `localhostOrAuthenticated` short-circuit fires on `req.ip === '::1'`
   or `'127.0.0.1'`.
2. **The MCP client path (`mcp-server/server.py:56`) uses
   `CLAUDE_CODE_UI_URL=http://localhost:3001` by default** and on a
   single-host install resolves to a loopback connection. No 401.
3. **The 401 reported in Sprint 3 most likely originated from a
   non-loopback context** — for example:
   - The MCP server running in a container / VM and the dev server on the
     host, where `req.ip` becomes the bridge IP (`172.17.0.1` etc.) and
     `localhostOrAuthenticated` falls through to `authenticateToken`,
     which sees no Bearer token (the MCP `AUTH_TOKEN` env var is empty by
     default — see `mcp-server/server.py:60`).
   - A misconfigured `trust proxy` chain (currently **no** `app.set('trust
proxy', …)` exists in `server/index/*.ts`, so Express reports the
     immediate socket peer as `req.ip`; any reverse-proxy hop would mask
     the real loopback origin).
   - `CLAUDE_CODE_UI_URL` overridden to an IPv4 address that does not
     match `127.0.0.1` (e.g. `192.168.x.y`).
4. **Why was `sessions/create` reported as working under the same
   conditions?** It is structurally identical, so either (a) the working
   call also came from a different context than the failing one, or (b)
   the Sprint 3 observation was a single-data-point coincidence — the
   designer saw the harness fall back to "Generator will run in main
   worktree" and inferred 401 without inspecting the actual HTTP code
   (the error path in `mcp-server/harness_tools.py:2622-2625` reports
   `Sub-worktree: FAILED (HTTP <code>)` for **any** non-200, including
   network refusal that surfaces via the `except` branch a few lines below).

The cheapest way to confirm (4): instrument the MCP `create_generator`
flow to log `sw_resp.status_code` and `sw_resp.headers` when ≠ 200, and
wait for it to recur.

## Candidate fixes

### Option A — make `isLocalhost` honor `X-Forwarded-For` / `trust proxy`

**Change:**

- `server/index/server-lifecycle.ts` (or wherever the Express app is
  created): add `app.set('trust proxy', 'loopback')` so `req.ip` reflects
  the X-Forwarded-For chain when the request enters through a local
  reverse proxy.
- Optionally expand `isLocalhost` in
  `server/routes/internal/index.ts:36-39` to additionally accept the
  resolved hostnames from a small allowlist (`localhost.localdomain`,
  `host.docker.internal`).

**Effort:** XS.
**Risk:** low — `trust proxy: 'loopback'` is the safest setting; only
the loopback addresses themselves are trusted. Won't help if the MCP
process is genuinely on a different host.

### Option B — introduce an explicit internal shared secret

**Change:**

- Generate a per-process secret on server boot (already do? — verify in
  `server/index/`). Expose it to local MCP clients via a known path
  (e.g. write to `.claude-code-ui/internal-secret`).
- Update `localhostOrAuthenticated` in
  `server/routes/internal/index.ts:42-47` to also accept requests
  bearing `x-ccui-internal: <secret>` header.
- Update `mcp-server/server.py:68-72` `get_headers()` to read the
  secret from that file and attach the header.

**Effort:** S.
**Risk:** medium — adds a new on-disk secret (file permissions matter),
new failure mode if file missing, but eliminates IP-based ambiguity
entirely and works for cross-host MCP. This is the most robust option.

### Option C — make MCP `create_generator` fall back to MCP-server-side

sub-worktree creation when the HTTP path fails

**Change:**

- In `mcp-server/harness_tools.py:2604-2630`, on non-200 from
  `sub-worktree/create`, attempt to perform the equivalent
  `git worktree add` from the MCP process directly (using
  `resolved_project_path` as the main workdir) and persist the resulting
  path via a separate authenticated route (which already works via
  Bearer token).
- Leaves the HTTP 401 unfixed but routes around it.

**Effort:** M.
**Risk:** medium-high — duplicates the sub-worktree logic across two
processes, complicates cleanup (who owns the `git worktree remove`?),
and silently masks the original auth bug. Use only if A and B are both
infeasible.

## Recommendation

**Defer the fix until a real 401 is captured in the server log**, then
revisit. If/when it does recur, **start with Option A** — it costs almost
nothing, addresses the most common cause (proxy-induced `req.ip`
divergence), and leaves Option B available if the issue persists. Reach
for Option B only when the MCP client runs on a different host than the
dev server; Option C should be a last resort.

In the meantime, two zero-risk improvements would speed up the next
investigation:

1. Log the offending `req.ip` and a hash of the Authorization header
   from `authenticateToken` failure path
   (`server/middleware/auth.ts:73-74`) so the next 401 leaves a
   forensic trail.
2. In `mcp-server/harness_tools.py:2622-2625`, include `sw_resp.text`
   (truncated) in the `Sub-worktree: FAILED` note so we see the actual
   server error body, not just the status code.

Both are out of scope for Sprint 4 per design (`不修 401，只调查`); record
them in Sprint 5 backlog under `INV1-fix`.

---

## Sprint 5 closure note

The Sprint 4 backlog item _"routes/harness.ts port hardcode (`process.env.PORT || '3456'`)"_ was resolved by the
[Session Orchestrator extraction](./2026-05-31-session-orchestrator-extraction-design.md). All four loopback fetch
callsites in `server/harness/` were replaced with in-process calls to the
new `sessionOrchestrator` singleton. The port-hardcode root cause no
longer applies; the 401 investigation's recommendation for fixing the
port-resolution path is therefore moot.

The remaining 401-investigation findings (auth-chain analysis for
`POST /api/internal/harness/sub-worktree/create`) are independent and
remain a Sprint backlog item.
