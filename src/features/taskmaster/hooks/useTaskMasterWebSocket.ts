/**
 * WebSocket hook for TaskMaster real-time updates
 * Extracted to prevent circular dependency
 */
import { useEffect } from 'react';

interface Message {
  type: string;
  projectName?: string;
  [key: string]: any;
}

interface Project {
  name: string;
  [key: string]: any;
}

interface Actions {
  refreshProjects: () => void;
  refreshTasks: () => void;
  refreshMCPStatus: () => void;
}

export const useTaskMasterWebSocket = (
  messages: Message[],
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
        if (latestMessage.projectName) {
          refreshProjects();
        }
        break;

      case 'taskmaster-tasks-updated':
        // Refresh tasks for the current project
        if (latestMessage.projectName === currentProject?.name) {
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
