#!/usr/bin/env node

/**
 * Memory Stress Test Script
 *
 * Simulates high-pressure scenarios against a running Claude Code UI server
 * and reports memory usage changes for each scenario.
 *
 * Usage:
 *   node scripts/memory-stress-test.js [--port PORT] [--base-url URL]
 *
 * The server must be running before executing this script.
 */

const http = require('http');

// ──────────────────────────────────────────────────────────────────────────────
// Configuration
// ──────────────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
let BASE_URL = 'http://localhost:3001';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) {
    BASE_URL = `http://localhost:${args[i + 1]}`;
    i++;
  } else if (args[i] === '--base-url' && args[i + 1]) {
    BASE_URL = args[i + 1];
    i++;
  }
}

const SCENARIOS = {
  rapidSessions: { iterations: 50, label: 'Rapid session create/destroy' },
  burstRequests: { iterations: 200, label: 'Burst HTTP requests' },
  websocketChurn: { connections: 30, label: 'WebSocket connect/disconnect churn' },
};

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

function fetch(urlPath, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE_URL);
    const reqOptions = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    };

    const req = http.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, data });
        }
      });
    });

    req.on('error', reject);

    if (options.body) {
      req.write(JSON.stringify(options.body));
    }
    req.end();
  });
}

async function getMemorySnapshot() {
  try {
    const res = await fetch('/api/debug/memory');
    if (res.status === 200) {
      return res.data;
    }
    return null;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const sign = bytes < 0 ? '-' : '+';
  const abs = Math.abs(bytes);
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(abs) / Math.log(1024));
  return `${sign}${(abs / Math.pow(1024, i)).toFixed(2)} ${units[i]}`;
}

function printMemoryReport(label, before, after) {
  if (!before || !after) {
    console.log(`  [SKIP] Could not get memory data for: ${label}`);
    return;
  }

  const bMem = before.processMemory;
  const aMem = after.processMemory;

  console.log(`\n  ┌─ ${label}`);
  console.log(`  │  RSS:       ${formatBytes(bMem.rss)} → ${formatBytes(aMem.rss)}  (${formatBytes(aMem.rss - bMem.rss)})`);
  console.log(`  │  Heap Used: ${formatBytes(bMem.heapUsed)} → ${formatBytes(aMem.heapUsed)}  (${formatBytes(aMem.heapUsed - bMem.heapUsed)})`);
  console.log(`  │  Heap Total:${formatBytes(bMem.heapTotal)} → ${formatBytes(aMem.heapTotal)}  (${formatBytes(aMem.heapTotal - bMem.heapTotal)})`);
  console.log(`  │  External:  ${formatBytes(bMem.external)} → ${formatBytes(aMem.external)}  (${formatBytes(aMem.external - bMem.external)})`);
  console.log(`  └─`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ──────────────────────────────────────────────────────────────────────────────
// Scenarios
// ──────────────────────────────────────────────────────────────────────────────

async function scenarioBurstRequests() {
  const label = SCENARIOS.burstRequests.label;
  const iterations = SCENARIOS.burstRequests.iterations;

  console.log(`\n▶ ${label} (${iterations} requests)...`);

  const before = await getMemorySnapshot();

  // Fire rapid requests to various endpoints
  const endpoints = [
    '/api/debug/memory',
    '/api/debug/memory/event-listeners',
    '/api/debug/memory/samples',
    '/api/health',
  ];

  const promises = [];
  for (let i = 0; i < iterations; i++) {
    const ep = endpoints[i % endpoints.length];
    promises.push(fetch(ep).catch(() => null));
  }

  await Promise.all(promises);
  await sleep(1000); // Let GC settle

  const after = await getMemorySnapshot();
  printMemoryReport(label, before, after);
}

async function scenarioWebSocketChurn() {
  const label = SCENARIOS.websocketChurn.label;
  const count = SCENARIOS.websocketChurn.connections;

  console.log(`\n▶ ${label} (${count} connections)...`);

  const before = await getMemorySnapshot();

  // We'll use raw TCP to simulate WebSocket upgrade attempts
  // since we don't want to add ws dependency to this script
  const connectPromises = [];

  for (let i = 0; i < count; i++) {
    connectPromises.push(
      new Promise((resolve) => {
        const url = new URL(BASE_URL);
        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port,
            path: '/ws',
            method: 'GET',
            headers: {
              Upgrade: 'websocket',
              Connection: 'Upgrade',
              'Sec-WebSocket-Key': Buffer.from(Math.random().toString()).toString('base64'),
              'Sec-WebSocket-Version': '13',
            },
          },
          (res) => {
            res.on('data', () => {});
            res.on('end', resolve);
          }
        );
        req.on('error', resolve);
        req.on('upgrade', (_res, socket) => {
          // Immediately close the connection
          socket.end();
          resolve();
        });
        req.end();
      })
    );
  }

  await Promise.all(connectPromises);
  await sleep(1000);

  const after = await getMemorySnapshot();
  printMemoryReport(label, before, after);
}

async function scenarioRepeatedEndpointHits() {
  const label = 'Repeated single-endpoint hammering';
  const iterations = 500;

  console.log(`\n▶ ${label} (${iterations} requests to /api/debug/memory)...`);

  const before = await getMemorySnapshot();

  for (let i = 0; i < iterations; i++) {
    await fetch('/api/debug/memory').catch(() => null);
  }

  await sleep(1000);

  const after = await getMemorySnapshot();
  printMemoryReport(label, before, after);
}

// ──────────────────────────────────────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  Memory Stress Test — Claude Code UI');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Target: ${BASE_URL}`);
  console.log(`  Time:   ${new Date().toISOString()}`);

  // Verify server is running and debug endpoints are available
  const initial = await getMemorySnapshot();
  if (!initial) {
    console.error('\n✗ Cannot reach debug memory endpoint.');
    console.error(`  Make sure the server is running at ${BASE_URL}`);
    console.error('  and debug routes are enabled (development mode).');
    process.exit(1);
  }

  console.log(`\n  Initial memory:`);
  console.log(`    RSS:        ${formatBytes(initial.processMemory.rss)}`);
  console.log(`    Heap Used:  ${formatBytes(initial.processMemory.heapUsed)}`);
  console.log(`    Heap Total: ${formatBytes(initial.processMemory.heapTotal)}`);
  console.log(`    Uptime:     ${initial.uptime.toFixed(1)}s`);

  // Run scenarios sequentially
  await scenarioBurstRequests();
  await scenarioWebSocketChurn();
  await scenarioRepeatedEndpointHits();

  // Final summary
  const final = await getMemorySnapshot();
  if (initial && final) {
    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('  Overall Memory Change');
    console.log('═══════════════════════════════════════════════════════════════');
    printMemoryReport('Start → End', initial, final);
  }

  // Event listener stats
  try {
    const listenerRes = await fetch('/api/debug/memory/event-listeners');
    if (listenerRes.status === 200) {
      const stats = listenerRes.data;
      console.log('\n  Event Listener Stats:');
      if (stats.process) {
        console.log(`    Process listeners: ${stats.process.totalListeners} (max: ${stats.process.maxListeners})`);
      }
      if (stats.websocketServer) {
        console.log(`    WS server listeners: ${stats.websocketServer.totalListeners}`);
        console.log(`    Connected WS clients: ${stats.websocketServer.connectedClients}`);
      }
      if (stats.ptySessions) {
        console.log(`    Active PTY sessions: ${stats.ptySessions.activeCount}`);
      }
    }
  } catch {
    // Ignore
  }

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('  Stress test complete.');
  console.log('═══════════════════════════════════════════════════════════════\n');
}

main().catch((err) => {
  console.error('Stress test failed:', err);
  process.exit(1);
});
