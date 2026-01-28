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

---

## Worktree Parallel Development Guidelines

This project supports multiple git worktrees for parallel development. Each worktree can run its own dev server on different ports.

### Directory Structure

```
project-root/
├── .worktrees/           # Git worktrees directory (gitignored)
│   ├── feature-auth/     # Worktree for auth feature
│   └── fix-bug-123/      # Worktree for bug fix
├── .dev-server.json      # Current worktree's server state (gitignored)
└── .claude-code-ui/      # Project-level AI Master config (gitignored)
```

### Creating a Worktree

```bash
# Create new worktree
git worktree add .worktrees/feature-name -b feature/feature-name

# Enter worktree
cd .worktrees/feature-name

# Install dependencies
npm install

# Start dev server
npm run dev
```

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

## Code Style

- Use ES modules (import/export)
- Async/await for asynchronous operations
- Meaningful variable and function names
- Keep functions focused and small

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
