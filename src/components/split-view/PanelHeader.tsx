import React, { memo } from 'react';

import ProjectSelector from '@/components/split-view/ProjectSelector';
import SessionSelector from '@/components/split-view/SessionSelector';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface PanelHeaderProps {
  onNewSession?: () => void;
  onProjectSelect?: (project: ProjectViewModel) => void;
  onSessionSelect?: (session: SessionListItem) => void;
  panelIndex?: number;
  projects?: ProjectViewModel[];
  selectedProject?: ProjectViewModel | null;
  selectedSession?: SessionListItem | null;
}

/**
 * PanelHeader - Header bar for each panel with project and session selectors
 */
const PanelHeader: React.FC<PanelHeaderProps> = ({
  panelIndex,
  projects,
  selectedProject,
  selectedSession,
  onProjectSelect,
  onSessionSelect,
  onNewSession,
}) => {
  const selectedProjectForSelectors = selectedProject ?? undefined;

  return (
    <div className="flex items-center px-2 py-1.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 gap-2">
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span className="text-xs text-gray-400 dark:text-gray-500 font-medium w-4 text-center flex-shrink-0">
          {(panelIndex ?? 0) + 1}
        </span>
        <ProjectSelector
          projects={projects}
          selectedProject={selectedProjectForSelectors}
          onProjectSelect={onProjectSelect}
        />
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <SessionSelector
          selectedProject={selectedProjectForSelectors}
          selectedSession={selectedSession}
          onSessionSelect={onSessionSelect}
          onNewSession={onNewSession}
        />
      </div>
    </div>
  );
};

export default memo(PanelHeader);
