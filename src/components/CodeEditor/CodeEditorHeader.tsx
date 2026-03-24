import { Download, Save, Maximize2, Minimize2, X, Eye, Code } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import type { FileItem } from '@/components/CodeEditor';

interface CodeEditorHeaderProps {
  file?: FileItem;
  handleDownload: () => void;
  handleSave: () => void;
  saving: boolean;
  saveSuccess: boolean;
  isSidebar: boolean;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  onClose?: () => void;
  isMarkdownFile: boolean;
  previewMode: boolean;
  onTogglePreview: () => void;
}

const CodeEditorHeader: React.FC<CodeEditorHeaderProps> = ({
  file,
  handleDownload,
  handleSave,
  saving,
  saveSuccess,
  isSidebar,
  isFullscreen,
  toggleFullscreen,
  onClose,
  isMarkdownFile,
  previewMode,
  onTogglePreview,
}) => {
  const { t } = useTranslation('codeEditor');

  const showingChangesText: string = String(t('header.showingChanges'));

  return (
    <div className="flex items-center justify-between p-4 border-b border-border flex-shrink-0 min-w-0">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="font-medium text-gray-900 dark:text-white truncate">{file?.name}</h3>
            {Boolean(file?.diffInfo) && (
              <span className="text-xs bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-300 px-2 py-1 rounded whitespace-nowrap">
                {showingChangesText}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{file?.path}</p>
        </div>
      </div>

      <div className="flex items-center gap-1 md:gap-2 flex-shrink-0">
        {isMarkdownFile && (
          <button
            onClick={onTogglePreview}
            className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
            title={previewMode ? 'Edit source' : 'Preview'}
          >
            {previewMode ? (
              <Code className="w-5 h-5 md:w-4 md:h-4" />
            ) : (
              <Eye className="w-5 h-5 md:w-4 md:h-4" />
            )}
          </button>
        )}

        <button
          onClick={handleDownload}
          className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
          title={t('actions.download')}
        >
          <Download className="w-5 h-5 md:w-4 md:h-4" />
        </button>

        {!previewMode && (
          <button
            onClick={handleSave}
            disabled={saving}
            className={`px-3 py-2 text-white rounded-md disabled:opacity-50 flex items-center gap-2 transition-colors min-h-[44px] md:min-h-0 ${
              saveSuccess ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {saveSuccess ? (
              <>
                <svg
                  className="w-5 h-5 md:w-4 md:h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                <span className="hidden sm:inline">{t('actions.saved')}</span>
              </>
            ) : (
              <>
                <Save className="w-5 h-5 md:w-4 md:h-4" />
                <span className="hidden sm:inline">
                  {saving ? t('actions.saving') : t('actions.save')}
                </span>
              </>
            )}
          </button>
        )}

        {!isSidebar && (
          <button
            onClick={toggleFullscreen}
            className="hidden md:flex p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 items-center justify-center"
            title={isFullscreen ? t('actions.exitFullscreen') : t('actions.fullscreen')}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}

        <button
          onClick={onClose}
          className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
          title={t('actions.close')}
        >
          <X className="w-6 h-6 md:w-4 md:h-4" />
        </button>
      </div>
    </div>
  );
};

export default CodeEditorHeader;
