import { Target, Zap, Flag, Circle, Play, Eye, List } from 'lucide-react';
import React from 'react';

import { cn } from '../utils/twUtils';

import type { TaskMasterTask } from '@/features/taskmaster/services/taskMasterTaskService';

interface NextTaskBannerContentProps {
  className?: string;
  nextTask: TaskMasterTask;
  onShowAllTasks?: () => void;
  onStartTask?: () => void;
  setShowTaskDetail: (show: boolean) => void;
}

export const NextTaskBannerContent: React.FC<NextTaskBannerContentProps> = ({
  className,
  nextTask,
  onStartTask,
  setShowTaskDetail,
  onShowAllTasks,
}) => {
  return (
    <div
      className={cn(
        'bg-slate-50 dark:bg-slate-900/30 border border-slate-200 dark:border-slate-700 rounded-lg p-3 mb-4',
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-5 h-5 bg-blue-100 dark:bg-blue-900/50 rounded-full flex items-center justify-center flex-shrink-0">
              <Target className="w-3 h-3 text-blue-600 dark:text-blue-400" />
            </div>
            <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              Task {nextTask.id}
            </span>
            {nextTask.priority === 'high' && (
              <div
                className="w-4 h-4 rounded bg-red-100 dark:bg-red-900/50 flex items-center justify-center"
                title="High Priority"
              >
                <Zap className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
              </div>
            )}
            {nextTask.priority === 'medium' && (
              <div
                className="w-4 h-4 rounded bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center"
                title="Medium Priority"
              >
                <Flag className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
              </div>
            )}
            {nextTask.priority === 'low' && (
              <div
                className="w-4 h-4 rounded bg-gray-100 dark:bg-gray-800 flex items-center justify-center"
                title="Low Priority"
              >
                <Circle className="w-2.5 h-2.5 text-gray-400 dark:text-gray-500" />
              </div>
            )}
          </div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
            {nextTask.title}
          </p>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => onStartTask?.()}
            className="text-xs px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-medium transition-colors shadow-sm flex items-center gap-1"
          >
            <Play className="w-3 h-3" />
            Start Task
          </button>
          <button
            onClick={() => setShowTaskDetail(true)}
            className="text-xs px-2 py-1.5 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md transition-colors flex items-center gap-1"
            title="View task details"
          >
            <Eye className="w-3 h-3" />
          </button>
          {onShowAllTasks && (
            <button
              onClick={onShowAllTasks}
              className="text-xs px-2 py-1.5 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md transition-colors flex items-center gap-1"
              title="View all tasks"
            >
              <List className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
