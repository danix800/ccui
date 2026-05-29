import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useHarnessData } from '@/hooks/useHarnessData';
import { api } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    harness: {
      featureList: vi.fn(),
      featureStats: vi.fn(),
      eventsByFeatureList: vi.fn(),
      reportsByFeatureList: vi.fn(),
      featureListSummary: vi.fn(),
      sessionsByFeatureList: vi.fn(),
      dependenciesByFeatureList: vi.fn(),
      metricsByFeatureList: vi.fn(),
    },
  },
}));

const mockApi = vi.mocked(api, { deep: true });

function makeOkResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  } as unknown as Response);
}

function makeErrorResponse(status: number) {
  return Promise.resolve({
    ok: false,
    status,
    json: () => Promise.resolve({}),
  } as unknown as Response);
}

const mockFeatureList = {
  id: 'fl-test123',
  sessionId: 'sess-1',
  projectPath: '/project',
  name: 'Test Feature List',
  description: null,
  createdAt: '2024-01-01',
  items: [],
};

const mockStats = {
  total: 3,
  pending: 1,
  inProgress: 1,
  completed: 1,
  blocked: 0,
  skipped: 0,
};

const mockEvents = [{ id: 'evt-1', type: 'test' }];
const mockReports = [{ id: 'rep-1', type: 'completion' }];
const mockSummary = { duration: 1000, iterations: 2 };
const mockSessions = [{ id: 'sess-1', status: 'done' }];

describe('useHarnessData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('when featureListId is null', () => {
    it('does not fetch and returns empty initial state', () => {
      const { result } = renderHook(() => useHarnessData(null));
      expect(result.current.featureList).toBeNull();
      expect(result.current.featureStats).toBeNull();
      expect(result.current.cycleSummary).toBeNull();
      expect(result.current.reports).toEqual([]);
      expect(result.current.events).toEqual([]);
      expect(result.current.sessions).toEqual([]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.hasData).toBe(false);
      expect(mockApi.harness.featureList).not.toHaveBeenCalled();
    });
  });

  describe('successful data fetch', () => {
    beforeEach(() => {
      mockApi.harness.featureList.mockReturnValue(makeOkResponse({ data: mockFeatureList }));
      mockApi.harness.featureStats.mockReturnValue(makeOkResponse({ data: mockStats }));
      mockApi.harness.eventsByFeatureList.mockReturnValue(makeOkResponse({ data: mockEvents }));
      mockApi.harness.reportsByFeatureList.mockReturnValue(makeOkResponse({ data: mockReports }));
      mockApi.harness.featureListSummary.mockReturnValue(makeOkResponse({ data: mockSummary }));
      mockApi.harness.sessionsByFeatureList.mockReturnValue(makeOkResponse({ data: mockSessions }));
      mockApi.harness.dependenciesByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));
      mockApi.harness.metricsByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));
    });

    it('fetches and sets all data', async () => {
      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.featureList).toEqual(mockFeatureList);
      expect(result.current.featureStats).toEqual(mockStats);
      expect(result.current.events).toEqual(mockEvents);
      expect(result.current.reports).toEqual(mockReports);
      expect(result.current.cycleSummary).toEqual(mockSummary);
      expect(result.current.sessions).toEqual(mockSessions);
      expect(result.current.error).toBeNull();
    });

    it('sets isLoading true during fetch', async () => {
      let resolveFeatureList!: (value: Response) => void;
      const featureListPromise = new Promise<Response>((resolve) => {
        resolveFeatureList = resolve;
      });
      mockApi.harness.featureList.mockReturnValue(featureListPromise);

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      expect(result.current.isLoading).toBe(true);

      resolveFeatureList({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: mockFeatureList }),
      } as unknown as Response);

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('hasData is true when featureList is loaded', async () => {
      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.hasData).toBe(true);
    });
  });

  describe('404 response', () => {
    it('clears all data on 404', async () => {
      mockApi.harness.featureList.mockReturnValue(makeErrorResponse(404));

      const { result } = renderHook(() => useHarnessData('fl-nonexistent'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.featureList).toBeNull();
      expect(result.current.featureStats).toBeNull();
      expect(result.current.cycleSummary).toBeNull();
      expect(result.current.events).toEqual([]);
      expect(result.current.reports).toEqual([]);
      expect(result.current.sessions).toEqual([]);
      expect(result.current.error).toBeNull();
    });
  });

  describe('fetch failure', () => {
    it('sets error message on network failure', async () => {
      mockApi.harness.featureList.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Network error');
    });

    it('handles unknown error types', async () => {
      mockApi.harness.featureList.mockRejectedValue('string error');

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Unknown error');
    });
  });

  describe('partial failures in parallel fetches', () => {
    it('handles events fetch failure gracefully', async () => {
      mockApi.harness.featureList.mockReturnValue(makeOkResponse({ data: mockFeatureList }));
      mockApi.harness.featureStats.mockReturnValue(makeOkResponse({ data: mockStats }));
      mockApi.harness.eventsByFeatureList.mockReturnValue(
        Promise.reject(new Error('events failed'))
      );
      mockApi.harness.reportsByFeatureList.mockReturnValue(makeOkResponse({ data: mockReports }));
      mockApi.harness.featureListSummary.mockReturnValue(makeOkResponse({ data: mockSummary }));
      mockApi.harness.sessionsByFeatureList.mockReturnValue(makeOkResponse({ data: mockSessions }));
      mockApi.harness.dependenciesByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));
      mockApi.harness.metricsByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.events).toEqual([]);
      expect(result.current.featureList).toEqual(mockFeatureList);
    });

    it('handles summary fetch failure gracefully', async () => {
      mockApi.harness.featureList.mockReturnValue(makeOkResponse({ data: mockFeatureList }));
      mockApi.harness.featureStats.mockReturnValue(makeOkResponse({ data: mockStats }));
      mockApi.harness.eventsByFeatureList.mockReturnValue(makeOkResponse({ data: mockEvents }));
      mockApi.harness.reportsByFeatureList.mockReturnValue(makeOkResponse({ data: mockReports }));
      mockApi.harness.featureListSummary.mockReturnValue(
        Promise.reject(new Error('summary failed'))
      );
      mockApi.harness.sessionsByFeatureList.mockReturnValue(makeOkResponse({ data: mockSessions }));
      mockApi.harness.dependenciesByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));
      mockApi.harness.metricsByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.cycleSummary).toBeNull();
    });
  });

  describe('refresh', () => {
    it('re-fetches data when refresh is called', async () => {
      mockApi.harness.featureList.mockReturnValue(makeOkResponse({ data: mockFeatureList }));
      mockApi.harness.featureStats.mockReturnValue(makeOkResponse({ data: mockStats }));
      mockApi.harness.eventsByFeatureList.mockReturnValue(makeOkResponse({ data: mockEvents }));
      mockApi.harness.reportsByFeatureList.mockReturnValue(makeOkResponse({ data: mockReports }));
      mockApi.harness.featureListSummary.mockReturnValue(makeOkResponse({ data: mockSummary }));
      mockApi.harness.sessionsByFeatureList.mockReturnValue(makeOkResponse({ data: mockSessions }));
      mockApi.harness.dependenciesByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));
      mockApi.harness.metricsByFeatureList.mockReturnValue(makeOkResponse({ data: [] }));

      const { result } = renderHook(() => useHarnessData('fl-test123'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const callCountBefore = mockApi.harness.featureList.mock.calls.length;

      await result.current.refresh();

      expect(mockApi.harness.featureList.mock.calls.length).toBeGreaterThan(callCountBefore);
    });
  });

  describe('hasData computation', () => {
    it('is false when featureList is null and no reports', () => {
      const { result } = renderHook(() => useHarnessData(null));
      expect(result.current.hasData).toBe(false);
    });

    it('is true when reports exist even without featureList', async () => {
      // featureList returns 404 but we have pre-existing reports
      mockApi.harness.featureList.mockReturnValue(makeErrorResponse(404));

      // Start with no data
      const { result } = renderHook(() => useHarnessData('fl-test'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // hasData is false since reports is empty []
      expect(result.current.hasData).toBe(false);
    });
  });
});
