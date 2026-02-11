import React, { useState, useRef, useEffect, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import type { Project } from '../../types/components';

interface ProjectSelectorProps {
  onProjectSelect?: (project: Project) => void;
  projects?: Project[];
  selectedProject?: any;
}

/**
 * ProjectSelector - Dropdown to select a project for a panel
 */
const ProjectSelector: React.FC<ProjectSelectorProps> = memo(
  ({ projects, selectedProject, onProjectSelect }) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [aiMasterProject, setAiMasterProject] = useState<any | null>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const { authenticatedFetch } = useAuth();

    // Fetch AI Master workspace info on mount
    useEffect(() => {
      const fetchAIMaster = async () => {
        try {
          const response = await authenticatedFetch('/api/ai-master/workspace');
          if (response.ok) {
            const data = await response.json();
            if (data.workspacePath) {
              // Create AI Master project entry
              setAiMasterProject({
                name: data.workspacePath.replace(/\//g, '-').replace(/^-/, ''),
                displayName: 'AI Master',
                fullPath: data.workspacePath,
                path: data.workspacePath,
                isAIMaster: true,
                sessionMeta: { total: 0 },
              });
            }
          }
        } catch (error) {
          // AI Master not available, ignore
        }
      };
      fetchAIMaster();
    }, [authenticatedFetch]);

    // Combine AI Master with other projects, ensuring AI Master is first and not duplicated
    const allProjects = React.useMemo(() => {
      if (!aiMasterProject) return projects || [];

      // Filter out any existing AI Master from projects list
      const filteredProjects = (projects || []).filter((p) => {
        const projectPath = p.path || p.fullPath || '';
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
                  } ${project.isAIMaster ? 'border-b border-gray-200 dark:border-gray-700' : ''}`}
                >
                  {project.isAIMaster ? (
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
                      className={`truncate font-medium ${project.isAIMaster ? 'text-purple-600 dark:text-purple-400' : ''}`}
                    >
                      {project.displayName || project.name}
                    </div>
                    <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                      {project.isAIMaster
                        ? 'Orchestration'
                        : `${project.sessionMeta?.total || 0} sessions`}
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
