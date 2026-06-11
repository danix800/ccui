---
kind: plan
status: done
owner: dingfei
created: 2026-03-18
updated: 2026-03-18
archived_from: docs/plans/2026-03-18-slash-commands-plan.md
---

# Slash Command System Enhancement — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extend CCUI's slash command system with provider-aware command filtering, new high-value commands, and passthrough execution for provider-specific CLI commands.

**Architecture:** Hybrid approach — backend provides provider-specific command lists via extended `/api/commands/list`, frontend filters display by current provider, and passthrough commands are sent as messages to the running CLI session.

**Tech Stack:** Express routes (backend), React hooks + Fuse.js (frontend), WebSocket (passthrough execution)

**Design Doc:** `docs/plans/2026-03-18-slash-commands-design.md`

---

## Task 1: Test Existing 8 Commands — Functional Verification

**Files:**

- Read: `src/utils/builtInCommands.ts:99-350` (handler switch statement)
- Read: `server/routes/commands/claude-commands.ts:109-296` (backend handlers)

**Step 1: Start dev server**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/analyze-slash-commands && npm run dev:status`

If not running: `npm run dev:start`

**Step 2: Test each command with agent-browser**

Open browser session and test all 8 commands one by one. For each:

1. Type `/commandname` in the chat input
2. Press Enter to execute
3. Verify expected behavior:
   - `/help` → help markdown message appears in chat
   - `/clear` → conversation messages cleared
   - `/cost` → token usage info message appears
   - `/config` → settings dialog/panel opens
   - `/status` → system status info message appears
   - `/model` → model picker/info message appears
   - `/memory` → CLAUDE.md file opens in editor
   - `/rewind` → rewind dialog or last message removed

**Step 3: Document any issues found**

Create a list of bugs/issues discovered. Fix each before proceeding.

**Step 4: Commit test results**

```bash
git add -A && git commit -m "test: verify existing 8 slash commands functionality"
```

---

## Task 2: Backend — Provider Command Registry

**Files:**

- Create: `server/routes/commands/provider-registry.ts`
- Modify: `server/routes/commands/claude-commands.ts:22-29` (Command interface)

**Step 1: Create the provider command registry**

Create `server/routes/commands/provider-registry.ts`:

```typescript
import type { UnknownRecord } from '@shared/models/core/common';

type CommandMetadata = { type?: string; provider?: string; execution?: string } & UnknownRecord;

interface ProviderCommand {
  name: string;
  description: string;
  namespace: string;
  metadata: CommandMetadata;
}

/**
 * Provider-specific command definitions.
 * These commands are only shown when the matching provider is active.
 * 'passthrough' execution means the command text is sent as a message to the CLI session.
 */
const providerCommands: Record<string, ProviderCommand[]> = {
  claude: [
    {
      name: '/compact',
      description: 'Compress conversation context to free tokens',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/diff',
      description: 'View uncommitted changes in the working directory',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/doctor',
      description: 'Diagnose and verify Claude Code installation and settings',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/init',
      description: 'Initialize project with a CLAUDE.md guide',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/add-dir',
      description: 'Add a new working directory to the current session',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
    {
      name: '/pr-comments',
      description: 'Fetch and display comments from a GitHub pull request',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'claude', execution: 'passthrough' },
    },
  ],

  opencode: [
    {
      name: '/undo',
      description: 'Revert changes made by OpenCode',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/redo',
      description: 'Restore changes after using undo',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/connect',
      description: 'Configure and connect to LLM providers',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
    {
      name: '/share',
      description: 'Create a shareable link to your current conversation',
      namespace: 'provider',
      metadata: { type: 'provider', provider: 'opencode', execution: 'passthrough' },
    },
  ],

  cursor: [],
  codex: [],
};

/**
 * Get commands for a specific provider
 */
export function getProviderCommands(provider: string): ProviderCommand[] {
  return providerCommands[provider] || [];
}

/**
 * Get all registered provider names
 */
export function getRegisteredProviders(): string[] {
  return Object.keys(providerCommands);
}
```

**Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: PASS (no new errors)

**Step 3: Commit**

```bash
git add server/routes/commands/provider-registry.ts
git commit -m "feat: add provider command registry with Claude and OpenCode commands"
```

---

## Task 3: Backend — Extend POST /api/commands/list

**Files:**

- Modify: `server/routes/commands/claude-commands.ts:302-343` (list handler)

**Step 1: Update the /list handler to accept provider and return provider commands**

In `server/routes/commands/claude-commands.ts`, modify the `router.post('/list', ...)` handler at line 302:

```typescript
// Add import at top of file:
import { getProviderCommands } from '@server/routes/commands/provider-registry';

// Replace lines 302-343 with:
router.post('/list', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectPath, provider } = req.body;
    const allCommands: Command[] = [...builtInCommands];

    // Get provider-specific commands
    const providerCmds = provider ? getProviderCommands(provider) : [];

    // Scan project-level commands (.claude/commands/)
    if (projectPath) {
      const projectCommandsDir = path.join(projectPath, '.claude', 'commands');
      const projectCommands = await scanCommandsDirectory(
        projectCommandsDir,
        projectCommandsDir,
        'project'
      );
      allCommands.push(...projectCommands);
    }

    // Scan user-level commands (~/.claude/commands/)
    const homeDir = os.homedir();
    const userCommandsDir = path.join(homeDir, '.claude', 'commands');
    const userCommands = await scanCommandsDirectory(userCommandsDir, userCommandsDir, 'user');
    allCommands.push(...userCommands);

    // Separate built-in and custom commands
    const customCommands = allCommands.filter((cmd) => cmd.namespace !== 'builtin');

    // Sort commands alphabetically by name
    customCommands.sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      builtIn: builtInCommands,
      provider: providerCmds,
      custom: customCommands,
      count: allCommands.length + providerCmds.length,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error listing commands:', message);
    res.status(500).json({
      error: 'Failed to list commands',
      message,
    });
  }
});
```

**Step 2: Run typecheck + lint**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add server/routes/commands/claude-commands.ts
git commit -m "feat: extend /api/commands/list to return provider-specific commands"
```

---

## Task 4: Frontend — Add 'provider' Namespace to Command Grouper

**Files:**

- Modify: `src/utils/commandGrouper.ts:52-68` (labels and icons)
- Modify: `src/utils/commandGrouper.ts:119-122` (namespace order)

**Step 1: Add provider namespace label and icon**

In `src/utils/commandGrouper.ts`:

Add to `namespaceLabels` (line 52-58):

```typescript
export const namespaceLabels: Record<string, string> = {
  frequent: '⭐ Frequently Used',
  builtin: 'Built-in Commands',
  provider: 'Provider Commands', // NEW
  project: 'Project Commands',
  user: 'User Commands',
  other: 'Other Commands',
};
```

Add to `namespaceIcons` (line 63-68):

```typescript
export const namespaceIcons: Record<string, string> = {
  builtin: '⚡',
  provider: '🔌', // NEW
  project: '📁',
  user: '👤',
  other: '📝',
};
```

Update namespace order (lines 120-122):

```typescript
const namespaceOrder = hasFrequentCommands
  ? ['frequent', 'builtin', 'provider', 'project', 'user', 'other']
  : ['builtin', 'provider', 'project', 'user', 'other'];
```

**Step 2: Run typecheck**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add src/utils/commandGrouper.ts
git commit -m "feat: add provider namespace to command grouper"
```

---

## Task 5: Frontend — Pass Provider to Command List API

**Files:**

- Modify: `src/hooks/useCommandHandling.ts:86-113` (fetchCommands)

**Step 1: Include provider in the API request and merge provider commands**

In `src/hooks/useCommandHandling.ts`, update the `fetchCommands` function (lines 87-113):

```typescript
const fetchCommands = async () => {
  if (!selectedProject) return;

  try {
    const response = await authenticatedFetch('/api/commands/list', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectPath: selectedProject.path,
        provider,                             // NEW: pass current provider
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to fetch commands');
    }

    const data = await response.json();

    // Combine built-in, provider, and custom commands
    const allCommands = [
      ...(data.builtIn || []).map((cmd: Command) => ({ ...cmd, type: 'built-in' })),
      ...(data.provider || []).map((cmd: Command) => ({ ...cmd, type: 'provider' })),
      ...(data.custom || []).map((cmd: Command) => ({ ...cmd, type: 'custom' })),
    ];

    setSlashCommands(allCommands);
    // ... rest of the function unchanged
```

Also add `provider` to the useEffect dependency array. Find the closing of the useEffect (around line 135) and ensure the dependency array includes `provider`:

```typescript
}, [selectedProject, provider]);  // Add provider dependency
```

**Step 2: Run typecheck**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add src/hooks/useCommandHandling.ts
git commit -m "feat: pass provider to /api/commands/list and merge provider commands"
```

---

## Task 6: Frontend — New CCUI Native Commands (export, permissions, fast, effort)

**Files:**

- Modify: `server/routes/commands/claude-commands.ts:54-103` (builtInCommands array)
- Modify: `server/routes/commands/claude-commands.ts:109-296` (builtInHandlers)
- Modify: `src/utils/builtInCommands.ts` (frontend handlers)

**Step 1: Add new commands to backend builtInCommands array**

In `server/routes/commands/claude-commands.ts`, add after line 102 (before the closing `]`):

```typescript
  {
    name: '/export',
    description: 'Export the current conversation as text',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/fast',
    description: 'Toggle fast mode on or off',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
  {
    name: '/effort',
    description: 'Set the model effort level (low/medium/high/max)',
    namespace: 'builtin',
    metadata: { type: 'builtin' },
  },
```

**Step 2: Add backend handlers for new commands**

In `server/routes/commands/claude-commands.ts`, add to `builtInHandlers` (before the closing `}`):

```typescript
  '/export': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    return {
      type: 'builtin',
      action: 'export',
      data: {},
    };
  },

  '/fast': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    const mode = _args[0]; // 'on' or 'off' or undefined (toggle)
    return {
      type: 'builtin',
      action: 'fast',
      data: { mode: mode || 'toggle' },
    };
  },

  '/effort': async (_args: string[], _context: CommandContext): Promise<CommandResult> => {
    const level = _args[0]; // 'low', 'medium', 'high', 'max', 'auto'
    return {
      type: 'builtin',
      action: 'effort',
      data: { level: level || 'show' },
    };
  },
```

**Step 3: Add frontend handlers**

In `src/utils/builtInCommands.ts`, find the switch statement in `handleBuiltInCommand` and add cases:

```typescript
    case 'export': {
      // Export conversation as text
      const messages = handlers.getChatMessages?.() || [];
      const text = messages
        .map((m) => `[${m.role}]: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`)
        .join('\n\n---\n\n');

      // Copy to clipboard
      navigator.clipboard.writeText(text).then(() => {
        handlers.addSystemMessage?.('Conversation exported to clipboard.');
      }).catch(() => {
        // Fallback: create download
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `conversation-${new Date().toISOString().slice(0, 10)}.txt`;
        a.click();
        URL.revokeObjectURL(url);
        handlers.addSystemMessage?.('Conversation exported as file.');
      });
      break;
    }

    case 'fast': {
      const mode = result.data?.mode as string;
      handlers.toggleFastMode?.(mode);
      break;
    }

    case 'effort': {
      const level = result.data?.level as string;
      handlers.setEffortLevel?.(level);
      break;
    }
```

Note: The `handlers` interface (`CommandHandlers`) will need to be extended with:

- `getChatMessages?: () => Message[]`
- `addSystemMessage?: (text: string) => void`
- `toggleFastMode?: (mode: string) => void`
- `setEffortLevel?: (level: string) => void`

**Step 4: Run typecheck + lint**

Run: `npm run check`
Expected: PASS (may require adjusting handler types)

**Step 5: Commit**

```bash
git add server/routes/commands/claude-commands.ts src/utils/builtInCommands.ts
git commit -m "feat: add /export, /fast, /effort built-in commands"
```

---

## Task 7: Passthrough Execution — Send Provider Commands as Messages

**Files:**

- Modify: `src/hooks/useCommandHandling.ts` (executeCommand function, ~line 237)

**Step 1: Add passthrough detection in executeCommand**

In `src/hooks/useCommandHandling.ts`, in the `executeCommand` function, after the API call to `/api/commands/execute` returns, check if the command is a passthrough type. If it is, instead of handling it locally, send the command text as a user message to the current session:

Find the section where `executeCommand` dispatches results (around line 278). Add a check before the built-in handler:

```typescript
// Check if this is a passthrough command (send to CLI as message)
if (result.type === 'provider' || command.metadata?.execution === 'passthrough') {
  // Send the command text as a regular message to the session
  // The underlying CLI will interpret it
  const commandText = `${command.name}${args.length > 0 ? ' ' + args.join(' ') : ''}`;
  // Use the existing message send mechanism
  handlers.sendMessage?.(commandText);
  return;
}
```

Alternatively, if the backend already determines command type, simply check the response:

```typescript
if (result.action === 'passthrough') {
  const commandText = command.name + (result.data?.args ? ' ' + result.data.args : '');
  handlers.sendMessage?.(commandText);
  return;
}
```

The exact implementation depends on how `sendMessage` is wired in the parent component. This may need the `CommandHandlers` interface extended with `sendMessage`.

**Step 2: Update backend execute handler for provider commands**

In `server/routes/commands/system-commands.ts`, add handling for provider commands that returns a passthrough instruction:

```typescript
// If command is a provider command, return passthrough instruction
if (providerCommands.find((c) => c.name === normalizedCommandName)) {
  res.json({
    type: 'provider',
    action: 'passthrough',
    data: { commandName: normalizedCommandName, args },
  });
  return;
}
```

**Step 3: Run typecheck**

Run: `npm run check`
Expected: PASS

**Step 4: Commit**

```bash
git add src/hooks/useCommandHandling.ts server/routes/commands/system-commands.ts
git commit -m "feat: implement passthrough execution for provider-specific commands"
```

---

## Task 8: Integration Testing — All Commands with agent-browser

**Step 1: Test CCUI native commands (existing + new)**

Use agent-browser to test:

- `/help` — renders help content
- `/clear` — clears conversation
- `/cost` — shows cost info
- `/config` — opens settings
- `/status` — shows status
- `/model` — shows model picker
- `/memory` — opens editor
- `/rewind` — rewinds conversation
- `/export` — copies/downloads conversation
- `/fast` — toggles fast mode
- `/effort low` — changes effort level

**Step 2: Test provider-specific command visibility**

1. Create a Claude session → verify `/compact`, `/diff`, `/doctor` appear in command menu
2. Switch to OpenCode provider → verify `/undo`, `/redo`, `/connect` appear
3. Verify Claude-specific commands do NOT appear for OpenCode sessions
4. Verify OpenCode-specific commands do NOT appear for Claude sessions

**Step 3: Test passthrough command execution**

With an active Claude session:

1. Type `/compact` and execute
2. Verify the command is sent to the CLI session as a message
3. Verify response streams back normally

**Step 4: Fix any issues found and re-test**

**Step 5: Final commit**

```bash
git add -A && git commit -m "test: verify all slash commands functionality across providers"
```

---

## Task 9: Run Full Quality Check

**Step 1: Run all checks**

Run: `npm run check`
Expected: All checks pass (typecheck, lint, format)

**Step 2: Fix any remaining issues**

If issues found, fix and re-run.

**Step 3: Final commit if needed**

```bash
git add -A && git commit -m "fix: resolve quality check issues in slash command system"
```
