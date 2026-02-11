import React from 'react';
import { Terminal, X } from 'lucide-react';
import Shell from '../../../components/Shell';
import type { Task } from '../types';
import type { Project, Session } from '@/types/components';

interface TaskMasterCLIModalProps {
  currentProject?: Project;
  setShowCLI?: (show: boolean) => void;
  showCLI?: boolean;
}

export const TaskMasterCLIModal: React.FC<TaskMasterCLIModalProps> = ({
  showCLI,
  setShowCLI,
  currentProject,
}: TaskMasterCLIModalProps) => {
  if (!showCLI) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 w-full max-w-4xl h-[600px] flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
              <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                TaskMaster Setup
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Interactive CLI for {currentProject?.displayName}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowCLI?.(false)}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Terminal Container */}
        <div className="flex-1 p-4">
          <div className="h-full bg-black rounded-lg overflow-hidden">
            <Shell
              selectedProject={currentProject}
              selectedSession={null}
              initialCommand="npx task-master init"
              isPlainShell={true}
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              TaskMaster initialization will start automatically
            </div>
            <button
              onClick={() => setShowCLI?.(false)}
              className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
