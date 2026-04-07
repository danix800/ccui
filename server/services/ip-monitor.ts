import fs from 'fs';
import os from 'os';
import path from 'path';

import { notifySystemInfo } from '@server/notifications';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const CHECK_INTERVAL_MS = 60 * 1000; // 1 minute
const DEBOUNCE_MS = 5_000; // wait 5s after detecting change before notifying

let monitorTimer: ReturnType<typeof setInterval> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastKnownIps: string[] = [];
let serverPort: number | undefined;

function getLocalIpAddresses(): string[] {
  const result: string[] = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const addrs = interfaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        result.push(addr.address);
      }
    }
  }
  return result.sort();
}

function sendChangeNotification(): void {
  const currentIps = getLocalIpAddresses();
  if (currentIps.length === 0) return;

  const currentKey = currentIps.join(',');
  const lastKey = lastKnownIps.join(',');

  // Still different after debounce — send notification
  if (currentKey !== lastKey) {
    log.info(`IP changed: ${lastKey} → ${currentKey}`);
    notifySystemInfo({
      ipAddresses: currentIps,
      oldIpAddresses: lastKnownIps,
      port: serverPort,
    });
    lastKnownIps = currentIps;
  }
}

function checkIpChange(): void {
  const currentIps = getLocalIpAddresses();
  if (currentIps.length === 0) return;

  const currentKey = currentIps.join(',');
  const lastKey = lastKnownIps.join(',');

  if (lastKey && currentKey !== lastKey) {
    // Reset debounce timer on each change detected
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(sendChangeNotification, DEBOUNCE_MS);
    debounceTimer.unref();
  }
}

/**
 * Check if the current working directory is the main git worktree.
 * Main worktree has .git as a directory; linked worktrees have .git as a file.
 */
function isMainWorktree(): boolean {
  try {
    const stat = fs.lstatSync(path.join(process.cwd(), '.git'));
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export function startIpMonitor(port?: number): void {
  if (!isMainWorktree()) {
    log.info('Skipped — not the main worktree');
    return;
  }

  serverPort = port;
  const ips = getLocalIpAddresses();

  if (ips.length > 0) {
    lastKnownIps = ips;
    log.info(`Local IPs: ${ips.join(', ')}`);
    notifySystemInfo({ ipAddresses: ips, port: serverPort });
  } else {
    log.info('No local IPv4 address found');
  }

  monitorTimer = setInterval(checkIpChange, CHECK_INTERVAL_MS);
  monitorTimer.unref();
}

export function stopIpMonitor(): void {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}
