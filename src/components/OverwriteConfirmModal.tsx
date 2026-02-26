import { Save, AlertTriangle } from 'lucide-react';
import React from 'react';

interface OverwriteConfirmModalProps {
  fileName: string;
  onCancel?: () => void;
  onConfirm?: () => void;
  show?: boolean;
}

const OverwriteConfirmModal: React.FC<OverwriteConfirmModalProps> = ({
  show,
  fileName,
  onCancel,
  onConfirm,
}: OverwriteConfirmModalProps) => {
  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black bg-opacity-50" onClick={onCancel} />
      <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full border border-gray-200 dark:border-gray-700">
        <div className="p-6">
          <div className="flex items-center mb-4">
            <div className="p-2 rounded-full mr-3 bg-yellow-100 dark:bg-yellow-900">
              <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              File Already Exists
            </h3>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
            A PRD file named "
            {fileName.endsWith('.txt') || fileName.endsWith('.md') ? fileName : `${fileName}.txt`}"
            already exists. Do you want to overwrite it with the current content?
          </p>

          <div className="flex justify-end space-x-3">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              className="px-4 py-2 text-sm text-white bg-yellow-600 hover:bg-yellow-700 rounded-md flex items-center space-x-2 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Overwrite</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OverwriteConfirmModal;
