#!/usr/bin/env node
// vc-20 (M4.1) — /ws/hub cold-start snapshot
//
// Spec: docs/superpowers/plans/2026-06-06-conductor-trial-test-plan.md §M4.1.
// Handler under test: server/index/ws-hub-handler.ts:34-47 — sends a single
// {type:'hub.snapshot', snapshot} frame on connection IF
// getCurrentSnapshot() (server/services/hub-agent/index.ts:102) returns a
// non-null snapshot. Empty rankings table → snapshot null → no frame.
//
// This fixture:
//   1. Reads dev-server port from .claude-code-ui/dev-server.json
//   2. Logs in via scripts/trial/common/login.sh (TOK)
//   3. Opens ws://localhost:<port>/ws/hub?token=<TOK>
//   4. Waits up to 2.5s for the first JSON frame
//   5. Emits a JSON verdict with frameReceived, deltaMs, payload

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { WebSocket } from 'ws';

const cwd = process.cwd();
const dev = JSON.parse(readFileSync(`${cwd}/.claude-code-ui/dev-server.json`, 'utf8'));
const port = dev.server.port;

const tok = execFileSync('scripts/trial/common/login.sh', { encoding: 'utf8' }).trim();
if (!tok) {
  console.error('login failed (empty token)');
  process.exit(2);
}

const url = `ws://localhost:${port}/ws/hub?token=${tok}`;
const t0 = Date.now();
const ws = new WebSocket(url, {
  headers: { Authorization: `Bearer ${tok}` },
});

let firstFrame = null;
let firstFrameAt = null;
let openedAt = null;

ws.on('open', () => {
  openedAt = Date.now();
});

ws.on('message', (data) => {
  if (firstFrame) return;
  firstFrameAt = Date.now();
  try {
    firstFrame = JSON.parse(data.toString());
  } catch (err) {
    firstFrame = { __parseError: String(err), raw: data.toString().slice(0, 500) };
  }
});

ws.on('error', (err) => {
  console.error('ws error:', err.message);
});

const TIMEOUT_MS = 2500;
setTimeout(() => {
  const now = Date.now();
  const verdict = {
    url,
    t0,
    openedAt,
    openDeltaMs: openedAt ? openedAt - t0 : null,
    firstFrameAt,
    frameDeltaMs: firstFrameAt ? firstFrameAt - t0 : null,
    frameWithinBudgetMs: TIMEOUT_MS,
    frameReceived: !!firstFrame,
    payloadType: firstFrame?.type ?? null,
    snapshotPresent: !!firstFrame?.snapshot,
    payload: firstFrame,
    elapsedMs: now - t0,
  };
  console.log(JSON.stringify(verdict, null, 2));
  try { ws.close(); } catch (_) {}
  process.exit(0);
}, TIMEOUT_MS);
