import React from 'react';
import { Plus, RefreshCw } from 'lucide-react';

interface NewBranchModalProps {
  branchName?: string;
  currentBranch?: string;
  isCreating?: boolean;
  isVisible?: boolean;
  onBranchNameChange?: (name: string) => void;
  onClose?: () => void;
  onCreateBranch?: () => void;
}

/**
 * NewBranchModal Component
 * Modal for creating a new git branch
 */
const NewBranchModal: React.FC<NewBranchModalProps> = ({
  isVisible,
  branchName,
  currentBranch,
  isCreating,
  onBranchNameChange,
  onCreateBranch,
  onClose,
}) => {
  if (!isVisible) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !isCreating) {
      onCreateBranch?.();
    }
  };

  const handleBackdropClick = async (): Promise<void> => {
    onClose?.();
  };

  const handleModalClick = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black bg-opacity-50" onClick={handleBackdropClick} />
      <div
        className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full"
        onClick={handleModalClick}
      >
        <div className="p-6">
          <h3 className="text-lg font-semibold mb-4">Create New Branch</h3>
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Branch Name
            </label>
            <input
              type="text"
              value={branchName}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                onBranchNameChange?.(e.target.value)
              }
              onKeyDown={handleKeyDown}
              placeholder="feature/new-feature"
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              autoFocus
            />
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400 mb-4">
            This will create a new branch from the current branch ({currentBranch})
          </div>
          <div className="flex justify-end space-x-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md"
            >
              Cancel
            </button>
            <button
              onClick={onCreateBranch}
              disabled={!branchName?.trim() || isCreating}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
            >
              {isCreating ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Creating...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3 h-3" />
                  <span>Create Branch</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NewBranchModal;
