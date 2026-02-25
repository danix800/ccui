import { useState } from 'react';

interface UseWizardStateReturn {
  step: number;
  setStep: React.Dispatch<React.SetStateAction<number>>;
  workspaceType: 'existing' | 'new';
  setWorkspaceType: React.Dispatch<React.SetStateAction<'existing' | 'new'>>;
  workspacePath: string;
  setWorkspacePath: React.Dispatch<React.SetStateAction<string>>;
  githubUrl: string;
  setGithubUrl: React.Dispatch<React.SetStateAction<string>>;
  selectedGithubToken: string;
  setSelectedGithubToken: React.Dispatch<React.SetStateAction<string>>;
  tokenMode: 'stored' | 'new' | 'none';
  setTokenMode: React.Dispatch<React.SetStateAction<'stored' | 'new' | 'none'>>;
  newGithubToken: string;
  setNewGithubToken: React.Dispatch<React.SetStateAction<string>>;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

export const useWizardState = (): UseWizardStateReturn => {
  // Wizard state
  const [step, setStep] = useState<number>(1); // 1: Choose type, 2: Configure, 3: Confirm
  const [workspaceType, setWorkspaceType] = useState<'existing' | 'new'>('existing'); // 'existing' or 'new' - default to 'existing'

  // Form state
  const [workspacePath, setWorkspacePath] = useState<string>('');
  const [githubUrl, setGithubUrl] = useState<string>('');
  const [selectedGithubToken, setSelectedGithubToken] = useState<string>('');
  const [tokenMode, setTokenMode] = useState<'stored' | 'new' | 'none'>('stored'); // 'stored' | 'new' | 'none'
  const [newGithubToken, setNewGithubToken] = useState<string>('');

  // UI state
  const [error, setError] = useState<string | null>(null);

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
