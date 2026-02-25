/**
 * WebSocket hook for TaskMaster real-time updates
 * Extracted to prevent circular dependency
 */
import { useEffect } from 'react';

import type { Project } from '../../../types/components';
import type { WsEvent } from '@shared/models';

interface Actions {
  refreshProjects: () => void;
  refreshTasks: () => void;
  refreshMCPStatus: () => void;
}

export const useTaskMasterWebSocket = (
  messages: WsEvent[],
  actions: Actions,
  currentProject: Project | null
): void => {
  const { refreshProjects, refreshTasks, refreshMCPStatus } = actions;

  useEffect(() => {
    const latestMessage = messages[messages.length - 1];
    if (!latestMessage) return;

    switch (latestMessage.type) {
      case 'taskmaster-project-updated':
        // Refresh projects when TaskMaster state changes
        refreshProjects();
        break;

      case 'taskmaster-tasks-updated':
        // Refresh tasks for the current project
        if ('projectName' in latestMessage && latestMessage.projectName === currentProject?.name) {
          refreshTasks();
        }
        break;

      case 'taskmaster-mcp-status-changed':
        // Refresh MCP server status
        refreshMCPStatus();
        break;

      default:
        // Ignore non-TaskMaster messages
        break;
    }
  }, [messages, refreshProjects, refreshTasks, refreshMCPStatus, currentProject]);
};
