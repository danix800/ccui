# Claude Code UI - Project Guidelines

## Project Overview

Claude Code UI is a web-based interface for Claude Code CLI, enabling multi-session management, AI-driven orchestration, and parallel development workflows.

## Tech Stack

- **Frontend**: React 18 + Vite + TailwindCSS
- **Backend**: Node.js + Express + WebSocket
- **Database**: SQLite (better-sqlite3)
- **AI Integration**: @anthropic-ai/claude-agent-sdk

## Development Commands

```bash
npm run dev        # Start dev server (auto port allocation)
npm run dev:start  # Same as above
npm run dev:stop   # Stop dev server
npm run dev:status # Show server status
npm run build      # Build for production
npm run start      # Build and start production server
```

### Worktree Commands

```bash
npm run worktree:create <name>    # Create worktree + install deps
npm run worktree:list             # List all worktrees
npm run worktree:remove <name>    # Remove a worktree
```

### Logging

Server logs output to stdout only. To save logs to file for debugging:

```bash
# Run in foreground with log file
npm run dev:start 2>&1 | tee logs/server.log

# Run in background with log file
npm run dev:start > logs/server.log 2>&1 &
```

Log levels (4 levels, ordered by severity):

- `[DEBUG]` - Diagnostic tracing, cache hits/misses, data flow
- `[INFO] ` - Notable events, lifecycle, success
- `[WARN] ` - Recoverable issues, deprecations
- `[ERROR]` - Failures, exceptions

Runtime filtering via environment variables:

```bash
LOG_LEVEL=warn npm run dev:start        # Only warn/error output
LOG_LEVEL=debug npm run dev:start       # All output (default in dev)
LOG_MODULES=ws-*,entry-cache npm run dev:start  # Filter by module (glob)
```

---

## Worktree Parallel Development Guidelines

This project supports multiple git worktrees for parallel development. Each worktree can run its own dev server on different ports.

**IMPORTANT**: `.worktrees/` is already configured in `.gitignore`. Do NOT run `git check-ignore` to verify - it returns false for non-existent paths, which is misleading. Trust this configuration.

### Directory Structure

```
project-root/
├── .worktrees/           # Git worktrees directory (gitignored)
│   ├── feature-auth/     # Worktree for auth feature
│   └── fix-bug-123/      # Worktree for bug fix
├── .dev-server.json      # Current worktree's server state (gitignored)
└── .claude-code-ui/      # Project-level AI Master config (gitignored)
```

### Creating a Worktree (Recommended)

Use the automated script:

```bash
npm run worktree:create fix-bug-123
# This will:
# 1. Create .worktrees/fix-bug-123
# 2. Create branch feature/fix-bug-123
# 3. Run npm install
# 4. Show next steps

cd .worktrees/fix-bug-123
npm run dev
```

### Creating a Worktree (Manual)

```bash
mkdir -p .worktrees
git worktree add .worktrees/feature-name -b feature/feature-name
cd .worktrees/feature-name
npm install
npm run dev
```

### Removing a Worktree

**WARNING for AI sessions**: If your Claude Code session is running FROM WITHIN the worktree directory, you MUST switch to the main project directory BEFORE removing the worktree. Otherwise, your working directory will be deleted and subsequent commands will fail with "path does not exist" errors.

```bash
# 1. Stop dev server while still in the worktree
npm run dev:stop

# 2. Switch to main project directory (use absolute path!)
cd /path/to/main/project

# 3. Remove worktree and branch
npm run worktree:remove <name>
git branch -d feature/<name>
```

### Merging Worktree Back to Main

**IMPORTANT**: Use rebase to maintain linear history. Do NOT use regular merge.

**⚠️ WARNING**: Rebase can silently drop code when resolving conflicts in shared files. Always verify the diff after rebase before merging. See "Step 5" in the orchestration workflow for the mandatory verification checklist.

```bash
# 1. In the worktree, rebase onto latest main
cd .worktrees/<name>
git rebase main

# 2. VERIFY: Check for unexpected changes (see Step 5 for full checklist)
git diff main..HEAD --stat
git diff main..HEAD --diff-filter=D --name-only

# 3. Go back to main directory
cd ../..  # or the main project root

# 4. Fast-forward merge (will fail if not rebased)
git merge --ff-only feature/<name>

# 5. Clean up worktree and branch
npm run worktree:remove <name>
git branch -d feature/<name>
```

**Why rebase?** Regular `git merge` creates unnecessary merge commits that make the history look forked even when it's actually linear. Using `rebase` + `--ff-only` keeps the git history clean and readable.

### Server State File

Each worktree maintains a `.dev-server.json` file containing:

```json
{
  "server": {
    "pid": 12345,
    "port": 3001,
    "startedAt": "2026-01-28T10:30:00Z",
    "worktree": "feature-auth"
  },
  "client": {
    "pid": 12346,
    "port": 5174
  }
}
```

**Always read this file before any server operation.**

---

## CRITICAL: Self-Development Orchestration Workflow

**⚠️ MANDATORY**: When you receive a development task (feature, bugfix, refactoring) that involves code changes, you MUST NOT directly edit code in the main worktree. Instead, follow this workflow to create an isolated worktree and delegate the actual implementation to a new session.

**You are an orchestrator, not an implementer.** Your job is to:

1. Create a worktree
2. Register it as a project
3. Spawn a development session in the worktree
4. Report back

**NEVER** directly run `Edit`, `Write`, or modify source files (`.ts`, `.tsx`, `.js`, `.jsx`, `.css`, `.json` under `src/` or `server/`) in the main worktree for development tasks.

### When This Workflow Does NOT Apply

- The task is purely research/exploration (just answer directly)
- The task is editing documentation or configuration files only (e.g., `AGENT.md`, `CLAUDE.md`)

### Steps

**Step 1: Create a Worktree**

```bash
npm run worktree:create <feature-name>
# Use a descriptive name: "move-split-to-fab", "fix-session-bug", "refactor-api"
```

Wait for completion and verify:

```bash
ls -la .worktrees/<feature-name>
# MUST see the directory before proceeding
```

**Step 2: Add Worktree as Project**

Use the `add_project` MCP tool to register the worktree:

```javascript
add_project({
  project_path: '/Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>',
});
```

If `add_project` fails:

1. DO NOT skip to an alternative approach
2. Verify the worktree directory actually exists
3. Investigate the real cause before retrying

**Step 3: Create Development Session in Worktree**

Use the `create_session` MCP tool to create a session in the **worktree** (NOT the main project):

```javascript
create_session({
  project_path: '/Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>',
  initial_message: `## Goal
[Task description]

## Scope
[Files to modify]

## Acceptance Criteria
[Specific outcomes]

## Verification
[How to test — e.g., npm run check]

## Important Notes
- You are working in a worktree, not the main project
- Run \`npm run dev\` if you need to test the UI
- When done, commit your changes`,
  model: 'claude-opus-4-6',
  permission_mode: 'bypass_all',
  // Optional: pass parent info if you need the child to reply when done
  // parent_session_id: '{your app-session-id from <session-context>}',
  // parent_project_path: '{your project-path from <session-context>}',
});
```

**Step 4: Report Back**

After creating the session, report status to the user (or AI Master if delegated):

```
"I've set up an isolated worktree and created a development session:
- Worktree: .worktrees/<feature-name>
- Branch: feature/<feature-name>
- Session created in worktree project

Check the UI for progress."
```

**DO NOT** include merge commands in the report or proceed to merge. Wait for the user to review the work and explicitly approve merging.

**Step 5: Merge and Cleanup (Only After Explicit User Approval)**

**⚠️ MANDATORY**: You MUST NOT merge a worktree branch into main or delete a worktree until the user has **explicitly confirmed** they want to merge. "The child session reported completion" is NOT approval. You must wait for a clear message from the user such as "merge it", "looks good, merge", "合并吧", etc.

Once the user explicitly approves:

```bash
# 1. Rebase onto latest main
cd .worktrees/<feature-name> && git rebase main

# 2. MANDATORY: Verify rebase didn't delete unrelated code
#    Check for unexpected file deletions or unrelated changes
git diff main..HEAD --stat
#    Review the diff carefully:
#    - Files that should NOT be in the diff (unrelated to the feature) indicate a bad rebase
#    - Deleted files that were NOT part of the feature indicate code loss
#    - Large deletions in shared files (e.g., ChatInterface.tsx) need line-by-line review

# 3. MANDATORY: Check that no files were accidentally deleted
git diff main..HEAD --diff-filter=D --name-only
#    If ANY deleted file is NOT part of the feature's intended changes, STOP and fix.
#    Common cause: rebase conflict resolved by taking the branch version, losing main's new code.

# 4. Fast-forward merge (will fail if not rebased)
cd ../.. && git merge --ff-only feature/<feature-name>

# 5. Clean up worktree and branch
npm run worktree:remove <feature-name>
git branch -d feature/<feature-name>
```

**⚠️ CRITICAL: Rebase Verification Rules**

Rebase conflicts in shared files (especially large files like `ChatInterface.tsx`) are the #1 cause of feature loss. When a child session resolves conflicts, it may drop code added to main after the branch was created.

**Before merging, you MUST verify:**

1. **`git diff main..HEAD --stat`** — every file in the diff must be related to the feature
2. **`git diff main..HEAD --diff-filter=D --name-only`** — no unexpected file deletions
3. **If suspicious**: run `git diff main..HEAD -- <shared-file>` and review that no unrelated code blocks were removed
4. **If the rebase deleted unrelated code**: do NOT merge. Instead:
   - `git rebase --abort` (if still in progress), or
   - Reset the branch and redo the rebase with correct conflict resolution
   - Or manually restore the missing code after merge

**Prohibited without explicit user approval:**

- `git merge` / `git rebase` into main
- `npm run worktree:remove`
- `git branch -d feature/<name>`

### Why This Workflow?

- Isolates development from the running Claude Code UI instance
- Allows parallel development of multiple features
- Prevents disruption to the main dev server
- Each worktree runs its own dev server on different ports

---

## CRITICAL: Process Management Rules

### PROHIBITED Operations

1. **NO bulk process killing**

   ```bash
   # NEVER use these commands:
   pkill node
   killall node
   kill $(pgrep -f 'server/index.js')
   kill $(pgrep -f 'vite')
   ```

2. **NO port guessing** - Always read actual port from `.dev-server.json`

3. **NO PID guessing** - Only operate on PIDs recorded in `.dev-server.json`

### REQUIRED Procedures

1. **Before any server operation**, run:

   ```bash
   npm run dev:status
   # or read .dev-server.json directly
   ```

2. **To stop server**, only use:

   ```bash
   npm run dev:stop
   ```

3. **To restart**, always stop first then start:
   ```bash
   npm run dev:stop
   npm run dev:start
   ```

### Why These Rules Matter

Multiple worktrees may be running dev servers simultaneously. Bulk operations like `pkill node` will kill processes in ALL worktrees, disrupting parallel development work.

---

## Logging Guidelines

All new code **must** use the structured logger. Raw `console.*` calls are forbidden and enforced by ESLint.

### Required Logging Points

Add logs at:

- **Module boundaries**: entry/exit of major operations
- **State transitions**: session start/stop, connection open/close, cache invalidation
- **Error paths**: every `catch` block must log the error
- **Data flow boundaries**: between services, between server and client

### How to Use

**Backend** (auto-derives module name from file path):

```typescript
import { createLogger } from '@server/utils/logger';
const log = createLogger(import.meta.url);

log.debug('cache check', { key, hit: true });
log.info('server started', { port });
log.warn('deprecated API called', { field });
log.error('failed to read JSONL', { err: error, filePath });
```

**Frontend** (manual module name):

```typescript
import { createLogger } from '@/utils/logger';
const log = createLogger('useSessionLoader');

log.debug('external update', { counter });
log.warn('stale session detected');
```

### Rules

1. **No raw `console.*`** — enforced by ESLint `no-console: error`. Only `server/utils/logger.ts` is exempt.
2. **Logs are permanent infrastructure** — never remove logs during "cleanup". They are not temporary; they are observability infrastructure.
3. **Context as object** — `log.info('msg', { key, value })`, not string interpolation for structured data.
4. **Use semantic levels** — `debug` for tracing, `info` for notable events, `warn` for recoverable issues, `error` for failures.
5. **One logger per module** — `const log = createLogger(import.meta.url)` at module level, not per function.

### Frontend Runtime Control (browser console)

```javascript
localStorage.setItem('ccui-log-level', 'debug'); // Enable all levels
localStorage.setItem('ccui-log-modules', 'useSessionLoader,ws-*'); // Filter by module
localStorage.removeItem('ccui-log-level'); // Restore default (silent in prod)
```

---

## CRITICAL: Debugging Discipline — No Blind Fixes

**DO NOT guess-and-fix.** When encountering a bug:

### Phase 1: Gather Evidence FIRST

1. **Add diagnostic logging at every boundary** — use `log.debug(...)` from `createLogger(import.meta.url)` to confirm which code path is actually executing at runtime, not which path you _think_ is executing.
2. **Reproduce and read the logs** — one run with evidence beats five runs with guesses.
3. **Trace data flow backward** — start from the symptom (e.g., forked JSONL), identify where the bad state was produced, trace back to the root cause.

### Phase 2: Verify Assumptions

Before writing ANY fix, explicitly state and verify each assumption:

- "I assume function X is called" → Add a `console.log` to confirm
- "I assume variable Y has value Z" → Log it
- "I assume this code path runs" → Log entry and exit

**If you cannot show evidence that your assumption is true, it is NOT true.**

### Phase 3: Fix Once, Fix Right

- Fix the **root cause**, not symptoms
- Make **ONE change** at a time
- **Verify** each change fixes the specific issue before moving on
- If a fix doesn't work, **don't add another fix on top** — go back to Phase 1

### Anti-Patterns (PROHIBITED)

| Anti-Pattern                              | What To Do Instead                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "I think the problem is X, let me fix it" | Add a log to confirm X is actually the problem                                                                |
| "Let me also fix Y while I'm here"        | Fix ONE thing, verify, then address Y                                                                         |
| Fix didn't work → try another guess       | STOP. Add more logging. Understand WHY                                                                        |
| 3+ failed fix attempts                    | **STOP. Question whether the entire approach is correct.** Discuss with the user before attempting more fixes |
| Assuming code runs on server X            | Check `npm run dev:status` and `.dev-server.json` to confirm                                                  |

### Why This Matters

Blind fix attempts waste time exponentially. Each failed fix adds noise, makes the codebase harder to reason about, and may introduce new bugs. One hour of investigation saves five hours of thrashing.

---

## Code Style

- Use ES modules (import/export)
- Internal imports must use aliases: `@/`, `@server/`, `@shared/`, `@root/` (do not use `./` or `../`)
- Async/await for asynchronous operations
- Meaningful variable and function names
- Keep functions focused and small

---

## Code Quality Requirements

This project enforces code quality through automated tooling. **All new code must pass these checks before committing.**

### Quality Commands

```bash
npm run typecheck     # TypeScript type checking
npm run lint          # ESLint static analysis
npm run lint:fix      # ESLint with auto-fix
npm run format        # Prettier formatting (auto-fix)
npm run format:check  # Prettier check only
npm run check         # Run all checks (typecheck + lint + format:check)
```

### Pre-commit Hooks

Git hooks are configured via Husky + lint-staged. On every commit:

- `*.ts`, `*.tsx` files: ESLint fix + Prettier format
- `*.json`, `*.md`, `*.yml` files: Prettier format
- **Full TypeScript type checking** runs after lint-staged

### Before Every Commit

**MANDATORY**: Run the full check before committing any code changes:

```bash
npm run check
```

This command runs:

1. `npm run typecheck` - TypeScript type checking
2. `npm run lint` - ESLint checks
3. `npm run format:check` - Prettier formatting check

### Verification Checklist

Before committing, verify:

- [ ] `npm run check` passes with zero errors
- [ ] If fixing warnings, ensure no variables are accidentally removed that are actually used
- [ ] For hook/component changes, test the frontend to verify no runtime errors

### Common Pitfalls

1. **Unused variables cleanup**: When removing unused variables, verify they're TRULY unused - some may be:
   - Destructured but used implicitly (e.g., in JSX spreads)
   - Referenced in closures
   - Part of state management patterns

2. **Type annotations**: Adding types should not change runtime behavior. If `any` is removed, ensure the replacement type is correct.

3. **ESLint auto-fix**: Some fixes can change behavior. Review auto-fixes before committing.

### TypeScript Requirements

- **Avoid `any` type** - Use proper types or `unknown` with type guards
- **Handle null/undefined** - Use optional chaining (`?.`) and nullish coalescing (`??`)
- **Type function parameters** - All function parameters must have explicit types
- **Use domain types** - Import types from `types/domain.d.ts` for core entities

Example:

```typescript
// Bad
function processData(data: any) { ... }

// Good
import { SessionMetadata } from '../types/domain';
function processData(data: SessionMetadata): ProcessResult { ... }
```

### ESLint Rules

Key rules enforced:

- `no-explicit-any`: warn (will become error)
- `no-unused-vars`: error (use `_` prefix for intentionally unused)
- `react-hooks/rules-of-hooks`: error
- `react-hooks/exhaustive-deps`: warn
- `prefer-const`: warn
- `no-var`: error

### Before Submitting Code

1. Run `npm run check` to verify all quality gates pass
2. Fix any ESLint errors (warnings are acceptable for now)
3. Ensure new code follows TypeScript best practices
4. If adding new dependencies, add corresponding `@types/*` if needed

### Known Technical Debt

The codebase has existing type errors (~3000+) from the JavaScript to TypeScript migration. These are being fixed incrementally. New code should NOT add to this debt.

See `docs/quality/plan.md` for the full quality improvement roadmap.

---

## Testing Guidelines

### Test Credentials

For development testing, always use these credentials:

- **Username**: `test`
- **Password**: `test1234`

This ensures consistent testing across sessions. The account persists in the local database.

### Test Session Location

**IMPORTANT**: All test sessions must be created in the **git main worktree's** (project root) `.claude-code-ui/test-sessions` directory. The "main worktree" is the original repository root (`/Users/dingfei/Sources/claudecodeui`), NOT any secondary worktree under `.worktrees/`.

- **Project path**: `/Users/dingfei/Sources/claudecodeui/.claude-code-ui/test-sessions`
- Do **NOT** create test sessions in:
  - The main project directory itself (without `.claude-code-ui/test-sessions`)
  - Any secondary worktree directory (`.worktrees/*`)
  - A worktree's own `.claude-code-ui/` directory
- This ensures test sessions are centralized and don't interfere with worktree development

### Frontend / E2E Testing

YOU **MUST USE** the `agent-browser` skill for frontend and E2E testing. This skill automates browser interactions for testing UI changes, verifying functionality, and capturing screenshots.

**CRITICAL: agent-browser Session Management**

**MANDATORY**: Once you decide on a session name, you MUST use `--session <session-name>` for ALL subsequent agent-browser commands in that testing workflow. This is not optional.

1. **Always use isolated browser sessions** with naming convention:
   - Format: `<branch-name>-<session-intent>`
   - Example: `main-test-login-flow`, `feature-auth-verify-signup`
   - This prevents session conflicts between parallel development tasks

2. **Session lifecycle - STRICT adherence required**:

   ```bash
   # Step 1: Open browser and navigate to URL WITH session name
   agent-browser open http://localhost:5173 --session my-test-session

   # Step 2: ALL subsequent commands MUST include the same session
   agent-browser click "#login-btn" --session my-test-session
   agent-browser screenshot --session my-test-session

   # Step 3: ALWAYS close the session when done
   agent-browser close --session my-test-session
   ```

3. **PROHIBITED behaviors**:
   - Do NOT omit `--session` after the initial open (this creates a new default session)
   - Do NOT switch session names mid-workflow
   - Do NOT forget to close the session at the end
   - Do NOT assume the session persists automatically between commands

4. **Always close browser instances after use** to prevent instance leaks:

   ```bash
   # At the end of testing, always close the specific session:
   agent-browser close --session <session-name>
   # Example:
   agent-browser close --session main-test-login-flow
   ```

   - Leaked instances consume system resources
   - Multiple leaked instances can cause port conflicts and unexpected behavior
   - If unsure whether instances are leaked, check with `ps aux | grep -i playwright`

### Natural Language E2E Tests

For natural language-based E2E testing with visual regression support, see `nl-tests/README.md`.

**Quick Commands** (say these to AI Agent):

| Command                       | Description                                        |
| ----------------------------- | -------------------------------------------------- |
| `测试 [组件名]`               | Run functional tests (fast, no screenshots)        |
| `测试 [组件名]，包含视觉回归` | Functional tests + compare to baseline screenshots |
| `更新 [组件名] 的视觉基线`    | Update baseline screenshots (no functional tests)  |
| `生成 [组件路径] 的测试脚本`  | Analyze component and generate .test.md            |

**Directory Structure**:

```
nl-tests/
├── scripts/          # Test scripts (.test.md files)
├── baselines/        # Visual regression baselines (committed to git)
├── tools/            # visual-diff.js and other utilities
└── README.md         # Full documentation
```

---

## File Organization

```
server/           # Backend code
├── index.js      # Main server entry
├── routes/       # API routes
├── database/     # Database operations
└── middleware/   # Express middleware

src/              # Frontend code
├── components/   # React components
├── hooks/        # Custom React hooks
├── utils/        # Utility functions
└── pages/        # Page components

scripts/          # Development scripts
└── dev-manager.js # Dev server management
```

**DATABASE FILE**: `server/database/auth.db`

---

## AI Master Configuration

AI Master's `CLAUDE.md` and `AGENT.md` are **dynamically generated** on server startup. Do NOT edit `.claude-code-ui/ai-master/CLAUDE.md` or `.claude-code-ui/ai-master/AGENT.md` directly.

### How to Modify AI Master CLAUDE.md

Edit these template files:

- `server/templates/ai-master-claude.md` (entry file, imports `@AGENT.md`)
- `server/templates/ai-master-agent.md` (full AI Master guidelines)

The workspace files are generated by `server/index/ai-master.ts` during startup.

Changes take effect after server restart (`npm run dev:stop && npm run dev:start`).
