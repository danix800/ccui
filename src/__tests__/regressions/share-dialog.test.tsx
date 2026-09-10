/**
 * ShareDialog — P4-2 regression tests (fails before P4-3 impl exists).
 *
 * Six scenarios per brief:
 *   1. Loading spinner, then 404 → "no share" state + Create button
 *   2. Click Create → calls createOrRenew → shows shareUrl + Copy + expires
 *   3. Existing share → shows Rotate + Revoke buttons
 *   4. Rotate → new URL replaces old
 *   5. Revoke → confirm modal → confirm → URL disappears, back to Create
 *   6. Copy URL → clipboard.writeText called
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import ShareDialog from '@/components/ShareDialog';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockCreateOrRenew = vi.fn();
const mockRotate = vi.fn();
const mockRevoke = vi.fn();
const mockRefresh = vi.fn();

let mockState: {
  currentShare: { shareUrl: string; token: string; expiresAt: number } | null;
  loading: boolean;
  error: string | null;
};

vi.mock('@/hooks/useShareApi', () => ({
  useShareApi: (_id: string) => ({
    ...mockState,
    createOrRenew: mockCreateOrRenew,
    rotate: mockRotate,
    revoke: mockRevoke,
    refresh: mockRefresh,
  }),
}));

const APP_SESSION_ID = 'app-ui-share-test';

const initialPayload = {
  shareUrl: 'http://localhost:3010/share/original123',
  token: 'original123',
  expiresAt: Date.now() + 3_600_000,
};

const rotatedPayload = {
  shareUrl: 'http://localhost:3010/share/rotated456',
  token: 'rotated456',
  expiresAt: Date.now() + 3_600_000,
};

beforeEach(() => {
  mockCreateOrRenew.mockReset();
  mockRotate.mockReset();
  mockRevoke.mockReset();
  mockRefresh.mockReset();
  mockState = { currentShare: null, loading: false, error: null };

  // clipboard shim
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ShareDialog', () => {
  it('1. renders loading spinner then Create button when no share exists', async () => {
    mockState = { currentShare: null, loading: true, error: null };
    const { rerender } = render(
      <ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />
    );
    expect(screen.getByTestId('share-dialog-loading')).toBeInTheDocument();

    // simulate finished loading, no share
    mockState = { currentShare: null, loading: false, error: null };
    rerender(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);

    expect(screen.getByRole('button', { name: /create share link/i })).toBeInTheDocument();
    expect(screen.queryByTestId('share-dialog-loading')).toBeNull();
  });

  it('2. clicks Create → calls createOrRenew → shows URL + Copy + expires', async () => {
    mockState = { currentShare: null, loading: false, error: null };
    mockCreateOrRenew.mockImplementation(async () => {
      mockState = { currentShare: initialPayload, loading: false, error: null };
      return initialPayload;
    });

    const { rerender } = render(
      <ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />
    );

    const createBtn = screen.getByRole('button', { name: /create share link/i });
    fireEvent.click(createBtn);

    await waitFor(() => expect(mockCreateOrRenew).toHaveBeenCalledTimes(1));

    // re-render to reflect the state update
    rerender(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);

    const urlInput = screen.getByTestId('share-dialog-url') as HTMLInputElement;
    expect(urlInput.value).toContain('original123');
    expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument();
    expect(screen.getByTestId('share-dialog-expires')).toBeInTheDocument();
  });

  it('3. renders shareUrl + Rotate + Revoke when share exists', () => {
    mockState = { currentShare: initialPayload, loading: false, error: null };

    render(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);

    const urlInput = screen.getByTestId('share-dialog-url') as HTMLInputElement;
    expect(urlInput.value).toContain('original123');
    expect(screen.getByRole('button', { name: /rotate/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /revoke/i })).toBeInTheDocument();
  });

  it('4. clicks Rotate → new URL replaces old', async () => {
    mockState = { currentShare: initialPayload, loading: false, error: null };
    mockRotate.mockImplementation(async () => {
      mockState = { currentShare: rotatedPayload, loading: false, error: null };
      return rotatedPayload;
    });

    const { rerender } = render(
      <ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />
    );

    fireEvent.click(screen.getByRole('button', { name: /rotate/i }));
    await waitFor(() => expect(mockRotate).toHaveBeenCalledTimes(1));

    rerender(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);
    const urlInput = screen.getByTestId('share-dialog-url') as HTMLInputElement;
    expect(urlInput.value).toContain('rotated456');
    expect(urlInput.value).not.toContain('original123');
  });

  it('5. Revoke → confirm modal → confirm → back to Create button', async () => {
    mockState = { currentShare: initialPayload, loading: false, error: null };
    mockRevoke.mockImplementation(async () => {
      mockState = { currentShare: null, loading: false, error: null };
    });

    const { rerender } = render(
      <ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />
    );

    fireEvent.click(screen.getByRole('button', { name: /revoke/i }));

    // Confirmation prompt should appear before executing revoke
    const confirmBtn = await screen.findByTestId('share-dialog-confirm-revoke');
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mockRevoke).toHaveBeenCalledTimes(1));

    rerender(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: /create share link/i })).toBeInTheDocument();
    expect(screen.queryByTestId('share-dialog-url')).toBeNull();
  });

  it('6. Copy → clipboard.writeText called with the URL', async () => {
    mockState = { currentShare: initialPayload, loading: false, error: null };

    render(<ShareDialog appSessionId={APP_SESSION_ID} open={true} onClose={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /copy/i }));

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(initialPayload.shareUrl);
    });
  });
});
