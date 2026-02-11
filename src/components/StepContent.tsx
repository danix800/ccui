import React from 'react';
import {
  Settings,
  Server,
  FileText,
  CheckCircle,
  AlertCircle,
  Sparkles,
  ExternalLink,
  Copy,
} from 'lucide-react';
import { copyMCPConfig, getMCPConfigText } from '../utils/mcpConfigHelpers';
import type { Project, Task, User } from '../types/components';

interface SetupData {
  projectRoot: string;
  initGit: boolean;
  storeTasksInGit: boolean;
  addAliases: boolean;
  rules: string[];
  mcpConfigured: boolean;
  prdContent: string;
}

interface StepContentProps {
  currentStep?: number;
  setSetupData?: React.Dispatch<React.SetStateAction<SetupData>>;
  setupData?: SetupData;
}

const StepContent: React.FC<StepContentProps> = ({ currentStep, setupData, setSetupData }) => {
  if (!setupData) return null;

  switch (currentStep) {
    case 1:
      return (
        <div className="space-y-6">
          <div className="text-center">
            <Settings className="w-12 h-12 text-blue-600 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              Project Configuration
            </h3>
            <p className="text-gray-600 dark:text-gray-400">
              Configure TaskMaster settings for your project
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Project Root Path
              </label>
              <input
                type="text"
                value={setupData.projectRoot}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setSetupData?.((prev: SetupData) => ({ ...prev, projectRoot: e.target.value }))
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                placeholder="/path/to/your/project"
              />
            </div>

            <div className="space-y-3">
              <h4 className="font-medium text-gray-900 dark:text-white">Options</h4>

              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={setupData.initGit}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSetupData?.((prev: SetupData) => ({ ...prev, initGit: e.target.checked }))
                  }
                  className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  Initialize Git repository
                </span>
              </label>

              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={setupData.storeTasksInGit}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSetupData?.((prev: SetupData) => ({
                      ...prev,
                      storeTasksInGit: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">Store tasks in Git</span>
              </label>

              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={setupData.addAliases}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSetupData?.((prev: SetupData) => ({ ...prev, addAliases: e.target.checked }))
                  }
                  className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  Add shell aliases (tm, taskmaster)
                </span>
              </label>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Rule Profiles
              </label>
              <div className="grid grid-cols-3 gap-2">
                {['claude', 'cursor', 'vscode', 'roo', 'cline', 'windsurf'].map((rule) => (
                  <label key={rule} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={setupData.rules.includes(rule)}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        if (e.target.checked) {
                          setSetupData?.((prev: SetupData) => ({
                            ...prev,
                            rules: [...prev.rules, rule],
                          }));
                        } else {
                          setSetupData?.((prev: SetupData) => ({
                            ...prev,
                            rules: prev.rules.filter((r: string) => r !== rule),
                          }));
                        }
                      }}
                      className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300 capitalize">
                      {rule}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      );

    case 2:
      return (
        <div className="space-y-6">
          <div className="text-center">
            <Server className="w-12 h-12 text-purple-600 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              MCP Server Setup
            </h3>
            <p className="text-gray-600 dark:text-gray-400">
              TaskMaster works best with the MCP server configured
            </p>
          </div>

          <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5" />
              <div>
                <h4 className="font-medium text-blue-900 dark:text-blue-100 mb-1">
                  MCP Server Configuration
                </h4>
                <p className="text-sm text-blue-800 dark:text-blue-200 mb-3">
                  To enable full TaskMaster integration, add the MCP server configuration to your
                  Claude settings.
                </p>

                <div className="bg-white dark:bg-gray-800 rounded border p-3 mb-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-mono text-gray-600 dark:text-gray-400">
                      .mcp.json
                    </span>
                    <button
                      onClick={copyMCPConfig}
                      className="flex items-center gap-1 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                  </div>
                  <pre className="text-xs text-gray-800 dark:text-gray-200 whitespace-pre-wrap">
                    {getMCPConfigText()}
                  </pre>
                </div>

                <div className="flex items-center gap-2 text-sm">
                  <a
                    href="https://docs.anthropic.com/en/docs/build-with-claude/tool-use/mcp-servers"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1"
                  >
                    Learn about MCP setup
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4">
            <h4 className="font-medium text-gray-900 dark:text-white mb-2">Current Status</h4>
            <div className="flex items-center gap-2">
              {setupData.mcpConfigured ? (
                <>
                  <CheckCircle className="w-4 h-4 text-green-500" />
                  <span className="text-sm text-green-700 dark:text-green-300">
                    MCP server is configured
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-500" />
                  <span className="text-sm text-amber-700 dark:text-amber-300">
                    MCP server not detected (optional)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      );

    case 3:
      return (
        <div className="space-y-6">
          <div className="text-center">
            <FileText className="w-12 h-12 text-green-600 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              Product Requirements Document
            </h3>
            <p className="text-gray-600 dark:text-gray-400">
              Create or import a PRD to generate initial tasks
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                PRD Content
              </label>
              <textarea
                value={setupData.prdContent}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setSetupData?.((prev: SetupData) => ({ ...prev, prdContent: e.target.value }))
                }
                rows={12}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-white font-mono text-sm"
                placeholder="# Product Requirements Document

## 1. Overview
Describe your project or feature...

## 2. Objectives
- Primary goal
- Success metrics

## 3. User Stories
- As a user, I want...

## 4. Requirements
- Feature requirements
- Technical requirements

## 5. Implementation Plan
- Phase 1: Core features
- Phase 2: Enhancements"
              />
            </div>

            <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5" />
                <div>
                  <h4 className="font-medium text-blue-900 dark:text-blue-100 mb-1">
                    AI Task Generation
                  </h4>
                  <p className="text-sm text-blue-800 dark:text-blue-200">
                    TaskMaster will analyze your PRD and automatically generate a structured task
                    list with dependencies, priorities, and implementation details.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      );

    case 4:
      return (
        <div className="space-y-6">
          <div className="text-center">
            <CheckCircle className="w-12 h-12 text-green-600 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              Complete Setup
            </h3>
            <p className="text-gray-600 dark:text-gray-400">
              Ready to initialize TaskMaster for your project
            </p>
          </div>

          <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-4">
            <h4 className="font-medium text-green-900 dark:text-green-100 mb-3">Setup Summary</h4>
            <ul className="space-y-2 text-sm text-green-800 dark:text-green-200">
              <li className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4" />
                Project: {setupData.projectRoot}
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4" />
                Rules: {setupData.rules.join(', ')}
              </li>
              {setupData.mcpConfigured && (
                <li className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4" />
                  MCP server configured
                </li>
              )}
              <li className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4" />
                PRD content ready ({setupData.prdContent.length} characters)
              </li>
            </ul>
          </div>

          <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <h4 className="font-medium text-blue-900 dark:text-blue-100 mb-2">
              What happens next?
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-sm text-blue-800 dark:text-blue-200">
              <li>Initialize TaskMaster project structure</li>
              <li>
                Save your PRD to <code>.taskmaster/docs/prd.txt</code>
              </li>
              <li>Generate initial tasks from your PRD</li>
              <li>Set up project configuration and rules</li>
            </ol>
          </div>
        </div>
      );

    default:
      return null;
  }
};

export default StepContent;
