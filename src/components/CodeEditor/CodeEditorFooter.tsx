import React from 'react';
import { useTranslation } from 'react-i18next';

interface CodeEditorFooterProps {
  content: string;
}

const CodeEditorFooter: React.FC<CodeEditorFooterProps> = ({ content }) => {
  const { t } = useTranslation('codeEditor');

  return (
    <div className="flex items-center justify-between p-3 border-t border-border bg-muted flex-shrink-0">
      <div className="flex items-center gap-4 text-sm text-gray-600 dark:text-gray-400">
        <span>
          {t('footer.lines')} {content.split('\n').length}
        </span>
        <span>
          {t('footer.characters')} {content.length}
        </span>
      </div>

      <div className="text-sm text-gray-500 dark:text-gray-400">{t('footer.shortcuts')}</div>
    </div>
  );
};

export default CodeEditorFooter;
