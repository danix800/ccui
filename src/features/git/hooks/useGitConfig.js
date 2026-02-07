import { useState, useEffect } from 'react';
import { authenticatedFetch } from '../../../utils/api';

const useGitConfig = () => {
  const [gitName, setGitName] = useState('');
  const [gitEmail, setGitEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadGitConfig();
  }, []);

  const loadGitConfig = async () => {
    try {
      const response = await authenticatedFetch('/api/user/git-config');
      if (response.ok) {
        const data = await response.json();
        if (data.gitName) setGitName(data.gitName);
        if (data.gitEmail) setGitEmail(data.gitEmail);
      }
    } catch (error) {
      console.error('Error loading git config:', error);
    }
  };

  const saveGitConfig = async () => {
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
        body: JSON.stringify({ gitName, gitEmail })
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to save git configuration');
      }

      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const isValid = () => {
    return gitName.trim() && gitEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gitEmail);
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
    isValid
  };
};

export default useGitConfig;