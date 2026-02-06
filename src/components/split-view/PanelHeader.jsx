import React, { memo } from 'react';
import ProjectSelector from './ProjectSelector';
import SessionSelector from './SessionSelector';

/**
 * PanelHeader - Header bar for each panel with project and session selectors
 */
const PanelHeader = memo(function PanelHeader({
  panelIndex,
  projects,
  selectedProject,
  selectedSession,
  onProjectSelect,
  onSessionSelect,
  onNewSession
}) {
  return (
    <div className="flex items-center px-2 py-1.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 gap-2">
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span className="text-xs text-gray-400 dark:text-gray-500 font-medium w-4 text-center flex-shrink-0">
          {panelIndex + 1}
        </span>
        <ProjectSelector
          projects={projects}
          selectedProject={selectedProject}
          onProjectSelect={onProjectSelect}
        />
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <SessionSelector
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          onSessionSelect={onSessionSelect}
          onNewSession={onNewSession}
        />
      </div>
    </div>
  );
});

export default PanelHeader;