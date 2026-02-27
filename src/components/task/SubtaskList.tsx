import { CheckCircle, Circle, AlertCircle, Pause, Clock, X } from 'lucide-react';
import React from 'react';

import { cn } from '../../utils/twUtils';

import type { TaskMasterTask } from '@/features/taskmaster/types';

interface SubtaskListProps {
  subtasks?: TaskMasterTask[];
}

const SubtaskList: React.FC<SubtaskListProps> = ({ subtasks }: SubtaskListProps) => {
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

  if (!subtasks || subtasks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
        Subtasks ({subtasks.length})
      </label>
      <div className="space-y-2">
        {subtasks.map((subtask) => {
          const subtaskConfig = getStatusConfig(subtask.status);
          const SubtaskIcon = subtaskConfig.icon;
          return (
            <div
              key={subtask.id}
              className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-md"
            >
              <SubtaskIcon className={cn('w-4 h-4', subtaskConfig.color)} />
              <div className="flex-1 min-w-0">
                <h4 className="font-medium text-gray-900 dark:text-white truncate">
                  {subtask.title}
                </h4>
                {subtask.description && (
                  <p className="text-sm text-gray-600 dark:text-gray-400 truncate">
                    {subtask.description}
                  </p>
                )}
              </div>
              <span className="text-xs text-gray-500 dark:text-gray-400">{subtask.id}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SubtaskList;
