import { useState } from 'react';
import { api } from '../utils/api';
import { useTranslation } from 'react-i18next';

export const useProjectCreation = () => {
  const { t } = useTranslation();
  const [isCreating, setIsCreating] = useState(false);
  const [cloneProgress, setCloneProgress] = useState('');

  const handleNext = (step, setStep, setError, workspaceType, workspacePath) => {
    setError(null);

    if (step === 1) {
      if (!workspaceType) {
        setError(t('projectWizard.errors.selectType'));
        return;
      }
      setStep(2);
    } else if (step === 2) {
      if (!workspacePath.trim()) {
        setError(t('projectWizard.errors.providePath'));
        return;
      }

      // No validation for GitHub token - it's optional (only needed for private repos)
      setStep(3);
    }
  };

  const handleBack = (step, setStep, setError) => {
    setError(null);
    setStep(step - 1);
  };

  const handleCreate = async ({
    workspaceType,
    workspacePath,
    githubUrl,
    tokenMode,
    selectedGithubToken,
    newGithubToken,
    onProjectCreated,
    onClose,
    setError
  }) => {
    setIsCreating(true);
    setError(null);
    setCloneProgress('');

    try {
      if (workspaceType === 'new' && githubUrl) {
        const params = new URLSearchParams({
          path: workspacePath.trim(),
          githubUrl: githubUrl.trim(),
        });

        if (tokenMode === 'stored' && selectedGithubToken) {
          params.append('githubTokenId', selectedGithubToken);
        } else if (tokenMode === 'new' && newGithubToken) {
          params.append('newGithubToken', newGithubToken.trim());
        }

        const token = localStorage.getItem('auth-token');
        const url = `/api/projects/clone-progress?${params}${token ? `&token=${token}` : ''}`;

        await new Promise((resolve, reject) => {
          const eventSource = new EventSource(url);

          eventSource.onmessage = (event) => {
            try {
              const data = JSON.parse(event.data);

              if (data.type === 'progress') {
                setCloneProgress(data.message);
              } else if (data.type === 'complete') {
                eventSource.close();
                if (onProjectCreated) {
                  onProjectCreated(data.project);
                }
                onClose();
                resolve();
              } else if (data.type === 'error') {
                eventSource.close();
                reject(new Error(data.message));
              }
            } catch (e) {
              console.error('Error parsing SSE event:', e);
            }
          };

          eventSource.onerror = () => {
            eventSource.close();
            reject(new Error('Connection lost during clone'));
          };
        });
        return;
      }

      const payload = {
        workspaceType,
        path: workspacePath.trim(),
      };

      const response = await api.createWorkspace(payload);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.details || data.error || t('projectWizard.errors.failedToCreate'));
      }

      if (onProjectCreated) {
        onProjectCreated(data.project);
      }

      onClose();
    } catch (error) {
      console.error('Error creating workspace:', error);
      setError(error.message || t('projectWizard.errors.failedToCreate'));
    } finally {
      setIsCreating(false);
    }
  };

  return {
    isCreating,
    cloneProgress,
    handleNext,
    handleBack,
    handleCreate
  };
};