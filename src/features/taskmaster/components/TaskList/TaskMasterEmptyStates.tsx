import { Settings, Terminal, FileText, Plus } from 'lucide-react';
import React from 'react';

import Shell from '@/components/Shell';
import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { cn } from '@/utils/twUtils';

const log = createLogger('TaskMasterEmptyStates');

import type { PRDFile } from '@/features/taskmaster/types';
import type { ProjectViewModel } from '@shared/models';

interface TaskMasterNotConfiguredProps {
  onInitialize?: () => void;
}

interface TaskMasterGettingStartedProps {
  currentProject: ProjectViewModel | null;
  existingPRDs?: PRDFile[];
  onShowPRDEditor?: (prd?: PRDFile) => void;
}

interface TaskMasterSetupModalProps {
  isOpen?: boolean;
  onClose: () => void;
  currentProject: ProjectViewModel | null;
  isComplete?: boolean;
  onProcessComplete: (exitCode: number) => void;
  refreshProjects: () => void;
  setCurrentProject: (project: ProjectViewModel) => void;
}

/**
 * Component displayed when TaskMaster is not configured
 * Provides initialization UI and informational content
 */
export const TaskMasterNotConfigured: React.FC<TaskMasterNotConfiguredProps> = ({
  onInitialize,
}) => {
  return (
    <div className="max-w-md mx-auto">
      <div className="text-blue-600 dark:text-blue-400 mb-4">
        <Settings className="w-12 h-12 mx-auto mb-4" />
      </div>
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
        TaskMaster AI is not configured
      </h3>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
        TaskMaster helps break down complex projects into manageable tasks with AI-powered
        assistance
      </p>

      {/* What is TaskMaster section */}
      <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-950 rounded-lg text-left">
        <h4 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-3">
          🎯 What is TaskMaster?
        </h4>
        <div className="text-xs text-blue-800 dark:text-blue-200 space-y-1">
          <p>
            • <strong>AI-Powered Task Management:</strong> Break complex projects into manageable
            subtasks
          </p>
          <p>
            • <strong>PRD Templates:</strong> Generate tasks from Product Requirements Documents
          </p>
          <p>
            • <strong>Dependency Tracking:</strong> Understand task relationships and execution
            order
          </p>
          <p>
            • <strong>Progress Visualization:</strong> Kanban boards and detailed task analytics
          </p>
          <p>
            • <strong>CLI Integration:</strong> Use taskmaster commands for advanced workflows
          </p>
        </div>
      </div>

      <button
        onClick={onInitialize}
        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors flex items-center gap-2 mx-auto"
      >
        <Terminal className="w-4 h-4" />
        Initialize TaskMaster AI
      </button>
    </div>
  );
};

/**
 * Getting Started guide displayed when TaskMaster is configured but no tasks exist
 */
export const TaskMasterGettingStarted: React.FC<TaskMasterGettingStartedProps> = ({
  currentProject,
  existingPRDs = [],
  onShowPRDEditor,
}) => {
  const loadAndShowPRD = async (prd: PRDFile): Promise<void> => {
    if (!currentProject) return;
    try {
      const response = await api.get(
        `/taskmaster/prd/${encodeURIComponent(currentProject.name)}/${encodeURIComponent(prd.name || '')}`
      );
      if (response.ok) {
        const prdData = await response.json();
        onShowPRDEditor?.({
          ...prd,
          content: prdData.content,
        });
      } else {
        log.error('Failed to load PRD', { statusText: response.statusText });
      }
    } catch (_error) {
      log.error('Error loading PRD', { err: _error });
    }
  };

  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/50 dark:to-indigo-950/50 rounded-xl border border-blue-200 dark:border-blue-800 p-6 mb-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
              Getting Started with TaskMaster
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              TaskMaster is initialized! Here's what to do next:
            </p>
          </div>
        </div>

        <div className="space-y-4 text-left">
          <div className="grid gap-3">
            {/* Step 1 */}
            <div className="flex gap-3 p-3 bg-white dark:bg-gray-800/50 rounded-lg border border-blue-100 dark:border-blue-800/50">
              <div className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white text-xs font-semibold rounded-full flex items-center justify-center">
                1
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-1">
                  Create a Product Requirements Document (PRD)
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                  Discuss your project idea and create a PRD that describes what you want to build.
                </p>
                <button
                  onClick={() => onShowPRDEditor?.()}
                  className="inline-flex items-center gap-1 text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-2 py-1 rounded hover:bg-purple-200 dark:hover:bg-purple-900/50 transition-colors"
                >
                  <FileText className="w-3 h-3" />
                  Add PRD
                </button>

                {/* Show existing PRDs if any */}
                {existingPRDs.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Existing PRDs:</p>
                    <div className="flex flex-wrap gap-2">
                      {existingPRDs.map((prd) => (
                        <button
                          key={prd.name}
                          onClick={() => loadAndShowPRD(prd)}
                          className="inline-flex items-center gap-1 text-xs bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 px-2 py-1 rounded hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                        >
                          <FileText className="w-3 h-3" />
                          {prd.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Step 2 */}
            <div className="flex gap-3 p-3 bg-white dark:bg-gray-800/50 rounded-lg border border-blue-100 dark:border-blue-800/50">
              <div className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white text-xs font-semibold rounded-full flex items-center justify-center">
                2
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-1">
                  Generate Tasks from PRD
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Once you have a PRD, ask your AI assistant to parse it and TaskMaster will
                  automatically break it down into manageable tasks with implementation details.
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="flex gap-3 p-3 bg-white dark:bg-gray-800/50 rounded-lg border border-blue-100 dark:border-blue-800/50">
              <div className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white text-xs font-semibold rounded-full flex items-center justify-center">
                3
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-1">
                  Analyze & Expand Tasks
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Ask your AI assistant to analyze task complexity and expand them into detailed
                  subtasks for easier implementation.
                </p>
              </div>
            </div>

            {/* Step 4 */}
            <div className="flex gap-3 p-3 bg-white dark:bg-gray-800/50 rounded-lg border border-blue-100 dark:border-blue-800/50">
              <div className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white text-xs font-semibold rounded-full flex items-center justify-center">
                4
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-1">Start Building</h4>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Ask your AI assistant to begin working on tasks, update their status, and add new
                  tasks as your project evolves.
                </p>
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-4 border-t border-blue-200 dark:border-blue-700">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onShowPRDEditor?.();
              }}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors cursor-pointer"
              style={{ zIndex: 10 }}
            >
              <FileText className="w-4 h-4" />
              Add PRD
            </button>
          </div>
        </div>
      </div>

      <div className="text-center">
        <div className="text-sm text-gray-500 dark:text-gray-400 mb-2">
          💡 <strong>Tip:</strong> Start with a PRD to get the most out of TaskMaster's AI-powered
          task generation
        </div>
      </div>
    </div>
  );
};

/**
 * Modal for TaskMaster CLI setup/initialization
 */
export const TaskMasterSetupModal: React.FC<TaskMasterSetupModalProps> = ({
  isOpen,
  onClose,
  currentProject,
  isComplete,
  onProcessComplete,
  refreshProjects,
  setCurrentProject,
}) => {
  if (!isOpen) return null;

  const handleClose = async (): Promise<void> => {
    onClose();
    // Refresh project data after closing CLI to detect TaskMaster initialization
    setTimeout(() => {
      refreshProjects();
      if (currentProject) {
        setCurrentProject(currentProject);
      }
    }, 1000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 bg-black/50 backdrop-blur-sm">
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
            onClick={handleClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <Plus className="w-5 h-5 rotate-45" />
          </button>
        </div>

        {/* Terminal Container */}
        <div className="flex-1 p-4">
          <div
            className="h-full bg-black rounded-lg overflow-hidden"
            onClick={(e) => {
              const terminalElement = e.currentTarget.querySelector('.xterm-screen');
              if (terminalElement) {
                (terminalElement as HTMLElement).focus();
              }
            }}
          >
            <Shell
              selectedProject={currentProject}
              selectedSession={null}
              initialCommand="npx task-master init"
              isPlainShell={true}
              onProcessComplete={() => {
                onProcessComplete(0); // Assume success on completion
                setTimeout(() => {
                  refreshProjects();
                  if (currentProject) {
                    setCurrentProject(currentProject);
                  }
                }, 1000);
              }}
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              {isComplete ? (
                <span className="flex items-center gap-2 text-green-600 dark:text-green-400">
                  <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                  TaskMaster setup completed! You can now close this window.
                </span>
              ) : (
                'TaskMaster initialization will start automatically'
              )}
            </div>
            <button
              onClick={handleClose}
              className={cn(
                'px-4 py-2 text-sm font-medium rounded-md transition-colors',
                isComplete
                  ? 'bg-green-600 hover:bg-green-700 text-white'
                  : 'text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600'
              )}
            >
              {isComplete ? 'Close & Continue' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default {
  TaskMasterNotConfigured,
  TaskMasterGettingStarted,
  TaskMasterSetupModal,
};
