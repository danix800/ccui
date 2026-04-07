import { useState, useEffect } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useGithubTokens');

export interface GithubToken {
  id: string;
  name?: string;
  is_active: boolean;
  credential_name: string;
}

interface TokensResponse {
  credentials?: GithubToken[];
}

interface UseGithubTokensReturn {
  availableTokens: GithubToken[];
  loadingTokens: boolean;
  loadGithubTokens: () => Promise<void>;
}

export const useGithubTokens = (
  step: number,
  workspaceType: string,
  githubUrl: string
): UseGithubTokensReturn => {
  const [availableTokens, setAvailableTokens] = useState<GithubToken[]>([]);
  const [loadingTokens, setLoadingTokens] = useState<boolean>(false);

  // Load available GitHub tokens when needed
  useEffect(() => {
    if (step === 2 && workspaceType === 'new' && githubUrl) {
      loadGithubTokens();
    }
  }, [step, workspaceType, githubUrl]);

  const loadGithubTokens = async (): Promise<void> => {
    try {
      setLoadingTokens(true);
      const response = await api.get('/settings/credentials?type=github_token');
      const data: TokensResponse = await response.json();

      const activeTokens = (data.credentials || []).filter((t) => t.is_active);
      setAvailableTokens(activeTokens);
    } catch (error) {
      log.error('failed to load GitHub tokens', { err: error });
    } finally {
      setLoadingTokens(false);
    }
  };

  return {
    availableTokens,
    loadingTokens,
    loadGithubTokens,
  };
};
