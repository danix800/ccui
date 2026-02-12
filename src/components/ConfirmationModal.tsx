import { AlertTriangle, Trash2, Check, Download, Upload } from 'lucide-react';
import React from 'react';

interface ConfirmAction {
  type: string;
  file?: string;
  message: string;
}

interface ConfirmationModalProps {
  confirmAction?: ConfirmAction | null;
  onCancel?: () => void;
  onConfirm?: () => void;
}

/**
 * ConfirmationModal Component
 * Generic confirmation modal for various git operations
 */
const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  confirmAction,
  onConfirm,
  onCancel,
}) => {
  if (!confirmAction) return null;

  const { type, message } = confirmAction;

  const getTitle = (): string => {
    switch (type) {
      case 'discard':
        return 'Discard Changes';
      case 'delete':
        return 'Delete File';
      case 'commit':
        return 'Confirm Commit';
      case 'pull':
        return 'Confirm Pull';
      case 'publish':
        return 'Publish Branch';
      case 'push':
        return 'Confirm Push';
      default:
        return 'Confirm Action';
    }
  };

  const getIcon = (): React.ReactNode => {
    switch (type) {
      case 'discard':
      case 'delete':
        return <Trash2 className="w-4 h-4" />;
      case 'commit':
        return <Check className="w-4 h-4" />;
      case 'pull':
        return <Download className="w-4 h-4" />;
      case 'publish':
      case 'push':
        return <Upload className="w-4 h-4" />;
      default:
        return <AlertTriangle className="w-4 h-4" />;
    }
  };

  const getButtonText = (): string => {
    switch (type) {
      case 'discard':
        return 'Discard';
      case 'delete':
        return 'Delete';
      case 'commit':
        return 'Commit';
      case 'pull':
        return 'Pull';
      case 'publish':
        return 'Publish';
      case 'push':
        return 'Push';
      default:
        return 'Confirm';
    }
  };

  const getButtonStyle = (): string => {
    switch (type) {
      case 'discard':
      case 'delete':
        return 'bg-red-600 hover:bg-red-700';
      case 'commit':
        return 'bg-blue-600 hover:bg-blue-700';
      case 'pull':
        return 'bg-green-600 hover:bg-green-700';
      case 'publish':
        return 'bg-purple-600 hover:bg-purple-700';
      case 'push':
        return 'bg-orange-600 hover:bg-orange-700';
      default:
        return 'bg-blue-600 hover:bg-blue-700';
    }
  };

  const handleBackdropClick = (): void => {
    onCancel?.();
  };

  const handleModalClick = (e: React.MouseEvent): void => {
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
          <div className="flex items-center mb-4">
            <div
              className={`p-2 rounded-full mr-3 ${
                type === 'discard' || type === 'delete'
                  ? 'bg-red-100 dark:bg-red-900'
                  : 'bg-yellow-100 dark:bg-yellow-900'
              }`}
            >
              <AlertTriangle
                className={`w-5 h-5 ${
                  type === 'discard' || type === 'delete'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-yellow-600 dark:text-yellow-400'
                }`}
              />
            </div>
            <h3 className="text-lg font-semibold">{getTitle()}</h3>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">{message}</p>

          <div className="flex justify-end space-x-3">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              className={`px-4 py-2 text-sm text-white rounded-md ${getButtonStyle()} flex items-center space-x-2`}
            >
              {getIcon()}
              <span>{getButtonText()}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConfirmationModal;
