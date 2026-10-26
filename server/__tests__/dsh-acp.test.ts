/**
 * Tests for the DSH ACP runtime.
 *
 * A fake ACP server speaks NDJSON JSON-RPC on stdio, mirroring the subset of
 * `dsh --profile acp` that CCUI drives: initialize, session/new|resume,
 * set_config_option, prompt, updates, request_permission, close, cancel.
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

import {
  abortDshAcpSession,
  DshAcpUnavailableError,
  isDshAcpSessionActive,
  resolveDshPermission,
  runDshAcp,
} from '@server/dsh-acp';

const SESSION_ID = 'session-acp-1';
const PERMISSION_RPC_ID = 5000;

const FAKE_ACP_BODY = String.raw`
const fs = require('fs');
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const stateFile = process.env.FAKE_ACP_STATE;
const record = (obj) => {
  if (!stateFile) return;
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(stateFile, 'utf8') || '{}'); } catch (e) {}
  fs.writeFileSync(stateFile, JSON.stringify({ ...prev, ...obj }));
};

let buf = '';
let promptId = null;
let permissionAnswer = null;
const sid = 'session-acp-1';

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { continue; }
    handle(msg);
  }
});

function finishTurn() {
  const allowed = !permissionAnswer || permissionAnswer.outcome.optionId !== 'reject-once';
  out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: allowed ? 'written' : 'denied' } }] } } });
  out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } } } });
  out({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } });
}

function handle(msg) {
  if (msg.method === 'initialize') {
    out({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (msg.method === 'session/new') {
    record({ newCwd: msg.params.cwd, mcpServers: msg.params.mcpServers });
    const tupleMode = process.env.FAKE_ACP_TUPLE_MODEL === '1';
    const flashValue = tupleMode ? JSON.stringify(['deepseek-official', 'deepseek-v4-flash']) : 'deepseek-official/deepseek-flash';
    const proValue = tupleMode ? JSON.stringify(['deepseek-official', 'deepseek-v4-pro']) : 'deepseek-official/deepseek-v4-pro';
    out({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid, configOptions: [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: flashValue, options: [{ group: 'deepseek-official', name: 'DeepSeek', options: [{ value: flashValue, name: 'Flash' }, { value: proValue, name: 'Pro' }] }] }] } });
    return;
  }
  if (msg.method === 'session/resume') {
    if (process.env.FAKE_ACP_NO_RESUME === '1') {
      out({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'session is not resumable' } });
      return;
    }
    record({ resumedSessionId: msg.params.sessionId });
    out({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [] } });
    return;
  }
  if (msg.method === 'session/set_config_option') {
    record({ setConfig: msg.params });
    out({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [] } });
    return;
  }
  if (msg.method === 'session/close') {
    out({ jsonrpc: '2.0', id: msg.id, result: {} });
    return;
  }
  if (msg.method === 'session/cancel') {
    record({ cancelled: msg.params.sessionId });
    if (promptId !== null) out({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'cancelled' } });
    return;
  }
  if (msg.method === 'session/prompt') {
    promptId = msg.id;
    record({ prompt: msg.params.prompt, promptCwd: msg.params.sessionId });
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking...' } } } });
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Let me write.' } } } });
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'write_file', status: 'in_progress', rawInput: { path: '/etc/x' } } } });
    if (process.env.FAKE_ACP_NO_PERMISSION === '1') { finishTurn(); return; }
    out({ jsonrpc: '2.0', id: ${PERMISSION_RPC_ID}, method: 'session/request_permission', params: { sessionId: sid, toolCall: { toolCallId: 'call-1' }, options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }, { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }] } });
    // Hang with the permission still pending so the abort path is exercised.
    if (process.env.FAKE_ACP_HANG === '1') return;
    return;
  }
  if (msg.id === ${PERMISSION_RPC_ID} && msg.result) {
    permissionAnswer = msg.result;
    record({ permission: msg.result });
    finishTurn();
  }
}
`;

interface SentEvent {
  type: string;
  [key: string]: unknown;
}

let workDir: string;
let fakeCli: string;
let stateFile: string;
let projectDir: string;
const originalEnv = { ...process.env };

function makeWs(
  allow: boolean,
  autoAnswer = true
): { send: (data: unknown) => void; events: SentEvent[] } {
  const events: SentEvent[] = [];
  return {
    events,
    send: (data: unknown) => {
      const event = data as SentEvent;
      events.push(event);
      if (
        autoAnswer &&
        event.type === 'permission.request' &&
        typeof event.requestId === 'string'
      ) {
        // Mimic the UI round trip: answer after the event is delivered.
        setTimeout(() => resolveDshPermission(event.requestId as string, allow), 0);
      }
    },
  };
}

function readState(): Record<string, unknown> {
  return JSON.parse(readFileSync(stateFile, 'utf8') || '{}') as Record<string, unknown>;
}

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), 'ccui-dsh-acp-'));
  projectDir = path.join(workDir, 'project');
  fakeCli = path.join(workDir, 'fake-acp.cjs');
  stateFile = path.join(workDir, 'state.json');
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(fakeCli, `#!${process.execPath}\n${FAKE_ACP_BODY}`, 'utf8');
  chmodSync(fakeCli, 0o755);
  process.env.DSH_CLI_PATH = fakeCli;
  process.env.FAKE_ACP_STATE = stateFile;
});

afterEach(() => {
  delete process.env.FAKE_ACP_HANG;
  delete process.env.FAKE_ACP_NO_PERMISSION;
  delete process.env.FAKE_ACP_NO_RESUME;
  delete process.env.FAKE_ACP_TUPLE_MODEL;
  process.env.DSH_CLI_PATH = fakeCli;
  if (existsSync(stateFile)) rmSync(stateFile);
});

afterAll(() => {
  process.env.DSH_CLI_PATH = originalEnv.DSH_CLI_PATH;
  if (originalEnv.DSH_CLI_PATH === undefined) delete process.env.DSH_CLI_PATH;
  delete process.env.FAKE_ACP_STATE;
  rmSync(workDir, { recursive: true, force: true });
});

describe('runDshAcp', () => {
  it('creates a session, streams updates and surfaces a permission request', async () => {
    const ws = makeWs(true);
    await runDshAcp('write outside', { projectPath: projectDir }, ws);

    const created = ws.events.find((event) => event.type === 'session.created');
    expect(created).toMatchObject({
      provider: 'dsh',
      sessionId: SESSION_ID,
      providerSessionId: SESSION_ID,
      cwd: projectDir,
    });

    const deltas = ws.events.filter((event) => event.type === 'chat.delta');
    expect(deltas.map((event) => event.kind)).toEqual(['thinking', 'message', 'message']);

    const toolCall = ws.events.find((event) => event.type === 'chat.tool_call');
    expect(toolCall).toMatchObject({
      toolCallId: 'call-1',
      toolName: 'write_file',
      input: { path: '/etc/x' },
    });

    const permission = ws.events.find((event) => event.type === 'permission.request');
    expect(permission).toMatchObject({
      provider: 'dsh',
      toolName: 'write_file',
      input: { path: '/etc/x' },
    });

    const toolResult = ws.events.find((event) => event.type === 'chat.tool_result');
    expect(toolResult).toMatchObject({
      toolCallId: 'call-1',
      output: 'written',
      isError: false,
    });

    expect(readState().permission).toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    });

    const committed = ws.events.filter(
      (event) => event.type === 'chat.message' && event.role === 'assistant'
    );
    expect(committed.map((event) => event.content)).toEqual(['Let me write.', 'Done.']);

    const statuses = ws.events.filter((event) => event.type === 'session.status');
    expect(statuses[0]).toMatchObject({ isProcessing: true });
    expect(statuses[statuses.length - 1]).toMatchObject({ isProcessing: false });
  });

  it('rejects the tool call when the user denies permission', async () => {
    const ws = makeWs(false);
    await runDshAcp('write outside', { projectPath: projectDir }, ws);

    expect(readState().permission).toEqual({
      outcome: { outcome: 'selected', optionId: 'reject-once' },
    });
    expect(ws.events.find((event) => event.type === 'chat.tool_result')).toMatchObject({
      isError: true,
      output: 'denied',
    });
  });

  it('applies the selected model through set_config_option', async () => {
    const ws = makeWs(true);
    await runDshAcp('hi', { projectPath: projectDir, model: 'deepseek-v4-pro' }, ws);

    expect(readState().setConfig).toMatchObject({
      sessionId: SESSION_ID,
      configId: 'model',
      value: 'deepseek-official/deepseek-v4-pro',
    });
  });

  it('matches the JSON-tuple model values the real ACP server advertises', async () => {
    process.env.FAKE_ACP_TUPLE_MODEL = '1';
    const ws = makeWs(true);
    await runDshAcp('hi', { projectPath: projectDir, model: 'deepseek-v4-flash' }, ws);

    expect(readState().setConfig).toMatchObject({
      configId: 'model',
      value: JSON.stringify(['deepseek-official', 'deepseek-v4-flash']),
    });
  });

  it('resumes an existing session and falls back to a new one when resume fails', async () => {
    const resumed = makeWs(true);
    await runDshAcp('continue', { projectPath: projectDir, sessionId: 'session-old' }, resumed);
    expect(readState().resumedSessionId).toBe('session-old');
    expect(resumed.events.some((event) => event.type === 'session.created')).toBe(false);

    process.env.FAKE_ACP_NO_RESUME = '1';
    const fresh = makeWs(true);
    await runDshAcp('continue', { projectPath: projectDir, sessionId: 'session-old' }, fresh);
    expect(fresh.events.some((event) => event.type === 'session.created')).toBe(true);
  });

  it('cancels a running turn and dismisses a pending permission', async () => {
    process.env.FAKE_ACP_HANG = '1';
    // Do not answer: the permission must still be pending when the turn aborts.
    const ws = makeWs(true, false);
    const run = runDshAcp('hang', { projectPath: projectDir }, ws);

    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (ws.events.some((event) => event.type === 'permission.request')) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(ws.events.some((event) => event.type === 'permission.request')).toBe(true);
    expect(isDshAcpSessionActive(SESSION_ID)).toBe(true);
    expect(abortDshAcpSession(SESSION_ID)).toBe(true);

    await run;
    expect(ws.events.some((event) => event.type === 'error')).toBe(false);

    // The banner must be dismissed when the turn is gone.
    const cancelled = ws.events.find((event) => event.type === 'permission.cancelled');
    expect(cancelled).toMatchObject({ provider: 'dsh' });

    const lastStatus = ws.events.filter((event) => event.type === 'session.status').pop();
    expect(lastStatus).toMatchObject({ isProcessing: false });
  });

  it('tells the user when the requested model is not in the catalog', async () => {
    const ws = makeWs(true);
    await runDshAcp('hi', { projectPath: projectDir, model: 'no-such-model' }, ws);

    const note = ws.events.find(
      (event) => event.type === 'chat.message' && event.role === 'system'
    );
    expect(String(note?.content)).toContain('not available');
    expect(readState().setConfig).toBeUndefined();
  });

  it('reports ACP as unavailable when the binary cannot be spawned', async () => {
    process.env.DSH_CLI_PATH = path.join(workDir, 'missing-dsh');
    const ws = makeWs(true);

    await expect(runDshAcp('hi', { projectPath: projectDir }, ws)).rejects.toBeInstanceOf(
      DshAcpUnavailableError
    );
  });
});
