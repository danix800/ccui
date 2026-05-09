import { renderHook, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import {
  setResponseMetrics,
  useResponseMetrics,
  formatTtft,
  formatTps,
} from '@/hooks/useResponseMetrics';

describe('useResponseMetrics', () => {
  describe('formatTtft', () => {
    it('formats values below 1000ms as milliseconds', () => {
      expect(formatTtft(250)).toBe('250ms');
      expect(formatTtft(999)).toBe('999ms');
      expect(formatTtft(0)).toBe('0ms');
    });

    it('rounds fractional milliseconds', () => {
      expect(formatTtft(123.7)).toBe('124ms');
      expect(formatTtft(500.4)).toBe('500ms');
    });

    it('formats values >= 1000ms as seconds with one decimal', () => {
      expect(formatTtft(1000)).toBe('1.0s');
      expect(formatTtft(1500)).toBe('1.5s');
      expect(formatTtft(2345)).toBe('2.3s');
    });
  });

  describe('formatTps', () => {
    it('rounds to integer with tok/s suffix', () => {
      expect(formatTps(42.7)).toBe('43 tok/s');
      expect(formatTps(100)).toBe('100 tok/s');
      expect(formatTps(0)).toBe('0 tok/s');
    });
  });

  describe('setResponseMetrics + useResponseMetrics hook', () => {
    it('returns null when no metrics set for session', () => {
      const { result } = renderHook(() => useResponseMetrics('nonexistent-session'));
      expect(result.current).toBeNull();
    });

    it('returns null when sessionId is undefined', () => {
      const { result } = renderHook(() => useResponseMetrics(undefined));
      expect(result.current).toBeNull();
    });

    it('returns metrics after setResponseMetrics is called', () => {
      const metrics = { ttftMs: 200, tps: 50, totalLatencyMs: 3000 };

      const { result } = renderHook(() => useResponseMetrics('session-1'));

      act(() => {
        setResponseMetrics('session-1', metrics);
      });

      expect(result.current).toEqual(metrics);
    });

    it('updates when metrics change for the same session', () => {
      const { result } = renderHook(() => useResponseMetrics('session-2'));

      act(() => {
        setResponseMetrics('session-2', { ttftMs: 100, tps: 30, totalLatencyMs: 2000 });
      });
      expect(result.current?.ttftMs).toBe(100);

      act(() => {
        setResponseMetrics('session-2', { ttftMs: 150, tps: 45, totalLatencyMs: 2500 });
      });
      expect(result.current?.ttftMs).toBe(150);
      expect(result.current?.tps).toBe(45);
    });
  });
});
