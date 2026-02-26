import React from 'react';
import { useTranslation } from 'react-i18next';

import type { GithubToken } from '@/features/git/hooks/useGithubTokens';

interface ConfirmationStepProps {
  availableTokens?: GithubToken[];
  cloneProgress: string;
  githubUrl?: string;
  isCreating?: boolean;
  newGithubToken?: string;
  selectedGithubToken?: string;
  tokenMode?: 'new' | 'stored' | 'none';
  workspacePath?: string;
  workspaceType?: 'new' | 'existing';
}

const ConfirmationStep: React.FC<ConfirmationStepProps> = ({
  workspaceType,
  workspacePath,
  githubUrl,
  tokenMode,
  selectedGithubToken,
  newGithubToken,
  availableTokens,
  isCreating,
  cloneProgress,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-4 border border-gray-200 dark:border-gray-700">
        <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
          {t('projectWizard.step3.reviewConfig')}
        </h4>
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 dark:text-gray-400">
              {t('projectWizard.step3.workspaceType')}
            </span>
            <span className="font-medium text-gray-900 dark:text-white">
              {workspaceType === 'existing'
                ? t('projectWizard.step3.existingWorkspace')
                : t('projectWizard.step3.newWorkspace')}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 dark:text-gray-400">
              {t('projectWizard.step3.path')}
            </span>
            <span className="font-mono text-xs text-gray-900 dark:text-white break-all">
              {workspacePath}
            </span>
          </div>
          {workspaceType === 'new' && githubUrl && (
            <>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  {t('projectWizard.step3.cloneFrom')}
                </span>
                <span className="font-mono text-xs text-gray-900 dark:text-white break-all">
                  {githubUrl}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  {t('projectWizard.step3.authentication')}
                </span>
                <span className="text-xs text-gray-900 dark:text-white">
                  {tokenMode === 'stored' && selectedGithubToken
                    ? `${t('projectWizard.step3.usingStoredToken')} ${availableTokens?.find((t) => t.id.toString() === selectedGithubToken)?.credential_name || 'Unknown'}`
                    : tokenMode === 'new' && newGithubToken
                      ? t('projectWizard.step3.usingProvidedToken')
                      : githubUrl.startsWith('git@') || githubUrl.startsWith('ssh://')
                        ? t('projectWizard.step3.sshKey', 'SSH Key')
                        : t('projectWizard.step3.noAuthentication')}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-4 border border-blue-200 dark:border-blue-800">
        {isCreating && cloneProgress ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-blue-800 dark:text-blue-200">
              {t('projectWizard.step3.cloningRepository', 'Cloning repository...')}
            </p>
            <code className="block text-xs font-mono text-blue-700 dark:text-blue-300 whitespace-pre-wrap break-all">
              {cloneProgress}
            </code>
          </div>
        ) : (
          <p className="text-sm text-blue-800 dark:text-blue-200">
            {workspaceType === 'existing'
              ? t('projectWizard.step3.existingInfo')
              : githubUrl
                ? t('projectWizard.step3.newWithClone')
                : t('projectWizard.step3.newEmpty')}
          </p>
        )}
      </div>
    </div>
  );
};

export default ConfirmationStep;
