import { Flag, ArrowRight, CheckCircle, Circle, AlertCircle, Pause, Clock, X } from 'lucide-react';
import React from 'react';

import { cn } from '../../utils/twUtils';

import type { Task } from '@/features/taskmaster/types';

interface TaskMetadataProps {
  onTaskClick?: (task: { id: string | number }) => void;
  task: Task;
}

const TaskMetadata: React.FC<TaskMetadataProps> = ({ task, onTaskClick }: TaskMetadataProps) => {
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

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'high':
        return 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950';
      case 'medium':
        return 'text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-950';
      case 'low':
        return 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950';
      default:
        return 'text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800';
    }
  };

  const statusOptions = [
    { value: 'pending', label: 'Pending' },
    { value: 'in-progress', label: 'In Progress' },
    { value: 'review', label: 'Review' },
    { value: 'done', label: 'Done' },
    { value: 'deferred', label: 'Deferred' },
    { value: 'cancelled', label: 'Cancelled' },
  ];

  const statusConfig = getStatusConfig(task.status);
  const StatusIcon = statusConfig.icon;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {/* Status */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Status</label>
        <div
          className={cn(
            'w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-600',
            statusConfig.bg,
            statusConfig.color
          )}
        >
          <div className="flex items-center gap-2">
            <StatusIcon className="w-4 h-4" />
            <span className="font-medium capitalize">
              {statusOptions.find((option) => option.value === task.status)?.label || task.status}
            </span>
          </div>
        </div>
      </div>

      {/* Priority */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Priority</label>
        <div
          className={cn(
            'px-3 py-2 rounded-md text-sm font-medium capitalize',
            getPriorityColor(task.priority || '')
          )}
        >
          <Flag className="w-4 h-4 inline mr-2" />
          {task.priority || 'Not set'}
        </div>
      </div>

      {/* Dependencies */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Dependencies</label>
        {task.dependencies && task.dependencies.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {task.dependencies.map((depId: string | number) => (
              <button
                key={depId}
                onClick={() => onTaskClick?.({ id: depId })}
                className="px-2 py-1 bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded text-sm hover:bg-blue-200 dark:hover:bg-blue-800 transition-colors cursor-pointer disabled:cursor-default disabled:opacity-50"
                disabled={!onTaskClick}
                title={onTaskClick ? `Click to view Task ${depId}` : `Task ${depId}`}
              >
                <ArrowRight className="w-3 h-3 inline mr-1" />
                {depId}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-gray-500 dark:text-gray-400 text-sm">No dependencies</span>
        )}
      </div>
    </div>
  );
};

export default TaskMetadata;
