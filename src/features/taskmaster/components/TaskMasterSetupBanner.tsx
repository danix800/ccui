import React from 'react';
import { List, Settings, Terminal, Plus, FileText } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { Task } from '../types';

interface TaskMasterSetupBannerProps {
  className?: string;
  handleCreateManualTask?: () => void;
  handleParsePRD?: () => void;
  isLoading?: boolean;
  projectTaskMaster?: { hasTaskmaster?: boolean };
  setShowCLI?: (show: boolean) => void;
  setShowTaskOptions?: (show: boolean) => void;
  showTaskOptions?: boolean;
}

export const TaskMasterSetupBanner: React.FC<TaskMasterSetupBannerProps> = ({
  className,
  showTaskOptions,
  setShowTaskOptions,
  projectTaskMaster,
  isLoading,
  setShowCLI,
  handleCreateManualTask,
  handleParsePRD,
}: TaskMasterSetupBannerProps) => {
  return (
    <div
      className={cn(
        'bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3 mb-4',
        className
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <List className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <div>
            <div className="text-sm font-medium text-gray-900 dark:text-white">
              TaskMaster AI is not configured
            </div>
            <div className="text-xs text-gray-600 dark:text-gray-400 mt-0.5"></div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowTaskOptions?.(!showTaskOptions)}
            className="text-xs px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors flex items-center gap-1"
          >
            <Settings className="w-3 h-3" />
            Initialize TaskMaster AI
          </button>
        </div>
      </div>

      {showTaskOptions && (
        <div className="mt-3 pt-3 border-t border-blue-200 dark:border-blue-800">
          {!projectTaskMaster?.hasTaskmaster && (
            <div className="mb-3 p-3 bg-blue-50 dark:bg-blue-900/50 rounded-lg">
              <h4 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-2">
                🎯 What is TaskMaster?
              </h4>
              <div className="text-xs text-blue-800 dark:text-blue-200 space-y-1">
                <p>
                  • <strong>AI-Powered Task Management:</strong> Break complex projects into
                  manageable subtasks
                </p>
                <p>
                  • <strong>PRD Templates:</strong> Generate tasks from Product Requirements
                  Documents
                </p>
                <p>
                  • <strong>Dependency Tracking:</strong> Understand task relationships and
                  execution order
                </p>
                <p>
                  • <strong>Progress Visualization:</strong> Kanban boards and detailed task
                  analytics
                </p>
                <p>
                  • <strong>CLI Integration:</strong> Use taskmaster commands for advanced workflows
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {!projectTaskMaster?.hasTaskmaster ? (
              <button
                className="text-xs px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors text-left flex items-center gap-2"
                onClick={() => setShowCLI?.(true)}
              >
                <Terminal className="w-3 h-3" />
                Initialize TaskMaster
              </button>
            ) : (
              <>
                <div className="mb-2 p-2 bg-green-50 dark:bg-green-900/30 rounded text-xs text-green-800 dark:text-green-200">
                  <strong>Add more tasks:</strong> Create additional tasks manually or generate them
                  from a PRD template
                </div>
                <button
                  className="text-xs px-3 py-2 bg-green-100 dark:bg-green-900 hover:bg-green-200 dark:hover:bg-green-800 text-green-800 dark:text-green-200 rounded transition-colors text-left flex items-center gap-2 disabled:opacity-50"
                  onClick={handleCreateManualTask}
                  disabled={isLoading}
                >
                  <Plus className="w-3 h-3" />
                  Create a new task manually
                </button>
                <button
                  className="text-xs px-3 py-2 bg-purple-100 dark:bg-purple-900 hover:bg-purple-200 dark:hover:bg-purple-800 text-purple-800 dark:text-purple-200 rounded transition-colors text-left flex items-center gap-2 disabled:opacity-50"
                  onClick={handleParsePRD}
                  disabled={isLoading}
                >
                  <FileText className="w-3 h-3" />
                  {isLoading ? 'Parsing...' : 'Generate tasks from PRD template'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TaskMasterSetupBanner;
