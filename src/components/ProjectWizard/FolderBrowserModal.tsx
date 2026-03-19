import { X, FolderOpen, Eye, EyeOff, Plus, FolderPlus, Loader2 } from 'lucide-react';
import React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface FolderSuggestion {
  name: string;
  path: string;
}

type SetError = (error: string | null) => void;
type SetStep = (step: number) => void;
type SetWorkspacePath = (path: string) => void;

type SelectFolder = (
  folderPath: string,
  setWorkspacePath: SetWorkspacePath,
  setStep: SetStep,
  advanceToConfirm?: boolean
) => void;

interface FolderBrowserModalProps {
  browserCurrentPath: string;
  browserFolders: FolderSuggestion[];
  createNewFolder: (setError: SetError) => void | Promise<void>;
  creatingFolder: boolean;
  loadingFolders: boolean;
  navigateToFolder: (folderPath: string) => void | Promise<void>;
  newFolderName: string;
  selectFolder: SelectFolder;
  setError: SetError;
  setNewFolderName: (value: string) => void;
  setShowFolderBrowser: (show: boolean) => void;
  setShowHiddenFolders: (show: boolean) => void;
  setShowNewFolderInput: (show: boolean) => void;
  setStep: SetStep;
  setWorkspacePath: SetWorkspacePath;
  showFolderBrowser: boolean;
  showHiddenFolders: boolean;
  showNewFolderInput: boolean;
  workspaceType: 'existing' | 'new';
}

const FolderBrowserModal: React.FC<FolderBrowserModalProps> = ({
  showFolderBrowser,
  setShowFolderBrowser,
  browserCurrentPath,
  browserFolders,
  loadingFolders,
  showHiddenFolders,
  setShowHiddenFolders,
  showNewFolderInput,
  setShowNewFolderInput,
  newFolderName,
  setNewFolderName,
  creatingFolder,
  navigateToFolder,
  selectFolder,
  createNewFolder,
  workspaceType,
  setWorkspacePath,
  setStep,
  setError,
}) => {
  if (!showFolderBrowser) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[70] p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] border border-gray-200 dark:border-gray-700 flex flex-col">
        {/* Browser Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
              <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Select Folder</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowHiddenFolders?.(!showHiddenFolders)}
              className={`p-2 rounded-md transition-colors ${
                showHiddenFolders
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30'
                  : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
              title={showHiddenFolders ? 'Hide hidden folders' : 'Show hidden folders'}
            >
              {showHiddenFolders ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
            </button>
            <button
              onClick={() => setShowNewFolderInput(!showNewFolderInput)}
              className={`p-2 rounded-md transition-colors ${
                showNewFolderInput
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30'
                  : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
              title="Create new folder"
            >
              <Plus className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowFolderBrowser(false)}
              className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* New Folder Input */}
        {showNewFolderInput && (
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 bg-blue-50 dark:bg-blue-900/20">
            <div className="flex items-center gap-2">
              <Input
                type="text"
                value={newFolderName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setNewFolderName(e.target.value)
                }
                placeholder="New folder name"
                className="flex-1"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') createNewFolder(setError);
                  if (e.key === 'Escape') {
                    setShowNewFolderInput(false);
                    setNewFolderName('');
                  }
                }}
                autoFocus
              />
              <Button
                size="sm"
                onClick={() => createNewFolder(setError)}
                disabled={!newFolderName.trim() || creatingFolder}
              >
                {creatingFolder ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setShowNewFolderInput(false);
                  setNewFolderName('');
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Folder List */}
        <div className="flex-1 overflow-y-auto p-4">
          {loadingFolders ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
            </div>
          ) : (
            <div className="space-y-1">
              {/* Parent Directory - check for Windows root (e.g., C:\) and Unix root */}
              {browserCurrentPath !== '~' &&
                browserCurrentPath !== '/' &&
                !/^[A-Za-z]:\\?$/.test(browserCurrentPath) && (
                  <button
                    onClick={() => {
                      const lastSlash = Math.max(
                        browserCurrentPath.lastIndexOf('/'),
                        browserCurrentPath.lastIndexOf('\\')
                      );
                      let parentPath;
                      if (lastSlash <= 0) {
                        parentPath = '/';
                      } else if (lastSlash === 2 && /^[A-Za-z]:/.test(browserCurrentPath)) {
                        parentPath = browserCurrentPath.substring(0, 3);
                      } else {
                        parentPath = browserCurrentPath.substring(0, lastSlash);
                      }
                      navigateToFolder(parentPath);
                    }}
                    className="w-full px-4 py-3 text-left hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg flex items-center gap-3"
                  >
                    <FolderOpen className="w-5 h-5 text-gray-400" />
                    <span className="font-medium text-gray-700 dark:text-gray-300">..</span>
                  </button>
                )}

              {/* Folders */}
              {!browserFolders || browserFolders.length === 0 ? (
                <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                  No subfolders found
                </div>
              ) : (
                browserFolders
                  ?.filter((folder) => showHiddenFolders || !folder.name.startsWith('.'))
                  .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
                  .map((folder, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <button
                        onClick={() => navigateToFolder(folder.path)}
                        className="flex-1 px-4 py-3 text-left hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg flex items-center gap-3"
                      >
                        <FolderPlus className="w-5 h-5 text-blue-500" />
                        <span className="font-medium text-gray-900 dark:text-white">
                          {folder.name}
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          selectFolder(
                            folder.path,
                            setWorkspacePath,
                            setStep,
                            workspaceType === 'existing'
                          )
                        }
                        className="text-xs px-3"
                      >
                        Select
                      </Button>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>

        {/* Browser Footer with Current Path */}
        <div className="border-t border-gray-200 dark:border-gray-700">
          <div className="px-4 py-3 bg-gray-50 dark:bg-gray-900/50 flex items-center gap-2">
            <span className="text-sm text-gray-600 dark:text-gray-400">Path:</span>
            <code className="text-sm font-mono text-gray-900 dark:text-white flex-1 truncate">
              {browserCurrentPath}
            </code>
          </div>
          <div className="flex items-center justify-end gap-2 p-4">
            <Button
              variant="outline"
              onClick={() => {
                setShowFolderBrowser(false);
                setShowNewFolderInput(false);
                setNewFolderName('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                selectFolder(
                  browserCurrentPath,
                  setWorkspacePath,
                  setStep,
                  workspaceType === 'existing'
                )
              }
            >
              Use this folder
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FolderBrowserModal;
