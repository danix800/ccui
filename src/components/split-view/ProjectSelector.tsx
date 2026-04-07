import React, { useState, useRef, useEffect, memo } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { AiMasterWorkspaceInfoSchema } from '@shared/models';

const log = createLogger('ProjectSelector');

import type { ProjectViewModel } from '@shared/models';

interface ProjectSelectorProps {
  onProjectSelect?: (project: ProjectViewModel) => void;
  projects?: ProjectViewModel[];
  selectedProject?: ProjectViewModel | null;
}

function isAIMasterProject(project: ProjectViewModel): boolean {
  return project.path.includes('.claude-code-ui/ai-master');
}

/**
 * ProjectSelector - Dropdown to select a project for a panel
 */
const ProjectSelector: React.FC<ProjectSelectorProps> = memo(
  ({ projects, selectedProject, onProjectSelect }) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [aiMasterProject, setAiMasterProject] = useState<ProjectViewModel | null>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Fetch AI Master workspace info on mount
    useEffect(() => {
      const fetchAIMaster = async () => {
        try {
          const response = await authenticatedFetch('/api/ai-master/workspace');
          if (response.ok) {
            const raw = await response.json();
            const parsed = AiMasterWorkspaceInfoSchema.safeParse(raw);
            if (!parsed.success) {
              log.error('invalid AI Master workspace response', { err: parsed.error });
              return;
            }

            // Create AI Master project entry (minimal fields used by selector)
            setAiMasterProject({
              id: parsed.data.projectName,
              name: parsed.data.projectName,
              displayName: 'AI Master',
              path: parsed.data.workspacePath,
              type: 'workspace',
              created_at: new Date(0).toISOString(),
              sessions: [],
              isVirtual: true,
            });
          }
        } catch (_error) {
          // AI Master not available, ignore
        }
      };
      fetchAIMaster();
    }, []);

    // Combine AI Master with other projects, ensuring AI Master is first and not duplicated
    const allProjects = React.useMemo(() => {
      if (!aiMasterProject) return projects || [];

      // Filter out any existing AI Master from projects list
      const filteredProjects = (projects || []).filter((p) => {
        const projectPath = p.path || '';
        return !projectPath.includes('.claude-code-ui/ai-master');
      });

      // Add AI Master at the beginning
      return [aiMasterProject, ...filteredProjects];
    }, [projects, aiMasterProject]);

    // Close dropdown when clicking outside
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
          setIsOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    return (
      <div className="relative" ref={dropdownRef}>
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors min-w-0 max-w-[140px]"
        >
          <svg
            className="w-3.5 h-3.5 flex-shrink-0 text-gray-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
            />
          </svg>
          <span className="truncate">
            {selectedProject?.displayName ||
              selectedProject?.name ||
              t('splitView.selectProject', 'Select project...')}
          </span>
          <svg
            className="w-3 h-3 flex-shrink-0 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {isOpen && (
          <div className="absolute top-full left-0 mt-1 w-64 max-h-80 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50">
            {allProjects.length === 0 ? (
              <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400 text-center">
                {t('splitView.noProjects', 'No projects available')}
              </div>
            ) : (
              allProjects.map((project) => (
                <button
                  key={project.name}
                  onClick={() => {
                    onProjectSelect?.(project);
                    setIsOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 text-left ${
                    selectedProject?.name === project.name ? 'bg-blue-50 dark:bg-blue-900/20' : ''
                  } ${isAIMasterProject(project) ? 'border-b border-gray-200 dark:border-gray-700' : ''}`}
                >
                  {isAIMasterProject(project) ? (
                    <svg
                      className="w-4 h-4 flex-shrink-0 text-purple-500"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                  ) : (
                    <svg
                      className="w-4 h-4 flex-shrink-0 text-gray-400"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
                      />
                    </svg>
                  )}
                  <div className="flex-1 min-w-0">
                    <div
                      className={`truncate font-medium ${isAIMasterProject(project) ? 'text-purple-600 dark:text-purple-400' : ''}`}
                    >
                      {project.displayName || project.name}
                    </div>
                    <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                      {isAIMasterProject(project)
                        ? 'Orchestration'
                        : `${project.sessionCount ?? project.sessionMeta?.totalCount ?? project.sessions.length} sessions`}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }
);

export default ProjectSelector;
