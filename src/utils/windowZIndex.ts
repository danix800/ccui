/**
 * Simple z-index manager for floating windows.
 * Each call to bringToFront() returns a monotonically increasing z-index,
 * so the most recently focused window is always on top.
 */

const BASE_Z = 1000;
let current = BASE_Z;

export function bringToFront(): number {
  return ++current;
}
