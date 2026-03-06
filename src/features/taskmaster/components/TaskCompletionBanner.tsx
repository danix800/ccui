import { CheckCircle } from 'lucide-react';
import React from 'react';

import { cn } from '@/utils/twUtils';

import type { Task } from '@/features/taskmaster/types';

interface TaskCompletionBannerProps {
  className?: string;
  onShowAllTasks?: () => void;
  tasks: Task[];
}

export const TaskCompletionBanner: React.FC<TaskCompletionBannerProps> = ({
  className,
  tasks,
  onShowAllTasks,
}: TaskCompletionBannerProps) => {
  const completedTasks = tasks?.filter((task) => task.status === 'done').length ?? 0;
  const totalTasks = tasks?.length ?? 0;

  return (
    <div
      className={cn(
        'bg-purple-50 dark:bg-purple-950 border border-purple-200 dark:border-purple-800 rounded-lg p-3 mb-4',
        className
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          <span className="text-sm font-medium text-gray-900 dark:text-white">
            {completedTasks === totalTasks ? 'All done! 🎉' : 'No pending tasks'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-600 dark:text-gray-400">
            {completedTasks}/{totalTasks}
          </span>
          <button
            onClick={onShowAllTasks}
            className="text-xs px-2 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded transition-colors"
          >
            Review
          </button>
        </div>
      </div>
    </div>
  );
};

export default TaskCompletionBanner;
