import React from 'react';
import { useTranslation } from 'react-i18next';

import FileHistoryList from '@/features/chat/components/OutlineFiles/FileHistoryList';
import TurnTimeline from '@/features/chat/components/OutlineFiles/TurnTimeline';

import type { ChangedFilesResponse } from '@shared/models/api/changed-files';

export type FilesView = 'turns' | 'history';

interface ChangedFilesListProps {
  data: ChangedFilesResponse | null;
  isLoading: boolean;
  filesView: FilesView;
  onFileClick?: (filePath: string) => void;
}

const ChangedFilesList: React.FC<ChangedFilesListProps> = ({
  data,
  isLoading,
  filesView,
  onFileClick,
}) => {
  const { t } = useTranslation('chat');

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8 text-xs text-gray-400 dark:text-gray-500">
        {t('changedFiles.loading')}
      </div>
    );
  }

  if (!data || data.files.length === 0) {
    return (
      <div className="px-3 py-6 text-center">
        <p className="text-xs text-gray-500 dark:text-gray-400">{t('changedFiles.empty')}</p>
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
          {t('changedFiles.emptyHint')}
        </p>
      </div>
    );
  }

  const addedCount = data.files.filter((f) => f.status === 'added').length;
  const modifiedCount = data.files.filter((f) => f.status === 'modified').length;

  return (
    <div className="flex flex-col overflow-hidden h-full">
      {/* Summary — always visible */}
      <div className="px-3 py-1.5 text-[11px] text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
        {t('changedFiles.summary.filesChanged', { count: data.totalFiles })}
        <span className="ml-1">
          (
          {modifiedCount > 0 && (
            <span className="text-amber-600 dark:text-amber-400">
              {t('changedFiles.summary.modified', { count: modifiedCount })}
            </span>
          )}
          {modifiedCount > 0 && addedCount > 0 && ', '}
          {addedCount > 0 && (
            <span className="text-green-600 dark:text-green-400">
              {t('changedFiles.summary.added', { count: addedCount })}
            </span>
          )}
          )
        </span>
      </div>

      {/* Content — switches based on filesView */}
      <div className="flex-1 overflow-y-auto">
        {filesView === 'turns' ? (
          <TurnTimeline turns={data.turns} files={data.files} onFileClick={onFileClick} />
        ) : (
          <FileHistoryList turns={data.turns} files={data.files} onFileClick={onFileClick} />
        )}
      </div>
    </div>
  );
};

export default ChangedFilesList;
