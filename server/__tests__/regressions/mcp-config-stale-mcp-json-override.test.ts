/**
 * Regression test: project-level .mcp.json must NOT override the auto-injected
 * claude-code-ui MCP entry.
 *
 * Bug: `server/claude-sdk/mcp-config.ts:loadMcpConfig` spread the project
 * `.mcp.json` AFTER the auto-injected `claude-code-ui` entry, so a stale URL
 * persisted on disk (e.g. `http://localhost:3001` written by an aux process
 * starting in the main repo cwd) would silently clobber the live URL coming
 * from `process.env.CLAUDE_CODE_UI_URL`. Once the SDK respawned the MCP
 * child, it would reload from disk and dial the dead port → ECONNREFUSED.
 *
 * Fix: spread the project entries first, so the auto-injected (live) entry
 * wins for the same key.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { loadMcpConfig } from '@server/claude-sdk/mcp-config';

const LIVE_URL = 'http://localhost:3000';
const STALE_URL = 'http://localhost:9999';

let tmpDir: string;
let savedEnvUrl: string | undefined;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-mcp-cfg-'));
  savedEnvUrl = process.env.CLAUDE_CODE_UI_URL;
  process.env.CLAUDE_CODE_UI_URL = LIVE_URL;
});

afterEach(() => {
  if (savedEnvUrl === undefined) {
    delete process.env.CLAUDE_CODE_UI_URL;
  } else {
    process.env.CLAUDE_CODE_UI_URL = savedEnvUrl;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('loadMcpConfig — project .mcp.json must not override auto-injected claude-code-ui', () => {
  it('auto-injected claude-code-ui (live URL from env) wins over stale URL in project .mcp.json', async () => {
    // Project-level .mcp.json contains a stale claude-code-ui pointing at a dead port.
    const projectMcpJson = {
      mcpServers: {
        'claude-code-ui': {
          command: '/some/python',
          args: ['/some/server.py'],
          env: {
            CLAUDE_CODE_UI_URL: STALE_URL,
            AI_MASTER_WORKSPACE: '/tmp/stale',
          },
        },
      },
    };
    fs.writeFileSync(
      path.join(tmpDir, '.mcp.json'),
      JSON.stringify(projectMcpJson, null, 2),
      'utf8'
    );

    const servers = await loadMcpConfig(tmpDir);

    expect(servers).not.toBeNull();
    expect(servers!['claude-code-ui']).toBeDefined();
    // The live URL from process.env (auto-injected) must win, not the stale one on disk.
    expect(servers!['claude-code-ui'].env?.CLAUDE_CODE_UI_URL).toBe(LIVE_URL);
  });

  it('project .mcp.json can still ADD new (non-conflicting) servers', async () => {
    const projectMcpJson = {
      mcpServers: {
        'my-extra-mcp': {
          command: '/usr/bin/node',
          args: ['/some/other/server.js'],
          env: { FOO: 'bar' },
        },
      },
    };
    fs.writeFileSync(
      path.join(tmpDir, '.mcp.json'),
      JSON.stringify(projectMcpJson, null, 2),
      'utf8'
    );

    const servers = await loadMcpConfig(tmpDir);

    expect(servers).not.toBeNull();
    // The non-conflicting project entry is still merged in.
    expect(servers!['my-extra-mcp']).toBeDefined();
    expect(servers!['my-extra-mcp'].command).toBe('/usr/bin/node');
    // Auto-injected claude-code-ui still present with live URL.
    expect(servers!['claude-code-ui']?.env?.CLAUDE_CODE_UI_URL).toBe(LIVE_URL);
  });
});
