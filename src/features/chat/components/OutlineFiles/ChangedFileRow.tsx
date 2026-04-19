import React from 'react';

import type { ChangedFileEntry } from '@shared/models/api/changed-files';

function fileExtension(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot >= 0 ? filePath.slice(dot + 1) : '';
}

function formatRelativeTime(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(isoString).toLocaleDateString();
}

interface ChangedFileRowProps {
  file: ChangedFileEntry;
}

const ChangedFileRow: React.FC<ChangedFileRowProps> = ({ file }) => {
  const ext = fileExtension(file.relativePath);
  const fileName = file.relativePath.split('/').pop() || file.relativePath;
  const dirPath = file.relativePath.includes('/')
    ? file.relativePath.slice(0, file.relativePath.lastIndexOf('/'))
    : '';

  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800/50 group text-xs"
      title={file.path}
    >
      {/* File icon area */}
      <span className="text-gray-400 dark:text-gray-500 flex-shrink-0 w-4 text-center font-mono text-[10px]">
        {ext ? `.${ext}` : ''}
      </span>

      {/* File path */}
      <div className="flex-1 min-w-0 truncate">
        <span className="text-gray-800 dark:text-gray-200">{fileName}</span>
        {dirPath && <span className="text-gray-400 dark:text-gray-500 ml-1">{dirPath}/</span>}
      </div>

      {/* Status badge */}
      <span
        className={`flex-shrink-0 text-[10px] font-mono font-semibold px-1 rounded ${
          file.status === 'added'
            ? 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30'
            : 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30'
        }`}
      >
        {file.status === 'added' ? 'A' : 'M'}
      </span>

      {/* Timestamp */}
      <span className="flex-shrink-0 text-[10px] text-gray-400 dark:text-gray-500 tabular-nums hidden group-hover:inline">
        {formatRelativeTime(file.firstSeenAt)}
      </span>
    </div>
  );
};

export default ChangedFileRow;
