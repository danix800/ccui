import { useState, useCallback } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useAuthStatus');

import type { ProjectViewModel } from '@shared/models';

interface AuthStatus {
  authenticated: boolean;
  email: string | null;
  loading: boolean;
  error: string | null;
}

type Project = Pick<ProjectViewModel, 'name' | 'path'>;

interface AuthStatusHookReturn {
  // Auth status
  claudeAuthStatus: AuthStatus;
  cursorAuthStatus: AuthStatus;
  codexAuthStatus: AuthStatus;

  // Login modal state
  showLoginModal: boolean;
  loginProvider: string;
  selectedProject: Project | null;

  // Actions
  checkClaudeAuthStatus: () => Promise<void>;
  checkCursorAuthStatus: () => Promise<void>;
  checkCodexAuthStatus: () => Promise<void>;
  checkAllAuthStatus: () => Promise<void>;
  handleClaudeLogin: () => void;
  handleCursorLogin: () => void;
  handleCodexLogin: () => void;
  handleLoginComplete: (exitCode: number, setSaveStatus: (status: string) => void) => void;
  closeLoginModal: () => void;
}

/**
 * Custom hook for managing authentication status for Claude, Cursor, and Codex
 * Handles checking auth status and triggering login flows
 */
export const useAuthStatus = (projects: Project[] = []): AuthStatusHookReturn => {
  const [claudeAuthStatus, setClaudeAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    email: null,
    loading: true,
    error: null,
  });
  const [cursorAuthStatus, setCursorAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    email: null,
    loading: true,
    error: null,
  });
  const [codexAuthStatus, setCodexAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    email: null,
    loading: true,
    error: null,
  });

  const [showLoginModal, setShowLoginModal] = useState<boolean>(false);
  const [loginProvider, setLoginProvider] = useState<string>('');
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);

  const checkClaudeAuthStatus = useCallback(async (): Promise<void> => {
    try {
      const response = await authenticatedFetch('/api/cli/claude/status');

      if (response.ok) {
        const data = await response.json();
        setClaudeAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null,
        });
      } else {
        setClaudeAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status',
        });
      }
    } catch (error) {
      log.error('Error checking Claude auth status', { err: error });
      setClaudeAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }, []);

  const checkCursorAuthStatus = useCallback(async (): Promise<void> => {
    try {
      const response = await authenticatedFetch('/api/cli/cursor/status');

      if (response.ok) {
        const data = await response.json();
        setCursorAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null,
        });
      } else {
        setCursorAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status',
        });
      }
    } catch (error) {
      log.error('Error checking Cursor auth status', { err: error });
      setCursorAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }, []);

  const checkCodexAuthStatus = useCallback(async (): Promise<void> => {
    try {
      const response = await authenticatedFetch('/api/cli/codex/status');

      if (response.ok) {
        const data = await response.json();
        setCodexAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null,
        });
      } else {
        setCodexAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status',
        });
      }
    } catch (error) {
      log.error('Error checking Codex auth status', { err: error });
      setCodexAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }, []);

  const checkAllAuthStatus = useCallback(async (): Promise<void> => {
    await Promise.all([checkClaudeAuthStatus(), checkCursorAuthStatus(), checkCodexAuthStatus()]);
  }, [checkClaudeAuthStatus, checkCursorAuthStatus, checkCodexAuthStatus]);

  const handleClaudeLogin = useCallback((): void => {
    setLoginProvider('claude');
    setSelectedProject(projects?.[0] || { name: 'default', path: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleCursorLogin = useCallback((): void => {
    setLoginProvider('cursor');
    setSelectedProject(projects?.[0] || { name: 'default', path: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleCodexLogin = useCallback((): void => {
    setLoginProvider('codex');
    setSelectedProject(projects?.[0] || { name: 'default', path: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleLoginComplete = useCallback(
    (exitCode: number, setSaveStatus: (status: string) => void): void => {
      if (exitCode === 0) {
        setSaveStatus('success');

        if (loginProvider === 'claude') {
          checkClaudeAuthStatus();
        } else if (loginProvider === 'cursor') {
          checkCursorAuthStatus();
        } else if (loginProvider === 'codex') {
          checkCodexAuthStatus();
        }
      }
    },
    [loginProvider, checkClaudeAuthStatus, checkCursorAuthStatus, checkCodexAuthStatus]
  );

  const closeLoginModal = useCallback((): void => {
    setShowLoginModal(false);
  }, []);

  return {
    // Auth status
    claudeAuthStatus,
    cursorAuthStatus,
    codexAuthStatus,

    // Login modal state
    showLoginModal,
    loginProvider,
    selectedProject,

    // Actions
    checkClaudeAuthStatus,
    checkCursorAuthStatus,
    checkCodexAuthStatus,
    checkAllAuthStatus,
    handleClaudeLogin,
    handleCursorLogin,
    handleCodexLogin,
    handleLoginComplete,
    closeLoginModal,
  };
};

export default useAuthStatus;
