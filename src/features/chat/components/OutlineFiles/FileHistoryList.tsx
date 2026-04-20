import React from 'react';
import { useTranslation } from 'react-i18next';

import type { ChangedFileEntry, TurnEntry } from '@shared/models/api/changed-files';

function fileExtension(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot >= 0 ? filePath.slice(dot + 1) : '';
}

function formatTime(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface FileHistoryListProps {
  turns: TurnEntry[];
  files: ChangedFileEntry[];
  onFileClick?: (filePath: string) => void;
}

const FileHistoryList: React.FC<FileHistoryListProps> = ({ turns, files, onFileClick }) => {
  const { t } = useTranslation('chat');

  // Derive per-file history: for each file, collect all turns where it appears
  const fileHistory = files.map((f) => ({
    ...f,
    appearances: turns.flatMap((turn, i) =>
      turn.files
        .filter((tf) => tf.relativePath === f.relativePath)
        .map((tf) => ({ turnIndex: i + 1, timestamp: turn.timestamp, version: tf.version }))
    ),
  }));

  return (
    <div className="flex flex-col">
      {fileHistory.map((file) => {
        const ext = fileExtension(file.relativePath);
        const fileName = file.relativePath.split('/').pop() || file.relativePath;
        const dirPath = file.relativePath.includes('/')
          ? file.relativePath.slice(0, file.relativePath.lastIndexOf('/'))
          : '';

        return (
          <div
            key={file.path}
            className="border-b border-gray-100 dark:border-gray-800/60 last:border-0"
          >
            {/* File header row */}
            <div
              className={`flex items-center gap-2 px-3 py-1.5 text-xs${
                onFileClick ? ' cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50' : ''
              }`}
              title={file.path}
              onClick={onFileClick ? () => onFileClick(file.path) : undefined}
            >
              <span className="text-gray-400 dark:text-gray-500 flex-shrink-0 w-8 text-right font-mono text-[10px]">
                {ext ? `.${ext}` : ''}
              </span>
              <div className="flex-1 min-w-0 truncate">
                <span className="text-gray-800 dark:text-gray-200">{fileName}</span>
                {dirPath && (
                  <span className="text-gray-400 dark:text-gray-500 ml-1">{dirPath}/</span>
                )}
              </div>
              <span
                className={`flex-shrink-0 text-[10px] font-mono font-semibold px-1 rounded ${
                  file.status === 'added'
                    ? 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30'
                    : 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30'
                }`}
              >
                {file.status === 'added' ? 'A' : 'M'}
              </span>
              {file.appearances.length > 0 && (
                <span className="flex-shrink-0 text-[10px] text-gray-400 dark:text-gray-500">
                  {file.appearances.length}×
                </span>
              )}
            </div>

            {/* Version history entries */}
            {file.appearances.map((ap) => (
              <div
                key={`${ap.turnIndex}-${ap.version}`}
                className="flex items-center gap-2 px-3 py-0.5 pl-12 text-[10px] text-gray-400 dark:text-gray-500"
              >
                <span className="tabular-nums">
                  {t('changedFiles.turns.label', { index: ap.turnIndex })}
                </span>
                {ap.timestamp && (
                  <>
                    <span className="text-gray-300 dark:text-gray-600">·</span>
                    <span className="tabular-nums">{formatTime(ap.timestamp)}</span>
                  </>
                )}
                <span className="text-gray-300 dark:text-gray-600">·</span>
                <span>v{ap.version}</span>
              </div>
            ))}

            {/* No turn data fallback */}
            {file.appearances.length === 0 && (
              <div className="px-3 py-0.5 pl-12 text-[10px] text-gray-300 dark:text-gray-600">
                {t('changedFiles.history.noTurnData')}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default FileHistoryList;
