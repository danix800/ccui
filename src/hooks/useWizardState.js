import { useState } from 'react';

export const useWizardState = () => {
  // Wizard state
  const [step, setStep] = useState(1); // 1: Choose type, 2: Configure, 3: Confirm
  const [workspaceType, setWorkspaceType] = useState('existing'); // 'existing' or 'new' - default to 'existing'

  // Form state
  const [workspacePath, setWorkspacePath] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [selectedGithubToken, setSelectedGithubToken] = useState('');
  const [tokenMode, setTokenMode] = useState('stored'); // 'stored' | 'new' | 'none'
  const [newGithubToken, setNewGithubToken] = useState('');

  // UI state
  const [error, setError] = useState(null);

  return {
    // Wizard state
    step,
    setStep,
    workspaceType,
    setWorkspaceType,

    // Form state
    workspacePath,
    setWorkspacePath,
    githubUrl,
    setGithubUrl,
    selectedGithubToken,
    setSelectedGithubToken,
    tokenMode,
    setTokenMode,
    newGithubToken,
    setNewGithubToken,

    // UI state
    error,
    setError
  };
};