import React from 'react';

import ChangedFileRow from '@/features/chat/components/OutlineFiles/ChangedFileRow';

import type { ChangedFilesResponse } from '@shared/models/api/changed-files';

interface ChangedFilesListProps {
  data: ChangedFilesResponse | null;
  isLoading: boolean;
}

const ChangedFilesList: React.FC<ChangedFilesListProps> = ({ data, isLoading }) => {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8 text-xs text-gray-400 dark:text-gray-500">
        Loading...
      </div>
    );
  }

  if (!data || data.files.length === 0) {
    return (
      <div className="px-3 py-6 text-center">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          No file changes tracked for this session
        </p>
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
          File tracking requires Claude Code CLI with checkpointing enabled
        </p>
      </div>
    );
  }

  const addedCount = data.files.filter((f) => f.status === 'added').length;
  const modifiedCount = data.files.filter((f) => f.status === 'modified').length;

  return (
    <div className="flex flex-col overflow-hidden h-full">
      {/* Summary */}
      <div className="px-3 py-1.5 text-[11px] text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
        {data.totalFiles} file{data.totalFiles !== 1 ? 's' : ''} changed
        <span className="ml-1">
          (
          {modifiedCount > 0 && (
            <span className="text-amber-600 dark:text-amber-400">{modifiedCount} modified</span>
          )}
          {modifiedCount > 0 && addedCount > 0 && ', '}
          {addedCount > 0 && (
            <span className="text-green-600 dark:text-green-400">{addedCount} added</span>
          )}
          )
        </span>
      </div>

      {/* File list */}
      <div className="flex-1 overflow-y-auto">
        {data.files.map((file) => (
          <ChangedFileRow key={file.path} file={file} />
        ))}
      </div>
    </div>
  );
};

export default ChangedFilesList;
