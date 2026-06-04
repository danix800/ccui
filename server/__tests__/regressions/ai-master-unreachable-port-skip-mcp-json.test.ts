/**
 * Regression test: `ensureAIMasterWorkspace` must NOT poison the shared
 * `.mcp.json` when the embedded PORT is not actually reachable.
 *
 * Bug: any aux process (worktree backend on PORT=3001, ad-hoc test script,
 * etc.) starting in the main repo cwd would call
 * `ensureAIMasterWorkspace(PORT)` and overwrite the shared
 * `.claude-code-ui/ai-master/.mcp.json` with its own PORT. The main backend
 * (e.g. PORT=3000) would then have a stale config on disk, and any later MCP
 * child respawn would dial the dead port and ECONNREFUSED.
 *
 * Fix: before writing `.mcp.json`, ping `http://localhost:${PORT}/health`.
 * If unreachable, skip the write (CLAUDE.md/AGENT.md still get updated).
 */

import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

// ── Pick a definitely-free port (bind+release) and a temp workspace BEFORE
//    importing any server module, because `AI_MASTER_WORKSPACE` is computed
//    from `process.cwd()` at module load.
function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const { port } = addr;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('no port')));
      }
    });
  });
}

let tmpRoot: string;
let originalCwd: () => string;
let savedProjectConfigPath: string | undefined;
let aiMasterWorkspace: string;
let ensureAIMasterWorkspace: (port: number) => Promise<string | null>;

beforeAll(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-aimaster-port-'));
  fs.mkdirSync(path.join(tmpRoot, '.claude-code-ui'), { recursive: true });
  // Normalize through realpath because macOS resolves /var/folders → /private/var/folders,
  // and `config.ts` runs realpathSync on the .claude-code-ui dir at module load.
  const resolvedTmpRoot = fs.realpathSync(tmpRoot);

  // Redirect cwd so that `AI_MASTER_WORKSPACE` resolves to a temp dir.
  originalCwd = process.cwd;
  process.cwd = () => tmpRoot;

  // Redirect project-config so updateProjectConfig() touches a temp file.
  savedProjectConfigPath = process.env.PROJECT_CONFIG_PATH;
  process.env.PROJECT_CONFIG_PATH = path.join(tmpRoot, '.claude-code-ui', 'project-config.json');

  // Dynamic import AFTER cwd override — `AI_MASTER_WORKSPACE` is captured at
  // module load and must see the temp cwd.
  const cfg = await import('@server/index/config');
  aiMasterWorkspace = cfg.AI_MASTER_WORKSPACE;
  expect(aiMasterWorkspace.startsWith(resolvedTmpRoot)).toBe(true);

  const mod = await import('@server/index/ai-master');
  ensureAIMasterWorkspace = mod.ensureAIMasterWorkspace;
});

afterAll(() => {
  process.cwd = originalCwd;
  if (savedProjectConfigPath === undefined) {
    delete process.env.PROJECT_CONFIG_PATH;
  } else {
    process.env.PROJECT_CONFIG_PATH = savedProjectConfigPath;
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('ensureAIMasterWorkspace — port reachability gate on .mcp.json write', () => {
  it('does NOT overwrite .mcp.json when the embedded port is unreachable (preserves prior content)', async () => {
    const mcpJsonPath = path.join(aiMasterWorkspace, '.mcp.json');
    fs.mkdirSync(aiMasterWorkspace, { recursive: true });

    // Pre-existing .mcp.json (the "good" one written earlier by the main backend).
    const sentinel = {
      mcpServers: {
        'claude-code-ui': {
          command: '/sentinel/python',
          args: ['/sentinel/server.py'],
          env: { CLAUDE_CODE_UI_URL: 'http://localhost:3000', AI_MASTER_WORKSPACE: '/sentinel' },
        },
      },
    };
    const sentinelJson = JSON.stringify(sentinel, null, 2);
    fs.writeFileSync(mcpJsonPath, sentinelJson, 'utf8');

    const deadPort = await pickFreePort();
    const result = await ensureAIMasterWorkspace(deadPort);

    expect(result).toBe(aiMasterWorkspace);

    // CLAUDE.md / AGENT.md still updated (workspace setup proceeded).
    expect(fs.existsSync(path.join(aiMasterWorkspace, 'CLAUDE.md'))).toBe(true);
    expect(fs.existsSync(path.join(aiMasterWorkspace, 'AGENT.md'))).toBe(true);

    // CRITICAL: .mcp.json must NOT have been clobbered with the dead port.
    const after = fs.readFileSync(mcpJsonPath, 'utf8');
    expect(after).toBe(sentinelJson);
    const parsed = JSON.parse(after);
    expect(parsed.mcpServers['claude-code-ui'].env.CLAUDE_CODE_UI_URL).toBe(
      'http://localhost:3000'
    );
  });

  it('DOES write .mcp.json when the embedded port is reachable on /health', async () => {
    const mcpJsonPath = path.join(aiMasterWorkspace, '.mcp.json');
    fs.mkdirSync(aiMasterWorkspace, { recursive: true });

    // Stand up a tiny stub that answers /health with 200.
    const srv = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.statusCode = 200;
        res.end('ok');
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address();
    if (!addr || typeof addr !== 'object') {
      srv.close();
      throw new Error('no port');
    }
    const livePort = addr.port;

    try {
      // Pre-write distinct sentinel content to confirm overwrite happens.
      fs.writeFileSync(mcpJsonPath, '{"sentinel":true}', 'utf8');

      const result = await ensureAIMasterWorkspace(livePort);
      expect(result).toBe(aiMasterWorkspace);

      const after = JSON.parse(fs.readFileSync(mcpJsonPath, 'utf8'));
      expect(after.mcpServers).toBeDefined();
      expect(after.mcpServers['claude-code-ui'].env.CLAUDE_CODE_UI_URL).toBe(
        `http://localhost:${livePort}`
      );
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
