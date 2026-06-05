// src/components/hub/relativeTime.ts
//
// S5b — small helper for "Xs / Xm / Xh / Xd ago" labels used by the
// Hub row variants. Kept separate so all three densities reuse a
// single rounding policy and we can unit-test it in isolation.

/**
 * Render a relative-time label for a UNIX-ms timestamp. Returns an
 * empty string when the input is missing or invalid so callers can
 * cleanly omit the label.
 *
 * Buckets (matches spec §7 "ago" rendering):
 *   < 60s → "Ns ago"
 *   < 60m → "Nm ago"
 *   < 24h → "Nh ago"
 *   else  → "Nd ago"
 */
export function formatAgo(unixMs: number | undefined | null, nowMs: number = Date.now()): string {
  if (typeof unixMs !== 'number' || !isFinite(unixMs) || unixMs <= 0) return '';
  const deltaSec = Math.max(0, Math.floor((nowMs - unixMs) / 1000));
  if (deltaSec < 60) return `${deltaSec}s ago`;
  const deltaMin = Math.floor(deltaSec / 60);
  if (deltaMin < 60) return `${deltaMin}m ago`;
  const deltaHr = Math.floor(deltaMin / 60);
  if (deltaHr < 24) return `${deltaHr}h ago`;
  const deltaDay = Math.floor(deltaHr / 24);
  return `${deltaDay}d ago`;
}
