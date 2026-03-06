import { FolderOpen, Loader2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import TokenSelectionTabs from '@/components/ProjectWizard/TokenSelectionTabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import type { PathSuggestion } from '@/components/ProjectCreationWizard';

interface GithubTokenOption {
  credential_name?: string;
  id: string | number;
  name?: string;
}

type TokenMode = 'stored' | 'new' | 'none';

interface WorkspaceConfigurationProps {
  availableTokens: GithubTokenOption[];
  githubUrl: string;
  loadingTokens: boolean;
  newGithubToken: string;
  openFolderBrowser: () => void | Promise<void>;
  pathSuggestions?: PathSuggestion[];
  selectPathSuggestion: (suggestion: PathSuggestion) => void;
  selectedGithubToken: string;
  setGithubUrl: (value: string) => void;
  setNewGithubToken: (value: string) => void;
  setSelectedGithubToken: (value: string) => void;
  setTokenMode: (value: TokenMode) => void;
  setWorkspacePath: (value: string) => void;
  showPathDropdown?: boolean;
  tokenMode: TokenMode;
  workspacePath: string;
  workspaceType: 'existing' | 'new';
}

const WorkspaceConfiguration: React.FC<WorkspaceConfigurationProps> = ({
  workspaceType,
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
  pathSuggestions,
  showPathDropdown,
  selectPathSuggestion,
  openFolderBrowser,
  availableTokens,
  loadingTokens,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      {/* Workspace Path */}
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          {workspaceType === 'existing'
            ? t('projectWizard.step2.existingPath')
            : t('projectWizard.step2.newPath')}
        </label>
        <div className="relative flex gap-2">
          <div className="flex-1 relative">
            <Input
              type="text"
              value={workspacePath}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setWorkspacePath(e.target.value)
              }
              placeholder={
                workspaceType === 'existing'
                  ? '/path/to/existing/workspace'
                  : '/path/to/new/workspace'
              }
              className="w-full"
            />
            {showPathDropdown && pathSuggestions && pathSuggestions.length > 0 && (
              <div className="absolute z-10 w-full mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                {pathSuggestions.map((suggestion, index) => (
                  <button
                    key={index}
                    onClick={() => selectPathSuggestion(suggestion)}
                    className="w-full px-4 py-2 text-left hover:bg-gray-100 dark:hover:bg-gray-700 text-sm"
                  >
                    <div className="font-medium text-gray-900 dark:text-white">
                      {suggestion.path.split(/[\\/]/).filter(Boolean).pop() ?? suggestion.path}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {suggestion.path}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={openFolderBrowser}
            className="px-3"
            title="Browse folders"
          >
            <FolderOpen className="w-4 h-4" />
          </Button>
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {workspaceType === 'existing'
            ? t('projectWizard.step2.existingHelp')
            : t('projectWizard.step2.newHelp')}
        </p>
      </div>

      {/* GitHub URL (only for new workspace) */}
      {workspaceType === 'new' && (
        <>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t('projectWizard.step2.githubUrl')}
            </label>
            <Input
              type="text"
              value={githubUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGithubUrl(e.target.value)}
              placeholder="https://github.com/username/repository"
              className="w-full"
            />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {t('projectWizard.step2.githubHelp')}
            </p>
          </div>

          {/* GitHub Token (only for HTTPS URLs - SSH uses SSH keys) */}
          {githubUrl && !githubUrl.startsWith('git@') && !githubUrl.startsWith('ssh://') && (
            <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-4 border border-gray-200 dark:border-gray-700">
              <div className="flex items-start gap-3 mb-4">
                <div className="flex-1">
                  <h5 className="font-medium text-gray-900 dark:text-white mb-1">
                    {t('projectWizard.step2.githubAuth')}
                  </h5>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {t('projectWizard.step2.githubAuthHelp')}
                  </p>
                </div>
              </div>

              {loadingTokens ? (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('projectWizard.step2.loadingTokens')}
                </div>
              ) : availableTokens && availableTokens.length > 0 ? (
                <>
                  <TokenSelectionTabs
                    tokenMode={tokenMode}
                    setTokenMode={setTokenMode}
                    setSelectedGithubToken={setSelectedGithubToken}
                    setNewGithubToken={setNewGithubToken}
                  />

                  {tokenMode === 'stored' ? (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t('projectWizard.step2.selectToken')}
                      </label>
                      <select
                        value={selectedGithubToken}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                          setSelectedGithubToken(e.target.value)
                        }
                        className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
                      >
                        <option value="">{t('projectWizard.step2.selectTokenPlaceholder')}</option>
                        {availableTokens?.map((token) => (
                          <option key={token.id} value={String(token.id)}>
                            {token.credential_name ?? token.name ?? String(token.id)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : tokenMode === 'new' ? (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t('projectWizard.step2.newToken')}
                      </label>
                      <Input
                        type="password"
                        value={newGithubToken}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setNewGithubToken(e.target.value)
                        }
                        placeholder="ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="w-full"
                      />
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        {t('projectWizard.step2.tokenHelp')}
                      </p>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="space-y-4">
                  <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 border border-blue-200 dark:border-blue-800">
                    <p className="text-sm text-blue-800 dark:text-blue-200">
                      {t('projectWizard.step2.publicRepoInfo')}
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      {t('projectWizard.step2.optionalTokenPublic')}
                    </label>
                    <Input
                      type="password"
                      value={newGithubToken}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setNewGithubToken(e.target.value)
                      }
                      placeholder={t('projectWizard.step2.tokenPublicPlaceholder')}
                      className="w-full"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      {t('projectWizard.step2.noTokensHelp')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default WorkspaceConfiguration;
