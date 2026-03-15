#!/usr/bin/env node

/**
 * Frontend Memory Profiling Script
 *
 * Uses Playwright + CDP to profile browser-side memory in Claude Code UI.
 * Runs multiple scenarios (idle, session switching, scrolling, sidebar ops,
 * settings panel, WebSocket reconnect) and collects JS heap / DOM-node metrics.
 *
 * Usage:
 *   node scripts/frontend-memory-profile.js [--url URL]
 *
 * Requires: npx playwright install chromium
 */

import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// ── Config ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
let FRONTEND_URL = 'http://localhost:5175';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--url' && args[i + 1]) {
    FRONTEND_URL = args[i + 1];
    i++;
  }
}

const LOGIN_USER = 'test';
const LOGIN_PASS = 'test1234';

// ── Helpers ─────────────────────────────────────────────────────────────────

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const sign = bytes < 0 ? '-' : '+';
  const abs = Math.abs(bytes);
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(abs) / Math.log(1024)), units.length - 1);
  return `${sign === '+' && bytes > 0 ? '' : sign}${(abs / Math.pow(1024, i)).toFixed(2)} ${units[i]}`;
}

function formatDelta(bytes) {
  const sign = bytes >= 0 ? '+' : '';
  return sign + formatBytes(bytes);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Collect memory snapshot via CDP */
async function collectSnapshot(cdp, page) {
  // Force GC first for consistent readings
  try {
    await cdp.send('Runtime.evaluate', {
      expression: 'if (typeof gc === "function") gc()',
      awaitPromise: false,
    });
    await sleep(500);
  } catch {
    // gc may not be available
  }

  // Get CDP performance metrics
  const { metrics } = await cdp.send('Performance.getMetrics');
  const metricsMap = {};
  for (const m of metrics) metricsMap[m.name] = m.value;

  // Get performance.memory from page context
  const perfMemory = await page.evaluate(() => {
    const m = performance.memory;
    return m
      ? {
          usedJSHeapSize: m.usedJSHeapSize,
          totalJSHeapSize: m.totalJSHeapSize,
          jsHeapSizeLimit: m.jsHeapSizeLimit,
        }
      : null;
  });

  // Count DOM nodes
  const domNodes = await page.evaluate(() => document.querySelectorAll('*').length);

  // Count event listeners via CDP
  let listenerCount = 0;
  try {
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: `
        (function() {
          const all = document.querySelectorAll('*');
          let count = 0;
          // We count inline handlers as a proxy
          for (const el of all) {
            const attrs = el.attributes;
            for (let i = 0; i < attrs.length; i++) {
              if (attrs[i].name.startsWith('on')) count++;
            }
          }
          return count;
        })()
      `,
      returnByValue: true,
    });
    listenerCount = result.value || 0;
  } catch {
    // ignore
  }

  return {
    timestamp: Date.now(),
    jsHeap: perfMemory,
    domNodes,
    listenerCount,
    cdpMetrics: {
      Nodes: metricsMap.Nodes || 0,
      JSEventListeners: metricsMap.JSEventListeners || 0,
      Documents: metricsMap.Documents || 0,
      Frames: metricsMap.Frames || 0,
      LayoutObjects: metricsMap.LayoutObjects || 0,
      JSHeapUsedSize: metricsMap.JSHeapUsedSize || 0,
      JSHeapTotalSize: metricsMap.JSHeapTotalSize || 0,
    },
  };
}

/** Force garbage collection via CDP */
async function forceGC(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  await sleep(1000);
}

// ── Login ───────────────────────────────────────────────────────────────────

async function login(page) {
  console.log('  Logging in...');
  await page.goto(FRONTEND_URL, { waitUntil: 'networkidle' });

  // Check if already logged in
  const loginForm = page.locator('[data-testid="login-form"]');
  if ((await loginForm.count()) === 0) {
    console.log('  Already logged in.');
    return;
  }

  await page.fill('[data-testid="username-input"]', LOGIN_USER);
  await page.fill('[data-testid="password-input"]', LOGIN_PASS);
  await page.click('[data-testid="login-button"]');

  // Wait for login to complete – sidebar or projects list appears
  await page.waitForSelector('[data-testid="sidebar"]', { timeout: 10000 });
  console.log('  Login successful.');
  await sleep(2000); // Let initial data load
}

// ── Scenarios ───────────────────────────────────────────────────────────────

async function scenarioIdle(cdp, page) {
  console.log('\n▶ Scenario A: Page Idle (30s, sampling every 5s)');
  const samples = [];

  for (let i = 0; i < 7; i++) {
    const snap = await collectSnapshot(cdp, page);
    samples.push(snap);
    console.log(
      `    [${i * 5}s] Heap: ${formatBytes(snap.cdpMetrics.JSHeapUsedSize)}, DOM: ${snap.domNodes}, Listeners: ${snap.cdpMetrics.JSEventListeners}`
    );
    if (i < 6) await sleep(5000);
  }

  return {
    name: 'Page Idle (30s)',
    samples,
    before: samples[0],
    after: samples[samples.length - 1],
  };
}

async function scenarioSessionSwitching(cdp, page) {
  console.log('\n▶ Scenario B: Session Switching (20 cycles)');

  // Navigate home and ensure projects are visible
  await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  // Find and expand projects to reveal sessions
  const projectItems = page.locator('[data-testid="project-item"]');
  const projectCount = await projectItems.count();

  if (projectCount === 0) {
    console.log('    [SKIP] No projects found. Skipping session switching.');
    return null;
  }

  // Click through all projects to expand them and find sessions
  for (let p = 0; p < Math.min(projectCount, 5); p++) {
    await projectItems.nth(p).click();
    await sleep(500);
  }
  await sleep(1000);

  const sessionItems = page.locator('[data-testid="session-item"]');
  const sessionCount = await sessionItems.count();

  if (sessionCount === 0) {
    console.log('    [SKIP] No sessions found. Skipping session switching.');
    return null;
  }

  console.log(`    Found ${sessionCount} session(s)`);

  const before = await collectSnapshot(cdp, page);

  for (let i = 0; i < 20; i++) {
    try {
      // Re-query visible sessions each iteration since page may change
      const visibleSessions = page.locator('[data-testid="session-item"]:visible');
      const visCount = await visibleSessions.count();
      if (visCount === 0) {
        // Re-expand projects
        const projs = page.locator('[data-testid="project-item"]');
        const pCount = await projs.count();
        for (let p = 0; p < Math.min(pCount, 3); p++) {
          await projs.nth(p).click();
          await sleep(300);
        }
        await sleep(500);
        continue;
      }

      const idx = i % visCount;
      await visibleSessions.nth(idx).click({ timeout: 3000 });
      await sleep(500);

      // Navigate back to home
      await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
      await sleep(500);

      // Re-expand projects after navigation
      const projs2 = page.locator('[data-testid="project-item"]');
      const pCount2 = await projs2.count();
      for (let p = 0; p < Math.min(pCount2, 3); p++) {
        await projs2.nth(p).click();
        await sleep(200);
      }
      await sleep(300);
    } catch (err) {
      console.log(`    [${i + 1}/20] Error: ${err.message.split('\n')[0]}`);
    }

    if ((i + 1) % 5 === 0) {
      const snap = await collectSnapshot(cdp, page);
      console.log(
        `    [${i + 1}/20] Heap: ${formatBytes(snap.cdpMetrics.JSHeapUsedSize)}, DOM: ${snap.domNodes}`
      );
    }
  }

  await forceGC(cdp);
  const after = await collectSnapshot(cdp, page);

  return { name: 'Session Switching (20x)', before, after };
}

async function scenarioMessageScrolling(cdp, page) {
  console.log('\n▶ Scenario C: Message Scrolling (10 cycles)');

  // Ensure projects are expanded to find sessions
  await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
  await sleep(1000);

  const projectItems = page.locator('[data-testid="project-item"]');
  const projectCount = await projectItems.count();
  for (let p = 0; p < Math.min(projectCount, 5); p++) {
    await projectItems.nth(p).click();
    await sleep(500);
  }
  await sleep(500);

  // Find a session to open
  const sessionItems = page.locator('[data-testid="session-item"]');
  const sessionCount = await sessionItems.count();

  if (sessionCount === 0) {
    console.log('    [SKIP] No sessions found. Skipping message scrolling.');
    return null;
  }

  // Click the first visible session
  const visibleSessions = page.locator('[data-testid="session-item"]:visible');
  const visCount = await visibleSessions.count();
  if (visCount === 0) {
    console.log('    [SKIP] No visible sessions. Skipping message scrolling.');
    return null;
  }
  await visibleSessions.first().click({ timeout: 5000 });
  await sleep(2000);

  const before = await collectSnapshot(cdp, page);

  // Find scrollable content area
  const scrollable = page.locator('[data-testid="message-list"], .overflow-y-auto, .overflow-auto').first();
  const exists = (await scrollable.count()) > 0;

  if (!exists) {
    console.log('    [SKIP] No scrollable message area found.');
    return null;
  }

  for (let i = 0; i < 10; i++) {
    // Scroll to top
    await scrollable.evaluate((el) => el.scrollTo(0, 0));
    await sleep(300);

    // Scroll to bottom
    await scrollable.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);

    if ((i + 1) % 5 === 0) {
      const snap = await collectSnapshot(cdp, page);
      console.log(
        `    [${i + 1}/10] Heap: ${formatBytes(snap.cdpMetrics.JSHeapUsedSize)}, DOM: ${snap.domNodes}`
      );
    }
  }

  await forceGC(cdp);
  const after = await collectSnapshot(cdp, page);

  return { name: 'Message Scrolling (10x)', before, after };
}

async function scenarioSidebarOps(cdp, page) {
  console.log('\n▶ Scenario D: Sidebar Operations');

  // Navigate to home first
  await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
  await sleep(1000);

  const before = await collectSnapshot(cdp, page);

  // Part 1: Expand/collapse projects 20 times
  console.log('    Part 1: Expand/collapse projects (20x)');
  const projectItems = page.locator('[data-testid="project-item"]');
  const projectCount = await projectItems.count();

  if (projectCount > 0) {
    for (let i = 0; i < 20; i++) {
      const idx = i % projectCount;
      await projectItems.nth(idx).click();
      await sleep(200);
    }
  }

  const midSnap = await collectSnapshot(cdp, page);
  console.log(
    `    After expand/collapse: Heap: ${formatBytes(midSnap.cdpMetrics.JSHeapUsedSize)}, DOM: ${midSnap.domNodes}`
  );

  // Part 2: Search filter 20 times
  console.log('    Part 2: Search filter (20x)');
  const searchInput = page.locator('input[placeholder*="earch"], input[placeholder*="搜索"], input[placeholder*="ilter"]').first();
  const hasSearch = (await searchInput.count()) > 0;

  if (hasSearch) {
    for (let i = 0; i < 20; i++) {
      await searchInput.fill(`test-query-${i}`);
      await sleep(200);
      await searchInput.fill('');
      await sleep(200);
    }
  } else {
    console.log('    [SKIP] No search input found.');
  }

  await forceGC(cdp);
  const after = await collectSnapshot(cdp, page);

  return { name: 'Sidebar Ops (expand/collapse + search)', before, after };
}

async function scenarioSettingsPanel(cdp, page) {
  console.log('\n▶ Scenario E: Settings Panel (20 open/close cycles)');

  await page.goto(FRONTEND_URL, { waitUntil: 'networkidle' });
  await sleep(2000);

  // Wait for sidebar to be visible
  await page.waitForSelector('[data-testid="sidebar"]', { timeout: 5000 });

  const before = await collectSnapshot(cdp, page);

  // Use visible settings button (desktop, not mobile hidden one)
  const settingsBtn = page.locator('[data-testid="settings-button"]').nth(1);
  const isVisible = await settingsBtn.isVisible();

  if (!isVisible) {
    console.log('    [SKIP] Settings button not visible.');
    return null;
  }

  for (let i = 0; i < 20; i++) {
    // Open settings
    await settingsBtn.click({ timeout: 5000, force: true });
    await sleep(500);

    // Close by pressing Escape
    await page.keyboard.press('Escape');
    await sleep(300);

    if ((i + 1) % 5 === 0) {
      const snap = await collectSnapshot(cdp, page);
      console.log(
        `    [${i + 1}/20] Heap: ${formatBytes(snap.cdpMetrics.JSHeapUsedSize)}, DOM: ${snap.domNodes}, Listeners: ${snap.cdpMetrics.JSEventListeners}`
      );
    }
  }

  await forceGC(cdp);
  const after = await collectSnapshot(cdp, page);

  return { name: 'Settings Panel (20x open/close)', before, after };
}

async function scenarioWebSocketReconnect(cdp, page) {
  console.log('\n▶ Scenario F: WebSocket Reconnect (5 cycles)');

  await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  const before = await collectSnapshot(cdp, page);

  for (let i = 0; i < 5; i++) {
    // Go offline
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await sleep(2000);

    // Go back online
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await sleep(3000);

    const snap = await collectSnapshot(cdp, page);
    console.log(
      `    [${i + 1}/5] Heap: ${formatBytes(snap.cdpMetrics.JSHeapUsedSize)}, DOM: ${snap.domNodes}, Listeners: ${snap.cdpMetrics.JSEventListeners}`
    );
  }

  await forceGC(cdp);
  const after = await collectSnapshot(cdp, page);

  return { name: 'WebSocket Reconnect (5x)', before, after };
}

// ── Report Generation ───────────────────────────────────────────────────────

function generateReport(baseline, finalSnap, scenarioResults, gcBeforeSnap, gcAfterSnap) {
  const date = new Date().toISOString().split('T')[0];
  const lines = [];

  lines.push('# Frontend Memory Profiling Report');
  lines.push('');
  lines.push(`**Date**: ${date}`);
  lines.push(`**URL**: ${FRONTEND_URL}`);
  lines.push(`**Browser**: Chromium (Playwright, headless)`);
  lines.push(`**Timestamp**: ${new Date().toISOString()}`);
  lines.push('');

  // Baseline
  lines.push('## 1. Baseline Data');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|--------|-------|');
  lines.push(`| JS Heap Used | ${formatBytes(baseline.cdpMetrics.JSHeapUsedSize)} |`);
  lines.push(`| JS Heap Total | ${formatBytes(baseline.cdpMetrics.JSHeapTotalSize)} |`);
  lines.push(`| DOM Nodes (querySelectorAll) | ${baseline.domNodes} |`);
  lines.push(`| CDP Nodes | ${baseline.cdpMetrics.Nodes} |`);
  lines.push(`| JS Event Listeners | ${baseline.cdpMetrics.JSEventListeners} |`);
  lines.push(`| Documents | ${baseline.cdpMetrics.Documents} |`);
  lines.push(`| Layout Objects | ${baseline.cdpMetrics.LayoutObjects} |`);
  lines.push('');

  // Scenario results table
  lines.push('## 2. Scenario Results');
  lines.push('');
  lines.push(
    '| Scenario | Heap Before | Heap After | Heap Delta | DOM Before | DOM After | DOM Delta | Listeners Before | Listeners After | Listeners Delta |'
  );
  lines.push(
    '|----------|------------|------------|------------|------------|-----------|-----------|-----------------|----------------|----------------|'
  );

  for (const r of scenarioResults) {
    if (!r) continue;
    const hBefore = r.before.cdpMetrics.JSHeapUsedSize;
    const hAfter = r.after.cdpMetrics.JSHeapUsedSize;
    const dBefore = r.before.domNodes;
    const dAfter = r.after.domNodes;
    const lBefore = r.before.cdpMetrics.JSEventListeners;
    const lAfter = r.after.cdpMetrics.JSEventListeners;

    lines.push(
      `| ${r.name} | ${formatBytes(hBefore)} | ${formatBytes(hAfter)} | ${formatDelta(hAfter - hBefore)} | ${dBefore} | ${dAfter} | ${dAfter - dBefore >= 0 ? '+' : ''}${dAfter - dBefore} | ${lBefore} | ${lAfter} | ${lAfter - lBefore >= 0 ? '+' : ''}${lAfter - lBefore} |`
    );
  }
  lines.push('');

  // GC effect
  lines.push('## 3. GC Effect');
  lines.push('');
  lines.push('| Metric | Before GC | After GC | Delta |');
  lines.push('|--------|-----------|----------|-------|');
  lines.push(
    `| JS Heap Used | ${formatBytes(gcBeforeSnap.cdpMetrics.JSHeapUsedSize)} | ${formatBytes(gcAfterSnap.cdpMetrics.JSHeapUsedSize)} | ${formatDelta(gcAfterSnap.cdpMetrics.JSHeapUsedSize - gcBeforeSnap.cdpMetrics.JSHeapUsedSize)} |`
  );
  lines.push(
    `| DOM Nodes | ${gcBeforeSnap.domNodes} | ${gcAfterSnap.domNodes} | ${gcAfterSnap.domNodes - gcBeforeSnap.domNodes >= 0 ? '+' : ''}${gcAfterSnap.domNodes - gcBeforeSnap.domNodes} |`
  );
  lines.push(
    `| JS Event Listeners | ${gcBeforeSnap.cdpMetrics.JSEventListeners} | ${gcAfterSnap.cdpMetrics.JSEventListeners} | ${gcAfterSnap.cdpMetrics.JSEventListeners - gcBeforeSnap.cdpMetrics.JSEventListeners >= 0 ? '+' : ''}${gcAfterSnap.cdpMetrics.JSEventListeners - gcBeforeSnap.cdpMetrics.JSEventListeners} |`
  );
  lines.push('');

  // DOM node trend
  lines.push('## 4. DOM Node Trend');
  lines.push('');
  const domValues = scenarioResults.filter(Boolean).map((r) => ({
    name: r.name,
    before: r.before.domNodes,
    after: r.after.domNodes,
  }));

  let monotonicallyIncreasing = true;
  let prevMax = 0;
  for (const d of domValues) {
    const max = Math.max(d.before, d.after);
    if (max < prevMax) monotonicallyIncreasing = false;
    prevMax = max;
  }

  lines.push(
    monotonicallyIncreasing && domValues.length > 2
      ? '**WARNING**: DOM node count appears to be monotonically increasing across scenarios. This may indicate a DOM leak.'
      : 'DOM node count does not show a monotonically increasing trend. No obvious DOM leak signal.'
  );
  lines.push('');

  // JS Heap trend
  lines.push('## 5. JS Heap Trend');
  lines.push('');
  const heapValues = scenarioResults.filter(Boolean).map((r) => ({
    name: r.name,
    before: r.before.cdpMetrics.JSHeapUsedSize,
    after: r.after.cdpMetrics.JSHeapUsedSize,
  }));

  const heapRecoveredAfterGC =
    gcAfterSnap.cdpMetrics.JSHeapUsedSize < gcBeforeSnap.cdpMetrics.JSHeapUsedSize;

  lines.push(
    heapRecoveredAfterGC
      ? 'JS Heap size decreased after forced GC, indicating memory can be reclaimed. No confirmed heap leak.'
      : '**WARNING**: JS Heap did not decrease after forced GC. This may indicate retained references preventing garbage collection.'
  );
  lines.push('');

  // Idle scenario details
  const idleResult = scenarioResults.find((r) => r && r.samples);
  if (idleResult) {
    lines.push('## 6. Idle Monitoring Details');
    lines.push('');
    lines.push('| Time (s) | Heap Used | DOM Nodes | Event Listeners |');
    lines.push('|----------|-----------|-----------|-----------------|');
    for (let i = 0; i < idleResult.samples.length; i++) {
      const s = idleResult.samples[i];
      lines.push(
        `| ${i * 5} | ${formatBytes(s.cdpMetrics.JSHeapUsedSize)} | ${s.domNodes} | ${s.cdpMetrics.JSEventListeners} |`
      );
    }
    lines.push('');
  }

  // Overall comparison
  lines.push('## 7. Overall Comparison (Baseline → Final after GC)');
  lines.push('');
  lines.push('| Metric | Baseline | Final | Delta |');
  lines.push('|--------|----------|-------|-------|');
  lines.push(
    `| JS Heap Used | ${formatBytes(baseline.cdpMetrics.JSHeapUsedSize)} | ${formatBytes(finalSnap.cdpMetrics.JSHeapUsedSize)} | ${formatDelta(finalSnap.cdpMetrics.JSHeapUsedSize - baseline.cdpMetrics.JSHeapUsedSize)} |`
  );
  lines.push(
    `| DOM Nodes | ${baseline.domNodes} | ${finalSnap.domNodes} | ${finalSnap.domNodes - baseline.domNodes >= 0 ? '+' : ''}${finalSnap.domNodes - baseline.domNodes} |`
  );
  lines.push(
    `| JS Event Listeners | ${baseline.cdpMetrics.JSEventListeners} | ${finalSnap.cdpMetrics.JSEventListeners} | ${finalSnap.cdpMetrics.JSEventListeners - baseline.cdpMetrics.JSEventListeners >= 0 ? '+' : ''}${finalSnap.cdpMetrics.JSEventListeners - baseline.cdpMetrics.JSEventListeners} |`
  );
  lines.push(
    `| CDP Nodes | ${baseline.cdpMetrics.Nodes} | ${finalSnap.cdpMetrics.Nodes} | ${finalSnap.cdpMetrics.Nodes - baseline.cdpMetrics.Nodes >= 0 ? '+' : ''}${finalSnap.cdpMetrics.Nodes - baseline.cdpMetrics.Nodes} |`
  );
  lines.push('');

  // Findings
  lines.push('## 8. Findings');
  lines.push('');
  const findings = [];

  // Check for heap growth
  const heapGrowth = finalSnap.cdpMetrics.JSHeapUsedSize - baseline.cdpMetrics.JSHeapUsedSize;
  const heapGrowthPct = (heapGrowth / baseline.cdpMetrics.JSHeapUsedSize) * 100;
  if (heapGrowthPct > 50) {
    findings.push(
      `**Confirmed**: Significant JS heap growth of ${formatDelta(heapGrowth)} (${heapGrowthPct.toFixed(1)}%) from baseline to final measurement after GC.`
    );
  } else if (heapGrowthPct > 20) {
    findings.push(
      `**Suspected**: Moderate JS heap growth of ${formatDelta(heapGrowth)} (${heapGrowthPct.toFixed(1)}%) from baseline to final measurement after GC. May warrant investigation.`
    );
  }

  // Check DOM growth
  const domGrowth = finalSnap.domNodes - baseline.domNodes;
  if (domGrowth > 100) {
    findings.push(
      `**Suspected**: DOM node count increased by ${domGrowth} from baseline. Possible detached DOM nodes.`
    );
  }

  // Check listener growth
  const listenerGrowth =
    finalSnap.cdpMetrics.JSEventListeners - baseline.cdpMetrics.JSEventListeners;
  if (listenerGrowth > 20) {
    findings.push(
      `**Suspected**: Event listener count increased by ${listenerGrowth}. Possible listener leak.`
    );
  }

  // Per-scenario checks
  for (const r of scenarioResults) {
    if (!r) continue;
    const scenarioHeapDelta =
      r.after.cdpMetrics.JSHeapUsedSize - r.before.cdpMetrics.JSHeapUsedSize;
    const scenarioListenerDelta =
      r.after.cdpMetrics.JSEventListeners - r.before.cdpMetrics.JSEventListeners;
    const scenarioDomDelta = r.after.domNodes - r.before.domNodes;

    if (scenarioListenerDelta > 10) {
      findings.push(
        `**Suspected**: "${r.name}" added ${scenarioListenerDelta} event listeners that were not cleaned up.`
      );
    }
    if (scenarioDomDelta > 50) {
      findings.push(
        `**Suspected**: "${r.name}" left ${scenarioDomDelta} extra DOM nodes after completion.`
      );
    }
    if (scenarioHeapDelta > 2 * 1024 * 1024) {
      findings.push(
        `**Noted**: "${r.name}" caused heap growth of ${formatDelta(scenarioHeapDelta)}.`
      );
    }
  }

  if (findings.length === 0) {
    findings.push(
      'No significant memory leaks detected. Heap and DOM metrics remained within acceptable bounds across all scenarios.'
    );
  }

  for (const f of findings) {
    lines.push(`- ${f}`);
  }
  lines.push('');

  // Conclusion
  lines.push('## 9. Conclusion');
  lines.push('');
  if (findings.length === 1 && findings[0].includes('No significant')) {
    lines.push(
      'The frontend appears to manage memory correctly across tested scenarios. No confirmed memory leaks were detected. Heap usage fluctuates within normal bounds and recovers after garbage collection.'
    );
  } else {
    lines.push(
      'Some memory concerns were identified during profiling. See findings above for details. Further investigation with Chrome DevTools heap snapshots may be warranted for confirmed issues.'
    );
  }
  lines.push('');

  return lines.join('\n');
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  Frontend Memory Profiling — Claude Code UI');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Target: ${FRONTEND_URL}`);
  console.log(`  Time:   ${new Date().toISOString()}`);
  console.log('');

  // Launch browser with memory-related flags
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });

  const page = await context.newPage();

  // Get CDP session for low-level metrics
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Network.enable');

  try {
    // Login
    await login(page);

    // Collect baseline
    console.log('\n  Collecting baseline...');
    await forceGC(cdp);
    const baseline = await collectSnapshot(cdp, page);
    console.log(`  Baseline: Heap=${formatBytes(baseline.cdpMetrics.JSHeapUsedSize)}, DOM=${baseline.domNodes}, Listeners=${baseline.cdpMetrics.JSEventListeners}`);

    // Run scenarios - wrap each in try-catch so one failure doesn't stop all
    const results = [];
    const scenarios = [
      ['Idle', () => scenarioIdle(cdp, page)],
      ['Session Switching', () => scenarioSessionSwitching(cdp, page)],
      ['Message Scrolling', () => scenarioMessageScrolling(cdp, page)],
      ['Sidebar Ops', () => scenarioSidebarOps(cdp, page)],
      ['Settings Panel', () => scenarioSettingsPanel(cdp, page)],
      ['WebSocket Reconnect', () => scenarioWebSocketReconnect(cdp, page)],
    ];

    for (const [name, fn] of scenarios) {
      try {
        results.push(await fn());
      } catch (err) {
        console.log(`\n    [ERROR] ${name} scenario failed: ${err.message.split('\n')[0]}`);
        results.push(null);
      }
    }

    // GC before/after comparison
    console.log('\n  Final GC comparison...');
    const gcBefore = await collectSnapshot(cdp, page);
    await forceGC(cdp);
    await forceGC(cdp); // Double GC for thorough cleanup
    const gcAfter = await collectSnapshot(cdp, page);
    console.log(`  Before GC: Heap=${formatBytes(gcBefore.cdpMetrics.JSHeapUsedSize)}`);
    console.log(`  After GC:  Heap=${formatBytes(gcAfter.cdpMetrics.JSHeapUsedSize)}`);

    // Final snapshot
    const finalSnap = gcAfter;

    // Generate report
    const report = generateReport(baseline, finalSnap, results, gcBefore, gcAfter);

    // Write report
    const reportDir = path.join(ROOT, 'docs', 'reports');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(
      reportDir,
      `${new Date().toISOString().split('T')[0]}-frontend-memory-profiling-report.md`
    );
    fs.writeFileSync(reportPath, report);
    console.log(`\n  Report written to: ${reportPath}`);

    // Print summary
    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('  Summary');
    console.log('═══════════════════════════════════════════════════════════════');
    console.log(`  Baseline Heap:  ${formatBytes(baseline.cdpMetrics.JSHeapUsedSize)}`);
    console.log(`  Final Heap:     ${formatBytes(finalSnap.cdpMetrics.JSHeapUsedSize)}`);
    console.log(
      `  Heap Delta:     ${formatDelta(finalSnap.cdpMetrics.JSHeapUsedSize - baseline.cdpMetrics.JSHeapUsedSize)}`
    );
    console.log(`  Baseline DOM:   ${baseline.domNodes}`);
    console.log(`  Final DOM:      ${finalSnap.domNodes}`);
    console.log(`  DOM Delta:      ${finalSnap.domNodes - baseline.domNodes}`);
    console.log('═══════════════════════════════════════════════════════════════\n');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Frontend memory profiling failed:', err);
  process.exit(1);
});
