import React from 'react';
import { useTranslation } from 'react-i18next';

interface FileInfo {
  name: string;
  [key: string]: unknown;
}

interface CodeEditorLoadingSpinnerProps {
  file?: FileInfo;
  isSidebar: boolean;
  isDarkMode: boolean;
}

const CodeEditorLoadingSpinner: React.FC<CodeEditorLoadingSpinnerProps> = ({
  file,
  isSidebar,
  isDarkMode,
}) => {
  const { t } = useTranslation('codeEditor');

  return (
    <>
      <style>
        {`
          .code-editor-loading {
            background-color: ${isDarkMode ? '#111827' : '#ffffff'} !important;
          }
          .code-editor-loading:hover {
            background-color: ${isDarkMode ? '#111827' : '#ffffff'} !important;
          }
        `}
      </style>
      {isSidebar ? (
        <div className="w-full h-full flex items-center justify-center bg-background">
          <div className="flex items-center gap-3">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
            <span className="text-gray-900 dark:text-white">
              {t('loading', { fileName: file?.name })}
            </span>
          </div>
        </div>
      ) : (
        <div className="fixed inset-0 z-40 md:bg-black/50 md:flex md:items-center md:justify-center">
          <div className="code-editor-loading w-full h-full md:rounded-lg md:w-auto md:h-auto p-8 flex items-center justify-center">
            <div className="flex items-center gap-3">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
              <span className="text-gray-900 dark:text-white">
                {t('loading', { fileName: file?.name })}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default CodeEditorLoadingSpinner;
