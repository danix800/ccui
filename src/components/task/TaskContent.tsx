import { ChevronDown, ChevronRight } from 'lucide-react';
import React, { useState } from 'react';

import type { Task } from '@/features/taskmaster/types';

interface TaskContentProps {
  editMode?: boolean;
  editedTask?: Task | null;
  onEdit?: (task: Task) => void;
  task: Task;
}

const TaskContent: React.FC<TaskContentProps> = ({
  task,
  editMode,
  editedTask,
  onEdit,
}: TaskContentProps) => {
  const [showDetails, setShowDetails] = useState<boolean>(false);
  const [showTestStrategy, setShowTestStrategy] = useState<boolean>(false);

  return (
    <div className="space-y-6">
      {/* Description */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Description</label>
        {editMode ? (
          <textarea
            value={editedTask?.description || ''}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
              onEdit?.({ ...(editedTask || task), description: e.target.value })
            }
            rows={3}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            placeholder="Task description"
          />
        ) : (
          <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
            {task.description || 'No description provided'}
          </p>
        )}
      </div>

      {/* Implementation Details */}
      {task.details && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg">
          <button
            onClick={() => setShowDetails(!showDetails)}
            className="w-full flex items-center justify-between p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Implementation Details
            </span>
            {showDetails ? (
              <ChevronDown className="w-4 h-4 text-gray-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-gray-500" />
            )}
          </button>
          {showDetails && (
            <div className="border-t border-gray-200 dark:border-gray-700 p-4">
              {editMode ? (
                <textarea
                  value={editedTask?.details || ''}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    onEdit?.({ ...(editedTask || task), details: e.target.value })
                  }
                  rows={4}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                  placeholder="Implementation details"
                />
              ) : (
                <div className="bg-gray-50 dark:bg-gray-800 rounded-md p-4">
                  <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                    {task.details}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Test Strategy */}
      {task.testStrategy && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg">
          <button
            onClick={() => setShowTestStrategy(!showTestStrategy)}
            className="w-full flex items-center justify-between p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Test Strategy
            </span>
            {showTestStrategy ? (
              <ChevronDown className="w-4 h-4 text-gray-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-gray-500" />
            )}
          </button>
          {showTestStrategy && (
            <div className="border-t border-gray-200 dark:border-gray-700 p-4">
              <div className="bg-blue-50 dark:bg-blue-950 rounded-md p-4">
                <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                  {task.testStrategy}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default TaskContent;
