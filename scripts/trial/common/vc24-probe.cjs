// scripts/trial/common/vc24-probe.cjs
// vc-24 helper: WS to /ws/inbox + trigger(s), capture inbox.snapshot frames.
// STRATEGY env: force (default) | bridge | both
const WebSocket = require('ws');
const { spawnSync } = require('child_process');
const http = require('http');
const url = `ws://localhost:3001/ws/inbox?token=${encodeURIComponent(process.env.TOK)}`;
const ws = new WebSocket(url);
const frames = [];
let openedAt = 0,
  forceStartedAt = 0,
  bridgeStartedAt = 0,
  triggerJson = null,
  newId = null,
  bridgeStatus = null;
const STRATEGY = process.env.STRATEGY || 'force';
const SID = process.env.SID;
const log = (...a) => console.error('[D]', Date.now(), ...a);
function finish() {
  const out = {
    strategy: STRATEGY,
    openedAt,
    forceStartedAt,
    bridgeStartedAt,
    triggerJson,
    newId,
    bridgeStatus,
    framesCount: frames.length,
    frames: frames.map((f) => ({
      at: f.at,
      delta_open: openedAt ? f.at - openedAt : null,
      delta_force: forceStartedAt ? f.at - forceStartedAt : null,
      delta_bridge: bridgeStartedAt ? f.at - bridgeStartedAt : null,
      type: f.parsed?.type,
      version: f.parsed?.snapshot?.version,
      unread_count: f.parsed?.snapshot?.unread_count,
      ids: f.parsed?.snapshot?.items?.map((i) => i.id) || null,
      containsNewId:
        newId != null && !!f.parsed?.snapshot?.items?.some((i) => i.id === Number(newId)),
    })),
  };
  console.log(JSON.stringify(out, null, 2));
  try {
    ws.close();
  } catch (_) {}
  setTimeout(() => process.exit(0), 200);
}
ws.on('open', () => {
  openedAt = Date.now();
  log('OPEN');
});
ws.on('message', (d) => {
  let p;
  try {
    p = JSON.parse(d.toString());
  } catch (_) {}
  log('MSG', d.length, p?.type, 'v=' + p?.snapshot?.version);
  frames.push({ at: Date.now(), parsed: p });
});
ws.on('close', (c) => log('CLOSE', c));
ws.on('error', (e) => log('ERR', e.message));
function doForce(done) {
  forceStartedAt = Date.now();
  log('TRIGGER force');
  const r = spawnSync(
    'sh',
    ['scripts/trial/common/force-emit-stuck.sh', '--triage=normal', '--session_id=' + SID],
    { encoding: 'utf8' }
  );
  (r.stdout || '')
    .split('\n')
    .filter(Boolean)
    .forEach((line) => {
      try {
        const j = JSON.parse(line);
        if (j.id && j.type) {
          triggerJson = j;
          newId = Number(j.id);
        }
      } catch (_) {}
    });
  log('TRIGGER done newId=' + newId);
  done();
}
function doBridge(done) {
  bridgeStartedAt = Date.now();
  log('BRIDGE');
  const body = JSON.stringify({
    source: 'messages',
    event_type: 'message_created',
    session_id: SID,
    project_path: process.cwd(),
    source_pk: String((triggerJson && triggerJson.source_pk) || Date.now()),
    payload: { type: 'triage:investigate', synthetic: true, vc24_bridge: true },
  });
  const req = http.request(
    {
      method: 'POST',
      host: 'localhost',
      port: 3001,
      path: '/api/_debug/events:emit',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    },
    (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => {
        bridgeStatus = { http: res.statusCode, body: b.slice(0, 200) };
        log('BRIDGE done', res.statusCode);
        done();
      });
    }
  );
  req.on('error', (e) => {
    bridgeStatus = { error: e.message };
    done();
  });
  req.write(body);
  req.end();
}
setTimeout(() => {
  const after = () => setTimeout(finish, 2500);
  if (STRATEGY === 'force') doForce(after);
  else if (STRATEGY === 'bridge') doBridge(after);
  else if (STRATEGY === 'both') doForce(() => setTimeout(() => doBridge(after), 200));
  else after();
}, 500);
