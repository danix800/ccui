import { useState } from 'react';

interface UseWizardStateReturn {
  step: any;
  setStep: any;
  workspaceType: any;
  setWorkspaceType: any;
  workspacePath: any;
  setWorkspacePath: any;
  githubUrl: any;
  setGithubUrl: any;
  selectedGithubToken: any;
  setSelectedGithubToken: any;
  tokenMode: any;
  setTokenMode: any;
  newGithubToken: any;
  setNewGithubToken: any;
  error: any;
  setError: any;
}

export const useWizardState = (): UseWizardStateReturn => {
  // Wizard state
  const [step, setStep] = useState<any>(1); // 1: Choose type, 2: Configure, 3: Confirm
  const [workspaceType, setWorkspaceType] = useState<any>('existing'); // 'existing' or 'new' - default to 'existing'

  // Form state
  const [workspacePath, setWorkspacePath] = useState<any>('');
  const [githubUrl, setGithubUrl] = useState<any>('');
  const [selectedGithubToken, setSelectedGithubToken] = useState<any>('');
  const [tokenMode, setTokenMode] = useState<any>('stored'); // 'stored' | 'new' | 'none'
  const [newGithubToken, setNewGithubToken] = useState<any>('');

  // UI state
  const [error, setError] = useState<any>(null);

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
    setError,
  };
};
