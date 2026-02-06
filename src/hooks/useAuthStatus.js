import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../utils/api';

/**
 * Custom hook for managing authentication status for Claude, Cursor, and Codex
 * Handles checking auth status and triggering login flows
 */
export const useAuthStatus = (projects = []) => {
  const [claudeAuthStatus, setClaudeAuthStatus] = useState({
    authenticated: false,
    email: null,
    loading: true,
    error: null
  });
  const [cursorAuthStatus, setCursorAuthStatus] = useState({
    authenticated: false,
    email: null,
    loading: true,
    error: null
  });
  const [codexAuthStatus, setCodexAuthStatus] = useState({
    authenticated: false,
    email: null,
    loading: true,
    error: null
  });

  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginProvider, setLoginProvider] = useState('');
  const [selectedProject, setSelectedProject] = useState(null);

  const checkClaudeAuthStatus = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/cli/claude/status');

      if (response.ok) {
        const data = await response.json();
        setClaudeAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null
        });
      } else {
        setClaudeAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status'
        });
      }
    } catch (error) {
      console.error('Error checking Claude auth status:', error);
      setClaudeAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error.message
      });
    }
  }, []);

  const checkCursorAuthStatus = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/cli/cursor/status');

      if (response.ok) {
        const data = await response.json();
        setCursorAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null
        });
      } else {
        setCursorAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status'
        });
      }
    } catch (error) {
      console.error('Error checking Cursor auth status:', error);
      setCursorAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error.message
      });
    }
  }, []);

  const checkCodexAuthStatus = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/cli/codex/status');

      if (response.ok) {
        const data = await response.json();
        setCodexAuthStatus({
          authenticated: data.authenticated,
          email: data.email,
          loading: false,
          error: data.error || null
        });
      } else {
        setCodexAuthStatus({
          authenticated: false,
          email: null,
          loading: false,
          error: 'Failed to check authentication status'
        });
      }
    } catch (error) {
      console.error('Error checking Codex auth status:', error);
      setCodexAuthStatus({
        authenticated: false,
        email: null,
        loading: false,
        error: error.message
      });
    }
  }, []);

  const checkAllAuthStatus = useCallback(async () => {
    await Promise.all([
      checkClaudeAuthStatus(),
      checkCursorAuthStatus(),
      checkCodexAuthStatus()
    ]);
  }, [checkClaudeAuthStatus, checkCursorAuthStatus, checkCodexAuthStatus]);

  const handleClaudeLogin = useCallback(() => {
    setLoginProvider('claude');
    setSelectedProject(projects?.[0] || { name: 'default', fullPath: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleCursorLogin = useCallback(() => {
    setLoginProvider('cursor');
    setSelectedProject(projects?.[0] || { name: 'default', fullPath: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleCodexLogin = useCallback(() => {
    setLoginProvider('codex');
    setSelectedProject(projects?.[0] || { name: 'default', fullPath: process.cwd() });
    setShowLoginModal(true);
  }, [projects]);

  const handleLoginComplete = useCallback((exitCode, setSaveStatus) => {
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
  }, [loginProvider, checkClaudeAuthStatus, checkCursorAuthStatus, checkCodexAuthStatus]);

  const closeLoginModal = useCallback(() => {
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
    closeLoginModal
  };
};

export default useAuthStatus;
