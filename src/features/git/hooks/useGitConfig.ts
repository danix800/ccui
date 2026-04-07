import { useState, useEffect } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useGitConfig');

interface GitConfigData {
  gitName?: string;
  gitEmail?: string;
}

interface GitConfigError {
  error?: string;
}

interface UseGitConfigReturn {
  gitName: string;
  setGitName: (name: string) => void;
  gitEmail: string;
  setGitEmail: (email: string) => void;
  isSubmitting: boolean;
  error: string;
  setError: (error: string) => void;
  saveGitConfig: () => Promise<boolean>;
  isValid: () => boolean;
}

const useGitConfig = (): UseGitConfigReturn => {
  const [gitName, setGitName] = useState<string>('');
  const [gitEmail, setGitEmail] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    loadGitConfig();
  }, []);

  const loadGitConfig = async (): Promise<void> => {
    try {
      const response = await authenticatedFetch('/api/user/git-config');
      if (response.ok) {
        const data: GitConfigData = await response.json();
        if (data.gitName) setGitName(data.gitName);
        if (data.gitEmail) setGitEmail(data.gitEmail);
      }
    } catch (error) {
      log.error('failed to load git config', { err: error });
    }
  };

  const saveGitConfig = async (): Promise<boolean> => {
    if (!gitName.trim() || !gitEmail.trim()) {
      setError('Both git name and email are required');
      return false;
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(gitEmail)) {
      setError('Please enter a valid email address');
      return false;
    }

    setIsSubmitting(true);
    setError('');

    try {
      const response = await authenticatedFetch('/api/user/git-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gitName, gitEmail }),
      });

      if (!response.ok) {
        const data: GitConfigError = await response.json();
        throw new Error(data.error || 'Failed to save git configuration');
      }

      return true;
    } catch (err: unknown) {
      const hasMessage = (value: unknown): value is { message: string } =>
        typeof value === 'object' &&
        value !== null &&
        'message' in value &&
        typeof (value as { message?: unknown }).message === 'string';

      setError(hasMessage(err) ? err.message : 'Failed to save git configuration');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const isValid = (): boolean => {
    return (
      gitName.trim() !== '' && gitEmail.trim() !== '' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gitEmail)
    );
  };

  return {
    gitName,
    setGitName,
    gitEmail,
    setGitEmail,
    isSubmitting,
    error,
    setError,
    saveGitConfig,
    isValid,
  };
};

export default useGitConfig;
