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

interface TurnTimelineProps {
  turns: TurnEntry[];
  files: ChangedFileEntry[];
  onFileClick?: (filePath: string) => void;
}

const TurnTimeline: React.FC<TurnTimelineProps> = ({ turns, files, onFileClick }) => {
  const { t } = useTranslation('chat');

  if (turns.length === 0) {
    if (files.length > 0) {
      return (
        <div className="px-3 py-4 text-center">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('changedFiles.turns.noTurnChanges')}
          </p>
          <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
            {t('changedFiles.turns.noTurnChangesHint')}
          </p>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="flex flex-col">
      {turns.map((turn, i) => (
        <div
          key={turn.messageId}
          className="border-b border-gray-100 dark:border-gray-800/60 last:border-0"
        >
          {/* Turn header */}
          <div className="flex items-center gap-1.5 px-3 py-1 bg-gray-50/50 dark:bg-gray-800/30">
            <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">
              {t('changedFiles.turns.label', { index: i + 1 })}
            </span>
            {turn.timestamp && (
              <>
                <span className="text-[10px] text-gray-300 dark:text-gray-600">·</span>
                <span className="text-[10px] text-gray-400 dark:text-gray-500 tabular-nums">
                  {formatTime(turn.timestamp)}
                </span>
              </>
            )}
          </div>

          {/* Files changed in this turn */}
          <div>
            {turn.files.map((file) => {
              const ext = fileExtension(file.relativePath);
              const fileName = file.relativePath.split('/').pop() || file.relativePath;
              const dirPath = file.relativePath.includes('/')
                ? file.relativePath.slice(0, file.relativePath.lastIndexOf('/'))
                : '';

              return (
                <div
                  key={file.path}
                  className={`flex items-center gap-2 px-3 py-1 text-xs${
                    onFileClick
                      ? ' cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800/50'
                      : ' hover:bg-gray-50 dark:hover:bg-gray-800/50'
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
                  <span className="flex-shrink-0 text-[10px] text-gray-400 dark:text-gray-500 tabular-nums">
                    v{file.version}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

export default TurnTimeline;
