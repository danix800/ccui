import { X, Edit, Save, Copy, CheckCircle, Circle, AlertCircle, Pause, Clock } from 'lucide-react';
import React from 'react';

import { cn } from '../../utils/twUtils';

import type { Task } from '@/features/taskmaster/types';

interface TaskHeaderProps {
  editMode?: boolean;
  editedTask?: Task | null;
  isSaving?: boolean;
  onCancelEdit?: () => void;
  onClose?: () => void;
  onEdit?: (task: Task) => void;
  onSave?: () => void;
  task: Task;
}

const TaskHeader: React.FC<TaskHeaderProps> = ({
  task,
  editMode,
  editedTask,
  isSaving,
  onEdit,
  onSave,
  onCancelEdit,
  onClose,
}: TaskHeaderProps) => {
  const copyTaskId = () => {
    navigator.clipboard.writeText(String(task.id));
  };

  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'done':
        return {
          icon: CheckCircle,
          color: 'text-green-600 dark:text-green-400',
          bg: 'bg-green-50 dark:bg-green-950',
        };
      case 'in-progress':
        return {
          icon: Clock,
          color: 'text-blue-600 dark:text-blue-400',
          bg: 'bg-blue-50 dark:bg-blue-950',
        };
      case 'review':
        return {
          icon: AlertCircle,
          color: 'text-amber-600 dark:text-amber-400',
          bg: 'bg-amber-50 dark:bg-amber-950',
        };
      case 'deferred':
        return {
          icon: Pause,
          color: 'text-gray-500 dark:text-gray-400',
          bg: 'bg-gray-50 dark:bg-gray-800',
        };
      case 'cancelled':
        return {
          icon: X,
          color: 'text-red-600 dark:text-red-400',
          bg: 'bg-red-50 dark:bg-red-950',
        };
      default:
        return {
          icon: Circle,
          color: 'text-slate-500 dark:text-slate-400',
          bg: 'bg-slate-50 dark:bg-slate-800',
        };
    }
  };

  const statusConfig = getStatusConfig(task.status);
  const StatusIcon = statusConfig.icon;

  return (
    <div className="flex items-center justify-between p-4 md:p-6 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <StatusIcon className={cn('w-6 h-6', statusConfig.color)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <button
              onClick={copyTaskId}
              className="flex items-center gap-1 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 rounded hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              title="Click to copy task ID"
            >
              <span>Task {task.id}</span>
              <Copy className="w-3 h-3" />
            </button>
            {task.parentId && (
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Subtask of Task {task.parentId}
              </span>
            )}
          </div>
          {editMode ? (
            <input
              type="text"
              value={editedTask?.title || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                onEdit?.({ ...(editedTask || task), title: e.target.value })
              }
              className="w-full text-lg font-semibold bg-transparent border-b-2 border-blue-500 focus:outline-none text-gray-900 dark:text-white"
              placeholder="Task title"
            />
          ) : (
            <h1 className="text-lg md:text-xl font-semibold text-gray-900 dark:text-white line-clamp-2">
              {task.title}
            </h1>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {editMode ? (
          <>
            <button
              onClick={onSave}
              disabled={isSaving}
              className="p-2 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={isSaving ? 'Saving...' : 'Save changes'}
            >
              <Save className={cn('w-5 h-5', isSaving && 'animate-spin')} />
            </button>
            <button
              onClick={onCancelEdit}
              disabled={isSaving}
              className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="Cancel editing"
            >
              <X className="w-5 h-5" />
            </button>
          </>
        ) : (
          <button
            onClick={() => onEdit?.(task)}
            className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors"
            title="Edit task"
          >
            <Edit className="w-5 h-5" />
          </button>
        )}

        <button
          onClick={onClose}
          className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors"
          title="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};

export default TaskHeader;
