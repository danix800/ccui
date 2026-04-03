import os from 'os';

import { notifySystemInfo } from '@server/notifications';

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

let monitorTimer: ReturnType<typeof setInterval> | null = null;
let lastKnownIp: string | null = null;
let serverPort: number | undefined;

function getLocalIpAddress(): string | null {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const addrs = interfaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

function checkIpChange(): void {
  const currentIp = getLocalIpAddress();
  if (!currentIp) return;

  if (lastKnownIp && currentIp !== lastKnownIp) {
    console.log(`[IP Monitor] IP changed: ${lastKnownIp} → ${currentIp}`);
    notifySystemInfo({
      ipAddress: currentIp,
      oldIpAddress: lastKnownIp,
      port: serverPort,
    });
    lastKnownIp = currentIp;
  }
}

export function startIpMonitor(port?: number): void {
  serverPort = port;
  const ip = getLocalIpAddress();

  if (ip) {
    lastKnownIp = ip;
    console.log(`[IP Monitor] Local IP: ${ip}`);
    notifySystemInfo({ ipAddress: ip, port: serverPort });
  } else {
    console.log('[IP Monitor] No local IPv4 address found');
  }

  monitorTimer = setInterval(checkIpChange, CHECK_INTERVAL_MS);
  monitorTimer.unref();
}

export function stopIpMonitor(): void {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}
