/**
 * Tests for the DSH CLI runtime.
 *
 * These exercise the real spawn path by pointing DSH_CLI_PATH at a fake
 * executable that emits the same newline-delimited event stream the headless
 * profile produces. No network or dsh installation is required.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { abortDshSession, getActiveDshSessions, isDshSessionActive, runDsh } from '@server/dsh-cli';

interface SentEvent {
  type: string;
  [key: string]: unknown;
}

const FAKE_CLI_BODY = `const fs = require('fs');
const argvFile = process.env.FAKE_DSH_ARGV_FILE;
if (argvFile) fs.writeFileSync(argvFile, JSON.stringify(process.argv.slice(2)));
if (argvFile) fs.writeFileSync(argvFile + '.env', process.env.DSH_PERMISSION_MODE || '');
const patchIdx = process.argv.indexOf('--patch');
if (patchIdx !== -1 && argvFile) {
  const patchPath = process.argv[patchIdx + 1];
  if (patchPath && fs.existsSync(patchPath)) {
    fs.writeFileSync(argvFile + '.patch', fs.readFileSync(patchPath));
  }
}
const events = JSON.parse(process.env.FAKE_DSH_EVENTS || '[]');
for (const event of events) process.stdout.write(JSON.stringify(event) + '\\n');
if (process.env.FAKE_DSH_HANG === '1') {
  setInterval(() => {}, 1000);
} else {
  process.exit(Number(process.env.FAKE_DSH_EXIT || '0'));
}
`;

let workDir: string;
let projectDir: string;
let fakeCli: string;
let argvFile: string;
const originalEnv = { ...process.env };

function makeWs(): { send: (data: unknown) => void; events: SentEvent[] } {
  const events: SentEvent[] = [];
  return {
    events,
    send: (data: unknown) => {
      events.push(data as SentEvent);
    },
  };
}

function setEvents(events: unknown[]): void {
  process.env.FAKE_DSH_EVENTS = JSON.stringify(events);
}

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), 'ccui-dsh-test-'));
  projectDir = path.join(workDir, 'project');
  mkdirSync(projectDir, { recursive: true });
  fakeCli = path.join(workDir, 'fake-dsh.cjs');
  argvFile = path.join(workDir, 'argv.json');
  // Absolute interpreter path keeps the fixture independent of PATH lookup
  // inside the test runner.
  writeFileSync(fakeCli, `#!${process.execPath}\n${FAKE_CLI_BODY}`, 'utf8');
  chmodSync(fakeCli, 0o755);
  process.env.DSH_CLI_PATH = fakeCli;
  process.env.FAKE_DSH_ARGV_FILE = argvFile;
});

afterAll(() => {
  // Kill any child a failing assertion left behind before removing fixtures.
  for (const session of getActiveDshSessions()) {
    abortDshSession(session.id);
  }
  delete process.env.FAKE_DSH_ARGV_FILE;
  delete process.env.FAKE_DSH_EVENTS;
  delete process.env.FAKE_DSH_EXIT;
  delete process.env.FAKE_DSH_HANG;
  if (originalEnv.DSH_CLI_PATH === undefined) {
    delete process.env.DSH_CLI_PATH;
  } else {
    process.env.DSH_CLI_PATH = originalEnv.DSH_CLI_PATH;
  }
  rmSync(workDir, { recursive: true, force: true });
});

beforeEach(() => {
  delete process.env.FAKE_DSH_EVENTS;
  delete process.env.FAKE_DSH_EXIT;
  delete process.env.FAKE_DSH_HANG;
  // Each test starts from the working fixture; individual tests may override it.
  process.env.DSH_CLI_PATH = fakeCli;
  if (existsSync(argvFile)) rmSync(argvFile);
  if (existsSync(`${argvFile}.patch`)) rmSync(`${argvFile}.patch`);
});

describe('runDsh', () => {
  it('maps the headless NDJSON stream onto WsEvents', async () => {
    setEvents([
      { type: 'session', sessionId: 'session-test-1', cwd: projectDir },
      { type: 'status', phase: 'turn_start', turn: 1 },
      { type: 'thinking', text: 'pondering' },
      { type: 'text', text: 'Hello ' },
      { type: 'text', text: 'world' },
      { type: 'tool_call', callId: 'c1', tool: 'bash', input: { cmd: 'ls' } },
      { type: 'tool_result', callId: 'c1', status: 'completed', result: 'ok' },
      { type: 'status', phase: 'step_end', turn: 1, step: 1 },
      { type: 'final', text: 'Hello world' },
      { type: 'status', phase: 'turn_end', turn: 1, reason: { kind: 'completed' } },
    ]);

    const ws = makeWs();
    await runDsh('say hello', { projectPath: projectDir }, ws);

    const created = ws.events.find((event) => event.type === 'session.created');
    expect(created).toMatchObject({
      provider: 'dsh',
      sessionId: 'session-test-1',
      providerSessionId: 'session-test-1',
      cwd: projectDir,
    });

    const deltas = ws.events.filter((event) => event.type === 'chat.delta');
    expect(deltas).toEqual([
      expect.objectContaining({ kind: 'thinking', delta: 'pondering' }),
      expect.objectContaining({ kind: 'message', delta: 'Hello ' }),
      expect.objectContaining({ kind: 'message', delta: 'world' }),
    ]);

    const toolCall = ws.events.find((event) => event.type === 'chat.tool_call');
    expect(toolCall).toMatchObject({ toolCallId: 'c1', toolName: 'bash', input: { cmd: 'ls' } });

    const toolResult = ws.events.find((event) => event.type === 'chat.tool_result');
    expect(toolResult).toMatchObject({ toolCallId: 'c1', output: 'ok', isError: false });

    const committed = ws.events.filter(
      (event) => event.type === 'chat.message' && event.role === 'assistant'
    );
    expect(committed).toHaveLength(1);
    expect(committed[0]).toMatchObject({ content: 'Hello world' });

    const statuses = ws.events.filter((event) => event.type === 'session.status');
    expect(statuses[0]).toMatchObject({ provider: 'dsh', isProcessing: true });
    expect(statuses[statuses.length - 1]).toMatchObject({ provider: 'dsh', isProcessing: false });
  });

  it('passes headless flags and injects the selected model through a patch overlay', async () => {
    setEvents([
      { type: 'session', sessionId: 'session-test-2', cwd: projectDir },
      { type: 'final', text: 'done' },
    ]);

    const ws = makeWs();
    await runDsh(
      'do the thing',
      { projectPath: projectDir, sessionId: 'session-test-2', model: 'deepseek-v4-pro' },
      ws
    );

    const argv: string[] = JSON.parse(readFileSync(argvFile, 'utf8'));
    expect(argv.slice(0, 2)).toEqual(['--profile', 'headless']);
    expect(argv).toContain('--json');
    expect(argv).toContain('--session-id');
    expect(argv[argv.indexOf('--session-id') + 1]).toBe('session-test-2');
    expect(argv[argv.indexOf('--patch') + 1]).toMatch(/model\.yml$/);
    expect(argv[argv.length - 1]).toBe('do the thing');

    const patch = readFileSync(`${argvFile}.patch`, 'utf8');
    expect(patch).toContain('- id: agent-default-model');
    expect(patch).toContain('model: "deepseek-v4-pro"');
  });

  it('maps the CCUI permission mode onto the dsh sandbox policy', async () => {
    setEvents([
      { type: 'session', sessionId: 'session-perm-1', cwd: projectDir },
      { type: 'final', text: 'ok' },
    ]);

    await runDsh('read only', { projectPath: projectDir }, makeWs());
    expect(readFileSync(`${argvFile}.env`, 'utf8')).toBe('workspace-write');

    await runDsh(
      'write anywhere',
      { projectPath: projectDir, permissionMode: 'bypassPermissions' },
      makeWs()
    );
    expect(readFileSync(`${argvFile}.env`, 'utf8')).toBe('danger-full-access');

    await runDsh(
      'edit files',
      { projectPath: projectDir, permissionMode: 'acceptEdits' },
      makeWs()
    );
    expect(readFileSync(`${argvFile}.env`, 'utf8')).toBe('workspace-write');
  });

  it('emits an error event and rejects on a non-zero exit', async () => {
    setEvents([
      { type: 'session', sessionId: 'session-test-3', cwd: projectDir },
      { type: 'status', phase: 'turn_end', turn: 1, reason: { kind: 'error' } },
    ]);
    process.env.FAKE_DSH_EXIT = '1';

    const ws = makeWs();
    await expect(runDsh('fail', { projectPath: projectDir }, ws)).rejects.toThrow(
      /dsh exited with code 1/
    );

    const errorEvent = ws.events.find((event) => event.type === 'error');
    expect(errorEvent).toBeDefined();
    expect(String(errorEvent?.error)).toContain('turn ended: error');
  });

  it('aborts a running session and clears its active state', async () => {
    setEvents([{ type: 'session', sessionId: 'session-hang-1', cwd: projectDir }]);
    process.env.FAKE_DSH_HANG = '1';

    const ws = makeWs();
    const runPromise = runDsh('hang', { projectPath: projectDir }, ws).then(
      () => null,
      (reason: unknown) => reason
    );

    let activeId: string | undefined;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      // Wait for the opening `session` event to remap the pending id.
      const match = getActiveDshSessions().find((session) => session.id === 'session-hang-1');
      if (match) {
        activeId = match.id;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    expect(activeId).toBe('session-hang-1');
    expect(abortDshSession(activeId!)).toBe(true);
    expect(isDshSessionActive(activeId!)).toBe(false);

    // Abort is a normal outcome: the run resolves without a red error.
    expect(await runPromise).toBeNull();
    expect(ws.events.some((event) => event.type === 'error')).toBe(false);
    const lastStatus = ws.events.filter((event) => event.type === 'session.status').pop();
    expect(lastStatus).toMatchObject({ provider: 'dsh', isProcessing: false });
  });

  it('reports an actionable error when the binary cannot be spawned', async () => {
    process.env.DSH_CLI_PATH = path.join(workDir, 'missing-dsh');

    const ws = makeWs();
    await expect(runDsh('hi', { projectPath: projectDir }, ws)).rejects.toThrow(
      /dsh CLI not found at/
    );

    const errorEvent = ws.events.find((event) => event.type === 'error');
    expect(String(errorEvent?.error)).toContain('DSH_CLI_PATH');
    // The processing indicator must be cleared so the UI stops spinning.
    const lastStatus = ws.events.filter((event) => event.type === 'session.status').pop();
    expect(lastStatus).toMatchObject({ isProcessing: false });
  });
});
