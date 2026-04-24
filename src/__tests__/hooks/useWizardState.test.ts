import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { useWizardState } from '@/hooks/useWizardState';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useWizardState', () => {
  it('initializes step to 1', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.step).toBe(1);
  });

  it('initializes workspaceType to "existing"', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.workspaceType).toBe('existing');
  });

  it('initializes workspacePath to empty string', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.workspacePath).toBe('');
  });

  it('initializes githubUrl to empty string', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.githubUrl).toBe('');
  });

  it('initializes selectedGithubToken to empty string', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.selectedGithubToken).toBe('');
  });

  it('initializes tokenMode to "stored"', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.tokenMode).toBe('stored');
  });

  it('initializes newGithubToken to empty string', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.newGithubToken).toBe('');
  });

  it('initializes error to null', () => {
    const { result } = renderHook(() => useWizardState());
    expect(result.current.error).toBeNull();
  });

  it('setStep updates step', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setStep(2);
    });
    expect(result.current.step).toBe(2);
  });

  it('setWorkspaceType updates workspaceType', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setWorkspaceType('new');
    });
    expect(result.current.workspaceType).toBe('new');
  });

  it('setWorkspacePath updates workspacePath', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setWorkspacePath('/home/user/project');
    });
    expect(result.current.workspacePath).toBe('/home/user/project');
  });

  it('setGithubUrl updates githubUrl', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setGithubUrl('https://github.com/user/repo');
    });
    expect(result.current.githubUrl).toBe('https://github.com/user/repo');
  });

  it('setSelectedGithubToken updates selectedGithubToken', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setSelectedGithubToken('ghp_token');
    });
    expect(result.current.selectedGithubToken).toBe('ghp_token');
  });

  it('setTokenMode updates tokenMode to "new"', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setTokenMode('new');
    });
    expect(result.current.tokenMode).toBe('new');
  });

  it('setTokenMode updates tokenMode to "none"', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setTokenMode('none');
    });
    expect(result.current.tokenMode).toBe('none');
  });

  it('setNewGithubToken updates newGithubToken', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setNewGithubToken('ghp_newtoken');
    });
    expect(result.current.newGithubToken).toBe('ghp_newtoken');
  });

  it('setError updates error message', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setError('Something went wrong');
    });
    expect(result.current.error).toBe('Something went wrong');
  });

  it('setError can clear error to null', () => {
    const { result } = renderHook(() => useWizardState());
    act(() => {
      result.current.setError('Initial error');
    });
    act(() => {
      result.current.setError(null);
    });
    expect(result.current.error).toBeNull();
  });
});
