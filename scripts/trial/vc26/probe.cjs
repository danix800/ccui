// scripts/trial/vc26/probe.cjs
// vc-26 Part A: two WS clients to /ws/inbox, POST mark-seen, both must
// receive {type:'inbox.unread', unread_count:0} within 2s.
//
// Env: TOK (JWT), BASE_HOST (default localhost), BASE_PORT (default 3001).
const WebSocket = require('ws');
const http = require('http');

const HOST = process.env.BASE_HOST || 'localhost';
const PORT = Number(process.env.BASE_PORT || 3001);
const TOK = process.env.TOK;
if (!TOK) {
  console.error('TOK env required');
  process.exit(2);
}

const url = `ws://${HOST}:${PORT}/ws/inbox?token=${encodeURIComponent(TOK)}`;
const log = (...a) => console.error('[D]', Date.now(), ...a);

function makeProbe(label) {
  const ws = new WebSocket(url);
  const state = { label, openedAt: 0, frames: [], errors: [], unreadFrame: null };
  ws.on('open', () => {
    state.openedAt = Date.now();
    log(label, 'OPEN');
  });
  ws.on('message', (d) => {
    let p;
    try {
      p = JSON.parse(d.toString());
    } catch (e) {
      state.errors.push({ at: Date.now(), err: 'parse_err' });
      return;
    }
    const rec = { at: Date.now(), type: p?.type, raw: p };
    state.frames.push(rec);
    log(label, 'MSG', p?.type, 'unread=' + p?.unread_count, 'v=' + p?.snapshot?.version);
    if (p?.type === 'inbox.unread') {
      state.unreadFrame = rec;
    }
  });
  ws.on('error', (e) => {
    log(label, 'ERR', e.message);
    state.errors.push({ at: Date.now(), err: e.message });
  });
  ws.on('close', (c) => log(label, 'CLOSE', c));
  state.ws = ws;
  return state;
}

function waitOpen(probe, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (probe.openedAt) return resolve();
    const start = Date.now();
    const t = setInterval(() => {
      if (probe.openedAt) {
        clearInterval(t);
        return resolve();
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(t);
        return reject(new Error(`probe ${probe.label} did not open in ${timeoutMs}ms`));
      }
    }, 50);
  });
}

function postMarkSeen() {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        method: 'POST',
        host: HOST,
        port: PORT,
        path: '/api/inbox/mark-seen',
        headers: {
          Authorization: `Bearer ${TOK}`,
          'Content-Type': 'application/json',
          'Content-Length': 0,
        },
      },
      (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve({ status: res.statusCode, body: b }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  const a = makeProbe('A');
  const b = makeProbe('B');
  await Promise.all([waitOpen(a, 3000), waitOpen(b, 3000)]);
  // Small grace so the userId registration map populates before we trigger.
  await new Promise((r) => setTimeout(r, 200));

  const triggerAt = Date.now();
  log('TRIGGER mark-seen');
  const httpRes = await postMarkSeen();
  log('TRIGGER http', httpRes.status, httpRes.body);

  // Wait up to 2s after trigger for both probes to receive inbox.unread.
  const deadline = triggerAt + 2000;
  await new Promise((resolve) => {
    const t = setInterval(() => {
      const okA = a.unreadFrame && a.unreadFrame.at >= triggerAt;
      const okB = b.unreadFrame && b.unreadFrame.at >= triggerAt;
      if (okA && okB) {
        clearInterval(t);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(t);
        resolve();
      }
    }, 25);
  });

  const summarize = (p) => ({
    label: p.label,
    openedAt: p.openedAt,
    framesCount: p.frames.length,
    types: p.frames.map((f) => f.type),
    unreadFrame: p.unreadFrame
      ? {
          at: p.unreadFrame.at,
          deltaTrigger: p.unreadFrame.at - triggerAt,
          unread_count: p.unreadFrame.raw.unread_count,
        }
      : null,
    errors: p.errors,
  });

  const out = {
    triggerAt,
    httpRes,
    deadlineMs: 2000,
    probeA: summarize(a),
    probeB: summarize(b),
    pass:
      httpRes.status === 200 &&
      a.unreadFrame &&
      b.unreadFrame &&
      a.unreadFrame.raw.unread_count === 0 &&
      b.unreadFrame.raw.unread_count === 0 &&
      a.unreadFrame.at - triggerAt <= 2000 &&
      b.unreadFrame.at - triggerAt <= 2000,
  };
  console.log(JSON.stringify(out, null, 2));

  try {
    a.ws.close();
  } catch (_) {}
  try {
    b.ws.close();
  } catch (_) {}
  setTimeout(() => process.exit(out.pass ? 0 : 1), 200);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(2);
});
