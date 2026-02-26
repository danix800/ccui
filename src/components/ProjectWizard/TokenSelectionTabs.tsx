import React from 'react';
import { useTranslation } from 'react-i18next';

interface TokenSelectionTabsProps {
  setNewGithubToken: (value: string) => void;
  setSelectedGithubToken: (value: string) => void;
  setTokenMode: (value: 'stored' | 'new' | 'none') => void;
  tokenMode?: 'stored' | 'new' | 'none';
}

const TokenSelectionTabs: React.FC<TokenSelectionTabsProps> = ({
  tokenMode,
  setTokenMode,
  setSelectedGithubToken,
  setNewGithubToken,
}) => {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-3 gap-2 mb-4">
      <button
        onClick={() => setTokenMode('stored')}
        className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
          tokenMode === 'stored'
            ? 'bg-blue-500 text-white'
            : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
        }`}
      >
        {t('projectWizard.step2.storedToken')}
      </button>
      <button
        onClick={() => setTokenMode('new')}
        className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
          tokenMode === 'new'
            ? 'bg-blue-500 text-white'
            : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
        }`}
      >
        {t('projectWizard.step2.newToken')}
      </button>
      <button
        onClick={() => {
          setTokenMode('none');
          setSelectedGithubToken('');
          setNewGithubToken('');
        }}
        className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
          tokenMode === 'none'
            ? 'bg-green-500 text-white'
            : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
        }`}
      >
        {t('projectWizard.step2.nonePublic')}
      </button>
    </div>
  );
};

export default TokenSelectionTabs;
