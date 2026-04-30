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
npm run dev:stop   # Stop dev server
npm run dev:status # Show server status
npm run build      # Build for production
npm run check      # Run all quality checks (typecheck + lint + format)
npm run worktree:create <name>    # Create worktree + install deps
npm run worktree:remove <name>    # Remove a worktree
```

---

## CRITICAL: Self-Development Orchestration Workflow

**⚠️ MANDATORY**: Do NOT modify any files in the main worktree unless the user explicitly asks. All changes (code, docs, config, plans, specs) go through worktrees and child sessions.

**The only exception** is research/exploration tasks (reading files, running queries, no writes).

See `docs/superpowers-dev-workflow.md` for the full workflow: brainstorming → design (conversational, no files) → worktree → writing-plans → executing-plans → merge.

### Steps

1. **Create worktree**: `npm run worktree:create <feature-name>` — wait for completion, verify with `ls -la .worktrees/<feature-name>`
2. **Register project**: `add_project({ project_path: '/Users/dingfei/Sources/claudecodeui/.worktrees/<feature-name>' })`
3. **Create session** in the worktree (NOT main) via `create_session`, with `model: 'claude-opus-4-6'`, `permission_mode: 'bypass_all'`. Pass `parent_session_id`/`parent_project_path` if you want the child to reply.
4. **Report back** to user. Do NOT merge until user explicitly approves.

### Merge (only after explicit user approval)

```bash
cd .worktrees/<name> && git rebase main
git diff main..HEAD --stat                      # VERIFY: all changed files are feature-related
git diff main..HEAD --diff-filter=D --name-only # VERIFY: no unexpected deletions
cd ../.. && git merge --ff-only feature/<name>
npm run worktree:remove <name> && git branch -d feature/<name>
```

⚠️ Rebase can silently drop code in shared files. If any deletion looks suspicious, stop and investigate before merging.

---

## CRITICAL: Process Management Rules

**NEVER** use bulk kill commands (`pkill node`, `killall node`, `kill $(pgrep ...)`) — multiple worktrees may be running simultaneously.

**Always**:

1. Read `.claude-code-ui/dev-server.json` or run `npm run dev:status` before any server operation
2. Use `npm run dev:stop` to stop (never kill by PID/name directly)
3. Stop then start to restart: `npm run dev:stop && npm run dev:start`

---

## Logging Guidelines

All new code **must** use the structured logger. Raw `console.*` is forbidden (ESLint enforced).

```typescript
import { createLogger } from '@server/utils/logger'; // Backend
import { createLogger } from '@/utils/logger'; // Frontend
const log = createLogger(import.meta.url); // or createLogger('ModuleName') for frontend
```

**Rules**: log at every module boundary, state transition, error path, and data-flow boundary. Use `debug/info/warn/error` levels. Logs are permanent — never remove them. One `createLogger` per module.

Runtime filtering: `LOG_LEVEL=warn npm run dev:start` | Frontend: `localStorage.setItem('ccui-log-level', 'debug')`

---

## CRITICAL: Debugging Discipline — No Blind Fixes

**DO NOT guess-and-fix.** Always: gather evidence first → verify assumptions → fix root cause once.

1. **Add diagnostic logs** at every boundary before drawing conclusions
2. **Reproduce and read logs** — evidence beats intuition
3. **State and verify each assumption** before writing a fix
4. **Fix root cause**, not symptoms. One change at a time. Verify before the next change.
5. **After 3+ failed attempts**: stop, re-examine the entire approach with the user

| Anti-Pattern                        | What To Do Instead                     |
| ----------------------------------- | -------------------------------------- |
| "I think the problem is X"          | Log it to confirm first                |
| "Let me also fix Y while I'm here"  | Fix ONE thing, verify, then Y          |
| Fix didn't work → try another guess | STOP. Add more logging. Understand WHY |

---

## Code Style & Quality

- ES modules; internal imports use aliases `@/`, `@server/`, `@shared/`, `@root/`
- Async/await; avoid `any` — use proper types or `unknown` with type guards
- **Before every commit**: `npm run check` must pass (typecheck + lint + format)
- Pre-commit hooks run automatically (Husky + lint-staged)

> TypeScript rules, ESLint config, known debt: `docs/quality/plan.md`

---

## Testing

**Test credentials**: username `test` / password `test1234`

**Test sessions**: always create in `/Users/dingfei/Sources/claudecodeui/.claude-code-ui/test-sessions` (not in worktrees, not in main project root).

**Frontend/E2E**: use the `agent-browser` skill. Always pass `--session <branch-name>-<intent>` to every command, and close the session when done.

> NL-based E2E tests and visual regression: `nl-tests/README.md`

**Regression tests**: Every bug fix MUST include a failing test first.

- Backend: `server/__tests__/regressions/<module>-<summary>.test.ts`
- Frontend: `src/__tests__/regressions/<module>-<summary>.test.ts`

---

## File Organization

```
server/           # Backend (routes/, database/, middleware/, utils/)
src/              # Frontend (components/, hooks/, utils/, pages/)
scripts/          # Dev scripts (dev-manager.js)
```

**DATABASE**: `server/database/auth.db`

---

## AI Master Configuration

AI Master's `CLAUDE.md`/`AGENT.md` are **dynamically generated** at server startup. Do NOT edit `.claude-code-ui/ai-master/` files directly.

Edit templates: `server/templates/ai-master-claude.md` and `server/templates/ai-master-agent.md`.
Changes take effect after `npm run dev:stop && npm run dev:start`.
