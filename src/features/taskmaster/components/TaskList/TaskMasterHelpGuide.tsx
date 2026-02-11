import React from 'react';
import { FileText, X } from 'lucide-react';
import type { Task } from '../../types';

interface TaskMasterHelpGuideProps {
  isOpen?: boolean;
  onClose?: () => void;
  onShowPRDEditor?: () => void;
}

/**
 * Help Guide Modal for TaskMaster
 * Provides step-by-step instructions and tips for using TaskMaster
 */
export const TaskMasterHelpGuide: React.FC<TaskMasterHelpGuideProps> = ({
  isOpen,
  onClose,
  onShowPRDEditor,
}: TaskMasterHelpGuideProps) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 w-full max-w-4xl max-h-[90vh] overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                Getting Started with TaskMaster
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Your guide to productive task management
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(90vh-120px)]">
          <div className="space-y-4">
            {/* Step 1 */}
            <div className="flex gap-4 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/50 dark:to-indigo-950/50 rounded-lg border border-blue-200 dark:border-blue-800">
              <div className="flex-shrink-0 w-8 h-8 bg-blue-600 text-white text-sm font-semibold rounded-full flex items-center justify-center">
                1
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">
                  Create a Product Requirements Document (PRD)
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  Discuss your project idea and create a PRD that describes what you want to build.
                </p>
                <button
                  onClick={() => {
                    onShowPRDEditor?.();
                    onClose?.();
                  }}
                  className="inline-flex items-center gap-2 text-sm bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-3 py-1.5 rounded-lg hover:bg-purple-200 dark:hover:bg-purple-900/50 transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  Add PRD
                </button>
              </div>
            </div>

            {/* Step 2 */}
            <div className="flex gap-4 p-4 bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-950/50 dark:to-emerald-950/50 rounded-lg border border-green-200 dark:border-green-800">
              <div className="flex-shrink-0 w-8 h-8 bg-green-600 text-white text-sm font-semibold rounded-full flex items-center justify-center">
                2
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">
                  Generate Tasks from PRD
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  Once you have a PRD, ask your AI assistant to parse it and TaskMaster will
                  automatically break it down into manageable tasks with implementation details.
                </p>
                <div className="bg-white dark:bg-gray-800/50 rounded border border-green-200 dark:border-green-700/50 p-3 mb-2">
                  <p className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    💬 Example:
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-mono">
                    "I've just initialized a new project with Claude Task Master. I have a PRD at
                    .taskmaster/docs/prd.txt. Can you help me parse it and set up the initial
                    tasks?"
                  </p>
                </div>
              </div>
            </div>

            {/* Step 3 */}
            <div className="flex gap-4 p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/50 dark:to-orange-950/50 rounded-lg border border-amber-200 dark:border-amber-800">
              <div className="flex-shrink-0 w-8 h-8 bg-amber-600 text-white text-sm font-semibold rounded-full flex items-center justify-center">
                3
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">
                  Analyze & Expand Tasks
                </h4>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  Ask your AI assistant to analyze task complexity and expand them into detailed
                  subtasks for easier implementation.
                </p>
                <div className="bg-white dark:bg-gray-800/50 rounded border border-amber-200 dark:border-amber-700/50 p-3 mb-2">
                  <p className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    💬 Example:
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-mono">
                    "Task 5 seems complex. Can you break it down into subtasks?"
                  </p>
                </div>
              </div>
            </div>

            {/* Step 4 */}
            <div className="flex gap-4 p-4 bg-gradient-to-r from-purple-50 to-pink-50 dark:from-purple-950/50 dark:to-pink-950/50 rounded-lg border border-purple-200 dark:border-purple-800">
              <div className="flex-shrink-0 w-8 h-8 bg-purple-600 text-white text-sm font-semibold rounded-full flex items-center justify-center">
                4
              </div>
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">Start Building</h4>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  Ask your AI assistant to begin working on tasks, update their status, and add new
                  tasks as your project evolves.
                </p>
                <div className="bg-white dark:bg-gray-800/50 rounded border border-purple-200 dark:border-purple-700/50 p-3 mb-3">
                  <p className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    💬 Example:
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-mono">
                    "Please add a new task to implement user profile image uploads using Cloudinary,
                    research the best approach."
                  </p>
                </div>
                <a
                  href="https://github.com/eyaltoledano/claude-task-master/blob/main/docs/examples.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline"
                >
                  View more examples and usage patterns →
                </a>
              </div>
            </div>

            {/* Pro Tips */}
            <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <h4 className="font-medium text-gray-900 dark:text-white mb-3">💡 Pro Tips</h4>
              <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mt-2 flex-shrink-0"></span>
                  Use the search bar to quickly find specific tasks
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 bg-green-500 rounded-full mt-2 flex-shrink-0"></span>
                  Switch between Kanban, List, and Grid views using the view toggles
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 bg-purple-500 rounded-full mt-2 flex-shrink-0"></span>
                  Use filters to focus on specific task statuses or priorities
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 bg-orange-500 rounded-full mt-2 flex-shrink-0"></span>
                  Click on any task to view detailed information and manage subtasks
                </li>
              </ul>
            </div>

            {/* Learn More Section */}
            <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-950/50 rounded-lg border border-blue-200 dark:border-blue-800">
              <h4 className="font-medium text-blue-900 dark:text-blue-100 mb-3">📚 Learn More</h4>
              <p className="text-sm text-blue-800 dark:text-blue-200 mb-3">
                TaskMaster AI is an advanced task management system built for developers. Get
                documentation, examples, and contribute to the project.
              </p>
              <a
                href="https://github.com/eyaltoledano/claude-task-master"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg font-medium transition-colors"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 0C4.477 0 0 4.484 0 10.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0110 4.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.203 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.942.359.31.678.921.678 1.856 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0020 10.017C20 4.484 15.522 0 10 0z"
                    clipRule="evenodd"
                  />
                </svg>
                View on GitHub
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                  />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaskMasterHelpGuide;
