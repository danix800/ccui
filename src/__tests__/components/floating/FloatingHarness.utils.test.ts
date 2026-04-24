import { describe, it, expect, vi } from 'vitest';

import { statusBadgeVariant, statusLabel } from '@/components/FloatingHarness.utils';

describe('statusBadgeVariant', () => {
  it('returns "success" for completed', () => {
    expect(statusBadgeVariant('completed')).toBe('success');
  });

  it('returns "default" for in_progress', () => {
    expect(statusBadgeVariant('in_progress')).toBe('default');
  });

  it('returns "secondary" for pending', () => {
    expect(statusBadgeVariant('pending')).toBe('secondary');
  });

  it('returns "destructive" for blocked', () => {
    expect(statusBadgeVariant('blocked')).toBe('destructive');
  });

  it('returns "outline" for skipped', () => {
    expect(statusBadgeVariant('skipped')).toBe('outline');
  });

  it('returns "secondary" for unknown status', () => {
    expect(statusBadgeVariant('unknown')).toBe('secondary');
    expect(statusBadgeVariant('')).toBe('secondary');
  });
});

describe('statusLabel', () => {
  const t = vi.fn((key: string, fallback: string) => fallback);

  beforeEach(() => {
    t.mockClear();
  });

  it('returns translated label for completed', () => {
    const result = statusLabel('completed', t);
    expect(t).toHaveBeenCalledWith('harness.completed', 'Completed');
    expect(result).toBe('Completed');
  });

  it('returns translated label for in_progress', () => {
    const result = statusLabel('in_progress', t);
    expect(t).toHaveBeenCalledWith('harness.inProgress', 'In Progress');
    expect(result).toBe('In Progress');
  });

  it('returns translated label for pending', () => {
    const result = statusLabel('pending', t);
    expect(t).toHaveBeenCalledWith('harness.pending', 'Pending');
    expect(result).toBe('Pending');
  });

  it('returns translated label for blocked', () => {
    const result = statusLabel('blocked', t);
    expect(t).toHaveBeenCalledWith('harness.blocked', 'Blocked');
    expect(result).toBe('Blocked');
  });

  it('returns translated label for skipped', () => {
    const result = statusLabel('skipped', t);
    expect(t).toHaveBeenCalledWith('harness.skipped', 'Skipped');
    expect(result).toBe('Skipped');
  });

  it('returns the raw status for unknown statuses', () => {
    const result = statusLabel('custom_status', t);
    expect(result).toBe('custom_status');
  });

  it('uses custom t function to produce labels', () => {
    const customT = vi.fn((key: string) => `[${key}]`);
    const result = statusLabel('completed', customT);
    expect(result).toBe('[harness.completed]');
  });
});
